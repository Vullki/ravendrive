# Third-party notices

RavenDrive is MIT licensed (see [LICENSE](LICENSE)). These bundled assets keep their own licenses:

| Asset | Location | License |
|---|---|---|
| Inter Display, by Rasmus Andersson. Copyright (c) 2016 The Inter Project Authors | `app/fonts/InterDisplay-*.woff2` | SIL Open Font License 1.1: [`app/fonts/OFL-InterDisplay.txt`](app/fonts/OFL-InterDisplay.txt) |
| JetBrains Mono, by JetBrains. Copyright 2020 The JetBrains Mono Project Authors | `app/fonts/JetBrainsMono-*.woff2` | SIL Open Font License 1.1: [`app/fonts/OFL-JetBrainsMono.txt`](app/fonts/OFL-JetBrainsMono.txt) |

**Not included in the installer or the Microsoft Store package:** the **Satoshi** font by Indian Type Foundry. It is a Fontshare "Closed Source" font under the ITF Free Font License, which does not allow redistribution. The build script refuses to finish if a Satoshi file ends up in the bundle, and headlines use Inter Display instead.

## The installer and the Microsoft Store package

The Windows builds (`RavenDrive-<version>-Setup.exe` and the MSIX) carry their own Python runtime and libraries, so nobody needs Python installed. These are included, each under its own license. Exact versions are in `shell/requirements-lock.txt`.

| Component | License |
|---|---|
| Python 3.14 runtime | PSF License 2.0 |
| PyInstaller bootloader | GPL 2.0 with the PyInstaller bootloader exception (allows distributing the bundled app under any license) |
| pywebview, bottle, proxy_tools | BSD 3-Clause, MIT, MIT |
| pythonnet, clr_loader | MIT |
| Microsoft WebView2 SDK (`Microsoft.Web.WebView2.*.dll`, shipped inside pywebview) | Microsoft WebView2 SDK license (BSD-style) |
| cffi, pycparser | MIT-0, BSD 3-Clause |
| typing_extensions | PSF 2.0 |

## Running from source

Python dependencies are installed separately with pip (not part of this repository). They are listed in `shell/requirements-lock.txt` and keep their own licenses.
