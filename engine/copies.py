"""The images copied in a popup on macOS, as copies.ps1 shows them on Windows and Windows + V its history: a
card each, newest first, the picture itself made to fit the card, its number, when it was copied and its size
under it; the list scrolls. SPEEDY_COPIES is the history's folder (history.json, as clipboard.js keeps it).

A card pressed hides the popup, hands the keys back to the terminal and says `pick <id>`: the mod pastes that
image as 🖼️ pastes. "Borrar historial" says `clear` and the list empties. The close mark or Esc closes it. It
says `shown` once it is up, then `.` every tenth of a second, so the mod wakes to end it; with no one
reading, the write fails and it closes.

Exits 3 with nothing printed when pywebview is missing: the mod then shows the menu above the prompt.
"""
import base64
import json
import os
import sys
import threading
import time

import popup

# The frame's widths, as copies.ps1 has them, and a card's width; the list as tall as its cards, at most 80%
# of the screen.
CONTOUR, LINE, MARGIN, BAND = 24, 2, 12, 16
CARD_WIDTH = 380
CARD_HEIGHT = 220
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
        path = os.path.join(folder, str(one.get('file', '')))
        try:
            with open(path, 'rb') as file:
                source = 'data:image/png;base64,' + base64.b64encode(file.read()).decode('ascii')
        except OSError:
            continue
        at = str(one.get('at', ''))
        shown.append({
            'id': one.get('id'), 'number': f'{len(shown) + 1:02d}', 'at': at[11:16] if len(at) >= 16 else at,
            'width': one.get('width'), 'height': one.get('height'), 'source': source,
        })
    return shown


def popup_size(count, area_width, area_height):
    """The popup's size for `count` cards: one card wide with the scroll bar's room, as tall as they are."""
    width = max(CARD_WIDTH + 16 + EXTRA_WIDTH, 2 * CONTOUR + popup.sign_width())
    height = min(area_height * 0.8, max(1, count) * (CARD_HEIGHT + 10) + EXTRA_HEIGHT)
    return width, max(200, int(height))


class Api:
    """What copies.html asks and says."""

    def __init__(self, folder):
        self._folder = folder
        self._window = None

    def asked(self):
        return copies(self._folder)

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

    def shown(self):
        popup.front()
        popup.say('shown')
        threading.Thread(target=self._dots, daemon=True).start()

    def _dots(self):
        while True:
            time.sleep(0.1)
            popup.say('.')

    def close(self):
        os._exit(0)


def main():
    try:
        import webview
    except ImportError:
        return popup.MISSING
    folder = os.environ.get('SPEEDY_COPIES', '')
    screen, area_width, area_height = popup.popup_screen(webview)
    width, height = popup_size(len(copies(folder)), area_width, area_height)
    popup.open_window(webview, 'Imágenes copiadas', 'copies.html', Api(folder), width, height, screen)
    return 0


if __name__ == '__main__':
    sys.exit(main())
