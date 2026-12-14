#!/bin/bash
# Tests of sc.sh, the Mac's update command: a made-up home and made-up programs that only write down how
# they were called. Run: bash test_sc.sh
here="$(cd "$(dirname "$0")" && pwd)"
root="$(mktemp -d)"
trap 'rm -rf "$root"' EXIT
failures=0

# A fresh home with both clones and every harness, a copy of sc.sh to run, and an empty record of calls.
fresh() {
  rm -rf "$root/home" "$root/bin" "$root/calls"
  export HOME="$root/home" SC_CALLS="$root/calls"
  mkdir -p "$root/bin" "$HOME/.claude/local-mods/.git" "$HOME/.config/opencode/plugins/speedy-code/.git" \
    "$HOME/.local/bin" "$HOME/.claude/speedy-code/venv/bin" "$HOME/.config/opencode/speedy-code/venv/bin"
  : > "$SC_CALLS"
  cp "$here/sc.sh" "$root/sc.sh"
  for name in claude opencode bun uv pi gentle-shell; do program "$root/bin/$name"; done
  program "$HOME/.local/bin/agy"
  program "$HOME/.claude/speedy-code/venv/bin/python"
  program "$HOME/.config/opencode/speedy-code/venv/bin/python"
  cat > "$root/bin/git" <<'GIT'
#!/bin/bash
echo "git $*" >> "$SC_CALLS"
case "$*" in
  *"$SC_GIT_FAILS"*pull*) [ -n "$SC_GIT_FAILS" ] && exit 1 ;;
esac
case "$1" in
  clone) mkdir -p "$3/.git" "$3/setup"; printf '#!/bin/bash\necho "installer $0" >> "$SC_CALLS"\n[ -z "$SC_INSTALL_FAILS" ]\n' > "$3/setup/install.sh" ;;
esac
# A pull that brings a newer sc.sh.
case "$*" in *pull*) [ -n "$SC_NEWER" ] && [ -z "$SC_AGAIN" ] && echo '# newer' >> "$SC_NEWER" ;; esac
case "$*" in *log*) echo 'abc1234 the last commit' ;; esac
exit 0
GIT
  chmod +x "$root/bin/git"
}

program() {
  printf '#!/bin/bash\necho "%s $*" >> "$SC_CALLS"\n' "$(basename "$1")" > "$1"
  chmod +x "$1"
}

run() { out="$(PATH="$root/bin:/usr/bin:/bin" bash "$root/sc.sh" "$@" 2>&1)"; code=$?; }

check() {
  if eval "$2"; then return; fi
  failures=$((failures + 1))
  echo "FAIL $1"
  echo "  calls:"; sed 's/^/    /' "$SC_CALLS"
  echo "  output:"; echo "$out" | sed 's/^/    /'
}
called() { grep -q -- "$1" "$SC_CALLS"; }
times() { grep -c -- "$1" "$SC_CALLS"; }
says() { echo "$out" | grep -q -- "$1"; }

fresh; run
check 'all five: each clone is pulled once' '[ "$(times "local-mods pull --ff-only")" = 1 ] && [ "$(times "plugins/speedy-code pull --ff-only")" = 1 ]'
check 'all five: Claude Code reads its marketplace again' 'called "claude plugin marketplace update speedy-code"'
check 'all five: agy gets its packages and its launcher' 'called "uv pip install -q --python .*venv/bin/python ptyprocess pyte" && called "python .*setup/agy_command.py install"'
check 'all five: bun install runs once for OpenCode, Pi and Gentle Shell' '[ "$(times "^bun install")" = 1 ]'
check 'all five: the extension is registered once' '[ "$(times "setup/pi_extension.py")" = 1 ]'
check 'all five: the list names each harness with its command' 'for one in "Claude Code *se abre con: claude" "OpenCode *se abre con: opencode" "agy *se abre con: agy" "Pi *se abre con: pi" "Gentle Shell *se abre con: gentle-shell"; do says "✔ $one *actualizado" || exit 1; done'
check 'all five: where each clone is' 'says "Claude Code y agy: abc1234 the last commit" && says "OpenCode, Pi y Gentle Shell: abc1234 the last commit"'
check 'all five: it ends well' '[ "$code" = 0 ]'

fresh; rm "$root/bin/gentle-shell"; run
check 'one missing: it is listed as not installed' 'says "– Gentle Shell *no está instalado"'
check 'one missing: the others are still updated' 'says "✔ Pi .*actualizado" && called "setup/pi_extension.py" && [ "$code" = 0 ]'

fresh; rm "$root/bin/opencode" "$root/bin/pi" "$root/bin/gentle-shell"; run
check 'a clone nobody needs is left alone' '! called "plugins/speedy-code pull" && ! called "^bun install" && says "✔ Claude Code"'

fresh; run opencode
check 'one named: only its clone and its step' 'called "plugins/speedy-code pull" && ! called "local-mods pull" && ! called "claude plugin" && ! called "pi_extension"'
check 'one named: the others are listed as not asked' 'says "· Claude Code *se abre con: claude *instalado, no pedido esta vez" && says "✔ OpenCode"'

fresh; run gentle
check 'gentle is gentle-shell' 'says "✔ Gentle Shell .*actualizado" && says "· Pi "'

fresh; SC_GIT_FAILS=local-mods run
check 'a pull that fails: its harnesses say so, the others go on' 'says "✘ Claude Code .*falló git pull" && says "✘ agy .*falló git pull" && says "✔ OpenCode" && ! called "claude plugin"'
check 'a pull that fails: it ends badly' '[ "$code" = 1 ]'

fresh; rm -rf "$HOME/.config/opencode/plugins/speedy-code"; run
check 'no clone yet: cloned and installed' 'called "git clone https://github.com/corbaz/speedy-code-opencode .*plugins/speedy-code" && called "installer setup/install.sh" && says "✔ OpenCode"'

fresh; rm -rf "$HOME/.config/opencode/plugins/speedy-code"; SC_INSTALL_FAILS=1 run
check 'a first install that fails: it says so' 'says "✘ OpenCode .*falló la instalación" && [ "$code" = 1 ]'
: > "$SC_CALLS"; run
check 'a first install that failed is tried again, not passed for an update' 'called "installer setup/install.sh" && says "✔ OpenCode .*actualizado" && [ "$code" = 0 ]'
: > "$SC_CALLS"; run
check 'a first install that ended is not run again' '! called "installer setup/install.sh" && called "plugins/speedy-code pull"'

fresh; rm "$root/bin/gentle-shell"; run opencode
check 'one named, another missing: the missing one is not listed as installed' 'says "– Gentle Shell *no está instalado" && says "· Pi .*instalado, no pedido esta vez"'

fresh; run nothing
check 'an unknown name: the usage, and nothing runs' 'says "^uso: sc" && [ "$code" = 2 ] && [ ! -s "$SC_CALLS" ]'

fresh; SC_NEWER="$root/sc.sh" run
check 'a newer sc: it starts again once, and ends well' '[ "$(times "local-mods pull --ff-only")" = 2 ] && [ "$(times "claude plugin marketplace update")" = 1 ] && [ "$code" = 0 ]'

if [ "$failures" = 0 ]; then echo 'ok'; else echo "$failures failed"; exit 1; fi
