begin;

select plan(23);

insert into public.cts (id, nome)
values ('10000000-0000-4000-8000-000000000001', 'RLS permissions test');

insert into auth.users (
  id,
  aud,
  role,
  email,
  raw_app_meta_data,
  raw_user_meta_data
)
values
  (
    '10000000-0000-4000-8000-000000000002',
    'authenticated',
    'authenticated',
    'rls-owner@example.test',
    '{"provider":"google","providers":["google"],"ct_id":"10000000-0000-4000-8000-000000000001","role":"dono"}',
    '{"nome":"RLS Owner"}'
  ),
  (
    '10000000-0000-4000-8000-000000000003',
    'authenticated',
    'authenticated',
    'rls-teacher@example.test',
    '{"provider":"google","providers":["google"],"ct_id":"10000000-0000-4000-8000-000000000001","role":"professor"}',
    '{"nome":"RLS Teacher"}'
  );

insert into public.perfis (id, ct_id, nome, role)
values
  ('10000000-0000-4000-8000-000000000002', '10000000-0000-4000-8000-000000000001', 'RLS Owner', 'dono'),
  ('10000000-0000-4000-8000-000000000003', '10000000-0000-4000-8000-000000000001', 'RLS Teacher', 'professor')
on conflict (id) do nothing;

insert into public.alunos (id, ct_id, nome, modalidade)
values (
  '10000000-0000-4000-8000-000000000004',
  '10000000-0000-4000-8000-000000000001',
  'RLS Student',
  'Muay Thai'
);

insert into public.mensalidades (id, ct_id, aluno_id, valor, data_vencimento)
values (
  '10000000-0000-4000-8000-000000000005',
  '10000000-0000-4000-8000-000000000001',
  '10000000-0000-4000-8000-000000000004',
  100,
  current_date
);

insert into public.vendas (id, ct_id, aluno_id, descricao, valor)
values (
  '10000000-0000-4000-8000-000000000006',
  '10000000-0000-4000-8000-000000000001',
  '10000000-0000-4000-8000-000000000004',
  'RLS test sale',
  50
);

insert into public.presencas (ct_id, aluno_id, metodo)
values (
  '10000000-0000-4000-8000-000000000001',
  '10000000-0000-4000-8000-000000000004',
  'manual'
);

set local role authenticated;
select set_config('request.jwt.claim.sub', '10000000-0000-4000-8000-000000000003', true);

select is(
  (select count(*)::integer from public.mensalidades where ct_id = '10000000-0000-4000-8000-000000000001'),
  0,
  'professor cannot read CT mensalidades'
);
select is(
  (select count(*)::integer from public.vendas where ct_id = '10000000-0000-4000-8000-000000000001'),
  0,
  'professor cannot read CT sales'
);
select is(
  (select count(*)::integer from public.get_admin_finance_overview(
    '10000000-0000-4000-8000-000000000001',
    current_date,
    date_trunc('month', current_date)::date,
    true
  )),
  0,
  'professor cannot read the finance overview'
);
select is(
  (select count(*)::integer from public.get_admin_weekly_attendance(
    '10000000-0000-4000-8000-000000000001',
    date_trunc('week', current_date)::date
  )),
  1,
  'professor can read the weekly attendance aggregate for their CT'
);
select throws_ok(
  $$insert into public.mensalidades (ct_id, aluno_id, valor, data_vencimento)
    values ('10000000-0000-4000-8000-000000000001', '10000000-0000-4000-8000-000000000004', 25, current_date)$$,
  '42501',
  'new row violates row-level security policy for table "mensalidades"',
  'professor cannot create a monthly fee'
);
select throws_ok(
  $$insert into public.vendas (ct_id, aluno_id, descricao, valor)
    values ('10000000-0000-4000-8000-000000000001', '10000000-0000-4000-8000-000000000004', 'Blocked sale', 25)$$,
  '42501',
  'new row violates row-level security policy for table "vendas"',
  'professor cannot create a sale'
);
select is(
  (with changed as (
    update public.mensalidades set valor = 101
    where id = '10000000-0000-4000-8000-000000000005'
    returning id
  ) select count(*)::integer from changed),
  0,
  'professor cannot update a monthly fee'
);
select is(
  (with removed as (
    delete from public.mensalidades
    where id = '10000000-0000-4000-8000-000000000005'
    returning id
  ) select count(*)::integer from removed),
  0,
  'professor cannot delete a monthly fee'
);
select is(
  (with changed as (
    update public.vendas set valor = 51
    where id = '10000000-0000-4000-8000-000000000006'
    returning id
  ) select count(*)::integer from changed),
  0,
  'professor cannot update a sale'
);
select is(
  (with removed as (
    delete from public.vendas
    where id = '10000000-0000-4000-8000-000000000006'
    returning id
  ) select count(*)::integer from removed),
  0,
  'professor cannot delete a sale'
);
select is(
  (select count(*)::integer from public.alunos where id = '10000000-0000-4000-8000-000000000004'),
  1,
  'professor can read students in their CT'
);
select lives_ok(
  $$insert into public.alunos (ct_id, nome, modalidade)
    values ('10000000-0000-4000-8000-000000000001', 'RLS Teacher Added Student', 'Muay Thai')$$,
  'professor can create a student'
);
select is(
  (with removed as (
    delete from public.alunos
    where id = '10000000-0000-4000-8000-000000000004'
    returning id
  ) select count(*)::integer from removed),
  0,
  'professor cannot delete a student'
);

select set_config('request.jwt.claim.sub', '10000000-0000-4000-8000-000000000002', true);

select is(
  (select count(*)::integer from public.mensalidades where id = '10000000-0000-4000-8000-000000000005'),
  1,
  'owner can read monthly fees'
);
select is(
  (select count(*)::integer from public.vendas where id = '10000000-0000-4000-8000-000000000006'),
  1,
  'owner can read sales'
);
select is(
  (select count(*)::integer from public.get_admin_finance_overview(
    '10000000-0000-4000-8000-000000000001',
    current_date,
    date_trunc('month', current_date)::date,
    true
  )),
  1,
  'owner can read the finance overview'
);
select lives_ok(
  $$insert into public.mensalidades (ct_id, aluno_id, valor, data_vencimento)
    values ('10000000-0000-4000-8000-000000000001', '10000000-0000-4000-8000-000000000004', 25, current_date)$$,
  'owner can create a monthly fee'
);
select lives_ok(
  $$insert into public.vendas (ct_id, aluno_id, descricao, valor)
    values ('10000000-0000-4000-8000-000000000001', '10000000-0000-4000-8000-000000000004', 'Owner sale', 25)$$,
  'owner can create a sale'
);
select lives_ok(
  $$update public.mensalidades set valor = 110
    where id = '10000000-0000-4000-8000-000000000005'$$,
  'owner can update a monthly fee'
);
select lives_ok(
  $$delete from public.mensalidades
    where id = '10000000-0000-4000-8000-000000000005'$$,
  'owner can delete a monthly fee'
);
select lives_ok(
  $$update public.vendas set valor = 60
    where id = '10000000-0000-4000-8000-000000000006'$$,
  'owner can update a sale'
);
select lives_ok(
  $$delete from public.vendas
    where id = '10000000-0000-4000-8000-000000000006'$$,
  'owner can delete a sale'
);
select lives_ok(
  $$delete from public.alunos
    where id = '10000000-0000-4000-8000-000000000004'$$,
  'owner can delete a student'
);

select * from finish();
rollback;
