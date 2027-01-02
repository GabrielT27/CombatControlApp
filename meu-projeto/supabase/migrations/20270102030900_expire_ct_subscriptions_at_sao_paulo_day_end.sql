begin;

create or replace function public.get_my_ct_id()
returns uuid
language sql
stable
security definer
set search_path = ''
as $$
  select profile.ct_id
  from public.perfis as profile
  join public.cts as ct on ct.id = profile.ct_id
  where profile.id = auth.uid()
    and profile.ativo
    and ct.status_assinatura <> 'suspenso'
    and (
      ct.plano_valido_ate is null
      or pg_catalog.now() < (
        ((ct.plano_valido_ate at time zone 'America/Sao_Paulo')::date + 1)::timestamp
          at time zone 'America/Sao_Paulo'
      )
    )
  limit 1
$$;

create or replace function public.get_my_subscription_status()
returns text
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  subscription_status text;
  plan_valid_until timestamptz;
begin
  if auth.uid() is null then
    raise exception 'É necessário estar autenticado.'
      using errcode = '28000';
  end if;

  select ct.status_assinatura, ct.plano_valido_ate
  into subscription_status, plan_valid_until
  from public.perfis as profile
  join public.cts as ct on ct.id = profile.ct_id
  where profile.id = auth.uid()
    and profile.ativo;

  if subscription_status is null then
    raise exception 'Não há um perfil ativo associado a esta conta.'
      using errcode = '42501';
  end if;

  if subscription_status = 'suspenso' then
    return subscription_status;
  end if;

  if plan_valid_until is not null
    and pg_catalog.now() >= (
      ((plan_valid_until at time zone 'America/Sao_Paulo')::date + 1)::timestamp
        at time zone 'America/Sao_Paulo'
    )
  then
    return 'vencido';
  end if;

  return subscription_status;
end;
$$;

commit;
