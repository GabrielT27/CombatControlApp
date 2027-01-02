begin;

alter table public.perfis
  add column if not exists ativo boolean not null default true;

create or replace function public.get_my_ct_id()
returns uuid
language sql
stable
security definer
set search_path = ''
as $$
  select profile.ct_id
  from public.perfis as profile
  join public.cts as ct on ct.id = profile.ct_id
  where profile.id = auth.uid()
    and profile.ativo
    and ct.status_assinatura <> 'suspenso'
  limit 1
$$;

create or replace function public.has_ct_role(allowed_roles text[])
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.perfis as profile
    where profile.id = auth.uid()
      and profile.ct_id = public.get_my_ct_id()
      and profile.role = any (allowed_roles)
      and profile.ativo
  )
$$;

create or replace function public.enforce_ct_professor_limit()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  professor_limit integer;
  current_professors bigint;
  ct_plan text;
begin
  if new.role <> 'professor' or not new.ativo then
    return new;
  end if;

  if tg_op = 'UPDATE'
    and new.ct_id = old.ct_id
    and new.role = old.role
    and new.ativo = old.ativo
  then
    return new;
  end if;

  select ct.limite_professores, ct.plano
  into professor_limit, ct_plan
  from public.cts as ct
  where ct.id = new.ct_id
  for update;

  if professor_limit is null then
    return new;
  end if;

  select count(*)
  into current_professors
  from public.perfis as profile
  where profile.ct_id = new.ct_id
    and profile.role = 'professor'
    and profile.ativo
    and (tg_op = 'INSERT' or profile.id <> new.id);

  if current_professors >= professor_limit then
    raise exception using
      errcode = '23514',
      message = format(
        'APP_COMBATE_LIMIT: O plano %s permite até %s professor(es) ativos.',
        ct_plan,
        professor_limit
      );
  end if;

  return new;
end;
$$;

revoke all on function public.enforce_ct_professor_limit() from public, anon, authenticated;

drop trigger if exists app_combate_enforce_ct_professor_limit on public.perfis;
create trigger app_combate_enforce_ct_professor_limit
  before insert or update of ct_id, role, ativo on public.perfis
  for each row execute function public.enforce_ct_professor_limit();

create or replace function public.get_my_subscription_status()
returns text
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  subscription_status text;
begin
  if auth.uid() is null then
    raise exception 'É necessário estar autenticado.'
      using errcode = '28000';
  end if;

  select ct.status_assinatura
  into subscription_status
  from public.perfis as profile
  join public.cts as ct on ct.id = profile.ct_id
  where profile.id = auth.uid()
    and profile.ativo;

  if subscription_status is null then
    raise exception 'Não há um perfil ativo associado a esta conta.'
      using errcode = '42501';
  end if;

  return subscription_status;
end;
$$;

create or replace function public.get_platform_ct_overview()
returns table (
  id uuid,
  nome text,
  plano text,
  status_assinatura text,
  plano_valido_ate timestamptz,
  limite_alunos integer,
  limite_professores integer,
  tem_chamada_foto boolean,
  tem_totem_facial boolean,
  tem_landing_page boolean,
  alunos_ativos bigint,
  professores bigint
)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not public.is_platform_admin() then
    raise exception 'Apenas um administrador da plataforma pode consultar os CTs.'
      using errcode = '42501';
  end if;

  return query
  select
    ct.id,
    ct.nome,
    ct.plano,
    ct.status_assinatura,
    ct.plano_valido_ate,
    ct.limite_alunos,
    ct.limite_professores,
    ct.tem_chamada_foto,
    ct.tem_totem_facial,
    ct.tem_landing_page,
    (
      select count(*)::bigint
      from public.alunos as student
      where student.ct_id = ct.id
        and student.status = 'ativo'
    ) as alunos_ativos,
    (
      select count(*)::bigint
      from public.perfis as profile
      where profile.ct_id = ct.id
        and profile.role = 'professor'
        and profile.ativo
    ) as professores
  from public.cts as ct
  order by ct.nome;
end;
$$;

create or replace function public.set_ct_teacher_active(
  p_teacher_id uuid,
  p_ativo boolean
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  current_ct_id uuid;
begin
  if auth.uid() is null then
    raise exception 'É necessário estar autenticado.'
      using errcode = '28000';
  end if;

  if p_ativo is null then
    raise exception 'Informe o estado ativo do professor.'
      using errcode = '22023';
  end if;

  current_ct_id := public.get_my_ct_id();
  if current_ct_id is null or not public.has_ct_role(array['dono']) then
    raise exception 'Somente o dono ativo do CT pode alterar o acesso de professores.'
      using errcode = '42501';
  end if;

  if p_teacher_id = auth.uid() then
    raise exception 'O dono não pode desativar nem reativar a própria conta por esta operação.'
      using errcode = '42501';
  end if;

  update public.perfis as profile
  set ativo = p_ativo
  where profile.id = p_teacher_id
    and profile.ct_id = current_ct_id
    and profile.role = 'professor';

  if not found then
    raise exception 'Professor não encontrado neste CT.'
      using errcode = 'P0002';
  end if;
end;
$$;

revoke all on function public.set_ct_teacher_active(uuid, boolean)
  from public, anon, service_role, authenticated;
grant execute on function public.set_ct_teacher_active(uuid, boolean)
  to authenticated;

create schema if not exists app_private;
revoke all on schema app_private from public, anon, authenticated;

alter function public.claim_my_invite(uuid) set schema app_private;
revoke all on function app_private.claim_my_invite(uuid)
  from public, anon, authenticated, service_role;

create function public.claim_my_invite(p_invite_token uuid default null)
returns table (
  outcome text,
  invite_token uuid,
  ct_id uuid,
  ct_nome text,
  invite_role text,
  invite_nome text,
  requires_transfer_confirmation boolean,
  current_ct_nome text
)
language plpgsql
security definer
set search_path = ''
as $$
begin
  if auth.uid() is null then
    raise exception 'É necessário estar autenticado para reivindicar um convite.'
      using errcode = '28000';
  end if;

  if exists (
    select 1
    from public.perfis as profile
    where profile.id = auth.uid()
      and not profile.ativo
  ) then
    raise exception 'O acesso desta conta está desativado. Fale com o dono do CT.'
      using errcode = '42501';
  end if;

  return query
  select *
  from app_private.claim_my_invite(p_invite_token);
end;
$$;

revoke all on function public.claim_my_invite(uuid) from public, anon, service_role;
grant execute on function public.claim_my_invite(uuid) to authenticated;

drop policy if exists student_avatars_select_own on storage.objects;
create policy student_avatars_select_own on storage.objects
  for select to authenticated
  using (
    bucket_id = 'student-avatars'
    and (storage.foldername(name))[1] = auth.uid()::text
    and public.get_my_ct_id() is not null
  );

drop policy if exists student_avatars_insert_own on storage.objects;
create policy student_avatars_insert_own on storage.objects
  for insert to authenticated
  with check (
    bucket_id = 'student-avatars'
    and (storage.foldername(name))[1] = auth.uid()::text
    and public.get_my_ct_id() is not null
  );

drop policy if exists student_avatars_update_own on storage.objects;
create policy student_avatars_update_own on storage.objects
  for update to authenticated
  using (
    bucket_id = 'student-avatars'
    and (storage.foldername(name))[1] = auth.uid()::text
    and public.get_my_ct_id() is not null
  )
  with check (
    bucket_id = 'student-avatars'
    and (storage.foldername(name))[1] = auth.uid()::text
    and public.get_my_ct_id() is not null
  );

commit;
