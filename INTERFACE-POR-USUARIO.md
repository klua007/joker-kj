# Interface por usuário (`!modo`) e prefixo dos comandos

Dois assuntos que andam juntos e valem para **todo mundo**:

1. **cada pessoa escolhe como vê os menus** (`!modo`) — a escolha é só dela;
2. **todo comando usa o prefixo que o dono definiu** — nunca um `!` fixo.

> Nos exemplos abaixo o prefixo aparece como `!`. Se o dono mudou com
> `!prefixo $`, tudo passa a ser `$modo`, `$menu`, `$help`… e as mensagens do
> bot já mostram o prefixo real automaticamente.

---

## 1. Escolher a sua interface

| Comando | O que faz |
| --- | --- |
| `!modo` | mostra o **seu** modo atual e como trocar |
| `!modo lista` | **LISTA NATIVA** (padrão): a mensagem vira um seletor de verdade — a pessoa toca em **ABRIR MENU** e escolhe |
| `!modo texto` | **TEXTO**: **uma** mensagem com a imagem do menu + o menu completo na legenda |
| `!modo botao` | **BOTÃO**: as listas/menus interativos que já existem |
| `!modo botao novo` | **BOTÃO NOVO**: botões rápidos nativos (até 3) + menu |
| `!modo html` | **HTML**: card de menu (quando o aparelho/canal aceita) |
| `!modo reset` | volta ao padrão (**LISTA NATIVA**) |

Atalhos, todos **por pessoa**:

| Atalho | Efeito |
| --- | --- |
| `!texto` | volta para TEXTO |
| `!botaonovo on` / `off` | BOTÃO NOVO / TEXTO |
| `!html on` / `off` | HTML / TEXTO |
| `!botao on` / `off` | BOTÃO / TEXTO |

### Regras que não mudam

- A preferência é **individual**: fica salva no banco e vale em **todos** os
  chats daquela pessoa (grupos e privado). Ninguém troca a interface de outro.
- A mesma pessoa é reconhecida pelo **mesmo número** mesmo que o WhatsApp
  entregue o PN (`...@s.whatsapp.net`), o LID (`...@lid`) ou um sufixo de
  dispositivo (`:12`).
- **Grupo não tem interface**: a preferência é sempre da pessoa (o grupo nunca
  fica “dono” de um modo).
- Sobrevive a **reinício** (é gravada no SQLite).
- Se o formato escolhido **não estiver disponível** naquele chat/aparelho (por
  exemplo HTML sem suporte, ou modo seguro ligado), a pessoa recebe **TEXTO** e
  a mensagem do `!modo` explica o motivo — o bot nunca fica mudo.
- Quem nunca configurou nada recebe **LISTA NATIVA** por padrão (`!modo lista`).
  Quem preferir o menu completo em texto usa `!menutexto` ou `!modo texto`.

### O que cada modo entrega

| Modo | Mensagens | Conteúdo |
| --- | --- | --- |
| LISTA NATIVA | 1 | imagem + título/descrição + botão **ABRIR MENU** → seletor nativo com as opções |
| TEXTO | 1 | imagem do menu (`assets/menu.jpg`) + menu completo na legenda |
| BOTÃO | 1 | lista/card interativo já existente (com imagem de cabeçalho) |
| BOTÃO NOVO | 1–2 | mesma imagem + menu completo + até 3 botões rápidos |
| HTML | 1+ | card HTML (catálogo grande é dividido em cards por categoria) |

---

## 2. Prefixo: só o que o dono escolheu

- O prefixo é **global** e definido pelo dono com `!prefixo <caractere>`
  (ex.: `!prefixo $`), ou por `BOT_PREFIX` no `.env`.
- **Nenhum comando comum funciona sem prefixo** (`ping`, `help`, `modo`… só
  com o prefixo do dono).
- **Exceção proposital — ajuda sem prefixo.** Quem digita `menu` ou `prefixo`
  sozinho está tentando descobrir o prefixo e como o menu funciona: o bot
  responde com o prefixo real e abre o menu no formato da pessoa.
  - `prefixo` (ou “qual o prefixo?” citando o bot) → ensina prefixo + `$menu`;
  - `menu` / `menuprincipal` → abre o **seu** menu;
  - `menu <termo>` sem prefixo **não** dispara (é conversa, não comando);
  - anti-flood: a mesma ajuda no máximo 1x a cada 8s **por pessoa**
    (não bloqueia os outros participantes do grupo).
- **Prefixo errado é avisado.** `!menu` quando o prefixo é `$` recebe
  “o prefixo aqui é `$`” (1x a cada 30s por pessoa).
- **Todas** as mensagens que mostram comando usam o prefixo real: ajuda
  (`!help`), menus (texto, botões e HTML), respostas de erro, autobot e
  confirmações. Se o prefixo é `$`, aparece `$menu` — nunca `!menu`.
- O `!prefixo` (sem argumento) responde o prefixo efetivo do chat e o atalho
  para abrir o menu.
- Um pedido de prefixo escrito em linguagem natural (“qual o prefixo?”) só é
  respondido quando a mensagem **cita o bot**; perguntas soltas no grupo não
  são atendidas.

### Resumo da regra

| Mensagem | O que acontece |
| --- | --- |
| `menu` | abre o menu (ajuda sem prefixo) |
| `prefixo` | mostra o prefixo real e ensina `$menu` |
| `!menu` com prefixo `$` | avisa que o prefixo é `$` |
| `ping`, `help`, `modo`… | **só** com o prefixo do dono |
| `menu sticker` | só com o prefixo (`$menu sticker`) |

### O que NÃO é alterado pelo prefixo

Para não estragar texto comum, a troca de prefixo só acontece em **comando**:

- resultados numéricos em negrito (`*12*`) continuam `*12*`;
- código (`if (!x)`, `a !== b`) fica intacto;
- links com âncora/consulta (`https://site.com/#a`) ficam intactos.

---

## 3. Para quem mantém o código

- `commands/general/modo.js` — comandos `!modo`, `!texto`, `!botaonovo`, `!html`.
- `database/userInterfacePrefs.js` — tabela `user_ui_prefs` (+ aliases
  `user_ui_pref_aliases`), `get/set/reset/normalizeMode/labelOf`.
- `utils/userInterface.js` — `getUserInterface`, `modeOf`, `renderMenu`,
  `sendTextWithMenuImage`, `sendNativeButtons`, `navigationButtons`.
- `utils/buttons.js` — `menuModeFor` (ordem: `forceText` → preferência salva da
  pessoa → modo do chat → global), `sendMainMenu`, `sendTextMainMenu`,
  `sendNewButtonsMainMenu`.
- `utils/prefixText.js` — reescreve exemplos de comando com o prefixo ativo.
  É aplicado no **ponto único** `ctx.reply`/`ctx.sendImage` (e nos botões),
  por isso nenhum comando precisa lembrar disso.
- `menus/html/index.js` — divide o catálogo em cards coerentes quando o
  documento passa do teto de um card (`MENU_HTML_MAX_BYTES`, padrão 120 KB).

### Testes

```bash
OWNER_NUMBER=5511999999999 node test/userInterface.test.js
OWNER_NUMBER=5511999999999 node test/prefixText.test.js
```
