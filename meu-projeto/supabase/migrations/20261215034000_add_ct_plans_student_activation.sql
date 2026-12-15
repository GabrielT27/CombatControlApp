begin;

alter table public.cts
  add column if not exists plano text not null default 'starter',
  add column if not exists preco_mensal numeric(10, 2) not null default 99.90,
  add column if not exists limite_alunos integer default 50,
  add column if not exists limite_professores integer default 1,
  add column if not exists tem_chamada_foto boolean not null default false,
  add column if not exists tem_totem_facial boolean not null default false,
  add column if not exists tem_landing_page boolean not null default false,
  add column if not exists logo_url text;

alter table public.cts
  drop constraint if exists cts_plano_check,
  add constraint cts_plano_check
    check (plano in ('starter', 'pro', 'master'));

alter table public.cts
  drop constraint if exists cts_plan_configuration_check,
  add constraint cts_plan_configuration_check
    check (
      (
        plano = 'starter'
        and preco_mensal = 99.90
        and limite_alunos = 50
        and limite_professores = 1
        and tem_chamada_foto is false
        and tem_totem_facial is false
        and tem_landing_page is false
      )
      or (
        plano = 'pro'
        and preco_mensal = 199.90
        and limite_alunos = 150
        and limite_professores = 3
        and tem_chamada_foto is true
        and tem_totem_facial is false
        and tem_landing_page is true
      )
      or (
        plano = 'master'
        and preco_mensal = 299.90
        and limite_alunos is null
        and limite_professores is null
        and tem_chamada_foto is true
        and tem_totem_facial is true
        and tem_landing_page is true
      )
    );

create or replace function public.set_ct_plan_configuration()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  case new.plano
    when 'starter' then
      new.preco_mensal := 99.90;
      new.limite_alunos := 50;
      new.limite_professores := 1;
      new.tem_chamada_foto := false;
      new.tem_totem_facial := false;
      new.tem_landing_page := false;
    when 'pro' then
      new.preco_mensal := 199.90;
      new.limite_alunos := 150;
      new.limite_professores := 3;
      new.tem_chamada_foto := true;
      new.tem_totem_facial := false;
      new.tem_landing_page := true;
    when 'master' then
      new.preco_mensal := 299.90;
      new.limite_alunos := null;
      new.limite_professores := null;
      new.tem_chamada_foto := true;
      new.tem_totem_facial := true;
      new.tem_landing_page := true;
    else
      raise exception 'Plano app.combate inválido: %', new.plano;
  end case;

  return new;
end;
$$;

drop trigger if exists cts_set_plan_configuration_insert on public.cts;
create trigger cts_set_plan_configuration_insert
  before insert on public.cts
  for each row execute function public.set_ct_plan_configuration();

drop trigger if exists cts_set_plan_configuration_update on public.cts;
create trigger cts_set_plan_configuration_update
  before update of plano on public.cts
  for each row execute function public.set_ct_plan_configuration();

alter table public.cts
  drop constraint if exists cts_limite_alunos_positive_check,
  add constraint cts_limite_alunos_positive_check
    check (limite_alunos is null or limite_alunos >= 0),
  drop constraint if exists cts_limite_professores_positive_check,
  add constraint cts_limite_professores_positive_check
    check (limite_professores is null or limite_professores >= 0);

alter table public.alunos
  add column if not exists ativado_em timestamptz;

update public.alunos as a
set ativado_em = u.email_confirmed_at
from auth.users as u
where u.id = a.user_id
  and u.email_confirmed_at is not null
  and a.ativado_em is null;

create or replace function public.mark_student_activated()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.email_confirmed_at is not null then
    update public.alunos
    set ativado_em = coalesce(new.email_confirmed_at, now())
    where user_id = new.id
      and ativado_em is null;
  end if;

  return new;
end;
$$;

revoke all on function public.mark_student_activated() from public, anon, authenticated;

drop trigger if exists app_combate_mark_student_activated on auth.users;
create trigger app_combate_mark_student_activated
  after update of email_confirmed_at on auth.users
  for each row
  when (old.email_confirmed_at is null and new.email_confirmed_at is not null)
  execute function public.mark_student_activated();

create or replace function public.enforce_ct_student_limit()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  student_limit integer;
  current_students bigint;
begin
  if new.status <> 'ativo' then
    return new;
  end if;

  if tg_op = 'UPDATE'
    and new.ct_id = old.ct_id
    and new.status = old.status
  then
    return new;
  end if;

  select c.limite_alunos
  into student_limit
  from public.cts as c
  where c.id = new.ct_id
  for update;

  if student_limit is null then
    return new;
  end if;

  select count(*)
  into current_students
  from public.alunos as a
  where a.ct_id = new.ct_id
    and a.status = 'ativo'
    and (tg_op = 'INSERT' or a.id <> new.id);

  if current_students >= student_limit then
    raise exception using
      errcode = '23514',
      message = format(
        'APP_COMBATE_LIMIT: O plano %s permite até %s alunos ativos.',
        (select c.plano from public.cts as c where c.id = new.ct_id),
        student_limit
      );
  end if;

  return new;
end;
$$;

revoke all on function public.enforce_ct_student_limit() from public, anon, authenticated;

drop trigger if exists app_combate_enforce_ct_student_limit on public.alunos;
create trigger app_combate_enforce_ct_student_limit
  before insert or update of ct_id, status on public.alunos
  for each row execute function public.enforce_ct_student_limit();

create or replace function public.enforce_ct_professor_limit()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  professor_limit integer;
  current_professors bigint;
begin
  if new.role <> 'professor' then
    return new;
  end if;

  if tg_op = 'UPDATE'
    and new.ct_id = old.ct_id
    and new.role = old.role
  then
    return new;
  end if;

  select c.limite_professores
  into professor_limit
  from public.cts as c
  where c.id = new.ct_id
  for update;

  if professor_limit is null then
    return new;
  end if;

  select count(*)
  into current_professors
  from public.perfis as p
  where p.ct_id = new.ct_id
    and p.role = 'professor'
    and (tg_op = 'INSERT' or p.id <> new.id);

  if current_professors >= professor_limit then
    raise exception using
      errcode = '23514',
      message = format(
        'APP_COMBATE_LIMIT: O plano %s permite até %s professor(es).',
        (select c.plano from public.cts as c where c.id = new.ct_id),
        professor_limit
      );
  end if;

  return new;
end;
$$;

revoke all on function public.enforce_ct_professor_limit() from public, anon, authenticated;

drop trigger if exists app_combate_enforce_ct_professor_limit on public.perfis;
create trigger app_combate_enforce_ct_professor_limit
  before insert or update of ct_id, role on public.perfis
  for each row execute function public.enforce_ct_professor_limit();

grant update (logo_url) on public.cts to authenticated;

commit;
