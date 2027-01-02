begin;

create or replace function public.handle_new_auth_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  trusted_ct_id_text text;
  trusted_role text;
  invite_token_text text;
  invite_token uuid;
  student_invite public.convites_alunos%rowtype;
  staff_invite public.convites_professores%rowtype;
  new_ct_id uuid;
  display_name text;
begin
  invite_token_text := nullif(new.raw_user_meta_data ->> 'combat_invite_token', '');

  if invite_token_text is not null then
    begin
      invite_token := invite_token_text::uuid;
    exception
      when invalid_text_representation then
        raise exception 'Invalid student invitation token';
    end;

    update public.convites_alunos as pending
    set consumed_at = pg_catalog.now()
    where pending.token = invite_token
      and pg_catalog.lower(pending.email) = pg_catalog.lower(coalesce(new.email, ''))
      and pending.expires_at > pg_catalog.now()
      and pending.consumed_at is null
    returning pending.* into student_invite;

    if not found then
      raise exception 'Student invitation is invalid, expired, or already used';
    end if;

    insert into public.perfis (id, ct_id, nome, role)
    values (new.id, student_invite.ct_id, student_invite.nome, 'aluno');

    update public.alunos
    set user_id = new.id
    where id = student_invite.aluno_id
      and ct_id = student_invite.ct_id
      and user_id is null;

    if not found then
      raise exception 'Student record could not be linked to the invitation';
    end if;

    return new;
  end if;

  invite_token_text := nullif(new.raw_user_meta_data ->> 'combat_staff_invite_token', '');

  if invite_token_text is not null then
    begin
      invite_token := invite_token_text::uuid;
    exception
      when invalid_text_representation then
        raise exception 'Invalid staff invitation token';
    end;

    update public.convites_professores as pending
    set consumed_at = pg_catalog.now()
    where pending.token = invite_token
      and pg_catalog.lower(pending.email) = pg_catalog.lower(coalesce(new.email, ''))
      and pending.expires_at > pg_catalog.now()
      and pending.consumed_at is null
    returning pending.* into staff_invite;

    if not found then
      raise exception 'Staff invitation is invalid, expired, or already used';
    end if;

    insert into public.perfis (id, ct_id, nome, role)
    values (new.id, staff_invite.ct_id, staff_invite.nome, 'professor');

    return new;
  end if;

  trusted_ct_id_text := nullif(new.raw_app_meta_data ->> 'ct_id', '');
  trusted_role := nullif(new.raw_app_meta_data ->> 'role', '');
  display_name := coalesce(
    nullif(new.raw_user_meta_data ->> 'nome', ''),
    nullif(new.raw_user_meta_data ->> 'full_name', ''),
    nullif(new.email, ''),
    'Novo usuário'
  );

  if trusted_ct_id_text is not null or trusted_role is not null then
    if trusted_ct_id_text is null or trusted_role is null then
      raise exception 'Both server-managed app_metadata.ct_id and app_metadata.role are required';
    end if;

    begin
      new_ct_id := trusted_ct_id_text::uuid;
    exception
      when invalid_text_representation then
        raise exception 'app_metadata.ct_id must be a valid UUID';
    end;

    if trusted_role not in ('dono', 'professor', 'aluno') then
      raise exception 'Invalid app_metadata.role';
    end if;

    if not exists (select 1 from public.cts as ct where ct.id = new_ct_id) then
      raise exception 'The CT in server-managed app_metadata does not exist';
    end if;

    if coalesce(new.raw_user_meta_data, '{}'::jsonb) ? 'ct_id'
      or coalesce(new.raw_user_meta_data, '{}'::jsonb) ? 'role'
    then
      raise exception 'ct_id and role cannot be trusted from raw_user_meta_data; use a server-authorized invitation';
    end if;

    insert into public.perfis (id, ct_id, nome, role)
    values (new.id, new_ct_id, display_name, trusted_role);
  else
    if coalesce(new.raw_user_meta_data, '{}'::jsonb) ? 'ct_id'
      or coalesce(new.raw_user_meta_data, '{}'::jsonb) ? 'role'
    then
      raise exception 'ct_id and role cannot be trusted from raw_user_meta_data; use a server-authorized invitation';
    end if;
  end if;

  return new;
end;
$$;

create table if not exists public.ct_terms_acceptances (
  id uuid primary key default pg_catalog.gen_random_uuid(),
  ct_id uuid not null references public.cts(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  terms_version text not null,
  accepted_at timestamptz not null default pg_catalog.now()
);

alter table public.ct_terms_acceptances enable row level security;
revoke all on public.ct_terms_acceptances from public, anon, authenticated;

create or replace function public.claim_my_invite(p_invite_token uuid default null)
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
declare
  current_user_id uuid := auth.uid();
  user_email text;
  user_email_confirmed_at timestamptz;
  user_app_metadata jsonb;
  user_created_at timestamptz;
  existing_ct_id uuid;
  existing_ct_nome text;
  existing_role text;
  transfer_allowed boolean := false;
  invite_count integer;
  selected_token uuid := p_invite_token;
  student_invite public.convites_alunos%rowtype;
  staff_invite public.convites_professores%rowtype;
  selected_ct_nome text;
  selected_ct_id uuid;
  selected_role text;
  selected_nome text;
begin
  if current_user_id is null then
    raise exception 'É necessário estar autenticado para reivindicar um convite.'
      using errcode = '28000';
  end if;

  select
    auth_user.email,
    auth_user.email_confirmed_at,
    auth_user.raw_app_meta_data,
    auth_user.created_at
  into user_email, user_email_confirmed_at, user_app_metadata, user_created_at
  from auth.users as auth_user
  where auth_user.id = current_user_id
  for update;

  if user_email is null or user_email_confirmed_at is null then
    raise exception 'É necessário usar um e-mail confirmado para reivindicar o convite.'
      using errcode = '42501';
  end if;

  if not (
    coalesce(user_app_metadata -> 'providers', '[]'::jsonb) @> '["google"]'::jsonb
    or user_app_metadata ->> 'provider' = 'google'
  ) then
    raise exception 'A reivindicação de convite está disponível somente para contas Google.'
      using errcode = '42501';
  end if;

  select profile.ct_id, ct.nome, profile.role
  into existing_ct_id, existing_ct_nome, existing_role
  from public.perfis as profile
  join public.cts as ct on ct.id = profile.ct_id
  where profile.id = current_user_id;

  if found then
    select
      existing_role = 'dono'
      and ct.created_at between user_created_at and user_created_at + interval '5 minutes'
      and profile.created_at between user_created_at and user_created_at + interval '5 minutes'
      and (
        select count(*) = 1
        from public.perfis as ct_profile
        where ct_profile.ct_id = existing_ct_id
      )
      and not exists (select 1 from public.alunos as row_data where row_data.ct_id = existing_ct_id)
      and not exists (select 1 from public.turmas as row_data where row_data.ct_id = existing_ct_id)
      and not exists (select 1 from public.presencas as row_data where row_data.ct_id = existing_ct_id)
      and not exists (select 1 from public.mensalidades as row_data where row_data.ct_id = existing_ct_id)
      and not exists (select 1 from public.vendas as row_data where row_data.ct_id = existing_ct_id)
      and not exists (select 1 from public.graduacoes as row_data where row_data.ct_id = existing_ct_id)
      and not exists (select 1 from public.comunicados as row_data where row_data.ct_id = existing_ct_id)
      and not exists (select 1 from public.treinos_cronometro as row_data where row_data.ct_id = existing_ct_id)
      and not exists (
        select 1
        from storage.objects as object_data
        where object_data.bucket_id = 'ct-class-photos'
          and (storage.foldername(object_data.name))[1] = existing_ct_id::text
      )
    into transfer_allowed
    from public.cts as ct
    join public.perfis as profile on profile.ct_id = ct.id
    where ct.id = existing_ct_id
      and profile.id = current_user_id;
  end if;

  select count(*)::integer
  into invite_count
  from (
    select student_invite.token
    from public.convites_alunos as student_invite
    where pg_catalog.lower(student_invite.email) = pg_catalog.lower(user_email)
      and student_invite.expires_at > pg_catalog.now()
      and student_invite.consumed_at is null
    union all
    select staff_invite.token
    from public.convites_professores as staff_invite
    where pg_catalog.lower(staff_invite.email) = pg_catalog.lower(user_email)
      and staff_invite.expires_at > pg_catalog.now()
      and staff_invite.consumed_at is null
  ) as pending_invites;

  if selected_token is null then
    if invite_count = 0 then
      if existing_ct_id is not null then
        return query
        select 'profile_exists'::text, null::uuid, existing_ct_id, existing_ct_nome, existing_role, null::text, false, existing_ct_nome;
      else
        return query
        select 'none'::text, null::uuid, null::uuid, null::text, null::text, null::text, false, null::text;
      end if;
      return;
    end if;

    if existing_ct_id is not null and not transfer_allowed then
      return query
      select 'profile_exists_with_invite'::text, null::uuid, existing_ct_id, existing_ct_nome, existing_role, null::text, false, existing_ct_nome;
      return;
    end if;

    if invite_count > 1 or existing_ct_id is not null then
      return query
      select
        case when existing_ct_id is not null then 'confirm_transfer' else 'choose' end,
        pending.token,
        pending.ct_id,
        pending.ct_nome,
        pending.invite_role,
        pending.invite_nome,
        existing_ct_id is not null,
        existing_ct_nome
      from (
        select student_invite.token, student_invite.ct_id, ct.nome as ct_nome,
          'aluno'::text as invite_role, student_invite.nome as invite_nome
        from public.convites_alunos as student_invite
        join public.cts as ct on ct.id = student_invite.ct_id
        where pg_catalog.lower(student_invite.email) = pg_catalog.lower(user_email)
          and student_invite.expires_at > pg_catalog.now()
          and student_invite.consumed_at is null
        union all
        select staff_invite.token, staff_invite.ct_id, ct.nome as ct_nome,
          'professor'::text as invite_role, staff_invite.nome as invite_nome
        from public.convites_professores as staff_invite
        join public.cts as ct on ct.id = staff_invite.ct_id
        where pg_catalog.lower(staff_invite.email) = pg_catalog.lower(user_email)
          and staff_invite.expires_at > pg_catalog.now()
          and staff_invite.consumed_at is null
      ) as pending
      order by pending.ct_nome, pending.invite_role;
      return;
    end if;

    select pending.token
    into selected_token
    from (
      select student_invite.token
      from public.convites_alunos as student_invite
      where pg_catalog.lower(student_invite.email) = pg_catalog.lower(user_email)
        and student_invite.expires_at > pg_catalog.now()
        and student_invite.consumed_at is null
      union all
      select staff_invite.token
      from public.convites_professores as staff_invite
      where pg_catalog.lower(staff_invite.email) = pg_catalog.lower(user_email)
        and staff_invite.expires_at > pg_catalog.now()
        and staff_invite.consumed_at is null
    ) as pending
    limit 1;
  elsif existing_ct_id is not null and not transfer_allowed then
    raise exception 'Esta conta já está vinculada a um CT com dados ou que não atende aos critérios de transferência segura.'
      using errcode = '42501';
  end if;

  update public.convites_alunos as pending
  set consumed_at = pg_catalog.now()
  where pending.token = selected_token
    and pg_catalog.lower(pending.email) = pg_catalog.lower(user_email)
    and pending.expires_at > pg_catalog.now()
    and pending.consumed_at is null
  returning pending.* into student_invite;

  if found then
    selected_ct_nome := (select ct.nome from public.cts as ct where ct.id = student_invite.ct_id);
    selected_role := 'aluno';
    selected_nome := student_invite.nome;
    selected_ct_id := student_invite.ct_id;
  else
    update public.convites_professores as pending
    set consumed_at = pg_catalog.now()
    where pending.token = selected_token
      and pg_catalog.lower(pending.email) = pg_catalog.lower(user_email)
      and pending.expires_at > pg_catalog.now()
      and pending.consumed_at is null
    returning pending.* into staff_invite;

    if not found then
      raise exception 'O convite não existe, expirou, já foi usado ou não pertence ao e-mail confirmado.'
        using errcode = '42501';
    end if;

    selected_ct_nome := (select ct.nome from public.cts as ct where ct.id = staff_invite.ct_id);
    selected_role := 'professor';
    selected_nome := staff_invite.nome;
    selected_ct_id := staff_invite.ct_id;
  end if;

  if existing_ct_id is null then
    insert into public.perfis (id, ct_id, nome, role)
    values (current_user_id, selected_ct_id, selected_nome, selected_role);
  else
    update public.perfis
    set ct_id = selected_ct_id,
        nome = selected_nome,
        role = selected_role
    where id = current_user_id;
  end if;

  if selected_role = 'aluno' then
    update public.alunos as student
    set user_id = current_user_id
    where student.id = student_invite.aluno_id
      and student.ct_id = selected_ct_id
      and (student.user_id is null or student.user_id = current_user_id);
    if not found then
      raise exception 'O cadastro de aluno do convite já está vinculado a outra conta ou não está disponível.'
        using errcode = '42501';
    end if;
  end if;

  return query
  select 'claimed'::text, selected_token, selected_ct_id, selected_ct_nome,
    selected_role, selected_nome, existing_ct_id is not null, existing_ct_nome;
end;
$$;

create or replace function public.create_my_ct(p_nome text, p_aceite_dos_termos boolean)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  current_user_id uuid := auth.uid();
  user_email text;
  display_name text;
  new_ct_id uuid;
begin
  if current_user_id is null then
    raise exception 'É necessário estar autenticado para criar um CT.'
      using errcode = '28000';
  end if;

  perform 1 from auth.users as auth_user where auth_user.id = current_user_id for update;

  if exists (select 1 from public.perfis as profile where profile.id = current_user_id) then
    raise exception 'Esta conta já possui um perfil vinculado a um CT.'
      using errcode = '42501';
  end if;

  select auth_user.email
  into user_email
  from auth.users as auth_user
  where auth_user.id = current_user_id;

  if exists (
    select 1 from public.convites_alunos as invite
    where pg_catalog.lower(invite.email) = pg_catalog.lower(coalesce(user_email, ''))
      and invite.expires_at > pg_catalog.now()
      and invite.consumed_at is null
    union all
    select 1 from public.convites_professores as invite
    where pg_catalog.lower(invite.email) = pg_catalog.lower(coalesce(user_email, ''))
      and invite.expires_at > pg_catalog.now()
      and invite.consumed_at is null
  ) then
    raise exception 'Há um convite pendente para este e-mail. Reivindique-o antes de criar um CT.'
      using errcode = '42501';
  end if;

  if p_aceite_dos_termos is distinct from true then
    raise exception 'É necessário aceitar os termos para criar um CT.'
      using errcode = '22023';
  end if;

  if p_nome is null or pg_catalog.length(pg_catalog.btrim(p_nome)) not between 2 and 120 then
    raise exception 'Informe um nome de CT entre 2 e 120 caracteres.'
      using errcode = '22023';
  end if;

  select coalesce(
    nullif(auth_user.raw_user_meta_data ->> 'nome', ''),
    nullif(auth_user.raw_user_meta_data ->> 'full_name', ''),
    nullif(auth_user.email, ''),
    'Gestor'
  )
  into display_name
  from auth.users as auth_user
  where auth_user.id = current_user_id;

  insert into public.cts (nome)
  values (pg_catalog.btrim(p_nome))
  returning id into new_ct_id;

  insert into public.perfis (id, ct_id, nome, role)
  values (current_user_id, new_ct_id, display_name, 'dono');

  insert into public.ct_terms_acceptances (ct_id, user_id, terms_version)
  values (new_ct_id, current_user_id, '2027-01-01');

  return new_ct_id;
end;
$$;

revoke all on function public.claim_my_invite(uuid) from public, anon;
grant execute on function public.claim_my_invite(uuid) to authenticated;

revoke all on function public.create_my_ct(text, boolean) from public, anon;
grant execute on function public.create_my_ct(text, boolean) to authenticated;

commit;
