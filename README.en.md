# Lumen

Lumen is an OpenVPN client for Windows and Android. Profiles and logs are kept locally.

## Downloads

| Edition | Download |
| --- | --- |
| Windows Electron, stable | [Lumen 1.7.5 Portable](https://github.com/lhbssu/Lumen/releases/tag/v1.7.5) |
| Windows WPF, preview | [Lumen WPF Preview](https://github.com/lhbssu/Lumen/releases/tag/windows-wpf-preview-1) |
| Android, test build | [Lumen Android 1.2.0](https://github.com/lhbssu/Lumen/releases/tag/android-v1.2.0-test) |

## Windows WPF preview

1. Download and fully extract `Lumen-WPF-Preview-win-x64.zip` on Windows 10 or 11 x64.
2. Double-click `Start Lumen.vbs`. If .NET Framework 4.8 or later is missing, the bilingual prompt can open Microsoft's official download page. Run the launcher again after installation.
3. Open **Settings → Language → English**. The window and tray menu update immediately, and Lumen remembers the selection.
4. Import an `.ovpn` file, select its profile, and click **Connect**. Use **View session log** to examine connection errors.

The WPF preview supports basic OpenVPN connections. Interactive authentication, Kill Switch, and recovery after unexpected shutdowns are currently available through the stable Windows edition. OpenVPN engine messages are shown as supplied by the engine. The preview is unsigned and may trigger a Windows SmartScreen warning. The release includes a SHA-256 checksum for the ZIP.

### Build the WPF preview

Run the following from the repository root on Windows x64 with .NET Framework 4.8 installed.

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File .\tools\build-native.ps1
```

The build produces `dist/Lumen-WPF-Preview-win-x64.zip` and `dist/Lumen-WPF-Preview-SHA256.txt`.

## Other editions

The stable Windows edition includes the OpenVPN engine, TAP/DCO support, credentials stored with Windows DPAPI, and a route-based Kill Switch. See the [Windows documentation](desktop/README.md). Android uses `VpnService` and does not require root. See the [Android documentation](android/README.md).

Lumen's own code is [MIT licensed](LICENSE). Bundled components use their respective licenses.
