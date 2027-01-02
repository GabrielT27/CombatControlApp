begin;

drop policy if exists mensalidades_select_staff_or_self on public.mensalidades;
create policy mensalidades_select_staff_or_self on public.mensalidades
  for select to authenticated
  using (
    ct_id = public.get_my_ct_id()
    and (
      public.has_ct_role(array['dono'])
      or (
        public.has_ct_role(array['aluno'])
        and exists (
          select 1
          from public.alunos as student
          where student.id = mensalidades.aluno_id
            and student.user_id = auth.uid()
        )
      )
    )
  );

drop policy if exists mensalidades_insert_staff on public.mensalidades;
create policy mensalidades_insert_staff on public.mensalidades
  for insert to authenticated
  with check (
    ct_id = public.get_my_ct_id()
    and public.has_ct_role(array['dono'])
  );

drop policy if exists mensalidades_update_staff on public.mensalidades;
create policy mensalidades_update_staff on public.mensalidades
  for update to authenticated
  using (
    ct_id = public.get_my_ct_id()
    and public.has_ct_role(array['dono'])
  )
  with check (
    ct_id = public.get_my_ct_id()
    and public.has_ct_role(array['dono'])
  );

drop policy if exists mensalidades_delete_staff on public.mensalidades;
create policy mensalidades_delete_staff on public.mensalidades
  for delete to authenticated
  using (
    ct_id = public.get_my_ct_id()
    and public.has_ct_role(array['dono'])
  );

drop policy if exists vendas_select_staff on public.vendas;
create policy vendas_select_staff on public.vendas
  for select to authenticated
  using (
    ct_id = public.get_my_ct_id()
    and public.has_ct_role(array['dono'])
  );

drop policy if exists vendas_insert_staff on public.vendas;
create policy vendas_insert_staff on public.vendas
  for insert to authenticated
  with check (
    ct_id = public.get_my_ct_id()
    and public.has_ct_role(array['dono'])
  );

drop policy if exists vendas_update_staff on public.vendas;
create policy vendas_update_staff on public.vendas
  for update to authenticated
  using (
    ct_id = public.get_my_ct_id()
    and public.has_ct_role(array['dono'])
  )
  with check (
    ct_id = public.get_my_ct_id()
    and public.has_ct_role(array['dono'])
  );

drop policy if exists vendas_delete_staff on public.vendas;
create policy vendas_delete_staff on public.vendas
  for delete to authenticated
  using (
    ct_id = public.get_my_ct_id()
    and public.has_ct_role(array['dono'])
  );

drop policy if exists alunos_delete_staff on public.alunos;
create policy alunos_delete_staff on public.alunos
  for delete to authenticated
  using (
    ct_id = public.get_my_ct_id()
    and public.has_ct_role(array['dono'])
  );

commit;
