#!/data/data/com.termux/files/usr/bin/bash

set -u

PROJECT="$(cd "$(dirname "$0")" && pwd)"
FINAL="$HOME/Joker-KJ.zip"
TMP="$HOME/.Joker-KJ-build.zip"

# A sessão NÃO entra no zip por padrão.
# Motivo: `sessao/` é a IDENTIDADE do WhatsApp do aparelho (creds.json + chaves
# privadas). Levar essa pasta para outro celular/hospedagem faz os dois usarem o
# MESMO dispositivo registrado → o WhatsApp derruba um com 440 (connection
# replaced) → o sobrevivente reanuncia o dispositivo → todo contato recebe de
# novo "as mensagens agora usam criptografia de ponta a ponta" e "esta empresa
# agora usa um serviço seguro da Meta". Além disso, o zip circula por aí.
# Para transferir de propósito: ./update-zip.sh --com-sessao
INCLUIR_SESSAO=0
for arg in "$@"; do
  case "$arg" in
    --com-sessao|--with-session) INCLUIR_SESSAO=1 ;;
  esac
done

echo
echo "╭━━━〔 🃏 〕━━━╮"
echo "┃ ATUALIZAR ZIP ┃"
echo "╰━━━〔 🃏 〕━━━╯"
echo

if [ ! -f "$PROJECT/package.json" ]; then
    echo "❌ package.json não encontrado."
    exit 1
fi

# ----------------------------------------------------------
# Pairing code sempre deve ser jokerkj7
# ----------------------------------------------------------

if [ -f "$PROJECT/connection/pairing.js" ]; then

    if ! grep -Fq \
        "requestPairingCode(check.digits, 'jokerkj7')" \
        "$PROJECT/connection/pairing.js"
    then
        echo "❌ Pairing jokerkj7 não está configurado."
        echo "Não vou gerar ZIP inconsistente."
        exit 1
    fi

fi

# ----------------------------------------------------------
# Validar arquivos críticos
# ----------------------------------------------------------

echo "♠ Validando arquivos críticos..."

for FILE in \
    "$PROJECT/connection/pairing.js" \
    "$PROJECT/utils/stickerMeta.js" \
    "$PROJECT/utils/stickerEngine.js"
do

    [ -f "$FILE" ] || continue

    if ! node --check "$FILE" >/dev/null 2>&1; then

        echo "❌ Erro de sintaxe:"
        echo "$FILE"

        node --check "$FILE"

        exit 1
    fi

done

echo "✅ Arquivos críticos válidos."

# ----------------------------------------------------------
# Limpar backups inúteis
# ----------------------------------------------------------

rm -rf "$PROJECT/backup" 2>/dev/null

find "$PROJECT" \
    -type f \
    \( \
        -name '*.bak' \
        -o \
        -name '*.bak-*' \
        -o \
        -name '*.bak.*' \
    \) \
    -delete \
    2>/dev/null

# ----------------------------------------------------------
# Remover outros ZIPs Lua/Joker
# ----------------------------------------------------------

for DIR in \
    "$HOME" \
    "$HOME/storage/downloads" \
    "$HOME/downloads" \
    "/storage/emulated/0/Download" \
    "/sdcard/Download"
do

    [ -d "$DIR" ] || continue

    find "$DIR" \
        -maxdepth 1 \
        -type f \
        \( \
            -iname '*joker*.zip' \
            -o \
            -iname '*lua*.zip' \
        \) \
        -delete \
        2>/dev/null

done

rm -f "$TMP" "$FINAL"

# ----------------------------------------------------------
# Criar ZIP COMPLETO
# ----------------------------------------------------------

echo
echo "♦ Criando Joker-KJ.zip..."
echo "📦 Projeto: $PROJECT"

cd "$PROJECT" || exit 1

# -r = recursivo / -0 = sem compressão (mais rápido)
# "." = tudo dentro do projeto, MENOS os segredos de sessão.
EXCLUDES=(
    "sessao/*" "session/*" "sessions/*"
    ".git/*" "backup/*" "logs/*" "tmp/*"
    "*.log" "data/sends.jsonl"
    "sessao-snapshot-*" "creds.json" "creds.json.bak" "*.session" "*.session-journal"
)
if [ "$INCLUIR_SESSAO" -eq 1 ]; then
    echo "⚠️  --com-sessao: o zip vai levar credenciais do WhatsApp."
    echo "   Use só para MUDAR de aparelho e desligue o bot antigo antes."
    zip -r -0 -q "$TMP" .
else
    zip -r -0 -q "$TMP" . -x "${EXCLUDES[@]}"
fi

if [ $? -ne 0 ]; then
    echo "❌ Erro ao criar ZIP."
    rm -f "$TMP"
    exit 1
fi

# ----------------------------------------------------------
# Verificar integridade ANTES de substituir
# ----------------------------------------------------------

echo "♣ Testando ZIP..."

if ! unzip -tq "$TMP" >/dev/null 2>&1; then
    echo "❌ ZIP gerado está corrompido."
    rm -f "$TMP"
    exit 1
fi

mv -f "$TMP" "$FINAL"

echo "✅ ZIP íntegro."

# ----------------------------------------------------------
# Conferências
# ----------------------------------------------------------

echo
echo "♥ Conteúdo essencial:"

for ITEM in \
    package.json \
    package-lock.json \
    .env \
    node_modules/ \
    commands/ \
    handlers/ \
    connection/ \
    menus/ \
    utils/ \
    assets/ \
    database/ \
    data/ \
    session/ \
    sessions/ \
    sessao/
do

    if unzip -Z1 "$FINAL" |
       grep -Fq "$ITEM"
    then
        echo "✅ $ITEM"
    fi

done

echo
echo "╭━━━━━━━━━━━━━━━━━━━━╮"
echo "┃ 🃏 JOKER KJ PRONTO 🃏 ┃"
echo "╰━━━━━━━━━━━━━━━━━━━━╯"
echo
echo "📦 ZIP:"
echo "$FINAL"
echo
ls -lh "$FINAL"
echo
echo "📊 Entradas:"
unzip -Z1 "$FINAL" | wc -l
echo
echo "✅ Este é o único ZIP Lua/Joker."
