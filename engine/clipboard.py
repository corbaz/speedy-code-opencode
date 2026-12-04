"""The clipboard's history: the last texts and images copied, as Windows + V keeps them.

    clipboard.py watch DIR             watches the clipboard while the program that started it lives
    clipboard.py add-text DIR          keeps the text on stdin, as a copy would
    clipboard.py add-image DIR W H     keeps the W x H pixels on stdin (RGB, a byte each), as a copy would

One watcher writes a DIR at a time: the others wait, and the first to find it free takes over when the
one writing ends. One started again by the same program (a reload) asks the one it started before to go, so
each program has one at most. DIR/history.json holds the copies, newest first, 15 texts and 15 images at most:

    {"next": 7, "texts": [{"id": 6, "text": "...", "at": "2026-12-04 10:31"}],
     "images": [{"id": 5, "file": "images/5.png", "at": "...", "width": 1920, "height": 1080,
                 "thumb": {"width": 16, "height": 10, "pixels": ["1e1e1e", ...]}}]}

The thumb is the image made small, its pixels row by row: a terminal draws two of them in a cell, one above
the other (U+2580, the top one in the glyph's color, the bottom one in its fill). A copy equal to one kept
goes back to the top instead of being kept twice. A copy that holds text is kept as text, the image it may
also hold left out (cells of a spreadsheet); files copied are not kept, nor what a password manager marks
as not for the history.
"""
import hashlib
import json
import os
import struct
import subprocess
import sys
import time
import zlib

LIMIT = 15
# The largest text kept, in characters: what is bigger is not a copy anyone pastes back by hand.
TEXT_LIMIT = 1000000
# The thumb's largest side, in pixels.
THUMB = 16
# How often the clipboard is looked at, and how long the watchers that wait look for the lock again.
TICK = 0.4
WAIT = 2.0


def now_stamp():
    return time.strftime('%Y-%m-%d %H:%M')


# ---- The store -------------------------------------------------------------------------------------------
def load(folder):
    try:
        with open(os.path.join(folder, 'history.json'), encoding='utf-8') as file:
            data = json.load(file)
    except (OSError, ValueError):
        data = {}
    return {
        'next': data.get('next', 1) if isinstance(data.get('next'), int) else 1,
        'texts': [one for one in data.get('texts', []) if isinstance(one, dict) and isinstance(one.get('text'), str)],
        'images': [one for one in data.get('images', []) if isinstance(one, dict) and isinstance(one.get('file'), str)],
    }


def save(folder, data):
    path = os.path.join(folder, 'history.json')
    temporary = path + '.%d.tmp' % os.getpid()
    with open(temporary, 'w', encoding='utf-8', newline='\n') as file:
        json.dump(data, file, ensure_ascii=False)
    # A reader holding the file a moment keeps Windows from replacing it: it is tried again.
    for attempt in range(20):
        try:
            os.replace(temporary, path)
            return
        except OSError:
            if attempt == 19:
                raise
            time.sleep(0.05)


def add_text(folder, text):
    """Keeps a text copied: at the top, once. Says whether it was kept."""
    if not text.strip() or len(text) > TEXT_LIMIT:
        return False
    data = load(folder)
    data['texts'] = [one for one in data['texts'] if one['text'] != text]
    data['texts'].insert(0, {'id': data['next'], 'text': text, 'at': now_stamp()})
    data['next'] += 1
    del data['texts'][LIMIT:]
    save(folder, data)
    return True


def add_image(folder, width, height, rgb, png=None):
    """Keeps an image copied, given as its pixels (RGB): at the top, once. `png`, its file already made."""
    if width <= 0 or height <= 0 or len(rgb) < width * height * 3:
        return False
    digest = hashlib.sha1(struct.pack('>II', width, height) + bytes(rgb[:width * height * 3])).hexdigest()
    data = load(folder)
    images = os.path.join(folder, 'images')
    os.makedirs(images, exist_ok=True)
    same = [one for one in data['images'] if one.get('hash') == digest and os.path.isfile(os.path.join(folder, one['file']))]
    if same:
        kept = dict(same[0], at=now_stamp())
    else:
        name = 'images/%d.png' % data['next']
        with open(os.path.join(folder, name), 'wb') as file:
            file.write(png if png is not None else encode_png(width, height, rgb))
        kept = {'id': data['next'], 'file': name, 'at': now_stamp(), 'width': width, 'height': height,
                'hash': digest, 'thumb': thumb_of(width, height, rgb)}
        data['next'] += 1
    data['images'] = [kept] + [one for one in data['images'] if one.get('hash') != digest]
    gone = data['images'][LIMIT:]
    del data['images'][LIMIT:]
    save(folder, data)
    for one in gone:
        try:
            os.remove(os.path.join(folder, one['file']))
        except OSError:
            pass
    return True


def thumb_size(width, height):
    """The thumb's size: its largest side THUMB, the other as the image has it, an even height (two a cell)."""
    if width >= height:
        small = (THUMB, max(2, round(THUMB * height / width)))
    else:
        small = (max(1, round(THUMB * width / height)), THUMB)
    return small[0], small[1] + small[1] % 2


def thumb_of(width, height, rgb):
    """Each thumb pixel the mean of nine of the image's, spread over the part it stands for."""
    tw, th = thumb_size(width, height)
    pixels = []
    for ty in range(th):
        for tx in range(tw):
            total = [0, 0, 0]
            for sy in range(3):
                y = min(height - 1, int((ty + (sy + 0.5) / 3) * height / th))
                for sx in range(3):
                    x = min(width - 1, int((tx + (sx + 0.5) / 3) * width / tw))
                    at = (y * width + x) * 3
                    total[0] += rgb[at]
                    total[1] += rgb[at + 1]
                    total[2] += rgb[at + 2]
            pixels.append('%02x%02x%02x' % (total[0] // 9, total[1] // 9, total[2] // 9))
    return {'width': tw, 'height': th, 'pixels': pixels}


def encode_png(width, height, rgb):
    stride = width * 3
    raw = bytearray()
    for y in range(height):
        raw += b'\x00'
        raw += rgb[y * stride:(y + 1) * stride]

    def chunk(kind, body):
        return struct.pack('>I', len(body)) + kind + body + struct.pack('>I', zlib.crc32(kind + body) & 0xffffffff)
    return (b'\x89PNG\r\n\x1a\n' + chunk(b'IHDR', struct.pack('>IIBBBBB', width, height, 8, 2, 0, 0, 0)) +
            chunk(b'IDAT', zlib.compress(bytes(raw), 6)) + chunk(b'IEND', b''))


# ---- Windows ---------------------------------------------------------------------------------------------
class Windows:
    CF_UNICODETEXT = 13
    CF_DIB = 8
    CF_HDROP = 15

    def __init__(self):
        import ctypes
        from ctypes import wintypes
        self.ctypes = ctypes
        user32 = ctypes.WinDLL('user32', use_last_error=True)
        kernel32 = ctypes.WinDLL('kernel32', use_last_error=True)
        user32.GetClipboardSequenceNumber.restype = wintypes.DWORD
        user32.OpenClipboard.argtypes = [wintypes.HWND]
        user32.OpenClipboard.restype = wintypes.BOOL
        user32.IsClipboardFormatAvailable.argtypes = [wintypes.UINT]
        user32.GetClipboardData.argtypes = [wintypes.UINT]
        user32.GetClipboardData.restype = ctypes.c_void_p
        user32.RegisterClipboardFormatW.argtypes = [wintypes.LPCWSTR]
        user32.RegisterClipboardFormatW.restype = wintypes.UINT
        kernel32.GlobalLock.argtypes = [ctypes.c_void_p]
        kernel32.GlobalLock.restype = ctypes.c_void_p
        kernel32.GlobalUnlock.argtypes = [ctypes.c_void_p]
        kernel32.GlobalSize.argtypes = [ctypes.c_void_p]
        kernel32.GlobalSize.restype = ctypes.c_size_t
        self.user32 = user32
        self.kernel32 = kernel32
        self.exclude = user32.RegisterClipboardFormatW('ExcludeClipboardContentFromMonitorProcessing')
        self.include = user32.RegisterClipboardFormatW('CanIncludeInClipboardHistory')

    def mark(self):
        return self.user32.GetClipboardSequenceNumber()

    def _bytes(self, kind):
        handle = self.user32.GetClipboardData(kind)
        if not handle:
            return None
        pointer = self.kernel32.GlobalLock(handle)
        if not pointer:
            return None
        try:
            return self.ctypes.string_at(pointer, self.kernel32.GlobalSize(handle))
        finally:
            self.kernel32.GlobalUnlock(handle)

    def read(self):
        """What the clipboard holds: ('text', str), ('image', (width, height, rgb)) or None."""
        for _ in range(10):
            if self.user32.OpenClipboard(None):
                break
            time.sleep(0.05)
        else:
            return None
        try:
            available = self.user32.IsClipboardFormatAvailable
            if available(self.exclude) or available(self.CF_HDROP):
                return None
            if available(self.include):
                flag = self._bytes(self.include)
                if flag and len(flag) >= 4 and struct.unpack('<I', flag[:4])[0] == 0:
                    return None
            if available(self.CF_UNICODETEXT):
                raw = self._bytes(self.CF_UNICODETEXT) or b''
                text = raw.decode('utf-16-le', 'replace').split('\x00', 1)[0]
                return ('text', text.replace('\r\n', '\n')) if text.strip() else None
            if available(self.CF_DIB):
                dib = self._bytes(self.CF_DIB)
                image = dib_pixels(dib) if dib else None
                return ('image', image) if image else None
            return None
        finally:
            self.user32.CloseClipboard()


def dib_pixels(dib):
    """A device-independent bitmap's pixels, top row first, as RGB; None for a kind not read here."""
    if len(dib) < 40:
        return None
    size, width, height, _, bits, compression = struct.unpack('<IiiHHI', dib[:20])
    used = struct.unpack('<I', dib[32:36])[0]
    if width <= 0 or height == 0 or bits not in (24, 32) or compression not in (0, 3):
        return None
    offset = size + (12 if compression == 3 and size == 40 else 0) + used * 4
    if compression == 3:
        masks = struct.unpack('<III', dib[40:52]) if size >= 52 or size == 40 else (0, 0, 0)
        if masks != (0x00ff0000, 0x0000ff00, 0x000000ff):
            return None
    rows = abs(height)
    step = bits // 8
    stride = (width * step + 3) & ~3
    pixels = dib[offset:offset + stride * rows]
    if len(pixels) < stride * rows:
        return None
    order = range(rows - 1, -1, -1) if height > 0 else range(rows)
    packed = bytearray()
    for row in order:
        packed += pixels[row * stride:row * stride + width * step]
    rgb = bytearray(width * rows * 3)
    rgb[0::3] = packed[2::step]
    rgb[1::3] = packed[1::step]
    rgb[2::3] = packed[0::step]
    return width, rows, rgb


def owner_windows():
    """The program that started the watcher, and whether it still runs: the first forebear that is not
    Python, since a virtual environment's python.exe starts the real one and waits for it."""
    import ctypes
    from ctypes import wintypes

    class Entry(ctypes.Structure):
        _fields_ = [('dwSize', wintypes.DWORD), ('cntUsage', wintypes.DWORD), ('th32ProcessID', wintypes.DWORD),
                    ('th32DefaultHeapID', ctypes.c_size_t), ('th32ModuleID', wintypes.DWORD),
                    ('cntThreads', wintypes.DWORD), ('th32ParentProcessID', wintypes.DWORD),
                    ('pcPriClassBase', ctypes.c_long), ('dwFlags', wintypes.DWORD), ('szExeFile', ctypes.c_wchar * 260)]
    kernel32 = ctypes.WinDLL('kernel32', use_last_error=True)
    kernel32.CreateToolhelp32Snapshot.restype = ctypes.c_void_p
    kernel32.CreateToolhelp32Snapshot.argtypes = [wintypes.DWORD, wintypes.DWORD]
    kernel32.Process32FirstW.argtypes = [ctypes.c_void_p, ctypes.c_void_p]
    kernel32.Process32NextW.argtypes = [ctypes.c_void_p, ctypes.c_void_p]
    kernel32.CloseHandle.argtypes = [ctypes.c_void_p]
    kernel32.OpenProcess.restype = ctypes.c_void_p
    kernel32.OpenProcess.argtypes = [wintypes.DWORD, wintypes.BOOL, wintypes.DWORD]
    kernel32.WaitForSingleObject.argtypes = [ctypes.c_void_p, wintypes.DWORD]
    snapshot = kernel32.CreateToolhelp32Snapshot(2, 0)
    table = {}
    entry = Entry()
    entry.dwSize = ctypes.sizeof(Entry)
    ok = kernel32.Process32FirstW(snapshot, ctypes.byref(entry))
    while ok:
        table[entry.th32ProcessID] = (entry.szExeFile.lower(), entry.th32ParentProcessID)
        ok = kernel32.Process32NextW(snapshot, ctypes.byref(entry))
    kernel32.CloseHandle(snapshot)
    pid = os.getppid()
    for _ in range(8):
        name, parent = table.get(pid, ('', 0))
        if not (name.startswith('python') and name.endswith('.exe')):
            break
        pid = parent
    # SYNCHRONIZE: enough to wait on it. Held open, so the number is never another program's.
    handle = kernel32.OpenProcess(0x00100000, False, pid)
    if not handle:
        return pid, lambda: True
    return pid, lambda: kernel32.WaitForSingleObject(handle, 0) != 0


# ---- macOS -----------------------------------------------------------------------------------------------
# Reads the pasteboard and writes what it holds: `text` (the text in the first file), `image W H` and the
# thumb's pixels (the PNG in the second file), `skip` or `none`.
MAC_READ = r'''
ObjC.import('AppKit')
function run (argv) {
  const board = $.NSPasteboard.generalPasteboard
  const types = ObjC.deepUnwrap(board.types) || []
  if (types.some(t => t === 'org.nspasteboard.ConcealedType' || t === 'org.nspasteboard.TransientType' || t === 'public.file-url')) return 'skip'
  const text = board.stringForType('public.utf8-plain-text')
  if (!text.isNil()) {
    text.writeToFileAtomicallyEncodingError(argv[0], true, $.NSUTF8StringEncoding, null)
    return 'text'
  }
  const image = $.NSImage.alloc.initWithPasteboard(board)
  if (image.isNil()) return 'none'
  const rep = $.NSBitmapImageRep.imageRepWithData(image.TIFFRepresentation)
  if (rep.isNil()) return 'none'
  rep.representationUsingTypeProperties($.NSBitmapImageFileTypePNG, $()).writeToFileAtomically(argv[1], true)
  const width = rep.pixelsWide, height = rep.pixelsHigh
  const tw = Number(argv[2]), th = Number(argv[3])
  const space = $.NSColorSpace.sRGBColorSpace
  const pixels = []
  for (let y = 0; y < th; y++) {
    for (let x = 0; x < tw; x++) {
      const c = rep.colorAtXY(Math.min(width - 1, Math.floor((x + 0.5) * width / tw)), Math.min(height - 1, Math.floor((y + 0.5) * height / th))).colorUsingColorSpace(space)
      const hex = v => ('0' + Math.round(Math.max(0, Math.min(1, v)) * 255).toString(16)).slice(-2)
      pixels.push(c.isNil() ? '000000' : hex(c.redComponent) + hex(c.greenComponent) + hex(c.blueComponent))
    }
  }
  return 'image ' + width + ' ' + height + ' ' + pixels.join(' ')
}
'''

# The pasteboard's size before the thumb is made: asked first, so the thumb keeps the image's shape.
MAC_SIZE = r'''
ObjC.import('AppKit')
function run () {
  const board = $.NSPasteboard.generalPasteboard
  const image = $.NSImage.alloc.initWithPasteboard(board)
  if (image.isNil()) return '0 0'
  const rep = $.NSBitmapImageRep.imageRepWithData(image.TIFFRepresentation)
  return rep.isNil() ? '0 0' : rep.pixelsWide + ' ' + rep.pixelsHigh
}
'''


class Mac:
    def __init__(self):
        import ctypes
        self.ctypes = ctypes
        objc = ctypes.cdll.LoadLibrary('/usr/lib/libobjc.A.dylib')
        ctypes.cdll.LoadLibrary('/System/Library/Frameworks/AppKit.framework/AppKit')
        objc.objc_getClass.restype = ctypes.c_void_p
        objc.objc_getClass.argtypes = [ctypes.c_char_p]
        objc.sel_registerName.restype = ctypes.c_void_p
        objc.sel_registerName.argtypes = [ctypes.c_char_p]
        self.send = ctypes.CFUNCTYPE(ctypes.c_void_p, ctypes.c_void_p, ctypes.c_void_p)(('objc_msgSend', objc))
        self.count = ctypes.CFUNCTYPE(ctypes.c_long, ctypes.c_void_p, ctypes.c_void_p)(('objc_msgSend', objc))
        self.board = self.send(objc.objc_getClass(b'NSPasteboard'), objc.sel_registerName(b'generalPasteboard'))
        self.change = objc.sel_registerName(b'changeCount')

    def mark(self):
        return self.count(self.board, self.change)

    def read(self, folder):
        os.makedirs(folder, exist_ok=True)
        text_file = os.path.join(folder, 'read.txt')
        png_file = os.path.join(folder, 'read.png')
        try:
            size = subprocess.run(['osascript', '-l', 'JavaScript', '-e', MAC_SIZE], capture_output=True, text=True, timeout=20).stdout.split()
            width, height = (int(size[0]), int(size[1])) if len(size) == 2 else (0, 0)
            tw, th = thumb_size(width, height) if width and height else (THUMB, THUMB)
            said = subprocess.run(['osascript', '-l', 'JavaScript', '-e', MAC_READ, text_file, png_file, str(tw), str(th)],
                                  capture_output=True, text=True, timeout=60).stdout.strip()
        except (OSError, subprocess.SubprocessError, ValueError):
            return None
        try:
            if said == 'text':
                with open(text_file, encoding='utf-8') as file:
                    return ('text', file.read())
            if said.startswith('image '):
                parts = said.split()
                with open(png_file, 'rb') as file:
                    png = file.read()
                return ('png', (int(parts[1]), int(parts[2]), png, {'width': tw, 'height': th, 'pixels': parts[3:]}))
            return None
        finally:
            for path in (text_file, png_file):
                try:
                    os.remove(path)
                except OSError:
                    pass


def add_png(folder, width, height, png, thumb):
    """Keeps an image the Mac gave as a PNG with its thumb: the PNG's bytes tell one copy from another."""
    digest = hashlib.sha1(png).hexdigest()
    data = load(folder)
    os.makedirs(os.path.join(folder, 'images'), exist_ok=True)
    same = [one for one in data['images'] if one.get('hash') == digest and os.path.isfile(os.path.join(folder, one['file']))]
    if same:
        kept = dict(same[0], at=now_stamp())
    else:
        name = 'images/%d.png' % data['next']
        with open(os.path.join(folder, name), 'wb') as file:
            file.write(png)
        kept = {'id': data['next'], 'file': name, 'at': now_stamp(), 'width': width, 'height': height, 'hash': digest, 'thumb': thumb}
        data['next'] += 1
    data['images'] = [kept] + [one for one in data['images'] if one.get('hash') != digest]
    gone = data['images'][LIMIT:]
    del data['images'][LIMIT:]
    save(folder, data)
    for one in gone:
        try:
            os.remove(os.path.join(folder, one['file']))
        except OSError:
            pass


# ---- Watching --------------------------------------------------------------------------------------------
def take_lock(folder):
    """The lock that makes this the one watcher writing the folder; None while another holds it."""
    handle = open(os.path.join(folder, 'watch.lock'), 'a+b')
    try:
        if sys.platform == 'win32':
            import msvcrt
            handle.seek(0)
            msvcrt.locking(handle.fileno(), msvcrt.LK_NBLCK, 1)
        else:
            import fcntl
            fcntl.flock(handle.fileno(), fcntl.LOCK_EX | fcntl.LOCK_NB)
    except OSError:
        handle.close()
        return None
    return handle


def keep(folder, found):
    if not found:
        return
    kind, value = found
    if kind == 'text':
        add_text(folder, value)
    elif kind == 'image':
        add_image(folder, *value)
    elif kind == 'png':
        add_png(folder, *value)


def read_file(path):
    try:
        with open(path, encoding='utf-8') as file:
            return file.read().strip()
    except OSError:
        return ''


def watch(folder):
    os.makedirs(folder, exist_ok=True)
    if sys.platform == 'win32':
        board = Windows()
        owner, alive = owner_windows()
        read = board.read
    else:
        board = Mac()
        owner = os.getppid()
        # Started by nobody (its program already gone): nobody would ever end it.
        if owner == 1:
            return 0
        alive = lambda: os.getppid() == owner  # noqa: E731 - a parent gone leaves the watcher to another
        read = lambda: board.read(os.path.join(folder, 'reading'))  # noqa: E731
    owner_file = os.path.join(folder, 'watch.owner')
    quit_file = os.path.join(folder, 'watch.quit')
    lock = None
    while lock is None:
        if not alive():
            return 0
        lock = take_lock(folder)
        if lock is None:
            # The one writing was started by this same program: it is asked to go.
            held = read_file(owner_file).split()
            if len(held) == 2 and held[0] == str(owner):
                with open(quit_file, 'w', encoding='utf-8') as file:
                    file.write(held[1])
            time.sleep(TICK if len(held) == 2 and held[0] == str(owner) else WAIT)
    with open(owner_file, 'w', encoding='utf-8') as file:
        file.write('%s %d' % (owner, os.getpid()))
    print('watching', flush=True)
    seen = None
    while alive():
        if read_file(quit_file) == str(os.getpid()):
            try:
                os.remove(quit_file)
            except OSError:
                pass
            return 0
        mark = board.mark()
        if mark != seen:
            # A program puts each of its kinds on the clipboard in turn: read once it is done.
            time.sleep(0.15)
            settled = board.mark()
            if settled != mark:
                continue
            seen = mark
            try:
                keep(folder, read())
            except Exception as error:  # noqa: BLE001 - one copy that cannot be read leaves the others
                sys.stderr.write('%s: %s\n' % (type(error).__name__, error))
        time.sleep(TICK)
    return 0


def main():
    if len(sys.argv) < 3:
        sys.stderr.write(__doc__)
        return 2
    command, folder = sys.argv[1], sys.argv[2]
    if command == 'watch':
        return watch(folder)
    os.makedirs(folder, exist_ok=True)
    if command == 'add-text':
        text = sys.stdin.buffer.read().decode('utf-8')
        print('kept' if add_text(folder, text) else 'none')
        return 0
    if command == 'add-image' and len(sys.argv) == 5:
        width, height = int(sys.argv[3]), int(sys.argv[4])
        print('kept' if add_image(folder, width, height, bytearray(sys.stdin.buffer.read())) else 'none')
        return 0
    sys.stderr.write(__doc__)
    return 2


if __name__ == '__main__':
    sys.exit(main())
