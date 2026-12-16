#!/bin/bash
set -euo pipefail

cd "$(dirname "$0")/.."
repo=$(pwd -P)
destination=/Applications/Ayllu.app
executable="$destination/Contents/MacOS/Ayllu"

fail() {
  printf '%s\n' "$*" >&2
  exit 1
}

[[ $(uname -s) == Darwin && $(uname -m) == arm64 ]] || fail 'Execute em um Mac Apple Silicon com um terminal arm64.'
[[ -w /Applications ]] || fail 'A conta atual precisa ter permissão de escrita em /Applications.'

if [[ ${1:-} != --locked ]]; then
  exec /usr/bin/lockf -t 0 /Applications/.ayllu-reinstall.lock /bin/bash "$repo/scripts/reinstall-local.sh" --locked
fi

ayllu_pids() {
  ps -ww -axo pid=,uid=,comm= | awk -v uid="$(id -u)" -v repo="$repo" '
    $2 == uid && ($0 ~ /\/(Ayllu|Minkayni)\.app\/Contents\/(MacOS|Frameworks)\// ||
      index($0, repo "/node_modules/electron/dist/Electron.app/Contents/")) { print $1 }
  '
}

stop_ayllu() {
  local pids pid second
  pids=$(ayllu_pids) || return 1
  for pid in $pids; do kill -TERM "$pid" 2>/dev/null || true; done
  for ((second = 0; second < 10; second++)); do
    pids=$(ayllu_pids) || return 1
    [[ -n $pids ]] || return 0
    sleep 1
  done
  for pid in $pids; do kill -KILL "$pid" 2>/dev/null || true; done
  for ((second = 0; second < 5; second++)); do
    pids=$(ayllu_pids) || return 1
    [[ -n $pids ]] || return 0
    sleep 1
  done
  return 1
}

bundle_version() {
  /usr/libexec/PlistBuddy -c 'Print :CFBundleShortVersionString' "$1/Contents/Info.plist"
}

wait_for_backend() {
  local second pid port
  for ((second = 0; second < 45; second++)); do
    pid=$(ps -ww -axo pid=,comm= | awk -v exe="$executable" 'substr($0, index($0, "/")) == exe { print $1 }')
    if [[ $pid =~ ^[0-9]+$ ]]; then
      port=$(/usr/sbin/lsof -a -nP -p "$pid" -iTCP -sTCP:LISTEN -Fn 2>/dev/null |
        sed -n 's/^n127\.0\.0\.1:\([0-9][0-9]*\)$/\1/p' | head -n 1) || true
      if [[ -n $port ]] && curl -fs --max-time 2 --noproxy '*' "http://127.0.0.1:$port/api/health" |
        node -e 'if (JSON.parse(require("node:fs").readFileSync(0, "utf8")).ok !== true) process.exit(1)' 2>/dev/null; then
        printf 'Ayllu v%s em %s (PID %s, porta %s).\n' "$version" "$destination" "$pid" "$port"
        return 0
      fi
    fi
    sleep 1
  done
  return 1
}

build_dir=
stage=
installed=0
cleanup() {
  local status=$?
  trap - EXIT
  if [[ $status != 0 && -n $stage ]]; then
    if [[ $installed == 1 ]]; then
      if ! stop_ayllu || ! mv "$destination" "$stage/failed.app"; then
        printf 'Falha ao retirar a instalação nova. Pacotes disponíveis em %s.\n' "$stage" >&2
        stage=
      fi
    fi
    if [[ -n $stage && -e "$stage/previous.app" ]]; then
      if mv "$stage/previous.app" "$destination"; then
        open "$destination" || true
      else
        printf 'Restaure o app anterior a partir de %s/previous.app.\n' "$stage" >&2
        stage=
      fi
    fi
  fi
  [[ -z $stage ]] || rm -rf -- "$stage"
  [[ -z $build_dir ]] || rm -rf -- "$build_dir"
  exit "$status"
}

trap cleanup EXIT
trap 'exit 130' INT
trap 'exit 143' TERM

stop_ayllu || fail 'Não consegui encerrar todas as instâncias do Ayllu.'
version=$(node -p 'require("./package.json").version')
npm run typecheck
build_dir=$(mktemp -d "${TMPDIR:-/tmp}/ayllu-reinstall.XXXXXXXX")
CSC_IDENTITY_AUTO_DISCOVERY=false npm run build:mac -- --config.directories.output="$build_dir"
built_app="$build_dir/mac-arm64/Ayllu.app"
[[ $(bundle_version "$built_app") == "$version" ]] || fail 'A versão do pacote gerado diverge do package.json.'

mkdir -p dist
for extension in dmg zip; do
  artifact="Ayllu-$version-mac-arm64.$extension"
  mv -f "$build_dir/$artifact" "dist/$artifact"
done

stage=$(mktemp -d /Applications/.ayllu-reinstall.XXXXXXXX)
ditto "$built_app" "$stage/Ayllu.app"
if xattr -r "$stage/Ayllu.app" | grep -F 'com.apple.quarantine' >/dev/null; then
  xattr -dr com.apple.quarantine "$stage/Ayllu.app"
fi

stop_ayllu || fail 'Uma instância do Ayllu voltou a abrir durante o build.'
if [[ -e $destination || -L $destination ]]; then
  mv "$destination" "$stage/previous.app"
fi
mv "$stage/Ayllu.app" "$destination"
installed=1
open "$destination"
[[ $(bundle_version "$destination") == "$version" ]] && wait_for_backend || fail 'Não consegui confirmar a inicialização da versão instalada.'
