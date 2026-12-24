' Lance l'overlay puis Rocket League (Epic Games ou Steam), sans fenetre noire.
' Epic par defaut ; Steam si le jeu n'est pas dans le dossier Epic mais qu'une bibliotheque Steam l'a.
' Si le jeu ne se lance pas : mets ici le lien de ton raccourci du jeu
' (clic droit sur le raccourci > Proprietes > URL).
JEU = "com.epicgames.launcher://apps/Sugar?action=launch&silent=true"

Set sh = CreateObject("WScript.Shell")
Set fso = CreateObject("Scripting.FileSystemObject")
dossier = fso.GetParentFolderName(WScript.ScriptFullName)
electron = dossier & "\node_modules\electron\dist\electron.exe"
koffi = dossier & "\node_modules\koffi\package.json"

' Steam : manifeste de Rocket League (appid 252950) dans la bibliotheque principale ou une autre listee
epic = "C:\Program Files\Epic Games\rocketleague\Binaries\Win64\RocketLeague.exe"
steamApps = sh.ExpandEnvironmentStrings("%ProgramFiles(x86)%") & "\Steam\steamapps"
If Not fso.FileExists(epic) Then
  steam = fso.FileExists(steamApps & "\appmanifest_252950.acf")
  If Not steam And fso.FileExists(steamApps & "\libraryfolders.vdf") Then
    txt = fso.OpenTextFile(steamApps & "\libraryfolders.vdf", 1).ReadAll
    Set re = New RegExp
    re.Global = True
    re.Pattern = """path""\s+""([^""]+)"""
    For Each m In re.Execute(txt)
      If fso.FileExists(Replace(m.SubMatches(0), "\\", "\") & "\steamapps\appmanifest_252950.acf") Then steam = True
    Next
  End If
  If steam Then JEU = "steam://rungameid/252950"
End If

' Version installee (installeur) en priorite, sinon celle du dossier
installe = sh.ExpandEnvironmentStrings("%LOCALAPPDATA%") & "\Programs\RL Overlay\RL Overlay.exe"
If fso.FileExists(installe) Then
  sh.Run """" & installe & """", 0, False
ElseIf fso.FileExists(electron) And fso.FileExists(koffi) Then
  sh.CurrentDirectory = dossier
  sh.Run """" & electron & """ .", 0, False
Else
  ' installation (visible) puis l'overlay demarre
  sh.Run """" & dossier & "\Lancer.bat""", 1, True
End If

' Ne relance pas le jeu s'il tourne deja
Set wmi = GetObject("winmgmts:\\.\root\cimv2")
Set procs = wmi.ExecQuery("SELECT ProcessId FROM Win32_Process WHERE Name = 'RocketLeague.exe'")
If procs.Count = 0 Then sh.Run JEU, 1, False
