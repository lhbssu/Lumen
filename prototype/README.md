# Lumen · Windows 11 UI prototype

可运行的 OpenVPN 桌面客户端界面原型。目标是保留 Windows 11 / Fluent 的控件习惯（标题栏、caption、开关、列表、托盘），同时用苹果式的留白、层级和排版精度重做信息界面。

## 运行

直接用 Edge 或 Chrome 打开：

```
prototype/index.html
```

单文件，无构建步骤、无外部依赖、无网络请求。字体与图标使用系统字体（Segoe UI Variable / Segoe Fluent Icons）。

## 原型控制台

底部控制台不随产品发布：

- 主题：系统 / 浅色 / 深色 / 高对比
- 逻辑宽度：860 / 1000 / 1400。窗口会按浏览器可视宽度自动缩放，但内部布局仍按所选逻辑宽度计算。
- 状态：未连接 / 正在连接 / 已连接 / 重连中 / 认证失败 / 证书过期 / 需要管理员权限 / 适配器异常 / 无配置 / 网络不可用
- 重置：清空本地记忆并重载

## 操作

- 点中央圆钮连接；已连接后点“断开”。
- 服务器：单击选中，Ctrl/Cmd 切换，Shift 连选，双击或 Enter 连接，右键菜单，星标收藏。
- 标题栏配置名：切换节点；连接中切换会先断开。
- 设置：整行开关、主题、协议参数、危险操作二次确认。
- 日志：上滑暂停跟随并显示“回到最新”；可切深色反转、复制、导出、清空。
- 托盘演示：关闭窗口（首次会说明）最小化到演示托盘；左键切换连接，右键最近 3 个节点 / 显示窗口 / 退出。
- 键盘：Ctrl+1…4 切页，Ctrl+B 折叠侧栏，Ctrl+F 搜索，Esc 关闭浮层，Shift+F10 打开右键菜单。

## 目录

```
prototype/
├─ index.html      最终单文件原型
├─ SPEC.md         令牌、信息架构、逐页结构、状态矩阵、原生落地
├─ build.ps1       src -> index.html
└─ src/            shell.html / style.css / body.html / app.js
```

修改 `src` 后运行：

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File .\prototype\build.ps1
```

## 边界

这个 `index.html` 本身是 UI 原型：在浏览器里不会建立隧道，状态由本地状态机演示。

真正可用的 Windows 客户端在 **`../desktop/`**：Electron 壳 + 本机 OpenVPN 引擎，能导入 `.ovpn`、建立真实隧道、显示真实日志/字节和托盘状态。运行方式、限制和数据目录见 `../desktop/README.md`。

本仓库里旧的 `src` 是一套 WPF 骨架，但缺少 `.csproj` 与 `EngineHost`；当前没有使用它。
