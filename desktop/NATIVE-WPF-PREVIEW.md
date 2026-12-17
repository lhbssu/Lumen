# Lumen WPF 原生预览

当前 `desktop/app` Electron 版仍是完整功能发布版。WPF 版本是并行原生界面预览，编译后输出到 `dist/wpf-preview/LumenVPN.exe`。

## 编译

在已安装 .NET Framework 4.8 的 64 位 Windows PowerShell 中运行：

```powershell
powershell -ExecutionPolicy Bypass -File tools/build-native.ps1
```

程序约 4 MB，首次点击“连接”时将内置 OpenVPN 运行目录解压到 `%LOCALAPPDATA%\LumenVPN\openvpn`。个人配置、设置和 Windows DPAPI 凭据继续使用 `%APPDATA%\LumenVPN`。

## 预览

完整解压 `dist/Lumen-WPF-Preview-win-x64.zip`，双击 `Start Lumen.vbs`。启动器会检查 .NET Framework 4.8 或更新版本，缺少时会弹出中文提示，并可以打开微软下载页面。可在本机用 `dist/wpf-preview/Start Lumen.vbs` 直接测试。首次运行无需管理员权限，连接 VPN 时所需权限取决于配置和驱动。`LumenVPN.exe` 的 `--demo` 与 `--shot <路径>` 是开发截图参数。

主窗口首帧时间同时写入 `%APPDATA%\LumenVPN\logs\lumen.log` 和 `%TEMP%\lumen-wpf-startup.csv`。冷启动测量前重启系统或清理 Standby List，热启动测量前退出程序。性能比较应在同一设备、相同 Defender 状态下各测至少十次，并报告中位数与 P95。

本开发机优化后连续五次使用普通参数启动，首帧耗时为 1691 ms、1696 ms、1699 ms、1692 ms 和 1686 ms，中位数为 1692 ms。计时从应用的托管入口到 WPF 的 `ContentRendered` 事件。此前约 2.18 秒的中位数来自截图模式，可作参考。重启系统后的冷启动仍待测量。

## 当前覆盖范围

在「设置 → 语言」中可切换简体中文或 English。主窗口及托盘菜单立即应用所选语言，下次启动会沿用该设置。

原生窗口复用现有 WPF 视觉资源、配置扫描、配置导入、主题、设置、托盘、OpenVPN 可执行文件定位与基础连接。危险脚本、插件、管理端口及外部组件指令会在启动引擎前被拒绝。此预览尚未移植 Electron 版的加密管理通道、交互式凭据流程、Kill Switch、引擎生命周期恢复、网络检测与流量统计。因此不应用于持有敏感流量或依赖 Kill Switch 的实际 VPN 会话。Electron 版本保持原路径可用。

## 下一阶段门槛

需先移植 Electron 的独立高权限引擎与具名管道认证、Kill Switch 启停和恢复、配置安全扫描回归测试、DPAPI 凭据提示、TUN/TAP 适配器安装、网络与连接恢复、单实例前台激活和托盘生命周期，再考虑用于发布。连接使用中的配置应先复制到受控运行目录，避免凭据或脚本提示直接交给 OpenVPN 控制台；需要口令的证书应在连接前明确提示。发布前还需验证提升权限流程、服务退出时恢复防火墙/路由状态、异常退出后的清理、现有 `%APPDATA%\LumenVPN` 配置兼容性、设置中托盘和通知开关，以及与 Electron 版连接状态和错误文案的一致性。
