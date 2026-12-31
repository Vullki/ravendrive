# Changelog

## 0.4.0 beta (2026-12-31)

The first public version of RavenDrive. It is a beta: so far it has run on one PC, its maker's. Use **Send feedback** in the app to report what breaks.

**What is in it**

- **Scan.** Reads every installed driver, counts the devices Windows flags as broken, counts leftovers, and asks Windows Update which drivers have a newer version. A scan changes nothing.
- **Drivers.** Every driver with its version, date, maker and signer. Filter, search, back one up, restart its device, or update it.
- **Update with a way back.** Before a driver is replaced, RavenDrive asks Windows for a restore point and copies the current driver to your backups. It checks that a restore point really exists; if Windows made none, it stops and asks before going on.
- **History.** Every change, with "Roll back" for driver updates.
- **Audio Lab.** Playback and recording devices, a live view of DPC and interrupt load, Windows' audio glitch log, and three one-click fixes.
- **Link Check.** For headsets on a 2.4 GHz USB dongle: where the dongle sits, what else transmits on 2.4 GHz, and a guided listening test.
- **Ghosts.** Clears the records of devices that are no longer connected, and driver packages nothing uses (each is backed up first).
- **Claude Code, if you have it.** An optional panel to ask your own Claude Code about a device. Without Claude Code it is not shown.
- **Its own window,** with a tray icon, notifications, a weekly scan, and one running copy at a time.

**How it reaches you**

- `RavenDrive-0.4.0-beta-Setup.exe`: asks whether to install for you only or for everyone on the PC; "for me only" needs no administrator rights. It is not code-signed, so Windows may show a SmartScreen notice.
- The Microsoft Store version follows once Microsoft has certified it. That package is signed by Microsoft and declares one capability, `runFullTrust`.

**Known limits**

- Tested on one PC: Windows 11, English, an administrator account, display scale 100%. Not yet tried on Windows 10, on a standard user account, or on a translated Windows. The readings were rebuilt so they do not depend on Windows' display language.
- One driver update was installed for real by the earlier, unpublished version on 30 December 2026 (the entry in the History screenshot). In 0.4.0 as built, a driver update, a roll back and removing a driver package have not been run yet: Windows Update has offered the test PC nothing newer since. Backing up a driver and removing a ghost device have been.
- Headlines use Inter Display. The Satoshi font the design was drawn with is not included.
- Windows App Certification Kit: 22 of 24 tests pass. The two flags are "Blocked executables" (an optional test: the app starts Windows' own tools) and "DPI awareness" (a warning).
