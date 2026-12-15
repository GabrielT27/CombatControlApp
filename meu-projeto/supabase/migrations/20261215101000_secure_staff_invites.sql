begin;

create table if not exists public.convites_professores (
  token uuid primary key default gen_random_uuid(),
  ct_id uuid not null references public.cts(id) on delete cascade,
  email text not null,
  nome text not null,
  criado_por uuid not null references auth.users(id) on delete cascade,
  expires_at timestamptz not null default (now() + interval '7 days'),
  consumed_at timestamptz,
  created_at timestamptz not null default now()
);

alter table public.convites_professores enable row level security;
revoke all on public.convites_professores from public, anon, authenticated;
grant all on public.convites_professores to service_role;

create index if not exists convites_professores_pending_email_idx
  on public.convites_professores (ct_id, lower(email))
  where consumed_at is null;

create or replace function public.handle_new_auth_user()
returns trigger
language plpgsql
security definer
set search_path = public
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
    set consumed_at = now()
    where pending.token = invite_token
      and lower(pending.email) = lower(coalesce(new.email, ''))
      and pending.expires_at > now()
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
    set consumed_at = now()
    where pending.token = invite_token
      and lower(pending.email) = lower(coalesce(new.email, ''))
      and pending.expires_at > now()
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

    if not exists (select 1 from public.cts as c where c.id = new_ct_id) then
      raise exception 'The CT in server-managed app_metadata does not exist';
    end if;
  else
    if coalesce(new.raw_user_meta_data, '{}'::jsonb) ? 'ct_id'
      or coalesce(new.raw_user_meta_data, '{}'::jsonb) ? 'role'
    then
      raise exception 'ct_id and role cannot be trusted from raw_user_meta_data; use a server-authorized invitation';
    end if;

    insert into public.cts (nome)
    values (
      coalesce(
        nullif(new.raw_user_meta_data ->> 'nome_ct', ''),
        nullif(new.raw_user_meta_data ->> 'ct_name', ''),
        'Meu CT'
      )
    )
    returning id into new_ct_id;

    trusted_role := 'dono';
  end if;

  insert into public.perfis (id, ct_id, nome, role)
  values (new.id, new_ct_id, display_name, trusted_role);

  return new;
end;
$$;

revoke all on function public.handle_new_auth_user() from public, anon, authenticated;

commit;
