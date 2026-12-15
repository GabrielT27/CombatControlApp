begin;

create or replace function public.promote_students(p_promotions jsonb)
returns void
language plpgsql
security invoker
set search_path = public
as $$
declare
  promotion jsonb;
  target_student public.alunos%rowtype;
  target_rank text;
  target_degrees integer;
  target_date date;
  target_notes text;
begin
  if not public.has_ct_role(array['dono', 'professor']) then
    raise exception 'Only CT staff can register graduations'
      using errcode = '42501';
  end if;

  if p_promotions is null or jsonb_typeof(p_promotions) <> 'array' then
    raise exception 'Promotions must be provided as an array'
      using errcode = '22023';
  end if;

  if jsonb_array_length(p_promotions) = 0 then
    raise exception 'At least one promotion is required'
      using errcode = '22023';
  end if;

  if exists (
    select 1
    from jsonb_array_elements(p_promotions) as item(value)
    group by value ->> 'aluno_id'
    having count(*) > 1
  ) then
    raise exception 'A student can only be promoted once per batch'
      using errcode = '22023';
  end if;

  for promotion in select value from jsonb_array_elements(p_promotions)
  loop
    if jsonb_typeof(promotion) <> 'object' then
      raise exception 'Each promotion must be an object'
        using errcode = '22023';
    end if;

    target_rank := nullif(btrim(promotion ->> 'faixa_prajied'), '');
    target_degrees := (promotion ->> 'graus')::integer;
    target_date := coalesce(nullif(promotion ->> 'data_conquista', '')::date, current_date);
    target_notes := nullif(btrim(promotion ->> 'observacoes'), '');

    if target_rank is null or target_degrees is null or target_degrees not between 0 and 4 then
      raise exception 'Graduation rank and valid degrees are required'
        using errcode = '22023';
    end if;

    select *
    into target_student
    from public.alunos
    where id = (promotion ->> 'aluno_id')::uuid
      and ct_id = public.get_my_ct_id()
      and status = 'ativo'
    for update;

    if not found then
      raise exception 'An active student in this CT was not found'
        using errcode = 'P0002';
    end if;

    insert into public.graduacoes (
      ct_id, aluno_id, modalidade, faixa_prajied, graus, data_conquista, observacoes
    ) values (
      target_student.ct_id,
      target_student.id,
      target_student.modalidade,
      target_rank,
      target_degrees,
      target_date,
      target_notes
    );

    update public.alunos
    set graduacao_atual = target_rank,
        graus_atuais = target_degrees,
        data_ultima_graduacao = target_date
    where id = target_student.id
      and ct_id = target_student.ct_id;
  end loop;
end;
$$;

revoke all on function public.promote_students(jsonb) from public, anon;
grant execute on function public.promote_students(jsonb) to authenticated;

commit;
