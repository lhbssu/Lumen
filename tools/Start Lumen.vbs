Option Explicit

Const MinimumFrameworkRelease = 528040
Const FrameworkReleaseKey = "HKLM\SOFTWARE\Microsoft\NET Framework Setup\NDP\v4\Full\Release"
Const FrameworkDownload = "https://dotnet.microsoft.com/zh-cn/download/dotnet-framework/net48"

Dim shell, files, folder, executable, frameworkRelease
Set shell = CreateObject("WScript.Shell")
Set files = CreateObject("Scripting.FileSystemObject")
folder = files.GetParentFolderName(WScript.ScriptFullName)
executable = files.BuildPath(folder, "LumenVPN.exe")

On Error Resume Next
frameworkRelease = shell.RegRead(FrameworkReleaseKey)
On Error GoTo 0

If IsEmpty(frameworkRelease) Or frameworkRelease < MinimumFrameworkRelease Then
    If MsgBox("Lumen 需要 Microsoft .NET Framework 4.8 或更新版本。" & vbCrLf & _
        "是否打开微软官方下载页面？安装完成后，请重新打开 Lumen。" & vbCrLf & vbCrLf & _
        "Lumen requires Microsoft .NET Framework 4.8 or later." & vbCrLf & _
        "Open the official Microsoft download page? Restart Lumen after installing it.", _
        vbYesNo + vbExclamation + vbDefaultButton2, "Lumen VPN") = vbYes Then
        CreateObject("Shell.Application").ShellExecute FrameworkDownload
    End If
    WScript.Quit 1
End If

If Not files.FileExists(executable) Then
    MsgBox "找不到 LumenVPN.exe。请完整解压 ZIP，再运行 Start Lumen.vbs。", vbExclamation, "Lumen VPN"
    WScript.Quit 2
End If

shell.CurrentDirectory = folder
On Error Resume Next
shell.Run """" & executable & """", 1, False
If Err.Number <> 0 Then
    On Error GoTo 0
    MsgBox "无法启动 Lumen。请重新解压发布包后再试。", vbExclamation, "Lumen VPN"
    WScript.Quit 3
End If
