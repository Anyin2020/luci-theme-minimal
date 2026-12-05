'use strict';
'require baseclass';
'require ui';

function iconSvg(name) {
	var paths = {
		home: '<path d="M3 10.5 12 3l9 7.5"/><path d="M5 9.5V20h14V9.5"/>',
		dashboard: '<rect x="3" y="3" width="7" height="7" rx="1.5"/><rect x="14" y="3" width="7" height="7" rx="1.5"/><rect x="14" y="14" width="7" height="7" rx="1.5"/><rect x="3" y="14" width="7" height="7" rx="1.5"/>',
		status: '<polyline points="22 12 18 12 15 21 9 3 6 12 2 12"/>',
		system: '<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9c.26.6.85 1 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z"/>',
		services: '<polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2"/>',
		network: '<circle cx="12" cy="5" r="2.5"/><circle cx="5" cy="19" r="2.5"/><circle cx="19" cy="19" r="2.5"/><path d="M12 7.5V12m0 0-5.5 5m5.5-5 5.5 5"/>',
		vpn: '<path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/>',
		nas: '<rect x="2" y="4" width="20" height="7" rx="2"/><rect x="2" y="13" width="20" height="7" rx="2"/>',
		logout: '<path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4"/><polyline points="16 17 21 12 16 7"/><line x1="21" y1="12" x2="9" y2="12"/>'
	};
	var p = paths[name] || '<circle cx="12" cy="12" r="3"/>';
	var wrap = document.createElement('span');
	wrap.className = 'minimal-nav-icon';
	wrap.innerHTML = '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">' + p + '</svg>';
	return wrap;
}

return baseclass.extend({
	__init__: function() {
		this.initThemeToggle();
		this.initSidebarCollapse();
		this.initMobileDrawer();
		ui.menu.load().then(L.bind(this.render, this));
	},

	initSidebarCollapse: function() {
		var self = this;
		var btn = document.getElementById('minimalCollapseBtn');
		var closePopover = function() {
			document.querySelectorAll('.minimal-nav-group.popover-open').forEach(function(el) {
				el.classList.remove('popover-open');
				var sub = el.querySelector('.minimal-submenu');
				if (sub) {
					sub.style.top = '';
					sub.style.maxHeight = '';
				}
			});
		};
		this.closePopover = closePopover;

		if (btn) {
			btn.addEventListener('click', function() {
				var cur = document.documentElement.getAttribute('data-sidebar') === 'collapsed';
				var next = cur ? 'expanded' : 'collapsed';
				if (next === 'collapsed') {
					document.documentElement.setAttribute('data-sidebar', 'collapsed');
				} else {
					document.documentElement.removeAttribute('data-sidebar');
				}
				closePopover();
				try { localStorage.setItem('minimal-sidebar', next); } catch (e) {}
			});
		}

		document.addEventListener('click', function(ev) {
			if (!ev.target.closest || !ev.target.closest('.minimal-sidebar')) {
				closePopover();
			}
		});
		document.addEventListener('keydown', function(ev) {
			if (ev.key === 'Escape') closePopover();
		});
	},

	initThemeToggle: function() {
		var lightBtn = document.getElementById('minimalLightBtn');
		var darkBtn = document.getElementById('minimalDarkBtn');
		var apply = function(mode) {
			document.documentElement.setAttribute('data-theme', mode);
			document.documentElement.setAttribute('data-darkmode', mode === 'dark' ? 'true' : 'false');
			try { localStorage.setItem('minimal-theme', mode); } catch (e) {}
			if (lightBtn) lightBtn.classList.toggle('active', mode === 'light');
			if (darkBtn) darkBtn.classList.toggle('active', mode === 'dark');
			window.dispatchEvent(new CustomEvent('minimal-theme-change', { detail: mode }));
		};
		var cur = document.documentElement.getAttribute('data-theme') || 'light';
		if (lightBtn) {
			lightBtn.classList.toggle('active', cur === 'light');
			lightBtn.addEventListener('click', function() { apply('light'); });
		}
		if (darkBtn) {
			darkBtn.classList.toggle('active', cur === 'dark');
			darkBtn.addEventListener('click', function() { apply('dark'); });
		}
	},

	initMobileDrawer: function() {
		var toggle = document.getElementById('minimalMenuToggle');
		var sidebar = document.getElementById('minimalSidebar');
		var backdrop = document.getElementById('minimalBackdrop');
		if (!toggle || !sidebar || !backdrop) return;
		var close = function() {
			sidebar.classList.remove('open');
			backdrop.classList.remove('open');
		};
		toggle.addEventListener('click', function() {
			sidebar.classList.toggle('open');
			backdrop.classList.toggle('open');
		});
		backdrop.addEventListener('click', close);
	},

	render: function(tree) {
		var node = tree, url = '';
		this.renderModeMenu(tree);
		if (L.env.dispatchpath.length >= 3) {
			for (var i = 0; i < 3 && node; i++) {
				node = node.children ? node.children[L.env.dispatchpath[i]] : null;
				url = url + (url ? '/' : '') + L.env.dispatchpath[i];
			}
			if (node) this.renderTabMenu(node, url);
		}
	},

	renderTabMenu: function(tree, url, level) {
		var container = document.querySelector('#tabmenu');
		if (!container) return E([]);
		var ul = E('ul', { 'class': 'tabs' });
		var children = ui.menu.getChildren(tree);
		var activeNode = null;
		for (var i = 0; i < children.length; i++) {
			var isActive = (L.env.dispatchpath[3 + (level || 0)] == children[i].name);
			var cls = 'tabmenu-item-' + children[i].name + (isActive ? ' active' : '');
			ul.appendChild(E('li', { 'class': cls }, [
				E('a', { 'href': L.url(url, children[i].name) }, [ _(children[i].title) ])
			]));
			if (isActive) activeNode = children[i];
		}
		if (ul.children.length == 0) return E([]);
		container.appendChild(ul);
		container.style.display = '';
		if (activeNode) this.renderTabMenu(activeNode, url + '/' + activeNode.name, (level || 0) + 1);
		return ul;
	},

	renderMainMenu: function(tree, url) {
		var ul = document.querySelector('#topmenu');
		if (!ul) return;
		ul.innerHTML = '';
		var children = ui.menu.getChildren(tree);
		// Always pin "home" at the very top of the sidebar
		children.sort(function(a, b) {
			if (a.name === 'home') return -1;
			if (b.name === 'home') return 1;
			return (a.order || 999) - (b.order || 999);
		});
		var curTop = L.env.dispatchpath[1] || '';
		var curSub = L.env.dispatchpath[2] || '';

		var self = this;
		for (var i = 0; i < children.length; i++) {
			var item = children[i];
			var subChildren = ui.menu.getChildren(item);
			var isTopActive = (curTop === item.name);
			var itemTitle = _(item.title);

			if (subChildren.length > 0) {
				var subUl = E('ul', { 'class': 'minimal-submenu' });
				for (var j = 0; j < subChildren.length; j++) {
					var sub = subChildren[j];
					var isSubActive = isTopActive && (curSub === sub.name);
					subUl.appendChild(E('li', { 'class': isSubActive ? 'active' : null }, [
						E('a', { 'href': L.url(url, item.name, sub.name) }, [ _(sub.title) ])
					]));
				}
				var chev = document.createElement('span');
				chev.className = 'minimal-nav-chev';
				chev.innerHTML = '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polyline points="9 18 15 12 9 6"/></svg>';

				var li = E('li', { 'class': 'minimal-nav-group' + (isTopActive ? ' open' : '') }, [
					E('a', {
						'class': 'minimal-nav-link' + (isTopActive ? ' active-parent' : ''),
						'href': '#',
						'title': itemTitle,
						'click': function(ev) {
							ev.preventDefault();
							var parentLi = ev.currentTarget.parentNode;
							var isCollapsed = document.documentElement.getAttribute('data-sidebar') === 'collapsed' && window.innerWidth > 820;
							if (isCollapsed) {
								var wasOpen = parentLi.classList.contains('popover-open');
								if (self.closePopover) self.closePopover();
								if (!wasOpen) {
									parentLi.classList.add('popover-open');
									var sub = parentLi.querySelector('.minimal-submenu');
									if (sub) {
										var rect = ev.currentTarget.getBoundingClientRect();
										var maxTop = Math.max(12, window.innerHeight - 280);
										sub.style.top = Math.min(rect.top, maxTop) + 'px';
										sub.style.maxHeight = Math.max(180, window.innerHeight - Math.min(rect.top, maxTop) - 16) + 'px';
									}
								}
							} else {
								parentLi.classList.toggle('open');
							}
						}
					}, [
						E('span', { 'class': 'minimal-nav-left' }, [ iconSvg(item.name), E('span', { 'class': 'minimal-nav-label' }, [ itemTitle ]) ]),
						chev
					]),
					subUl
				]);
				ul.appendChild(li);
			} else {
				ul.appendChild(E('li', { 'class': 'minimal-nav-single' }, [
					E('a', {
						'class': 'minimal-nav-link' + (isTopActive ? ' active' : ''),
						'href': L.url(url, item.name),
						'title': itemTitle
					}, [
						E('span', { 'class': 'minimal-nav-left' }, [ iconSvg(item.name), E('span', { 'class': 'minimal-nav-label' }, [ itemTitle ]) ])
					])
				]));
			}
		}
		ul.style.display = '';
	},

	renderModeMenu: function(tree) {
		var ul = document.querySelector('#modemenu');
		var children = ui.menu.getChildren(tree);
		for (var i = 0; i < children.length; i++) {
			var isActive = (L.env.requestpath.length ? children[i].name == L.env.requestpath[0] : i == 0);
			if (ul) {
				ul.appendChild(E('li', { 'class': isActive ? 'active' : null }, [
					E('a', { 'href': L.url(children[i].name) }, [ _(children[i].title) ])
				]));
			}
			if (isActive) this.renderMainMenu(children[i], children[i].name);
		}
		if (ul && ul.children.length > 1) ul.style.display = '';
	}
});
