begin;

alter table public.cts
  add column if not exists status_assinatura text not null default 'trial',
  add column if not exists plano_valido_ate timestamptz;

update public.cts
set status_assinatura = 'trial'
where status_assinatura is null;

alter table public.cts
  alter column status_assinatura set default 'trial',
  alter column status_assinatura set not null;

do $$
begin
  if not exists (
    select 1
    from pg_constraint
    where conname = 'cts_status_assinatura_check'
      and conrelid = 'public.cts'::regclass
  ) then
    alter table public.cts
      add constraint cts_status_assinatura_check
      check (status_assinatura in ('trial', 'ativo', 'suspenso'));
  end if;
end
$$;

create table if not exists public.platform_admins (
  user_id uuid primary key references auth.users(id) on delete cascade,
  created_at timestamptz not null default now()
);

alter table public.platform_admins enable row level security;

revoke all on public.platform_admins from public, anon, authenticated;
grant select on public.platform_admins to authenticated;

drop policy if exists platform_admins_select_own on public.platform_admins;
create policy platform_admins_select_own on public.platform_admins
  for select to authenticated
  using (user_id = auth.uid());

create or replace function public.is_platform_admin()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select
    exists (
      select 1
      from public.platform_admins as admin
      where admin.user_id = auth.uid()
    )
    or coalesce(
      (auth.jwt() -> 'app_metadata' ->> 'is_super_admin')::boolean,
      false
    )
$$;

revoke all on function public.is_platform_admin() from public, anon;
grant execute on function public.is_platform_admin() to authenticated, service_role;

drop policy if exists cts_select_platform_admin on public.cts;
create policy cts_select_platform_admin on public.cts
  for select to authenticated
  using (public.is_platform_admin());

drop policy if exists cts_update_platform_admin on public.cts;
create policy cts_update_platform_admin on public.cts
  for update to authenticated
  using (public.is_platform_admin())
  with check (public.is_platform_admin());

revoke update on public.cts from public, anon, authenticated;
revoke update (
  plano, preco_mensal, limite_alunos, limite_professores,
  tem_chamada_foto, tem_totem_facial, tem_landing_page,
  status_assinatura, plano_valido_ate
) on public.cts from public, anon, authenticated;

grant update (
  nome, razao_social, cnpj_cpf, telefone, email_dpo, endereco,
  modalidades_ativas, dias_tolerancia_totem, regras_graduacao, ativo
) on public.cts to authenticated;
grant update (logo_url) on public.cts to authenticated;

create or replace function public.protect_ct_subscription_fields()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if public.is_platform_admin()
    or auth.role() = 'service_role'
    or current_user in ('postgres', 'supabase_admin')
  then
    return new;
  end if;

  if new.plano is distinct from old.plano
    or new.preco_mensal is distinct from old.preco_mensal
    or new.limite_alunos is distinct from old.limite_alunos
    or new.limite_professores is distinct from old.limite_professores
    or new.tem_chamada_foto is distinct from old.tem_chamada_foto
    or new.tem_totem_facial is distinct from old.tem_totem_facial
    or new.tem_landing_page is distinct from old.tem_landing_page
    or new.status_assinatura is distinct from old.status_assinatura
    or new.plano_valido_ate is distinct from old.plano_valido_ate
  then
    raise exception 'Somente um administrador da plataforma pode alterar a assinatura do CT.'
      using errcode = '42501';
  end if;

  return new;
end;
$$;

drop trigger if exists cts_protect_subscription_fields on public.cts;
create trigger cts_protect_subscription_fields
  before update of
    plano, preco_mensal, limite_alunos, limite_professores,
    tem_chamada_foto, tem_totem_facial, tem_landing_page,
    status_assinatura, plano_valido_ate
  on public.cts
  for each row execute function public.protect_ct_subscription_fields();

create or replace function public.update_ct_subscription(
  p_ct_id uuid,
  p_plano text,
  p_status_assinatura text,
  p_plano_valido_ate timestamptz
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not public.is_platform_admin()
    and auth.role() is distinct from 'service_role'
  then
    raise exception 'Apenas um administrador da plataforma pode gerenciar assinaturas.'
      using errcode = '42501';
  end if;

  if p_plano is null or p_plano not in ('starter', 'pro', 'master') then
    raise exception 'Plano inválido.'
      using errcode = '22023';
  end if;

  if p_status_assinatura is null
    or p_status_assinatura not in ('trial', 'ativo', 'suspenso')
  then
    raise exception 'Status de assinatura inválido.'
      using errcode = '22023';
  end if;

  update public.cts
  set plano = p_plano,
      status_assinatura = p_status_assinatura,
      plano_valido_ate = p_plano_valido_ate
  where id = p_ct_id;

  if not found then
    raise exception 'Centro de treinamento não encontrado.'
      using errcode = 'P0002';
  end if;
end;
$$;

revoke all on function public.update_ct_subscription(uuid, text, text, timestamptz)
  from public, anon;
grant execute on function public.update_ct_subscription(uuid, text, text, timestamptz)
  to authenticated, service_role;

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
    ) as professores
  from public.cts as ct
  order by ct.nome;
end;
$$;

revoke all on function public.get_platform_ct_overview() from public, anon;
grant execute on function public.get_platform_ct_overview() to authenticated, service_role;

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
  where profile.id = auth.uid();

  if subscription_status is null then
    raise exception 'Não foi possível localizar a assinatura do CT.'
      using errcode = 'P0002';
  end if;

  return subscription_status;
end;
$$;

revoke all on function public.get_my_subscription_status() from public, anon;
grant execute on function public.get_my_subscription_status() to authenticated, service_role;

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
    and ct.status_assinatura <> 'suspenso'
  limit 1
$$;

revoke all on function public.get_my_ct_id() from public, anon;
grant execute on function public.get_my_ct_id() to authenticated, service_role;

commit;
