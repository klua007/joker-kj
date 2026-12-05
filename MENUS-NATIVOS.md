# Menus nativos (LISTA do WhatsApp) — como funciona de verdade

O menu principal do Joker KJ agora é uma **lista nativa do WhatsApp**: a
mensagem chega com imagem, título, descrição e o botão **ABRIR MENU**. Quem
toca no botão vê o seletor de baixo para cima, escolhe uma opção e a **ação
real** roda no bot (o mesmo serviço do comando normal).

Nada aqui é demonstração: cada opção chama um serviço que já existe no bot.

---

## 1. Como abrir

| Comando | O que faz |
| --- | --- |
| `!menu` | abre o menu no formato da pessoa (padrão: **LISTA NATIVA**) |
| `!menulista` | força a LISTA NATIVA (atalho: `!menuinterativo`) |
| `!menulista comandos` | já abre direto no **MENU DE COMANDOS** |
| `!menulista games` | já abre em **MINI GAMES** |
| `!menulista alugar` | já abre em **ALUGAR BOT** |
| `!menutexto` | menu completo em texto (para quem prefere rolar o texto) |
| `!menubotao` | volta para as listas/cards antigos |
| `!menucompleto` | lista **todos** os comandos e aliases |

Os atalhos sem prefixo `menu` e `prefixo`, sozinhos, continuam ensinando o
prefixo e abrindo o menu — regra antiga do dono, mantida.

---

## 2. Estrutura dos menus

```
main (MENU PRINCIPAL)
├── CANAL OFICIAL ............ ação canal      → cartão/CTA nativo do canal configurado
├── MENU DE COMANDOS ......... abre `comandos`
├── MINI GAMES ............... abre `games_lista`
├── ALUGAR BOT ............... abre `alugar_lista`
├── ABRIR PAINEL ............. ação painel     → atalho do painel já existente
├── COPIAR PREFIXO ........... ação prefixo    → mostra o prefixo real (toque para copiar)
└── AJUDA .................... ação sobre      → explica o menu

comandos (MENU DE COMANDOS)
└── CATEGORIAS: GERAL, DOWNLOADS, BRINCADEIRAS, ADMINISTRAÇÃO, SISTEMA,
    UTILIDADES, INTELIGÊNCIA ARTIFICIAL, MINI GAMES, VOLTAR AO MENU PRINCIPAL

cmd_<categoria> (lista de comandos da categoria)
├── um item por comando carregado ......... ação `comando` → roda o comando real
└── NAVEGAÇÃO: Ver menu completo / Voltar / Menu principal
```

Regra: **a categoria mostra a categoria inteira** (o próprio seletor do
WhatsApp rola). Se um comando não estiver carregado no bot, a opção responde
“não está carregado” em vez de sumir em silêncio.

---

## 3. Como o clique volta para o bot

O WhatsApp entrega o clique como
`interactiveResponseMessage.nativeFlowResponseMessage.paramsJson` (lista com
cabeçalho de mídia) — e algumas versões entregam dentro de
`ephemeralMessage`/`viewOnceMessage…`, ou em
`messageContextInfo.singleSelectReply`.

Tudo isso é resolvido **num único extrator** (`utils/messages.js` →
`unwrapInteractive` + `getInteractivePayload`), que devolve
`{ type, id }`. Nenhum outro lugar do código faz esse desempacotamento.

Os IDs são namespaceados:

```
lua:menu:<menu>:<linha>      → lua:menu:main:comandos
                               lua:menu:cmd_geral:todos
```

`handlers/commandHandler.js` registra **um** prefixo (`lua:menu:`) no
`buttonHandler`; um clique em qualquer menu cai sempre no gerenciador central
(`utils/interactiveMenus.js`). Não existe registro por opção, então acrescentar
opções novas não exige mexer no roteador.

---

## 4. Gerenciador central

`utils/interactiveMenus.js`:

| Função | Papel |
| --- | --- |
| `register(id, def)` / `has` / `get` / `list` | registro dos menus (título, descrição, rodapé, botão, seções) |
| `registerAction(nome, fn)` | ações reaproveitáveis (`comando`, `back`, `menu`, `canal`, …) |
| `send(ctx, id)` | envia a lista (`{ok, mode}`); falhou → texto numerado |
| `handleSelection(ctx, id)` | identifica a seleção e executa (`ok`, `invalid`, `denied`, `error`, `ignored`) |
| `runAction(ctx, menuId, rowId)` | executa a ação da linha com checagem de permissão |
| `previousOf(ctx)` | pilha de navegação **por pessoa e por chat** (TTL 15 min) |

O catálogo fica em `menus/interactive.js`. Para criar um menu novo, basta
registrar a definição e as ações usadas pelas linhas — nada do roteamento
muda.

**Permissões:** uma linha pode declarar `data.permission: 'owner'` ou
`'admin'`. O gerenciador barra antes de chamar a ação
(“🚫 Apenas o dono do bot pode usar essa opção.”), e o comando real ainda roda
suas próprias checagens — a seleção nunca é um atalho para burlar permissão.

**Estado de navegação:** `Map` com chave `${remoteJid}|${sender}`. Duas pessoas
no mesmo grupo têm pilhas independentes; a mesma pessoa em chats diferentes
também. Nada de “última seleção” global.

---

## 5. Fallback (nunca fica mudo)

| Situação | O que acontece |
| --- | --- |
| envio da lista falhou (`{ok:false}` ou exceção) | erro logado + o **mesmo menu** vai em texto numerado |
| modo seguro / socket sem `sendMessage` | lista não é tentada; texto numerado direto |
| a pessoa responde só o número (`3`) | é interpretado no menu em que ela estava (por chat) |
| ID desconhecido ou opção inexistente | avisa “opção não existe mais” e reabre o menu anterior |
| ação sem implementação | responde “esta opção não está conectada” (nada de botão morto) |

---

## 6. Testes

```bash
OWNER_NUMBER=5511999999999 node test/interactiveMenus.test.js
```

Cobre 13 cenários: envio do menu principal, submenu, extração de
`selectedRowId`, respostas embrulhadas (ephemeral/viewOnce/editada), execução
real de ação, navegação por categoria, voltar, usuários simultâneos, grupo ×
privado, seleção inválida, fallback de texto, erro de envio sem crash e
permissões preservadas.

Suíte completa:

```bash
for f in test/*.test.js; do node "$f" || echo "FALHOU: $f"; done
```
