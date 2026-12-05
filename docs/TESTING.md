# 测试与发布验收

## 已自动化

```powershell
cd desktop/app
npm ci
npm test
npm run check
```

- management 随机密码、文件清理、凭据/CRV1 转义、认证重试、会话隔离和 PID 安全。
- 路由所有权、失败回滚、旧 marker 兼容、watcher 失败、网络切换、多 remote。
- 设置校验、损坏文件备份、原子写入、日志轮转、诊断脱敏和网卡识别。
- 测试使用模拟进程/PowerShell，不连接服务器、不修改系统路由。

开发版 UI 冒烟测试：

```powershell
$env:LUMEN_UI_SMOKE = "$env:TEMP\lumen-smoke.json"
desktop/electron/electron.exe desktop/app
```

报告包含 renderer、原生桥接和设置页导航，完成后正常退出。不要给生产构建设置调试环境变量。

## 发布前必须人工验收

1. Windows 10、Windows 11 全新环境首次启动与 UAC。
2. UDP/TCP、DCO/Wintun/TAP、私钥密码、普通认证、真实 CRV1 服务器。
3. 连续快速连接/取消/切换节点，任务管理器中不应残留本次启动的 `openvpn.exe`。
4. Kill Switch 下断开、异常结束、重启、睡眠恢复、Wi-Fi/有线切换。
5. 同时安装其他 VPN、Hyper-V、WSL、虚拟机网卡时检查路由和 DNS 泄漏。
6. 多 remote 每个地址均有主机路由；已有用户 `/32` 路由在退出后仍存在。
7. IPv4/IPv6、DNS、WebRTC 和公网出口测试；连接中断时确认没有泄漏。
8. 导入含 `plugin`、`up`、`script-security`、`include`/`config` 或外部 management 指令的配置必须出现风险确认；修改配置后重新询问。
9. 收藏、最近连接、协议覆盖在重启后保留；损坏设置有 `.corrupt-*` 备份。
10. 清空日志、日志轮转、脱敏导出，人工检查导出的文件。
11. 托盘退出、窗口退出、系统关机，确认无退出卡死；崩溃后检查路由恢复。
12. 发布包签名、SHA-256、SmartScreen、病毒扫描、ASAR 资源和内置 OpenVPN 启动。

## 当前边界

- 没有真实服务器和驱动环境的自动化结果不能替代上述验收。
- 默认 Kill Switch 仍是路由后端，不是完整 WFP 防火墙。
- UI 仍需管理员权限，最小权限服务拆分未完成。
- 客户端没有静默自动更新；更新元数据不等于已部署安全的更新服务。
