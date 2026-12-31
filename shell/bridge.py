"""What the page may ask of the machine: files, processes, the window.

The page (app/js/nativehost.js) wraps these calls in the same shape as the Claude desktop API,
so the views do not know which host they run in. Every public method answers
{"data": ...} or {"error": "CODE: text"}; names that start with "_" are not reachable from the page.

Process output is streamed: reader threads put chunks on one queue, and one pump thread hands
them to the page in order, a batch at a time.
"""
from __future__ import annotations

import base64
import codecs
import errno
import json
import os
import queue
import shutil
import subprocess
import sys
import threading
import time
import webbrowser

import winapi
from tray import Tray

NO_WINDOW = 0x08000000
# Logical pixels, the same numbers as FRAMED in app/js/main.js: the first size and the floor.
WIDTH, HEIGHT = 1280, 820
MIN_W, MIN_H = 760, 520


def _err(e: BaseException) -> dict:
    if isinstance(e, OSError) and e.errno:
        return {"error": f"{errno.errorcode.get(e.errno, 'EIO')}: {e.strerror or e}"}
    return {"error": f"EIO: {e}"}


def _expand(path) -> str:
    p = str(path or "")
    return os.path.join(os.path.expanduser("~"), p[2:]) if p[:2] in ("~/", "~\\") else p


class Bridge:
    def __init__(self, origin: str):
        self._origin = origin
        self._window = None
        self._hwnd = 0
        self._scale = 1.0             # physical pixels per page pixel; the page reports the exact figure
        self._fitted = False
        self._fit_pending = False
        self._trusted = True          # False while the window shows anything but our own page
        self._closing = False
        self._dragging = False
        self._procs: dict[int, subprocess.Popen] = {}
        self._lock = threading.Lock()
        self._events: queue.Queue = queue.Queue()
        # The tray icon is only shown once the page asks for it. Its menu lines are the page's; the shell adds Quit.
        self._tray = Tray(on_open=lambda: self.win("show"),
                          on_item=lambda i: self._events.put([0, "tray", i]),
                          on_quit=lambda: self.win("close"))
        threading.Thread(target=self._pump, daemon=True).start()

    # ── wiring (not reachable from the page) ────────────────────────────────
    def _attach(self, window) -> None:
        self._window = window
        window.events.shown += self._on_shown
        window.events.restored += self._on_restored
        window.events.loaded += self._on_loaded
        window.events.closing += self._shutdown

    def _on_shown(self, *_):
        try:
            self._hwnd = int(self._window.native.Handle.ToInt64())
        except Exception:
            self._hwnd = 0
            return
        self._scale = winapi.scale_of(self._hwnd) * winapi.text_scale()
        self._first_fit()

    def _first_fit(self):
        """Gives the window its real first size (1280 x 820 page pixels) and centres it.

        The web view draws the page larger by the display scale times Windows' "Text size" setting,
        and the size asked for at creation follows neither reliably. So the shell sizes the window
        itself: first from what Windows reports, then from the figure the page measures.
        """
        hwnd = self._hwnd
        if winapi.user32.IsIconic(hwnd):               # started minimized: sized when it is first brought up
            self._fit_pending = True
            return
        self._fit_pending = False
        scale = self._scale
        b = winapi.get_bounds(hwnd)
        cx, cy = b["x"] + b["width"] // 2, b["y"] + b["height"] // 2
        screens = winapi.displays()
        area = next((s["workArea"] for s in screens
                     if s["bounds"]["x"] <= cx < s["bounds"]["x"] + s["bounds"]["width"]
                     and s["bounds"]["y"] <= cy < s["bounds"]["y"] + s["bounds"]["height"]), screens[0]["workArea"])
        w = min(int(WIDTH * scale), area["width"] - 40)
        h = min(int(HEIGHT * scale), area["height"] - 40)
        w, h = max(w, min(int(MIN_W * scale), area["width"])), max(h, min(int(MIN_H * scale), area["height"]))
        winapi.place(hwnd, area["x"] + (area["width"] - w) // 2, area["y"] + (area["height"] - h) // 2, w, h)

    def _on_restored(self, *_):
        if self._fit_pending and not self._fitted:
            self._first_fit()

    def _on_loaded(self, *_):
        """The bridge serves our own page only. If the window ever lands somewhere else, it goes quiet and returns."""
        def check():
            try:
                url = self._window.get_current_url() or ""
            except Exception:
                return
            self._trusted = url.startswith(self._origin + "/")
            if not self._trusted:
                self._window.load_url(self._origin + "/index.html?host=native")

        threading.Thread(target=check, daemon=True).start()

    def _shutdown(self, *_):
        self._closing = True
        self._tray.close()
        with self._lock:
            procs = list(self._procs.values())
        for p in procs:
            self._kill_tree(p)

    @staticmethod
    def _kill_tree(p: subprocess.Popen) -> None:
        if p.poll() is None:
            try:
                subprocess.Popen(["taskkill", "/pid", str(p.pid), "/T", "/F"], creationflags=NO_WINDOW,
                                 stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
            except OSError:
                pass

    def _pump(self) -> None:
        while True:
            batch = [self._events.get()]
            time.sleep(0.012)                         # let a burst gather into one call
            while len(batch) < 500:
                try:
                    batch.append(self._events.get_nowait())
                except queue.Empty:
                    break
            w = self._window
            if w is None or self._closing:
                continue
            try:
                w.run_js("window.__rdNative&&window.__rdNative.emit(" + json.dumps(batch) + ")")
            except Exception:
                pass

    def _read(self, key: int, kind: str, pipe) -> None:
        dec = codecs.getincrementaldecoder("utf-8")("replace")
        fd = pipe.fileno()
        try:
            while True:
                chunk = os.read(fd, 65536)             # returns as soon as anything is there
                if not chunk:
                    break
                text = dec.decode(chunk)
                if text:
                    self._events.put([key, kind, text])
        except OSError:
            pass
        tail = dec.decode(b"", final=True)
        if tail:
            self._events.put([key, kind, tail])

    def _wait(self, key: int, p: subprocess.Popen, readers: list[threading.Thread]) -> None:
        code = p.wait()
        self._events.put([key, "exit", code])          # the process is gone; its pipes may still drain
        for t in readers:
            t.join()
        self._events.put([key, "close", code])
        with self._lock:
            self._procs.pop(key, None)

    # ── files ───────────────────────────────────────────────────────────────
    def fs(self, op, path, data=None, encoding=None, recursive=False):
        if not self._trusted:
            return {"error": "EPERM: not this app's page"}
        p = _expand(path)
        try:
            if op == "readFile":
                with open(p, "rb") as f:
                    raw = f.read()
                return {"data": base64.b64encode(raw).decode("ascii") if encoding == "base64" else raw.decode("utf-8", "replace")}
            if op in ("writeFile", "appendFile"):
                raw = base64.b64decode(data or "") if encoding == "base64" else str(data or "").encode("utf-8")
                with open(p, "ab" if op == "appendFile" else "wb") as f:
                    f.write(raw)
                return {"data": None}
            if op == "exists":
                return {"data": os.path.exists(p)}
            if op == "mkdir":
                os.makedirs(p, exist_ok=True)
                return {"data": None}
            if op == "rm":
                if os.path.isdir(p) and not os.path.islink(p):
                    if recursive:
                        shutil.rmtree(p)
                    else:
                        os.rmdir(p)
                elif os.path.lexists(p):
                    os.remove(p)
                return {"data": None}
            if op == "readdir":
                with os.scandir(p) as it:
                    return {"data": [{"name": e.name, "isFile": e.is_file(), "isDirectory": e.is_dir()} for e in it]}
            return {"error": "EINVAL: unknown fs op"}
        except Exception as e:
            return _err(e)

    def home(self):
        return {"data": os.path.expanduser("~")}

    # ── processes ───────────────────────────────────────────────────────────
    def spawn(self, key, command, args=None, cwd=None):
        if not self._trusted:
            return {"error": "EPERM: not this app's page"}
        try:
            p = subprocess.Popen([str(command), *[str(a) for a in (args or [])]],
                                 stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=subprocess.PIPE,
                                 cwd=_expand(cwd) if cwd else None, creationflags=NO_WINDOW)
        except Exception as e:
            return _err(e)
        key = int(key)
        with self._lock:
            self._procs[key] = p
        readers = [threading.Thread(target=self._read, args=(key, "out", p.stdout), daemon=True),
                   threading.Thread(target=self._read, args=(key, "err", p.stderr), daemon=True)]
        for t in readers:
            t.start()
        threading.Thread(target=self._wait, args=(key, p, readers), daemon=True).start()
        return {"data": p.pid}

    def stdin(self, key, data="", end=False):
        p = self._procs.get(int(key))
        if not p or not p.stdin or p.stdin.closed:
            return {"data": False}
        try:
            if data:
                p.stdin.write(str(data).encode("utf-8"))
                p.stdin.flush()
            if end:
                p.stdin.close()
            return {"data": True}
        except Exception as e:
            return _err(e)

    def kill(self, key):
        p = self._procs.get(int(key))
        if p:
            self._kill_tree(p)
        return {"data": bool(p)}

    # ── the desktop around the app ──────────────────────────────────────────
    def open_path(self, path):
        if not self._trusted:
            return {"error": "EPERM: not this app's page"}
        try:
            os.startfile(_expand(path))
            return {"data": None}
        except Exception as e:
            return _err(e)

    def show_item(self, path):
        p = os.path.normpath(_expand(path))
        if not self._trusted or '"' in p or not os.path.exists(p):
            return {"error": "ENOENT: nothing to show"}
        subprocess.Popen(f'explorer.exe /select,"{p}"')
        return {"data": None}

    def open_external(self, url):
        """A web page, in the person's own browser. https only."""
        u = str(url or "")
        if not self._trusted or not u.startswith("https://") or any(c in u for c in ' "<>\r\n'):
            return {"error": "EINVAL: not a web address"}
        return {"data": bool(webbrowser.open(u))}

    # ── tray and notifications ──────────────────────────────────────────────
    def tray_set(self, icon=None, tip="", labels=None):
        png = None
        head, _, b64 = str(icon or "").partition(",")
        if head.startswith("data:image/png"):
            png = base64.b64decode(b64)
        return {"data": self._tray.set(png, str(tip or ""), list(labels or []))}

    def tray_remove(self):
        self._tray.remove()
        return {"data": None}

    def notify(self, title="", body=""):
        return {"data": self._tray.notify(str(title or "RavenDrive"), str(body or ""))}

    def tray_choose(self, command):
        """Does what choosing a tray menu line does (100 = first line, 9999 = Quit). For tests: a real menu needs a real click."""
        if getattr(sys, "frozen", False) and not os.path.exists(os.path.join(getattr(sys, "_MEIPASS", ""), "test-build.flag")):
            return {"error": "EPERM: tests only"}          # a test hook: not in a release build
        self._tray.choose(int(command))
        return {"data": None}

    # ── the window ──────────────────────────────────────────────────────────
    def win(self, op, arg=None):
        w, hwnd = self._window, self._hwnd
        try:
            if op == "bounds":
                return {"data": winapi.get_bounds(hwnd)}
            if op == "setBounds":
                self._fitted = True
                winapi.set_bounds(hwnd, dict(arg or {}))
                return {"data": winapi.get_bounds(hwnd)}
            if op == "displays":
                return {"data": winapi.displays()}
            if op == "scale":                          # the page's devicePixelRatio
                dpr = float(arg or 0)
                if 0.5 <= dpr <= 6 and abs(dpr - self._scale) > 0.01:
                    self._scale = dpr
                    if not self._fitted:               # only before the person has moved or sized the window
                        self._first_fit()
                return {"data": self._scale}
            if op == "minimize":
                w.minimize()
                return {"data": None}
            if op == "show":
                if winapi.user32.IsIconic(hwnd):
                    w.restore()
                w.show()
                winapi.bring_to_front(hwnd)
                return {"data": None}
            if op == "close":
                threading.Thread(target=w.destroy, daemon=True).start()
                return {"data": None}
            if op == "icon":
                head, _, b64 = str(arg or "").partition(",")
                if not head.startswith("data:image/png"):
                    return {"error": "EINVAL: a PNG data URL is expected"}
                return {"data": winapi.set_icon_from_png(hwnd, base64.b64decode(b64))}
            return {"error": "EINVAL: unknown window op"}
        except Exception as e:
            return _err(e)

    def begin_move(self):
        """Mouse went down on the title strip: the window follows the cursor until the button is released."""
        if self._hwnd and not self._dragging:
            self._dragging = self._fitted = True
            threading.Thread(target=self._move_loop, daemon=True).start()
        return {"data": None}

    def begin_resize(self, edge):
        """Mouse went down on an edge or corner (n, s, e, w, ne, nw, se, sw)."""
        edge = str(edge)
        if self._hwnd and not self._dragging and edge in ("n", "s", "e", "w", "ne", "nw", "se", "sw"):
            self._dragging = self._fitted = True
            threading.Thread(target=self._resize_loop, args=(edge,), daemon=True).start()
        return {"data": None}

    # A frameless window has no Windows border to grab, so the shell follows the cursor itself.
    # It reads the real cursor and the real button, which does not depend on what the web view captures.
    def _move_loop(self):
        hwnd = self._hwnd
        try:
            x0, y0 = winapi.cursor()
            b = winapi.get_bounds(hwnd)
            last = None
            while winapi.left_button_down():
                x, y = winapi.cursor()
                pos = (b["x"] + x - x0, b["y"] + y - y0)
                if pos != last:
                    last = pos
                    winapi.place(hwnd, *pos)
                time.sleep(0.008)
        finally:
            self._dragging = False

    def _resize_loop(self, edge: str):
        hwnd = self._hwnd
        try:
            min_w, min_h = int(MIN_W * self._scale), int(MIN_H * self._scale)
            x0, y0 = winapi.cursor()
            b = winapi.get_bounds(hwnd)
            l0, t0, r0, b0 = b["x"], b["y"], b["x"] + b["width"], b["y"] + b["height"]
            last = None
            while winapi.left_button_down():
                x, y = winapi.cursor()
                dx, dy = x - x0, y - y0
                left, top, right, bottom = l0, t0, r0, b0
                if "e" in edge:
                    right = max(r0 + dx, l0 + min_w)
                if "s" in edge:
                    bottom = max(b0 + dy, t0 + min_h)
                if "w" in edge:
                    left = min(l0 + dx, r0 - min_w)
                if "n" in edge:
                    top = min(t0 + dy, b0 - min_h)
                rect = (left, top, right - left, bottom - top)
                if rect != last:
                    last = rect
                    winapi.place(hwnd, *rect)
                time.sleep(0.008)
        finally:
            self._dragging = False
