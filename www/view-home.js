'use strict';
'require view';
'require rpc';
'require poll';
'require ui';

var callStatus = rpc.declare({ object: 'luci.minimal', method: 'status', expect: {} });
var callHistory = rpc.declare({ object: 'luci.minimal', method: 'history', expect: {} });
var callProbe = rpc.declare({ object: 'luci.minimal', method: 'probe', expect: {} });
var callReboot = rpc.declare({ object: 'system', method: 'reboot' });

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
			liveSeries: []
		};

		var root = E('div', { 'class': 'mh-root' });
		this.rootEl = root;
		this.buildSkeleton(root);
		this.updateView();

		window.addEventListener('minimal-theme-change', function() {
			self.renderChart();
		});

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
			'    <div class="mh-kpi-lbl"><span>当前连接</span><a class="mh-clink" href="' + L.url('admin/status/realtime/connections') + '">查看明细 ›</a></div>',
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
			'    <div class="mh-kv-row"><span class="mh-kv-k">WAN IPv4</span><span class="mh-kv-v" id="mhWanIp">-</span></div>',
			'    <div class="mh-kv-row"><span class="mh-kv-k">默认网关</span><span class="mh-kv-v" id="mhWanGw">-</span></div>',
			'    <div class="mh-kv-row"><span class="mh-kv-k">网关延迟</span><span class="mh-pill-green" id="mhGwLat">-</span></div>',
			'    <div class="mh-kv-row"><span class="mh-kv-k">DNS 架构</span><span class="mh-kv-v" id="mhDnsLabel">-</span></div>',
			'    <div class="mh-kv-row"><span class="mh-kv-k">IPv6 前缀</span><span class="mh-kv-v" style="color:var(--teal)" id="mhIp6">-</span></div>',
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
			'</div>'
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
			return '<div class="mh-wifi-item"><div style="display:flex;align-items:center;gap:10px;"><div class="mh-band ' + cls + '">' + w.band +
				'</div><div><div style="font-weight:700;font-size:12.5px;">' + w.ssid + ' <span style="font-size:10.5px;color:var(--text-muted);font-weight:500;">' + w.encryption + '</span></div>' +
				'<div style="font-size:11px;color:var(--text-muted);">信道 ' + w.channel + ' · ' + w.mode + ' · ' + w.width + '</div></div></div>' +
				'<div style="font-weight:700;font-size:12.5px;">' + w.clients + ' 台</div></div>';
		}).join('');

		// Ports
		var ports = s.ports || [];
		var upPorts = ports.filter(function(p) { return p.up; }).length;
		r.querySelector('#mhPortSummary').textContent = '已连接 ' + upPorts + ' / ' + ports.length;
		r.querySelector('#mhPortsGrid').innerHTML = ports.map(function(p) {
			return '<div class="mh-port' + (p.up ? ' up' : '') + '"><div class="mh-port-ico">' + portIconHtml(p.type) +
				'</div><div><div style="font-size:12px;font-weight:700;line-height:1.2;">' + p.name + '</div><div class="mh-port-spd">' + p.speed + '</div></div></div>';
		}).join('');

		this.renderClients();
		this.renderChart();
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
				return '<tr>' +
					'<td><div class="mh-dev"><div class="mh-dev-ico">' + devIconHtml(c.conn) + '</div><div><div class="mh-dev-name">' + c.name + '</div><div class="mh-dev-ip">' + c.ip + '</div></div></div></td>' +
					'<td style="color:var(--text-secondary);font-size:12px;">' + c.conn + '</td>' +
					'<td style="color:var(--text-secondary);font-weight:600;font-variant-numeric:tabular-nums;">' + c.detail + '</td>' +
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
