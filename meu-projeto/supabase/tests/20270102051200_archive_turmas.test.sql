begin;

select plan(5);

insert into public.cts (id, nome)
values ('20000000-0000-4000-8000-000000000001', 'Class archive test');

insert into auth.users (
  id,
  aud,
  role,
  email,
  raw_app_meta_data,
  raw_user_meta_data
)
values (
  '20000000-0000-4000-8000-000000000002',
  'authenticated',
  'authenticated',
  'archive-owner@example.test',
  '{"provider":"google","providers":["google"],"ct_id":"20000000-0000-4000-8000-000000000001","role":"dono"}',
  '{"nome":"Archive Owner"}'
);

insert into public.perfis (id, ct_id, nome, role)
values (
  '20000000-0000-4000-8000-000000000002',
  '20000000-0000-4000-8000-000000000001',
  'Archive Owner',
  'dono'
)
on conflict (id) do nothing;

insert into public.alunos (id, ct_id, nome, modalidade)
values (
  '20000000-0000-4000-8000-000000000003',
  '20000000-0000-4000-8000-000000000001',
  'Archive Student',
  'Muay Thai'
);

insert into public.turmas (
  id,
  ct_id,
  nome,
  modalidade,
  dias_semana,
  horario_inicio,
  horario_fim
)
values (
  '20000000-0000-4000-8000-000000000004',
  '20000000-0000-4000-8000-000000000001',
  'Archive Class',
  'Muay Thai',
  array['segunda'],
  '18:00',
  '19:00'
);

insert into public.presencas (id, ct_id, aluno_id, turma_id, metodo)
values (
  '20000000-0000-4000-8000-000000000005',
  '20000000-0000-4000-8000-000000000001',
  '20000000-0000-4000-8000-000000000003',
  '20000000-0000-4000-8000-000000000004',
  'manual'
);

set local role authenticated;
select set_config('request.jwt.claim.sub', '20000000-0000-4000-8000-000000000002', true);

select is(
  (select ativa from public.turmas where id = '20000000-0000-4000-8000-000000000004'),
  true,
  'new classes are active by default'
);
select lives_ok(
  $$update public.turmas set ativa = false
    where id = '20000000-0000-4000-8000-000000000004'$$,
  'owner can archive a class'
);
select is(
  (select count(*)::integer from public.presencas
    where turma_id = '20000000-0000-4000-8000-000000000004'),
  1,
  'archiving preserves attendance history and class association'
);
select is(
  (with removed as (
    delete from public.turmas
    where id = '20000000-0000-4000-8000-000000000004'
    returning id
  ) select count(*)::integer from removed),
  0,
  'staff cannot hard-delete a class'
);
select is(
  (select count(*)::integer from public.turmas
    where id = '20000000-0000-4000-8000-000000000004' and not ativa),
  1,
  'archived class remains stored'
);

select * from finish();
rollback;
