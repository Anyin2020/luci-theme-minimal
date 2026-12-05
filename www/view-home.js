'use strict';
'require view';
'require rpc';
'require poll';
'require ui';

var callStatus = rpc.declare({ object: 'luci.minimal', method: 'status', expect: {} });
var callHistory = rpc.declare({ object: 'luci.minimal', method: 'history', expect: {} });
var callProbe = rpc.declare({ object: 'luci.minimal', method: 'probe', expect: {} });
var callConnections = rpc.declare({ object: 'luci.minimal', method: 'connections', expect: {} });
var callSetStaticIp = rpc.declare({ object: 'luci.minimal', method: 'set_static_ip', params: ['action', 'mac', 'ip', 'name'], expect: {} });
var callReboot = rpc.declare({ object: 'system', method: 'reboot' });

function escHtml(s) {
	return String(s == null ? '' : s)
		.replace(/&/g, '&amp;')
		.replace(/</g, '&lt;')
		.replace(/>/g, '&gt;')
		.replace(/"/g, '&quot;')
		.replace(/'/g, '&#39;');
}

function fmtLease(sec) {
	sec = Math.floor(sec || 0);
	if (sec <= 0) return '无 / 已过期';
	var h = Math.floor(sec / 3600);
	var m = Math.floor((sec % 3600) / 60);
	if (h > 0) return h + ' 小时 ' + m + ' 分';
	return Math.max(1, m) + ' 分钟';
}

function signalQuality(dbm) {
	if (!dbm) return { text: '-', cls: '' };
	if (dbm >= -55) return { text: '极好', cls: 'good' };
	if (dbm >= -67) return { text: '良好', cls: 'good' };
	if (dbm >= -75) return { text: '一般', cls: 'warn' };
	return { text: '较弱', cls: 'bad' };
}

function fmtRate(bps) {
	if (!bps || bps < 0) return { val: '0', unit: 'Kbps' };
	if (bps >= 1000000) return { val: (bps / 1000000).toFixed(2), unit: 'Mbps' };
	if (bps >= 1000) return { val: (bps / 1000).toFixed(1), unit: 'Kbps' };
	return { val: Math.round(bps).toString(), unit: 'bps' };
}

function fmtUptime(sec) {
	sec = Math.max(0, Math.floor(sec || 0));
	var d = Math.floor(sec / 86400);
	var h = Math.floor((sec % 86400) / 3600);
	var m = Math.floor((sec % 3600) / 60);
	if (d > 0) return d + ' 天 ' + h + ' 小时';
	if (h > 0) return h + ' 小时 ' + m + ' 分钟';
	return m + ' 分钟';
}

function fmtMB(kb) {
	return ((kb || 0) / 1024).toFixed(1) + ' MB';
}

function fmtTime(ts) {
	var d = new Date((ts || 0) * 1000);
	var hh = ('0' + d.getHours()).slice(-2);
	var mm = ('0' + d.getMinutes()).slice(-2);
	return hh + ':' + mm;
}

function devIconHtml(conn) {
	if (conn === '有线') {
		return '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9"><rect x="3" y="4" width="18" height="12" rx="2"/><path d="M2 20h20"/></svg>';
	}
	if (conn === '5 GHz') {
		return '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9"><rect x="6" y="2" width="12" height="20" rx="2.5"/><line x1="12" y1="18" x2="12.01" y2="18"/></svg>';
	}
	return '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9"><circle cx="12" cy="12" r="4"/><path d="M12 2v3m0 14v3M2 12h3m14 0h3"/></svg>';
}

function portIconHtml(type) {
	if (type === 'usb') {
		return '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M12 2v14m0-14-3 3m3-3 3 3"/><circle cx="12" cy="19" r="2.5"/><path d="M12 11l-5-3v-2m5 5 5-3v-2"/></svg>';
	}
	return '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="4" y="4" width="16" height="16" rx="2"/><path d="M8 9h8v6H8z"/><path d="M10 15v3m4-3v3"/></svg>';
}

return view.extend({
	handleSaveApply: null,
	handleSave: null,
	handleReset: null,

	load: function() {
		return Promise.all([
			callStatus(),
			callHistory().catch(function() { return { m15: [], d1: [] }; }),
			callProbe().catch(function() { return { gateway_ms: -1, nat_type: '待检测', nat_good: false }; })
		]);
	},

	render: function(data) {
		var self = this;
		this.state = {
			status: data[0] || {},
			history: data[1] || { m15: [], d1: [] },
			probe: data[2] || {},
			prevTicks: null,
			prevRx: null,
			prevTx: null,
			prevTime: null,
			rxBps: 0,
			txBps: 0,
			cpuPct: 0,
			range: 'm15',
			clientFilter: 'online',
			clientsExpanded: false,
			liveSeries: [],
			connData: null,
			connProto: 'all',
			connClientIp: 'all',
			connQuery: '',
			drawerMac: null
		};

		var root = E('div', { 'class': 'mh-root' });
		this.rootEl = root;
		this.buildSkeleton(root);
		this.updateView();

		window.addEventListener('minimal-theme-change', function() {
			self.renderChart();
		});

		this._escHandler = function(ev) {
			if (ev.key === 'Escape') {
				self.closeConnModal();
				self.closeClientDrawer();
			}
		};
		document.addEventListener('keydown', this._escHandler);

		poll.add(L.bind(this.onPoll, this), 2);
		return root;
	},

	buildSkeleton: function(root) {
		var self = this;
		var s = this.state.status;
		var model = (s.board && s.board.model) || 'Xiaomi Mi Router 3 Pro';

		root.innerHTML = [
			'<div class="mh-topbar">',
			'  <h1 class="mh-title" id="mhModel">' + model + '</h1>',
			'  <div class="mh-topbar-actions" id="mhTopActions">',
			'    <button type="button" class="btn cbi-button-apply" id="mhRebootBtn">重启路由器</button>',
			'  </div>',
			'</div>',

			'<div class="mh-status-banner">',
			'  <span class="mh-ok"><span class="mh-dot"></span><span id="mhNetState">网络正常</span></span>',
			'  <span class="mh-meta" id="mhOnlineBanner">0 台在线客户端</span>',
			'  <span class="mh-meta" id="mhUptimeBanner">已运行 -</span>',
			'  <span class="mh-meta" style="margin-left:auto;border-left:none;color:var(--text-muted);" id="mhReleaseBanner"></span>',
			'</div>',

			'<div class="mh-kpi-grid">',
			'  <div class="mh-card">',
			'    <div class="mh-kpi-lbl"><span>↓ 下载速率</span></div>',
			'    <div class="mh-kpi-val mh-teal"><span id="mhRxVal">0</span><span class="mh-kpi-unit" id="mhRxUnit">Kbps</span></div>',
			'    <div class="mh-kpi-sub"><span>WAN 实际接收速率</span><span id="mhWanDev">pppoe-wan</span></div>',
			'  </div>',
			'  <div class="mh-card">',
			'    <div class="mh-kpi-lbl"><span>↑ 上传速率</span></div>',
			'    <div class="mh-kpi-val mh-indigo"><span id="mhTxVal">0</span><span class="mh-kpi-unit" id="mhTxUnit">Kbps</span></div>',
			'    <div class="mh-kpi-sub"><span>WAN 实际发送速率</span><span id="mhSqmTag"></span></div>',
			'  </div>',
			'  <div class="mh-card">',
			'    <div class="mh-kpi-lbl"><span>当前连接</span><button type="button" class="mh-clink mh-link-btn" id="mhConnModalBtn">查看明细 ›</button></div>',
			'    <div class="mh-kpi-val"><span id="mhConnCnt">0</span><span class="mh-conn-max" id="mhConnMax">/ 56,320</span></div>',
			'    <div class="mh-kpi-sub"><div class="mh-bar"><div class="mh-bar-fill" id="mhConnBar" style="width:1%"></div></div><span id="mhConnPct">0%</span></div>',
			'  </div>',
			'  <div class="mh-card">',
			'    <div class="mh-kpi-lbl"><span>NAT 类型</span><button type="button" class="mh-tiny-btn" id="mhProbeBtn">↻ 刷新</button></div>',
			'    <div style="margin:4px 0 3px;"><span class="mh-nat" id="mhNatBadge">检测中</span></div>',
			'    <div class="mh-kpi-sub"><span id="mhNatSub">PPPoE 出口</span><span id="mhFcMini" style="color:var(--teal);font-weight:600;"></span></div>',
			'  </div>',
			'</div>',

			'<div class="mh-grid-2">',
			'  <div class="mh-card">',
			'    <div class="mh-head">',
			'      <div class="mh-ctitle">实时流量</div>',
			'      <div style="display:flex;align-items:center;gap:10px;">',
			'        <span style="font-size:11.5px;color:var(--text-secondary);">',
			'          <i style="display:inline-block;width:9px;height:3px;background:var(--teal);vertical-align:middle;margin-right:3px;"></i>下载',
			'          <i style="display:inline-block;width:9px;height:3px;background:var(--indigo);vertical-align:middle;margin:0 3px 0 8px;"></i>上传',
			'        </span>',
			'        <div class="mh-seg" id="mhRangeSeg">',
			'          <button type="button" class="active" data-r="m15">15 分钟</button>',
			'          <button type="button" data-r="d1">今日</button>',
			'        </div>',
			'      </div>',
			'    </div>',
			'    <div class="mh-chart-wrap" id="mhChartWrap">',
			'      <svg id="mhChartSvg" width="100%" height="100%" viewBox="0 0 700 144" preserveAspectRatio="none"></svg>',
			'      <div class="mh-tooltip" id="mhTooltip"></div>',
			'    </div>',
			'  </div>',

			'  <div class="mh-card">',
			'    <div class="mh-head">',
			'      <div class="mh-ctitle">上网信息</div>',
			'      <span class="mh-pill-green" id="mhWanProto">● PPPoE</span>',
			'    </div>',
			'    <div class="mh-kv-row"><span class="mh-kv-k">WAN IPv4</span><span class="mh-kv-v mh-copyable" id="mhWanIp" title="点击复制">-</span></div>',
			'    <div class="mh-kv-row"><span class="mh-kv-k">默认网关</span><span class="mh-kv-v" id="mhWanGw">-</span></div>',
			'    <div class="mh-kv-row"><span class="mh-kv-k">网关延迟</span><span class="mh-pill-green" id="mhGwLat">-</span></div>',
			'    <div class="mh-kv-row"><span class="mh-kv-k">DNS 架构</span><span class="mh-kv-v" id="mhDnsLabel">-</span></div>',
			'    <div class="mh-kv-row"><span class="mh-kv-k">IPv6 前缀</span><span class="mh-kv-v mh-copyable" style="color:var(--teal)" id="mhIp6" title="点击复制">-</span></div>',
			'  </div>',
			'</div>',

			'<div class="mh-grid-2">',
			'  <div class="mh-card" style="display:flex;flex-direction:column;">',
			'    <div class="mh-head">',
			'      <div style="display:flex;align-items:center;gap:8px;">',
			'        <div class="mh-ctitle">客户端</div>',
			'        <div class="mh-seg" id="mhClientSeg">',
			'          <button type="button" class="active" data-f="online" id="mhOnlineTab">在线 0</button>',
			'          <button type="button" data-f="offline" id="mhOfflineTab">离线 0</button>',
			'        </div>',
			'      </div>',
			'      <span style="font-size:11px;color:var(--text-muted);">轻量实时模式 · 零卸载冲突</span>',
			'    </div>',
			'    <div style="overflow-x:auto;flex:1;">',
			'      <table class="mh-ctable">',
			'        <thead><tr><th>设备</th><th>接入方式</th><th>信号 / 链路</th><th>状态</th></tr></thead>',
			'        <tbody id="mhClientBody"></tbody>',
			'      </table>',
			'    </div>',
			'    <button type="button" class="mh-expand" id="mhExpandBtn" style="display:none;"></button>',
			'  </div>',

			'  <div class="mh-stack">',
			'    <div class="mh-card">',
			'      <div class="mh-head" style="margin-bottom:6px;">',
			'        <div class="mh-ctitle">路由器状态</div>',
			'        <span style="font-size:11.5px;color:var(--text-muted);" id="mhLoadLbl">负载 -</span>',
			'      </div>',
			'      <div class="mh-stat-row"><span>CPU</span><strong id="mhCpuPct">0%</strong><div class="mh-stat-bar"><div class="mh-stat-fill" id="mhCpuBar" style="width:0%"></div></div><span style="font-size:11.5px;color:var(--text-muted);" id="mhCpuCores">4 线程</span></div>',
			'      <div class="mh-stat-row"><span>内存</span><strong id="mhMemPct">0%</strong><div class="mh-stat-bar"><div class="mh-stat-fill" id="mhMemBar" style="width:0%"></div></div><span style="font-size:11.5px;color:var(--text-muted);" id="mhMemDet">-</span></div>',
			'      <div class="mh-stat-row"><span>存储</span><strong id="mhStPct">0%</strong><div class="mh-stat-bar"><div class="mh-stat-fill" id="mhStBar" style="width:0%"></div></div><span style="font-size:11.5px;color:var(--text-muted);" id="mhStDet">-</span></div>',
			'      <div class="mh-temp-row" id="mhTempRow"></div>',
			'      <div class="mh-feat-grid" id="mhFeatGrid"></div>',
			'    </div>',

			'    <div class="mh-card">',
			'      <div class="mh-head">',
			'        <div class="mh-ctitle">无线网络</div>',
			'        <a class="mh-clink" href="' + L.url('admin/network/wireless') + '">管理 ›</a>',
			'      </div>',
			'      <div class="mh-wifi-list" id="mhWifiList"></div>',
			'    </div>',
			'  </div>',
			'</div>',

			'<div class="mh-card">',
			'  <div class="mh-head">',
			'    <div class="mh-ctitle">物理接口 <span style="font-size:11.5px;font-weight:500;color:var(--text-muted);" id="mhPortSummary"></span></div>',
			'    <div style="font-size:11.5px;color:var(--text-muted);display:flex;gap:12px;"><span><i style="color:var(--green)">●</i> 已连接</span><span>● 未连接</span></div>',
			'  </div>',
			'  <div class="mh-ports-grid" id="mhPortsGrid"></div>',
			'</div>',

			'<div class="mh-modal-backdrop" id="mhConnModal">',
			'  <div class="mh-modal" role="dialog" aria-modal="true" aria-label="实时连接明细">',
			'    <div class="mh-modal-head">',
			'      <div><div class="mh-ctitle">实时连接明细</div><div class="mh-modal-sub" id="mhConnModalSub">加载中...</div></div>',
			'      <div style="display:flex;align-items:center;gap:8px;">',
			'        <button type="button" class="mh-tiny-btn" id="mhConnRefreshBtn">↻ 刷新</button>',
			'        <button type="button" class="mh-close-btn" id="mhConnCloseBtn" aria-label="关闭">✕</button>',
			'      </div>',
			'    </div>',
			'    <div class="mh-conn-toolbar">',
			'      <div class="mh-seg" id="mhConnProtoSeg">',
			'        <button type="button" class="active" data-p="all">全部</button>',
			'        <button type="button" data-p="tcp">TCP</button>',
			'        <button type="button" data-p="udp">UDP</button>',
			'      </div>',
			'      <input type="text" class="mh-conn-search" id="mhConnSearch" placeholder="搜索设备名 / IP / 端口...">',
			'    </div>',
			'    <div class="mh-conn-chips" id="mhConnChips"></div>',
			'    <div class="mh-conn-table-wrap">',
			'      <table class="mh-ctable mh-conn-table">',
			'        <thead><tr><th>协议 / 状态</th><th>源设备 / 地址</th><th>目标地址</th></tr></thead>',
			'        <tbody id="mhConnTbody"></tbody>',
			'      </table>',
			'    </div>',
			'    <div class="mh-modal-foot">',
			'      <span id="mhConnTruncHint" style="font-size:11.5px;color:var(--text-muted);"></span>',
			'      <a class="mh-clink" href="' + L.url('admin/status/realtime/connections') + '">打开原生连接页 ›</a>',
			'    </div>',
			'  </div>',
			'</div>',

			'<div class="mh-drawer-backdrop" id="mhDrawerBackdrop">',
			'  <aside class="mh-drawer" id="mhClientDrawer" role="dialog" aria-modal="true" aria-label="客户端详情">',
			'    <div class="mh-drawer-head">',
			'      <div class="mh-dev">',
			'        <div class="mh-dev-ico" id="mhDrwIcon"></div>',
			'        <div><div class="mh-dev-name" id="mhDrwTitle" style="font-size:14.5px;">-</div><div class="mh-dev-ip" id="mhDrwSub">-</div></div>',
			'      </div>',
			'      <button type="button" class="mh-close-btn" id="mhDrwCloseBtn" aria-label="关闭">✕</button>',
			'    </div>',
			'    <div class="mh-drawer-body" id="mhDrwBody"></div>',
			'  </aside>',
			'</div>',

			'<div class="mh-toast" id="mhToast"></div>'
		].join('');

		// Place LuCI indicators (e.g. 刷新) inline to the left of 重启路由器
		var ind = document.getElementById('indicators');
		var topActions = root.querySelector('#mhTopActions');
		var rebootBtn = root.querySelector('#mhRebootBtn');
		if (ind && topActions && rebootBtn) {
			topActions.insertBefore(ind, rebootBtn);
		}

		// Event bindings
		root.querySelector('#mhRebootBtn').addEventListener('click', function() {
			ui.showModal('重启路由器', [
				E('p', {}, '确认立即重启路由器吗？重启过程约需 60 秒，期间网络会短暂断开。'),
				E('div', { 'class': 'cbi-page-actions' }, [
					E('button', { 'class': 'btn', 'click': ui.hideModal }, '取消'),
					E('button', { 'class': 'btn cbi-button-negative', 'click': function() {
						ui.hideModal();
						callReboot().then(function() {
							ui.addNotification(null, E('p', '路由器正在重启，请约 1 分钟后刷新页面。'), 'warning');
						});
					} }, '确认重启')
				])
			]);
		});

		root.querySelector('#mhProbeBtn').addEventListener('click', function() {
			var b = root.querySelector('#mhNatBadge');
			b.textContent = '检测中...';
			callProbe().then(function(res) {
				self.state.probe = res || {};
				self.updateProbeUI();
			});
		});

		root.querySelectorAll('#mhRangeSeg button').forEach(function(btn) {
			btn.addEventListener('click', function() {
				self.state.range = btn.getAttribute('data-r');
				root.querySelectorAll('#mhRangeSeg button').forEach(function(b) {
					b.classList.toggle('active', b === btn);
				});
				callHistory().then(function(h) {
					self.state.history = h || { m15: [], d1: [] };
					self.renderChart();
				});
			});
		});

		root.querySelectorAll('#mhClientSeg button').forEach(function(btn) {
			btn.addEventListener('click', function() {
				self.state.clientFilter = btn.getAttribute('data-f');
				self.state.clientsExpanded = false;
				root.querySelectorAll('#mhClientSeg button').forEach(function(b) {
					b.classList.toggle('active', b === btn);
				});
				self.renderClients();
			});
		});

		root.querySelector('#mhExpandBtn').addEventListener('click', function() {
			self.state.clientsExpanded = !self.state.clientsExpanded;
			self.renderClients();
		});

		// Click-to-copy on WAN IP & IPv6 prefix
		['#mhWanIp', '#mhIp6'].forEach(function(sel) {
			var el = root.querySelector(sel);
			if (!el) return;
			el.addEventListener('click', function() {
				var txt = (el.textContent || '').trim();
				if (!txt || txt === '-' || txt === '未获取') return;
				self.copyText(txt, sel === '#mhIp6' ? 'IPv6 前缀' : 'WAN IPv4');
			});
		});

		// Connections modal bindings
		root.querySelector('#mhConnModalBtn').addEventListener('click', function() {
			self.openConnModal();
		});
		root.querySelector('#mhConnCloseBtn').addEventListener('click', function() {
			self.closeConnModal();
		});
		root.querySelector('#mhConnModal').addEventListener('click', function(ev) {
			if (ev.target === ev.currentTarget) self.closeConnModal();
		});
		root.querySelector('#mhConnRefreshBtn').addEventListener('click', function() {
			self.loadConnections();
		});
		root.querySelectorAll('#mhConnProtoSeg button').forEach(function(btn) {
			btn.addEventListener('click', function() {
				self.state.connProto = btn.getAttribute('data-p');
				root.querySelectorAll('#mhConnProtoSeg button').forEach(function(b) {
					b.classList.toggle('active', b === btn);
				});
				self.renderConnModal();
			});
		});
		root.querySelector('#mhConnSearch').addEventListener('input', function(ev) {
			self.state.connQuery = (ev.target.value || '').trim().toLowerCase();
			self.renderConnModal();
		});
		root.querySelector('#mhConnChips').addEventListener('click', function(ev) {
			var chip = ev.target.closest ? ev.target.closest('[data-ip]') : null;
			if (!chip) return;
			self.state.connClientIp = chip.getAttribute('data-ip');
			self.renderConnModal();
		});

		// Client drawer bindings
		root.querySelector('#mhClientBody').addEventListener('click', function(ev) {
			var tr = ev.target.closest ? ev.target.closest('tr[data-mac]') : null;
			if (!tr) return;
			self.openClientDrawer(tr.getAttribute('data-mac'));
		});
		root.querySelector('#mhDrwCloseBtn').addEventListener('click', function() {
			self.closeClientDrawer();
		});
		root.querySelector('#mhDrawerBackdrop').addEventListener('click', function(ev) {
			if (ev.target === ev.currentTarget) self.closeClientDrawer();
		});

		var chartWrap = root.querySelector('#mhChartWrap');
		var tip = root.querySelector('#mhTooltip');
		chartWrap.addEventListener('mousemove', function(e) {
			var pts = self.getChartSeries();
			if (!pts.length) return;
			var rect = chartWrap.getBoundingClientRect();
			var relX = Math.max(0, Math.min(1, (e.clientX - rect.left - 44) / Math.max(1, rect.width - 56)));
			var idx = Math.round(relX * (pts.length - 1));
			var pt = pts[idx];
			tip.innerHTML = (pt.t ? fmtTime(pt.t) + ' &nbsp;|&nbsp; ' : '') +
				'下载: <strong>' + pt.rx.toFixed(2) + ' Mbps</strong> &nbsp;|&nbsp; 上传: <strong>' + pt.tx.toFixed(2) + ' Mbps</strong>';
			tip.style.opacity = '1';
			tip.style.left = Math.min(rect.width - 210, Math.max(8, e.clientX - rect.left + 12)) + 'px';
			tip.style.top = Math.max(6, e.clientY - rect.top - 36) + 'px';
		});
		chartWrap.addEventListener('mouseleave', function() { tip.style.opacity = '0'; });
	},

	onPoll: function() {
		var self = this;
		return Promise.all([
			callStatus(),
			(Math.random() < 0.35) ? callHistory().catch(function() { return null; }) : Promise.resolve(null)
		]).then(function(res) {
			if (res[0]) {
				self.computeDeltas(res[0]);
				self.state.status = res[0];
			}
			if (res[1]) self.state.history = res[1];
			self.updateView();
		});
	},

	computeDeltas: function(st) {
		var now = Date.now() / 1000;
		var wan = st.wan || {};
		if (this.state.prevTime !== null && now > this.state.prevTime) {
			var dt = now - this.state.prevTime;
			var drx = Math.max(0, (wan.rx_bytes || 0) - this.state.prevRx);
			var dtx = Math.max(0, (wan.tx_bytes || 0) - this.state.prevTx);
			this.state.rxBps = (drx * 8) / dt;
			this.state.txBps = (dtx * 8) / dt;
			this.state.liveSeries.push({
				t: Math.floor(now),
				rx: +(this.state.rxBps / 1000000).toFixed(2),
				tx: +(this.state.txBps / 1000000).toFixed(2)
			});
			if (this.state.liveSeries.length > 60) this.state.liveSeries.shift();
		}
		this.state.prevRx = wan.rx_bytes || 0;
		this.state.prevTx = wan.tx_bytes || 0;
		this.state.prevTime = now;

		var ticks = (st.board && st.board.cpu_ticks) || [];
		if (ticks.length >= 4) {
			if (this.state.prevTicks && this.state.prevTicks.length >= 4) {
				var tot = 0, idle = 0;
				for (var i = 0; i < ticks.length; i++) tot += (ticks[i] - (this.state.prevTicks[i] || 0));
				idle = (ticks[3] - this.state.prevTicks[3]) + ((ticks[4] || 0) - (this.state.prevTicks[4] || 0));
				if (tot > 0) this.state.cpuPct = Math.max(0, Math.min(100, Math.round(((tot - idle) / tot) * 100)));
			}
			this.state.prevTicks = ticks.slice();
		}
	},

	getChartSeries: function() {
		var h = this.state.history || {};
		if (this.state.range === 'd1') {
			return (h.d1 && h.d1.length >= 2) ? h.d1 : ((h.m15 && h.m15.length) ? h.m15 : this.state.liveSeries);
		}
		if (h.m15 && h.m15.length >= 2) return h.m15;
		return this.state.liveSeries.length >= 2 ? this.state.liveSeries : [{ t: Math.floor(Date.now()/1000)-5, rx: 0, tx: 0 }, { t: Math.floor(Date.now()/1000), rx: 0, tx: 0 }];
	},

	updateProbeUI: function() {
		var r = this.rootEl;
		var p = this.state.probe || {};
		var badge = r.querySelector('#mhNatBadge');
		badge.textContent = p.nat_type || '待检测';
		badge.className = 'mh-nat' + (p.nat_good ? ' good' : '');
		r.querySelector('#mhGwLat').textContent = (p.gateway_ms >= 0) ? (p.gateway_ms.toFixed(1) + ' ms') : '-';
	},

	updateView: function() {
		var r = this.rootEl;
		var s = this.state.status || {};
		var board = s.board || {};
		var wan = s.wan || {};
		var mem = s.memory || {};
		var st = s.storage || {};
		var ct = s.conntrack || {};
		var feat = s.features || {};
		var clients = s.clients || [];
		var onlineCnt = clients.filter(function(c) { return c.online; }).length;

		// Top & Banner
		r.querySelector('#mhModel').textContent = board.model || 'Xiaomi Mi Router 3 Pro';
		r.querySelector('#mhNetState').textContent = wan.up ? '网络正常' : 'WAN 未连接';
		r.querySelector('#mhOnlineBanner').textContent = onlineCnt + ' 台在线客户端';
		r.querySelector('#mhUptimeBanner').textContent = '已运行 ' + fmtUptime(board.uptime);
		r.querySelector('#mhReleaseBanner').textContent = board.release || '';

		// KPIs
		var rx = fmtRate(this.state.rxBps);
		var tx = fmtRate(this.state.txBps);
		r.querySelector('#mhRxVal').textContent = rx.val;
		r.querySelector('#mhRxUnit').textContent = rx.unit;
		r.querySelector('#mhTxVal').textContent = tx.val;
		r.querySelector('#mhTxUnit').textContent = tx.unit;
		r.querySelector('#mhWanDev').textContent = wan.device || 'pppoe-wan';
		r.querySelector('#mhSqmTag').textContent = feat.sqm_enabled ? ('SQM 限速 ' + feat.sqm_upload_m + 'M') : '';

		var ctPct = ct.max ? ((ct.count / ct.max) * 100) : 0;
		r.querySelector('#mhConnCnt').textContent = (ct.count || 0).toLocaleString();
		r.querySelector('#mhConnMax').textContent = '/ ' + (ct.max || 56320).toLocaleString();
		r.querySelector('#mhConnBar').style.width = Math.max(2, Math.min(100, ctPct)).toFixed(1) + '%';
		r.querySelector('#mhConnPct').textContent = ctPct.toFixed(1) + '%';
		r.querySelector('#mhFcMini').textContent = feat.fullcone ? 'FullCone 已开' : '';

		this.updateProbeUI();

		// WAN Info
		r.querySelector('#mhWanProto').textContent = '● ' + (wan.proto || 'pppoe').toUpperCase();
		r.querySelector('#mhWanIp').textContent = wan.ip4 || '-';
		r.querySelector('#mhWanGw').textContent = wan.gateway || '-';
		r.querySelector('#mhDnsLabel').textContent = wan.dns_label || '-';
		r.querySelector('#mhIp6').textContent = wan.ip6_prefix || '未获取';

		// Router Status
		r.querySelector('#mhLoadLbl').textContent = '负载 ' + (board.load || 0).toFixed(2);
		r.querySelector('#mhCpuPct').textContent = this.state.cpuPct + '%';
		r.querySelector('#mhCpuBar').style.width = this.state.cpuPct + '%';
		r.querySelector('#mhCpuCores').textContent = (board.cpu_cores || 4) + ' 线程';

		var memPct = mem.total_kb ? Math.round((mem.used_kb / mem.total_kb) * 100) : 0;
		r.querySelector('#mhMemPct').textContent = memPct + '%';
		r.querySelector('#mhMemBar').style.width = memPct + '%';
		r.querySelector('#mhMemDet').textContent = fmtMB(mem.used_kb) + ' / ' + fmtMB(mem.total_kb);

		var stPct = st.total_kb ? Math.round((st.used_kb / st.total_kb) * 100) : 0;
		r.querySelector('#mhStPct').textContent = stPct + '%';
		r.querySelector('#mhStBar').style.width = stPct + '%';
		r.querySelector('#mhStDet').textContent = '剩余 ' + fmtMB(st.avail_kb);

		// Temps
		var temps = s.temps || [];
		r.querySelector('#mhTempRow').innerHTML = temps.map(function(t) {
			var pct = Math.max(10, Math.min(100, Math.round((t.temp_c / 85) * 100)));
			return '<div class="mh-temp-chip"><div style="display:flex;justify-content:space-between;"><span style="color:var(--text-secondary)">' +
				t.label + '</span><strong>' + t.temp_c.toFixed(1) + '°C</strong></div><div class="mh-temp-bar"><div class="mh-temp-fill" style="width:' + pct + '%"></div></div></div>';
		}).join('');

		// Features
		r.querySelector('#mhFeatGrid').innerHTML = [
			'<div class="mh-feat ' + (feat.flow_offloading ? 'mh-f-amber' : 'mh-f-muted') + '"><div class="fk">流量加速</div><div class="fv">● ' + (feat.flow_offloading ? '软件卸载' : '未开启') + '</div></div>',
			'<div class="mh-feat ' + (feat.congestion === 'bbr' ? 'mh-f-green' : 'mh-f-muted') + '"><div class="fk">拥塞控制</div><div class="fv">● ' + (feat.congestion || 'cubic').toUpperCase() + '</div></div>',
			'<div class="mh-feat ' + (feat.fullcone ? 'mh-f-blue' : 'mh-f-muted') + '"><div class="fk">FullCone NAT</div><div class="fv">● ' + (feat.fullcone ? '已开启' : '未开启') + '</div></div>',
			'<div class="mh-feat ' + (feat.sqm_enabled ? 'mh-f-purple' : 'mh-f-muted') + '"><div class="fk">SQM CAKE</div><div class="fv">● ' + (feat.sqm_enabled ? ('上行 ' + feat.sqm_upload_m + 'M') : '未开启') + '</div></div>'
		].join('');

		// Wireless
		var wf = s.wireless || [];
		r.querySelector('#mhWifiList').innerHTML = wf.map(function(w) {
			var cls = w.band === '5G' ? 'mh-band-5g' : 'mh-band-24g';
			return '<div class="mh-wifi-item"><div style="display:flex;align-items:center;gap:10px;"><div class="mh-band ' + cls + '">' + escHtml(w.band) +
				'</div><div><div style="font-weight:700;font-size:12.5px;">' + escHtml(w.ssid) + ' <span style="font-size:10.5px;color:var(--text-muted);font-weight:500;">' + escHtml(w.encryption) + '</span></div>' +
				'<div style="font-size:11px;color:var(--text-muted);">信道 ' + escHtml(w.channel) + ' · ' + escHtml(w.mode) + ' · ' + escHtml(w.width) + '</div></div></div>' +
				'<div style="font-weight:700;font-size:12.5px;">' + escHtml(w.clients) + ' 台</div></div>';
		}).join('');

		// Ports
		var ports = s.ports || [];
		var upPorts = ports.filter(function(p) { return p.up; }).length;
		r.querySelector('#mhPortSummary').textContent = '已连接 ' + upPorts + ' / ' + ports.length;
		r.querySelector('#mhPortsGrid').innerHTML = ports.map(function(p) {
			return '<div class="mh-port' + (p.up ? ' up' : '') + '"><div class="mh-port-ico">' + portIconHtml(p.type) +
				'</div><div><div style="font-size:12px;font-weight:700;line-height:1.2;">' + escHtml(p.name) + '</div><div class="mh-port-spd">' + escHtml(p.speed) + '</div></div></div>';
		}).join('');

		this.renderClients();
		this.renderChart();
		if (this.state.drawerMac) this.updateDrawerHeaderOnly();
	},

	showToast: function(msg) {
		var toast = this.rootEl && this.rootEl.querySelector('#mhToast');
		if (!toast) return;
		toast.textContent = msg;
		toast.classList.add('show');
		clearTimeout(this._toastTimer);
		this._toastTimer = setTimeout(function() {
			toast.classList.remove('show');
		}, 1800);
	},

	copyText: function(text, label) {
		var self = this;
		var done = function() {
			self.showToast('已复制' + (label ? ' ' + label : '') + '：' + text);
		};
		if (navigator.clipboard && navigator.clipboard.writeText && window.isSecureContext) {
			navigator.clipboard.writeText(text).then(done).catch(function() {
				self.fallbackCopy(text, done);
			});
		} else {
			this.fallbackCopy(text, done);
		}
	},

	fallbackCopy: function(text, cb) {
		var ta = document.createElement('textarea');
		ta.value = text;
		ta.style.position = 'fixed';
		ta.style.left = '-9999px';
		ta.style.top = '0';
		document.body.appendChild(ta);
		ta.focus();
		ta.select();
		try {
			if (document.execCommand('copy') && cb) cb();
		} catch (e) {}
		document.body.removeChild(ta);
	},

	openConnModal: function() {
		var modal = this.rootEl.querySelector('#mhConnModal');
		if (!modal) return;
		this.state.connClientIp = 'all';
		this.state.connProto = 'all';
		this.state.connQuery = '';
		this.rootEl.querySelector('#mhConnSearch').value = '';
		this.rootEl.querySelectorAll('#mhConnProtoSeg button').forEach(function(b) {
			b.classList.toggle('active', b.getAttribute('data-p') === 'all');
		});
		modal.classList.add('open');
		this.loadConnections();
	},

	closeConnModal: function() {
		var modal = this.rootEl && this.rootEl.querySelector('#mhConnModal');
		if (modal) modal.classList.remove('open');
	},

	loadConnections: function() {
		var self = this;
		var sub = this.rootEl.querySelector('#mhConnModalSub');
		if (sub) sub.textContent = '正在读取内核连接表...';
		callConnections().then(function(res) {
			self.state.connData = res || { total: 0, by_client: [], items: [], truncated: false };
			self.renderConnModal();
		}).catch(function() {
			if (sub) sub.textContent = '读取连接表失败';
		});
	},

	renderConnModal: function() {
		var d = this.state.connData;
		if (!d) return;
		var r = this.rootEl;
		var sub = r.querySelector('#mhConnModalSub');
		var chipsEl = r.querySelector('#mhConnChips');
		var tbody = r.querySelector('#mhConnTbody');
		var truncEl = r.querySelector('#mhConnTruncHint');

		var proto = this.state.connProto;
		var cip = this.state.connClientIp;
		var q = this.state.connQuery;

		var byClient = d.by_client || [];
		var chipHtml = '<button type="button" class="mh-chip' + (cip === 'all' ? ' active' : '') + '" data-ip="all">全部终端</button>';
		for (var i = 0; i < byClient.length; i++) {
			var c = byClient[i];
			chipHtml += '<button type="button" class="mh-chip' + (cip === c.ip ? ' active' : '') + '" data-ip="' + escHtml(c.ip) + '">' +
				escHtml(c.name) + ' <span>' + c.count + '</span></button>';
		}
		chipsEl.innerHTML = chipHtml;

		var items = (d.items || []).filter(function(it) {
			if (proto !== 'all' && it.proto !== proto) return false;
			if (cip !== 'all' && it.src !== cip && it.dst !== cip) return false;
			if (q) {
				var hay = ((it.client_name || '') + ' ' + it.src + ':' + it.sport + ' ' + it.dst + ':' + it.dport + ' ' + it.proto + ' ' + it.state).toLowerCase();
				if (hay.indexOf(q) === -1) return false;
			}
			return true;
		});

		sub.textContent = '总活动跟踪 ' + (d.total || 0).toLocaleString() + ' 条 · 当前筛选 ' + items.length + ' 条';
		truncEl.textContent = d.truncated ? '为保持路由器流畅，明细最多展示前 500 条高优先连接' : '按需读取 · 零后台常驻开销';

		if (!items.length) {
			tbody.innerHTML = '<tr><td colspan="3" style="text-align:center;color:var(--text-muted);padding:20px;">没有匹配的连接记录</td></tr>';
			return;
		}

		tbody.innerHTML = items.slice(0, 250).map(function(it) {
			var pCls = it.proto === 'tcp' ? 'mh-proto-tcp' : (it.proto === 'udp' ? 'mh-proto-udp' : 'mh-proto-other');
			var stTxt = it.state ? (' <span class="mh-conn-st">' + escHtml(it.state) + '</span>') : '';
			var srcAddr = escHtml(it.src) + (it.sport ? (':' + escHtml(it.sport)) : '');
			var dstAddr = escHtml(it.dst) + (it.dport ? (':' + escHtml(it.dport)) : '');
			var cli = it.client_name ? ('<div class="mh-conn-cname">' + escHtml(it.client_name) + '</div>') : '';
			return '<tr>' +
				'<td><span class="mh-proto ' + pCls + '">' + escHtml((it.proto || '').toUpperCase()) + '</span>' + stTxt + '</td>' +
				'<td>' + cli + '<div class="mh-mono">' + srcAddr + '</div></td>' +
				'<td class="mh-mono">' + dstAddr + '</td>' +
				'</tr>';
		}).join('');
	},

	findClientByMac: function(mac) {
		var all = (this.state.status && this.state.status.clients) || [];
		for (var i = 0; i < all.length; i++) {
			if (all[i].mac === mac) return all[i];
		}
		return null;
	},

	updateDrawerHeaderOnly: function() {
		var c = this.findClientByMac(this.state.drawerMac);
		if (!c) return;
		var titleEl = this.rootEl.querySelector('#mhDrwTitle');
		var subEl = this.rootEl.querySelector('#mhDrwSub');
		if (titleEl) titleEl.textContent = c.name || c.ip;
		if (subEl) subEl.textContent = (c.online ? '在线' : '离线') + ' · ' + c.conn + (c.is_static ? ' · 已绑定静态 IP' : '');
	},

	openClientDrawer: function(mac) {
		var self = this;
		var c = this.findClientByMac(mac);
		if (!c) return;
		this.state.drawerMac = mac;

		var r = this.rootEl;
		r.querySelector('#mhDrwIcon').innerHTML = devIconHtml(c.conn);
		this.updateDrawerHeaderOnly();

		var sq = signalQuality(c.signal);
		var isWifi = (c.conn === '5 GHz' || c.conn === '2.4 GHz');
		var rateTxt = isWifi
			? ((c.tx_mbps ? c.tx_mbps.toFixed(0) : '-') + ' / ' + (c.rx_mbps ? c.rx_mbps.toFixed(0) : '-') + ' Mbps')
			: (c.online ? '千兆 / 百兆有线' : '-');
		var sigTxt = isWifi && c.signal
			? (c.signal + ' dBm · ' + sq.text + (c.snr ? (' (SNR ' + c.snr + ')') : ''))
			: '-';

		var defName = c.static_name || (c.name && c.name !== c.ip ? c.name.replace(/[^A-Za-z0-9._-]/g, '-') : '');
		var defIp = c.static_ip || c.ip || '';

		var body = r.querySelector('#mhDrwBody');
		body.innerHTML = [
			'<div class="mh-drw-sec">',
			'  <div class="mh-drw-sec-title">连接与链路详情</div>',
			'  <div class="mh-kv-row"><span class="mh-kv-k">当前 IPv4</span><span class="mh-kv-v mh-copyable" id="mhDrwCopyIp" title="点击复制">' + escHtml(c.ip) + '</span></div>',
			'  <div class="mh-kv-row"><span class="mh-kv-k">MAC 地址</span><span class="mh-kv-v mh-copyable mh-mono" id="mhDrwCopyMac" title="点击复制">' + escHtml(c.mac.toUpperCase()) + '</span></div>',
			'  <div class="mh-kv-row"><span class="mh-kv-k">接入方式</span><span class="mh-kv-v">' + escHtml(c.conn) + '</span></div>',
			(isWifi ? ('  <div class="mh-kv-row"><span class="mh-kv-k">信号质量</span><span class="mh-kv-v">' + escHtml(sigTxt) + '</span></div>') : ''),
			'  <div class="mh-kv-row"><span class="mh-kv-k">协商速率 (TX/RX)</span><span class="mh-kv-v">' + escHtml(rateTxt) + '</span></div>',
			'  <div class="mh-kv-row"><span class="mh-kv-k">DHCP 剩余租期</span><span class="mh-kv-v">' + escHtml(fmtLease(c.lease_rem)) + '</span></div>',
			'</div>',

			'<div class="mh-drw-sec">',
			'  <div class="mh-drw-sec-title">静态 IP 分配（DHCP 绑定）</div>',
			'  <div class="mh-drw-form">',
			'    <label class="mh-drw-label">设备备注名称（仅支持字母、数字、._-）</label>',
			'    <input type="text" class="mh-drw-input" id="mhDrwNameIn" maxlength="63" placeholder="例如 My-iPhone" value="' + escHtml(defName) + '">',
			'    <label class="mh-drw-label">固定 IPv4 地址</label>',
			'    <input type="text" class="mh-drw-input mh-mono" id="mhDrwIpIn" placeholder="例如 192.168.1.50" value="' + escHtml(defIp) + '">',
			'    <div class="mh-drw-err" id="mhDrwErr"></div>',
			'    <div class="mh-drw-actions">',
			'      <button type="button" class="btn cbi-button-apply" id="mhDrwSaveBtn">保存静态 IP</button>',
			(c.is_static ? '      <button type="button" class="btn cbi-button-negative" id="mhDrwUnbindBtn">解除绑定</button>' : ''),
			'    </div>',
			'    <div class="mh-drw-hint">仅修改 /etc/config/dhcp 并温和重载 dnsmasq，不会中断当前网络连接。</div>',
			'  </div>',
			'</div>'
		].join('');

		body.querySelector('#mhDrwCopyIp').addEventListener('click', function() {
			self.copyText(c.ip, '设备 IP');
		});
		body.querySelector('#mhDrwCopyMac').addEventListener('click', function() {
			self.copyText(c.mac.toUpperCase(), 'MAC 地址');
		});

		var errBox = body.querySelector('#mhDrwErr');
		var saveBtn = body.querySelector('#mhDrwSaveBtn');
		saveBtn.addEventListener('click', function() {
			var newName = (body.querySelector('#mhDrwNameIn').value || '').trim();
			var newIp = (body.querySelector('#mhDrwIpIn').value || '').trim();
			errBox.textContent = '';
			saveBtn.disabled = true;
			saveBtn.textContent = '保存中...';
			callSetStaticIp('set', c.mac, newIp, newName).then(function(res) {
				saveBtn.disabled = false;
				saveBtn.textContent = '保存静态 IP';
				if (res && res.ok) {
					self.showToast('静态 IP 已保存：' + newIp);
					callStatus().then(function(st) {
						if (st) {
							self.state.status = st;
							self.updateView();
							self.openClientDrawer(c.mac);
						}
					});
				} else {
					errBox.textContent = (res && res.error) ? res.error : '保存失败，请检查输入格式';
				}
			}).catch(function() {
				saveBtn.disabled = false;
				saveBtn.textContent = '保存静态 IP';
				errBox.textContent = '请求失败，请检查路由器连接或权限';
			});
		});

		var unbindBtn = body.querySelector('#mhDrwUnbindBtn');
		if (unbindBtn) {
			unbindBtn.addEventListener('click', function() {
				errBox.textContent = '';
				unbindBtn.disabled = true;
				unbindBtn.textContent = '解除中...';
				callSetStaticIp('remove', c.mac, '', '').then(function(res) {
					unbindBtn.disabled = false;
					unbindBtn.textContent = '解除绑定';
					if (res && res.ok) {
						self.showToast('已解除静态 IP 绑定');
						callStatus().then(function(st) {
							if (st) {
								self.state.status = st;
								self.updateView();
								self.openClientDrawer(c.mac);
							}
						});
					} else {
						errBox.textContent = (res && res.error) ? res.error : '解除失败';
					}
				}).catch(function() {
					unbindBtn.disabled = false;
					unbindBtn.textContent = '解除绑定';
					errBox.textContent = '请求失败';
				});
			});
		}

		r.querySelector('#mhDrawerBackdrop').classList.add('open');
	},

	closeClientDrawer: function() {
		this.state.drawerMac = null;
		var bd = this.rootEl && this.rootEl.querySelector('#mhDrawerBackdrop');
		if (bd) bd.classList.remove('open');
	},

	renderClients: function() {
		var r = this.rootEl;
		var all = (this.state.status && this.state.status.clients) || [];
		var onList = all.filter(function(c) { return c.online; });
		var offList = all.filter(function(c) { return !c.online; });
		r.querySelector('#mhOnlineTab').textContent = '在线 ' + onList.length;
		r.querySelector('#mhOfflineTab').textContent = '离线 ' + offList.length;

		var list = (this.state.clientFilter === 'online') ? onList : offList;
		var maxDefault = 8;
		var shown = this.state.clientsExpanded ? list : list.slice(0, maxDefault);
		var tbody = r.querySelector('#mhClientBody');
		if (!shown.length) {
			tbody.innerHTML = '<tr><td colspan="4" style="text-align:center;color:var(--text-muted);padding:16px;">暂无设备</td></tr>';
		} else {
			tbody.innerHTML = shown.map(function(c) {
				var stPill = c.online
					? '<span class="mh-pill-green">活跃</span>'
					: '<span class="mh-pill-green" style="background:var(--bg-subtle);color:var(--text-muted);">离线</span>';
				var staticTag = c.is_static ? '<span class="mh-tag-static">静态</span>' : '';
				var linkDet = c.detail;
				if ((c.conn === '5 GHz' || c.conn === '2.4 GHz') && c.tx_mbps > 0) {
					linkDet = c.detail + ' · ' + Math.round(c.tx_mbps) + 'M';
				}
				return '<tr class="mh-client-row" data-mac="' + escHtml(c.mac) + '" title="点击查看详情或分配静态 IP">' +
					'<td><div class="mh-dev"><div class="mh-dev-ico">' + devIconHtml(c.conn) + '</div><div><div class="mh-dev-name">' + escHtml(c.name) + staticTag + '</div><div class="mh-dev-ip">' + escHtml(c.ip) + '</div></div></div></td>' +
					'<td style="color:var(--text-secondary);font-size:12px;">' + escHtml(c.conn) + '</td>' +
					'<td style="color:var(--text-secondary);font-weight:600;font-variant-numeric:tabular-nums;">' + escHtml(linkDet) + '</td>' +
					'<td>' + stPill + '</td>' +
					'</tr>';
			}).join('');
		}
		var expBtn = r.querySelector('#mhExpandBtn');
		if (list.length <= maxDefault) {
			expBtn.style.display = 'none';
		} else {
			expBtn.style.display = '';
			expBtn.textContent = this.state.clientsExpanded
				? '收起客户端列表'
				: '展开全部' + (this.state.clientFilter === 'online' ? '在线' : '离线') + '客户端 (共 ' + list.length + ' 台)';
		}
	},

	renderChart: function() {
		var svg = this.rootEl.querySelector('#mhChartSvg');
		if (!svg) return;
		var pts = this.getChartSeries();
		var W = 700, H = 144, padL = 44, padR = 12, padT = 10, padB = 22;
		var plotW = W - padL - padR, plotH = H - padT - padB;
		var maxV = 5;
		for (var i = 0; i < pts.length; i++) {
			if (pts[i].rx > maxV) maxV = pts[i].rx;
			if (pts[i].tx > maxV) maxV = pts[i].tx;
		}
		maxV = Math.ceil(maxV / 5) * 5;

		var cs = getComputedStyle(document.documentElement);
		var gridC = cs.getPropertyValue('--border-soft').trim() || '#eee';
		var txtC = cs.getPropertyValue('--text-muted').trim() || '#888';
		var teal = cs.getPropertyValue('--teal').trim() || '#14969e';
		var indigo = cs.getPropertyValue('--indigo').trim() || '#6366c9';

		var html = '<defs>' +
			'<linearGradient id="mhRxG" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stop-color="' + teal + '" stop-opacity="0.22"/><stop offset="100%" stop-color="' + teal + '" stop-opacity="0.01"/></linearGradient>' +
			'<linearGradient id="mhTxG" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stop-color="' + indigo + '" stop-opacity="0.16"/><stop offset="100%" stop-color="' + indigo + '" stop-opacity="0.01"/></linearGradient>' +
			'</defs>';

		for (var g = 0; g <= 4; g++) {
			var y = padT + (plotH * g) / 4;
			var v = Math.round(maxV - (maxV * g) / 4);
			html += '<line x1="' + padL + '" y1="' + y + '" x2="' + (W - padR) + '" y2="' + y + '" stroke="' + gridC + '" stroke-width="1"/>';
			html += '<text x="' + (padL - 6) + '" y="' + (y + 4) + '" text-anchor="end" fill="' + txtC + '" font-size="11">' + v + 'M</text>';
		}

		var denom = Math.max(1, pts.length - 1);
		var rxCoords = [], txCoords = [];
		for (var k = 0; k < pts.length; k++) {
			var x = padL + (plotW * k) / denom;
			var yRx = padT + plotH - (pts[k].rx / maxV) * plotH;
			var yTx = padT + plotH - (pts[k].tx / maxV) * plotH;
			rxCoords.push(x.toFixed(1) + ',' + yRx.toFixed(1));
			txCoords.push(x.toFixed(1) + ',' + yTx.toFixed(1));
		}

		// 5 time labels
		for (var tIdx = 0; tIdx < 5; tIdx++) {
			var si = Math.round((tIdx / 4) * denom);
			var lx = padL + (plotW * tIdx) / 4;
			html += '<text x="' + lx.toFixed(1) + '" y="' + (H - 5) + '" text-anchor="middle" fill="' + txtC + '" font-size="11">' + fmtTime(pts[si].t) + '</text>';
		}

		var baseY = padT + plotH;
		html += '<polygon points="' + padL + ',' + baseY + ' ' + rxCoords.join(' ') + ' ' + (W - padR) + ',' + baseY + '" fill="url(#mhRxG)"/>';
		html += '<polygon points="' + padL + ',' + baseY + ' ' + txCoords.join(' ') + ' ' + (W - padR) + ',' + baseY + '" fill="url(#mhTxG)"/>';
		html += '<polyline fill="none" stroke="' + teal + '" stroke-width="2" stroke-linejoin="round" points="' + rxCoords.join(' ') + '"/>';
		html += '<polyline fill="none" stroke="' + indigo + '" stroke-width="1.8" stroke-linejoin="round" points="' + txCoords.join(' ') + '"/>';
		svg.innerHTML = html;
	}
});
