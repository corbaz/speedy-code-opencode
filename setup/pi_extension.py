"""speedy-code in Pi and in Gentle Shell (Pi with another home): the extension's path, pi/index.ts of this
clone, in `extensions` of each home's settings.json. Pi loads what that list names when it starts.

Usage: pi_extension.py [--check | --remove] [--entry <pi/index.ts>] [--home <name>=<agent folder>]...

The homes are Pi's (~/.pi/agent) and Gentle Shell's (~/.gentle-shell/agent) unless others are named. A
program that is not installed (no such folder) is left alone. Only the `extensions` list is touched, and
in it only speedy's own entry: one from another clone is replaced, so it is never loaded twice; every
other key and entry stays as it is. A copy of the file as it was goes to settings.json.speedy.bak before
any change, and the file is replaced whole at once, never half written.

Prints one line, what it did for each home: "Pi: registrado, Gentle Shell: ya estaba". With --check it
changes nothing and prints "ok Pi, Gentle Shell" or "fail falta en Pi". With --remove it takes the entry
out: "Pi: quitado". Exits 1 when a file cannot be read or written (the others are still done), and when
--check finds a home without it.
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


def save(path: str, config: dict) -> None:
    if os.path.exists(path):
        shutil.copyfile(path, f"{path}.speedy.bak")
    folder = os.path.dirname(path)
    handle, temporary = tempfile.mkstemp(prefix=f".{SETTINGS}.", dir=folder)
    try:
        with os.fdopen(handle, "w", encoding="utf-8", newline="\n") as target:
            target.write(json.dumps(config, indent=2, ensure_ascii=False) + "\n")
        os.replace(temporary, path)
    except BaseException:
        if os.path.exists(temporary):
            os.remove(temporary)
        raise


def register(home: str, wanted: str) -> str:
    path = os.path.join(home, SETTINGS)
    config = load(path)
    if has(config, wanted):
        return "ya estaba"
    config["extensions"] = [one for one in config.get("extensions", []) if not is_own(one, wanted)] + [wanted]
    save(path, config)
    return "registrado"


def remove(home: str, wanted: str) -> str:
    path = os.path.join(home, SETTINGS)
    config = load(path)
    kept = [one for one in config.get("extensions", []) if not is_own(one, wanted)]
    if len(kept) == len(config.get("extensions", [])):
        return "no estaba"
    config["extensions"] = kept
    save(path, config)
    return "quitado"


def main() -> int:
    sys.stdout.reconfigure(encoding="utf-8")
    arguments = sys.argv[1:]
    flags = {one for one in arguments if one in ("--check", "--remove")}
    here = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
    wanted = os.path.join(here, "pi", "index.ts").replace("\\", "/")
    homes = []
    for at, one in enumerate(arguments):
        if one == "--entry" and at + 1 < len(arguments):
            wanted = arguments[at + 1]
        if one == "--home" and at + 1 < len(arguments) and "=" in arguments[at + 1]:
            homes.append(tuple(arguments[at + 1].split("=", 1)))
    if not homes:
        user = os.path.expanduser("~")
        homes = [("Pi", os.path.join(user, ".pi", "agent")), ("Gentle Shell", os.path.join(user, ".gentle-shell", "agent"))]

    installed = [(name, home) for name, home in homes if os.path.isdir(home)]
    if "--check" in flags:
        missing = []
        for name, home in installed:
            try:
                if not has(load(os.path.join(home, SETTINGS)), wanted):
                    missing.append(name)
            except ValueError as error:
                print(f"fail {name}: {error}")
                return 1
        if missing:
            print(f"fail falta en {', '.join(missing)}")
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
