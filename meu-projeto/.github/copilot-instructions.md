# Regras do Projeto — app.combate

## 1. Identidade Visual & Anti-Genérico
- Paleta estrita: `#111111` (fundo principal), `#1A1A1A` (cards/sidebar), `#2A2A2A` (bordas), `#ED0F0F` (vermelho combate).
- Status semânticos: `#10B981` (verde/pago/apto), `#F59E0B` (âmbar/vencendo), `#ED0F0F` (vermelho/atrasado).
- Proibido usar sombras coloridas neon, gradientes roxos/azuis genéricos de template SaaS ou textos "Lorem Ipsum".
- Dados de exemplo devem ser realistas de artes marciais (Muay Thai, Jiu-Jitsu, prajieds, faixas).

## 2. Arquitetura & Stack
- Front-end: React + TypeScript + Tailwind CSS + Lucide Icons (`lucide-react`).
- Back-end/Banco: Supabase (PostgreSQL + Auth + Storage + `pgvector`).
- Visão Computacional: client-side (`face-api.js` ou `@mediapipe/tasks-vision`) usando embeddings de 128 floats (nunca enviar vídeos ou fotos pesadas em loop para a nuvem).

## 3. Segurança Obrigatória (Supabase / Multi-Tenant)
- Toda tabela criada no PostgreSQL deve ter Row Level Security (RLS) ativado imediatamente.
- Isolamento multi-tenant: todas as tabelas operacionais (`alunos`, `turmas`, `presencas`, `mensalidades`, `graduacoes`) devem conter `ct_id` e políticas RLS que garantam que um usuário autenticado acesse apenas dados do seu próprio CT.
- Nunca conceder associação a um CT ou papel com base apenas em `raw_user_meta_data`, pois esses metadados são controlados pelo usuário. Use convites validados ou metadados definidos pelo servidor.
- Restringir operações por papel: `dono` e `professor` gerenciam os dados do CT; `aluno` acessa apenas os próprios dados e recursos liberados para membros.
- Nunca expor `SUPABASE_SERVICE_ROLE_KEY` no código front-end.
- Só capturar ou comparar embeddings faciais quando houver consentimento registrado; não expor embeddings brutos em consultas comuns.
- Check-ins de presença devem possuir trava única (`UNIQUE`) por `(aluno_id, turma_id, data)` para evitar duplicidade entre Totem Facial e Chamada por Foto.
