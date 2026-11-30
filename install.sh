#!/bin/sh
set -e

SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"

echo "Installing luci-theme-minimal..."

if [ ! -f /etc/config/luci.bak_minimal ]; then
	cp /etc/config/luci /etc/config/luci.bak_minimal
fi

mkdir -p /usr/share/ucode/luci/template/themes/minimal
mkdir -p /www/luci-static/minimal
mkdir -p /www/luci-static/resources/view/minimal

cp "$SCRIPT_DIR"/templates/*.ut /usr/share/ucode/luci/template/themes/minimal/
cp "$SCRIPT_DIR"/www/cascade.css /www/luci-static/minimal/cascade.css
cp "$SCRIPT_DIR"/www/menu-minimal.js /www/luci-static/resources/menu-minimal.js
cp "$SCRIPT_DIR"/www/view-home.js /www/luci-static/resources/view/minimal/home.js
cp "$SCRIPT_DIR"/rpcd/luci.minimal /usr/share/rpcd/ucode/luci.minimal
cp "$SCRIPT_DIR"/rpcd/luci-app-minimal-home.json /usr/share/rpcd/acl.d/luci-app-minimal-home.json
cp "$SCRIPT_DIR"/menu/luci-app-minimal-home.json /usr/share/luci/menu.d/luci-app-minimal-home.json
cp "$SCRIPT_DIR"/collector/minimal-traffic-collector /usr/bin/minimal-traffic-collector
cp "$SCRIPT_DIR"/collector/minimal-traffic.init /etc/init.d/minimal-traffic

chmod +x /usr/bin/minimal-traffic-collector /etc/init.d/minimal-traffic

uci set luci.themes.Minimal="/luci-static/minimal"
uci set luci.main.mediaurlbase="/luci-static/minimal"
uci commit luci

rm -rf /tmp/luci-indexcache* /tmp/luci-modulecache/*
/etc/init.d/minimal-traffic enable
/etc/init.d/minimal-traffic restart
/etc/init.d/rpcd restart

echo "Done! Refresh LuCI in your browser."
