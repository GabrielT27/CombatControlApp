begin;

create schema if not exists extensions;
create extension if not exists pgcrypto with schema extensions;
create extension if not exists vector with schema extensions;

create table if not exists public.cts (
  id uuid primary key default gen_random_uuid(),
  nome text not null,
  razao_social text,
  cnpj_cpf text,
  telefone text,
  email_dpo text,
  endereco text,
  modalidades_ativas text[] not null default array['Muay Thai', 'Jiu-Jitsu', 'Kickboxing', 'MMA']::text[],
  dias_tolerancia_totem int not null default 5,
  regras_graduacao jsonb not null default '{}'::jsonb,
  ativo boolean not null default true,
  created_at timestamptz not null default now()
);

create table if not exists public.perfis (
  id uuid primary key references auth.users(id) on delete cascade,
  ct_id uuid not null references public.cts(id) on delete cascade,
  nome text not null,
  role text not null check (role in ('dono', 'professor', 'aluno')),
  created_at timestamptz not null default now()
);

create or replace function public.get_my_ct_id()
returns uuid
language sql
stable
security definer
set search_path = public
as $$
  select p.ct_id
  from public.perfis as p
  where p.id = auth.uid()
  limit 1
$$;

create or replace function public.has_ct_role(allowed_roles text[])
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.perfis as p
    where p.id = auth.uid()
      and p.ct_id = public.get_my_ct_id()
      and p.role = any (allowed_roles)
  )
$$;

create table if not exists public.alunos (
  id uuid primary key default gen_random_uuid(),
  ct_id uuid not null references public.cts(id) on delete cascade,
  user_id uuid references auth.users(id) on delete set null,
  nome text not null,
  telefone text,
  cpf text,
  data_nascimento date,
  categoria_idade text not null default 'adulto' check (categoria_idade in ('adulto', 'infantil')),
  modalidade text not null,
  graduacao_atual text not null default 'Iniciante',
  graus_atuais int not null default 0,
  data_ultima_graduacao date default current_date,
  plano_nome text default 'Mensal',
  frequencia_semanal_meta int not null default 3,
  status text not null default 'ativo' check (status in ('ativo', 'inativo', 'trancado')),
  consentimento_biometria boolean not null default false,
  consentimento_biometria_em timestamptz,
  consentimento_imagem boolean not null default false,
  termo_aptidao_fisica boolean not null default false,
  created_at timestamptz not null default now()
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

  execute format(
    'alter table public.alunos add column if not exists face_embedding %I.vector(128)',
    vector_schema
  );
end
$$;

do $$
begin
  if not exists (
    select 1
    from pg_constraint
    where conname = 'alunos_biometria_consentida_check'
      and conrelid = 'public.alunos'::regclass
  ) then
    alter table public.alunos
      add constraint alunos_biometria_consentida_check
      check (consentimento_biometria or face_embedding is null);
  end if;

  if not exists (
    select 1
    from pg_constraint
    where conname = 'alunos_biometria_data_consentimento_check'
      and conrelid = 'public.alunos'::regclass
  ) then
    alter table public.alunos
      add constraint alunos_biometria_data_consentimento_check
      check (not consentimento_biometria or consentimento_biometria_em is not null);
  end if;
end
$$;

create table if not exists public.turmas (
  id uuid primary key default gen_random_uuid(),
  ct_id uuid not null references public.cts(id) on delete cascade,
  nome text not null,
  modalidade text not null,
  dias_semana text[] not null default '{}'::text[],
  horario_inicio time not null,
  horario_fim time not null,
  professor_id uuid references public.perfis(id) on delete set null,
  created_at timestamptz not null default now()
);

create table if not exists public.presencas (
  id uuid primary key default gen_random_uuid(),
  ct_id uuid not null references public.cts(id) on delete cascade,
  aluno_id uuid not null references public.alunos(id) on delete cascade,
  turma_id uuid references public.turmas(id) on delete set null,
  data date not null default current_date,
  metodo text not null check (metodo in ('totem_facial', 'foto_turma', 'manual')),
  confianca double precision,
  duracao_minutos int not null default 60,
  percepcao_esforco int check (percepcao_esforco between 1 and 10),
  anotacoes_tecnicas text,
  unique nulls not distinct (aluno_id, turma_id, data),
  created_at timestamptz not null default now()
);

create table if not exists public.mensalidades (
  id uuid primary key default gen_random_uuid(),
  ct_id uuid not null references public.cts(id) on delete cascade,
  aluno_id uuid not null references public.alunos(id) on delete cascade,
  valor numeric(10, 2) not null,
  forma_pagamento text check (forma_pagamento in ('pix', 'cartao', 'dinheiro', 'boleto')),
  data_vencimento date not null,
  data_pagamento date,
  status text not null default 'pendente' check (status in ('pago', 'pendente', 'atrasado')),
  created_at timestamptz not null default now()
);

create table if not exists public.vendas (
  id uuid primary key default gen_random_uuid(),
  ct_id uuid not null references public.cts(id) on delete cascade,
  aluno_id uuid references public.alunos(id) on delete set null,
  descricao text not null,
  categoria text not null default 'equipamento',
  valor numeric(10, 2) not null,
  forma_pagamento text not null default 'pix' check (forma_pagamento in ('pix', 'cartao', 'dinheiro')),
  data_venda date not null default current_date,
  created_at timestamptz not null default now()
);

create table if not exists public.graduacoes (
  id uuid primary key default gen_random_uuid(),
  ct_id uuid not null references public.cts(id) on delete cascade,
  aluno_id uuid not null references public.alunos(id) on delete cascade,
  modalidade text not null,
  faixa_prajied text not null,
  graus int not null default 0,
  data_conquista date not null default current_date,
  observacoes text,
  created_at timestamptz not null default now()
);

create table if not exists public.comunicados (
  id uuid primary key default gen_random_uuid(),
  ct_id uuid not null references public.cts(id) on delete cascade,
  titulo text not null,
  conteudo text not null,
  imagem_url text,
  data_evento date,
  fixado boolean not null default false,
  created_at timestamptz not null default now()
);

create table if not exists public.treinos_cronometro (
  id uuid primary key default gen_random_uuid(),
  ct_id uuid not null default public.get_my_ct_id() references public.cts(id) on delete cascade,
  aluno_id uuid not null references public.alunos(id) on delete cascade,
  modalidade text not null,
  duracao_minutos int not null,
  rounds_concluidos int not null default 1,
  nivel_intensidade text not null default 'Amador',
  percepcao_esforco int check (percepcao_esforco between 1 and 10),
  anotacoes_tecnicas text,
  data_treino timestamptz not null default now(),
  created_at timestamptz not null default now()
);

create or replace function public.ensure_related_record_same_ct()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  related_id uuid;
  related_ct_id uuid;
  related_table text := tg_argv[0];
  related_column text := tg_argv[1];
begin
  related_id := nullif(to_jsonb(new) ->> related_column, '')::uuid;
  if related_id is null then
    return new;
  end if;

  execute format('select ct_id from public.%I where id = $1', related_table)
    into related_ct_id
    using related_id;

  if related_ct_id is distinct from new.ct_id then
    raise exception 'Referenced %.% must belong to the same CT', related_table, related_column
      using errcode = '23514';
  end if;

  return new;
end;
$$;

drop trigger if exists app_combate_aluno_user_same_ct on public.alunos;
create trigger app_combate_aluno_user_same_ct
  before insert or update on public.alunos
  for each row execute function public.ensure_related_record_same_ct('perfis', 'user_id');

drop trigger if exists app_combate_turma_professor_same_ct on public.turmas;
create trigger app_combate_turma_professor_same_ct
  before insert or update on public.turmas
  for each row execute function public.ensure_related_record_same_ct('perfis', 'professor_id');

drop trigger if exists app_combate_presenca_aluno_same_ct on public.presencas;
create trigger app_combate_presenca_aluno_same_ct
  before insert or update on public.presencas
  for each row execute function public.ensure_related_record_same_ct('alunos', 'aluno_id');

drop trigger if exists app_combate_presenca_turma_same_ct on public.presencas;
create trigger app_combate_presenca_turma_same_ct
  before insert or update on public.presencas
  for each row execute function public.ensure_related_record_same_ct('turmas', 'turma_id');

drop trigger if exists app_combate_mensalidade_aluno_same_ct on public.mensalidades;
create trigger app_combate_mensalidade_aluno_same_ct
  before insert or update on public.mensalidades
  for each row execute function public.ensure_related_record_same_ct('alunos', 'aluno_id');

drop trigger if exists app_combate_venda_aluno_same_ct on public.vendas;
create trigger app_combate_venda_aluno_same_ct
  before insert or update on public.vendas
  for each row execute function public.ensure_related_record_same_ct('alunos', 'aluno_id');

drop trigger if exists app_combate_graduacao_aluno_same_ct on public.graduacoes;
create trigger app_combate_graduacao_aluno_same_ct
  before insert or update on public.graduacoes
  for each row execute function public.ensure_related_record_same_ct('alunos', 'aluno_id');

drop trigger if exists app_combate_treino_aluno_same_ct on public.treinos_cronometro;
create trigger app_combate_treino_aluno_same_ct
  before insert or update on public.treinos_cronometro
  for each row execute function public.ensure_related_record_same_ct('alunos', 'aluno_id');

create index if not exists perfis_ct_id_idx on public.perfis (ct_id);
create index if not exists alunos_ct_id_idx on public.alunos (ct_id);
create index if not exists alunos_user_id_idx on public.alunos (user_id) where user_id is not null;
create index if not exists turmas_ct_id_idx on public.turmas (ct_id);
create index if not exists presencas_ct_data_idx on public.presencas (ct_id, data desc);
create index if not exists presencas_aluno_data_idx on public.presencas (aluno_id, data desc);
create index if not exists mensalidades_ct_vencimento_idx on public.mensalidades (ct_id, data_vencimento);
create index if not exists vendas_ct_data_idx on public.vendas (ct_id, data_venda desc);
create index if not exists graduacoes_aluno_data_idx on public.graduacoes (aluno_id, data_conquista desc);
create index if not exists comunicados_ct_data_idx on public.comunicados (ct_id, data_evento desc);
create index if not exists treinos_cronometro_aluno_data_idx on public.treinos_cronometro (aluno_id, data_treino desc);

create or replace function public.handle_new_auth_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  trusted_ct_id_text text;
  trusted_role text;
  new_ct_id uuid;
  display_name text;
begin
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
      raise exception 'ct_id and role cannot be trusted from raw_user_meta_data; set them through a server-authorized invite';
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

do $$
begin
  if exists (
    select 1
    from pg_trigger
    where tgname = 'on_auth_user_created'
      and tgrelid = 'auth.users'::regclass
      and not tgisinternal
  ) then
    raise exception 'Trigger auth.users.on_auth_user_created already exists; inspect it before replacing';
  end if;

  execute 'create trigger on_auth_user_created
    after insert on auth.users
    for each row execute function public.handle_new_auth_user()';
end
$$;

alter table public.cts enable row level security;
alter table public.perfis enable row level security;
alter table public.alunos enable row level security;
alter table public.turmas enable row level security;
alter table public.presencas enable row level security;
alter table public.mensalidades enable row level security;
alter table public.vendas enable row level security;
alter table public.graduacoes enable row level security;
alter table public.comunicados enable row level security;
alter table public.treinos_cronometro enable row level security;

revoke all on public.cts, public.perfis, public.alunos, public.turmas,
  public.presencas, public.mensalidades, public.vendas, public.graduacoes,
  public.comunicados, public.treinos_cronometro
from public, anon, authenticated;

grant select on public.cts to authenticated;
grant update (
  nome, razao_social, cnpj_cpf, telefone, email_dpo, endereco,
  modalidades_ativas, dias_tolerancia_totem, regras_graduacao, ativo
) on public.cts to authenticated;

grant select on public.perfis to authenticated;
grant update (nome) on public.perfis to authenticated;

grant select, insert, update, delete on public.alunos, public.turmas,
  public.presencas, public.mensalidades, public.vendas, public.graduacoes,
  public.comunicados, public.treinos_cronometro to authenticated;

drop policy if exists cts_select_my_ct on public.cts;
create policy cts_select_my_ct on public.cts
  for select to authenticated
  using (id = public.get_my_ct_id());

drop policy if exists cts_update_dono on public.cts;
create policy cts_update_dono on public.cts
  for update to authenticated
  using (id = public.get_my_ct_id() and public.has_ct_role(array['dono']))
  with check (id = public.get_my_ct_id() and public.has_ct_role(array['dono']));

drop policy if exists perfis_select_own_or_staff on public.perfis;
create policy perfis_select_own_or_staff on public.perfis
  for select to authenticated
  using (
    id = auth.uid()
    or (
      ct_id = public.get_my_ct_id()
      and public.has_ct_role(array['dono', 'professor'])
    )
  );

drop policy if exists perfis_update_own_name on public.perfis;
create policy perfis_update_own_name on public.perfis
  for update to authenticated
  using (id = auth.uid() and ct_id = public.get_my_ct_id())
  with check (id = auth.uid() and ct_id = public.get_my_ct_id());

drop policy if exists alunos_select_staff_or_self on public.alunos;
create policy alunos_select_staff_or_self on public.alunos
  for select to authenticated
  using (
    ct_id = public.get_my_ct_id()
    and (
      public.has_ct_role(array['dono', 'professor'])
      or user_id = auth.uid()
    )
  );

drop policy if exists alunos_insert_staff on public.alunos;
create policy alunos_insert_staff on public.alunos
  for insert to authenticated
  with check (ct_id = public.get_my_ct_id() and public.has_ct_role(array['dono', 'professor']));

drop policy if exists alunos_update_staff on public.alunos;
create policy alunos_update_staff on public.alunos
  for update to authenticated
  using (ct_id = public.get_my_ct_id() and public.has_ct_role(array['dono', 'professor']))
  with check (ct_id = public.get_my_ct_id() and public.has_ct_role(array['dono', 'professor']));

drop policy if exists alunos_delete_staff on public.alunos;
create policy alunos_delete_staff on public.alunos
  for delete to authenticated
  using (ct_id = public.get_my_ct_id() and public.has_ct_role(array['dono', 'professor']));

drop policy if exists turmas_select_ct on public.turmas;
create policy turmas_select_ct on public.turmas
  for select to authenticated
  using (ct_id = public.get_my_ct_id());

drop policy if exists turmas_insert_staff on public.turmas;
create policy turmas_insert_staff on public.turmas
  for insert to authenticated
  with check (ct_id = public.get_my_ct_id() and public.has_ct_role(array['dono', 'professor']));

drop policy if exists turmas_update_staff on public.turmas;
create policy turmas_update_staff on public.turmas
  for update to authenticated
  using (ct_id = public.get_my_ct_id() and public.has_ct_role(array['dono', 'professor']))
  with check (ct_id = public.get_my_ct_id() and public.has_ct_role(array['dono', 'professor']));

drop policy if exists turmas_delete_staff on public.turmas;
create policy turmas_delete_staff on public.turmas
  for delete to authenticated
  using (ct_id = public.get_my_ct_id() and public.has_ct_role(array['dono', 'professor']));

drop policy if exists presencas_select_staff_or_self on public.presencas;
create policy presencas_select_staff_or_self on public.presencas
  for select to authenticated
  using (
    ct_id = public.get_my_ct_id()
    and (
      public.has_ct_role(array['dono', 'professor'])
      or exists (
        select 1 from public.alunos as a
        where a.id = presencas.aluno_id and a.user_id = auth.uid()
      )
    )
  );

drop policy if exists presencas_insert_staff on public.presencas;
create policy presencas_insert_staff on public.presencas
  for insert to authenticated
  with check (ct_id = public.get_my_ct_id() and public.has_ct_role(array['dono', 'professor']));

drop policy if exists presencas_update_staff on public.presencas;
create policy presencas_update_staff on public.presencas
  for update to authenticated
  using (ct_id = public.get_my_ct_id() and public.has_ct_role(array['dono', 'professor']))
  with check (ct_id = public.get_my_ct_id() and public.has_ct_role(array['dono', 'professor']));

drop policy if exists presencas_delete_staff on public.presencas;
create policy presencas_delete_staff on public.presencas
  for delete to authenticated
  using (ct_id = public.get_my_ct_id() and public.has_ct_role(array['dono', 'professor']));

drop policy if exists mensalidades_select_staff_or_self on public.mensalidades;
create policy mensalidades_select_staff_or_self on public.mensalidades
  for select to authenticated
  using (
    ct_id = public.get_my_ct_id()
    and (
      public.has_ct_role(array['dono', 'professor'])
      or exists (
        select 1 from public.alunos as a
        where a.id = mensalidades.aluno_id and a.user_id = auth.uid()
      )
    )
  );

drop policy if exists mensalidades_insert_staff on public.mensalidades;
create policy mensalidades_insert_staff on public.mensalidades
  for insert to authenticated
  with check (ct_id = public.get_my_ct_id() and public.has_ct_role(array['dono', 'professor']));

drop policy if exists mensalidades_update_staff on public.mensalidades;
create policy mensalidades_update_staff on public.mensalidades
  for update to authenticated
  using (ct_id = public.get_my_ct_id() and public.has_ct_role(array['dono', 'professor']))
  with check (ct_id = public.get_my_ct_id() and public.has_ct_role(array['dono', 'professor']));

drop policy if exists mensalidades_delete_staff on public.mensalidades;
create policy mensalidades_delete_staff on public.mensalidades
  for delete to authenticated
  using (ct_id = public.get_my_ct_id() and public.has_ct_role(array['dono', 'professor']));

drop policy if exists vendas_select_staff on public.vendas;
create policy vendas_select_staff on public.vendas
  for select to authenticated
  using (ct_id = public.get_my_ct_id() and public.has_ct_role(array['dono', 'professor']));

drop policy if exists vendas_insert_staff on public.vendas;
create policy vendas_insert_staff on public.vendas
  for insert to authenticated
  with check (ct_id = public.get_my_ct_id() and public.has_ct_role(array['dono', 'professor']));

drop policy if exists vendas_update_staff on public.vendas;
create policy vendas_update_staff on public.vendas
  for update to authenticated
  using (ct_id = public.get_my_ct_id() and public.has_ct_role(array['dono', 'professor']))
  with check (ct_id = public.get_my_ct_id() and public.has_ct_role(array['dono', 'professor']));

drop policy if exists vendas_delete_staff on public.vendas;
create policy vendas_delete_staff on public.vendas
  for delete to authenticated
  using (ct_id = public.get_my_ct_id() and public.has_ct_role(array['dono', 'professor']));

drop policy if exists graduacoes_select_staff_or_self on public.graduacoes;
create policy graduacoes_select_staff_or_self on public.graduacoes
  for select to authenticated
  using (
    ct_id = public.get_my_ct_id()
    and (
      public.has_ct_role(array['dono', 'professor'])
      or exists (
        select 1 from public.alunos as a
        where a.id = graduacoes.aluno_id and a.user_id = auth.uid()
      )
    )
  );

drop policy if exists graduacoes_insert_staff on public.graduacoes;
create policy graduacoes_insert_staff on public.graduacoes
  for insert to authenticated
  with check (ct_id = public.get_my_ct_id() and public.has_ct_role(array['dono', 'professor']));

drop policy if exists graduacoes_update_staff on public.graduacoes;
create policy graduacoes_update_staff on public.graduacoes
  for update to authenticated
  using (ct_id = public.get_my_ct_id() and public.has_ct_role(array['dono', 'professor']))
  with check (ct_id = public.get_my_ct_id() and public.has_ct_role(array['dono', 'professor']));

drop policy if exists graduacoes_delete_staff on public.graduacoes;
create policy graduacoes_delete_staff on public.graduacoes
  for delete to authenticated
  using (ct_id = public.get_my_ct_id() and public.has_ct_role(array['dono', 'professor']));

drop policy if exists comunicados_select_ct on public.comunicados;
create policy comunicados_select_ct on public.comunicados
  for select to authenticated
  using (ct_id = public.get_my_ct_id());

drop policy if exists comunicados_insert_staff on public.comunicados;
create policy comunicados_insert_staff on public.comunicados
  for insert to authenticated
  with check (ct_id = public.get_my_ct_id() and public.has_ct_role(array['dono', 'professor']));

drop policy if exists comunicados_update_staff on public.comunicados;
create policy comunicados_update_staff on public.comunicados
  for update to authenticated
  using (ct_id = public.get_my_ct_id() and public.has_ct_role(array['dono', 'professor']))
  with check (ct_id = public.get_my_ct_id() and public.has_ct_role(array['dono', 'professor']));

drop policy if exists comunicados_delete_staff on public.comunicados;
create policy comunicados_delete_staff on public.comunicados
  for delete to authenticated
  using (ct_id = public.get_my_ct_id() and public.has_ct_role(array['dono', 'professor']));

drop policy if exists treinos_select_staff_or_self on public.treinos_cronometro;
create policy treinos_select_staff_or_self on public.treinos_cronometro
  for select to authenticated
  using (
    ct_id = public.get_my_ct_id()
    and (
      public.has_ct_role(array['dono', 'professor'])
      or exists (
        select 1 from public.alunos as a
        where a.id = treinos_cronometro.aluno_id and a.user_id = auth.uid()
      )
    )
  );

drop policy if exists treinos_insert_staff_or_self on public.treinos_cronometro;
create policy treinos_insert_staff_or_self on public.treinos_cronometro
  for insert to authenticated
  with check (
    ct_id = public.get_my_ct_id()
    and (
      public.has_ct_role(array['dono', 'professor'])
      or exists (
        select 1 from public.alunos as a
        where a.id = treinos_cronometro.aluno_id
          and a.user_id = auth.uid()
          and a.ct_id = public.get_my_ct_id()
      )
    )
  );

drop policy if exists treinos_update_staff_or_self on public.treinos_cronometro;
create policy treinos_update_staff_or_self on public.treinos_cronometro
  for update to authenticated
  using (
    ct_id = public.get_my_ct_id()
    and (
      public.has_ct_role(array['dono', 'professor'])
      or exists (
        select 1 from public.alunos as a
        where a.id = treinos_cronometro.aluno_id
          and a.user_id = auth.uid()
          and a.ct_id = public.get_my_ct_id()
      )
    )
  )
  with check (
    ct_id = public.get_my_ct_id()
    and (
      public.has_ct_role(array['dono', 'professor'])
      or exists (
        select 1 from public.alunos as a
        where a.id = treinos_cronometro.aluno_id
          and a.user_id = auth.uid()
          and a.ct_id = public.get_my_ct_id()
      )
    )
  );

drop policy if exists treinos_delete_staff_or_self on public.treinos_cronometro;
create policy treinos_delete_staff_or_self on public.treinos_cronometro
  for delete to authenticated
  using (
    ct_id = public.get_my_ct_id()
    and (
      public.has_ct_role(array['dono', 'professor'])
      or exists (
        select 1 from public.alunos as a
        where a.id = treinos_cronometro.aluno_id
          and a.user_id = auth.uid()
          and a.ct_id = public.get_my_ct_id()
      )
    )
  );

revoke all on function public.get_my_ct_id() from public, anon;
revoke all on function public.has_ct_role(text[]) from public, anon;
revoke all on function public.handle_new_auth_user() from public, anon, authenticated;
revoke all on function public.ensure_related_record_same_ct() from public, anon, authenticated;
grant execute on function public.get_my_ct_id() to authenticated;
grant execute on function public.has_ct_role(text[]) to authenticated;

do $$
declare
  vector_schema name;
begin
  select n.nspname
  into vector_schema
  from pg_extension as e
  join pg_namespace as n on n.oid = e.extnamespace
  where e.extname = 'vector';

  execute format(
    'create index if not exists alunos_face_embedding_hnsw_idx
     on public.alunos using hnsw (face_embedding %I.vector_l2_ops)
     where face_embedding is not null and consentimento_biometria',
    vector_schema
  );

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

do $$
declare
  vector_schema name;
begin
  select n.nspname
  into vector_schema
  from pg_extension as e
  join pg_namespace as n on n.oid = e.extnamespace
  where e.extname = 'vector';

  execute format(
    'revoke all on function public.match_aluno_face(%I.vector, double precision, uuid) from public, anon',
    vector_schema
  );
  execute format(
    'grant execute on function public.match_aluno_face(%I.vector, double precision, uuid) to authenticated',
    vector_schema
  );
  execute format('grant usage on schema %I to authenticated', vector_schema);
end
$$;

commit;
