#!/bin/bash
# speedy-code's update on macOS, the `sc` command. `sc` alone brings speedy-code up to date in every harness
# installed on this Mac and skips the ones that are not; `sc claude`, `sc opencode`, `sc agy`, `sc pi` and
# `sc gentle-shell` do only the ones named. It ends with the list of the harnesses: which are installed, the
# command that opens each, and how its update went.
#
# The same file is in both repositories (speedy-code and speedy-code-opencode), byte for byte: `sc` in
# ~/.zshrc runs the one of whichever clone is there. A new harness is one line in HARNESSES, its
# `installed_` and its `update_`.

# key | name | the command that opens it | the clone its speedy-code lives in. The loops below read it on
# descriptor 3, so the steps they run keep the terminal as their input.
HARNESSES='claude|Claude Code|claude|A
opencode|OpenCode|opencode|B
agy|agy|agy|A
pi|Pi|pi|B
gentle-shell|Gentle Shell|gentle-shell|B'

clone_dir() {
  if [ "$1" = A ]; then echo "$HOME/.claude/local-mods"; else echo "$HOME/.config/opencode/plugins/speedy-code"; fi
}

clone_url() {
  if [ "$1" = A ]; then echo 'https://github.com/corbaz/speedy-code'; else echo 'https://github.com/corbaz/speedy-code-opencode'; fi
}

# What a clone is to the person, for the lines that name it.
clone_name() {
  if [ "$1" = A ]; then echo 'Claude Code y agy'; else echo 'OpenCode, Pi y Gentle Shell'; fi
}

installed_claude() { command -v claude >/dev/null 2>&1; }
installed_opencode() { command -v opencode >/dev/null 2>&1; }
installed_pi() { command -v pi >/dev/null 2>&1; }
installed_gentle_shell() { command -v gentle-shell >/dev/null 2>&1; }

# agy itself: where its installer puts it, or on the PATH past speedy's own launcher of the same name.
installed_agy() {
  [ -x "$HOME/.local/bin/agy" ] && return 0
  local folder IFS=:
  for folder in $PATH; do
    [ "$folder" = "$HOME/.claude/speedy-code/command" ] && continue
    [ -x "$folder/agy" ] && return 0
  done
  return 1
}

# The first install of a clone just made: the repository's own installer, as INSTALL-AI.md says.
first_install() {
  local dir
  dir="$(clone_dir "$1")"
  if [ "$1" = A ]; then
    # The root installer needs Claude Code; with agy alone, the setup below it is enough.
    if installed_claude; then bash "$dir/install.sh"; else bash "$dir/plugins/speedy-code/setup/install.sh"; fi
  else
    (cd "$dir" && bun install && bash setup/install.sh)
  fi
}

# Brings a clone up to date, once per run: pulled where it is, cloned and installed where it is not. A clone
# just made is marked until its installer ends well, so an install that failed is tried again by the next run
# instead of passing for an update.
bring() {
  local state dir pending
  eval "state=\$brought_$1"
  if [ -z "$state" ]; then
    dir="$(clone_dir "$1")"
    pending="$dir/.git/speedy-first-install"
    if [ ! -d "$dir/.git" ]; then
      if git clone "$(clone_url "$1")" "$dir"; then : > "$pending"; else state='la instalación'; fi
    elif ! git -C "$dir" pull --ff-only; then
      state='git pull'
    fi
    if [ -z "$state" ] && [ -f "$pending" ]; then
      if first_install "$1"; then rm -f "$pending"; else state='la instalación'; fi
    fi
    [ -z "$state" ] && state=ok
    eval "brought_$1=\$state"
  fi
  [ "$state" = ok ]
}

# `bun install` in OpenCode's clone, once per run: OpenCode, Pi and Gentle Shell share it.
packages() {
  if [ -z "$packaged" ]; then
    if (cd "$(clone_dir B)" && bun install); then packaged=ok; else packaged=failed; fi
  fi
  [ "$packaged" = ok ]
}

# Pi's and Gentle Shell's extension, registered once per run in the homes that are there.
extension() {
  local py
  if [ -z "$registered" ]; then
    py="$HOME/.config/opencode/speedy-code/venv/bin/python"
    [ -x "$py" ] || py=python3
    if "$py" "$(clone_dir B)/setup/pi_extension.py"; then registered=ok; else registered=failed; fi
  fi
  [ "$registered" = ok ]
}

update_claude() { claude plugin marketplace update speedy-code; }
update_opencode() { packages; }
update_pi() { packages && extension; }
update_gentle_shell() { packages && extension; }

# agy's host needs ptyprocess and pyte in the mod's Python, and its launcher first on the PATH.
update_agy() {
  local py uv
  py="$HOME/.claude/speedy-code/venv/bin/python"
  uv="$(command -v uv || echo "$HOME/.local/bin/uv")"
  "$uv" pip install -q --python "$py" ptyprocess pyte &&
    "$py" "$(clone_dir A)/plugins/speedy-code/setup/agy_command.py" install
}

usage() {
  echo 'uso: sc                  actualiza speedy-code en todos los arneses instalados'
  echo '     sc <arnés> ...      solo en los nombrados: claude, opencode, agy, pi, gentle-shell'
}

main() {
  local wanted='' word key name open clone line id state failed=0 before
  before="$(cksum < "$0")"

  # Which harnesses were asked for: all of them with no argument.
  for word in "$@"; do
    [ "$word" = gentle ] && word=gentle-shell
    if ! echo "$HARNESSES" | grep -q "^$word|"; then usage; return 2; fi
    wanted="$wanted $word "
  done

  # First the clones of the harnesses that are installed and asked for.
  while IFS='|' read -r key name open clone <&3; do
    id="$(echo "$key" | tr - _)"
    if ! "installed_$id"; then
      eval "said_$id='no está instalado'"
    elif [ -n "$wanted" ] && [ "${wanted#* $key }" = "$wanted" ]; then
      eval "said_$id='no pedido'"
    else
      eval "said_$id=pending"
      eval "state=\$brought_$clone"
      [ -z "$state" ] && echo "── speedy-code para $(clone_name "$clone")"
      bring "$clone"
    fi
  done 3<<EOF
$HARNESSES
EOF

  # The pull may have brought a newer `sc`: that one goes on, once.
  if [ -z "$SC_AGAIN" ] && [ "$(cksum < "$0")" != "$before" ]; then
    SC_AGAIN=1 exec bash "$0" "$@"
  fi

  # Then each harness's own step.
  while IFS='|' read -r key name open clone <&3; do
    id="$(echo "$key" | tr - _)"
    eval "state=\$said_$id"
    [ "$state" = pending ] || continue
    eval "state=\$brought_$clone"
    if [ "$state" != ok ]; then
      eval "said_$id=\"falló \$state\""
    else
      echo "── $name"
      if "update_$id"; then eval "said_$id=actualizado"; else eval "said_$id='falló su paso (ver arriba)'"; fi
    fi
  done 3<<EOF
$HARNESSES
EOF

  echo
  echo 'speedy-code en esta Mac:'
  while IFS='|' read -r key name open clone <&3; do
    id="$(echo "$key" | tr - _)"
    eval "state=\$said_$id"
    case "$state" in
      actualizado) printf '  ✔ %-13s se abre con: %-13s %s\n' "$name" "$open" "$state" ;;
      'no está instalado') printf '  – %-13s %s\n' "$name" "$state" ;;
      'no pedido') printf '  · %-13s se abre con: %-13s %s\n' "$name" "$open" 'instalado, no pedido esta vez' ;;
      *) failed=1; printf '  ✘ %-13s se abre con: %-13s %s\n' "$name" "$open" "$state" ;;
    esac
  done 3<<EOF
$HARNESSES
EOF

  # Where each clone is now.
  for clone in A B; do
    eval "state=\$brought_$clone"
    [ -n "$state" ] && [ -d "$(clone_dir "$clone")/.git" ] &&
      echo "  $(clone_name "$clone"): $(git -C "$(clone_dir "$clone")" log -1 --format='%h %s')"
  done
  echo 'Los arneses que estén abiertos toman los cambios al reiniciarlos.'
  return $failed
}

main "$@"
exit $?
