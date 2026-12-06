# Lumen Android（测试版）

Lumen 的手机端：沿用桌面版的深色简洁界面与 UDP 53 配置方式，底层使用 Android 系统 `VpnService` 和 ics-openvpn 0.7.69（OpenVPN 2.x）引擎，无需 Root。

## 当前状态

- 已在 Android 15（x86_64 模拟器，Google APIs）上完成：安装启动、VPN 授权、导入真实单文件 `.ovpn`、UDP 53 连接、Chrome 经隧道访问网页、断开并清理。
- 未验证：真机长期后台保活、厂商省电策略、系统“始终开启 VPN”组合、弱网长期稳定性。
- 测试包使用 Android 调试签名（`CN=Android Debug`），安装时可能触发系统提示。

![连接页](../docs/android-connect.png)

![设置页](../docs/android-settings.png)

## 功能

- 连接、服务器、日志、设置四个标签。
- 默认深色主题；设置中可选择跟随系统、浅色或深色。
- 高级选项统一放在“设置 → 高级模式”开关后面：强制 UDP 53、分流隧道、协议编辑。
- 导入单文件 `.ovpn`（证书、私钥、`tls-auth` / `tls-crypt` 需内嵌）。
- 用户名密码、真实引擎状态、时长、实时上下行速率、累计流量。
- 拒绝含脚本、插件、外部 include、管理通道等危险指令的配置。
- 默认不申请应用列表与共享存储权限；关闭允许备份。

## 与桌面版的差异

- Kill Switch 由 Android 系统的“始终开启 VPN / 屏蔽未使用 VPN 的连接”承担，应用不自行改路由。
- UDP 53 只是把临时运行配置改写为 UDP/53，导入的 `.ovpn` 不会被修改。
- 不提供安装包内的混淆或“零日志”承诺；日志仅保存在应用私有目录，最多 500 行。
- 暂不支持外部 PKCS#12、Android 系统证书库、OpenVPN 3 引擎。

## 安装

从 [Releases](https://github.com/lhbssu/Lumen/releases/tag/android-v1.2.0-test) 下载 `Lumen-Android-1.2.0-test.apk`：

1. 传到手机并允许安装未知来源应用。
2. 打开 Lumen，点“服务器 → 导入 .ovpn 配置”。
3. 连接页点“连接”，在系统弹窗中允许 VPN。
4. 如需强制 UDP 53、分流或协议编辑，进入“设置 → 高级模式”。
5. 若服务器不监听 UDP 53，请勿开启“强制 UDP 53”。

## 构建

源码位于 `android/ics-openvpn`，AGP 对含中文的 Windows 路径不友好，因此 `build-lumen.ps1` 会同步到 ASCII 临时目录后构建：

```powershell
powershell -File android/ics-openvpn/build-lumen.ps1
```

产物：`android/release/Lumen-Android-1.2.0-test.apk`。

## 许可

基于 [ics-openvpn](https://github.com/schwabe/ics-openvpn)，GPLv2 及上游附加条款。上游声明其附加条款仅允许通过 Google Play 分发；自行分发 APK 时请提供完整对应源代码并遵守 GPLv2。Lumen 自有代码位于 `main/src/lumen`。
