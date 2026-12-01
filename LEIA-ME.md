# Loja TCG: GitHub Pages + Supabase

Loja de Pokémon TCG (cartas avulsas e lacrados) que roda **de graça**:

- **GitHub Pages** hospeda o site (vitrine, carrinho e painel do lojista)
- **Supabase** guarda os produtos, pedidos, sugestões e fotos, e cuida do login do administrador

O pagamento não é feito no site. O cliente envia o pedido, que fica **pendente** com o estoque reservado. O WhatsApp abre com a mensagem pronta para o seu número. No painel você informa o frete e confirma ou recusa o pedido.
**Frete grátis automático para Jundiaí e Várzea Paulista (SP).**

---

## Passo 1: Criar o banco no Supabase (10 min)

1. Crie uma conta em **supabase.com** e clique em **New project**. Escolha a região **South America (São Paulo)**, defina uma senha do banco e guarde-a
2. Abra **SQL Editor → New query**, escolha o papel **postgres** (no canto da tela), cole **todo** o conteúdo de `supabase/setup.sql` e clique em **Run**. Deve aparecer *Success*
3. Crie o seu login de administrador:
   - **Authentication → Users → Add user → Create new user**
   - Informe seu e-mail e uma senha forte e marque **Auto Confirm User**
4. Volte ao **SQL Editor** e rode a linha abaixo, trocando pelo seu e-mail:
   ```sql
   insert into public.admins (user_id) select id from auth.users where email = 'SEU@EMAIL.COM';
   ```
5. **Desligue o cadastro público:** em **Authentication → Sign In / Providers**, desmarque **Allow new users to sign up**. Assim ninguém consegue criar conta, e mesmo que criasse, não teria acesso de admin
6. Copie os dois dados de conexão:
   - **Project URL** (ex.: `https://abcdxyz.supabase.co`), em *Project Settings → Data API*
   - **Publishable key** (`sb_publishable_...`), em *Project Settings → API Keys*

> ⚠️ Use **somente** a *Publishable key*. **Nunca** coloque a *Secret key* (`sb_secret_...`) nem a `service_role` no site.

## Passo 2: Configurar o site

Abra `js/config.js` e preencha:

```js
storeName: 'Nome da Sua Loja',
storeWhatsapp: '5511987654321',          // seu WhatsApp, só números
supabaseUrl: 'https://abcdxyz.supabase.co',
supabaseKey: 'sb_publishable_...',
```

## Passo 3: Publicar no GitHub Pages (5 min)

1. Em **github.com**, crie um repositório **público** (ex.: `loja-tcg`). No plano gratuito, o Pages só funciona em repositórios públicos. Não há problema: o código não tem nenhum segredo, e quem protege os dados são as regras do banco
2. Clique em **Add file → Upload files** e arraste **todo o conteúdo** desta pasta, incluindo `.nojekyll` e a pasta `.github`. Depois clique em **Commit changes**
   - Arquivos que começam com ponto podem ficar ocultos no seu computador. No Windows, ative *Exibir → Itens ocultos*; no Mac, use `Cmd + Shift + .`
3. Vá em **Settings → Pages**, em *Source* escolha **Deploy from a branch**, depois a branch **main** e a pasta **/ (root)**, e clique em **Save**
4. Em 1 a 2 minutos o site estará em:
   - Loja: `https://SEU-USUARIO.github.io/loja-tcg/`
   - Painel: `https://SEU-USUARIO.github.io/loja-tcg/admin.html`

## Atualizar o banco (sempre que o site receber uma atualização)

O arquivo `supabase/setup.sql` serve **tanto para instalar quanto para atualizar**. Quando o site ganhar novidades ou correções, rode-o de novo do mesmo jeito do Passo 1 (SQL Editor, papel **postgres**, colar tudo, **Run**).

- É seguro rodar quantas vezes quiser: **não apaga** produtos, pedidos, sugestões nem a aparência
- Ele roda numa transação única: se algo der errado, **nada é alterado** e o erro aparece na tela
- Não existem mais arquivos de atualização separados: é sempre só este

## Passo 4: Evitar que o Supabase "durma"

O plano gratuito do Supabase **pausa o projeto depois de 1 semana sem uso**. Os dados não se perdem, mas a loja para até você reativar. Para evitar isso, o projeto já traz uma automação que acessa o banco a cada 2 dias. **Não precisa configurar nada**: ela lê o endereço e a chave do `config.js`.

Para testar, abra a aba **Actions** do repositório, escolha **Manter Supabase ativo** e clique em **Run workflow**.

---

## Domínio próprio (opcional)

Se tiver um domínio (ex.: `sualoja.com.br`), configure em **Settings → Pages → Custom domain** e siga as instruções de DNS que o GitHub mostra. Depois marque **Enforce HTTPS**.

## Como a segurança funciona

- O site é estático: **toda a proteção fica no banco** (Row Level Security do Supabase), não no navegador
- Visitantes só **leem os produtos visíveis**. Eles não conseguem ver pedidos de outras pessoas, alterar preços nem mexer no estoque
- Pedidos são criados por uma função do banco que **recalcula preços e estoque**, então valores enviados pelo navegador são ignorados
- Somente usuários na tabela `admins` gerenciam produtos, pedidos, sugestões e fotos
- O **frete grátis** também é decidido pelo banco: a cidade **e** o CEP precisam ser de Jundiaí (13200-001 a 13219-999) ou Várzea Paulista (13220-001 a 13229-999)
- Login com senha protegida pelo Supabase Auth, que tem limite de tentativas
- **Limites contra abuso** (pedidos falsos prenderiam o estoque): até 5 pedidos por hora por telefone, 8 por hora por rede (IP) e 100 por hora no total. Sugestões: 5 por hora por rede, além de um campo invisível contra robôs
- **Consulta de pedido** bloqueia quem erra muitas vezes (8 erros por código ou 30 por rede, por hora), impedindo adivinhar o final do telefone
- O IP **nunca é guardado**: só um resumo irreversível, apagado em 2 dias
- Nenhum dado é inserido como HTML (sem XSS), links são filtrados, há uma Content-Security-Policy e a loja não pode ser embutida em outros sites

## Dicas

- **Pedidos falsos?** Recuse no painel: o estoque volta automaticamente
- **Backup:** no Supabase, use *Database → Backups* ou exporte as tabelas em *Table Editor → Export to CSV*
- **Trocar a senha:** em *Authentication → Users*, abra seu usuário e use *Send password recovery* ou redefina a senha
- **Notificação extra:** a mensagem do pedido chega pelo WhatsApp quando o cliente toca em "enviar". Confira também o painel, onde todos os pedidos ficam registrados mesmo que o cliente não envie a mensagem

## Estrutura

```
index.html                 loja (fica na raiz para o endereço não mudar)
admin.html                 painel do lojista
LEIA-ME.md                 este guia
css/style.css              visual do site
js/config.js               ← suas configurações (nome, WhatsApp, Supabase)
js/app.js                  lógica da loja
js/admin.js                lógica do painel
js/common.js               conexão com o Supabase e utilidades
js/theme.js                aparência (cores, logo, textos, rodapé)
img/logo.webp, logo.png    logo padrão da loja (aparece antes de carregar a aba Aparência)
supabase/setup.sql         banco completo (instala e atualiza)
manifest.webmanifest       app da loja (nome, ícone, cores)
painel.webmanifest         app do painel
sw.js                      faz o app abrir rápido e funcionar sem internet
img/app/                   ícones dos apps (gerados a partir do logo)
.github/workflows/         automação que mantém o Supabase ativo
```

---

## Aba "Aparência" (logo, cores, textos)

No painel (`admin.html`), a aba **🎨 Aparência** permite trocar o logo, as cores (há 8 temas prontos), a fonte, o arredondamento, os textos do banner, a faixa do topo, o rodapé e a imagem do banner. Tudo aparece numa **prévia ao vivo** e só vai para a loja quando você clica em **Salvar aparência**.


---

## Fotos reais da carta (ícone de câmera)

No cadastro de cada produto (painel → Produtos → Editar), use **📷 Fotos reais da carta** para enviar até 8 fotos da condição. As fotos são reduzidas e otimizadas automaticamente. A primeira é a "capa", e a seta **‹** muda a ordem.

Na loja aparece um **ícone de câmera** no card e ao lado da condição. O cliente abre um visualizador com as fotos grandes, as setas, as miniaturas e a lupa.


---

## Retirar em mãos (Jundiaí e Várzea Paulista)

Na finalização, o cliente escolhe entre **🚚 Receber em casa** e **🤝 Retirar em mãos**. Na retirada, ele preenche só o nome e o WhatsApp. O pedido chega no painel marcado como retirada, sem frete, para você combinar o local e o horário.


---

## Promoções com desconto

No cadastro do produto, marque **🏷️ Em promoção** e informe o **preço original** e o **desconto (%)**. O preço de venda é calculado sozinho, e você também pode digitar o preço final, que o % se ajusta. Na loja aparece o selo **-X%** no card, o preço antigo riscado e o novo em destaque. O cliente pode filtrar **Só promoções** e ordenar por **Maior desconto**. Para encerrar a promoção, desmarque a opção.

---

## App no celular (instalar)

A loja e o painel podem ser **instalados como aplicativo**, com ícone na tela inicial e abrindo em tela cheia, sem passar por loja de apps e sem custo.

- **Clientes no Android ou no computador:** depois de alguns segundos aparece um aviso discreto **"Instale o app da loja"** com o botão **Instalar**. Se a pessoa fechar no ✕, ele só volta depois de 30 dias. O link **📲 Instalar o app** fica sempre no rodapé
- **Clientes no iPhone:** o Safari não tem botão de instalar, então o aviso ensina o caminho: **Compartilhar → Adicionar à Tela de Início**
- **Você (painel):** abra o `admin.html`, entre e toque em **📲 Instalar painel** (Android/computador). No iPhone, use **Compartilhar → Adicionar à Tela de Início**. O ícone do painel tem um **cadeado**, para não confundir com o da loja
- **Sem internet:** a loja abre e mostra a última lista de produtos salva. Fazer pedido exige internet
- **Atualizações:** o app sempre busca a versão nova quando há internet. Não é preciso reinstalar
- **Painel:** por segurança, ele pede a senha de novo quando o app é fechado por completo

**Se trocar o logo** na aba Aparência, o ícone do app **não muda sozinho**. Substitua os arquivos da pasta `img/app/` mantendo os mesmos nomes e tamanhos, ou peça para gerá-los de novo. O nome que aparece embaixo do ícone (**Pocket TCG** e **Painel TCG**) fica no campo `short_name` de `manifest.webmanifest` e `painel.webmanifest`.
