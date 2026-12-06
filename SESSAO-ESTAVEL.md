# Sessão estável — por que caía e o que mudou

Este documento responde às duas queixas, com o que foi **encontrado no código e no
histórico do git**, e lista o que o código faz hoje para não repetir.

1. **A sessão cai sozinha e volta a pedir pareamento.**
2. **Os contatos recebem, do nada, "as mensagens agora usam criptografia de ponta
   a ponta" e "esta empresa agora usa um serviço seguro da Meta", sem terem
   mandado mensagem.**

As duas têm a mesma raiz: **a identidade do WhatsApp sendo trocada**, ou por uma
segunda instância usando a mesma sessão, ou por arquivos de sessão sobrescritos
por uma atualização. Quando a identidade/dispositivo muda, o WhatsApp reanuncia a
"troca de aparelho" para todas as conversas — e o contato vê isso como aviso de
segurança. Não é mensagem enviada pelo bot: é o WhatsApp reagindo a uma sessão
nova ou re-negociada.

---

## 1. O que foi encontrado (evidência)

| # | Achado | Onde |
|---|--------|------|
| 1 | `sessao/` estava **versionada no git** (16.495 arquivos no commit `b3874560`). | `git ls-tree -r b3874560 -- sessao` |
| 2 | O commit `09aa9d0d` **apagou** esses 16.495 arquivos; o `HEAD` atual tem **0**. | `git log --diff-filter=D -- sessao` |
| 3 | O `update.sh` fazia `git stash push` de tudo e, com `--force`, `git reset --hard "$UPSTREAM"` — **inclusive na pasta da sessão**. O bot reescreve `creds.json`/pre-keys enquanto roda, então a atualização devolvia esses arquivos ao estado **do commit**. | `update.sh` (trecho do stash e do reset) |
| 4 | `handleLogout()` fazia `unlink` em `creds.json` ao receber `loggedOut` (401), sem confirmar que a sessão estava realmente inválida. | `connection/sessionRecovery.js` |
| 5 | `utils/singleInstance.js` era um PID em `tmp/.lock`: só valia na mesma máquina e falhava aberto (se `tmp/` sumisse, "ninguém está rodando"). Termux + hospedagem com a mesma sessão = dois sockets no mesmo número → **440** → disputa e reanúncio. | `utils/singleInstance.js` |
| 6 | `update-zip.sh` empacotava `sessao/` no zip entregue — levando a identidade registrada para outra máquina. | `update-zip.sh` |
| 7 | `creds.update` chamava `saveCreds` a cada evento, sem fila: duas gravações simultâneas no mesmo `creds.json`. | `connection/connect.js` |

O ponto 3 explica o sintoma "depois de atualizar, perdi a sessão". O ponto 5 explica
"caiu e os contatos receberam aviso de novo". O ponto 2 é a bomba armada: quem
fizesse `git pull` desse estado perdia a pasta.

---

## 2. O que o código faz agora

### 2.1 Uma instância por sessão (`utils/sessionGuard.js`)

A trava mora **dentro da pasta de sessão** (`.instance-lock.json`), com:

* `instanceId`, `pid`, `host` (máquina), `bootId`, `startedAt`;
* **heartbeat** de 15 s (se o processo morre, o lock caduca);
* checagem de `/proc/<pid>/cmdline` para não confundir PID reciclado com o bot;
* **`--force`** explícito para assumir quando a outra realmente não existe.

Se outra instância viva estiver com a sessão, o bot **não sobe** e sai com
**código 3**; o `start.sh` reconhece esse código e **não entra em loop de
restart**. Antes: dois processos brigando, 440 em série.

### 2.2 Credencial nunca é apagada automaticamente

Ao receber `loggedOut`, as credenciais são **movidas** para
`<sessão>/_invalid/<data>/` (arquivadas, não apagadas) e um snapshot da pasta é
tirado antes. Pareamento novo deixou de ser consequência automática de um 401.

### 2.3 Atualização não toca na sessão (`update.sh`)

* alteração local só conta se estiver **fora** da pasta de sessão;
* o stash usa `:(exclude)sessao` / `:(exclude)session` — credenciais nunca vão
  para o stash (era isso que as revertia);
* antes do git, a sessão é copiada para `backup/pre-update-<data>/`;
* depois do git, se a pasta tiver sido apagada pelo commit, ela é **restaurada do
  snapshot** (`[SESSION_AFTER_GIT]`);
* avisa se a pasta estiver versionada, com o comando para tirar do git **sem
  apagar do disco**.

### 2.4 Zip não leva a identidade (`update-zip.sh`)

`sessao/`, `session/`, `sessions/`, `.git/`, `logs/`, `backup/` ficam de fora por
padrão. Para transferir de propósito (desligando o aparelho antigo antes):
`./update-zip.sh --com-sessao`.

### 2.5 Sessão com cópia e restauração

* snapshot automático da **pasta inteira** ao conectar, no máximo a cada 6 h,
  mantendo as 2 últimas (`backup/sessao-snapshot-*`);
* no boot, se a pasta estiver vazia, a sessão é **devolvida do snapshot local** —
  sem novo pareamento (`SESSION_AUTO_RESTORE=0` desliga);
* `npm run sessao:restaurar` lista/restaura snapshots, sempre preservando o
  estado atual antes de escrever.

### 2.6 Gravação de credenciais em fila

`creds.update` agora entra numa fila (`[CREDS_SAVE]`), uma gravação por vez, com
duração e tamanho da fila no log. Fim do risco de `creds.json` truncado por
escrita concorrente — um `creds.json` inválido no boot é outra via de identidade
nova.

### 2.7 Logs que respondem "por que caiu"

| Marcador | Diz o quê |
|----------|-----------|
| `[INSTANCE_START]` / `[INSTANCE]` | quem tem a sessão, host, PID |
| `[SOCKET_CREATE]` | geração do socket, tempos de rede, pasta, **inventário da sessão** |
| `[SOCKET_OPEN]` | conectou: instância, PID, sessão restaurada ou pareamento novo |
| `[SOCKET_CLOSE]` | código, motivo, **uptime**, se vai reconectar |
| `[CONNECTION_CONFLICT_STOPPED]` | **440**: outra sessão assumiu o número → não reconecta |
| `[SESSION_ARCHIVE]` | credenciais arquivadas em `_invalid/` |
| `[SESSION_RESTORE]` / `[SESSION_SNAPSHOT]` | snapshot criado / sessão devolvida |
| `[CREDS_SAVE]` / `[CREDS_SAVE_ERROR]` | gravações de credenciais |
| `[PROCESS_EXIT]` | **o processo morreu** (não foi o socket) |

Diagnóstico: `npm run diagnostico` → seção **5) SESSÃO** mostra pasta, registro,
integridade (creds + identity-keys + pre-keys), se está versionada, o conflito
440 registrado, o lock e os snapshots.

---

## 3. O que fazer no aparelho (nesta ordem)

> Nada aqui pede para parear de novo. Se em algum passo o bot disser que a sessão
> está incompleta, **pare** e use o snapshot (passo 4) antes de qualquer pareamento.

**1) Copiar a sessão antes de mexer em git** (uma linha):

```bash
tar -czf ~/joker-backup-$(date +%d%m%y-%H%M).tgz .env sessao session data logs 2>/dev/null
```

**2) Ver o estado atual:**

```bash
cd ~/lua            # sua pasta
git status --short | head
npm run diagnostico
```

**3) Sair da sessão versionada (sem apagar nada do disco):**

```bash
git rm -r --cached sessao 2>/dev/null
git commit -m "sessao fora do git (arquivos continuam no disco)"
```

**4) Se a pasta já tiver sido esvaziada por um pull:**

```bash
npm run sessao:restaurar            # lista snapshots
npm run sessao:restaurar -- --ultimo
```

**5) Garantir UM bot só.** Se roda no Termux e também numa hospedagem, deixe
apenas um. O segundo vai recusar subir com "já existe outro bot rodando com esta
sessão" — é o comportamento correto.

**6) Atualizar código** só depois de 1–5, com `./update.sh` (já protegido) ou:

```bash
git fetch origin
git checkout -B <branch> FETCH_HEAD
```

---

## 4. Como confirmar que o problema acabou (sem achismo)

Depois de reiniciar **uma** instância, observe no log por 24–48 h:

1. **Um único `[SOCKET_OPEN]` por reinício** e `[SOCKET_CLOSE]` só com códigos
   esperados (`428`/`515` são normais; `440` não pode aparecer).
2. **Nenhum `[CONNECTION_CONFLICT_STOPPED]`** — se aparecer, ainda há outro
   aparelho/processo com a mesma sessão; o arquivo `.conflict.json` na pasta da
   sessão diz quando e de qual máquina.
3. **Nenhum `[SESSION_ARCHIVE]`** e `creds.json` com mtime parado (só muda em
   renovação normal de chaves, não a cada boot).
4. **`npm run diagnostico`** → `integridade: ✅ completa` e `pasta de sessão fora
   do git`.
5. **Do lado do contato**: sem aviso novo de criptografia/empresa segura depois
   do último reinício. Se continuar aparecendo com (1)–(4) em ordem, o próximo
   suspeito é uso simultâneo em outro aparelho — e o `.conflict.json` vai provar.

Enquanto (2) ou (3) aparecerem, **não** é caso de parear de novo: é caso de
descobrir quem mais está usando a mesma sessão.
