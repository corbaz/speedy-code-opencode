"""What the macOS popups share: the frame's page, the lines said to the mod, and the window itself.

A popup is a page (dialog.html, view.html) in a window with no frame of the system's, by pywebview. The
frame is drawn in the page (popup.css), so every popup has the one the Windows popups have.
"""
import html
import os
import re
import subprocess
import sys
import threading
import time

HERE = os.path.dirname(os.path.abspath(__file__))
# What a popup exits with when pywebview is not installed: the mod then shows what macOS itself has.
MISSING = 3

# The move mark (U+2725 on Windows) and the close mark, drawn: no font of macOS has both as Segoe UI Symbol does.
MARKS = (
    '<div id="move" class="on-line mark pywebview-drag-region"><svg viewBox="0 0 16 16"><path d="M8 0l2.6 3.2H8.9v3.9h3.9V5.4L16 8'
    'l-3.2 2.6V8.9H8.9v3.9h1.7L8 16l-2.6-3.2h1.7V8.9H3.2v1.7L0 8l3.2-2.6v1.7h3.9V3.2H5.4z"/></svg></div>'
    '<div id="close" class="on-line mark"><svg viewBox="0 0 13 13"><path d="M1 1l11 11M12 1L1 12"/></svg></div>'
)


def say(line):
    """One line to the mod. With no one reading, the write fails and the popup ends."""
    try:
        sys.stdout.write(line + '\n')
        sys.stdout.flush()
    except (OSError, ValueError):
        os._exit(0)


def terminal_name():
    """The name of the terminal the popup belongs to, as macOS shows it (iTerm2, Ghostty, Terminal); empty
    with none found."""
    app = terminal_app()
    try:
        return str(app.localizedName() or '') if app is not None else ''
    except Exception:
        return ''


def sign_name():
    """The popup's signature but for its time: the program it belongs to (Claude Code, OpenCode: SPEEDY_APP),
    the session's folder with its git branch after the branch mark, as the footer has them (SPEEDY_PLACE,
    SPEEDY_BRANCH), and the terminal's name, a dash between them. What is not known is left out."""
    place, branch = os.environ.get('SPEEDY_PLACE', ''), os.environ.get('SPEEDY_BRANCH', '')
    where = f'{place} ⎇ {branch}' if place and branch else place
    return ' - '.join(part for part in (os.environ.get('SPEEDY_APP', ''), where, terminal_name()) if part)


def sign_html():
    """The signature as sign_name says it, each part in its color (popup.css): the program, the folder and the
    branch as the footer has them, the terminal's name as the rest; escaped."""
    app, place, branch = (os.environ.get(name, '') for name in ('SPEEDY_APP', 'SPEEDY_PLACE', 'SPEEDY_BRANCH'))
    parts = []
    if app:
        parts.append(f'<span class="sign-app">{html.escape(app)}</span>')
    if place:
        where = f'<span class="sign-place">{html.escape(place)}</span>'
        parts.append(where + (f'<span class="sign-branch"> ⎇ {html.escape(branch)}</span>' if branch else ''))
    if terminal_name():
        parts.append(html.escape(terminal_name()))
    return ' - '.join(parts)


def sign_width():
    """The room the signature takes on the bottom line, with a gap at each side: near enough, at 7 points a
    letter, the dash and the time counted in."""
    return 7 * (len(sign_name()) + 8) + 24


# The signature, at the right of the bottom line: its name as written here, its time by the page's own clock.
SIGN = (
    '<div id="popup-sign" class="on-line"><span id="popup-sign-name">{name}</span><span id="popup-sign-time"></span></div>'
    '<script>(function () { var name = document.getElementById("popup-sign-name").textContent; function tell () { var now = new Date(); '
    'document.getElementById("popup-sign-time").textContent = (name ? " - " : "") + String(now.getHours()).padStart(2, "0") + ":" + String(now.getMinutes()).padStart(2, "0") } '
    'tell(); setInterval(tell, 5000) })()</script>'
)


def page(name):
    """A page of this folder with the shared frame in it: its style and its marks, and at the right of the
    bottom line whose popup it is and the time."""
    with open(os.path.join(HERE, name), encoding='utf-8') as file:
        text = file.read()
    with open(os.path.join(HERE, 'popup.css'), encoding='utf-8') as file:
        style = file.read()
    marks = MARKS + SIGN.replace('{name}', sign_html())
    return text.replace('/*popup.css*/', style).replace('<!--marks-->', marks)


_terminal = []
# herdr's app, as macOS knows it, and the names of its own program.
HERDR = 'dev.herdr.app'
HERDR_PROGRAMS = ('hc', 'herdr-core')
# herdr attached in a terminal no window is found of (in tmux): its popups are as any other's there.
_unseen = []


def herdr_clients():
    """The processes that show herdr's terminals in another terminal (`hc attach`): its own program, started by one that
    is not herdr's. Its server, which the system starts, is none, nor is an `hc` run inside one of its terminals, nor
    another computer's herdr, over ssh."""
    said = subprocess.run(['ps', '-Ao', 'pid=,ppid=,comm='], capture_output=True, text=True, errors='replace', timeout=2).stdout
    line_of = {}
    for one in said.splitlines():
        pid, parent, name = (one.split(None, 2) + [''])[:3]
        line_of[int(pid)] = int(parent), os.path.basename(name.strip())

    def is_client(pid):
        parent, name = line_of[pid]
        if name not in HERDR_PROGRAMS or parent <= 1:
            return False
        while parent > 1 and parent in line_of:
            parent, name = line_of[parent]
            if name in HERDR_PROGRAMS or name.startswith('sshd'):
                return False
        return True

    return [pid for pid in line_of if is_client(pid)]


def herdr_app():
    """The app herdr's terminals are seen in, for a session of one of them (HC_TERMINAL_ID): they live in a server of its
    own, that the line of processes ends at. herdr's app, else the terminal it is attached in. None in any other
    terminal, and while herdr is seen nowhere."""
    if not os.environ.get('HC_TERMINAL_ID'):
        return None
    import AppKit
    found = AppKit.NSRunningApplication.runningApplicationsWithBundleIdentifier_(HERDR)
    if found:
        return found[0]
    clients = herdr_clients()
    for pid in clients:
        app = terminal_app(pid)
        if app is not None:
            return app
    _unseen[:] = clients
    return None


def is_lost(app):
    """Whether the popup's terminal is closed for now, its session going on without it: herdr's, seen nowhere."""
    return app is None and bool(os.environ.get('HC_TERMINAL_ID')) and not _unseen


def terminal_app(start=None):
    """The terminal the popup belongs to: the first program up the line of processes from this one (or from
    `start`) that is an app with windows of its own, Terminal, iTerm2, Ghostty... The mod runs in one of its
    shells; or herdr's. None where there is none, as over ssh or under tmux's server: the popup is then as it was."""
    if start is None and _terminal:
        return _terminal[0]
    found = None
    try:
        import AppKit
        pid = start if start is not None else os.getppid()
        for _ in range(16):
            if pid <= 1:
                break
            app = AppKit.NSRunningApplication.runningApplicationWithProcessIdentifier_(pid)
            if app is not None and app.activationPolicy() == AppKit.NSApplicationActivationPolicyRegular:
                found = app
                break
            said = subprocess.run(['ps', '-o', 'ppid=', '-p', str(pid)], capture_output=True, text=True, timeout=2).stdout.strip()
            pid = int(said) if said.isdigit() else 0
        if found is None and start is None:
            found = herdr_app()
    except Exception:
        found = None
    if start is None:
        _terminal.append(found)
    return found


def screen_at(webview, x, y):
    """The screen holding the point (x, y), as macOS counts it from the bottom of the main screen: as
    pywebview names it, and the size of its working area; None when no screen holds it."""
    import AppKit
    for index, screen in enumerate(AppKit.NSScreen.screens()):
        frame = screen.frame()
        if frame.origin.x <= x < frame.origin.x + frame.size.width and frame.origin.y <= y < frame.origin.y + frame.size.height:
            area = screen.visibleFrame()
            return webview.screens[index], area.size.width, area.size.height
    return None


def terminal_middle(app):
    """The middle of the terminal's frontmost window, as macOS counts a point; None when it shows none."""
    import AppKit
    import Quartz
    windows = Quartz.CGWindowListCopyWindowInfo(Quartz.kCGWindowListOptionOnScreenOnly | Quartz.kCGWindowListExcludeDesktopElements, Quartz.kCGNullWindowID) or []
    for info in windows:
        if info.get('kCGWindowOwnerPID') == app.processIdentifier() and info.get('kCGWindowLayer') == 0:
            bounds = info.get('kCGWindowBounds') or {}
            # The window list counts down from the top of the main screen; a screen's frame, up from its bottom.
            main = AppKit.NSScreen.screens()[0].frame().size.height
            return bounds.get('X', 0) + bounds.get('Width', 0) / 2, main - (bounds.get('Y', 0) + bounds.get('Height', 0) / 2)
    return None


def along(at, start, room, new_start, new_room):
    """Where a popup at `at` stands on another screen, in the same place of it: `start` is the screen's edge and
    `room` what the popup leaves free of it, there and here."""
    return new_start + max(0, (at - start) * new_room / max(1, room))


def bring_home(window, app):
    """A popup no one saw yet, on its way to be: on its terminal's screen, which it could not know while the terminal
    was minimized, or which is another one by now."""
    import AppKit
    middle = terminal_middle(app) if app is not None else None
    if middle is None:
        return
    frame = window.frame()

    def area_at(x, y):
        for screen in AppKit.NSScreen.screens():
            whole = screen.frame()
            if whole.origin.x <= x < whole.origin.x + whole.size.width and whole.origin.y <= y < whole.origin.y + whole.size.height:
                return screen.visibleFrame()
        return None

    was, now = area_at(frame.origin.x + frame.size.width / 2, frame.origin.y + frame.size.height / 2), area_at(*middle)
    if was is None or now is None or (was.origin.x, was.origin.y) == (now.origin.x, now.origin.y):
        return
    window.setFrameOrigin_((
        along(frame.origin.x, was.origin.x, was.size.width - frame.size.width, now.origin.x, now.size.width - frame.size.width),
        along(frame.origin.y, was.origin.y, was.size.height - frame.size.height, now.origin.y, now.size.height - frame.size.height)))


def popup_screen(webview):
    """The screen a popup opens on, as pywebview names it, and the size of its working area: the terminal's,
    where its window is; else the one the pointer is on."""
    try:
        app = terminal_app()
        middle = terminal_middle(app) if app is not None else None
        found = screen_at(webview, *middle) if middle is not None else None
        if found is not None:
            return found
        import AppKit
        at = AppKit.NSEvent.mouseLocation()
        found = screen_at(webview, at.x, at.y)
        if found is not None:
            return found
    except Exception:
        pass
    return None, 1440.0, 900.0


def is_seen(info):
    """Whether a window of the screen's list is there to be seen: not too small, nor clear."""
    bounds = info.get('kCGWindowBounds') or {}
    return info.get('kCGWindowAlpha', 1) > 0 and bounds.get('Width', 0) > 40 and bounds.get('Height', 0) > 40


def front_owner(windows):
    """The program whose window is in front: the owner of the first window of the normal layer in `windows`,
    the screen's windows from the front back (CGWindowListCopyWindowInfo); 0 when there is none. A popup
    floats above that layer, so it is never it; a window too small or clear to be seen is passed over."""
    for info in windows:
        if info.get('kCGWindowLayer') == 0 and is_seen(info):
            return info.get('kCGWindowOwnerPID', 0)
    return 0


def popups_wanted(windows, terminal_pid, own_pid):
    """Whether the popups show, from the screen's windows: the window in front is their terminal's (or a
    popup's own). Another program's in front, or the terminal minimized, hidden or on another space (none of
    its windows on the screen then), hides them."""
    return front_owner(windows) in (terminal_pid, own_pid)


def screen_windows():
    """The windows on the screen now, from the front back, as the window server says it: nothing kept, so a
    change shows at the next look (NSWorkspace's frontmost program, read away from the main thread, could stay
    old for seconds)."""
    import Quartz
    return Quartz.CGWindowListCopyWindowInfo(Quartz.kCGWindowListOptionOnScreenOnly | Quartz.kCGWindowListExcludeDesktopElements, Quartz.kCGNullWindowID) or []


def belongs_in_front():
    """Whether the popup shows now: always with no terminal found, as before."""
    app = terminal_app()
    if app is None:
        return True
    try:
        return popups_wanted(screen_windows(), app.processIdentifier(), os.getpid())
    except Exception:
        return True


def read_word(path):
    """What a small file says, '' when there is none."""
    try:
        with open(path, encoding='utf-8') as file:
            return file.read().strip()
    except (OSError, ValueError):
        return ''


def read_front():
    """The process of the session's popup in front, '' with none: one that ended there left its own behind."""
    front = read_word(os.environ.get('SPEEDY_HERE', '') + '.front')
    if front and front != str(os.getpid()) and os.name != 'nt':
        try:
            os.kill(int(front), 0)
        except (ProcessLookupError, ValueError):
            return ''
        except OSError:
            pass
    return front


def write_word(path, word):
    try:
        with open(path, 'w', encoding='utf-8') as file:
            file.write(word)
    except OSError:
        pass


def is_known(app):
    """Whether the popup can tell its terminal's window from the others: one that came by itself (SPEEDY_CAME), whose
    terminal is closed, waits for it."""
    return app is not None or (is_lost(app) and bool(os.environ.get('SPEEDY_CAME')))


def said_now(said, place, known):
    """What counts as said by the session: `away` too when its terminal's window is not the one in front. Some
    terminals (herdr) tell a session that its tab was left, but not that their window was."""
    return 'away' if said == 'here' and known and place not in ('own', 'terminal') else said


def place_now(app, is_own=False):
    """Whose window is in front now, as Watch.step takes it."""
    if is_lost(app) and is_known(app):
        return 'gone'
    return front_place(screen_windows(), app.processIdentifier() if app is not None else 0, os.getpid(), is_own)


def is_away():
    """Whether a popup made now is for a person who is elsewhere: its session's file (SPEEDY_HERE) says `away`, or
    its terminal's window is not in front (said_now); none of its popups is the one in front (`.front`), and what is
    in front is a terminal, or its own is off the screen. One that comes by itself, an answer read (SPEEDY_CAME), is
    so in any other program too."""
    here = os.environ.get('SPEEDY_HERE', '')
    if not here or read_front():
        return False
    app, place = None, ''
    try:
        app = terminal_app()
        place = place_now(app)
    except Exception:
        app = None
    if said_now(read_word(here), place, is_known(app)) != 'away':
        return False
    return bool(os.environ.get('SPEEDY_CAME')) or place in ('terminal', 'other', 'gone')


def is_late():
    """Whether an answer read came with the person elsewhere (is_away) and its session took them for present: it is
    paused for them to press play, and the session is told (`media late`)."""
    return bool(os.environ.get('SPEEDY_CAME')) and is_away() and read_word(os.environ['SPEEDY_HERE']) == 'here'


class Watch:
    """Whether the person is in the popup's terminal (owner.ps1 tells the whole of it: Step-PopupWatch). The tabs
    of a terminal are one program, so its session says whether its own has the focus: `here` or `away`. While it
    says `away` with a terminal in front, or its own off the screen, its popups are out of sight; any other program in
    front leaves it as it was. Another tab or terminal is seen at the second look; a terminal just come back in front is given eight,
    as the word that the person is in this session is on its way."""

    def __init__(self, hidden=False):
        self.hidden = hidden
        self.count = 0
        self.arrived = False
        self.place = self.front = ''

    def step(self, said, front, place):
        """One look: what the session says, the process of its popup in front, and whose window is in front:
        `own`, `terminal`, `other` (another terminal's) or '' (no terminal's); `gone` when its terminal's is not on
        the screen: minimized, hidden, closed or on another space."""
        if (place == 'terminal' and self.place != 'terminal') or (self.front and not front):
            self.arrived = True
        self.place, self.front = place, front
        if said != 'away' or front:
            self.count = 0
            if said != 'away':
                self.arrived = False
            self.hidden = False
        elif place not in ('terminal', 'other', 'gone'):
            self.count = 0
        else:
            self.count += 1
            if self.count >= (8 if self.arrived else 2):
                self.hidden = True
        return self.hidden


# The programs whose windows are terminals, as macOS names them.
TERMINALS = {'terminal', 'iterm2', 'iterm', 'ghostty', 'herdr', 'wezterm', 'wezterm-gui', 'alacritty', 'kitty', 'hyper', 'tabby', 'warp', 'rio'}


def front_place(windows, terminal_pid, own_pid, is_own):
    """Whose window is in front, as Watch.step takes it. A popup floats above the windows `windows` tells of, so
    `is_own` says whether this one has the keys; another session's popup is its terminal's."""
    if terminal_pid and not any(is_seen(info) and info.get('kCGWindowOwnerPID') == terminal_pid for info in windows):
        return 'gone'
    owner = front_owner(windows)
    if is_own or owner == own_pid:
        return 'own'
    if owner and owner == terminal_pid:
        return 'terminal'
    names = {str(info.get('kCGWindowOwnerName') or '').lower() for info in windows if info.get('kCGWindowOwnerPID') == owner}
    return 'other' if owner and names & TERMINALS else ''


# Told whether the person is elsewhere, and the popups out of sight: at the first look, and each time it changes.
on_away = []
# Told whether the person is out of the terminal's window, where it is known: at the second look, and each time it
# changes.
on_place = []

_watching = []
# How often the screen is looked at, in seconds: an app's window minimized is told to no one.
LOOK_EVERY = 0.1


def clear_stale_files(folder):
    """The files the sessions left beside this one's, of sounds and terminals long gone (a program that was
    killed removes none): the ones with a name of the mod's own, a week old."""
    before = time.time() - 7 * 24 * 3600
    for name in os.listdir(folder):
        if not re.fullmatch(r'(here|popup|clip|control|listen)-[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}\.txt(\.front)?', name):
            continue
        path = os.path.join(folder, name)
        try:
            if os.path.getmtime(path) < before:
                os.remove(path)
        except OSError:
            continue


def follow_terminal():
    """The popup goes with its terminal: hidden while another program's window is in front or while the
    terminal is minimized, hidden or on another space; back as soon as its window is in front again. It stands
    above the terminal, never above the others. It goes with its session too: hidden while the person is in
    another tab or terminal (Watch). The screen is looked at ten times a second, away from the main
    thread; only showing and hiding go to it."""
    app = terminal_app()
    here = os.environ.get('SPEEDY_HERE', '')
    if (app is None and not here) or _watching:
        return
    try:
        import AppKit
        from PyObjCTools import AppHelper
        from webview.platforms.cocoa import BrowserView
    except ImportError:
        return
    _watching.append(True)
    own_pid = os.getpid()
    looked = Watch(hidden=bool(_veiled))
    hidden, unseen = [], [True] if _veiled else []
    # Whether the person is out of the terminal's window, as last told, and the looks that said otherwise since.
    out = {'told': None, 'count': 0}
    # Its terminal closed since: it waits for it, one the person asked for too.
    had = app is not None

    def apply(shown):
        windows = [view.window for view in list(BrowserView.instances.values())]
        if shown:
            if unseen:
                for window in windows:
                    try:
                        bring_home(window, app)
                    except Exception:
                        pass
                unseen.clear()
            unveil(windows)
            for window in hidden:
                if window in windows:
                    window.orderFrontRegardless()
            hidden.clear()
            return
        for window in windows:
            if window.isVisible():
                # At once: macOS fades a window out for a third of a second, which reads as late.
                window.setAnimationBehavior_(2)
                window.orderOut_(None)
                hidden.append(window)
        unveil(windows)

    def is_wanted():
        """Whether the popups show now; the one of this process in front is told beside the session's file."""
        windows = screen_windows()
        terminal_pid = app.processIdentifier() if app is not None else 0
        wanted = app is None or popups_wanted(windows, terminal_pid, own_pid)
        if not here:
            return wanted
        known = is_known(app) or (is_lost(app) and had)
        place = 'gone' if is_lost(app) and known else front_place(windows, terminal_pid, own_pid, bool(AppKit.NSApp.isActive()))
        is_out = known and place not in ('own', 'terminal')
        out['count'] = 0 if is_out == out['told'] else out['count'] + 1
        if out['count'] >= 2:
            out['told'] = is_out
            for tell in on_place:
                tell(is_out)
        front, own = read_front(), str(own_pid)
        if place == 'own' and front != own:
            write_word(here + '.front', own)
            front = own
        elif place != 'own' and front == own:
            write_word(here + '.front', '')
            front = ''
        # Looked at whether they show or not: what sounds waits by it, out of sight already.
        away = looked.step(said_now(read_word(here), place, known), front, place)
        return wanted and not away

    def find_lost():
        """herdr's app open again: the popup is its own from now on."""
        nonlocal app, had
        try:
            app = herdr_app()
        except Exception:
            app = None
        had = had or app is not None

    def watch():
        nonlocal app
        looks = 0
        if here:
            try:
                clear_stale_files(os.path.dirname(here))
            except OSError:
                pass
        # A popup made for a person elsewhere is still clear (veil): the first look shows it or hides it. Where the
        # person is, is told from the first look on: they may have gone, or come back, since it was made.
        shown, told = None if looked.hidden else True, None
        while True:
            try:
                if app is not None and os.environ.get('HC_TERMINAL_ID') and app.isTerminated():
                    app = None
                if is_lost(app) and looks % 10 == 0:
                    find_lost()
                looks += 1
                wanted = is_wanted()
            except Exception:
                wanted = True
            if wanted != shown:
                shown = wanted
                AppHelper.callAfter(apply, wanted)
            if looked.hidden != told:
                told = looked.hidden
                for tell in on_away:
                    tell(told)
            time.sleep(LOOK_EVERY)

    threading.Thread(target=watch, daemon=True).start()


def front():
    """The popup comes to the front with the keys, as the Windows ones do when shown. macOS may not hand
    them over at the first asking, so it is asked a few times, until the popup has them. Opened while a
    program other than its terminal is in front, it takes nothing: it shows once the terminal is in front."""
    try:
        import AppKit
        from PyObjCTools import AppHelper
        from webview.platforms.cocoa import BrowserView
    except ImportError:
        return
    if not belongs_in_front() or is_away():
        return

    def attempt():
        app = AppKit.NSApp
        if not app.isActive():
            AppKit.NSRunningApplication.currentApplication().activateWithOptions_(AppKit.NSApplicationActivateAllWindows)
            app.activateIgnoringOtherApps_(True)
        # The page takes the keys only as the window's first responder: Esc, Enter and the typing go to it.
        for view in BrowserView.instances.values():
            if not view.window.isKeyWindow():
                view.window.makeKeyAndOrderFront_(None)
            if view.window.firstResponder() is not view.webview:
                view.window.makeFirstResponder_(view.webview)

    def ask():
        for _ in range(8):
            AppHelper.callAfter(attempt)
            time.sleep(0.15)

    threading.Thread(target=ask, daemon=True).start()


_before = None


def remember_front():
    """The program in front as the popup starts, the terminal most of the time: give_back hands it the keys."""
    global _before
    try:
        import AppKit
        first = AppKit.NSWorkspace.sharedWorkspace().frontmostApplication()
        if first is not None and first.processIdentifier() != os.getpid():
            _before = first
    except Exception:
        pass


def give_back():
    """Once a sound ends, the keys go back to the program that had them before the popup, while the popup
    still has them, as the Windows popup does: typing goes on at the prompt, the popup still open."""
    try:
        import AppKit
        from PyObjCTools import AppHelper
    except ImportError:
        return

    def attempt():
        app = AppKit.NSApp
        if _before is None or _before.isTerminated() or not app.isActive():
            return
        # macOS 14 hands the front over only when the program in front yields it.
        if hasattr(app, 'yieldActivationToApplication_'):
            app.yieldActivationToApplication_(_before)
            _before.activateWithOptions_(0)
        else:
            _before.activateWithOptions_(AppKit.NSApplicationActivateIgnoringOtherApps)

    AppHelper.callAfter(attempt)


def square(window):
    """No frame of the system at all: macOS rounds the corners of a window with a title bar, even a hidden one,
    and the popup's contour is square, as on Windows. Done before the window is first shown, on the thread
    that makes it: changed after, the page could stay undrawn until something in it moved."""
    try:
        import AppKit
        from webview.platforms.cocoa import BrowserView
        native = BrowserView.instances[window.uid].window
        frame = native.frame()
        native.setStyleMask_(AppKit.NSWindowStyleMaskBorderless)
        native.setFrame_display_(frame, True)
    except Exception:
        pass


# The windows of a popup opened while the person is elsewhere: clear until they are out of sight, so that nothing
# of them flashes over what the person is at.
_veiled = []


def veil(window):
    try:
        from webview.platforms.cocoa import BrowserView
        BrowserView.instances[window.uid].window.setAlphaValue_(0)
        _veiled.append(window.uid)
    except Exception:
        pass


def unveil(windows):
    if _veiled:
        for window in windows:
            window.setAlphaValue_(1)
        _veiled.clear()


def no_dock_icon():
    """A popup is a window of the mod's, not a program of its own: no Python icon in the Dock, no menu bar.
    pywebview asks for both as its macOS part loads, so that is loaded here, and the asking undone at once."""
    try:
        import AppKit
        import webview.platforms.cocoa  # noqa: F401
        AppKit.NSApplication.sharedApplication().setActivationPolicy_(AppKit.NSApplicationActivationPolicyAccessory)
    except Exception:
        pass


def resize(window, width, height):
    """The popup at another size, in the middle of its screen's working area."""
    try:
        from PyObjCTools import AppHelper
        from webview.platforms.cocoa import BrowserView
    except ImportError:
        return

    def apply():
        native = BrowserView.instances[window.uid].window
        screen = native.screen()
        area = screen.visibleFrame() if screen is not None else native.frame()
        wide, tall = min(float(width), area.size.width), min(float(height), area.size.height)
        frame = native.frame()
        frame.origin.x = area.origin.x + (area.size.width - wide) / 2
        frame.origin.y = area.origin.y + (area.size.height - tall) / 2
        frame.size.width, frame.size.height = wide, tall
        native.setFrame_display_(frame, True)

    AppHelper.callAfter(apply)


def stack(top, bottom, gap=8):
    """Two popups one over the other in the middle of their screen's working area, `top` above `bottom`, each
    in the middle across and neither covering the other: `top` is made shorter when both would not fit."""
    try:
        from PyObjCTools import AppHelper
        from webview.platforms.cocoa import BrowserView
    except ImportError:
        return

    def apply():
        try:
            upper = BrowserView.instances[top.uid].window
            lower = BrowserView.instances[bottom.uid].window
        except (KeyError, AttributeError):
            return
        screen = lower.screen()
        area = screen.visibleFrame() if screen is not None else lower.frame()
        high, low = upper.frame(), lower.frame()
        high.size.height = min(high.size.height, max(160.0, area.size.height - low.size.height - gap))
        margin = max(0.0, (area.size.height - high.size.height - gap - low.size.height) / 2)
        # macOS counts up from the bottom of the screen.
        high.origin.x = area.origin.x + (area.size.width - high.size.width) / 2
        high.origin.y = area.origin.y + area.size.height - margin - high.size.height
        low.origin.x = area.origin.x + (area.size.width - low.size.width) / 2
        low.origin.y = max(area.origin.y, high.origin.y - gap - low.size.height)
        upper.setFrame_display_(high, True)
        lower.setFrame_display_(low, True)

    AppHelper.callAfter(apply)


# The place and the level a popup had before it covered its screen, by the window's own id.
_covered = {}


def cover(window, on):
    """The popup over the whole of its screen, above the menu bar and the Dock, while a presentation is played;
    and back at the place, the size and the level it had."""
    try:
        import AppKit
        from PyObjCTools import AppHelper
        from webview.platforms.cocoa import BrowserView
    except ImportError:
        return

    def apply():
        native = BrowserView.instances[window.uid].window
        if on:
            if window.uid not in _covered:
                _covered[window.uid] = (native.frame(), native.level())
            screen = native.screen() or AppKit.NSScreen.mainScreen()
            native.setLevel_(AppKit.NSMainMenuWindowLevel + 1)
            native.setFrame_display_(screen.frame(), True)
        elif window.uid in _covered:
            frame, level = _covered.pop(window.uid)
            native.setLevel_(level)
            native.setFrame_display_(frame, True)

    AppHelper.callAfter(apply)


def open_window(webview, title, name, api, width, height, screen=None, url=None, hidden=False):
    """The page `name` (or the page at `url`) in a window of that size, in the middle of `screen`, above its
    terminal's. An `api` that keeps a `_window` gets the window. `hidden`: made unseen, until the api shows it.
    Runs until it ends."""
    remember_front()
    no_dock_icon()
    source = {'url': url} if url else {'html': page(name)}
    window = webview.create_window(
        title, js_api=api, width=int(width), height=int(height), screen=screen,
        frameless=True, easy_drag=False, resizable=False, on_top=True, background_color='#000000', hidden=hidden, **source)
    if hasattr(api, '_window'):
        api._window = window
    # The application's loop, stopped, would wait for one more event: the popup ends at once instead.
    window.events.closed += api.close
    window.events.before_show += lambda: square(window)
    if not hidden and is_away():
        window.events.before_show += lambda: veil(window)
    # It goes with the terminal it was opened from: above it, hidden while another program is in front.
    window.events.shown += follow_terminal
    webview.start()
