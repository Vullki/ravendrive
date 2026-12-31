# PyInstaller spec: builds dist/RavenDrive/ (one folder: RavenDrive.exe and _internal/).
# Run through shell/packaging/build.ps1, which also makes the installer and the MSIX.
import os
import re

ROOT = os.path.abspath(os.path.join(SPECPATH, "..", ".."))
SHELL = os.path.join(ROOT, "shell")
APP = os.path.join(ROOT, "app")

# The page, as it is in the repo, minus two things:
# - Satoshi: its licence does not allow redistribution, so headlines use Inter Display in the packages.
# - devhost.js: only the dev bridge loads it.
datas = []
for folder, _dirs, files in os.walk(APP):
    for name in files:
        if re.match(r"Satoshi-.*\.woff2$", name) or name == "devhost.js" or name.endswith((".tmp", ".part")):
            continue
        datas.append((os.path.join(folder, name), os.path.join("app", os.path.relpath(folder, APP))))
datas.append((os.path.join(ROOT, "LICENSE"), "."))
datas.append((os.path.join(ROOT, "THIRD_PARTY_NOTICES.md"), "."))

a = Analysis(
    [os.path.join(SHELL, "main.py")],
    pathex=[SHELL],
    datas=datas,
    excludes=["tkinter", "pydoc_data", "test"],
    noarchive=False,
)
pyz = PYZ(a.pure)
exe = EXE(
    pyz,
    a.scripts,
    [],
    exclude_binaries=True,
    name="RavenDrive",
    icon=os.path.join(SPECPATH, "icon", "ravendrive.ico"),
    version=os.path.join(SPECPATH, "build", "version_info.txt"),
    console=False,
    upx=False,
)
coll = COLLECT(exe, a.binaries, a.datas, name="RavenDrive", upx=False)
