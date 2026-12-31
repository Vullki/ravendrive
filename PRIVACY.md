# RavenDrive privacy policy

_Last updated: 31 December 2026. Applies to RavenDrive 0.4.0 beta and later, from the Microsoft Store, the GitHub installer, or source._

RavenDrive is a Windows app by VULLKI that reads the drivers on your own PC, updates them from Windows Update, and helps with audio and wireless-headset problems. It runs on your PC. VULLKI runs no server for it and receives nothing from it. The only thing VULLKI ever receives is a message you choose to send from the feedback page (below).

## What RavenDrive collects

**Nothing.** No telemetry, no analytics, no crash reports, no advertising IDs, no account with VULLKI.

## What leaves your PC, and to whom

RavenDrive itself opens no connection to the internet. Three things can still leave your PC, each only when you ask for it:

| What | When | What is sent, and to whom |
|---|---|---|
| **A driver update search** | Each scan | RavenDrive asks Windows' own update client which driver updates Microsoft's catalog has for this PC. That request goes from Windows to **Microsoft**, the same way Windows Update itself asks. Installing an update downloads it from Microsoft the same way. |
| **The feedback page** | When you press "Send feedback" | Your own browser opens `https://vullki.com/feedback/`. The link carries two things: which VULLKI tool the message is about, and RavenDrive's version. Nothing about you or your PC is in it, and RavenDrive itself sends nothing. The page sends your message to VULLKI only when you press Send, with an email address only if you add one. |
| **Claude Code** | Only if Claude Code is installed on your PC, and only when you use its panel or its buttons | RavenDrive starts **your own Claude Code** and gives it two files to read: what is on screen, and the last scan (your PC's name, its mainboard, processor and graphics card, and the list of your devices and drivers). Your question, those files, and any file you attach go to **Anthropic** through your Claude Code, under your own account and its terms. RavenDrive has no part in that connection. |

## What RavenDrive keeps on your PC

Everything is in one folder, `.ravendrive`, in your user folder:

- **The last scan and your settings.**
- **History:** every change RavenDrive made, so it can be undone.
- **Driver backups:** a copy of each driver RavenDrive replaced or that you backed up.
- **Your Claude Code chats** from the panel, and a copy of each file you attached to one. A chat's files are deleted when the chat drops off the list (the last 40 are kept).
- **The scripts** RavenDrive runs, and a workspace folder Claude Code reads from.

The window itself keeps nothing between runs: no cookies, no browsing data. It is drawn by Microsoft Edge WebView2, a part of Windows that RavenDrive does not control; WebView2 follows your own Windows and Edge privacy settings.

**Uninstalling leaves this folder in place**, from the Store and from the installer alike, so your driver backups are not lost with the app. Delete the folder `.ravendrive` yourself to remove everything.

## What RavenDrive reads

To do its work it reads, on your PC only: your devices and their drivers, Windows' driver store, your audio devices and their formats, processor load counters, Windows' audio event logs, your USB device tree, and the state of your network adapters. All of it is shown to you. None of it is sent anywhere, except as described under Claude Code above.

## Administrator rights

Reading needs none. Anything that changes the PC (installing or rolling back a driver, removing leftovers, restarting the audio service) starts Windows PowerShell with the Windows administrator prompt, for that one step.

## Children

RavenDrive is not directed at children and collects no personal information from anyone.

## Changes

If this policy changes, the new version will be published here with a new date.

## Contact

VULLKI: contact@vullki.com · https://vullki.com
