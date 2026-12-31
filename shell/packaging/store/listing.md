# Microsoft Store listing: RavenDrive (beta)

Everything Partner Center asks for, ready to paste. Language: English (United States).

The 0.4.0 beta goes out through two doors at once: a GitHub pre-release with the installer, and the Microsoft Store by direct link only.

## Product setup

| Field | Value |
|---|---|
| Reserved name | **RavenDrive**. Store ID `9NWLHJMJNSMX`, link https://apps.microsoft.com/detail/9NWLHJMJNSMX. Identity `Vullki.RavenDrive`, package family `Vullki.RavenDrive_chmxt52reha4r`, in `msix/identity.json`. |
| Package type | MSIX (`RavenDrive-0.4.0-beta.msix`, x64, package version `0.4.0.0`). Microsoft signs it. |
| Pricing | Free |
| Markets | All markets |
| Audience | **Public audience.** Not "Private audience": that one is for invited Microsoft accounts only, and it cannot be chosen again after a public submission. |
| Discoverability, during the beta | **Make this product available but not discoverable in the Store → Direct link only.** The listing stays out of search, browsing and curated lists; anyone with the link can install. The link goes on vullki.com. |
| Discoverability, after the beta | A new submission that switches to **Make this product available and discoverable in the Store**, with `CHANNEL = ''` in `app/js/store.js`. |
| Category | **Utilities & tools** |
| Privacy policy URL | `PRIVACY.md` in this repository |
| Website | This repository, or `https://vullki.com/#ravendrive` |
| Support contact | `contact@vullki.com` |
| Copyright | `© 2026 VULLKI` |
| Additional license terms | MIT License, linked to `LICENSE` in this repository |
| System requirements | Minimum: Windows 10 version 2004 (19041), x64. Nothing else: no GPU, no account. |

## Restricted capability `runFullTrust`

Asked on the **Submission options** page. The box takes **500 characters max**. This is the text the reviewer decides on, so it says plainly that the app asks for administrator rights, when, and through what.

> RavenDrive is a Win32 desktop app (Python + Edge WebView2) packaged as MSIX, so it needs runFullTrust to run. It runs Windows' own tools (PowerShell, pnputil, the Windows Update client) to list installed drivers and show which have a newer version. Reading needs no admin rights. A change (update, backup or removal of a driver) happens only when the user presses its button and accepts the standard Windows UAC prompt. No service, no driver of its own, no data collection. Open source.

The package declares `runFullTrust` and nothing else: no `allowElevation` (a packaged test build showed it is not needed) and no `internetClient`.

## Short description (Store search results)

See every driver on your PC, update what Windows Update has newer, and keep a way back.

## Description

Beta: RavenDrive 0.4.0 is a public test version. So far it has run on its maker's PC only. If something breaks or looks wrong on yours, the Send feedback button in the app tells us.

RavenDrive shows every driver installed on your PC and asks Windows Update which ones have a newer version. It tells you what it measured, and nothing it did not.

A scan changes nothing. It reads each driver's version, date, maker and signature, counts the devices Windows flags as broken, and counts the leftovers of devices you unplugged long ago.

When you update a driver, RavenDrive first asks Windows for a restore point and copies the current driver to a backup folder, then installs the update Windows Update offers. If Windows cannot make a restore point, it stops and asks you before going on. Every update is listed in History, with a Roll back button that puts the backed-up driver back.

• Scan: every installed driver, what is broken, what is left over, what has an update
• Drivers: filter by type, search, back up one driver, restart its device, update it
• Audio Lab: measures what interrupts your sound while it plays, for crackles and dropouts
• Link Check: looks at the USB dongles and radios a wireless headset depends on
• Ghosts: clears records of devices that are no longer connected, and driver packages nothing uses
• History: what was changed, when, and the way back

Administrator rights are asked only for a change, through the normal Windows prompt, one action at a time. Reading never needs them.

Private by design: no account, no telemetry, no analytics. RavenDrive itself opens no connection to the internet: driver updates are found and downloaded by Windows' own update service. Free and open source under the MIT License.

If Claude Code is installed on your PC, RavenDrive adds an optional panel to ask it about a driver. Without it, that panel is simply not there.

## What's new in this version

0.4.0 beta: the first public version. Use Send feedback in the app to tell us what breaks.

## Product features (one per line)

- Every installed driver with version, date, maker and signature
- Asks Windows Update which drivers have a newer version
- Restore point and driver backup before every update
- Roll back to the backed-up driver from History
- Audio Lab for crackles and dropouts
- Clears leftover devices and unused driver packages
- No account, no telemetry, open source

## Search terms (max 7)

driver update · drivers · device manager · driver backup · audio crackle · pnputil · Windows Update

## Screenshots (Desktop, PNG, at least 1366×768)

1920×1080, taken from the running app after a fresh scan. In this order:

1. `docs/screenshot-scan.png`: "Every driver, what is broken, what is left over, and what Windows Update has newer."
2. `docs/screenshot-history.png`: "Every change is written down, with the way back."
3. `docs/screenshot-audio.png`: "Audio Lab measures what interrupts your sound, for crackles and dropouts."
4. `docs/screenshot-ghosts.png`: "Clear the records of devices that are no longer connected."

## Store logos

The package's own logos (`shell/packaging/msix/Assets`, 67 files drawn from the app's mark) are used. For a 1:1 Store logo, upload a 300×300 or larger PNG from `shell/packaging/icon/png/`.

## Age rating (IARC questionnaire)

Category: **All other app types**. Answer **No** to every content question: no violence, sexual content, profanity, drugs, gambling or interaction between people; it does not share the user's location; no purchases; no ads. It shows no content from the internet. Expected result: suitable for everyone.

## Notes for certification

Goes on **Supplemental info → Additional Testing Information**.

> RavenDrive lists the PC's drivers and can update them through Windows Update. No account is needed. To test without changing anything: press Scan (about 20 seconds, no admin rights). To see the one place it asks for admin rights: open Drivers, click any driver that is not a built-in Windows one, press "Back up driver" and accept the Windows prompt; it copies that driver to the user's folder and changes nothing. On a virtual machine the list is short and Windows Update may offer no driver update; that is expected. This version is a beta and says so in the app.

## How it gets there

Reserve the name in Partner Center, copy the product identity into `msix/identity.json`, run `build.ps1`, then make a new submission with the fields above. The first submission has to be made on the Partner Center website: Microsoft's documentation says neither the Microsoft Store Developer CLI (`msstore`) nor the Store submission API can create an app or its first submission. Every update after that can go through `msstore`.

## Certification kit

Windows App Certification Kit 10.0.26100.7705 on the 0.4.0 beta test copy: overall **WARNING**, 22 of 24 pass. The two flags: *Blocked executables* (optional test, FAIL: a text scan finds names like `CreateProcessW` in the exe and the Python runtime) and *DPI awareness* (WARNING: no Per-Monitor V2 in the manifest). The test copy differs from the Store package in two things only: the placeholder identity it is signed for, and the file that switches on the test options.
