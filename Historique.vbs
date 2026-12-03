' Ouvre l'historique RL sans lancer le jeu.
Set sh = CreateObject("WScript.Shell")
Set fso = CreateObject("Scripting.FileSystemObject")
dossier = fso.GetParentFolderName(WScript.ScriptFullName)
electron = dossier & "\node_modules\electron\dist\electron.exe"

If fso.FileExists(electron) Then
  sh.CurrentDirectory = dossier
  sh.Run """" & electron & """ . --history", 1, False
Else
  MsgBox "Lance d'abord Lancer.bat une fois pour installer l'overlay.", 48, "Historique RL"
End If
