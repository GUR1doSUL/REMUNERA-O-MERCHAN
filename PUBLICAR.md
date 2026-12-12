# Como colocar o site no ar (passo a passo do Bruno)

Tudo pelo painel da Cloudflare, sem instalar nada no computador. Plano gratuito, sem cartão.
O endereço vai ser **https://merchan.mix-campo.workers.dev**.

## 1. Ligar o repositório à Cloudflare (uma vez)

1. Cloudflare → **Workers & Pages** → **Create** → **Import a repository** → GitHub → `GUR1doSUL/REMUNERA-O-MERCHAN`.
   O app **Cloudflare Workers and Pages** do GitHub precisa ter acesso a este repositório
   (GitHub → Settings → Applications → Cloudflare Workers and Pages → Repository access → incluir `REMUNERA-O-MERCHAN` → Save).
   Sem isso a Cloudflare mostra "This project is disconnected from your Git account" e os merges não publicam.
2. Configuração do projeto:
   - **Project name:** `merchan`
   - **Production branch:** `publicacao`
   - **Build command:** `npm ci && npm test && npm run build`
   - **Deploy command:** `npx wrangler deploy`
   - Desligue os *preview builds* (não são necessários).
3. Clique em **Deploy**. Na primeira publicação a Cloudflare cria sozinha o banco D1 **merchan**
   (aparece em Storage & Databases → D1).

## 2. Os dois segredos (uma vez)

Gere os dois valores com a página `ferramentas/gerar-segredos.html` (roda só no navegador).
Worker `merchan` → **Settings** → **Variables and Secrets** → **Add** → tipo **Secret** (não "Text": como texto o valor fica visível e pode ser apagado na próxima publicação):

| Nome | Valor |
|---|---|
| `SEGREDO_SENHAS` | um texto longo e aleatório (ex.: gerado pelo seu gerenciador de senhas, 40+ caracteres). Não precisa decorar. **Não troque depois**: as senhas de todos deixariam de funcionar. |
| `CHAVE_INSTALACAO` | outro texto que você vai digitar **uma vez** no primeiro acesso, para criar o seu login de administrador. |

Não mande esses valores para ninguém, nem no chat.

## 3. Primeiro acesso

1. Abra https://merchan.mix-campo.workers.dev → aparece **Primeiro acesso**.
2. Digite a `CHAVE_INSTALACAO`, o seu nome e uma senha sua (mínimo 8 caracteres).
3. Entre com o seu nome na lista e a senha.

## 4. Carregar as bases (aba Bases), nesta ordem

1. **Roteiro:** escolha as duas extrações (Leonardo e Fernando) juntas → confira o gerente de cada arquivo → *Ler e ver a prévia* → *Confirmar e publicar*.
2. **Centrais** (aba Centrais): *Importar da Base de clientes antiga* → escolha a planilha MENSAL antiga → confira → *Salvar e recalcular*.
3. **Vendas do mês** e **Objetivo**: escolha cada arquivo → prévia → confirmar.
4. **Usuários**: crie um login para cada supervisor (escolhendo a equipe do roteiro) e um para a gerência. A senha é gerada pelo site; para consultar depois, use **Mostrar senhas** na mesma aba.

Depois disso, no dia a dia: suba vendas (e roteiro/objetivo quando mudarem) e aprove os pedidos na aba **Aprovações**.

## Limites gratuitos (folga grande)

- Workers: 100 mil acessos por dia para a conta inteira (os três sites somados). O Merchan usa poucos: cada pessoa baixa só o painel dela, e só quando ele muda.
- D1: 5 GB de banco e 5 milhões de linhas lidas por dia. O Merchan guarda poucos MB por mês.
- Não há cobrança de transferência (egress) na Cloudflare.
