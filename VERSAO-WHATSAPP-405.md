# Versão do WhatsApp Web e erro 405 (`Connection Failure`)

## Sintoma

```
[CONNECTION_STATE] connection: close  statusCode: 405  reasonName: 405
errorMessage: Connection Failure
[SOCKET_CLOSE] reason: 405
falha ao iniciar conexão
```

Antes do pareamento, sem código gerado. Não é queda de internet.

## Causa

O bot anuncia ao servidor três números: `[major, minor, revision]`
(`config.version` → bloco `clientPayload` do handshake). O WhatsApp rejeita
revisões antigas com **`CB:failure reason=405`** (ou recusando o upgrade do
WebSocket com HTTP 405). O Baileys traduz isso em
`Boom('Connection Failure', { statusCode: 405 })`.

No Joker havia dois problemas somados:

1. **A URL do JSON de versão estava morta.** O Baileys oficial virou monorepo:
   `src/Defaults/baileys-version.json` → `packages/baileys/src/Defaults/`.
   A consulta antiga devolvia 404 e o bot caía silenciosamente na versão
   **embutida** (`2.3000.1043857760`).
2. **Não existia consulta da revisão real do WhatsApp Web.** Mesmo o JSON do
   GitHub pode atrasar horas; a fonte autoritativa é o Service Worker
   (`https://web.whatsapp.com/sw.js` → `client_revision`).

## Correção

### 1. `fetchLatestWaWebVersion()` no fork vendorizado

`vendor/boruto-vk7-baileys/lib/Utils/generics.js` (+ export em `Utils/index.js`,
que já reexporta `generics`):

```js
const { version, isLatest, source, error } = await fetchLatestWaWebVersion({ timeout: 10000 })
// sucesso: { version: [2, 3000, <client_revision>], isLatest: true, source: 'whatsapp-web' }
```

- mecanismo igual ao oficial: `GET https://web.whatsapp.com/sw.js` com
  cabeçalhos mínimos de navegador e regex para `client_revision` (cobre
  `chave:valor` puro, com aspas e com escapes dentro de strings JSON) — **não**
  é posição fixa de texto;
- validação rigorosa: inteiro, faixa plausível (`1e8 … 1e10`);
- `AbortController` + **corrida** (`Promise.race`) entre o fetch e o abort:
  mesmo um fetch que ignora o `signal` (DNS/TLS preso) não trava a inicialização;
- nunca lança: erro tipado em `error.reason` = `timeout` | `aborted` | `http` |
  `revision` | `network`;
- `isLatest: true` **só** quando a revisão veio do WhatsApp Web nesta chamada.

### 2. `fetchLatestBaileysVersion()` corrigido

Passa a consultar primeiro o caminho **novo** do monorepo
(`packages/baileys/src/Defaults/baileys-version.json`), depois a API do GitHub,
e só então a URL antiga (compatibilidade). Devolve `source: 'baileys-github'`
ou `'embedded'` — e `isLatest: false` no fallback.

### 3. Prioridade (`connection/waVersion.js`)

| Ordem | Fonte | `isLatest` |
| --- | --- | --- |
| 1 | `WA_VERSION` do `.env` (válida) — soberana, nem consulta a rede | `false` (não foi "validada como atual") |
| 2 | `client_revision` do `sw.js` do WhatsApp Web | **`true`** |
| 3 | `baileys-version.json` oficial (GitHub) | `false` + aviso |
| 4 | versão embutida no fork | `false` + aviso |

`WA_VERSION=` vazio/inválido → detecção automática (nada quebra).
A revisão obtida fica em cache **por processo**; reconexões normais não
reconsultam a rede.

### 4. Logs (sem tokens nem credenciais)

```
[VERSION] Iniciando detecção da versão do WhatsApp Web
[VERSION] Consultando revisão atual do WhatsApp Web
[VERSION] Revisão obtida com sucesso          { version, revision }
[VERSION] Fonte da versão                     { source: "WhatsApp Web Service Worker" }
[CONNECTION] versão do protocolo definida — criando socket  { validatedAsCurrent: true }
```

Fallback:

```
[VERSION] Não foi possível consultar a revisão atual do WhatsApp Web  { reason, message }
[VERSION] Utilizando versão de fallback (Baileys oficial)            { version, source }
[VERSION] Atenção: versão NÃO confirmada como a atual do WhatsApp Web
```

### 5. Tratamento do 405 (`connection/connect.js`)

No `connection.update` → `close` com `statusCode === 405`:

1. log `[CONNECTION_405_CLIENT_OUTDATED]` com a versão usada, sua origem e se
   era validada como atual;
2. log explícito de que **não é falha de internet**;
3. **uma única** retentativa controlada (`scheduleReconnect(3000,
   { revalidateVersion: true })`), que força nova consulta ao WhatsApp Web;
4. se o 405 acontecer de novo, **para** e entrega ao usuário um diagnóstico
   com o que fazer (`WA_VERSION` no `.env`);
5. a trava é liberada quando uma conexão chega a `open` (crise nova = nova
   retentativa).

Nenhuma outra rota de reconexão muda: 429, 440 (`connectionReplaced`), 401
(`loggedOut`), 515 (`restartRequired`), 500/403/411 seguem exatamente como
antes. O 405 nunca cai no bloco genérico de "erro de rede".

## Limitações conhecidas

- **Rede restrita**: se `web.whatsapp.com` e o GitHub estiverem bloqueados
  (proxy/firewall), só resta a versão embutida — e aí o 405 pode persistir.
  Nesse caso defina `WA_VERSION=2,3000,<revisão>` com uma revisão recente.
- A revisão do `sw.js` pode vir de um cliente com A/B; se o WhatsApp recusar
  mesmo a revisão retornada, é sinal de bloqueio de conta/dispositivo, não de
  versão.
- A retentativa de 405 é **uma** por crise, de propósito: repetir a mesma
  versão em loop piora o rate-limit e não resolve nada.
- Estes testes **não** provam conexão real: eles cobrem lógica, fallbacks,
  timeout e tratamento do 405 com rede mockada. A validação final é o
  pareamento no aparelho.

## Testar no Termux

### Antes: o código certo precisa estar no clone

A correção vive na branch **`arena/7b5c4761-joker-kj`**; a `main` está no commit
inicial. Se o seu clone está na `main` antiga, `connection/waVersion.js` não
existe e qualquer `require` dele falha com `Cannot find module`.

```bash
cd ~/joker-kj
git fetch origin arena/7b5c4761-joker-kj
git checkout -B main origin/arena/7b5c4761-joker-kj     # traz TUDO (menus + 405)
# ou, sem mexer na main:
# git checkout -B fix-405 origin/arena/7b5c4761-joker-kj

node scripts/versao.js        # se este arquivo existir no clone e apontar a correção, está certo
```

O `node scripts/versao.js` **diz sozinho** se a correção está instalada: numa
instalação antiga ele não estoura stack trace — imprime o comando exato de
atualização e a versão que aquela instalação usaria hoje.

Se você atualizou e mesmo assim falta algo, force:

```bash
git status        # não pode aparecer "modified"/"deleted" nos arquivos do bot
git reset --hard origin/arena/7b5c4761-joker-kj
```

### Não consigo mexer no git deste clone (caso mais comum)

Muitos clones do Joker vêm de **outro repositório** (outro bot) e o
`origin` aponta para ele. Trocar a URL não basta: sem refspec, o `git fetch`
grava só em `FETCH_HEAD` e `origin/<branch>` continua inexistente — daí o
`'origin/...' is not a commit`.

Se o seu caso é esse, **não brigue com o clone antigo** — faça um clone novo
ao lado e leve só os seus dados:

```bash
cd ~
git clone --depth 1 -b arena/7b5c4761-joker-kj \
  https://github.com/klua007/joker-kj.git joker-kj-novo
cp -a joker-kj/.env joker-kj/session joker-kj/data joker-kj/logs joker-kj/backup joker-kj-novo/ 2>/dev/null
cd joker-kj-novo
npm install --ignore-scripts && ./install.sh
node scripts/versao.js
```

Funciona mesmo que `~/joker-kj` pertença a outro projeto: o clone novo é
independente, e você só copiou `.env`, `session/`, `data/`, `logs/` e
`backup/`. Quando estiver tudo certo, pode apagar/renomear a pasta antiga.

> Se preferir recuperar o clone existente (sem baixar de novo), o caminho é
> configurar o refspec e usar uma branch órfã — detalhado abaixo.

### Se o `git fetch` disser "couldn't find remote ref"

Isso acontece quando o `remote` aponta para **outro repositório** (outro bot,
outra conta, às vezes privado). A branch **existe** em `klua007/joker-kj` e o
repositório é público — o problema é o apontamento local. Diagnóstico:

```bash
git remote -v                     # deve ser https://github.com/klua007/joker-kj.git
git ls-remote origin arena/7b5c4761-joker-kj   # se vazio, o remote está errado
```

Corrija o remote **e o refspec** e tente de novo:

```bash
git remote set-url origin https://github.com/klua007/joker-kj.git
git config --replace-all remote.origin.fetch '+refs/heads/*:refs/remotes/origin/*'
git fetch origin arena/7b5c4761-joker-kj   # agora cria origin/arena/...
git checkout -B main origin/arena/7b5c4761-joker-kj
```

> ⚠️ **Atenção:** se este clone veio de outro bot (histórico diferente), esse
> checkout pode falhar com *"refusing to merge unrelated histories"* — e, mesmo
> forçado, os arquivos daquele outro bot continuariam misturados. Nesse caso use
> o **clone novo** da seção anterior. Para forçar mesmo assim, com uma branch
> órfã (o `.env`/`session/`/`data/`, por serem ignorados, ficam intactos):
>
> ```bash
> git checkout --orphan nova origin/arena/7b5c4761-joker-kj
> git commit -m "adota joker-kj"
> git branch -M main
> ```

**Plano B — sem `git` (funciona sempre).** Baixe o pacote da branch (~100 MB)
e sobreponha só o código, preservando `.env`, `session/` e `data/`:

```bash
cd ~
curl -L -o joker-fix.tar.gz \
  https://codeload.github.com/klua007/joker-kj/tar.gz/refs/heads/arena/7b5c4761-joker-kj
tar -xzf joker-fix.tar.gz
cp -r joker-kj-arena-7b5c4761-joker-kj/. joker-kj/     # NÃO apaga .env/session/data
cd ~/joker-kj
node scripts/versao.js                                  # confirma que a correção veio
```

O `cp` **sobrepõe apenas os arquivos do código**; `.env`, `session/`, `data/`,
`logs/` e `backup/` não existem no pacote e continuam intactos. Confira depois
com `ls connection/waVersion.js`.

Em seguida, se as dependências mudaram:

```bash
npm install --ignore-scripts
./install.sh          # compila better-sqlite3 no Termux, se preciso
```

### Comandos

```bash
cd ~/joker-kj
node -v                       # 20+ (testado em 24.23.0)

# 1) testes da versão (sem rede, ~1s)
OWNER_NUMBER=55DDD9XXXXXXXX node test/waVersion.test.js

# 2) ver a versão que o bot usaria AGORA (consulta real, sai bonito)
node scripts/versao.js
node scripts/versao.js --limpo     # uma linha só

# 3) subir o bot e observar os logs [VERSION]/[CONNECTION]
npm start
```

O que esperar no boot:

```
[VERSION] Revisão obtida com sucesso { version: "2.3000.xxxxxxxxxx" }
[VERSION] Fonte da versão { source: "WhatsApp Web Service Worker" }
[CONNECTION] versão do protocolo definida — criando socket { validatedAsCurrent: true }
```

Se aparecer `Utilizando versão de fallback`, a rede do aparelho não alcançou o
WhatsApp Web — o bot continua subindo, mas a versão não é confirmada como
atual.
