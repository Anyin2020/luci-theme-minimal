# luci-theme-minimal

> 专为 **ImmortalWrt / OpenWrt 23.05** (`ucode` LuCI) 打造的超轻量现代极简主题与家庭网络仪表盘。  
> *A clean, ultra-lightweight, Apple/Linear-inspired LuCI theme & real-time home dashboard for ImmortalWrt / OpenWrt 23.05.*

---

## 为什么选择 Minimal（核心优势）

在资源有限的硬路由（如 MT7621A / 小米 R3P）上，很多商业风主题会常驻轮询连接追踪表、定时落盘统计或外链在线壁纸与更新服务。**`luci-theme-minimal` 从架构上刻意规避这些开销与隐患**：

- **超轻量体积（全套约 105 KB）**：纯原生 `ucode` + 原生 JS / CSS 实现，零第三方前端框架、零外部包依赖、零 C 二进制编译，内存与 CPU 占用极低。
- **100% 离线零外联**：不请求外部壁纸 API、不连第三方 STUN 服务器、不做后台远程更新检查，内网环境秒开且彻底保护隐私。
- **零闪存额外磨损**：15 分钟 / 今日流量曲线 100% 驻留 `/tmp` 内存环缓冲（`minimal-traffic-collector`），0 定时落盘写入；仅在你主动修改静态 IP 绑定时写入一次 `/etc/config/dhcp`。
- **零卸载冲突（完美兼容 `flow_offloading=1`）**：不开启、不依赖 `nf_conntrack_acct` 常驻轮询；在线终端探测基于轻量 `iwinfo` + `ip neigh` + DHCP 租约，连接明细改为弹窗**按需读取**，平时 0 额外 CPU 消耗。
- **代码简洁易改**：目录扁平、逻辑直观，支持一键部署与一键回滚，方便按个人网络架构快速扩展。

---

## 界面预览

### 浅色模式（Light Mode）
![Home Dashboard - Light](docs/preview-light.png)

### 深色模式（Dark Mode）
![Home Dashboard - Dark](docs/preview-dark.png)

---

## 核心功能一览（v1.1.0）

- **单屏紧凑家庭网络仪表盘（`主页`）**
  - 实时 WAN 下载 / 上传速率、活跃连接数、`PPPoE` / `CGNAT` / 公网 IPv4 状态检测。
  - 交互式 SVG 流量趋势图（**15 分钟实时 / 今日全天**切换，纯 `/tmp` 内存采集）。
  - 上网信息展示（WAN IPv4、默认网关与延迟探测、DNS 架构、IPv6 前缀），支持 **HTTP 内网环境一键点击复制**。
- **按需实时连接明细弹窗**
  - 点击「当前连接 → 查看明细 ›」按需读取 `/proc/net/nf_conntrack`（平时零后台开销）。
  - 支持按**终端设备聚合胶囊**、**协议（全部 / TCP / UDP）**及 **IP / 端口 / 设备名关键词**实时筛选。
- **客户端详情抽屉 & 原地静态 IP 绑定**
  - 客户端列表区分在线 / 离线设备，直接展示**静态绑定徽章**与无线协商速率。
  - 点击任意设备滑出右侧详情抽屉，查看信号质量、TX/RX 协商速率、DHCP 剩余租期，并支持**原地分配、修改或解绑静态 IP**（严格校验 MAC/IP/主机名合法性，温和重载 `dnsmasq` 不断网）。
- **可折叠桌面侧边栏与深浅色切换**
  - 支持将桌面侧边栏折叠为 `64px` 极简图标栏并持久化状态（首屏防闪烁）；折叠态点击分类图标自动在右侧弹出悬浮子菜单。
  - 内置浅色 / 深色模式切换（记住偏好并支持跟随系统），移动端自动切换抽屉导航。
- **路由器硬件与加速状态**
  - 实时展示 CPU、内存、Overlay 存储、`hwmon` 多传感器温度，以及 **Flow Offloading / BBR / FullCone NAT / SQM CAKE** 状态徽章、无线频段概览与物理接口连接状态。
- **LuCI 23.05 原生页面完整兼容**
  - 统一美化 `sysauth` 登录卡片、`.cbi-dropdown` 分体按钮、`#syslog` 全宽日志、`.cbi-tooltip` 悬浮提示、`.cbi-progressbar`、`.ifacebox` 与 `.zonebadge`。

---

## 目录结构

```text
luci-theme-minimal/
├── templates/          # LuCI ucode 模板 (header.ut, footer.ut, sysauth.ut)
├── www/                # cascade.css, menu-minimal.js, view-home.js
├── rpcd/               # ucode rpcd 后端 (luci.minimal) 与 ACL 权限配置
├── menu/               # LuCI 菜单入口 (admin/home)
├── collector/          # 纯内存 WAN 流量采集器与 procd 自启脚本
├── install.sh          # 路由器一键安装脚本
└── uninstall.sh        # 干净卸载脚本（自动切回 Bootstrap）
```

---

## 安装指南（ImmortalWrt / OpenWrt 23.05）

1. 将本目录上传到路由器 `/tmp/`（若路由器无 `sftp-server`，请使用 `scp -O`）：
   ```sh
   scp -O -r luci-theme-minimal root@192.168.1.1:/tmp/
   ```
2. SSH 登录路由器执行安装并清理临时目录：
   ```sh
   ssh root@192.168.1.1 "sh /tmp/luci-theme-minimal/install.sh && rm -rf /tmp/luci-theme-minimal"
   ```
3. 浏览器强制刷新（`Cmd+Shift+R` / `Ctrl+F5`）即可生效。

---

## 卸载 / 回滚

可随时在 LuCI 后台 **系统 → 系统 → 语言和界面** 切换回 `Bootstrap`，或在路由器 SSH 中执行：

```sh
sh uninstall.sh
```

---

## 开源协议

[MIT License](LICENSE)
