"""The clipboard's history: the last texts and images copied, as Windows + V keeps them.

    clipboard.py watch DIR             watches Windows' clipboard while the program that started it lives
    clipboard.py add-text DIR          keeps the text on stdin, as a copy would
    clipboard.py add-image DIR W H     keeps the W x H pixels on stdin (RGB, a byte each), as a copy would
    clipboard.py keep-image DIR        keeps the image the clipboard holds now, whatever else it holds, and says
                                       its number in the history (`kept ID`), or `none`
    clipboard.py keep-gif DIR          the same for a GIF file the clipboard holds (copied in the Explorer), alone:
                                       `none` for any other image
    clipboard.py clear DIR KIND        forgets every copy of a kind: texts or images
    clipboard.py forget DIR KIND ID    forgets one copy of a kind, by its id (an image's file too)

macOS keeps no watcher (its endpoint security ends a program that watches the clipboard): clipboard.js keeps
what is pasted with the mod's buttons there instead, in the same file and by the same rules.

One watcher writes a DIR at a time: the others wait, and the first to find it free takes over when the
one writing ends. One started again by the same program (a reload) asks the one it started before to go, so
each program has one at most; one of a newer VERSION asks any older one to go, so a session not reloaded
since an update never keeps the folder from the new code. DIR/history.json holds the copies, newest first, 15 texts and 12 images at most:

    {"next": 7, "texts": [{"id": 6, "text": "...", "at": "2026-12-04 10:31"}],
     "images": [{"id": 5, "file": "images/5.png", "at": "...", "width": 1920, "height": 1080,
                 "thumb": {"width": 32, "height": 18, "pixels": ["1e1e1e", ...]}}]}

The thumb is the image made small (32 x 20 pixels at most), its pixels row by row: a terminal draws two of
them in a cell, one above the other (U+2580, the top one in the glyph's color, the bottom one in its fill).
A copy equal to one kept goes back to the top instead of being kept twice. A copy that holds text is kept as
text, the image it may also hold left out (cells of a spreadsheet); files copied are not kept (an image copied
with the file it was saved to is, and one GIF file is, as `images/ID.gif`, its bytes as they are, so it still
moves), nor what a password manager marks as not for the history. What the watcher could not keep, and why, goes to
DIR/watch.log (the kinds the clipboard held, never what it held).
"""
import contextlib
import hashlib
import json
import os
import struct
import sys
import time
import zlib

LIMIT = 15
# The images kept: the popup of ▾ beside 🖼️ shows them in 3 columns of 4 rows.
IMAGE_LIMIT = 12
# The largest text kept, in characters: what is bigger is not a copy anyone pastes back by hand.
TEXT_LIMIT = 1000000
# The largest GIF kept, in bytes: the popup of images loads each of its cards whole.
GIF_LIMIT = 32 * 1024 * 1024
# The box a thumb fits, in pixels: a cell draws two of them, one above the other, so 16 cells by 10 rows.
THUMB_WIDTH = 32
THUMB_HEIGHT = 20
# How often the clipboard is looked at, and how long the watchers that wait look for the lock again.
TICK = 0.4
WAIT = 2.0
# The watcher's version, written in DIR/watch.owner: one newer takes the folder from an older one. A watcher
# from before versions wrote none, which counts as 0. Raise it with every change to the watcher.
VERSION = 5

# A hold on history.json older than this many seconds was left by a program that died.
STALE = 10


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


@contextlib.contextmanager
def editing(folder):
    """The history held while it is read and written again: the watcher keeping a copy and a 🗑 pressed meanwhile
    take turns, so neither write undoes the other. The hold is the folder DIR/history.lock, made at once or not at
    all, the same one clipboard.js takes on macOS; one left by a program that died goes after STALE seconds, and
    the wait ends after five seconds anyway."""
    os.makedirs(folder, exist_ok=True)
    lock = os.path.join(folder, 'history.lock')
    held = False
    for _ in range(100):
        try:
            os.mkdir(lock)
            held = True
            break
        except FileExistsError:
            try:
                if time.time() - os.path.getmtime(lock) > STALE:
                    os.rmdir(lock)
                    continue
            except OSError:
                pass
            time.sleep(0.05)
        except OSError:
            break
    try:
        yield
    finally:
        if held:
            try:
                os.rmdir(lock)
            except OSError:
                pass


def add_text(folder, text):
    """Keeps a text copied: at the top, once. Says whether it was kept."""
    if not text.strip() or len(text) > TEXT_LIMIT:
        return False
    with editing(folder):
        data = load(folder)
        data['texts'] = [one for one in data['texts'] if one['text'] != text]
        data['texts'].insert(0, {'id': data['next'], 'text': text, 'at': now_stamp()})
        data['next'] += 1
        del data['texts'][LIMIT:]
        save(folder, data)
    return True


def add_image(folder, width, height, rgb, png=None):
    """Keeps an image copied, given as its pixels (RGB): at the top, once. `png`, its file already made.
    Gives the image as the history holds it, the one kept before when it is the same; None when it is no image."""
    if width <= 0 or height <= 0 or len(rgb) < width * height * 3:
        return None
    digest = hashlib.sha1(struct.pack('>II', width, height) + bytes(rgb[:width * height * 3])).hexdigest()
    # The file and the thumb are made before the history is held: they take a while for a large image.
    made = png if png is not None else encode_png(width, height, rgb)
    return keep_image_file(folder, digest, width, height, thumb_of(width, height, rgb), made, 'png')


def add_gif(folder, path):
    """Keeps a GIF file copied, its bytes as they are, so it still moves: at the top, once. Gives it as add_image
    does; None when it is no GIF, cannot be read, or is over GIF_LIMIT."""
    try:
        with open(path, 'rb') as file:
            made = file.read(GIF_LIMIT + 1)
    except OSError:
        return None
    if len(made) > GIF_LIMIT or made[:6] not in (b'GIF87a', b'GIF89a'):
        return None
    first = first_frame(path)
    if not first:
        return None
    width, height, rgb = first
    return keep_image_file(folder, hashlib.sha1(made).hexdigest(), width, height, thumb_of(width, height, rgb), made, 'gif')


def keep_image_file(folder, digest, width, height, thumb, made, extension):
    """An image into the history, by its `digest`: `made`, its file's bytes, as images/ID.`extension`. One kept
    before goes back to the top, its file as it was. Gives the image as the history holds it."""
    with editing(folder):
        data = load(folder)
        images = os.path.join(folder, 'images')
        os.makedirs(images, exist_ok=True)
        same = [one for one in data['images'] if one.get('hash') == digest and os.path.isfile(os.path.join(folder, one['file']))]
        if same:
            kept = dict(same[0], at=now_stamp())
        else:
            name = 'images/%d.%s' % (data['next'], extension)
            with open(os.path.join(folder, name), 'wb') as file:
                file.write(made)
            kept = {'id': data['next'], 'file': name, 'at': now_stamp(), 'width': width, 'height': height,
                    'hash': digest, 'thumb': thumb}
            data['next'] += 1
        data['images'] = [kept] + [one for one in data['images'] if one.get('hash') != digest]
        gone = data['images'][IMAGE_LIMIT:]
        del data['images'][IMAGE_LIMIT:]
        save(folder, data)
    for one in gone:
        try:
            os.remove(os.path.join(folder, one['file']))
        except OSError:
            pass
    return kept


def kept_said(kept):
    """What keep-image says of the image add_image kept: its number in the history, or that there was none."""
    return 'kept %d' % kept['id'] if kept else 'none'


def clear(folder, kind):
    """Forgets every copy of a kind (`texts` or `images`) and the images' files."""
    with editing(folder):
        data = load(folder)
        gone = data[kind]
        data[kind] = []
        save(folder, data)
    for one in gone if kind == 'images' else []:
        try:
            os.remove(os.path.join(folder, one['file']))
        except OSError:
            pass


def forget(folder, kind, copy_id):
    """Forgets one copy of a kind by its id, an image's file too. Says whether there was one."""
    with editing(folder):
        data = load(folder)
        gone = [one for one in data[kind] if one.get('id') == copy_id]
        if not gone:
            return False
        data[kind] = [one for one in data[kind] if one.get('id') != copy_id]
        save(folder, data)
    for one in gone if kind == 'images' else []:
        try:
            os.remove(os.path.join(folder, one['file']))
        except OSError:
            pass
    return True


def note(folder, line):
    """A line in DIR/watch.log, the newest half kept once it grows past 64 KB."""
    path = os.path.join(folder, 'watch.log')
    try:
        if os.path.getsize(path) > 65536:
            with open(path, encoding='utf-8', errors='replace') as file:
                kept = file.read()[-32768:]
            with open(path, 'w', encoding='utf-8') as file:
                file.write(kept)
    except OSError:
        pass
    try:
        with open(path, 'a', encoding='utf-8') as file:
            file.write('%s %s\n' % (time.strftime('%Y-%m-%d %H:%M:%S'), line))
    except OSError:
        pass


def thumb_size(width, height):
    """The thumb's size: the image made to fit THUMB_WIDTH x THUMB_HEIGHT with its shape, an even height."""
    scale = min(THUMB_WIDTH / width, THUMB_HEIGHT / height)
    small_width = max(1, min(THUMB_WIDTH, round(width * scale)))
    small_height = max(2, min(THUMB_HEIGHT, round(height * scale)))
    return small_width, small_height + small_height % 2


def thumb_of(width, height, rgb):
    """Each thumb pixel the mean of the image's over the part it stands for: up to 4 x 4 of them, spread."""
    tw, th = thumb_size(width, height)
    pixels = []
    for ty in range(th):
        top, bottom = ty * height / th, (ty + 1) * height / th
        rows = sorted({min(height - 1, int(top + (bottom - top) * (sy + 0.5) / 4)) for sy in range(4)})
        for tx in range(tw):
            left, right = tx * width / tw, (tx + 1) * width / tw
            columns = sorted({min(width - 1, int(left + (right - left) * (sx + 0.5) / 4)) for sx in range(4)})
            total = [0, 0, 0]
            for y in rows:
                for x in columns:
                    at = (y * width + x) * 3
                    total[0] += rgb[at]
                    total[1] += rgb[at + 1]
                    total[2] += rgb[at + 2]
            count = len(rows) * len(columns)
            pixels.append('%02x%02x%02x' % (total[0] // count, total[1] // count, total[2] // count))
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
        user32.EnumClipboardFormats.argtypes = [wintypes.UINT]
        user32.EnumClipboardFormats.restype = wintypes.UINT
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

    def _gif_file(self):
        """The path of the GIF file the clipboard holds, held open; '' when it holds none, or other files too."""
        raw = self._bytes(self.CF_HDROP) or b''
        # DROPFILES: where the paths start, a point, and whether they are UTF-16; each ends in a zero, the last in two.
        if len(raw) < 20 or not struct.unpack('<I', raw[16:20])[0]:
            return ''
        start = struct.unpack('<I', raw[:4])[0]
        paths = raw[start:].decode('utf-16-le', 'replace').split('\x00\x00', 1)[0].rstrip('\x00').split('\x00')
        return paths[0] if len(paths) == 1 and paths[0].lower().endswith('.gif') else ''

    def kinds(self):
        """The kinds the clipboard holds, by number, for the log: what it held is never written."""
        found, kind = [], 0
        while len(found) < 30:
            kind = self.user32.EnumClipboardFormats(kind)
            if not kind:
                break
            found.append(str(kind))
        return ','.join(found)

    def read(self):
        """
        What the clipboard holds: ('text', str), ('image', (width, height, rgb)) or ('gif', (its file's path, the
        picture of it copied beside it as a DIB, None with none)); ('skip', why) for what is not
        kept; ('busy', why) while it cannot be read yet: another program holds it, or the one that copied
        has not given it yet. The watcher tries a busy one again.
        """
        for _ in range(10):
            if self.user32.OpenClipboard(None):
                break
            time.sleep(0.05)
        else:
            return ('busy', 'the clipboard is held by another program')
        try:
            available = self.user32.IsClipboardFormatAvailable
            if available(self.exclude):
                return ('skip', 'marked not for monitors')
            # Files copied are not kept; an image copied with the file it was saved to (the snipping tool puts
            # both) is, and so is one GIF file: a picture of it would not move.
            gif = self._gif_file() if available(self.CF_HDROP) else ''
            if available(self.CF_HDROP) and not gif and not available(self.CF_DIB):
                return ('skip', 'files')
            if available(self.include):
                flag = self._bytes(self.include)
                if flag and len(flag) >= 4 and struct.unpack('<I', flag[:4])[0] == 0:
                    return ('skip', 'marked not for the history')
            if gif:
                return ('gif', (gif, self._bytes(self.CF_DIB) if available(self.CF_DIB) else None))
            if available(self.CF_UNICODETEXT):
                raw = self._bytes(self.CF_UNICODETEXT)
                if raw is None:
                    return ('busy', 'text not given yet')
                text = raw.decode('utf-16-le', 'replace').split('\x00', 1)[0]
                if text.strip():
                    return ('text', text.replace('\r\n', '\n'))
                # A blank text beside an image (some programs put one): the image is what was copied.
            if not available(self.CF_DIB):
                return ('skip', 'nothing kept [%s]' % self.kinds())
            dib = self._bytes(self.CF_DIB)
            if dib is None:
                return ('busy', 'image not given yet')
            kinds = self.kinds()
        finally:
            self.user32.CloseClipboard()
        # The image's bytes are copied out: they are turned into pixels with the clipboard let go, so the
        # programs that copy and paste meanwhile never wait for a large one.
        image = dib_pixels(dib)
        if image:
            return ('image', image)
        head = struct.unpack('<IiiHHI', dib[:20]) if len(dib) >= 20 else ()
        return ('skip', 'an image of a kind not read (header %s) [%s]' % (head, kinds))

    def image(self):
        """
        The image the clipboard holds, whatever else it holds and however it is marked: (width, height, rgb), by
        the same reading the watcher keeps it with, so it is the same copy in the history; None when it holds
        none, or one of a kind not read here. For a button pressed to paste that image, not for watching.
        """
        dib = self._held(self.CF_DIB, lambda: self._bytes(self.CF_DIB))
        return dib_pixels(dib) if dib else None

    def gif(self):
        """The path of the GIF file the clipboard holds, as image() reads an image; None when it holds none."""
        return self._held(self.CF_HDROP, self._gif_file) or None

    def _held(self, kind, read):
        """What `read` gives with the clipboard held; None when it holds none of `kind`, or cannot be held."""
        for _ in range(10):
            if self.user32.OpenClipboard(None):
                break
            time.sleep(0.05)
        else:
            return None
        try:
            return read() if self.user32.IsClipboardFormatAvailable(kind) else None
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
    return width, rows, rgb_of(pixels, width, order, step, stride)


def rgb_of(pixels, width, order, step, stride):
    """The rows of `order`, a row `stride` bytes long and a pixel `step` (blue, green, red first), as RGB."""
    packed = bytearray()
    for row in order:
        packed += pixels[row * stride:row * stride + width * step]
    rgb = bytearray(width * len(order) * 3)
    rgb[0::3] = packed[2::step]
    rgb[1::3] = packed[1::step]
    rgb[2::3] = packed[0::step]
    return rgb


def first_frame(path):
    """An image file's first frame, read by Windows' own GDI+: (width, height, rgb); None when it cannot be."""
    if sys.platform != 'win32':
        return None
    import ctypes

    class Startup(ctypes.Structure):
        _fields_ = [('version', ctypes.c_uint32), ('callback', ctypes.c_void_p), ('noThread', ctypes.c_int),
                    ('noCodecs', ctypes.c_int)]

    class Locked(ctypes.Structure):
        _fields_ = [('width', ctypes.c_uint), ('height', ctypes.c_uint), ('stride', ctypes.c_int),
                    ('format', ctypes.c_int), ('pixels', ctypes.c_void_p), ('reserved', ctypes.c_void_p)]
    gdiplus = ctypes.WinDLL('gdiplus')
    token, picture, locked = ctypes.c_void_p(), ctypes.c_void_p(), Locked()
    if gdiplus.GdiplusStartup(ctypes.byref(token), ctypes.byref(Startup(1, None, 0, 0)), None):
        return None
    try:
        if gdiplus.GdipCreateBitmapFromFile(ctypes.c_wchar_p(path), ctypes.byref(picture)):
            return None
        try:
            # To read (1), as blue, green and red, a byte each (PixelFormat24bppRGB).
            if gdiplus.GdipBitmapLockBits(picture, None, 1, 0x21808, ctypes.byref(locked)):
                return None
            try:
                if locked.stride <= 0 or not locked.width or not locked.height:
                    return None
                pixels = ctypes.string_at(locked.pixels, locked.stride * locked.height)
                return locked.width, locked.height, rgb_of(pixels, locked.width, range(locked.height), 3, locked.stride)
            finally:
                gdiplus.GdipBitmapUnlockBits(picture, ctypes.byref(locked))
        finally:
            gdiplus.GdipDisposeImage(picture)
    finally:
        gdiplus.GdiplusShutdown(token)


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
    kind, value = found
    if kind == 'text':
        add_text(folder, value)
    elif kind == 'image':
        add_image(folder, *value)
    elif kind == 'gif' and add_gif(folder, value[0]) is None:
        # The picture copied with it, where there is one, is kept as any other.
        image = dib_pixels(value[1]) if value[1] else None
        if not image or add_image(folder, *image) is None:
            note(folder, 'not kept: a GIF that could not be read, or over 32 MB')


def read_file(path):
    try:
        with open(path, encoding='utf-8') as file:
            return file.read().strip()
    except OSError:
        return ''


# How long a copy that cannot be read yet is tried again, in seconds.
BUSY_FOR = 5.0


def watch(folder):
    if sys.platform != 'win32':
        sys.stderr.write('clipboard.py watches only Windows\' clipboard: clipboard.js keeps the pastes on macOS\n')
        return 2
    os.makedirs(folder, exist_ok=True)
    board = Windows()
    owner, alive = owner_windows()
    owner_file = os.path.join(folder, 'watch.owner')
    quit_file = os.path.join(folder, 'watch.quit')
    lock = None
    while lock is None:
        if not alive():
            return 0
        lock = take_lock(folder)
        if lock is None:
            # The one writing was started by this same program, or is of an older version: it is asked to go.
            held = read_file(owner_file).split()
            version = int(held[2]) if len(held) >= 3 and held[2].isdigit() else 0
            asks = len(held) >= 2 and (held[0] == str(owner) or version < VERSION)
            if asks:
                with open(quit_file, 'w', encoding='utf-8') as file:
                    file.write(held[1])
            time.sleep(TICK if asks else WAIT)
    with open(owner_file, 'w', encoding='utf-8') as file:
        file.write('%s %d %d' % (owner, os.getpid(), VERSION))
    print('watching', flush=True)
    seen = None
    # The copy that could not be read yet, and since when it is tried.
    busy = (None, 0.0)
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
            try:
                found = board.read()
                if found[0] == 'busy':
                    # Tried again at the next tick, until it is given or BUSY_FOR goes by.
                    if busy[0] != mark:
                        busy = (mark, time.monotonic())
                    if time.monotonic() - busy[1] < BUSY_FOR:
                        time.sleep(TICK)
                        continue
                    note(folder, 'not kept: %s' % found[1])
                elif found[0] == 'skip':
                    note(folder, 'not kept: %s' % found[1])
                else:
                    keep(folder, found)
            except Exception as error:  # noqa: BLE001 - one copy that cannot be read leaves the others
                note(folder, 'not kept: %s: %s' % (type(error).__name__, error))
            seen = mark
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
    if command == 'clear' and len(sys.argv) == 4 and sys.argv[3] in ('texts', 'images'):
        clear(folder, sys.argv[3])
        print('cleared')
        return 0
    if command == 'forget' and len(sys.argv) == 5 and sys.argv[3] in ('texts', 'images') and sys.argv[4].isdigit():
        print('forgot' if forget(folder, sys.argv[3], int(sys.argv[4])) else 'none')
        return 0
    if command == 'add-text':
        text = sys.stdin.buffer.read().decode('utf-8')
        print('kept' if add_text(folder, text) else 'none')
        return 0
    if command == 'add-image' and len(sys.argv) == 5:
        width, height = int(sys.argv[3]), int(sys.argv[4])
        print('kept' if add_image(folder, width, height, bytearray(sys.stdin.buffer.read())) else 'none')
        return 0
    if command in ('keep-image', 'keep-gif') and len(sys.argv) == 3:
        # macOS has no clipboard to read here: clipboard.js keeps its image by the same commands.
        board = Windows() if sys.platform == 'win32' else None
        gif = board.gif() if board else None
        kept = add_gif(folder, gif) if gif else None
        image = board.image() if board and not kept and command == 'keep-image' else None
        print(kept_said(add_image(folder, *image) if image else kept))
        return 0
    sys.stderr.write(__doc__)
    return 2


if __name__ == '__main__':
    sys.exit(main())
