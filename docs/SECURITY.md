# 安全与发布

## 已实现

- OpenVPN management 使用每次连接独立生成的随机密码；密码文件在通道建立后删除。
- management 凭据参数统一转义，旧连接会话的事件不能修改新连接状态。
- `.ovpn` 中的脚本、插件、`include`/`config`、外部 management 指令和外部验证命令需要用户确认。确认与文件 SHA-256 绑定，配置变化后重新询问。
- 设置、配置元数据、DPAPI 凭据使用原子写入；损坏的设置保留备份。
- 日志默认保留 7 天且总量上限 20 MiB；原生导出包含脱敏处理。
- Electron renderer 使用独立 JS 文件，CSP 不允许内联脚本。
- Kill Switch 仅删除自己创建的主机路由，并支持绑定可信 VPN interface。

## 仍需部署方完成

### 代码签名

构建机安装受信任的代码签名证书，并设置 electron-builder 支持的标准环境变量，例如 `CSC_LINK`、`CSC_KEY_PASSWORD`。证书和密码不得提交到仓库。无证书时仍可生成未签名的测试包，但不应作为正式版本分发。

`desktop/package.ps1` 同时生成 `SHA256SUMS.txt` 和 `sbom.json`。发布页必须同时附上这些文件，并在另一可信渠道公布校验和。

### 更新

`package.json` 已包含 GitHub Releases 发布元数据。客户端暂未启用静默自动更新：便携版无法安全地原地替换正在运行的可执行文件。正式发布应先验证下载文件签名和 SHA-256，再提示用户下载新版。不要在未验证签名时实现自动执行远程安装包。

### 权限与 Kill Switch 边界

整个 UI 仍以管理员运行，专用最小权限服务尚未拆分。Kill Switch 默认仍是路由后端；`WfpBackend` 是显式注入接口，不代表系统已经安装 WFP 规则。不能把当前实现描述为完整的防火墙 Kill Switch。

## 验证

```powershell
cd desktop/app
npm ci
npm test
npm run check
```

测试使用模拟 OpenVPN 和 PowerShell runner，不会连接真实 VPN 或更改本机路由。发布前还必须在 Windows 10/11、多网卡、网络切换、睡眠恢复、多个 VPN 并存和真实 CRV1 服务器环境做集成测试。
