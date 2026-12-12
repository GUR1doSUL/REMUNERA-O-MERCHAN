# Merchan · Acompanhamento de promotores (Oniz) — instruções para sessões do Claude

Site que substitui a planilha "MENSAL - BASE ROTEIRO" e o painel do Lovable: os supervisores veem o % de atingimento
das suas equipes e pedem mudanças na carteira; o Bruno (administrador) aprova, sobe as bases do Ephesus e cadastra as centrais.

- **Arquitetura:** só Cloudflare (plano gratuito). Worker `merchan` serve o site (`dist/`, Vite + Preact) e a API `/api/*`
  (`src/worker/index.ts`) com o banco **D1 `merchan`**. Não usa a Supabase (que já está ocupada pelo Mix 6 e pela SC Johnson).
- **Cálculo no navegador do administrador** (`src/shared/calc.ts`): ao subir uma base ou aprovar um pedido, o navegador recalcula
  tudo e publica, numa única gravação, um painel pronto por supervisor + o geral (gzip). O Worker só confere login e entrega bytes
  (fica bem abaixo dos 10 ms de CPU do plano gratuito).
- **Banco enxuto:** de vendas e objetivo só se guardam os totais por CNPJ × indústria dos clientes da carteira (e das centrais).
- **Regras de cálculo** (conferidas com o Bruno; ver o cabeçalho de `src/shared/calc.ts`). Paridade com a planilha de novembro/2026:
  1.045 pares idênticos (testado localmente com os arquivos reais, fora do repositório).

## Regras (não negociáveis)

1. **O merge em `publicacao` é o ato de publicar** (Cloudflare Workers Builds publica o Worker `merchan`). Faça merge **somente
   quando o Bruno pedir explicitamente, na conversa, o merge daquele PR**. Antes, explique em palavras simples o que muda e o estado
   dos testes. Push direto em `publicacao` é proibido.
2. Trabalhe numa branch `claude/<descricao>` a partir de `publicacao` e abra PR para `publicacao`.
3. **Nunca publique da sessão** (`wrangler deploy` sem `--dry-run`) e nunca aplique nada no D1 remoto.
4. **Nunca peça, mostre, grave ou comite segredos ou senhas.** Segredos do Worker (`SEGREDO_SENHAS`, `CHAVE_INSTALACAO`) ficam só
   no painel da Cloudflare. `.dev.vars` (testes locais) está no `.gitignore`.
5. **Dados reais são do site no ar; testes usam só dados fictícios** (`scripts/gerar-ficticios.ts`). Não comite bases reais.
6. Não altere DNS, domínios, outros Workers/projetos. Não crie recursos pagos.
7. Mudou o formato do painel? Aumente `FORMATO_PAINEL` em `src/shared/tipos.ts`.

## Comandos

```bash
npm ci
npm test            # regras + leitura de xlsx fictício
npm run typecheck
npm run build       # site em dist/
npx wrangler dev    # site + D1 local em http://localhost:8787 (crie .dev.vars com SEGREDO_SENHAS e CHAVE_INSTALACAO de teste)
npx wrangler deploy --dry-run
```

## Onde está cada coisa

- `src/shared/` — tipos, cálculo (`calc.ts`), operações da carteira (`carteira.ts`), leitura de xlsx/csv em fluxo (`leitor/`).
- `src/worker/index.ts` — API, login (HMAC-SHA256 com segredo + sal; senhas geradas pelo site), sessões de 30 dias, esquema do D1
  (criado sozinho no primeiro acesso).
- `src/web/` — telas. Admin: `telas/admin/`. Publicação: `admin.ts`.
- `PUBLICAR.md` — passo a passo do Bruno no painel da Cloudflare.
