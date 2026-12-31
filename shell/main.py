"""RavenDrive's own window: it shows the page in app/.

    python shell\\main.py                  run from the repo
    python shell\\main.py --debug-port N   also open WebView2's debugging port (tests; not in a release build)
    python shell\\main.py --no-claude      behave as if Claude Code were not installed (tests; not in a release build)
    python shell\\main.py --minimized      start in the taskbar

The page finds this shell through
"?host=native" in its address and talks to the machine through shell/bridge.py.
"""
from __future__ import annotations

import os
import sys

HERE = getattr(sys, "_MEIPASS", None) or os.path.dirname(os.path.abspath(__file__))
FROZEN = bool(getattr(sys, "frozen", False))
sys.path.insert(0, HERE)
# The page: bundled beside the code in a build, taken from the repo when run from source.
APP_DIR = os.path.join(HERE, "app") if FROZEN else os.path.abspath(os.path.join(HERE, "..", "app"))
# The two test switches work from source, and in a build only when the build script marked it as a test build.
TESTABLE = not FROZEN or os.path.exists(os.path.join(HERE, "test-build.flag"))

import webview  # noqa: E402

import server  # noqa: E402
import tray  # noqa: E402
import winapi  # noqa: E402
from bridge import HEIGHT, MIN_H, MIN_W, WIDTH, Bridge  # noqa: E402

TITLE = "RavenDrive"
APP_ID = "VULLKI.RavenDrive"



def main() -> int:
    argv = sys.argv[1:]
    if tray.ask_running_copy_to_show():            # RavenDrive is already open: it comes forward, this start ends
        return 0
    if TESTABLE and "--debug-port" in argv[:-1]:
        webview.settings["REMOTE_DEBUGGING_PORT"] = int(argv[argv.index("--debug-port") + 1])
    query = "host=native" + ("&claude=off" if TESTABLE and "--no-claude" in argv else "")

    srv, origin = server.start(APP_DIR)
    if not winapi.is_packaged():                    # the Store package brings its own identity
        winapi.set_app_id(APP_ID)
    bridge = Bridge(origin)
    window = webview.create_window(
        TITLE, url=f"{origin}/index.html?{query}", js_api=bridge,
        width=WIDTH, height=HEIGHT, min_size=(MIN_W, MIN_H),       # bridge._first_fit sets the real size
        frameless=True, easy_drag=False, background_color="#000000", text_select=True,
        minimized="--minimized" in argv,
    )
    bridge._attach(window)
    # private_mode: nothing is kept in the web view between runs. RavenDrive's data lives in ~/.ravendrive.
    webview.start(private_mode=True)
    bridge._shutdown()
    srv.shutdown()
    return 0


if __name__ == "__main__":
    sys.exit(main())
