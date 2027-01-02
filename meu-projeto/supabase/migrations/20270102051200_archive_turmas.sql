alter table public.turmas
  add column if not exists ativa boolean not null default true;

drop policy if exists turmas_delete_staff on public.turmas;
