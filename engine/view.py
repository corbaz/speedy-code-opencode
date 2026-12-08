"""One pasted image in a popup on macOS, as view.ps1 shows it on Windows: the file named by SPEEDY_IMAGE.

The popup stands in the middle of the screen the pointer is on, in the picture's own proportions, up to 80% of
that screen's working area and never larger than the picture. With SPEEDY_SAVE, a capture just taken: that is
the name it is saved under, and the title; Guardar copies the picture to ~/Pictures/speedy-code and says
`saved <the path, UTF-8 in Base64>`, or `save-failed`; the capture's file goes as the popup closes. With
SPEEDY_HAS_INFO=1, Info at the left of the bottom line says `info <the image's path, UTF-8 in Base64>`: the mod
shows over the popup, in a dialog, its name, date, kind, size and path. The close mark or Esc closes it. It says
`shown` once it is up, then `.` every tenth of a second, so the mod wakes to end it; with no one reading,
the write fails and it closes.

Exits 3 with nothing printed when pywebview is missing: the mod then shows the image with Quick Look.
"""
import base64
import mimetypes
import os
import shutil
import sys
import threading
import time

import popup

# The frame's widths, as view.ps1 has them: the contour, the line, the margin, and the band under the top line.
CONTOUR, LINE, MARGIN, BAND = 24, 2, 12, 16
EXTRA_WIDTH = 2 * (CONTOUR + LINE + MARGIN)
EXTRA_HEIGHT = 2 * (CONTOUR + LINE) + BAND + MARGIN
# What the top line needs beside the title: the two marks at the right, and as much at the left.
MARKS_WIDTH = 2 * (26 + 26 + 2) + 48
# The room Guardar takes at the marks' left, for a capture.
SAVE_WIDTH = 96
# The room Info takes at the left of the bottom line, beside the signature.
INFO_WIDTH = 60


def has_info():
    """Whether the popup has Info at the left of its bottom line: SPEEDY_HAS_INFO=1."""
    return os.environ.get('SPEEDY_HAS_INFO') == '1'


def popup_size(image_width, image_height, area_width, area_height, title_width, left=0):
    """The popup's size for a picture of that size: (popup width, popup height, picture width, picture height).
    `left` is the room asked at each side of the title beyond the marks': a capture's Guardar."""
    scale = min(1.0, (area_width * 0.8 - EXTRA_WIDTH) / image_width, (area_height * 0.8 - EXTRA_HEIGHT) / image_height)
    width = max(1, round(image_width * scale))
    height = max(1, round(image_height * scale))
    # A small picture still leaves the top line room for its title and marks: it stays its size, centered.
    # Each side as wide as what stands at the right, when that is wider than the marks.
    return max(width + EXTRA_WIDTH, 2 * CONTOUR + title_width + max(MARKS_WIDTH, 2 * left)), height + EXTRA_HEIGHT, width, height


class Api:
    """What view.html asks and says."""

    def __init__(self, path, width, height, save_as=''):
        self._path = path
        self._width = width
        self._height = height
        self._save_as = save_as

    def asked(self):
        kind = mimetypes.guess_type(self._path)[0] or 'image/png'
        with open(self._path, 'rb') as file:
            data = base64.b64encode(file.read()).decode('ascii')
        return {'name': self._save_as or os.path.basename(self._path), 'save': bool(self._save_as), 'info': has_info(), 'source': f'data:{kind};base64,{data}', 'width': self._width, 'height': self._height}

    def info(self):
        """Info: the image shown, for the mod to show its name, date, kind, size and path over the popup."""
        popup.say('info ' + base64.b64encode(os.path.abspath(self._path).encode('utf-8')).decode('ascii'))

    def save(self):
        """Guardar: the capture to the person's pictures, under its name. It says where, and whether it went."""
        # An image that is no capture has no name to be saved under, and no Guardar.
        if not self._save_as:
            return False
        try:
            folder = os.path.join(os.path.expanduser('~'), 'Pictures', 'speedy-code')
            os.makedirs(folder, exist_ok=True)
            target = os.path.join(folder, self._save_as)
            shutil.copyfile(self._path, target)
        except OSError:
            popup.say('save-failed')
            return False
        popup.say('saved ' + base64.b64encode(target.encode('utf-8')).decode('ascii'))
        return True

    def shown(self):
        popup.front()
        popup.say('shown')
        threading.Thread(target=self._dots, daemon=True).start()

    def _dots(self):
        while True:
            time.sleep(0.1)
            popup.say('.')

    def close(self):
        # A capture's file was kept for this preview alone.
        if self._save_as:
            try:
                os.remove(self._path)
            except OSError:
                pass
        os._exit(0)


def main():
    try:
        import webview
        import AppKit
    except ImportError:
        return popup.MISSING
    path = os.environ.get('SPEEDY_IMAGE', '')
    picture = AppKit.NSImageRep.imageRepWithContentsOfFile_(path) if path else None
    if picture is None or picture.pixelsWide() < 1 or picture.pixelsHigh() < 1:
        return 1
    screen, area_width, area_height = popup.popup_screen(webview)
    # The title's width, near enough: bold, about nine points a letter, and its space at both sides.
    save_as = os.path.basename(os.environ.get('SPEEDY_SAVE', ''))
    name = save_as or os.path.basename(path)
    title_width = 9 * len(name) + 12
    # Guardar's room, at both sides of the title as the marks' is.
    side = (MARKS_WIDTH + 2 * SAVE_WIDTH) / 2 if save_as else 0
    width, height, shown_width, shown_height = popup_size(picture.pixelsWide(), picture.pixelsHigh(), area_width, area_height, title_width, side)
    # The bottom line has room for the signature, and Info at its left.
    width = max(width, 2 * CONTOUR + popup.sign_width() + (INFO_WIDTH if has_info() else 0))
    popup.open_window(webview, name, 'view.html', Api(path, shown_width, shown_height, save_as), width, height, screen)
    return 0


if __name__ == '__main__':
    sys.exit(main())
