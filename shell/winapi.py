"""The few Win32 calls the shell needs: window bounds, displays, the window icon, the taskbar identity.

Everything here is in physical pixels, read and written straight from Windows, so the page
never has to know about display scaling: it gets numbers and hands the same numbers back.
"""
from __future__ import annotations

import ctypes
import ctypes.wintypes as wt

user32 = ctypes.WinDLL("user32", use_last_error=True)
shell32 = ctypes.WinDLL("shell32", use_last_error=True)

user32.GetWindowRect.argtypes = [wt.HWND, ctypes.POINTER(wt.RECT)]
user32.SetWindowPos.argtypes = [wt.HWND, wt.HWND, ctypes.c_int, ctypes.c_int, ctypes.c_int, ctypes.c_int, ctypes.c_uint]
user32.GetCursorPos.argtypes = [ctypes.POINTER(wt.POINT)]
user32.GetAsyncKeyState.argtypes = [ctypes.c_int]
user32.GetAsyncKeyState.restype = ctypes.c_short
user32.IsIconic.argtypes = [wt.HWND]
user32.SetForegroundWindow.argtypes = [wt.HWND]
user32.SendMessageW.argtypes = [wt.HWND, ctypes.c_uint, ctypes.c_void_p, ctypes.c_void_p]
user32.SendMessageW.restype = ctypes.c_void_p
user32.CreateIconFromResourceEx.argtypes = [ctypes.c_char_p, wt.DWORD, wt.BOOL, wt.DWORD, ctypes.c_int, ctypes.c_int, ctypes.c_uint]
user32.CreateIconFromResourceEx.restype = wt.HICON

SWP_NOSIZE, SWP_NOZORDER, SWP_NOACTIVATE = 0x0001, 0x0004, 0x0010
VK_LBUTTON = 0x01
WM_SETICON = 0x0080


class MONITORINFO(ctypes.Structure):
    _fields_ = [("cbSize", wt.DWORD), ("rcMonitor", wt.RECT), ("rcWork", wt.RECT), ("dwFlags", wt.DWORD)]


def _box(r: wt.RECT) -> dict:
    return {"x": r.left, "y": r.top, "width": r.right - r.left, "height": r.bottom - r.top}


def get_bounds(hwnd: int) -> dict:
    r = wt.RECT()
    user32.GetWindowRect(hwnd, ctypes.byref(r))
    return _box(r)


def set_bounds(hwnd: int, b: dict) -> None:
    """Moves and sizes the window. A missing width or height keeps the size; a missing x or y keeps the place."""
    cur = get_bounds(hwnd)
    x, y = int(b.get("x", cur["x"])), int(b.get("y", cur["y"]))
    w, h = int(b.get("width", cur["width"])), int(b.get("height", cur["height"]))
    user32.SetWindowPos(hwnd, None, x, y, w, h, SWP_NOZORDER | SWP_NOACTIVATE)


def displays() -> list[dict]:
    """Every monitor with its full area and its work area (the part not covered by the taskbar)."""
    found: list[dict] = []
    proc_t = ctypes.WINFUNCTYPE(wt.BOOL, wt.HMONITOR, wt.HDC, ctypes.POINTER(wt.RECT), wt.LPARAM)

    def each(hmon, _hdc, _rect, _lp):
        mi = MONITORINFO()
        mi.cbSize = ctypes.sizeof(mi)
        user32.GetMonitorInfoW(wt.HMONITOR(hmon), ctypes.byref(mi))
        found.append({"bounds": _box(mi.rcMonitor), "workArea": _box(mi.rcWork), "primary": bool(mi.dwFlags & 1)})
        return True

    user32.EnumDisplayMonitors(None, None, proc_t(each), 0)
    found.sort(key=lambda d: not d["primary"])
    return found


def scale_of(hwnd: int) -> float:
    try:
        return (user32.GetDpiForWindow(wt.HWND(hwnd)) or 96) / 96
    except Exception:
        return 1.0


def text_scale() -> float:
    """Windows' "Text size" setting (Accessibility), 1.0 to 2.25. The web view enlarges the page by it."""
    try:
        import winreg
        with winreg.OpenKey(winreg.HKEY_CURRENT_USER, r"Software\Microsoft\Accessibility") as k:
            return max(1.0, min(2.25, int(winreg.QueryValueEx(k, "TextScaleFactor")[0]) / 100))
    except OSError:
        return 1.0


def cursor() -> tuple[int, int]:
    p = wt.POINT()
    user32.GetCursorPos(ctypes.byref(p))
    return p.x, p.y


def left_button_down() -> bool:
    return bool(user32.GetAsyncKeyState(VK_LBUTTON) & 0x8000)


def place(hwnd: int, x: int, y: int, w: int | None = None, h: int | None = None) -> None:
    if w is None or h is None:
        user32.SetWindowPos(hwnd, None, x, y, 0, 0, SWP_NOSIZE | SWP_NOZORDER | SWP_NOACTIVATE)
    else:
        user32.SetWindowPos(hwnd, None, x, y, w, h, SWP_NOZORDER | SWP_NOACTIVATE)


def bring_to_front(hwnd: int) -> None:
    """Puts the window above the others. SetForegroundWindow alone is refused when another app has the
    keyboard, and it fails without a word; raising the window in the stack is always allowed."""
    flags = SWP_NOSIZE | 0x0002 | 0x0040                      # NOMOVE | SHOWWINDOW
    user32.SetWindowPos(hwnd, wt.HWND(-1), 0, 0, 0, 0, flags)   # topmost
    user32.SetWindowPos(hwnd, wt.HWND(-2), 0, 0, 0, 0, flags)   # and not pinned there
    user32.SetForegroundWindow(hwnd)


def set_icon_from_png(hwnd: int, png: bytes) -> bool:
    """Uses a PNG (the mark the page draws) as the window and taskbar icon. Windows reads PNG icons directly."""
    ok = False
    for which, size in ((1, 256), (0, 32)):            # ICON_BIG, ICON_SMALL
        icon = user32.CreateIconFromResourceEx(png, len(png), True, 0x00030000, size, size, 0)
        if icon:
            user32.SendMessageW(hwnd, WM_SETICON, which, icon)
            ok = True
    return ok


def is_packaged() -> bool:
    """True when running as the Store (MSIX) package, which already has its own identity."""
    try:
        n = ctypes.c_uint32(0)
        return ctypes.WinDLL("kernel32").GetCurrentPackageFullName(ctypes.byref(n), None) != 15700    # APPMODEL_ERROR_NO_PACKAGE
    except Exception:
        return False


def set_app_id(app_id: str) -> None:
    """Its own taskbar button and icon: not grouped under Python from source, and under its own shortcut when installed."""
    try:
        shell32.SetCurrentProcessExplicitAppUserModelID(ctypes.c_wchar_p(app_id))
    except Exception:
        pass
