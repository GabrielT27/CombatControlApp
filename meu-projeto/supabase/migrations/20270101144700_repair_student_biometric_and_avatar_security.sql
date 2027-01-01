begin;

create or replace function public.prevent_student_biometric_self_change()
returns trigger
language plpgsql
set search_path = public, extensions
as $$
begin
  if auth.uid() = old.user_id
    and not public.has_ct_role(array['dono', 'professor'])
    and not public.is_platform_admin()
    and (
      new.face_embedding::text is distinct from old.face_embedding::text
      or new.consentimento_biometria is distinct from old.consentimento_biometria
      or new.consentimento_biometria_em is distinct from old.consentimento_biometria_em
    )
  then
    raise exception 'Somente a gestão do CT pode alterar ou remover o cadastro biométrico.'
      using errcode = '42501';
  end if;

  return new;
end;
$$;

drop policy if exists alunos_update_staff on public.alunos;
create policy alunos_update_staff on public.alunos
  for update to authenticated
  using (
    public.is_platform_admin()
    or (
      ct_id = public.get_my_ct_id()
      and public.has_ct_role(array['dono', 'professor'])
    )
  )
  with check (
    public.is_platform_admin()
    or (
      ct_id = public.get_my_ct_id()
      and public.has_ct_role(array['dono', 'professor'])
    )
  );

drop policy if exists alunos_delete_staff on public.alunos;
create policy alunos_delete_staff on public.alunos
  for delete to authenticated
  using (
    public.is_platform_admin()
    or (
      ct_id = public.get_my_ct_id()
      and public.has_ct_role(array['dono', 'professor'])
    )
  );

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'student-avatars',
  'student-avatars',
  true,
  5242880,
  array['image/png', 'image/jpeg', 'image/webp']
)
on conflict (id) do update
set public = excluded.public,
    file_size_limit = excluded.file_size_limit,
    allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists student_avatars_public_read on storage.objects;
create policy student_avatars_public_read on storage.objects
  for select to public
  using (bucket_id = 'student-avatars');

drop policy if exists student_avatars_select_own on storage.objects;
create policy student_avatars_select_own on storage.objects
  for select to authenticated
  using (
    bucket_id = 'student-avatars'
    and (storage.foldername(name))[1] = auth.uid()::text
  );

drop policy if exists student_avatars_insert_own on storage.objects;
create policy student_avatars_insert_own on storage.objects
  for insert to authenticated
  with check (
    bucket_id = 'student-avatars'
    and (storage.foldername(name))[1] = auth.uid()::text
  );

drop policy if exists student_avatars_update_own on storage.objects;
create policy student_avatars_update_own on storage.objects
  for update to authenticated
  using (
    bucket_id = 'student-avatars'
    and (storage.foldername(name))[1] = auth.uid()::text
  )
  with check (
    bucket_id = 'student-avatars'
    and (storage.foldername(name))[1] = auth.uid()::text
  );

create or replace function public.update_my_student_avatar(p_avatar_url text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  object_path text;
begin
  if auth.uid() is null then
    raise exception 'É necessário estar autenticado para atualizar a foto.'
      using errcode = '28000';
  end if;

  if p_avatar_url is null
    or p_avatar_url !~ '^https?://[^/]+/storage/v1/object/public/student-avatars/'
  then
    raise exception 'A URL da foto de perfil é inválida.'
      using errcode = '22023';
  end if;

  object_path := regexp_replace(
    p_avatar_url,
    '^https?://[^/]+/storage/v1/object/public/student-avatars/',
    ''
  );

  if object_path !~ ('^' || auth.uid()::text || '/[A-Za-z0-9._-]+$')
    or not exists (
      select 1
      from storage.objects
      where bucket_id = 'student-avatars'
        and name = object_path
    )
  then
    raise exception 'A foto precisa pertencer à conta autenticada.'
      using errcode = '42501';
  end if;

  update public.alunos
  set avatar_url = p_avatar_url
  where user_id = auth.uid()
    and ct_id = public.get_my_ct_id();

  if not found then
    raise exception 'Não foi encontrado um cadastro de aluno associado à conta.'
      using errcode = 'P0002';
  end if;
end;
$$;

revoke all on function public.update_my_student_avatar(text) from public, anon;
grant execute on function public.update_my_student_avatar(text) to authenticated;

commit;
