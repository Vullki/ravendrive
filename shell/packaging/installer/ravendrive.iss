; RavenDrive installer for GitHub Releases (Inno Setup 6). Built by shell\packaging\build.ps1:
;   ISCC /DAppVersion=0.4.0 /DAppShown="0.4.0 beta" /DAppFile=0.4.0-beta /DSourceDir=<dist\RavenDrive> /DOutDir=<out> ravendrive.iss
; AppVersion is the numeric version; AppShown is what people read; AppFile goes into the installer's file name.
; Per-user install, no admin prompt. Uninstalling keeps the person's data: the folder
; .ravendrive in their user folder holds their scans, history and driver backups.

#ifndef AppVersion
  #define AppVersion "0.0.0"
#endif
#ifndef AppShown
  #define AppShown AppVersion
#endif
#ifndef AppFile
  #define AppFile AppVersion
#endif
#ifndef SourceDir
  #define SourceDir "..\dist\RavenDrive"
#endif
#ifndef OutDir
  #define OutDir "..\out"
#endif

[Setup]
; Never change AppId: Windows uses it to recognise upgrades.
AppId={{395AFA03-839A-4254-B9BA-D2CEDC56FAEB}
AppName=RavenDrive
AppVersion={#AppVersion}
AppVerName=RavenDrive {#AppShown}
AppPublisher=VULLKI
AppPublisherURL=https://vullki.com
AppCopyright=Copyright (c) 2026 VULLKI
VersionInfoVersion={#AppVersion}
DefaultDirName={autopf}\RavenDrive
DisableProgramGroupPage=yes
PrivilegesRequired=lowest
PrivilegesRequiredOverridesAllowed=dialog
ArchitecturesAllowed=x64compatible
ArchitecturesInstallIn64BitMode=x64compatible
MinVersion=10.0.19041
OutputDir={#OutDir}
OutputBaseFilename=RavenDrive-{#AppFile}-Setup
SetupIconFile=..\icon\ravendrive.ico
UninstallDisplayIcon={app}\RavenDrive.exe
UninstallDisplayName=RavenDrive
LicenseFile=..\..\..\LICENSE
WizardStyle=modern
Compression=lzma2/max
SolidCompression=yes
CloseApplications=yes

[Languages]
Name: "english"; MessagesFile: "compiler:Default.isl"

[Tasks]
Name: "desktopicon"; Description: "{cm:CreateDesktopIcon}"; GroupDescription: "{cm:AdditionalIcons}"; Flags: unchecked

[InstallDelete]
; An upgrade replaces the whole bundle, so no file from an older version lingers.
Type: filesandordirs; Name: "{app}\_internal"

[Files]
Source: "{#SourceDir}\*"; DestDir: "{app}"; Flags: recursesubdirs createallsubdirs ignoreversion

[Icons]
; The AppUserModelID matches APP_ID in shell\main.py, so the window groups under this shortcut.
Name: "{autoprograms}\RavenDrive"; Filename: "{app}\RavenDrive.exe"; AppUserModelID: "VULLKI.RavenDrive"; Comment: "Scan, update and fix the drivers on this PC"
Name: "{autodesktop}\RavenDrive"; Filename: "{app}\RavenDrive.exe"; AppUserModelID: "VULLKI.RavenDrive"; Tasks: desktopicon

[Run]
Filename: "{app}\RavenDrive.exe"; Description: "{cm:LaunchProgram,RavenDrive}"; Flags: nowait postinstall skipifsilent
