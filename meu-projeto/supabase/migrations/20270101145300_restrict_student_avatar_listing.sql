begin;

drop policy if exists student_avatars_public_read on storage.objects;

drop policy if exists student_avatars_select_own on storage.objects;
create policy student_avatars_select_own on storage.objects
  for select to authenticated
  using (
    bucket_id = 'student-avatars'
    and (storage.foldername(name))[1] = auth.uid()::text
  );

commit;
