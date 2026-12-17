begin;

revoke select on public.alunos from authenticated;
grant select (
  id, ct_id, user_id, nome, telefone, cpf, data_nascimento, categoria_idade,
  modalidade, graduacao_atual, graus_atuais, data_ultima_graduacao, plano_nome,
  frequencia_semanal_meta, status, consentimento_biometria,
  consentimento_biometria_em, consentimento_imagem, termo_aptidao_fisica,
  ativado_em, created_at
) on public.alunos to authenticated;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'ct-class-photos',
  'ct-class-photos',
  false,
  10485760,
  array['image/jpeg', 'image/png', 'image/webp']
)
on conflict (id) do update
set public = false,
    file_size_limit = excluded.file_size_limit,
    allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists ct_class_photos_select_same_ct on storage.objects;
create policy ct_class_photos_select_same_ct on storage.objects
  for select to authenticated
  using (
    bucket_id = 'ct-class-photos'
    and (storage.foldername(name))[1] = public.get_my_ct_id()::text
  );

drop policy if exists ct_class_photos_insert_staff on storage.objects;
create policy ct_class_photos_insert_staff on storage.objects
  for insert to authenticated
  with check (
    bucket_id = 'ct-class-photos'
    and (storage.foldername(name))[1] = public.get_my_ct_id()::text
    and public.has_ct_role(array['dono', 'professor'])
    and exists (
      select 1 from public.cts as ct
      where ct.id = public.get_my_ct_id() and ct.tem_chamada_foto
    )
  );

drop policy if exists ct_class_photos_delete_staff on storage.objects;
create policy ct_class_photos_delete_staff on storage.objects
  for delete to authenticated
  using (
    bucket_id = 'ct-class-photos'
    and (storage.foldername(name))[1] = public.get_my_ct_id()::text
    and public.has_ct_role(array['dono', 'professor'])
  );

do $$
declare
  vector_schema name;
begin
  select n.nspname
  into vector_schema
  from pg_extension as e
  join pg_namespace as n on n.oid = e.extnamespace
  where e.extname = 'vector';

  if vector_schema is null then
    raise exception 'The vector extension was not installed';
  end if;

  execute format($ddl$
    create or replace function public.match_aluno_face(
      query_embedding %1$I.vector(128),
      match_threshold double precision default 0.55,
      p_ct_id uuid default public.get_my_ct_id()
    )
    returns table (
      id uuid,
      nome text,
      modalidade text,
      graduacao_atual text,
      status text,
      frequencia_semanal_meta int,
      distancia double precision
    )
    language plpgsql
    stable
    security definer
    set search_path = public, %1$I
    as $function$
    begin
      if auth.uid() is null then
        raise exception 'Authentication required' using errcode = '42501';
      end if;

      if p_ct_id is distinct from public.get_my_ct_id() then
        raise exception 'CT mismatch' using errcode = '42501';
      end if;

      if not public.has_ct_role(array['dono', 'professor']) then
        raise exception 'Only CT staff can match face embeddings' using errcode = '42501';
      end if;

      if not exists (
        select 1 from public.cts as ct
        where ct.id = p_ct_id and (ct.tem_totem_facial or ct.tem_chamada_foto)
      ) then
        raise exception 'Face recognition is not enabled for this CT plan' using errcode = '42501';
      end if;

      if match_threshold is null or match_threshold < 0 or match_threshold > 0.55 then
        raise exception 'match_threshold must be between 0 and 0.55';
      end if;

      return query
      select
        a.id,
        a.nome,
        a.modalidade,
        a.graduacao_atual,
        a.status,
        a.frequencia_semanal_meta,
        (query_embedding <-> a.face_embedding)::double precision as distancia
      from public.alunos as a
      where a.ct_id = p_ct_id
        and a.status = 'ativo'
        and a.face_embedding is not null
        and a.consentimento_biometria
        and a.consentimento_biometria_em is not null
        and query_embedding <-> a.face_embedding < match_threshold
      order by query_embedding <-> a.face_embedding;
    end;
    $function$;
  $ddl$, vector_schema);
end
$$;

create or replace function public.enforce_attendance_plan_feature()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.metodo = 'totem_facial'
    and not exists (
      select 1 from public.cts as ct
      where ct.id = new.ct_id and ct.tem_totem_facial
    ) then
    raise exception 'Totem facial is not enabled for this CT plan' using errcode = '42501';
  end if;

  if new.metodo = 'foto_turma'
    and not exists (
      select 1 from public.cts as ct
      where ct.id = new.ct_id and ct.tem_chamada_foto
    ) then
    raise exception 'Photo attendance is not enabled for this CT plan' using errcode = '42501';
  end if;

  return new;
end;
$$;

drop trigger if exists presencas_enforce_plan_feature on public.presencas;
create trigger presencas_enforce_plan_feature
  before insert or update of ct_id, metodo on public.presencas
  for each row execute function public.enforce_attendance_plan_feature();

create or replace function public.enforce_biometric_plan_feature()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.face_embedding is not null
    and not exists (
      select 1 from public.cts as ct
      where ct.id = new.ct_id and (ct.tem_totem_facial or ct.tem_chamada_foto)
    ) then
    raise exception 'Facial biometrics are not enabled for this CT plan' using errcode = '42501';
  end if;

  return new;
end;
$$;

drop trigger if exists alunos_enforce_biometric_plan_feature on public.alunos;
create trigger alunos_enforce_biometric_plan_feature
  before insert or update of ct_id, face_embedding on public.alunos
  for each row execute function public.enforce_biometric_plan_feature();

commit;
