<div align="center">
  <img src="src/Assets/lumen-1024.png" width="96" height="96" alt="Lumen">
  <h1>Lumen</h1>
  <p><strong>克制的 OpenVPN 客户端 · Windows 与 Android</strong><br>
  真实引擎、真实状态，不伪装连接，不依赖云端。</p>

  <p>
    <img alt="Windows" src="https://img.shields.io/badge/Windows%2010%20%7C%2011-1.7.5-0A6CFF">
    <img alt="Android" src="https://img.shields.io/badge/Android-1.2.0%20test-3DDC84">
    <img alt="OpenVPN" src="https://img.shields.io/badge/OpenVPN-2.7%20%2F%202.x-EA7E20">
    <img alt="License" src="https://img.shields.io/badge/license-MIT%20%2B%20GPLv2-2EA043">
  </p>
</div>

## 简介

[English README](README.en.md)

Lumen 是一个 OpenVPN 客户端，提供以下版本。

- **Windows 桌面版**：Electron 界面 + 内置 OpenVPN 2.7.10，支持 TAP/DCO、托盘、Kill Switch 与运行环境修复。
- **Android 版**：原生界面 + Android `VpnService` + ics-openvpn（OpenVPN 2.x），无需 Root。
- **Windows WPF 预览版**：轻量原生窗口，提供深浅主题、macOS 风格连接区和托盘菜单，支持导入 `.ovpn` 和基础连接。预览版目前缺少交互式认证、Kill Switch 和异常恢复。

两端共享同一套设计语言和配置习惯：导入 `.ovpn`、选择节点、连接、看日志。连接状态、字节数和错误均来自真实引擎；没有演示数据，也没有“零日志”“无条件解锁”之类的承诺。

![连接页](docs/screenshot-connect.png)

![设置页](docs/screenshot-settings.png)

<p align="center">
  <img src="docs/android-connect.png" width="320" alt="Lumen Android 连接页">
  <img src="docs/android-settings.png" width="320" alt="Lumen Android 设置页">
</p>

## 功能

### Windows

- 导入 `.ovpn`、从 OpenVPN 目录迁移、收藏 / 最近 / 默认节点、搜索与多选。
- 内置 OpenVPN 引擎与 management 通道；显示真实状态、本机 IP、速率、流量和引擎日志。
- 用户名 / 密码使用 Windows DPAPI 加密保存，不写入日志。
- 支持 OpenVPN CRV1 二次验证挑战。
- Kill Switch：路由层锁定，快照并移除物理默认路由，为服务器保留 `/32` 主机路由。
- 分流隧道、DNS 防泄漏、阻止 IPv6、传输 / 端口 / 加密 / TLS / 压缩覆盖。
- 内置 `pnputil`、`tapctl` 与 `OpenVPNService` 重启，用于修复适配器与驱动。
- 简洁模式：默认只显示连接、服务器、日志；需要时进入设置与高级功能。
- 强制 UDP 53、断开后立即重连、12 / 30 秒连接提示。
- 托盘状态与通知；单击托盘图标默认只打开窗口，连接 / 断开使用托盘右键菜单（可在设置中改回单击切换）。
- Mica、原生标题栏、开机启动与启动即连。

### Android

- 连接、服务器、日志、设置四个标签；高级选项统一放在设置页的“高级模式”开关后面。
- 默认深色主题；设置中可选择跟随系统、浅色或深色。
- 导入单文件 `.ovpn`，支持内嵌 `ca`、`cert`、`key`、`tls-auth` / `tls-crypt`。
- 强制 UDP 53、分流隧道、服务器 / 端口 / 协议编辑、用户名密码。
- 真实状态、时长、实时上下行速率、累计流量；过滤引擎重复包与配置转储日志。
- 默认 DNS 防泄漏、阻止未分配地址族、断线自动重连。
- 拒绝含脚本、插件、外部 `include`、管理通道等危险指令的配置。
- 不申请应用列表与共享存储权限，关闭允许备份。
- 兼容 Android 系统“始终开启 VPN / 屏蔽未使用 VPN 的连接”。

## 下载

| 平台 | 版本 | 说明 |
|---|---|---|
| Windows | [Lumen 1.7.5](https://github.com/lhbssu/Lumen/releases/tag/v1.7.5) | 单文件便携版，免安装 |
| Android | [Lumen Android 1.2.0（测试版）](https://github.com/lhbssu/Lumen/releases/tag/android-v1.2.0-test) | APK，调试签名，Pre-release |

Windows 提供 `Lumen 1.7.5 Portable.exe`，附 `sbom.json` 与 `SHA256SUMS.txt`。Android 提供 `Lumen-Android-1.2.0-test.apk` 与 `Lumen-Android-SHA256.txt`。

> 两个客户端均未使用商业代码签名。Windows SmartScreen 可能拦截；Android 需允许安装未知来源应用。请只从本仓库 Releases 下载，并核对 SHA256。

### Windows WPF 预览版

适用于 Windows 10 / 11 x64，使用 .NET Framework 4.8 或更新版本（如 4.8.1）。完整解压 `Lumen-WPF-Preview-win-x64.zip`，双击 `Start Lumen.vbs`。启动器会检查所需的 .NET Framework，缺少时会弹出中文提示，并可打开微软官方下载页面。该提示由 `Start Lumen.vbs` 提供。安装完成后，重新运行启动器即可。详见 [WPF 预览说明](desktop/NATIVE-WPF-PREVIEW.md)。

打开右上角「设置」，在「语言」中选择「简体中文」或「English」。主界面与托盘菜单会立即切换，选择会保留到下次启动。 In the WPF preview, go to **Settings → Language → English**.

[在 GitHub Releases 下载 WPF 预览版](https://github.com/lhbssu/Lumen/releases/tag/windows-wpf-preview-1)。

## 快速开始

### Windows

1. 下载并运行 `Lumen 1.7.5 Portable.exe`，接受 UAC。
2. 首次打开可“从 OpenVPN 迁移”或“导入 .ovpn”。
3. 选择节点，点中央电源连接。
4. 服务器不支持 UDP 53 时，不要开启“强制 UDP 53”。

配置与凭据保存在 `%APPDATA%\Lumen`；删除该目录可重置客户端，不影响原始 `.ovpn`。

### Android

1. 安装 `Lumen-Android-1.2.0-test.apk`。
2. 打开“服务器 → 导入 .ovpn 配置”。
3. 点“连接”，在系统弹窗中允许 VPN。
4. 如需强制 UDP 53、分流或协议编辑，进入“设置 → 高级模式”。

已在 Android 15 模拟器上验证：VPN 授权、真实 UDP 53 连接、Chrome 经隧道访问网页、实时速率、断开清理。

## 构建

### Windows

需要 Node.js LTS。Electron 运行时已放在 `desktop/electron`。

```powershell
# 重新生成 UI
powershell -NoProfile -ExecutionPolicy Bypass -File .\desktop\build.ps1

# 测试与检查
cd desktop\app
npm test
npm run check

# 打包便携版
cd ..\..
powershell -NoProfile -ExecutionPolicy Bypass -File .\desktop\package.ps1
```

产物：`desktop/release/Lumen 1.7.5 Portable.exe`。

### Windows WPF 预览版

在已安装 .NET Framework 4.8 的 Windows x64 上，从仓库根目录运行：

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File .\tools\build-native.ps1
```

发布包为 `dist/Lumen-WPF-Preview-win-x64.zip`，其 SHA-256 校验文件位于 `dist/Lumen-WPF-Preview-SHA256.txt`。

### Android

需要 JDK 17、Android SDK 37、NDK 30.0.14904198、CMake 4.0.2、Python 3、SWIG 4 与 Ninja。完整说明见 [`android/README.md`](android/README.md)。

```powershell
powershell -File android/ics-openvpn/build-lumen.ps1
```

产物：`android/release/Lumen-Android-1.2.0-test.apk`。脚本会同步到 ASCII 临时目录构建，规避 AGP 对中文路径的兼容问题。

## 项目结构

```text
desktop/            Windows Electron 客户端（主进程、预加载、渲染层、引擎）
prototype/          单文件 UI 原型与设计规范
android/            Android 客户端说明
  ics-openvpn/      Android 工程与 ics-openvpn / OpenVPN / OpenSSL 源码
docs/               README 截图、安全与测试说明
src/                Windows WPF 预览版源码
tools/              WPF 构建与启动器、图标辅助脚本
```

## 安全模型与边界

- **Kill Switch 是路由层实现，不是 WFP。** 它覆盖常见默认路由泄漏路径，但不等价于完整主机防火墙。Windows 崩溃后会保持断网，直到再次启动 Lumen 或手动恢复。
- **Android 的 Kill Switch 由系统承担。** 请在系统 VPN 设置中启用“始终开启 VPN / 屏蔽未使用 VPN 的连接”，应用不自行改路由。
- **分流隧道不是按应用分流。** 它忽略服务器推送的路由和 DNS，而不是为每个进程选择出口。
- **DNS 防泄漏与阻止 IPv6 默认开启**，在 Windows 上通过 OpenVPN 参数实现。
- **没有“零日志”承诺。** 引擎日志、配置与凭据保存在本机；分享日志前请自行检查。
- **二次验证需要服务器支持。** 客户端实现 CRV1 挑战应答，但没有挑战服务器的环境无法端到端验证。
- **Android 暂不支持**外部 PKCS#12、Android 系统证书库与 OpenVPN 3 引擎，只支持证书/私钥内嵌的单文件配置。
- **UDP 53 取决于服务器与网络。** 服务器必须监听 UDP 53；运营商、防火墙或服务端限速仍可能导致握手缓慢或失败。
- **两个客户端均未签名发布**，应用商店与 SmartScreen 可能提示风险。

## 测试

- Windows：`npm test` 覆盖配置安全扫描、状态校验、凭据、路由锁定与 Kill Switch 恢复等 34 项测试。
- Android：JVM 测试覆盖配置解析、危险指令拦截、传输参数校验；已在 Android 15 模拟器完成真实连接与网页访问。
- 模拟器测试不代表所有真机。Android 后台保活、厂商省电策略与系统“始终开启 VPN”组合仍需在目标手机上验证。

## 许可

Windows 桌面版与 Lumen 自有代码使用 [MIT License](LICENSE)。

Android 版基于 [ics-openvpn](https://github.com/schwabe/ics-openvpn) 0.7.69，遵循 GPLv2 及上游附加条款；完整对应源码在 `android/ics-openvpn`。上游声明的附加条款仅允许通过 Google Play 分发；自行分发 APK 时请遵守 GPLv2 并提供完整源代码。

内置 OpenVPN、OpenSSL 等组件遵循各自许可证，详见 `desktop/app/resources/openvpn/license.txt` 与 `android/ics-openvpn/doc/LICENSE.txt`。
