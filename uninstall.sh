#!/bin/sh
set -e

echo "Uninstalling luci-theme-minimal..."

/etc/init.d/minimal-traffic stop 2>/dev/null || true
/etc/init.d/minimal-traffic disable 2>/dev/null || true

uci -q delete luci.themes.Minimal || true
uci set luci.main.mediaurlbase="/luci-static/bootstrap"
uci commit luci

rm -rf /usr/share/ucode/luci/template/themes/minimal \
       /www/luci-static/minimal \
       /www/luci-static/resources/menu-minimal.js \
       /www/luci-static/resources/view/minimal \
       /usr/share/rpcd/ucode/luci.minimal \
       /usr/share/rpcd/acl.d/luci-app-minimal-home.json \
       /usr/share/luci/menu.d/luci-app-minimal-home.json \
       /usr/bin/minimal-traffic-collector \
       /etc/init.d/minimal-traffic \
       /tmp/minimal-traffic-*.csv \
       /tmp/luci-indexcache* \
       /tmp/luci-modulecache/*

/etc/init.d/rpcd restart

echo "Done! Reverted to Bootstrap theme."
