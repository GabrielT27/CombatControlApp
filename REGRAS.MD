Crie o arquivo REGRAS.md na raiz do projeto (pasta meu-projeto) com o conteúdo abaixo, sem alterar mais nada.

Stack: React, TypeScript, Vite, Supabase (Postgres, RLS, Storage, Edge Functions). App multi-tenant por ct_id. Login disponível hoje: somente Google. Não há domínio próprio nem envio de e-mail configurado.

Regras para cada tarefa:
1. Faça somente o que a tarefa pede. Nada de refatoração extra.
2. Antes de mudar, leia o código e confirme que o problema existe. Se não existir, avise e pare. Os números de linha são do commit 4b547d1 e podem ter mudado.
3. Nunca edite migrations antigas. Crie uma nova em supabase/migrations.
4. Nunca coloque service_role ou outro segredo no frontend ou no Git.
5. Não aplique nada no banco de produção nem faça deploy.
6. No fim, rode npm run build e npx tsc --noEmit, e não introduza erros de tipo novos.
7. Não faça commit nem push. Entregue: arquivos alterados, como testar na mão e a mensagem de commit sugerida.