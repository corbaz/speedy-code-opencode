"""The explorer's dialog on macOS: dialog.html in a popup, as dialog.ps1 is on Windows.

  SPEEDY_MODE=rename: the name and the extension of SPEEDY_FILE. Prints `rename <base64 of the UTF-8 new name>`, or `cancel`.
  SPEEDY_KIND=dir: a folder; one field for its name, and Borrar says it goes with what it holds.
  SPEEDY_MODE=delete: asks whether SPEEDY_FILE goes to the Trash. Prints `delete` or `cancel`.
  SPEEDY_MODE=paste: asks whether SPEEDY_FILE is copied or moved into the folder SPEEDY_TARGET, then whether
    for sure. Prints `copy`, `move` or `cancel`. With SPEEDY_ONLY=copy (a file of another machine, which stays
    there) it only asks whether for sure.
  SPEEDY_MODE=mkdir: the name of a folder to make in the folder SPEEDY_FILE. Prints `mkdir <base64 of the UTF-8
    name>`, or `cancel`.
  SPEEDY_MODE=info: what the explorer read of SPEEDY_FILE (SPEEDY_INFO: Base64 of UTF-8 lines `label<TAB>value`),
    each label at the left and its value at its right, and Copiar / Cerrar. Wider, and as tall as its rows.
    Prints `copy` or `cancel`.

Exits 3 with nothing printed when pywebview is missing: the mod then asks with the system's dialog.
"""
import base64
import binascii
import math
import os
import re
import sys

import popup

# One size for Renombrar, Borrar and Pegar, the one dialog.ps1 has.
WIDTH, HEIGHT = 544, 282
TITLES = {'rename': 'Renombrar', 'delete': 'Borrar', 'paste': 'Pegar', 'mkdir': 'Nueva carpeta', 'info': 'Info'}
# Info is wider, as dialog.ps1's: its values are long, a path above all. Each row is a line of 22 pixels, or up
# to three for a long value, with 6 between rows; the frame, the room over the rows and the buttons under them
# take the rest.
INFO_WIDTH = 704
INFO_FRAME = 2 * 38 + 24 + 14 + 38 + 24


def info_rows(text):
    """The rows SPEEDY_INFO holds, each [label, value]; none where it is not Base64 of such lines."""
    try:
        lines = base64.b64decode(text or '', validate=True).decode('utf-8').split('\n')
    except (binascii.Error, ValueError):
        return []
    return [line.rstrip('\r').split('\t', 1) for line in lines if '\t' in line]


def info_height(rows):
    """The dialog's height for its rows: a value's lines guessed from its letters, at 8 pixels each, in the
    width the labels leave it."""
    label = min(200, 14 + 8 * max((len(row[0]) for row in rows), default=0))
    room = INFO_WIDTH - 68 - 48 - label
    lines = sum(min(3, max(1, math.ceil(8 * len(row[1]) / room))) for row in rows)
    return INFO_FRAME + 22 * lines + 6 * len(rows)


class Api:
    """What dialog.html asks and answers."""

    def __init__(self, path, mode, kind, target=''):
        self._path = path
        self._mode = mode
        self._kind = kind
        self._target = target

    def asked(self):
        return {'name': os.path.basename(self._path), 'folder': self._path, 'mode': self._mode, 'kind': self._kind, 'target': self._target,
                'only': os.environ.get('SPEEDY_ONLY', ''), 'suggested': os.environ.get('SPEEDY_NAME', ''),
                'rows': info_rows(os.environ.get('SPEEDY_INFO', '')) if self._mode == 'info' else []}

    def exists(self, name):
        # A new folder's name is looked for in the folder it goes into; a rename's beside the file, and the new
        # name of what is pasted (a rename with a target) in the folder it is pasted into.
        # A path of another machine (`windows:/C:/Users`) is not looked into here: the explorer says, once
        # asked, whether the name is taken there.
        folder = self._path if self._mode == 'mkdir' else self._target if self._target else os.path.dirname(self._path)
        if re.match(r'[A-Za-z][\w.-]+:/', folder):
            return False
        return os.path.lexists(os.path.join(folder, name))

    def shown(self):
        popup.front()

    def finish(self, answer):
        """Says the answer and ends: one answer only, as the process ends with it."""
        popup.say(answer)
        os._exit(0)

    def close(self):
        self.finish('cancel')


def main():
    try:
        import webview
    except ImportError:
        return popup.MISSING
    path = os.environ.get('SPEEDY_FILE', '')
    mode = os.environ.get('SPEEDY_MODE')
    mode = mode if mode in TITLES else 'rename'
    kind = 'dir' if os.environ.get('SPEEDY_KIND') == 'dir' else 'file'
    screen = popup.popup_screen(webview)[0]
    width, height = (INFO_WIDTH, info_height(info_rows(os.environ.get('SPEEDY_INFO', '')))) if mode == 'info' else (WIDTH, HEIGHT)
    popup.open_window(webview, TITLES[mode], 'dialog.html', Api(path.rstrip('/') or path, mode, kind, os.environ.get('SPEEDY_TARGET', '')), width, height, screen)
    return 0


if __name__ == '__main__':
    sys.exit(main())
