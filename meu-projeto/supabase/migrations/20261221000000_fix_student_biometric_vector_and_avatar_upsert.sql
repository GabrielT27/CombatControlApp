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

commit;
