<p align="center">
  <img src="docs/hero.jpg" width="100%" alt="RavenDrive: drivers, measured. By VULLKI.">
</p>

<h1 align="center">RavenDrive</h1>

<p align="center"><sub>by VULLKI</sub></p>

<p align="center">
  <a href="../../releases"><img alt="Release" src="https://img.shields.io/github/v/release/Vullki/ravendrive?include_prereleases&label=release&labelColor=111111&color=3a3a3a"></a>
  <img alt="Beta" src="https://img.shields.io/badge/stage-beta-3a3a3a?labelColor=111111">
  <img alt="Windows 10 | 11" src="https://img.shields.io/badge/Windows-10%20%7C%2011-3a3a3a?labelColor=111111">
  <a href="LICENSE"><img alt="License: MIT" src="https://img.shields.io/badge/license-MIT-3a3a3a?labelColor=111111"></a>
  <br>
  <a href="../../releases"><img alt="Download for Windows" src="https://img.shields.io/badge/Download%20for%20Windows-1c1c1c?logo=github&logoColor=E6E4DF"></a>
  <a href="#from-source"><img alt="Run from source" src="https://img.shields.io/badge/Run%20from%20source-1c1c1c?logo=python&logoColor=E6E4DF"></a>
</p>

<p align="center">
  <b>See every driver on your PC, update the ones Windows Update has something newer for, and keep a way back.</b><br>
  A free Windows desktop app. It tells you what it measured, and nothing it did not.
</p>

> **Beta.** RavenDrive 0.4.0 is a public test version. So far it has run on one PC, its maker's. If something breaks or looks wrong on yours, press **Send feedback** in the app: it opens `vullki.com/feedback` in your browser, and that message is how it gets fixed.

<p align="center"><img src="docs/screenshot-scan.png" alt="RavenDrive after a scan: 191 drivers read, nothing broken" width="900"></p>

## What it does

- **Scan.** Reads every installed driver, counts devices Windows flags as broken, counts leftovers, and asks Windows Update's catalog which drivers have a newer version. A scan changes nothing.
- **Drivers.** Every driver with its version, date, maker and signer. Filter by type, search, open one to back it up, restart its device, or update it.
- **Update with a way back.** Before a driver is replaced, RavenDrive asks Windows for a restore point and copies the current driver to your backups. It checks that the restore point really exists: if Windows made none, it stops and asks you before going on. History lists every change, with "Roll back" for driver updates.
- **Audio Lab.** Your playback and recording devices with their formats, a live view of DPC and interrupt load, Windows' own audio glitch log, and three one-click fixes.
- **Link Check.** For headsets that use a 2.4 GHz USB dongle: where the dongle sits, what else on this PC transmits on 2.4 GHz, and a guided listening test.
- **Ghosts.** Devices Windows remembers that are no longer connected, and driver packages nothing uses.
- **Claude Code, if you have it.** A button on every device opens a chat with your own Claude Code, with the device and the scan already loaded. If Claude Code is not installed, the button is simply not there.

| | |
|---|---|
| ![History: every change, with the way back](docs/screenshot-history.png) | ![Audio Lab](docs/screenshot-audio.png) |
| History: every change, with the way back | Audio Lab: what interrupts your sound |

## What it does not do

- It does not download drivers from makers' sites. Updates come from Windows Update's catalog, through Windows' own update client. A maker can be ahead of that catalog.
- It does not change anything without your click, and anything that changes the PC also waits for the Windows administrator prompt.
- It does not run on Windows in S mode (S mode blocks Windows PowerShell, which RavenDrive uses for its readings).
- It has been tested on one PC so far: Windows 11, English, an administrator account. The readings do not depend on Windows' display language, but no translated Windows has been tried.
- One driver update has been installed for real: on 30 December 2026, by the earlier, unpublished version of this app. It is the entry in the History screenshot above. Since then the update step gained its restore point check, and Windows Update has offered that PC nothing newer. So in 0.4.0 itself, installing an update, rolling one back and removing a driver package have not been run yet. Backing up a driver and removing a leftover device have.
- "Connected on 2.4 GHz" for a Wi-Fi adapter needs Location services switched on: without them Windows keeps Wi-Fi details from every program.

## Requirements

- Windows 10 version 2004 or later, or Windows 11, 64-bit.
- Microsoft Edge WebView2 Runtime. It is part of Windows 11 and is usually already on Windows 10; where it is missing, Microsoft offers it as a free download.
- Nothing else to install: the app carries its own runtime.

## Install

Free. The installer is here now; the Microsoft Store follows.

### Microsoft Store

Not there yet. The name is reserved and the submission follows this release. The link goes here once Microsoft has certified it; that build will be signed by Microsoft and update itself.

### Installer from GitHub

Download **`RavenDrive-<version>-Setup.exe`** from [Releases](../../releases) and run it. It asks whether to install for you only or for everyone on the PC; "for me only" needs no administrator rights.

The installer is not code-signed, so Windows SmartScreen will say "Windows protected your PC" the first time. Choose **More info**, then **Run anyway**. Each release lists the installer's SHA-256, so you can check the file you downloaded.

The installer build does not update itself: new versions appear on the Releases page.

## Your data

Everything RavenDrive keeps is in one folder, `.ravendrive`, in your user folder: the last scan, the history, your driver backups, your settings, and your Claude Code chats with their attachments. Uninstalling leaves that folder in place, so your backups survive; delete it yourself to remove everything. Details in [PRIVACY.md](PRIVACY.md).

## From source

```powershell
py -3.14 -m venv shell\.venv
shell\.venv\Scripts\python.exe -m pip install -r shell\requirements-lock.txt
shell\.venv\Scripts\python.exe shell\main.py
```

How it is built:

- `app/` is the page: plain HTML, CSS and ES modules, with no build step.
- `ps/` holds the PowerShell scripts that read the PC and, for changes, the one that runs as administrator. `node dev/build-ps.mjs` packs them into `app/js/ps.js` after an edit.
- `shell/` is the window: Python and pywebview (WebView2), with a small bridge between the page and the machine.
- `shell/packaging/build.ps1` makes the installer and the Store package. It needs Inno Setup 6 and the Windows SDK.

## Feedback

The "Send feedback" button in the app opens the VULLKI feedback page in your browser. You can also open an [issue](../../issues) here, or write to contact@vullki.com.

## License

MIT. See [LICENSE](LICENSE). Bundled fonts and libraries keep their own licenses: [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).
