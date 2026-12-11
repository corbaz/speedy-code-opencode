"""speedy-code in Pi and in Gentle Shell (Pi with another home): the extension's path, pi/index.ts of this
clone, in `extensions` of each home's settings.json. Pi loads what that list names when it starts.

Usage: pi_extension.py [--check | --remove] [--entry <pi/index.ts>] [--home <name>=<agent folder>]...

The homes are Pi's (~/.pi/agent) and Gentle Shell's (~/.gentle-shell/agent) unless others are named. A
program that is not installed (no such folder) is left alone. Only the `extensions` list is touched, and
in it only speedy's own entry: one from another clone is replaced, so it is never loaded twice; every
other key and entry stays as it is. A copy of the file as it was before speedy's entry goes to
settings.json.speedy.bak: a file that already holds the entry (--remove, another clone's) is not copied over
it. The file is replaced whole at once, never half written.

Prints one line, what it did for each home: "Pi: registrado, Gentle Shell: ya estaba". With --check it
changes nothing and prints "ok Pi, Gentle Shell" or "fail falta en Pi" (every home is looked at: "fail Pi: no
pude leer settings.json; falta en Gentle Shell"). With --remove it takes the entry out: "Pi: quitado". Exits 1
when a file cannot be read or written (the others are still done), and when --check finds a home without it
or one it cannot read; 2, with nothing written, for an argument it does not know or one without
its value ("fail argumento desconocido: --chek").
"""

import json
import os
import re
import shutil
import sys
import tempfile

SETTINGS = "settings.json"
# What speedy's entry ends with, whatever the clone it is in.
OWN = "/speedy-code/pi/index.ts"


def same(path: str) -> str:
    """A path as it is compared: with one kind of slash, and without regard to case where it has a drive."""
    plain = path.replace("\\", "/").rstrip("/")
    return plain.casefold() if re.match(r"^[A-Za-z]:", plain) else plain


def is_own(entry: object, wanted: str) -> bool:
    return isinstance(entry, str) and (same(entry) == same(wanted) or same(entry).casefold().endswith(OWN))


def load(path: str) -> dict:
    if not os.path.exists(path):
        return {}
    try:
        with open(path, encoding="utf-8") as source:
            config = json.load(source)
    except (OSError, ValueError) as error:
        raise ValueError(f"no pude leer {SETTINGS} ({error})") from error
    if not isinstance(config, dict):
        raise ValueError(f"{SETTINGS} no es un objeto JSON")
    if not isinstance(config.get("extensions", []), list):
        raise ValueError("extensions no es una lista")
    return config


def has(config: dict, wanted: str) -> bool:
    return any(isinstance(one, str) and same(one) == same(wanted) for one in config.get("extensions", []))


def save(path: str, config: dict, is_as_it_was: bool) -> None:
    """Writes the settings; `is_as_it_was`: the file on disk has nothing of speedy's yet, so it is the one to keep a copy of.

    Settings that are a link (kept in another folder and linked from the home) stay one: the file it names is
    the one replaced, beside itself. The new file keeps who may read the old one."""
    if is_as_it_was and os.path.exists(path):
        shutil.copyfile(path, f"{path}.speedy.bak")
    real = os.path.realpath(path)
    folder = os.path.dirname(real)
    handle, temporary = tempfile.mkstemp(prefix=f".{SETTINGS}.", dir=folder)
    try:
        with os.fdopen(handle, "w", encoding="utf-8", newline="\n") as target:
            target.write(json.dumps(config, indent=2, ensure_ascii=False) + "\n")
        if os.path.exists(real):
            shutil.copymode(real, temporary)
        os.replace(temporary, real)
    except BaseException:
        if os.path.exists(temporary):
            os.remove(temporary)
        raise


def register(home: str, wanted: str) -> str:
    path = os.path.join(home, SETTINGS)
    config = load(path)
    if has(config, wanted):
        return "ya estaba"
    others = [one for one in config.get("extensions", []) if not is_own(one, wanted)]
    is_as_it_was = len(others) == len(config.get("extensions", []))
    config["extensions"] = others + [wanted]
    save(path, config, is_as_it_was)
    return "registrado"


def remove(home: str, wanted: str) -> str:
    path = os.path.join(home, SETTINGS)
    config = load(path)
    kept = [one for one in config.get("extensions", []) if not is_own(one, wanted)]
    if len(kept) == len(config.get("extensions", [])):
        return "no estaba"
    config["extensions"] = kept
    # The file holds speedy's entry: it is not the one to keep a copy of.
    save(path, config, False)
    return "quitado"


def parse(arguments: list) -> tuple:
    """The flags, the entry and the homes asked for. A ValueError says what is not understood: a slip of
    --check must never register, nor a --home badly given fall back to the person's real homes."""
    flags, entry, homes = set(), None, []
    at = 0
    while at < len(arguments):
        one = arguments[at]
        if one in ("--check", "--remove"):
            flags.add(one)
        elif one in ("--entry", "--home"):
            value = arguments[at + 1] if at + 1 < len(arguments) else ""
            if not value or value.startswith("--"):
                raise ValueError(f"{one} necesita un valor")
            if one == "--entry":
                entry = value
            elif "=" not in value:
                raise ValueError("--home necesita <nombre>=<carpeta>")
            else:
                homes.append(tuple(value.split("=", 1)))
            at += 1
        else:
            raise ValueError(f"argumento desconocido: {one}")
        at += 1
    if len(flags) > 1:
        raise ValueError("--check y --remove no van juntos")
    return flags, entry, homes


def main() -> int:
    sys.stdout.reconfigure(encoding="utf-8")
    try:
        flags, entry, homes = parse(sys.argv[1:])
    except ValueError as error:
        print(f"fail {error}")
        return 2
    here = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
    wanted = entry or os.path.join(here, "pi", "index.ts").replace("\\", "/")
    if not homes:
        user = os.path.expanduser("~")
        homes = [("Pi", os.path.join(user, ".pi", "agent")), ("Gentle Shell", os.path.join(user, ".gentle-shell", "agent"))]

    installed = [(name, home) for name, home in homes if os.path.isdir(home)]
    if "--check" in flags:
        missing = []
        unread = []
        for name, home in installed:
            try:
                if not has(load(os.path.join(home, SETTINGS)), wanted):
                    missing.append(name)
            except ValueError as error:
                unread.append(f"{name}: {error}")
        if missing:
            unread.append(f"falta en {', '.join(missing)}")
        if unread:
            print(f"fail {'; '.join(unread)}")
            return 1
        print(f"ok {', '.join(name for name, _ in installed)}" if installed else "ok ni Pi ni Gentle Shell están instalados")
        return 0

    said = []
    failed = False
    for name, home in homes:
        if not os.path.isdir(home):
            said.append(f"{name}: no está instalado")
            continue
        try:
            said.append(f"{name}: {(remove if '--remove' in flags else register)(home, wanted)}")
        except (OSError, ValueError) as error:
            said.append(f"{name}: {error}")
            failed = True
    print(", ".join(said))
    return 1 if failed else 0


if __name__ == "__main__":
    sys.exit(main())
