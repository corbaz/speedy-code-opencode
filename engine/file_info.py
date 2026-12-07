"""What the explorer's Info shows of a file or a folder: SPEEDY_FILE, read here, or on another machine by
remote.py, which sends this file there.

Prints one JSON line, ASCII, `{"rows": [[label, value], ...]}`, each row a thing known of it, in Spanish:
its name, its kind, its extension, where it is, its size, its dates (created, modified, last opened), its
attributes and owner. A folder adds what it holds, counted for a few seconds at most; a disk, its free
space. A picture adds its size in pixels; a sound or a video its length, its streams and, for a sound, its
title and artist, by ffmpeg where there is one; a text its lines. `{"error": why}` when nothing is there.
With SPEEDY_BRIEF set, only what a file manager's columns say, for the viewer's Info: its name, when it was
modified, its kind, its size and its path.
Nothing is written anywhere. Standard library only, Python 3.8 or later: it runs on the other machine too.
"""
import json
import mimetypes
import os
import re
import shutil
import stat
import struct
import subprocess
import sys
import time

# How long a folder's contents are counted at most, in seconds: past it the count says it is a part.
COUNT_SECONDS = 3.0
# A text's lines are counted up to this size.
LINES_LIMIT = 8 * 1024 * 1024
# No console window of ffmpeg's own flashes on Windows.
HIDDEN = {'creationflags': 0x08000000} if sys.platform == 'win32' else {}

IMAGES = {'png', 'jpg', 'jpeg', 'jfif', 'gif', 'bmp', 'ico', 'tif', 'tiff', 'webp', 'heic', 'heif', 'avif', 'svg'}
AUDIOS = {'mp3', 'mpa', 'mp2', 'wav', 'm4a', 'aac', 'wma', 'ogg', 'oga', 'opus', 'flac', 'aif', 'aiff', 'mid', 'midi', 'amr'}
VIDEOS = {'mp4', 'm4v', 'mov', 'avi', 'wmv', 'mkv', 'webm', 'mpg', 'mpeg', 'm2ts', 'mts', 'ts', '3gp', 'flv', 'ogv'}
TEXTS = {'txt', 'md', 'markdown', 'csv', 'tsv', 'log', 'json', 'jsonc', 'xml', 'yaml', 'yml', 'toml', 'ini', 'cfg', 'conf',
         'html', 'htm', 'css', 'scss', 'js', 'mjs', 'cjs', 'jsx', 'ts', 'mts', 'cts', 'tsx', 'py', 'ps1', 'psm1', 'sh', 'bash',
         'zsh', 'bat', 'cmd', 'c', 'h', 'cpp', 'hpp', 'cs', 'java', 'kt', 'go', 'rs', 'rb', 'php', 'swift', 'lua', 'sql',
         'r', 'dart', 'vue', 'svelte', 'gitignore', 'env', 'srt', 'vtt', 'tex', 'rst', 'properties', 'gradle'}
# A kind by its extension, as the person names it.
NAMES = {
    'pdf': 'Documento PDF', 'doc': 'Documento de Word', 'docx': 'Documento de Word', 'odt': 'Documento de texto',
    'rtf': 'Documento RTF', 'xls': 'Hoja de Excel', 'xlsx': 'Hoja de Excel', 'xlsm': 'Hoja de Excel', 'ods': 'Hoja de cálculo',
    'ppt': 'Presentación de PowerPoint', 'pptx': 'Presentación de PowerPoint', 'odp': 'Presentación',
    'zip': 'Archivo comprimido ZIP', '7z': 'Archivo comprimido 7z', 'rar': 'Archivo comprimido RAR', 'gz': 'Archivo comprimido GZ',
    'tar': 'Archivo TAR', 'tgz': 'Archivo comprimido TGZ', 'exe': 'Programa', 'msi': 'Instalador de Windows', 'dll': 'Biblioteca',
    'app': 'Aplicación', 'dmg': 'Imagen de disco', 'iso': 'Imagen de disco', 'pkg': 'Instalador', 'lnk': 'Acceso directo',
    'db': 'Base de datos', 'sqlite': 'Base de datos SQLite', 'sqlite3': 'Base de datos SQLite', 'ttf': 'Fuente', 'otf': 'Fuente',
    'woff': 'Fuente', 'woff2': 'Fuente', 'epub': 'Libro EPUB', 'eml': 'Correo', 'ics': 'Calendario', 'vcf': 'Contacto',
    'md': 'Texto Markdown', 'txt': 'Texto', 'csv': 'Tabla CSV', 'tsv': 'Tabla TSV', 'json': 'Datos JSON', 'xml': 'Datos XML',
    'yaml': 'Datos YAML', 'yml': 'Datos YAML', 'toml': 'Configuración TOML', 'ini': 'Configuración', 'log': 'Registro',
    'html': 'Página HTML', 'htm': 'Página HTML', 'css': 'Hoja de estilos CSS', 'js': 'Código JavaScript', 'mjs': 'Código JavaScript',
    'cjs': 'Código JavaScript', 'jsx': 'Código JavaScript (JSX)', 'ts': 'Código TypeScript', 'mts': 'Código TypeScript',
    'cts': 'Código TypeScript', 'tsx': 'Código TypeScript (TSX)', 'py': 'Código Python', 'ps1': 'Script de PowerShell',
    'sh': 'Script de shell', 'bat': 'Script de Windows', 'cmd': 'Script de Windows', 'c': 'Código C', 'h': 'Cabecera C',
    'cpp': 'Código C++', 'cs': 'Código C#', 'java': 'Código Java', 'kt': 'Código Kotlin', 'go': 'Código Go', 'rs': 'Código Rust',
    'rb': 'Código Ruby', 'php': 'Código PHP', 'swift': 'Código Swift', 'sql': 'Consulta SQL', 'svg': 'Imagen SVG',
}
MONTHS = ('ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic')


def thousands(number):
    """A whole number with its thousands apart by a dot, as Spanish writes them."""
    return f'{int(number):,}'.replace(',', '.')


def size_text(size):
    """A size as a person reads it, and its bytes after it: `1,5 MB (1.572.864 bytes)`."""
    if size < 1024:
        return f'{thousands(size)} bytes'
    share, unit = size / 1024, 'KB'
    for one in ('MB', 'GB', 'TB'):
        if share < 1024:
            break
        share, unit = share / 1024, one
    return f'{share:.1f}'.replace('.', ',') + f' {unit} ({thousands(size)} bytes)'


def short_size(size):
    """A size alone, with no bytes after it: `120,5 GB`."""
    return size_text(size).split(' (')[0]


def ago(seconds):
    """How long ago, in words: `hace 3 días`; `en el futuro` for a date to come."""
    if seconds < -60:
        return 'en el futuro'
    seconds = max(0, seconds)
    for limit, size, one, many in ((60, 1, 'segundo', 'segundos'), (3600, 60, 'minuto', 'minutos'), (86400, 3600, 'hora', 'horas'),
                                   (30 * 86400, 86400, 'día', 'días'), (365 * 86400, 30 * 86400, 'mes', 'meses')):
        if seconds < limit:
            count = int(seconds // size)
            return 'ahora' if size == 1 and count < 5 else f'hace {count} {one if count == 1 else many}'
    count = int(seconds // (365 * 86400))
    return f'hace {count} {"año" if count == 1 else "años"}'


def date_text(stamp, now):
    """A date as a person reads it, with how long ago: `6 dic 2026, 18:41:47 (hace 3 días)`."""
    moment = time.localtime(stamp)
    return f'{moment.tm_mday} {MONTHS[moment.tm_mon - 1]} {moment.tm_year}, {time.strftime("%H:%M:%S", moment)} ({ago(now - stamp)})'


def duration_text(seconds):
    """A length: `3:25`, `1:02:07`."""
    whole = int(round(seconds))
    hours, rest = divmod(whole, 3600)
    minutes, secs = divmod(rest, 60)
    return f'{hours}:{minutes:02d}:{secs:02d}' if hours else f'{minutes}:{secs:02d}'


def extension_of(name):
    """The extension, lower case, without its dot; a dotfile (.gitignore) has none."""
    dot = name.rfind('.')
    return name[dot + 1:].lower() if dot > 0 else ''


def kind_name(name, extension):
    """What a file is, as the person names it: `Imagen PNG`, `Código TypeScript`, `Archivo .xyz`."""
    if name.lower().endswith('.d.mts') or name.lower().endswith('.d.ts'):
        return 'Declaración de TypeScript'
    if extension in NAMES:
        return NAMES[extension]
    if extension in IMAGES:
        return f'Imagen {extension.upper()}'
    if extension in AUDIOS:
        return f'Audio {extension.upper()}'
    if extension in VIDEOS:
        return f'Video {extension.upper()}'
    return f'Archivo .{extension}' if extension else 'Archivo sin extensión'


def image_size(path, extension):
    """A picture's width and height in pixels, read from its header; None where it is not one read here."""
    try:
        with open(path, 'rb') as file:
            head = file.read(64 * 1024)
    except OSError:
        return None
    if head[:8] == b'\x89PNG\r\n\x1a\n' and len(head) >= 24:
        return struct.unpack('>II', head[16:24])
    if head[:6] in (b'GIF87a', b'GIF89a') and len(head) >= 10:
        return struct.unpack('<HH', head[6:10])
    if head[:2] == b'BM' and len(head) >= 26:
        width, height = struct.unpack('<ii', head[18:26])
        return width, abs(height)
    if head[:4] == b'RIFF' and head[8:12] == b'WEBP' and len(head) >= 30:
        chunk = head[12:16]
        if chunk == b'VP8X':
            return 1 + int.from_bytes(head[24:27], 'little'), 1 + int.from_bytes(head[27:30], 'little')
        if chunk == b'VP8L':
            bits = int.from_bytes(head[21:25], 'little')
            return 1 + (bits & 0x3FFF), 1 + ((bits >> 14) & 0x3FFF)
        if chunk == b'VP8 ':
            width, height = struct.unpack('<HH', head[26:30])
            return width & 0x3FFF, height & 0x3FFF
    if head[:2] == b'\xff\xd8':
        at = 2
        while at + 9 < len(head):
            if head[at] != 0xFF:
                at += 1
                continue
            marker = head[at + 1]
            if marker in (0xD8, 0x01) or 0xD0 <= marker <= 0xD7:
                at += 2
                continue
            length = struct.unpack('>H', head[at + 2:at + 4])[0]
            if 0xC0 <= marker <= 0xCF and marker not in (0xC4, 0xC8, 0xCC):
                height, width = struct.unpack('>HH', head[at + 5:at + 9])
                return width, height
            at += 2 + length
    return None


def find_ffmpeg():
    """ffmpeg's path: on the PATH, where the mods' setup puts it, or where Homebrew does; empty with none."""
    found = shutil.which('ffmpeg')
    if found:
        return found
    home = os.path.expanduser('~')
    name = 'ffmpeg.exe' if os.name == 'nt' else 'ffmpeg'
    for one in (os.path.join(home, '.claude', 'speedy-code', 'bin', name), os.path.join(home, '.config', 'opencode', 'speedy-code', 'bin', name),
                '/opt/homebrew/bin/ffmpeg', '/usr/local/bin/ffmpeg'):
        if os.path.isfile(one):
            return one
    return ''


def media_rows(path, is_video):
    """A sound's or a video's length, streams and tags, as ffmpeg reads them; none with no ffmpeg."""
    ffmpeg = find_ffmpeg()
    if not ffmpeg:
        return [('Duración', 'hace falta ffmpeg para leerla')]
    try:
        said = subprocess.run([ffmpeg, '-hide_banner', '-nostdin', '-i', path], capture_output=True, stdin=subprocess.DEVNULL, timeout=15, **HIDDEN)
    except (OSError, subprocess.TimeoutExpired):
        return []
    text = said.stderr.decode('utf-8', 'replace')
    rows = []
    found = re.search(r'Duration:\s*(\d+):(\d+):(\d+(?:\.\d+)?)', text)
    if found:
        hours, minutes, seconds = found.groups()
        rows.append(('Duración', duration_text(int(hours) * 3600 + int(minutes) * 60 + float(seconds))))
    rate = re.search(r'Duration:.*?bitrate:\s*(\d+)\s*kb/s', text)
    video = next((line for line in re.findall(r'Stream #[^\n]*?Video:\s*([^\n]*)', text) if 'attached pic' not in line), '')
    audio = next(iter(re.findall(r'Stream #[^\n]*?Audio:\s*([^\n]*)', text)), '')
    if video and is_video:
        size = re.search(r'\b(\d{2,5})x(\d{2,5})\b', video)
        if size:
            rows.append(('Resolución', f'{size.group(1)} × {size.group(2)} px'))
        fps = re.search(r'([\d.]+)\s*fps', video)
        codec = video.split(',')[0].split(' (')[0].strip()
        rows.append(('Video', codec + (f', {fps.group(1)} fps' if fps else '')))
    if audio:
        parts = [part.strip() for part in audio.split(',')]
        codec = parts[0].split(' (')[0].strip()
        hertz = next((part for part in parts if part.endswith('Hz')), '')
        layout = next((part for part in parts if part in ('mono', 'stereo') or re.fullmatch(r'\d\.\d(\(\w+\))?', part)), '')
        layout = {'mono': 'mono', 'stereo': 'estéreo'}.get(layout, layout)
        rows.append(('Audio', ', '.join(part for part in (codec, hertz, layout) if part)))
    elif is_video:
        rows.append(('Audio', 'sin sonido'))
    if rate:
        rows.append(('Bitrate', f'{rate.group(1)} kb/s'))
    if not is_video:
        tags = {}
        head = text.split('Stream #')[0]
        for key, value in re.findall(r'^\s{4}(title|artist|album|date|genre)\s*:\s*(.*)$', head, re.MULTILINE):
            tags.setdefault(key, value.strip())
        for key, label in (('title', 'Título'), ('artist', 'Artista'), ('album', 'Álbum'), ('date', 'Año'), ('genre', 'Género')):
            if tags.get(key):
                rows.append((label, tags[key]))
    if not rows:
        rows.append(('Duración', 'ffmpeg no pudo leerlo'))
    return rows


def text_rows(path, size):
    """A text's lines and how it is written."""
    if size > LINES_LIMIT:
        return []
    try:
        with open(path, 'rb') as file:
            data = file.read()
    except OSError:
        return []
    if b'\x00' in data[:8192] and not data[:2] in (b'\xff\xfe', b'\xfe\xff'):
        return []
    if data[:3] == b'\xef\xbb\xbf':
        encoding = 'UTF-8 con BOM'
    elif data[:2] in (b'\xff\xfe', b'\xfe\xff'):
        encoding = 'UTF-16'
    else:
        try:
            data.decode('utf-8')
            encoding = 'UTF-8' if any(byte > 127 for byte in data) else 'ASCII'
        except UnicodeDecodeError:
            encoding = 'otra (no UTF-8)'
    lines = data.count(b'\n') + (1 if data and not data.endswith(b'\n') else 0)
    if encoding == 'UTF-16':
        lines = data.count(b'\n\x00') + data.count(b'\x00\n') // 2
    ending = 'Windows (CRLF)' if b'\r\n' in data else 'Unix (LF)' if b'\n' in data else ''
    rows = [('Líneas', thousands(lines)), ('Codificación', encoding)]
    if ending:
        rows.append(('Fin de línea', ending))
    return rows


def count_folder(path):
    """What a folder holds, all the way down, counted for COUNT_SECONDS at most: files, folders, their bytes,
    whether the count was cut, and whether some folder could not be read. Links are counted, not followed."""
    files = folders = total = 0
    unread = False
    ends = time.monotonic() + COUNT_SECONDS
    stack = [path]
    while stack:
        if time.monotonic() > ends:
            return files, folders, total, True, unread
        folder = stack.pop()
        try:
            with os.scandir(folder) as entries:
                for entry in entries:
                    try:
                        if entry.is_dir(follow_symlinks=False):
                            folders += 1
                            stack.append(entry.path)
                        else:
                            files += 1
                            total += entry.stat(follow_symlinks=False).st_size
                    except OSError:
                        unread = True
        except OSError:
            unread = True
    return files, folders, total, False, unread


def windows_volume(root):
    """A disk's name and file system on Windows: `('Datos', 'NTFS')`; empty ones where they are not known."""
    try:
        import ctypes
        label = ctypes.create_unicode_buffer(261)
        system = ctypes.create_unicode_buffer(261)
        if ctypes.windll.kernel32.GetVolumeInformationW(ctypes.c_wchar_p(root), label, 261, None, None, None, system, 261):
            return label.value, system.value
    except Exception:
        pass
    return '', ''


def owner_of(info):
    """The file's owner and group, where the system keeps them by name."""
    try:
        import grp
        import pwd
        user = pwd.getpwuid(info.st_uid).pw_name
        try:
            group = grp.getgrgid(info.st_gid).gr_name
        except KeyError:
            group = str(info.st_gid)
        return f'{user} (grupo {group})'
    except (ImportError, KeyError):
        return ''


def brief(path):
    """What the viewer's Info shows of a file, as a file manager's columns do: its name, when it was modified
    (`06/12/2026 18:41`), its kind, its size (none for a folder) and its path; raises OSError when nothing is there."""
    native = os.path.abspath(path)
    facts = os.stat(native)
    is_dir = stat.S_ISDIR(facts.st_mode)
    name = os.path.basename(native.rstrip('\\/')) or native
    rows = [('Nombre', name), ('Fecha de modificación', time.strftime('%d/%m/%Y %H:%M', time.localtime(facts.st_mtime)))]
    rows.append(('Tipo', 'Carpeta' if is_dir else kind_name(name, extension_of(name))))
    if not is_dir:
        rows.append(('Tamaño', short_size(facts.st_size)))
    rows.append(('Path', native))
    return rows


def info(path):
    """The rows known of a path; raises OSError when nothing is there."""
    now = time.time()
    rows = []
    if os.name == 'nt' and path in ('/', '\\'):
        # Another machine with Windows, asked of its root: its disks.
        for letter in 'ABCDEFGHIJKLMNOPQRSTUVWXYZ':
            root = letter + ':\\'
            if os.path.isdir(root):
                try:
                    usage = shutil.disk_usage(root)
                    rows.append((f'Disco {letter}:', f'{short_size(usage.free)} libres de {short_size(usage.total)}'))
                except OSError:
                    rows.append((f'Disco {letter}:', 'sin leer'))
        return rows
    # A disk of Windows is its root, `C:\`: `C:` alone would be the folder the process stands in there.
    native = path[0] + ':\\' if os.name == 'nt' and re.fullmatch(r'[A-Za-z]:[\\/]?', path) else os.path.abspath(path)
    link = os.path.islink(native)
    facts = os.stat(native)
    shown = os.lstat(native) if link else facts
    is_dir = stat.S_ISDIR(facts.st_mode)
    parent, name = os.path.split(native.rstrip('\\/') or native)
    is_disk = (os.name == 'nt' and re.fullmatch(r'[A-Za-z]:\\?', native) is not None) or native == '/' or os.path.ismount(native)
    name = name or native.rstrip('\\/') or native
    extension = '' if is_dir else extension_of(name)
    rows.append(('Nombre', name))
    if is_disk:
        rows.append(('Tipo', 'Disco'))
    elif is_dir:
        rows.append(('Tipo', 'Enlace a una carpeta' if link else 'Carpeta'))
    else:
        rows.append(('Tipo', ('Enlace a ' if link else '') + kind_name(name, extension)))
        rows.append(('Extensión', f'.{extension}' if extension else 'sin extensión'))
        mime = mimetypes.guess_type(name)[0]
        if mime:
            rows.append(('Tipo MIME', mime))
    if link:
        try:
            rows.append(('Apunta a', os.readlink(native)))
        except OSError:
            pass
    if not is_disk:
        rows.append(('Ubicación', parent or native))
    rows.append(('Ruta', native))
    if is_disk:
        if os.name == 'nt':
            label, system = windows_volume(native)
            if label:
                rows.append(('Nombre del disco', label))
            if system:
                rows.append(('Sistema de archivos', system))
    elif is_dir:
        files, folders, total, cut, unread = count_folder(native)
        more = ' o más' if cut else ''
        holds = f'{thousands(files)} {"archivo" if files == 1 else "archivos"} y {thousands(folders)} {"carpeta" if folders == 1 else "carpetas"}{more}'
        rows.append(('Contiene', holds + (f' (contados en {int(COUNT_SECONDS)} s)' if cut else '')))
        rows.append(('Tamaño', ('al menos ' if cut else '') + size_text(total) + (' (algunas carpetas sin permiso)' if unread else '')))
    else:
        rows.append(('Tamaño', size_text(facts.st_size)))
    if is_dir:
        try:
            usage = shutil.disk_usage(native)
            rows.append(('Espacio del disco', f'{short_size(usage.free)} libres de {short_size(usage.total)} ({100 * usage.free // max(1, usage.total)} % libre)'))
        except OSError:
            pass
    born = getattr(shown, 'st_birthtime', None)
    if born is None and os.name == 'nt':
        born = shown.st_ctime
    if born:
        rows.append(('Creado', date_text(born, now)))
    rows.append(('Modificado', date_text(shown.st_mtime, now)))
    rows.append(('Último acceso', date_text(shown.st_atime, now)))
    marks = []
    flags = getattr(shown, 'st_file_attributes', 0)
    if os.name == 'nt':
        for flag, label in ((stat.FILE_ATTRIBUTE_READONLY, 'solo lectura'), (stat.FILE_ATTRIBUTE_HIDDEN, 'oculto'),
                            (stat.FILE_ATTRIBUTE_SYSTEM, 'del sistema'), (stat.FILE_ATTRIBUTE_COMPRESSED, 'comprimido'),
                            (stat.FILE_ATTRIBUTE_ENCRYPTED, 'cifrado'), (0x1000, 'sin conexión'), (0x400000, 'solo en la nube')):
            if flags & flag:
                marks.append(label)
    else:
        if name.startswith('.') or getattr(shown, 'st_flags', 0) & getattr(stat, 'UF_HIDDEN', 0x8000):
            marks.append('oculto')
        if not os.access(native, os.W_OK):
            marks.append('solo lectura')
        if not is_dir and shown.st_mode & 0o111:
            marks.append('ejecutable')
    rows.append(('Atributos', ', '.join(marks) if marks else 'ninguno'))
    if os.name != 'nt':
        rows.append(('Permisos', f'{stat.filemode(shown.st_mode)} ({oct(shown.st_mode & 0o777)[2:]})'))
        owner = owner_of(shown)
        if owner:
            rows.append(('Dueño', owner))
    if not is_dir:
        if extension in IMAGES:
            size = image_size(native, extension)
            if size is None and extension != 'svg':
                media = media_rows(native, True)
                size = next((tuple(int(part) for part in value.split(' px')[0].split(' × ')) for label, value in media if label == 'Resolución'), None)
            if size:
                rows.append(('Dimensiones', f'{size[0]} × {size[1]} px'))
        elif extension in VIDEOS and not name.lower().endswith('.d.mts'):
            rows.extend(media_rows(native, True))
        elif extension in AUDIOS:
            rows.extend(media_rows(native, False))
        elif extension in TEXTS or not extension or name.lower().endswith('.d.mts'):
            rows.extend(text_rows(native, facts.st_size))
    return rows


def main():
    path = os.environ.get('SPEEDY_FILE', '')
    try:
        rows = (brief(path) if os.environ.get('SPEEDY_BRIEF') else info(path)) if path else None
    except OSError as error:
        rows = None
        print(json.dumps({'error': error.strerror or str(error)}))
        return 1
    if rows is None:
        print(json.dumps({'error': 'no path'}))
        return 1
    print(json.dumps({'rows': [[label, str(value)] for label, value in rows]}))
    return 0


if __name__ == '__main__':
    sys.exit(main())
