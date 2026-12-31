"""The tray icon, its menu, and Windows notifications. Plain Win32 through ctypes, no extra package.

A small hidden window on its own thread receives the icon's clicks. The same window is how a second
start of RavenDrive finds the first one and asks it to come forward (see main.py).

The tray is an extra way in while RavenDrive is open: closing the window still ends the app.
"""
from __future__ import annotations

import ctypes
import ctypes.wintypes as wt
import threading

user32 = ctypes.WinDLL("user32", use_last_error=True)
shell32 = ctypes.WinDLL("shell32", use_last_error=True)
kernel32 = ctypes.WinDLL("kernel32", use_last_error=True)

WINDOW_CLASS = "RavenDriveShellTray"
WM_APP = 0x8000
WM_TRAY = WM_APP + 1            # the icon was clicked
WM_COME_FORWARD = WM_APP + 2    # a second start of the app asks the first to show itself
WM_DESTROY, WM_CLOSE, WM_NULL = 0x0002, 0x0010, 0x0000
WM_LBUTTONUP, WM_LBUTTONDBLCLK, WM_RBUTTONUP, NIN_BALLOONUSERCLICK = 0x0202, 0x0203, 0x0205, 0x0405
NIM_ADD, NIM_MODIFY, NIM_DELETE = 0, 1, 2
NIF_MESSAGE, NIF_ICON, NIF_TIP, NIF_INFO = 0x01, 0x02, 0x04, 0x10
NIIF_USER, NIIF_LARGE_ICON = 0x04, 0x20
MF_STRING, MF_SEPARATOR = 0x0000, 0x0800
TPM_RIGHTBUTTON, TPM_NONOTIFY, TPM_RETURNCMD = 0x0002, 0x0080, 0x0100
QUIT_ID = 9999

LRESULT = ctypes.c_ssize_t
WNDPROC = ctypes.WINFUNCTYPE(LRESULT, wt.HWND, wt.UINT, wt.WPARAM, wt.LPARAM)


class WNDCLASSW(ctypes.Structure):
    _fields_ = [("style", wt.UINT), ("lpfnWndProc", WNDPROC), ("cbClsExtra", ctypes.c_int), ("cbWndExtra", ctypes.c_int),
                ("hInstance", wt.HINSTANCE), ("hIcon", wt.HICON), ("hCursor", wt.HANDLE), ("hbrBackground", wt.HBRUSH),
                ("lpszMenuName", wt.LPCWSTR), ("lpszClassName", wt.LPCWSTR)]


class GUID(ctypes.Structure):
    _fields_ = [("a", wt.DWORD), ("b", wt.WORD), ("c", wt.WORD), ("d", ctypes.c_ubyte * 8)]


class NOTIFYICONDATAW(ctypes.Structure):
    _fields_ = [("cbSize", wt.DWORD), ("hWnd", wt.HWND), ("uID", wt.UINT), ("uFlags", wt.UINT), ("uCallbackMessage", wt.UINT),
                ("hIcon", wt.HICON), ("szTip", wt.WCHAR * 128), ("dwState", wt.DWORD), ("dwStateMask", wt.DWORD),
                ("szInfo", wt.WCHAR * 256), ("uVersion", wt.UINT), ("szInfoTitle", wt.WCHAR * 64), ("dwInfoFlags", wt.DWORD),
                ("guidItem", GUID), ("hBalloonIcon", wt.HICON)]


user32.DefWindowProcW.argtypes = [wt.HWND, wt.UINT, wt.WPARAM, wt.LPARAM]
user32.DefWindowProcW.restype = LRESULT
user32.RegisterClassW.argtypes = [ctypes.POINTER(WNDCLASSW)]
user32.CreateWindowExW.argtypes = [wt.DWORD, wt.LPCWSTR, wt.LPCWSTR, wt.DWORD, ctypes.c_int, ctypes.c_int, ctypes.c_int, ctypes.c_int,
                                   wt.HWND, wt.HMENU, wt.HINSTANCE, wt.LPVOID]
user32.CreateWindowExW.restype = wt.HWND
user32.DestroyWindow.argtypes = [wt.HWND]
user32.PostMessageW.argtypes = [wt.HWND, wt.UINT, wt.WPARAM, wt.LPARAM]
user32.GetMessageW.argtypes = [ctypes.POINTER(wt.MSG), wt.HWND, wt.UINT, wt.UINT]
user32.TranslateMessage.argtypes = [ctypes.POINTER(wt.MSG)]
user32.DispatchMessageW.argtypes = [ctypes.POINTER(wt.MSG)]
user32.FindWindowW.argtypes = [wt.LPCWSTR, wt.LPCWSTR]
user32.FindWindowW.restype = wt.HWND
user32.RegisterWindowMessageW.argtypes = [wt.LPCWSTR]
user32.CreatePopupMenu.restype = wt.HMENU
user32.AppendMenuW.argtypes = [wt.HMENU, wt.UINT, ctypes.c_size_t, wt.LPCWSTR]
user32.TrackPopupMenu.argtypes = [wt.HMENU, wt.UINT, ctypes.c_int, ctypes.c_int, ctypes.c_int, wt.HWND, wt.LPVOID]
user32.DestroyMenu.argtypes = [wt.HMENU]
user32.SetForegroundWindow.argtypes = [wt.HWND]
user32.GetCursorPos.argtypes = [ctypes.POINTER(wt.POINT)]
user32.CreateIconFromResourceEx.argtypes = [ctypes.c_char_p, wt.DWORD, wt.BOOL, wt.DWORD, ctypes.c_int, ctypes.c_int, wt.UINT]
user32.CreateIconFromResourceEx.restype = wt.HICON
user32.DestroyIcon.argtypes = [wt.HICON]
shell32.Shell_NotifyIconW.argtypes = [wt.DWORD, ctypes.POINTER(NOTIFYICONDATAW)]
kernel32.GetModuleHandleW.argtypes = [wt.LPCWSTR]
kernel32.GetModuleHandleW.restype = wt.HMODULE


def ask_running_copy_to_show() -> bool:
    """True when RavenDrive is already open: it has been asked to come forward, and this start should end."""
    other = user32.FindWindowW(WINDOW_CLASS, None)
    if not other:
        return False
    user32.PostMessageW(other, WM_COME_FORWARD, 0, 0)
    return True


class Tray:
    """on_open(): show the main window.  on_item(i): menu line i was chosen.  on_quit(): end the app."""

    def __init__(self, on_open, on_item, on_quit):
        self._on_open, self._on_item, self._on_quit = on_open, on_item, on_quit
        self._hwnd = None
        self._icon = None              # the small icon in the tray
        self._big = None               # the same mark at the size a notification wants
        self._shown = False
        self._tip = "RavenDrive"
        self._labels: list[str] = []
        self._lock = threading.Lock()
        self._ready = threading.Event()
        self._proc = WNDPROC(self._wndproc)            # kept on self: Windows holds a pointer to it
        self._taskbar_created = user32.RegisterWindowMessageW("TaskbarCreated")
        threading.Thread(target=self._run, daemon=True).start()
        self._ready.wait(5)

    # ── the hidden window and its messages ──────────────────────────────────
    def _run(self):
        inst = kernel32.GetModuleHandleW(None)
        wc = WNDCLASSW()
        wc.lpfnWndProc, wc.hInstance, wc.lpszClassName = self._proc, inst, WINDOW_CLASS
        user32.RegisterClassW(ctypes.byref(wc))
        self._hwnd = user32.CreateWindowExW(0, WINDOW_CLASS, "RavenDrive", 0, 0, 0, 0, 0, None, None, inst, None)
        self._ready.set()
        msg = wt.MSG()
        while user32.GetMessageW(ctypes.byref(msg), None, 0, 0) > 0:
            user32.TranslateMessage(ctypes.byref(msg))
            user32.DispatchMessageW(ctypes.byref(msg))

    def _wndproc(self, hwnd, msg, wparam, lparam):
        try:
            if msg == WM_TRAY:
                event = lparam & 0xFFFF
                if event in (WM_LBUTTONUP, WM_LBUTTONDBLCLK, NIN_BALLOONUSERCLICK):
                    self._on_open()
                elif event == WM_RBUTTONUP:
                    self._menu(hwnd)
                return 0
            if msg == WM_COME_FORWARD:
                self._on_open()
                return 0
            if msg == self._taskbar_created and self._shown:      # Explorer restarted: put the icon back
                self._shown = False
                self._apply()
                return 0
            if msg == WM_DESTROY:
                user32.PostQuitMessage(0)
                return 0
        except Exception:
            pass
        return user32.DefWindowProcW(hwnd, msg, wparam, lparam)

    def _menu(self, hwnd):
        menu = user32.CreatePopupMenu()
        for i, text in enumerate(self._labels):
            user32.AppendMenuW(menu, MF_STRING, 100 + i, text)
        if self._labels:
            user32.AppendMenuW(menu, MF_SEPARATOR, 0, None)
        user32.AppendMenuW(menu, MF_STRING, QUIT_ID, "Quit RavenDrive")
        p = wt.POINT()
        user32.GetCursorPos(ctypes.byref(p))
        user32.SetForegroundWindow(hwnd)                   # so the menu closes when the person clicks elsewhere
        chosen = user32.TrackPopupMenu(menu, TPM_RIGHTBUTTON | TPM_NONOTIFY | TPM_RETURNCMD, p.x, p.y, 0, hwnd, None)
        user32.PostMessageW(hwnd, WM_NULL, 0, 0)
        user32.DestroyMenu(menu)
        self.choose(chosen)

    def choose(self, command: int) -> None:
        """What a menu line does. Also called by tests, which cannot click a real menu."""
        if command == QUIT_ID:
            self._on_quit()
        elif 100 <= command < 100 + len(self._labels):
            self._on_item(command - 100)

    # ── what the app asks for ───────────────────────────────────────────────
    def _data(self, flags: int) -> NOTIFYICONDATAW:
        d = NOTIFYICONDATAW()
        d.cbSize = ctypes.sizeof(d)
        d.hWnd, d.uID, d.uFlags, d.uCallbackMessage = self._hwnd, 1, flags, WM_TRAY
        d.hIcon, d.szTip = self._icon, self._tip[:127]
        return d

    def _apply(self) -> bool:
        d = self._data(NIF_MESSAGE | NIF_TIP | (NIF_ICON if self._icon else 0))
        ok = bool(shell32.Shell_NotifyIconW(NIM_MODIFY if self._shown else NIM_ADD, ctypes.byref(d)))
        if ok:
            self._shown = True
        return ok

    def set(self, png: bytes | None, tip: str, labels: list[str]) -> bool:
        """Shows or updates the icon. png: the mark the page draws."""
        with self._lock:
            if png:
                size = user32.GetSystemMetrics(49) or 16                  # SM_CXSMICON, the tray's icon size
                icon = user32.CreateIconFromResourceEx(png, len(png), True, 0x00030000, size, size, 0)
                if icon:
                    old, self._icon = self._icon, icon
                    if old:
                        user32.DestroyIcon(old)
                large = user32.GetSystemMetrics(11) or 32                 # SM_CXICON
                big = user32.CreateIconFromResourceEx(png, len(png), True, 0x00030000, large, large, 0)
                if big:
                    old, self._big = self._big, big
                    if old:
                        user32.DestroyIcon(old)
            self._tip = (tip or "RavenDrive").strip()
            self._labels = [str(x)[:80] for x in labels][:12]
            return self._apply()

    def notify(self, title: str, body: str) -> bool:
        """A Windows notification from the tray icon. Clicking it opens the window."""
        with self._lock:
            if not self._shown and not self._apply():
                return False
            d = self._data(NIF_INFO)
            d.szInfoTitle, d.szInfo = (title or "RavenDrive")[:63], (body or "")[:255]
            # Windows refuses a large notification icon that is not really large (error 1462), so it gets its own.
            d.dwInfoFlags = NIIF_USER | (NIIF_LARGE_ICON if self._big else 0)
            d.hBalloonIcon = self._big
            if shell32.Shell_NotifyIconW(NIM_MODIFY, ctypes.byref(d)):
                return True
            d.dwInfoFlags, d.hBalloonIcon = NIIF_USER, None               # plain, with the tray's own icon
            return bool(shell32.Shell_NotifyIconW(NIM_MODIFY, ctypes.byref(d)))

    def remove(self) -> None:
        with self._lock:
            if self._shown:
                shell32.Shell_NotifyIconW(NIM_DELETE, ctypes.byref(self._data(0)))
                self._shown = False

    def close(self) -> None:
        self.remove()
        if self._hwnd:
            user32.PostMessageW(self._hwnd, WM_CLOSE, 0, 0)
