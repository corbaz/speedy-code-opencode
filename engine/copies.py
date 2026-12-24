"""The images copied in a popup on macOS, as copies.ps1 shows them on Windows and Windows + V its history: a
card each, newest first, in 3 columns of 4 rows, the picture itself made to fit the card, its number, when it
was copied and its size under it. SPEEDY_COPIES is the history's folder (history.json, as clipboard.js keeps it).

A card pressed hides the popup, hands the keys back to the terminal and says `pick <id>`: the mod pastes that
image as 🖼️ pastes. A card's box checked hands the keys back and says `paste <id>`: the mod pastes it, the popup
stays up, and each box checked pastes one more; unchecked, it says `unpaste <id>` and the mod takes that image out
of the prompt. SPEEDY_CHECKED names the ids already in the prompt: their boxes open checked. A card's 🗑️ says
`delete <id>` and the card goes. Its ⓘ, at the 🗑's left, says `info <id>`: the mod shows over the popup, in
a dialog, that image's name, date, kind, size and path, the popup still up.
"🗑️ Borrar Historial" says `clear` and the list empties; "⟳ Recargar Imágenes" beside it reads
the history again, and so does the popup by itself once the history holds other images, so an image kept while
it is up (one pasted, a capture of 📸) comes in. The close mark or Esc closes it. It
says `shown` once it is up, then `.` every tenth of a second, so the mod wakes to end it; with no one
reading, the write fails and it closes.

With SPEEDY_STANDBY (a file's path) it gets ready unseen, its page loaded, and waits until the mod writes that
file: its lines `checked <ids>`, `place <folder>` and `branch <branch>` stand for SPEEDY_CHECKED, SPEEDY_PLACE and
SPEEDY_BRANCH. It then deletes the file and comes up at once, the history read again. While it waits it says `.`
once a second, so it ends with the mod. Once up it keeps what the clipboard holds, by clipboard.js.

Exits 3 with nothing printed when pywebview is missing: the mod then shows the menu above the prompt.
"""
import base64
import json
import os
import subprocess
import sys
import threading
import time

import popup

# The frame's widths, as copies.ps1 has them; the cards in 3 columns of 4 rows (the 12 clipboard.js keeps), each
# this wide and tall, the grid within 80% of the screen (copies.html makes the cards smaller when it is not).
CONTOUR, LINE, MARGIN, BAND = 24, 2, 12, 16
COLUMNS, ROWS = 3, 4
CARD_WIDTH = 300
CARD_HEIGHT = 200
GAP = 10
EXTRA_WIDTH = 2 * (CONTOUR + LINE + MARGIN)
EXTRA_HEIGHT = 2 * (CONTOUR + LINE) + BAND + MARGIN


def copies(folder):
    """The images kept, newest first, as the page shows them: id, number, time, size and the picture."""
    try:
        with open(os.path.join(folder, 'history.json'), encoding='utf-8') as file:
            data = json.load(file)
    except (OSError, ValueError):
        return []
    shown = []
    for one in data.get('images') or []:
        if len(shown) == COLUMNS * ROWS:
            break
        path = os.path.join(folder, str(one.get('file', '')))
        try:
            with open(path, 'rb') as file:
                kind = 'gif' if path.lower().endswith('.gif') else 'png'
                source = f'data:image/{kind};base64,' + base64.b64encode(file.read()).decode('ascii')
        except OSError:
            continue
        at = str(one.get('at', ''))
        shown.append({
            'id': one.get('id'), 'number': f'{len(shown) + 1:02d}', 'at': at[11:16] if len(at) >= 16 else at,
            'width': one.get('width'), 'height': one.get('height'), 'source': source,
        })
    return shown


def image_mark(folder):
    """What the history says of its images: their ids, newest first; None while it cannot be read. The popup
    follows a change of it: a text kept writes the file too, but leaves this as it was."""
    try:
        with open(os.path.join(folder, 'history.json'), encoding='utf-8') as file:
            data = json.load(file)
    except (OSError, ValueError):
        return None
    return ','.join(str(one.get('id')) for one in (data.get('images') or [])[:COLUMNS * ROWS])


def popup_size(count, area_width, area_height):
    """The popup's size for `count` cards: 3 cards wide, as many rows tall as they fill, within 80% of the screen."""
    rows = -(-min(count, COLUMNS * ROWS) // COLUMNS)
    width = min(area_width * 0.8, COLUMNS * CARD_WIDTH + (COLUMNS - 1) * GAP + EXTRA_WIDTH)
    height = min(area_height * 0.8, rows * CARD_HEIGHT + (rows - 1) * GAP + EXTRA_HEIGHT) if rows else 200
    return max(int(width), 2 * CONTOUR + popup.sign_width()), max(200, int(height))


class Api:
    """What copies.html asks and says."""

    def __init__(self, folder, area=(1440.0, 900.0), wake=''):
        self._folder = folder
        self._area = area
        self._window = None
        # The wake file it stands by on, until the mod writes it; empty once woken, or with none.
        self._wake = wake

    def asked(self):
        return copies(self._folder)

    def mark(self):
        return image_mark(self._folder)

    def follow(self):
        """While the popup is up, a copy made meanwhile kept by clipboard.js, once: macOS has no watcher."""
        self._clipboard('follow')

    def keep(self):
        """What the clipboard holds now, kept by clipboard.js beside this script: the refresh mark's last copy."""
        self._clipboard('keep')

    def _clipboard(self, command):
        script = os.path.join(os.path.dirname(os.path.abspath(__file__)), 'clipboard.js')
        try:
            subprocess.run(['osascript', '-l', 'JavaScript', script, command, self._folder], capture_output=True, timeout=10)
        except Exception:
            pass

    def fit(self, count):
        """The popup made as tall as `count` cards fill, after the refresh mark read the history again."""
        if self._window is not None:
            self._window.resize(*popup_size(count, *self._area))

    def clear(self):
        popup.say('clear')

    def pick(self, image_id):
        """The popup goes and the terminal has the keys again before the mod pastes the image into it."""
        try:
            if self._window is not None:
                self._window.hide()
        except Exception:
            pass
        popup.give_back()

        def later():
            time.sleep(0.4)
            popup.say(f'pick {int(image_id)}')
            os._exit(0)

        threading.Thread(target=later, daemon=True).start()

    def paste(self, image_id):
        """The keys back to the terminal, the popup still up over it, before the mod pastes the image there."""
        popup.give_back()

        def later():
            time.sleep(0.4)
            popup.say(f'paste {int(image_id)}')

        threading.Thread(target=later, daemon=True).start()

    def checked(self):
        return [int(one) for one in os.environ.get('SPEEDY_CHECKED', '').split(',') if one.isdigit()]

    def sign(self):
        """The signature, each part in its color, as the wake file left SPEEDY_PLACE and SPEEDY_BRANCH."""
        return popup.sign_html()

    def unpaste(self, image_id):
        popup.say(f'unpaste {int(image_id)}')

    def forget(self, image_id):
        popup.say(f'delete {int(image_id)}')

    def info(self, image_id):
        popup.say(f'info {int(image_id)}')

    def shown(self):
        """The page is drawn. Standing by, it waits unseen for the wake file; else it is up: True."""
        if self._wake:
            threading.Thread(target=self._stand_by, daemon=True).start()
            return False
        self._up()
        return True

    def _stand_by(self):
        """Waits for the wake file, saying `.` once a second; then takes what it says and wakes the page."""
        looks = 0
        while not os.path.exists(self._wake):
            time.sleep(0.04)
            looks += 1
            if looks % 25 == 0:
                popup.say('.')
        said = ''
        for _ in range(20):
            try:
                with open(self._wake, encoding='utf-8') as file:
                    said = file.read()
                break
            except OSError:
                time.sleep(0.02)
        take_wake(self._wake)
        self._wake = ''
        for row in said.splitlines():
            for key, name in (('checked ', 'SPEEDY_CHECKED'), ('place ', 'SPEEDY_PLACE'), ('branch ', 'SPEEDY_BRANCH')):
                if row.startswith(key):
                    os.environ[name] = row[len(key):]
        popup.remember_front()
        if self._window is not None:
            self._window.evaluate_js('setTimeout(wake, 0)')

    def woke(self):
        """The page took the wake: the popup shows, at the size its cards ask."""
        if self._window is not None:
            self._window.show()
        self._up()

    def _up(self):
        popup.front()
        popup.say('shown')
        threading.Thread(target=self._dots, daemon=True).start()

    def _dots(self):
        while True:
            time.sleep(0.1)
            popup.say('.')

    def close(self):
        os._exit(0)


def take_wake(path):
    """The wake file gone, once read: none is left behind."""
    try:
        os.remove(path)
    except OSError:
        pass


def main():
    wake = os.environ.get('SPEEDY_STANDBY', '')
    try:
        import webview
    except ImportError:
        # The mod writes the wake file before it knows: it goes, as when it is read.
        if wake:
            take_wake(wake)
        return popup.MISSING
    folder = os.environ.get('SPEEDY_COPIES', '')
    screen, area_width, area_height = popup.popup_screen(webview)
    width, height = popup_size(len(copies(folder)), area_width, area_height)
    popup.open_window(webview, 'Historial de Imágenes', 'copies.html', Api(folder, (area_width, area_height), wake), width, height, screen,
                      hidden=bool(wake))
    return 0


if __name__ == '__main__':
    sys.exit(main())
