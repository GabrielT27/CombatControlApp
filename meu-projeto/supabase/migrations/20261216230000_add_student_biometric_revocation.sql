begin;

alter table public.alunos
  add column if not exists consentimento_biometria boolean not null default false,
  add column if not exists consentimento_biometria_em timestamptz,
  add column if not exists consentimento_imagem boolean not null default false,
  add column if not exists termo_aptidao_fisica boolean not null default false;

alter table public.cts
  add column if not exists razao_social text,
  add column if not exists cnpj_cpf text,
  add column if not exists telefone text,
  add column if not exists email_dpo text,
  add column if not exists endereco text;

create or replace function public.revoke_my_biometric()
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if auth.uid() is null then
    raise exception 'É necessário estar autenticado para revogar o consentimento biométrico.';
  end if;

  update public.alunos
  set face_embedding = null,
      consentimento_biometria = false,
      consentimento_biometria_em = null
  where user_id = auth.uid()
    and ct_id = public.get_my_ct_id();

  if not found then
    raise exception 'Não foi encontrado um cadastro de aluno associado à conta.';
  end if;
end
$$;

revoke all on function public.revoke_my_biometric() from public, anon;
grant execute on function public.revoke_my_biometric() to authenticated;

commit;
