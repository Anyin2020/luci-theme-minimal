# luci-theme-minimal

A clean, compact, Apple/Linear-inspired LuCI theme and real-time Home dashboard for **ImmortalWrt / OpenWrt 23.05** (`ucode` LuCI).

Designed to be lightweight enough for resource-constrained MIPS/ARM routers (tested on Xiaomi Mi Router 3 Pro / MT7621A) with **zero NAND flash wear** and full compatibility with standard LuCI subpages.

## Screenshots

### Light Mode
![Home Dashboard - Light](docs/preview-light.png)

### Dark Mode
![Home Dashboard - Dark](docs/preview-dark.png)

## Features

- **Compact Single-Screen Dashboard (`主页`)**:
  - Real-time WAN download/upload rates, `nf_conntrack` active connections, and NAT type probe (PPPoE / CGNAT / Public IPv4 detection).
  - Interactive SVG traffic history chart (**15 min / Today**) backed by a RAM-only `/tmp` ring buffer (`minimal-traffic-collector`, 0 flash writes).
  - WAN IPv4, default gateway + latency, DNS service status, and IPv6 prefix.
  - Client list (online/offline filter) using lightweight `iwinfo` + `ip neigh` + DHCP leases — **compatible with `flow_offloading`**, zero extra CPU overhead.
  - Router status (CPU, RAM, Overlay storage, `hwmon` temperatures, Flow Offloading / BBR / FullCone / SQM status badges), Wireless radios, and Physical port link status.
- **Light & Dark Mode**: Persistent toggle in the sidebar footer (remembers preference via `localStorage` and follows system default).
- **Full LuCI 23.05 Compatibility**: Styled `sysauth` login card, `.cbi-dropdown` split buttons, `#syslog` full-width log viewer, `.cbi-tooltip` popovers, `.cbi-progressbar`, `.ifacebox`, `.zonebadge`, and responsive mobile drawer.

## Directory Structure

```text
luci-theme-minimal/
├── templates/          # LuCI ucode templates (header.ut, footer.ut, sysauth.ut)
├── www/                # cascade.css, menu-minimal.js, view-home.js
├── rpcd/               # ucode rpcd backend (luci.minimal) & ACL JSON
├── menu/               # LuCI menu entry (admin/home)
├── collector/          # RAM-only WAN traffic collector & procd init script
├── install.sh          # One-step installer on router
└── uninstall.sh        # Clean uninstaller (reverts to Bootstrap)
```

## Installation (ImmortalWrt / OpenWrt 23.05)

1. Copy this directory to your router (note: use `scp -O` if your router lacks `sftp-server`):
   ```sh
   scp -O -r luci-theme-minimal root@192.168.1.1:/tmp/
   ```
2. SSH into the router and run `install.sh`:
   ```sh
   ssh root@192.168.1.1 "sh /tmp/luci-theme-minimal/install.sh && rm -rf /tmp/luci-theme-minimal"
   ```
3. Refresh your browser (`Cmd+Shift+R` / `Ctrl+F5`) to load the new theme.

## Uninstall / Rollback

Switch back to `Bootstrap` anytime under **System → System → Language and Style**, or run:

```sh
sh uninstall.sh
```

## License

[MIT](LICENSE)
