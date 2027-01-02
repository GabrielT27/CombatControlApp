begin;

create or replace function public.get_admin_finance_overview(
  p_ct_id uuid,
  p_today date,
  p_chart_start date,
  p_chart_monthly boolean
)
returns table (
  received_this_month numeric,
  open_amount numeric,
  open_count bigint,
  overdue_amount numeric,
  overdue_count bigint,
  sales_this_month numeric,
  payment_pix numeric,
  payment_cartao numeric,
  payment_dinheiro numeric,
  payment_boleto numeric,
  chart_key text,
  chart_amount numeric
)
language sql
stable
security invoker
set search_path = public, pg_temp
as $$
  with accessible_ct as (
    select p_ct_id as id
    where p_ct_id = public.get_my_ct_id()
      and public.has_ct_role(array['dono'])
  ),
  fee_totals as (
    select
      coalesce(sum(fee.valor) filter (
        where fee.status = 'pago'
          and fee.data_pagamento >= date_trunc('month', p_today)::date
          and fee.data_pagamento <= p_today
      ), 0) as received_this_month,
      coalesce(sum(fee.valor) filter (
        where fee.status <> 'pago'
          and fee.data_vencimento >= p_today
      ), 0) as open_amount,
      count(*) filter (
        where fee.status <> 'pago'
          and fee.data_vencimento >= p_today
      ) as open_count,
      coalesce(sum(fee.valor) filter (
        where fee.status <> 'pago'
          and fee.data_vencimento < p_today
      ), 0) as overdue_amount,
      count(*) filter (
        where fee.status <> 'pago'
          and fee.data_vencimento < p_today
      ) as overdue_count
    from public.mensalidades as fee
    join accessible_ct on accessible_ct.id = fee.ct_id
  ),
  sales_totals as (
    select coalesce(sum(sale.valor) filter (
      where sale.data_venda >= date_trunc('month', p_today)::date
        and sale.data_venda <= p_today
    ), 0) as sales_this_month
    from public.vendas as sale
    join accessible_ct on accessible_ct.id = sale.ct_id
  ),
  payment_totals as (
    select
      coalesce(sum(payment.amount) filter (where payment.method = 'pix'), 0) as payment_pix,
      coalesce(sum(payment.amount) filter (where payment.method = 'cartao'), 0) as payment_cartao,
      coalesce(sum(payment.amount) filter (where payment.method = 'dinheiro'), 0) as payment_dinheiro,
      coalesce(sum(payment.amount) filter (where payment.method = 'boleto'), 0) as payment_boleto
    from (
      select fee.forma_pagamento::text as method, fee.valor as amount
      from public.mensalidades as fee
      join accessible_ct on accessible_ct.id = fee.ct_id
      where fee.status = 'pago'
        and fee.data_pagamento >= date_trunc('month', p_today)::date
        and fee.data_pagamento <= p_today
      union all
      select sale.forma_pagamento::text as method, sale.valor as amount
      from public.vendas as sale
      join accessible_ct on accessible_ct.id = sale.ct_id
      where sale.data_venda >= date_trunc('month', p_today)::date
        and sale.data_venda <= p_today
    ) as payment
  ),
  chart_transactions as (
    select fee.data_pagamento as transaction_date, fee.valor as amount
    from public.mensalidades as fee
    join accessible_ct on accessible_ct.id = fee.ct_id
    where fee.status = 'pago'
      and fee.data_pagamento >= p_chart_start
      and fee.data_pagamento <= p_today
    union all
    select sale.data_venda, sale.valor
    from public.vendas as sale
    join accessible_ct on accessible_ct.id = sale.ct_id
    where sale.data_venda >= p_chart_start
      and sale.data_venda <= p_today
  ),
  chart_totals as (
    select
      date_trunc(
        case when p_chart_monthly then 'month' else 'day' end,
        transaction_date::timestamp
      )::date as bucket,
      sum(amount) as amount
    from chart_transactions
    group by 1
  ),
  chart_buckets as (
    select generate_series(
      date_trunc(
        case when p_chart_monthly then 'month' else 'day' end,
        p_chart_start::timestamp
      ),
      date_trunc(
        case when p_chart_monthly then 'month' else 'day' end,
        p_today::timestamp
      ),
      case when p_chart_monthly then interval '1 month' else interval '1 day' end
    )::date as bucket
  )
  select
    fee_totals.received_this_month,
    fee_totals.open_amount,
    fee_totals.open_count,
    fee_totals.overdue_amount,
    fee_totals.overdue_count,
    sales_totals.sales_this_month,
    payment_totals.payment_pix,
    payment_totals.payment_cartao,
    payment_totals.payment_dinheiro,
    payment_totals.payment_boleto,
    case
      when p_chart_monthly then to_char(chart_buckets.bucket, 'YYYY-MM')
      else to_char(chart_buckets.bucket, 'YYYY-MM-DD')
    end as chart_key,
    coalesce(chart_totals.amount, 0) as chart_amount
  from fee_totals
  cross join sales_totals
  cross join payment_totals
  cross join accessible_ct
  cross join chart_buckets
  left join chart_totals on chart_totals.bucket = chart_buckets.bucket
  order by chart_buckets.bucket;
$$;

revoke all on function public.get_admin_finance_overview(uuid, date, date, boolean) from public, anon;
grant execute on function public.get_admin_finance_overview(uuid, date, date, boolean) to authenticated;

create or replace function public.get_admin_weekly_attendance(
  p_ct_id uuid,
  p_week_start date
)
returns table (
  aluno_id uuid,
  attendance_count bigint
)
language sql
stable
security invoker
set search_path = public, pg_temp
as $$
  select attendance.aluno_id, count(*)
  from public.presencas as attendance
  where attendance.ct_id = p_ct_id
    and attendance.data >= p_week_start
    and p_ct_id = public.get_my_ct_id()
    and public.has_ct_role(array['dono', 'professor'])
  group by attendance.aluno_id;
$$;

revoke all on function public.get_admin_weekly_attendance(uuid, date) from public, anon;
grant execute on function public.get_admin_weekly_attendance(uuid, date) to authenticated;

commit;
