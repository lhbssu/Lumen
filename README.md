<div align="center">
  <img src="src/Assets/lumen-1024.png" width="96" height="96" alt="Lumen">
  <h1>Lumen</h1>
  <p><strong>Windows 上更克制的 OpenVPN 客户端</strong><br>
  一个真正能替换 <code>openvpn-gui</code> 的桌面客户端：内置引擎、真实隧道、原生托盘与 Fluent 界面。</p>

  <p>
    <img alt="Platform" src="https://img.shields.io/badge/platform-Windows%2010%20%7C%2011-0A6CFF">
    <img alt="Electron" src="https://img.shields.io/badge/Electron-45-2B2E3A">
    <img alt="OpenVPN" src="https://img.shields.io/badge/OpenVPN-2.7.10-EA7E20">
    <img alt="License" src="https://img.shields.io/badge/license-MIT-2EA043">
  </p>
</div>

## 简介

Lumen 是一个面向 Windows 10 / 11 的 OpenVPN 桌面客户端。它把 OpenVPN 的配置、引擎、适配器和日志封装进一个安静、克制的原生风格界面里，目标是让日常连接不再需要打开 `openvpn-gui` 或手写命令行。

- **真实可用**：内置 OpenVPN 2.7.10、TAP/DCO 驱动与 `tapctl`，通过本地 management 通道驱动真实隧道。
- **不伪装状态**：`CONNECTING → CONNECTED`、字节数、日志、适配器错误都来自引擎，不是演示数据。
- **一套界面两种形态**：`prototype/` 是可独立打开的单文件 UI 原型，`desktop/` 是复用它视觉层的 Electron 客户端。
- **可审计的实现**：无遥测、无云依赖，配置、凭据和日志留在本机。

![连接页](docs/screenshot-connect.png)

![设置页](docs/screenshot-settings.png)

## 功能

| 模块 | 能力 |
|---|---|
| 配置 | 导入 `.ovpn`、从 OpenVPN 目录迁移、每份配置独立目录且只复制实际引用的附件、缺失附件报告、配置搜索/收藏/最近/默认节点 |
| 引擎 | 内置 `openvpn.exe`，本地 management 端口，`--management-hold` 与重试看门狗 |
| 状态 | 真实连接状态、本地 IP、上下行字节与速率、引擎日志、错误分类（认证/证书/适配器/网络/权限） |
| 凭据 | Windows DPAPI 加密保存用户名/密码，不写入日志 |
| 二次验证 | OpenVPN CRV1 动态挑战解析、验证码对话框、失败重试与取消 |
| Kill Switch | 路由级锁定：快照并移除物理默认路由、为服务器保留 `/32` 主机路由、4 秒看门狗、异常退出启动恢复 |
| 分流隧道 | `--route-nopull` + `--pull-filter ignore dhcp-option`，忽略服务器推送的路由和 DNS 设置 |
| DNS / IP | `--block-outside-dns` 与 `--block-ipv6`，下次连接生效 |
| 协议参数 | UDP/TCP、端口、加密算法、TLS 最低版本、压缩方式可编辑；只覆盖实际改动字段，保留多 remote 与 `<connection>` 块；写入旁路运行配置，原 `.ovpn` 不变 |
| 运行环境 | 内置 `pnputil` 驱动安装、`tapctl` 适配器检查/创建、`OpenVPNService` 重启 |
| Windows 集成 | Mica、原生 caption overlay、托盘状态色、原生通知、单实例、关闭到托盘、开机启动、启动即连 |
| 界面 | 860 / 1000 / 1400 三档宽度，浅色/深色/高对比度，键盘可达与焦点环 |

默认开启 **简洁模式**：侧边栏只显示连接、服务器、日志；点击底部“高级”可显示设置页，以及 Kill Switch、分流、2FA、协议编辑与运行环境修复。切回简洁模式后这些入口会再次隐藏，底层功能与安全实现不变。

**默认即最优**：DNS 泄漏保护、阻止 IPv6、断线自动重连默认始终开启，不再作为开关交给用户选择；设置里只保留真正存在取舍的选项（Kill Switch、分流隧道、强制 UDP 53、协议细节、主题与启动偏好）。

**UDP 53**：高级设置中有“强制 UDP 53”，连接时忽略配置里的传输/端口并改写为 UDP 53（服务端需监听 53）。连接页会显示当前是“UDP 53 · 绕过模式”还是普通模式。断开后可立即重连；12 秒/30 秒会提示服务器无响应或 TLS 握手停滞。

## Android 测试版

`android/` 是同一套简洁界面的手机端：原生界面 + Android 系统 `VpnService` + ics-openvpn 引擎，支持导入单文件 `.ovpn`、强制 UDP 53、分流隧道、日志与流量统计。

当前为 **测试版**：已在 Android 15 模拟器上完成真实 UDP 53 连接、网页访问、实时速率与断开验证；真机后台保活和系统“始终开启 VPN”组合仍待验证。安装包在 Releases 的 [Lumen Android 1.0.0（测试版）](https://github.com/lhbssu/Lumen/releases/tag/android-v1.0.0-test) 中，源码与构建说明见 [`android/README.md`](android/README.md)。

## 安全模型

Lumen 不会把“已保护”当成营销文案：

- **Kill Switch 是路由层实现，不是 WFP。** 启用时移除物理默认路由并保留 VPN 服务器主机路由；崩溃后会保持断网，直到下次启动 Lumen 恢复或手动清理标记。它覆盖常见泄漏路径，但不等于完整的主机防火墙策略。
- **DNS 泄漏保护与阻止 IPv6** 默认始终开启，并通过 OpenVPN 参数实现；不提供关闭开关。
- **分流隧道不是按应用分流。** 它忽略服务器推送的路由和 DNS 设置，不会替每个进程选择出口。
- **二次验证需要服务器支持。** 客户端实现了 CRV1 challenge/response，但没有挑战服务器的环境无法完成端到端联调。
- **没有“零日志”承诺。** 引擎日志、配置与 DPAPI 凭据都保存在 `%APPDATA%\Lumen`，请自行管理。
- **渲染进程已启用沙箱与严格 CSP**，IPC 处理器校验来源和参数；日常界面仍以管理员权限运行，这是后续拆分专用提权服务的取舍点。
- **management 通道使用随机密码认证**，配置中的脚本、插件、`include`/`config` 与外部 management 指令需确认，配置元数据和凭据采用原子写入。
- **日志轮转与脱敏导出**：默认最多保留 7 天、20 MiB；分享日志前仍应人工检查。
- **应用未签名。** Windows SmartScreen 可能在首次启动时提示；请只从可信来源获取构建产物。

## 快速开始

### 下载

从 [Releases](https://github.com/lhbssu/Lumen/releases/latest) 下载单文件便携版：

- `Lumen 1.7.3 Portable.exe` — 便携版，推荐

> GitHub 会把附件名中的空格显示为点，例如 `Lumen.1.7.3.Portable.exe`。

双击 EXE 并接受 UAC。首次打开可以 **从 OpenVPN 迁移** 现有配置，或 **导入 .ovpn**；选择节点后点中央电源连接。

本地构建后产物位于：

```text
desktop\release\Lumen 1.7.3 Portable.exe
```

项目不再提供安装版；便携版每次启动自解压到临时目录，配置与凭据保存在 `%APPDATA%\Lumen`。

### 从源码运行

需要 Node.js LTS。Electron 运行时已放在 `desktop/electron`，不需要额外下载。

```powershell
# 普通启动
desktop\启动 Lumen.vbs

# 需要提权时
desktop\管理员启动 Lumen.cmd
```

也可以直接运行：

```powershell
desktop\electron\electron.exe desktop\app
```

### 构建

刷新 UI：

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File .\desktop\build.ps1
```

重新打包 EXE（需要 Node.js LTS 与 `electron-builder`，仅构建时需要）：

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File .\desktop\package.ps1
```

产物：

```text
desktop/release/Lumen 1.7.3 Portable.exe
```

## 架构

```text
Electron main (desktop/app/main.js)
  ├─ 配置扫描/导入、DPAPI 凭据、设置
  ├─ 托盘 / 通知 / 单实例 / Mica / 标题栏 overlay
  ├─ engine.js
  │    └─ openvpn.exe --config … --management 127.0.0.1:7505
  │         ├─ state / bytecount / log / password + CRV1
  │         └─ DCO 或 TAP-Windows 适配器、路由、DNS
  ├─ killswitch.js
  │    └─ 默认路由快照 / 主机路由 / 看门狗 / 启动恢复
  └─ preload.js → renderer（Lumen UI）
```

项目结构：

```text
desktop/            可运行的 Electron 客户端
  app/              主进程、预加载、渲染层、内置引擎与驱动
  build.ps1         UI 构建
  package.ps1       EXE 打包
prototype/          单文件 UI 原型与设计规范
  src/              原型源码（HTML/CSS/JS）
  SPEC.md           设计令牌、状态矩阵与实现说明
src/                早期 WPF 外壳（保留，不是当前客户端）
tools/              图标生成等辅助脚本
docs/               README 截图
```

## 数据目录

| 路径 | 内容 |
|---|---|
| `%APPDATA%\Lumen\profiles` | 复制的 `.ovpn` 与短期运行配置 |
| `%APPDATA%\Lumen\settings.json` | 主题、通知、启动、默认节点、安全开关、协议参数、窗口 |
| `%APPDATA%\Lumen\credentials.json` | DPAPI 加密凭据 |
| `%APPDATA%\Lumen\profile-meta.json` | 收藏、最近连接、协议覆盖与配置安全确认 |
| `%APPDATA%\Lumen\logs` | OpenVPN 引擎日志 |
| `%APPDATA%\Lumen\killswitch.json` | Kill Switch 路由快照标记 |
| `%APPDATA%\Lumen\chromium` | Electron/Chromium 本地 UI 偏好 |

删除 `%APPDATA%\Lumen` 可重置客户端，不影响 OpenVPN 原始配置；删除前请先关闭 Kill Switch 并退出 Lumen。

## 已知边界

- Kill Switch 是路由层实现，不是 WFP；切换 Wi-Fi/有线后需要关闭再开启一次以重建服务器主机路由。恢复默认路由后会核验实际路由表；核验失败会保留恢复记录，并在首页和托盘持续提示“网络仍被阻断”，可重试恢复。
- 分流隧道不提供按应用分流。
- 2FA CRV1 需要服务器实际发起挑战。
- 自动驱动安装受 Windows 驱动签名与权限限制，个别机器仍需手动重装。
- 未签名；首次启动可能出现 SmartScreen 提示。
- 以管理员权限运行 Chromium UI 是安全取舍；请保持配置来源可信。

## 参与贡献

欢迎 Issue 与 PR。提交前请至少运行：

```powershell
cd desktop\app
npm test
npm run check
cd ..\..
powershell -NoProfile -ExecutionPolicy Bypass -File .\desktop\build.ps1
node --check desktop\app\renderer\app.js
```

构建会生成 SHA-256 校验和和 SBOM；签名、更新与剩余安全边界见 [安全与发布](docs/SECURITY.md)，真实环境验收见 [测试与发布验收](docs/TESTING.md)。

旧的逐文件语法检查仍可使用：

```powershell
node --check desktop\app\main.js
node --check desktop\app\engine.js
node --check desktop\app\killswitch.js
node --check desktop\app\preload.js
node --check prototype\src\app.js
```

请勿在 Issue/PR 中粘贴真实配置、证书、私钥或完整日志。

## 许可证

本项目使用 [MIT License](LICENSE)。内置的 OpenVPN 二进制与驱动遵循其各自的许可证，见 `desktop/app/resources/openvpn/license.txt`。
