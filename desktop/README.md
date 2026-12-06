# Lumen · Windows desktop client

A working Windows OpenVPN client: the Lumen interface in an Electron shell, driving a **bundled OpenVPN 2.7.10 engine** and management channel. It imports `.ovpn` profiles, starts a real tunnel, shows real state/log/byte counters, and stays in the notification area. An installed OpenVPN is still used as a fallback when present.

## Requirements

- Windows 10 or Windows 11. Mica requires Windows 11; Windows 10 falls back to a flat `#F3F3F3/#202020` window.
- Administrator permission for the process. Creating the TUN/TAP adapter and changing routes/DNS requires elevation; the packaged EXEs request it through their manifest (`requireAdministrator`).
- A `.ovpn` profile with its certificate/key material.
- No separate OpenVPN installation is required: `openvpn.exe`, `tapctl.exe` and the TAP/DCO driver packages ship inside `resources/openvpn`.

## Run

| Launcher | Use |
|---|---|
| `Lumen 1.7.4 Portable.exe` | Single-file portable build. Run it directly; it requests elevation. |
| `desktop\electron\electron.exe desktop\app` | Development launch from source. |

If a normal development launch cannot create the adapter, the app shows **需要管理员权限** with **以管理员身份重启**.

## First use

1. Click **从 OpenVPN 迁移** to copy existing `.ovpn` files from OpenVPN's config folders, or **导入 .ovpn**.
2. Pick a profile on the **服务器** page. The app copies it to `%APPDATA%\Lumen\profiles`; the original file is not modified. Sibling certificate/key files (`.crt`, `.key`, `.pem`, `.p12`, `.ta`, `.tls`, `.txt`, `.conf`) are copied too, so relative references keep working.
3. Click the big power button. The engine runs the bundled `openvpn.exe` with a local management channel; the UI shows the real `CONNECTING → CONNECTED` states.
4. Connect once with **记住凭据** if the profile asks for a username/password. Credentials are encrypted with Windows DPAPI and stored in `%APPDATA%\Lumen\credentials.json`; they are never written to logs.

The header profile switcher, favorites, default profile, recent list, server search, multi-select and context menu all work on real profiles. Latency is measured with ICMP (`ping`) when a profile is loaded; if the server blocks ICMP the latency column shows `—`.

## Security and protocol features

- **Kill Switch** — route-based lockdown. On enable, Lumen snapshots the physical default routes, adds a `/32` host route to the VPN server through the physical gateway, removes the physical default routes, and watches every 4 seconds so non-VPN default routes cannot return. The snapshot is stored in `%APPDATA%\Lumen\killswitch.json`. Turning the switch off restores the routes and then verifies the live route table. If verification fails, the snapshot and marker are kept, and the home banner and tray keep showing a blocking warning with a retry action. An unclean exit leaves the marker and the next launch restores the routes before doing anything else. If some default route cannot be removed, Lumen restores the original state and reports failure instead of claiming the switch is active.
- **Split tunnel** — passes `--route-nopull` and `--pull-filter ignore dhcp-option`, so pushed routes (including `redirect-gateway`) and pushed DNS settings are ignored. Only the VPN internal subnet/host routes remain.
- **DNS leak protection** — `--block-outside-dns` is always on.
- **IPv4-only** — `--block-ipv6` is always on.
- **Optimal defaults** — DNS leak protection, IPv6 blocking and auto-reconnect are not exposed as toggles because the safer setting is always the better choice. Only real trade-offs stay configurable: Kill Switch, split tunnel, forced UDP 53 and the protocol details.
- **2FA / CRV1** — the engine uses `--auth-retry interact` and `--management-query-passwords`; when the server issues a `CRV1:R,E:...` challenge, Lumen shows a verification-code dialog and replies with OpenVPN's `CRV1::stateId::response` password form. Retries and changed challenge state are handled; the dialog can be dismissed to cancel the connection.
- **Protocol parameters** — transport (UDP/TCP), port, cipher, TLS minimum and compression are editable in Settings. Changes are applied to a derived runtime config next to the profile, so relative certificate paths keep working; the original `.ovpn` is never modified. Changes apply on the next connection.
- **Runtime repair** — **修复/重新安装** buttons run the bundled `pnputil` driver packages, `tapctl` adapter checks/creation, and optionally restart `OpenVPNService`. The result and every command are written to the log.
- **Simple mode** — on by default. Only connect, servers and logs are shown; the sidebar **高级** button reveals Settings and the advanced features above. Switching back hides them again without changing the engine or security layer.
- **UDP 53 focus** — the advanced protocol card has **强制 UDP 53**, which rewrites the runtime config to UDP/53 without touching the original `.ovpn`. The connect page shows the effective transport/port. There is no reconnect cooldown; 12/30-second connection hints explain a missing server response or a stalled handshake.

## Windows behaviour

- Native Win11 caption buttons via Electron `titleBarOverlay`; 46×32 hit area, close hover is handled by Windows.
- Mica window material on Windows 11; solid fallback on Windows 10.
- Tray icon changes colour by state. Left click opens the window; connect/disconnect are in the tray context menu (a setting can restore left-click toggling).
- Close button hides to tray. The first close explains this; subsequent closes go straight to tray. Exit from the tray menu.
- Single instance: a second launch focuses the existing window.
- Native notifications for connect/disconnect/errors (respects the **连接状态通知** setting; falls back to an in-app toast if the OS cannot show one).
- Theme follows Windows or is overridden in Settings; high-contrast and 200% DPI are handled by the OS + layout.
- Autostart and “start connected” are stored in `settings.json`; autostart launches hidden with `--hidden`. The Run entry is per-user and does not elevate, so it is best-effort. Use the elevated EXE if your machine needs elevation to create adapters.
- When Kill Switch is on, disconnecting intentionally keeps unencrypted traffic blocked. Turn the switch off or exit Lumen to restore the route table.

## Known limits

- **Kill Switch is route-based, not WFP.** It removes physical default routes and blocks non-VPN defaults, so it covers ordinary leak paths; it is not a full WFP/no-network-on-failure policy. A crash leaves the machine fail-closed until Lumen is launched again (or the marker is removed and routes restored manually). If the physical network changes while it is on (for example Wi-Fi to Ethernet), toggle Kill Switch off and on so the VPN server host route is rebuilt on the new interface.
- **Split tunnel is not per-application routing.** It ignores server-pushed routes; it does not decide which apps use the tunnel via an interface binding policy.
- **2FA requires server support.** The client implements CRV1 challenge/response, but this cannot be live-tested against a server that does not issue a challenge.
- **DNS leak protection and IPv6 blocking are applied when the tunnel starts.** They are always on, so an already-connected tunnel uses whatever the current session started with.
- **Automatic driver install** depends on Windows driver signing and the bundled `pnputil`/`tapctl` versions; restricted machines may still require a manual reinstall.
- The app is **not code-signed**. Windows SmartScreen may warn on first launch.
- Running a Chromium UI elevated is a security trade-off. For daily use, keep profile files trusted and close the app when not needed.
- No claim of “zero logs”: engine logs and profile files remain under `%APPDATA%\Lumen`.

## Data

| Path | Contents |
|---|---|
| `%APPDATA%\Lumen\profiles` | Copied `.ovpn` files and short-lived runtime configs |
| `%APPDATA%\Lumen\settings.json` | Theme, notifications, autostart, default profile, security toggles, window size |
| `%APPDATA%\Lumen\credentials.json` | DPAPI-encrypted credentials |
| `%APPDATA%\Lumen\logs` | OpenVPN engine logs |
| `%APPDATA%\Lumen\killswitch.json` | Route snapshot marker used to recover after an unclean exit |
| `%APPDATA%\Lumen\chromium` | Electron/Chromium profile (local UI preferences) |

Deleting `%APPDATA%\Lumen` resets the client completely. It does not uninstall drivers, remove the route snapshot without restoring routes, or touch the original configs in Program Files. Disable Kill Switch before deleting the folder.

## Build / package

Refresh the renderer after editing the UI:

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File .\desktop\build.ps1
```

Rebuild the two EXEs (Node.js LTS + electron-builder are only build-time tools; the shipped app needs neither):

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File .\desktop\package.ps1
```

Artifacts:

```text
desktop/release/Lumen 1.7.4 Portable.exe   单文件便携版（唯一发布形态）
```

The packaging config is in `app/package.json`; it uses the local `desktop/electron` runtime as `electronDist` and sets `requestedExecutionLevel` to `requireAdministrator` so OpenVPN can create the adapter without a separate engine prompt.

## Architecture

```text
Electron main (main.js)
  ├─ profile scan/import + DPAPI credentials + settings
  ├─ tray / notifications / single instance / Mica / title bar overlay
  ├─ engine.js
  │    └─ bundled openvpn.exe --config … --management 127.0.0.1:7505
  │         ├─ state / bytecount / log / password + CRV1 challenge prompts
  │         └─ DCO or TAP-Windows adapter, routes, DNS
  ├─ killswitch.js
  │    └─ default-route snapshot / host route / watcher / startup restore
  └─ preload.js → renderer (the Lumen UI)
```

The UI is the design prototype from `../prototype/index.html`; `app.js` switches to native mode when `window.lumenNative` exists. When opened directly in a browser it is still the local state-machine demo.
