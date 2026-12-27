; Fireblood Windows x64 Installer (Inno Setup 6)
; Compile with: iscc /DAppVersion=0.1.8 /DStageDir=..\..\dist\win /DOutDir=..\..\dist\release fireblood.iss

#ifndef AppVersion
  #define AppVersion "0.1.8"
#endif
#ifndef StageDir
  #define StageDir "..\..\dist\win"
#endif
#ifndef OutDir
  #define OutDir "..\..\dist\release"
#endif

[Setup]
AppId={{8E74A2D1-6E4A-4B9E-9A3B-5C1F7E2A9D04}
AppName=Fireblood
AppVersion={#AppVersion}
AppVerName=Fireblood {#AppVersion}
AppPublisher=Fireblood
AppPublisherURL=https://github.com/cinderflaer/fireblood
AppSupportURL=https://github.com/cinderflaer/fireblood/issues
AppUpdatesURL=https://github.com/cinderflaer/fireblood/releases
DefaultDirName={autopf}\Fireblood
DefaultGroupName=Fireblood
AllowNoIcons=yes
LicenseFile=..\..\README.md
OutputDir={#OutDir}
OutputBaseFilename=Fireblood-{#AppVersion}-Setup-x64
SetupIconFile=..\..\assets\fireblood.ico
UninstallDisplayIcon={app}\fireblood.exe
UninstallDisplayName=Fireblood {#AppVersion}
ArchitecturesAllowed=x64compatible
ArchitecturesInstallIn64BitMode=x64compatible
Compression=lzma2/max
SolidCompression=yes
WizardStyle=modern
PrivilegesRequired=lowest
PrivilegesRequiredOverridesAllowed=dialog
ChangesAssociations=yes

[Languages]
Name: "english"; MessagesFile: "compiler:Default.isl"

[Tasks]
Name: "desktopicon"; Description: "{cm:CreateDesktopIcon}"; GroupDescription: "{cm:AdditionalIcons}"
Name: "defaultbrowser"; Description: "Register Fireblood as a Windows web browser"; GroupDescription: "System Integration"

[Files]
Source: "{#StageDir}\fireblood.exe"; DestDir: "{app}"; Flags: ignoreversion
Source: "{#StageDir}\fireblood-mcp.exe"; DestDir: "{app}"; Flags: ignoreversion
Source: "{#StageDir}\assets\*"; DestDir: "{app}\assets"; Flags: ignoreversion recursesubdirs createallsubdirs
Source: "{#StageDir}\runtime\*"; DestDir: "{app}\runtime"; Flags: ignoreversion recursesubdirs createallsubdirs

[Icons]
Name: "{group}\Fireblood"; Filename: "{app}\fireblood.exe"; IconFilename: "{app}\assets\fireblood.ico"
Name: "{group}\Uninstall Fireblood"; Filename: "{uninstallexe}"
Name: "{autodesktop}\Fireblood"; Filename: "{app}\fireblood.exe"; IconFilename: "{app}\assets\fireblood.ico"; Tasks: desktopicon

[Registry]
; Register Fireblood in Windows Settings -> Default Apps (per-user or machine via HKA)
Root: HKA; Subkey: "Software\RegisteredApplications"; ValueType: string; ValueName: "Fireblood"; ValueData: "Software\Clients\StartMenuInternet\Fireblood\Capabilities"; Flags: uninsdeletevalue; Tasks: defaultbrowser
Root: HKA; Subkey: "Software\Clients\StartMenuInternet\Fireblood"; ValueType: string; ValueName: ""; ValueData: "Fireblood"; Flags: uninsdeletekey; Tasks: defaultbrowser
Root: HKA; Subkey: "Software\Clients\StartMenuInternet\Fireblood\DefaultIcon"; ValueType: string; ValueName: ""; ValueData: "{app}\assets\fireblood.ico,0"; Tasks: defaultbrowser
Root: HKA; Subkey: "Software\Clients\StartMenuInternet\Fireblood\shell\open\command"; ValueType: string; ValueName: ""; ValueData: """{app}\fireblood.exe"" ""%1"""; Tasks: defaultbrowser
Root: HKA; Subkey: "Software\Clients\StartMenuInternet\Fireblood\Capabilities"; ValueType: string; ValueName: "ApplicationName"; ValueData: "Fireblood"; Tasks: defaultbrowser
Root: HKA; Subkey: "Software\Clients\StartMenuInternet\Fireblood\Capabilities"; ValueType: string; ValueName: "ApplicationDescription"; ValueData: "Low-RAM Pure-Blood browser runtime with working-set compression"; Tasks: defaultbrowser
Root: HKA; Subkey: "Software\Clients\StartMenuInternet\Fireblood\Capabilities"; ValueType: string; ValueName: "ApplicationIcon"; ValueData: "{app}\assets\fireblood.ico,0"; Tasks: defaultbrowser
Root: HKA; Subkey: "Software\Clients\StartMenuInternet\Fireblood\Capabilities\URLAssociations"; ValueType: string; ValueName: "http"; ValueData: "FirebloodURL"; Tasks: defaultbrowser
Root: HKA; Subkey: "Software\Clients\StartMenuInternet\Fireblood\Capabilities\URLAssociations"; ValueType: string; ValueName: "https"; ValueData: "FirebloodURL"; Tasks: defaultbrowser
Root: HKA; Subkey: "Software\Clients\StartMenuInternet\Fireblood\Capabilities\FileAssociations"; ValueType: string; ValueName: ".htm"; ValueData: "FirebloodHTML"; Tasks: defaultbrowser
Root: HKA; Subkey: "Software\Clients\StartMenuInternet\Fireblood\Capabilities\FileAssociations"; ValueType: string; ValueName: ".html"; ValueData: "FirebloodHTML"; Tasks: defaultbrowser
Root: HKA; Subkey: "Software\Clients\StartMenuInternet\Fireblood\Capabilities\FileAssociations"; ValueType: string; ValueName: ".xhtml"; ValueData: "FirebloodHTML"; Tasks: defaultbrowser
Root: HKA; Subkey: "Software\Classes\FirebloodURL"; ValueType: string; ValueName: ""; ValueData: "Fireblood URL"; Flags: uninsdeletekey; Tasks: defaultbrowser
Root: HKA; Subkey: "Software\Classes\FirebloodURL"; ValueType: string; ValueName: "URL Protocol"; ValueData: ""; Tasks: defaultbrowser
Root: HKA; Subkey: "Software\Classes\FirebloodURL\DefaultIcon"; ValueType: string; ValueName: ""; ValueData: "{app}\assets\fireblood.ico,0"; Tasks: defaultbrowser
Root: HKA; Subkey: "Software\Classes\FirebloodURL\shell\open\command"; ValueType: string; ValueName: ""; ValueData: """{app}\fireblood.exe"" ""%1"""; Tasks: defaultbrowser
Root: HKA; Subkey: "Software\Classes\FirebloodHTML"; ValueType: string; ValueName: ""; ValueData: "Fireblood HTML Document"; Flags: uninsdeletekey; Tasks: defaultbrowser
Root: HKA; Subkey: "Software\Classes\FirebloodHTML\DefaultIcon"; ValueType: string; ValueName: ""; ValueData: "{app}\assets\fireblood.ico,0"; Tasks: defaultbrowser
Root: HKA; Subkey: "Software\Classes\FirebloodHTML\shell\open\command"; ValueType: string; ValueName: ""; ValueData: """{app}\fireblood.exe"" ""%1"""; Tasks: defaultbrowser

[Run]
Filename: "{app}\fireblood.exe"; Description: "{cm:LaunchProgram,Fireblood}"; Flags: nowait postinstall skipifsilent
