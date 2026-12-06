# Lumen Android

Lumen Android 是围绕 UDP 53 场景设计的 OpenVPN 客户端。采用原生 Android 视图、ics-openvpn 0.7.69 / OpenVPN 2.x 与系统 `VpnService`，不需要 Root。

## 功能

- 连接、服务器、日志三个主页面；点“高级”进入设置。
- 导入单个 `.ovpn`，支持内嵌 `ca`、`cert`、`key`、`tls-auth` / `tls-crypt`。
- 强制 UDP 53、分流隧道、协议/端口覆盖、用户名/密码配置。
- 实际连接状态、时长、上下行速率、累计流量和本机日志。
- 证书/密钥与用户数据均保存在应用私有目录；拒绝脚本、外部插件及外部管理通道。
- 默认阻止未分配的地址族、不创建 IPv6 默认路由，并允许自动重连。
- 支持 Android 系统“始终开启 VPN / 屏蔽未使用 VPN 的连接”。

## 构建

需要 JDK 17、Android SDK 37、NDK 30.0.14904198、CMake 4.0.2、Python 3、SWIG 4 和 Ninja。`local.properties` 中设置 SDK 路径。

```powershell
.\gradlew.bat :main:assembleLumenOvpn2Debug
```

调试 APK：

```text
main/build/outputs/apk/lumenOvpn2/debug/main-lumen-ovpn2-debug.apk
```

## 首次使用

1. 点“高级 → 服务器 → 导入 .ovpn 配置”，或直接打开附件。
2. 在 Android 的 VPN 连接授权框中确认。
3. 连接页点“连接”。日志页可查看引擎状态。
4. 若需要“强制 UDP 53”，服务器必须监听 UDP 53；否则请保持关闭。

## 上游与许可

本工程是 [ics-openvpn](https://github.com/schwabe/ics-openvpn) 0.7.69 的定制版本，GPLv2 及上游附加条款适用。上游声明的例外仅允许通过 Google Play 分发；直接分发自构建 APK 时请遵守 GPLv2，并提供完整对应源代码。Lumen 界面与桥接代码位于 `main/src/lumen`；上游协议实现与证书处理保留原版权信息。

不提供“零日志”或无条件绕过限制的承诺。UDP 53 的可达性仍取决于运营商、服务器、防火墙和出口网络。

目前仅支持证书/密钥内嵌的单文件配置；外部 PKCS#12、Android 系统证书库、OVPN3 引擎暂未启用。
