/*!
 * Mobile Deck v0.5.0 — mobile-first dashboard cards for Home Assistant
 * Cards: dock (floating bottom menu), button, thermostat, popup, separator. Each has a visual editor.
 * MIT License
 */
(() => {
  'use strict';
  if (window.__mobileDeck) return;
  window.__mobileDeck = true;
  const VERSION = '0.5.0';

  /* ------------------------------------------------------------------ *
   * Helpers
   * ------------------------------------------------------------------ */
  const fire = (node, type, detail) =>
    node.dispatchEvent(new CustomEvent(type, { detail, bubbles: true, composed: true }));
  const clamp = (n, a, b) => Math.min(b, Math.max(a, n));
  const esc = (s) =>
    String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const jparse = (s, fallback) => { try { return JSON.parse(s) ?? fallback; } catch { return fallback; } };
  const domainOf = (id) => String(id).split('.')[0];
  const haEl = () => document.querySelector('home-assistant');
  const buzz = () => {
    try { window.dispatchEvent(new CustomEvent('haptic', { detail: 'light' })); navigator.vibrate?.(6); } catch { /* ignore */ }
  };
  const clean = (o) => {
    const out = {};
    for (const [k, v] of Object.entries(o || {})) if (v !== undefined && v !== null && v !== '') out[k] = v;
    return out;
  };
  const store = {
    get: (k) => { try { return sessionStorage.getItem(k); } catch { return null; } },
    set: (k, v) => { try { sessionStorage.setItem(k, v); } catch { /* ignore */ } },
  };

  function findDeep(root, selector, depth = 0) {
    if (!root || depth > 14) return null;
    const hit = root.querySelector?.(selector);
    if (hit) return hit;
    for (const el of root.querySelectorAll?.('*') ?? []) {
      if (el.shadowRoot) {
        const r = findDeep(el.shadowRoot, selector, depth + 1);
        if (r) return r;
      }
    }
    return null;
  }

  function inPreview(el) {
    let n = el;
    for (let i = 0; i < 50 && n; i++) {
      if (n.tagName && /^HUI-(CARD-PREVIEW|CARD-PICKER|DIALOG-(EDIT|CREATE|SUGGEST)-CARD)$/.test(n.tagName)) return true;
      n = n.parentElement || n.getRootNode?.()?.host || null;
    }
    return false;
  }

  /* ------------------------------------------------------------------ *
   * Navigation + actions
   * ------------------------------------------------------------------ */
  function navigate(path, replace = false) {
    if (!path) return;
    const hash = path.startsWith('#');
    if (hash) path = location.pathname + location.search + path;
    history[replace ? 'replaceState' : 'pushState'](hash ? { mdeck: true } : null, '', path);
    window.dispatchEvent(new CustomEvent('location-changed', { detail: { replace } }));
  }

  function report(err) {
    console.warn('[mobile-deck]', err);
    try { fire(eventTarget(), 'hass-notification', { message: `Mobile Deck: ${err?.message || err}` }); } catch { /* ignore */ }
  }
  function callSvc(hass, domain, service, data, target) {
    try { return Promise.resolve(hass.callService(domain, service, data, target)).catch(report); } catch (e) { report(e); return undefined; }
  }

  const eventTarget = () => haEl()?.shadowRoot?.querySelector('home-assistant-main') || haEl() || document.body;

  function sendKey(key) {
    document.body.dispatchEvent(new KeyboardEvent('keydown', { key, code: 'Key' + key.toUpperCase(), bubbles: true, composed: true }));
  }

  function toggleEntity(hass, id) {
    const d = domainOf(id);
    const s = hass.states[id]?.state;
    if (d === 'lock') return callSvc(hass, 'lock', s === 'locked' ? 'unlock' : 'lock', { entity_id: id });
    if (d === 'cover') return callSvc(hass, 'cover', ['closed', 'closing'].includes(s) ? 'open_cover' : 'close_cover', { entity_id: id });
    if (d === 'button' || d === 'input_button') return callSvc(hass, d, 'press', { entity_id: id });
    if (d === 'scene' || d === 'script') return callSvc(hass, d, 'turn_on', { entity_id: id });
    return callSvc(hass, 'homeassistant', 'toggle', { entity_id: id });
  }

  function runAction(hass, cfg, entityId) {
    const a = cfg?.action ?? 'none';
    switch (a) {
      case 'none': return;
      case 'toggle': return entityId && hass && toggleEntity(hass, entityId);
      case 'more-info': {
        const id = cfg.entity || entityId;
        if (id) fire(eventTarget(), 'hass-more-info', { entityId: id });
        return;
      }
      case 'navigate': return navigate(cfg.navigation_path, cfg.navigation_replace);
      case 'url': return cfg.url_path && window.open(cfg.url_path, '_blank', 'noopener');
      case 'perform-action':
      case 'call-service': {
        const svc = cfg.perform_action || cfg.service;
        if (!svc || !hass) return;
        const [d, s] = svc.split('.');
        return callSvc(hass, d, s, { ...(cfg.data || cfg.service_data || {}) }, cfg.target);
      }
      case 'fire-dom-event': return fire(eventTarget(), 'll-custom', cfg);
      case 'assist': return sendKey('a');
      default: return;
    }
  }

  /* ------------------------------------------------------------------ *
   * Entity helpers (state colour, active state, sliders)
   * ------------------------------------------------------------------ */
  function isActiveState(st) {
    if (!st) return false;
    const s = st.state, d = domainOf(st.entity_id);
    if (['unavailable', 'unknown', 'off'].includes(s)) return false;
    if (['button', 'input_button', 'scene', 'sensor'].includes(d)) return false;
    if (d === 'cover') return s !== 'closed';
    if (d === 'lock') return s !== 'locked';
    if (d === 'alarm_control_panel') return s !== 'disarmed';
    if (d === 'media_player') return !['idle', 'standby'].includes(s);
    if (d === 'person' || d === 'device_tracker') return s === 'home';
    return true;
  }

  function stateColor(st) {
    if (!st || !isActiveState(st)) return 'var(--state-inactive-color, var(--secondary-text-color))';
    const d = domainOf(st.entity_id);
    if (d === 'light' && Array.isArray(st.attributes.rgb_color)) return `rgb(${st.attributes.rgb_color.join(',')})`;
    return `var(--state-${d}-active-color, var(--state-active-color, var(--primary-color)))`;
  }

  const DOMAIN_ICONS = {
    light: 'mdi:lightbulb', switch: 'mdi:toggle-switch', fan: 'mdi:fan', cover: 'mdi:window-shutter', lock: 'mdi:lock', climate: 'mdi:thermostat',
    media_player: 'mdi:cast', script: 'mdi:script-text', scene: 'mdi:palette', button: 'mdi:gesture-tap-button', input_button: 'mdi:gesture-tap-button',
    input_boolean: 'mdi:toggle-switch-outline', automation: 'mdi:robot', sensor: 'mdi:eye', binary_sensor: 'mdi:radiobox-blank', camera: 'mdi:video',
    vacuum: 'mdi:robot-vacuum', alarm_control_panel: 'mdi:shield-home', humidifier: 'mdi:air-humidifier', siren: 'mdi:bullhorn', valve: 'mdi:valve',
    number: 'mdi:ray-vertex', input_number: 'mdi:ray-vertex', select: 'mdi:format-list-bulleted', person: 'mdi:account', device_tracker: 'mdi:account',
    water_heater: 'mdi:water-boiler',
  };
  const NAMED_COLORS = {
    red: ['Red', '#f44336'], pink: ['Pink', '#e91e63'], purple: ['Purple', '#9c27b0'], 'deep-purple': ['Deep purple', '#673ab7'],
    indigo: ['Indigo', '#3f51b5'], blue: ['Blue', '#2196f3'], 'light-blue': ['Light blue', '#03a9f4'], cyan: ['Cyan', '#00bcd4'],
    teal: ['Teal', '#009688'], green: ['Green', '#4caf50'], 'light-green': ['Light green', '#8bc34a'], lime: ['Lime', '#cddc39'],
    yellow: ['Yellow', '#ffeb3b'], amber: ['Amber', '#ffc107'], orange: ['Orange', '#ff9800'], 'deep-orange': ['Deep orange', '#ff5722'],
    brown: ['Brown', '#795548'], 'light-grey': ['Light grey', '#bdbdbd'], grey: ['Grey', '#9e9e9e'], 'dark-grey': ['Dark grey', '#616161'],
    'blue-grey': ['Blue grey', '#607d8b'], black: ['Black', '#000000'], white: ['White', '#ffffff'],
  };
  const ICON_BG_OPTIONS = [
    { value: 'default', label: 'Default (theme surface)' },
    { value: 'none', label: 'None (transparent)' },
    { value: 'state', label: 'Match entity state colour' },
    { value: 'primary', label: 'Theme primary colour' },
    { value: 'accent', label: 'Theme accent colour' },
    ...Object.entries(NAMED_COLORS).map(([value, [label]]) => ({ value, label })),
  ];
  /* CSS value for the icon circle fill, or null for the default look */
  function iconBgCss(choice, accent) {
    if (!choice || choice === 'default') return null;
    if (choice === 'none') return 'transparent';
    if (choice === 'state') return accent;
    if (choice === 'primary') return 'var(--primary-color)';
    if (choice === 'accent') return 'var(--accent-color, var(--primary-color))';
    const n = NAMED_COLORS[choice];
    return n ? `var(--${choice}-color, ${n[1]})` : null;
  }
  /* Pick a readable icon colour for a solid fill */
  function contrastIcon(el, choice) {
    let rgb = null;
    const m = /rgba?\(\s*(\d+)[ ,]+(\d+)[ ,]+(\d+)/.exec(getComputedStyle(el).backgroundColor || '');
    if (m) rgb = [+m[1], +m[2], +m[3]];
    else if (NAMED_COLORS[choice]) { const x = parseInt(NAMED_COLORS[choice][1].slice(1), 16); rgb = [x >> 16, (x >> 8) & 255, x & 255]; }
    if (!rgb) return '#ffffff';
    return (0.299 * rgb[0] + 0.587 * rgb[1] + 0.114 * rgb[2]) / 255 > 0.62 ? '#1b1b1b' : '#ffffff';
  }

  function sliderSpec(h, st) {
    if (!h || !st || ['unavailable', 'unknown'].includes(st.state)) return null;
    const id = st.entity_id, d = domainOf(id), a = st.attributes;
    const call = (dom, svc, data) => callSvc(h, dom, svc, { entity_id: id, ...data });
    if (d === 'light' && (a.brightness != null || (a.supported_color_modes || []).some((m) => m !== 'onoff'))) {
      return {
        pct: st.state === 'on' ? Math.round((a.brightness ?? 255) / 2.55) : 0,
        label: (p) => `${p}%`,
        commit: (p) => (p <= 0 ? call('light', 'turn_off') : call('light', 'turn_on', { brightness_pct: p })),
      };
    }
    if (d === 'cover' && a.current_position != null) {
      return { pct: a.current_position, label: (p) => `${p}%`, commit: (p) => call('cover', 'set_cover_position', { position: p }) };
    }
    if (d === 'fan' && 'percentage' in a) {
      return {
        pct: a.percentage || 0,
        label: (p) => `${p}%`,
        commit: (p) => (p <= 0 ? call('fan', 'turn_off') : call('fan', 'set_percentage', { percentage: p })),
      };
    }
    if (d === 'media_player' && a.volume_level != null) {
      return { pct: Math.round(a.volume_level * 100), label: (p) => `${p}%`, commit: (p) => call('media_player', 'volume_set', { volume_level: p / 100 }) };
    }
    if ((d === 'number' || d === 'input_number') && a.min != null && a.max != null) {
      const min = +a.min, max = +a.max, step = +a.step || 1, val = parseFloat(st.state);
      if (isNaN(val) || max <= min) return null;
      const toVal = (p) => +clamp(Math.round(((min + ((max - min) * p) / 100) - min) / step) * step + min, min, max).toFixed(6);
      return {
        pct: Math.round(((val - min) / (max - min)) * 100),
        label: (p) => toVal(p) + (a.unit_of_measurement ? ` ${a.unit_of_measurement}` : ''),
        commit: (p) => call(d, 'set_value', { value: toVal(p) }),
      };
    }
    return null;
  }

  function sidebarPanels(hass, includeHidden = false) {
    if (!hass) return [];
    const hidden = jparse(localStorage.getItem('sidebarHiddenPanels'), []);
    const order = jparse(localStorage.getItem('sidebarPanelOrder'), []);
    const out = Object.values(hass.panels || {})
      .filter((p) => p.title && (!p.require_admin || hass.user?.is_admin) && (includeHidden || !hidden.includes(p.url_path)))
      .map((p) => ({ url: p.url_path, icon: p.icon || 'mdi:view-dashboard', title: hass.localize?.(`panel.${p.title}`) || p.title }));
    const rank = (u) => (u === hass.defaultPanel ? -1 : order.indexOf(u) < 0 ? 999 : order.indexOf(u));
    return out.sort((a, b) => rank(a.url) - rank(b.url) || a.title.localeCompare(b.title));
  }

  /* ------------------------------------------------------------------ *
   * Chrome: hides Home Assistant's top bar + sidebar while the dock is active.
   * Selectors mirror what kiosk-mode uses for current HA (ha-drawer / wa-drawer / .header).
   * ------------------------------------------------------------------ */
  const SIDE_CSS =
    'ha-drawer > ha-sidebar{display:none !important}' +
    'partial-panel-resolver{--mdc-top-app-bar-width:100% !important}';
  const DRAWER_CSS =
    ':host{--ha-sidebar-width:0px !important;--mdc-drawer-width:0px !important}' +
    'wa-drawer,.sidebar-shell{display:none !important}';
  const HEADER_CSS =
    '.header{display:none !important}' +
    '#view{min-height:100vh !important;padding-top:calc(var(--safe-area-inset-top,env(safe-area-inset-top,0px)) + var(--view-container-padding-top,0px)) !important}';
  const SPACE_CSS = '#view{padding-bottom:calc(var(--mdeck-dock-space,0px) + env(safe-area-inset-bottom,0px)) !important}';
  const DEFAULT_NATIVE = ['config', 'developer-tools', 'profile'];

  const Chrome = (() => {
    const ID = 'mobile-deck-chrome';
    const subs = new Set();
    let cfg = { hide_header: true, hide_sidebar: true, native_panels: DEFAULT_NATIVE };
    let active = false, timer = null, showNative = store.get('mobile-deck.native') === '1';

    const main = () => haEl()?.shadowRoot?.querySelector('home-assistant-main') || null;
    const huiRoot = () => {
      const m = main();
      const resolver = m?.shadowRoot?.querySelector('partial-panel-resolver');
      const p = resolver?.shadowRoot?.querySelector('ha-panel-lovelace') || findDeep(m?.shadowRoot, 'ha-panel-lovelace');
      return p?.shadowRoot?.querySelector('hui-root') || null;
    };
    const setStyle = (root, css) => {
      if (!root) return;
      let s = root.querySelector(`style#${ID}`);
      if (!css) { s?.remove(); return; }
      if (!s) { s = document.createElement('style'); s.id = ID; root.appendChild(s); }
      if (s.textContent !== css) s.textContent = css;
    };
    const panel = () => location.pathname.split('/')[1] || '';
    const isEdit = () => !!huiRoot()?.lovelace?.editMode;
    const dockVisible = () => active && !isEdit() && !cfg.native_panels.includes(panel());

    function sync() {
      const m = main();
      const drawer = m?.shadowRoot?.querySelector('ha-drawer');
      const hui = huiRoot();
      const edit = !!hui?.lovelace?.editMode;
      const nativePanel = cfg.native_panels.includes(panel());
      const hideSide = active && cfg.hide_sidebar && !showNative && !nativePanel;
      const hideHead = active && cfg.hide_header && !showNative && !edit;
      setStyle(m?.shadowRoot, hideSide ? SIDE_CSS : '');
      setStyle(drawer?.shadowRoot, hideSide ? DRAWER_CSS : '');
      let css = '';
      if (hideHead) css += HEADER_CSS; else if (hideSide) css += '.header{width:100% !important}';
      if (dockVisible()) css += SPACE_CSS;
      setStyle(hui?.shadowRoot, css);
      subs.forEach((fn) => { try { fn(); } catch (e) { console.warn('[mobile-deck]', e); } });
    }

    function start() {
      if (timer) return;
      timer = setInterval(sync, 800);
      ['location-changed', 'popstate'].forEach((e) => window.addEventListener(e, sync));
      sync();
    }

    return {
      start,
      huiRoot, isEdit, dockVisible, panel,
      activate() { active = true; start(); sync(); },
      configure(c) {
        cfg = {
          hide_header: c.hide_header !== false,
          hide_sidebar: c.hide_sidebar !== false,
          native_panels: Array.isArray(c.native_panels) ? c.native_panels : DEFAULT_NATIVE,
        };
      },
      isNative: () => showNative,
      setNative(v) { showNative = !!v; store.set('mobile-deck.native', v ? '1' : '0'); sync(); },
      sub(fn) { subs.add(fn); return () => subs.delete(fn); },
    };
  })();

  /* ------------------------------------------------------------------ *
   * Dock view (shared by the live floating dock and the in-editor preview)
   * ------------------------------------------------------------------ */
  const DOCK_CSS = `
:host{font-family:var(--primary-font-family,Roboto,system-ui,sans-serif)}
*{box-sizing:border-box}
button{appearance:none;border:0;background:none;color:inherit;font:inherit;cursor:pointer;-webkit-tap-highlight-color:transparent;touch-action:manipulation}
ha-icon{--mdc-icon-size:24px}
.layer{position:fixed;left:0;right:0;bottom:0;display:flex;justify-content:center;pointer-events:none;z-index:5;
  padding:0 12px calc(12px + env(safe-area-inset-bottom,0px));transition:transform .38s cubic-bezier(.2,.9,.3,1.05),opacity .2s}
.layer.hide{transform:translateY(140%);opacity:0}
.layer.preview{position:relative;padding:12px}
.dock{pointer-events:auto;display:flex;align-items:center;gap:2px;padding:6px;border-radius:32px;max-width:min(100%,520px);
  background:rgba(var(--rgb-card-background-color,32,33,36),.74);
  -webkit-backdrop-filter:blur(22px) saturate(1.6);backdrop-filter:blur(22px) saturate(1.6);
  border:1px solid rgba(var(--rgb-primary-text-color,255,255,255),.1);
  box-shadow:0 12px 32px rgba(0,0,0,.28),0 2px 6px rgba(0,0,0,.18)}
.item{position:relative;display:flex;align-items:center;justify-content:center;height:48px;min-width:48px;padding:0 12px;border-radius:26px;
  color:var(--secondary-text-color);transition:background .25s,color .25s,padding .3s,transform .15s}
.item:active ha-icon{transform:scale(.85)}
.item ha-icon{transition:transform .12s}
.item:focus-visible{outline:2px solid var(--primary-color);outline-offset:1px}
.lb{max-width:0;opacity:0;overflow:hidden;white-space:nowrap;font-size:13px;font-weight:600;
  transition:max-width .38s cubic-bezier(.3,1.25,.4,1),opacity .2s,margin .3s}
.item.on{color:var(--primary-color);background:rgba(var(--rgb-primary-color,3,169,244),.2)}
.labels-active .item.on{padding:0 16px 0 14px}
.labels-active .item.on .lb{max-width:120px;opacity:1;margin-left:8px}
.labels-always .item{flex-direction:column;height:54px;min-width:58px;padding:0 8px;gap:1px}
.labels-always .lb{max-width:76px;opacity:1;font-size:11px}
.dot{position:absolute;top:9px;right:10px;width:9px;height:9px;border-radius:50%;background:var(--error-color,#db4437);
  border:2px solid rgb(var(--rgb-card-background-color,32,33,36))}
.dot[hidden]{display:none}
.scrim{position:fixed;inset:0;z-index:6;background:rgba(0,0,0,.45);opacity:0;pointer-events:none;transition:opacity .25s;touch-action:none}
.scrim.open{opacity:1;pointer-events:auto}
.sheet{position:fixed;left:0;right:0;bottom:0;margin:0 auto;max-width:560px;max-height:84vh;z-index:6;display:flex;flex-direction:column;
  background:var(--card-background-color,#1c1c1c);color:var(--primary-text-color);border-radius:28px 28px 0 0;
  padding:0 16px calc(20px + env(safe-area-inset-bottom,0px));overscroll-behavior:contain;
  transform:translateY(105%);visibility:hidden;transition:transform .38s cubic-bezier(.2,.9,.25,1),visibility 0s .38s;
  box-shadow:0 -10px 40px rgba(0,0,0,.35)}
.sheet.open{transform:none;visibility:visible;transition:transform .38s cubic-bezier(.2,.9,.25,1),visibility 0s}
.grab{flex:none;width:38px;height:4px;border-radius:2px;background:var(--divider-color,#555);margin:10px auto 8px}
.top{flex:none;display:flex;align-items:center;justify-content:space-between;margin-bottom:12px}
.who{display:flex;align-items:center;gap:10px;text-align:left;padding:4px 10px 4px 4px;border-radius:24px}
.av{width:38px;height:38px;border-radius:50%;display:grid;place-items:center;font-weight:700;font-size:14px;
  background:var(--primary-color);color:var(--text-primary-color,#fff)}
.who b{display:block;font-size:15px}.who small{color:var(--secondary-text-color);font-size:12px}
.x{width:40px;height:40px;border-radius:50%;display:grid;place-items:center;background:rgba(var(--rgb-primary-text-color,255,255,255),.07)}
.quick{flex:none;display:flex;gap:8px;margin-bottom:14px;overflow-x:auto;scrollbar-width:none}
.pill{flex:none;display:flex;align-items:center;gap:6px;height:40px;padding:0 14px;border-radius:20px;font-size:13px;font-weight:600;
  background:rgba(var(--rgb-primary-text-color,255,255,255),.07)}
.pill ha-icon{--mdc-icon-size:20px}
.grid{display:grid;grid-template-columns:repeat(4,1fr);gap:8px;overflow-y:auto;overscroll-behavior:contain}
.tile{display:flex;flex-direction:column;align-items:center;gap:6px;padding:12px 4px;border-radius:18px;font-size:12px;text-align:center;
  background:rgba(var(--rgb-primary-text-color,255,255,255),.05);min-width:0}
.tile span{max-width:100%;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.tile.cur{background:rgba(var(--rgb-primary-color,3,169,244),.2);color:var(--primary-color)}
.row{flex:none;display:flex;align-items:center;gap:12px;width:100%;margin-top:14px;padding:12px 14px;border-radius:16px;text-align:left;
  background:rgba(var(--rgb-primary-text-color,255,255,255),.05);font-size:14px}
.row span{flex:1}
.sw{width:38px;height:22px;border-radius:11px;background:var(--disabled-text-color,#777);position:relative;transition:background .2s}
.sw::after{content:"";position:absolute;top:3px;left:3px;width:16px;height:16px;border-radius:50%;background:#fff;transition:transform .2s}
.row[aria-pressed=true] .sw{background:var(--primary-color)}
.row[aria-pressed=true] .sw::after{transform:translateX(16px)}
@media (prefers-reduced-motion:reduce){*{transition:none !important}}
`;

  class DockView {
    constructor(root, { preview = false } = {}) {
      this.root = root; this.preview = preview;
      this.cfg = null; this.hass = null; this.open = false; this._sig = ''; this._key = ''; this._struct = '';
      root.innerHTML =
        `<style>${DOCK_CSS}</style><div class="layer${preview ? ' preview' : ''}"><nav class="dock"></nav></div>` +
        (preview ? '' : '<div class="scrim" data-act="close"></div><section class="sheet" role="dialog" aria-label="Menu"></section>');
      this.layer = root.querySelector('.layer');
      this.nav = root.querySelector('.dock');
      this.scrim = root.querySelector('.scrim');
      this.sheet = root.querySelector('.sheet');
      root.addEventListener('click', (e) => this._click(e));
    }

    setConfig(cfg) { this.cfg = cfg; this._key = JSON.stringify(cfg); this.render(true); }
    setHass(h) { this.hass = h; this.render(); }

    isActive(it) {
      const a = it?.tap_action;
      if (a?.action !== 'navigate' || !a.navigation_path) return false;
      const p = a.navigation_path;
      if (p.startsWith('#')) return location.hash === p;
      const [pathAndQuery, hash] = p.split('#');
      const path = pathAndQuery.split('?')[0].replace(/\/$/, '');
      return path === location.pathname.replace(/\/$/, '') && (!hash || location.hash === '#' + hash);
    }

    render(force) {
      if (!this.cfg) return;
      const h = this.hass, items = this.cfg.items;
      const sig = [this._key, location.pathname, location.hash, this.open,
        items.map((i) => (i.entity ? h?.states[i.entity]?.state : '')).join(',')].join('|');
      if (!force && sig === this._sig) return;
      this._sig = sig;
      this._build();
      this._paint();
      if (this.open) this._renderSheet();
    }

    _build() {
      if (this._struct === this._key) return;
      this._struct = this._key;
      const c = this.cfg;
      this.nav.className = `dock labels-${c.labels}`;
      this.nav.innerHTML =
        c.items.map((it, i) =>
          `<button class="item" data-act="item" data-i="${i}" aria-label="${esc(it.name)}">` +
          `<ha-icon icon="${esc(it.icon || 'mdi:circle-outline')}"></ha-icon><i class="dot" hidden></i><span class="lb">${esc(it.name)}</span></button>`
        ).join('') +
        (c.show_more
          ? `<button class="item" data-act="more" aria-label="${esc(c.more_label)}" aria-haspopup="dialog">` +
            `<ha-icon icon="${esc(c.more_icon)}"></ha-icon><span class="lb">${esc(c.more_label)}</span></button>`
          : '');
    }

    _paint() {
      const items = this.cfg.items, h = this.hass;
      this.nav.querySelectorAll('.item[data-i]').forEach((b) => {
        const i = +b.dataset.i, it = items[i];
        const on = this.preview ? i === 0 : this.isActive(it);
        b.classList.toggle('on', on);
        if (on) b.setAttribute('aria-current', 'page'); else b.removeAttribute('aria-current');
        b.querySelector('.dot').hidden = !(it.entity && isActiveState(h?.states[it.entity]));
      });
      this.nav.querySelector('[data-act="more"]')?.classList.toggle('on', this.open);
    }

    toggleSheet() {
      if (this.open) return this.closeSheet();
      this.open = true;
      this._renderSheet();
      requestAnimationFrame(() => { this.sheet.classList.add('open'); this.scrim.classList.add('open'); });
      this._paint();
    }

    closeSheet() {
      if (!this.open) return;
      this.open = false;
      this.sheet?.classList.remove('open');
      this.scrim?.classList.remove('open');
      this._paint();
    }

    _renderSheet() {
      const h = this.hass, user = h?.user, c = this.cfg;
      const name = user?.name || 'Home';
      const initials = name.trim().split(/\s+/).map((w) => w[0]).slice(0, 2).join('').toUpperCase() || '?';
      const cur = Chrome.panel();
      const defs = {
        search: ['mdi:magnify', 'Search'], assist: ['mdi:forum-outline', 'Assist'],
        edit: ['mdi:pencil-outline', 'Edit dashboard'], reload: ['mdi:refresh', 'Reload'],
      };
      const quick = (c.menu_shortcuts || [])
        .filter((k) => defs[k] && (k !== 'edit' || (user?.is_admin && Chrome.huiRoot())))
        .map((k) => [k, ...defs[k]]);
      let panels = sidebarPanels(h);
      if (c.menu_panels?.length) {
        const byUrl = new Map(sidebarPanels(h, true).map((p) => [p.url, p]));
        panels = c.menu_panels.map((u) => byUrl.get(u)).filter(Boolean);
      }
      this.sheet.innerHTML =
        '<div class="grab"></div>' +
        '<div class="top">' +
        (c.menu_profile
          ? `<button class="who" data-act="profile"><span class="av">${esc(initials)}</span><span><b>${esc(name)}</b><small>Profile</small></span></button>`
          : '<span></span>') +
        '<button class="x" data-act="close" aria-label="Close"><ha-icon icon="mdi:close"></ha-icon></button></div>' +
        (quick.length ? `<div class="quick">${quick.map(([k, i, t]) => `<button class="pill" data-act="${k}"><ha-icon icon="${i}"></ha-icon>${t}</button>`).join('')}</div>` : '') +
        (c.menu_show_panels && panels.length
          ? `<div class="grid">${panels.map((p) =>
              `<button class="tile${p.url === cur ? ' cur' : ''}" data-act="panel" data-path="${esc(p.url)}"><ha-icon icon="${esc(p.icon)}"></ha-icon><span>${esc(p.title)}</span></button>`
            ).join('')}</div>`
          : '') +
        (c.menu_native_toggle
          ? `<button class="row" data-act="native" aria-pressed="${Chrome.isNative()}"><ha-icon icon="mdi:page-layout-header-footer"></ha-icon><span>Show Home Assistant menus</span><i class="sw"></i></button>`
          : '');
    }

    _click(e) {
      const t = e.target.closest?.('[data-act]');
      if (!t || this.preview) return;
      const act = t.dataset.act;
      buzz();
      switch (act) {
        case 'item': {
          const it = this.cfg.items[+t.dataset.i];
          const a = it.tap_action ?? { action: 'none' };
          this.closeSheet();
          if (a.action === 'navigate' && a.navigation_path?.startsWith('#') && location.hash === a.navigation_path) {
            history.state?.mdeck ? history.back() : navigate(location.pathname + location.search, true);
          } else runAction(this.hass, a, it.entity);
          break;
        }
        case 'more': this.toggleSheet(); break;
        case 'close': this.closeSheet(); break;
        case 'panel': this.closeSheet(); navigate('/' + t.dataset.path); break;
        case 'profile': this.closeSheet(); navigate('/profile'); break;
        case 'search': this.closeSheet(); setTimeout(() => sendKey('e'), 120); break;
        case 'assist': this.closeSheet(); setTimeout(() => sendKey('a'), 120); break;
        case 'reload': location.reload(); break;
        case 'edit': {
          this.closeSheet();
          const l = Chrome.huiRoot()?.lovelace;
          if (l?.setEditMode) l.setEditMode(true); else location.search = '?edit=1';
          break;
        }
        case 'native': Chrome.setNative(!Chrome.isNative()); this._renderSheet(); break;
        default: break;
      }
    }
  }

  const normalizeDock = (c) => ({
    labels: 'active', show_more: true, more_icon: 'mdi:dots-grid', more_label: 'Menu',
    hide_header: true, hide_sidebar: true,
    menu_show_panels: true, menu_shortcuts: ['search', 'assist', 'edit', 'reload'], menu_profile: true, menu_native_toggle: true,
    ...c,
    items: (Array.isArray(c.items) ? c.items : []).slice(0, 5).map((i) => ({ name: '', ...i })),
  });

  /* Live dock: one singleton attached to <body>, so position:fixed can never be trapped by an ancestor */
  const Dock = (() => {
    const off = /[?&]mdeck=off(&|$)/.test(location.search);
    let host = null, view = null, kb = false;

    function tick() {
      if (!view) return;
      const vis = Chrome.dockVisible();
      view.layer.classList.toggle('hide', !vis || kb);
      document.documentElement.style.setProperty('--mdeck-dock-space', vis ? '88px' : '0px');
      if (!vis) view.closeSheet();
      const h = haEl()?.hass;
      if (h) view.setHass(h);
    }

    function mount() {
      host = document.createElement('div');
      host.id = 'mobile-deck-dock';
      document.body.appendChild(host);
      view = new DockView(host.attachShadow({ mode: 'open' }));
      Chrome.sub(tick);
      ['location-changed', 'popstate', 'hashchange'].forEach((ev) =>
        window.addEventListener(ev, () => { view.closeSheet(); view.render(); }));
      window.addEventListener('keydown', (e) => { if (e.key === 'Escape') view.closeSheet(); });
      if (window.matchMedia?.('(pointer:coarse)').matches) {
        window.addEventListener('focusin', (e) => {
          const t = e.composedPath()[0];
          kb = !!t && /^(INPUT|TEXTAREA)$/.test(t.tagName) && !/^(checkbox|radio|range|button|submit)$/.test(t.type || '');
          tick();
        });
        window.addEventListener('focusout', () => { kb = false; tick(); });
      }
    }

    return {
      register(cfg) {
        if (off) return false;
        if (!host) mount();
        Chrome.configure(cfg);
        Chrome.activate();
        view.setConfig(cfg);
        tick();
        return true;
      },
    };
  })();

  /* ------------------------------------------------------------------ *
   * Card: dock
   * ------------------------------------------------------------------ */
  const PLACEHOLDER_CSS = `
:host(:not(.mdeck-edit)){display:none}
:host{display:block}
.ph{display:flex;align-items:center;gap:12px;padding:14px 16px;border-radius:var(--ha-card-border-radius,12px);
  border:1px dashed var(--divider-color);color:var(--secondary-text-color);font-size:13px;line-height:1.35}
.ph b{display:block;color:var(--primary-text-color);font-size:14px}
`;

  class MobileDeckDock extends HTMLElement {
    static getConfigElement() { return document.createElement('mobile-deck-dock-editor'); }
    static getStubConfig() {
      const views = Chrome.huiRoot()?.lovelace?.config?.views || [];
      const base = '/' + (location.pathname.split('/')[1] || 'lovelace');
      const items = views.slice(0, 4).map((v, i) => ({
        name: v.title || v.path || `View ${i + 1}`,
        icon: v.icon || 'mdi:view-dashboard-outline',
        tap_action: { action: 'navigate', navigation_path: `${base}/${v.path ?? i}` },
      }));
      return { items: items.length ? items : [{ name: 'Home', icon: 'mdi:home', tap_action: { action: 'navigate', navigation_path: `${base}/0` } }], labels: 'active' };
    }
    constructor() { super(); this.attachShadow({ mode: 'open' }); }
    setConfig(config) {
      if (!config) throw new Error('Invalid configuration');
      this._cfg = normalizeDock(config);
      this._mode = null;
      this._apply();
    }
    set hass(h) { this._h = h; this._pv?.setHass(h); }
    connectedCallback() { this._conn = true; requestAnimationFrame(() => this._apply()); }
    disconnectedCallback() { this._conn = false; this._unsub?.(); this._unsub = null; }
    getCardSize() { return this._mode === 'preview' ? 2 : 0; }
    getGridOptions() { return { columns: 12, rows: 1 }; }
    _apply() {
      if (!this._conn || !this._cfg) return;
      const root = this.shadowRoot;
      if (inPreview(this)) {
        if (this._mode !== 'preview') { root.innerHTML = ''; this._pv = new DockView(root, { preview: true }); this._mode = 'preview'; }
        this._pv.setConfig(this._cfg);
        if (this._h) this._pv.setHass(this._h);
        return;
      }
      this._pv = null;
      const ok = Dock.register(this._cfg);
      this._mode = 'live';
      root.innerHTML =
        `<style>${PLACEHOLDER_CSS}</style><div class="ph"><ha-icon icon="mdi:dock-bottom"></ha-icon>` +
        `<div><b>Mobile Deck dock</b>${ok ? `${this._cfg.items.length} item(s). Shown at the bottom of the screen when you leave edit mode.` : 'Disabled by ?mdeck=off in the URL.'}</div></div>`;
      this._unsub?.();
      this._unsub = Chrome.sub(() => this.classList.toggle('mdeck-edit', Chrome.isEdit()));
    }
  }

  /* ------------------------------------------------------------------ *
   * Card: button
   * ------------------------------------------------------------------ */
  const BUTTON_CSS = `
:host{display:block}
ha-card{position:relative;display:flex;align-items:center;gap:12px;height:56px;padding:0 18px 0 8px;overflow:hidden;cursor:pointer;
  border-radius:var(--mdeck-radius,28px);user-select:none;-webkit-user-select:none;-webkit-tap-highlight-color:transparent;
  touch-action:pan-y;box-sizing:border-box}
ha-card:active .ic{transform:scale(.9)}
.ic{transition:transform .12s,color .3s}
ha-card:focus-visible{outline:2px solid var(--primary-color);outline-offset:2px}
.fill{position:absolute;inset:0 auto 0 0;width:0;background:var(--acc);opacity:.22;transition:width .35s cubic-bezier(.2,.8,.2,1);pointer-events:none}
.drag .fill{transition:none}
.ic{position:relative;flex:none;width:40px;height:40px;border-radius:50%;display:grid;place-items:center;
  background:var(--secondary-background-color);color:var(--acc);--mdc-icon-size:22px;transition:color .3s}
.tx{position:relative;min-width:0;display:flex;flex-direction:column;line-height:1.25}
.nm{font-weight:600;font-size:14px;color:var(--primary-text-color);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.st{font-size:12px;color:var(--secondary-text-color);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.st:empty{display:none}
.na{opacity:.55}
`;

  class MobileDeckButton extends HTMLElement {
    static getConfigElement() { return document.createElement('mobile-deck-button-editor'); }
    static getStubConfig(hass, entities) {
      const e = (entities || []).find((x) => x.startsWith('light.')) || (entities || [])[0] || '';
      return { entity: e, show_state: true, show_slider: true };
    }
    constructor() { super(); this.attachShadow({ mode: 'open' }); }
    setConfig(c) {
      if (!c) throw new Error('Invalid configuration');
      this._c = {
        show_state: true, show_slider: true,
        tap_action: { action: c.entity ? 'toggle' : 'none' },
        hold_action: { action: c.entity ? 'more-info' : 'none' },
        double_tap_action: { action: 'none' },
        ...c,
      };
      this._build();
      this._update();
    }
    set hass(h) { this._h = h; this._update(); }
    getCardSize() { return 1; }
    getGridOptions() { return { columns: 6, rows: 1, min_columns: 3, min_rows: 1 }; }

    _build() {
      const r = this.shadowRoot, c = this._c;
      r.innerHTML = `<style>${BUTTON_CSS}</style><ha-card tabindex="0" role="button"><div class="fill"></div><div class="ic"></div><div class="tx"><div class="nm"></div><div class="st"></div></div></ha-card>`;
      this._card = r.querySelector('ha-card');
      this._fill = r.querySelector('.fill');
      this._ic = r.querySelector('.ic');
      this._nm = r.querySelector('.nm');
      this._stEl = r.querySelector('.st');
      // No icon chosen: follow the entity's own (state-aware) icon. ha-state-icon may not be defined yet when the
      // card is built, so create it anyway (it upgrades when defined) and keep a plain ha-icon as a fallback.
      const useState = !c.icon && !!c.entity;
      this._icon = document.createElement(useState ? 'ha-state-icon' : 'ha-icon');
      this._useState = useState;
      r.querySelector('.ic').appendChild(this._icon);
      if (useState) { this._fb = document.createElement('ha-icon'); r.querySelector('.ic').appendChild(this._fb); }
      this._bind();
    }

    _update() {
      if (!this._c || !this._card) return;
      const c = this._c, h = this._h;
      const st = c.entity && h?.states[c.entity];
      const active = isActiveState(st);
      this._spec = st && c.show_slider ? sliderSpec(h, st) : null;
      let pct = this._spec ? this._spec.pct : active ? 100 : 0;
      if (this._pct != null) pct = this._pct;
      else if (this._opt && Date.now() < this._opt.until) pct = this._opt.pct;

      const accent = c.color && active ? c.color : stateColor(st);
      this._card.style.setProperty('--acc', accent);
      const choice = active ? c.icon_bg_active : c.icon_bg_inactive;
      const bg = iconBgCss(choice, accent);
      this._ic.style.backgroundColor = bg ?? '';
      this._ic.style.color = bg && bg !== 'transparent' ? contrastIcon(this._ic, choice) : '';
      this._card.classList.toggle('na', st?.state === 'unavailable');
      this._card.style.touchAction = this._spec ? 'pan-y' : 'manipulation';
      this._fill.style.width = `${pct}%`;
      this._nm.textContent = c.name ?? st?.attributes.friendly_name ?? c.entity ?? 'Choose an entity';

      let txt = '';
      if (c.show_state && st) {
        txt = h.formatEntityState ? h.formatEntityState(st) : st.state;
        if (this._spec && active) txt = this._spec.label(pct);
      }
      this._stEl.textContent = txt;

      if (this._useState) {
        const ok = !!customElements.get('ha-state-icon');
        this._icon.style.display = ok ? '' : 'none';
        this._fb.style.display = ok ? 'none' : '';
        if (st) { this._icon.hass = h; this._icon.stateObj = st; }
        this._fb.setAttribute('icon', st?.attributes.icon || DOMAIN_ICONS[domainOf(c.entity)] || 'mdi:bookmark-outline');
      } else {
        this._icon.setAttribute('icon', c.icon || (c.entity ? 'mdi:help-circle-outline' : 'mdi:gesture-tap-button'));
      }
    }

    _paintDrag() {
      this._fill.style.width = `${this._pct}%`;
      if (this._spec && this._c.show_state) this._stEl.textContent = this._spec.label(this._pct);
    }

    _act(kind) {
      const cfg = this._c[`${kind}_action`];
      runAction(this._h, cfg, this._c.entity);
    }

    _bind() {
      const el = this._card;
      let s = null, hold = null, tapTimer = null;
      const stopHold = () => clearTimeout(hold);

      el.addEventListener('pointerdown', (e) => {
        if (e.pointerType === 'mouse' && e.button !== 0) return;
        s = { x: e.clientX, y: e.clientY, id: e.pointerId, drag: false, scroll: false, held: false };
        hold = setTimeout(() => {
          if (s && !s.drag && !s.scroll) { s.held = true; buzz(); this._act('hold'); }
        }, 500);
      });

      el.addEventListener('pointermove', (e) => {
        if (!s || e.pointerId !== s.id) return;
        const dx = e.clientX - s.x, dy = e.clientY - s.y;
        if (!s.drag && !s.scroll) {
          if (this._spec && Math.abs(dx) > 8 && Math.abs(dx) > Math.abs(dy)) {
            s.drag = true; stopHold();
            try { el.setPointerCapture(e.pointerId); } catch { /* ignore */ }
            el.classList.add('drag');
          } else if (Math.abs(dx) > 10 || Math.abs(dy) > 10) { s.scroll = true; stopHold(); }
        }
        if (s.drag) {
          const r = el.getBoundingClientRect();
          this._pct = clamp(Math.round(((e.clientX - r.left) / r.width) * 100), 0, 100);
          this._paintDrag();
        }
      });

      const finish = (e, cancelled) => {
        if (!s || e.pointerId !== s.id) return;
        stopHold();
        const st = s; s = null;
        el.classList.remove('drag');
        if (st.drag) {
          if (!cancelled && this._spec) {
            const p = this._pct;
            this._opt = { pct: p, until: Date.now() + 1500 };
            buzz();
            this._spec.commit(p);
          }
          this._pct = null;
          this._update();
          return;
        }
        if (cancelled || st.scroll || st.held) return;
        const dbl = this._c.double_tap_action?.action && this._c.double_tap_action.action !== 'none';
        if (!dbl) { buzz(); this._act('tap'); return; }
        if (tapTimer) { clearTimeout(tapTimer); tapTimer = null; buzz(); this._act('double_tap'); }
        else tapTimer = setTimeout(() => { tapTimer = null; buzz(); this._act('tap'); }, 260);
      };
      el.addEventListener('pointerup', (e) => finish(e, false));
      el.addEventListener('pointercancel', (e) => finish(e, true));
      el.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); this._act('tap'); } });
      el.addEventListener('contextmenu', (e) => e.preventDefault());
    }
  }

  /* ------------------------------------------------------------------ *
   * Card: thermostat (12 columns x 1 row in the sections grid)
   * ------------------------------------------------------------------ */
  const CLIMATE_MODES = {
    heat: { icon: 'mdi:fire', label: 'Heat', color: 'var(--state-climate-heat-color, #ff8100)' },
    cool: { icon: 'mdi:snowflake', label: 'Cool', color: 'var(--state-climate-cool-color, #2b9af9)' },
    heat_cool: { icon: 'mdi:sun-snowflake-variant', label: 'Heat/Cool', color: 'var(--state-climate-heat_cool-color, #4caf50)' },
    auto: { icon: 'mdi:thermostat-auto', label: 'Auto', color: 'var(--state-climate-auto-color, #4caf50)' },
  };
  const THERMO_CSS = `
:host{display:block;height:100%}
*{box-sizing:border-box}
button{appearance:none;border:0;background:none;color:inherit;font:inherit;cursor:pointer;padding:0;-webkit-tap-highlight-color:transparent;
  touch-action:manipulation;display:grid;place-items:center}
button:active{opacity:.7}
button:active ha-icon{transform:scale(.82)}
ha-icon{--mdc-icon-size:20px;transition:transform .12s}
button[disabled]{opacity:.35;pointer-events:none}
ha-card{position:relative;height:100%;min-height:56px;padding:0 10px;display:grid;grid-template-columns:minmax(0,1fr) auto auto;
  align-items:center;column-gap:8px;overflow:hidden;container-type:inline-size;
  border-radius:var(--ha-card-border-radius,var(--mdeck-radius,28px));user-select:none;-webkit-user-select:none}
.fill{position:absolute;inset:0;background:var(--acc);opacity:.08;transition:opacity .4s;pointer-events:none}
.act .fill{opacity:.2}.off .fill{opacity:0}
.info{position:relative;min-width:0;display:flex;flex-direction:column;justify-content:center;line-height:1.1;padding-left:6px}
.l1{display:flex;align-items:center;gap:6px;min-width:0;font-size:11px;color:var(--secondary-text-color)}
.name{flex:0 1 auto;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.hum{flex:none;display:flex;align-items:center}.hum:empty{display:none}
.hum ha-icon{--mdc-icon-size:13px;margin-right:-1px}
.l2{display:flex;align-items:baseline;gap:2px;color:var(--primary-text-color)}
.n{font-size:26px;font-weight:300;letter-spacing:-.5px;line-height:1.05}
.u{font-size:11px;color:var(--secondary-text-color)}
.step{position:relative;display:flex;align-items:center;gap:2px}
.step>button,.modebtn,.pwr{width:38px;height:38px;border-radius:50%;background:var(--secondary-background-color)}
.set{min-width:46px;display:flex;justify-content:center;align-items:baseline;gap:3px;font-weight:600;font-size:16px;color:var(--primary-text-color)}
.set .e{display:inline;width:auto;height:auto;border-radius:6px;opacity:.5;font-size:15px;padding:4px 3px;background:none}
.set .e.sel{opacity:1;color:var(--acc)}
.ctl{position:relative;display:flex;align-items:center;gap:6px}
.modebtn{color:var(--acc)}
.pwr{color:var(--secondary-text-color)}.pwr.on{color:var(--text-primary-color,#fff);background:var(--acc)}
.seg{display:none;gap:2px;padding:2px;border-radius:22px;background:var(--secondary-background-color)}
.seg button{width:36px;height:34px;border-radius:17px;color:var(--secondary-text-color);background:none}
.seg button.on{background:var(--acc);color:var(--text-primary-color,#fff)}
.na{opacity:.6}
@container (max-width:340px){.name{display:none}}
@container (min-width:480px){.modebtn{display:none}.seg{display:flex}}
@media (prefers-reduced-motion:reduce){*{transition:none !important}}
`;
  const fmtNum = (v, h) => (Number.isFinite(v) ? v.toLocaleString(h?.locale?.language || undefined, { maximumFractionDigits: 1 }) : '--');
  const setText = (el, t) => { if (el.textContent !== t) el.textContent = t; };
  const setHtml = (el, html) => { if (el._html !== html) { el._html = html; el.innerHTML = html; } }; // never rebuild a node under a finger

  class MobileDeckThermostat extends HTMLElement {
    static getConfigElement() { return document.createElement('mobile-deck-thermostat-editor'); }
    static getStubConfig(hass, entities) { return { entity: (entities || []).find((x) => x.startsWith('climate.')) || '' }; }
    constructor() { super(); this.attachShadow({ mode: 'open' }); this._edge = 'high'; this._pend = null; this._last = null; this._segKey = null; this._allowed = []; }
    setConfig(c) {
      if (!c) throw new Error('Invalid configuration');
      this._c = { ...c };
      this._build();
      this._update();
    }
    set hass(h) { this._h = h; this._update(); }
    getCardSize() { return 1; }
    getGridOptions() { return { columns: 12, rows: 1, min_columns: 12, min_rows: 1 }; }

    _build() {
      const r = this.shadowRoot;
      r.innerHTML =
        `<style>${THERMO_CSS}</style><ha-card><div class="fill"></div>` +
        '<div class="info"><div class="l1"><span class="name"></span><span class="hum"></span></div>' +
        '<div class="l2"><span class="n">--</span><span class="u"></span></div></div>' +
        '<div class="step"><button data-a="dec" aria-label="Lower"><ha-icon icon="mdi:minus"></ha-icon></button><div class="set"></div>' +
        '<button data-a="inc" aria-label="Raise"><ha-icon icon="mdi:plus"></ha-icon></button></div>' +
        '<div class="ctl"><div class="seg"></div><button class="modebtn" data-a="cycle" aria-label="Change mode"><ha-icon icon="mdi:thermostat"></ha-icon></button>' +
        '<button class="pwr" data-a="power" aria-label="Power"><ha-icon icon="mdi:power"></ha-icon></button></div></ha-card>';
      const q = (x) => r.querySelector(x);
      this._el = { card: q('ha-card'), name: q('.name'), n: q('.n'), u: q('.u'), hum: q('.hum'), set: q('.set'), seg: q('.seg'),
        modebtn: q('.modebtn'), pwr: q('.pwr'), dec: q('[data-a=dec]'), inc: q('[data-a=inc]') };
      this._segKey = null;
      this._el.card.addEventListener('click', (e) => this._click(e));
      const info = q('.info');
      let t = null;
      info.addEventListener('pointerdown', () => { t = setTimeout(() => { buzz(); runAction(this._h, { action: 'more-info' }, this._c.entity); }, 500); });
      ['pointerup', 'pointercancel', 'pointerleave', 'pointermove'].forEach((ev) => info.addEventListener(ev, () => clearTimeout(t)));
      info.addEventListener('contextmenu', (e) => e.preventDefault());
    }

    _st() { return this._c?.entity ? this._h?.states[this._c.entity] : null; }
    _range(st) {
      const a = st.attributes;
      return ['heat_cool', 'auto'].includes(st.state) && Number.isFinite(a.target_temp_low) && Number.isFinite(a.target_temp_high);
    }
    _vals(st) {
      if (this._pend && Date.now() < this._pend.until && this._pend.range === this._range(st)) return this._pend;
      const a = st.attributes;
      return { temp: a.temperature, low: a.target_temp_low, high: a.target_temp_high };
    }

    _update() {
      if (!this._c || !this._el) return;
      const h = this._h, st = this._st(), e = this._el;
      if (!st) {
        setText(e.name, this._c.name ?? '');
        setText(e.n, '--'); setText(e.u, '');
        setHtml(e.set, ''); setText(e.hum, this._c.entity ? 'Not found' : 'Choose a climate entity');
        [e.dec, e.inc, e.pwr, e.modebtn].forEach((b) => { b.disabled = true; });
        return;
      }
      const a = st.attributes, state = st.state;
      const off = state === 'off', na = state === 'unavailable' || state === 'unknown';
      if (!off && !na) this._last = state;
      const m = CLIMATE_MODES[state];
      e.card.style.setProperty('--acc', off || na ? 'var(--state-inactive-color, var(--secondary-text-color))' : m?.color || 'var(--primary-color)');
      e.card.classList.toggle('act', ['heating', 'cooling'].includes(a.hvac_action));
      e.card.classList.toggle('off', off || na);
      e.card.classList.toggle('na', na);

      setText(e.name, this._c.name ?? a.friendly_name ?? this._c.entity);
      setText(e.n, fmtNum(a.current_temperature, h));
      setText(e.u, h?.config?.unit_system?.temperature || '°');
      const hs = this._c.humidity_entity ? parseFloat(h?.states[this._c.humidity_entity]?.state) : a.current_humidity;
      setHtml(e.hum, Number.isFinite(hs) ? `<ha-icon icon="mdi:water-percent"></ha-icon>${Math.round(hs)}%` : '');

      // modes
      const base = this._c.modes?.length ? this._c.modes : ['heat', 'cool', 'heat_cool', 'auto'];
      this._allowed = base.filter((x) => CLIMATE_MODES[x] && a.hvac_modes?.includes(x));
      const key = this._allowed.join();
      if (key !== this._segKey) {
        this._segKey = key;
        e.seg.innerHTML = this._allowed.map((x) =>
          `<button data-a="mode" data-m="${x}" aria-label="${CLIMATE_MODES[x].label}" title="${CLIMATE_MODES[x].label}"><ha-icon icon="${CLIMATE_MODES[x].icon}"></ha-icon></button>`).join('');
      }
      e.seg.querySelectorAll('button').forEach((b) => b.classList.toggle('on', b.dataset.m === state));
      const shown = CLIMATE_MODES[state] ? state : CLIMATE_MODES[this._last] ? this._last : this._allowed[0];
      e.modebtn.querySelector('ha-icon').setAttribute('icon', CLIMATE_MODES[shown]?.icon || 'mdi:thermostat');
      e.modebtn.disabled = na || !this._allowed.length;
      e.pwr.disabled = na;
      e.pwr.classList.toggle('on', !off && !na);

      // set point(s)
      const v = this._vals(st), range = this._range(st);
      if (range) {
        setHtml(e.set, ['low', 'high'].map((k) =>
          `<button class="e${this._edge === k ? ' sel' : ''}" data-a="edge" data-e="${k}">${fmtNum(v[k], h)}</button>`).join('<span>–</span>'));
      } else setHtml(e.set, Number.isFinite(v.temp) ? `${fmtNum(v.temp, h)}°` : '--');
      e.dec.disabled = e.inc.disabled = off || na;
    }

    _click(ev) {
      const t = ev.target.closest('[data-a]');
      if (!t || t.disabled) return;
      buzz();
      switch (t.dataset.a) {
        case 'dec': this._adjust(-1); break;
        case 'inc': this._adjust(1); break;
        case 'power': this._power(); break;
        case 'cycle': this._cycle(); break;
        case 'mode': this._setMode(t.dataset.m); break;
        case 'edge': this._edge = t.dataset.e; this._update(); break;
        default: break;
      }
    }

    _call(service, data) { return callSvc(this._h, 'climate', service, { entity_id: this._c.entity, ...data }); }
    _setMode(m) { if (m) this._call('set_hvac_mode', { hvac_mode: m }); }
    _cycle() {
      const st = this._st(); if (!st || !this._allowed.length) return;
      const i = this._allowed.indexOf(st.state);
      this._setMode(this._allowed[(i + 1) % this._allowed.length]);
    }
    _power() {
      const st = this._st(); if (!st) return;
      const modes = st.attributes.hvac_modes || [];
      if (st.state === 'off') {
        const t = modes.includes(this._last) ? this._last : ['heat', 'cool', 'heat_cool', 'auto'].find((x) => modes.includes(x)) || modes.find((x) => x !== 'off');
        this._setMode(t);
      } else if (modes.includes('off')) this._setMode('off');
      else this._call('turn_off');
    }

    _adjust(dir) {
      const st = this._st(); if (!st) return;
      const a = st.attributes, F = String(this._h?.config?.unit_system?.temperature || '').includes('F');
      const step = +this._c.step || a.target_temp_step || (F ? 1 : 0.5);
      const min = a.min_temp ?? (F ? 45 : 7), max = a.max_temp ?? (F ? 95 : 35);
      const snap = (x) => +(Math.round(x / step) * step).toFixed(2);
      const nxt = (x) => clamp(snap((Number.isFinite(x) ? x : a.current_temperature ?? min) + dir * step), min, max);
      const v = { ...this._vals(st) };
      const range = this._range(st);
      if (range) {
        v[this._edge] = nxt(v[this._edge]);
        if (v.low > v.high) { if (this._edge === 'low') v.high = v.low; else v.low = v.high; }
      } else v.temp = nxt(v.temp);
      this._pend = { temp: v.temp, low: v.low, high: v.high, range, until: Date.now() + 5000 };
      this._update();
      clearTimeout(this._tm);
      this._tm = setTimeout(() => {
        const p = this._pend;
        this._call('set_temperature', range ? { target_temp_low: p.low, target_temp_high: p.high } : { temperature: p.temp });
        p.until = Date.now() + 2500;
        setTimeout(() => this._update(), 2600);
      }, 700);
    }
  }

  /* ------------------------------------------------------------------ *
   * Card: separator
   * ------------------------------------------------------------------ */
  class MobileDeckSeparator extends HTMLElement {
    static getConfigElement() { return document.createElement('mobile-deck-separator-editor'); }
    static getStubConfig() { return { name: 'Living room', icon: 'mdi:sofa-outline' }; }
    constructor() { super(); this.attachShadow({ mode: 'open' }); }
    setConfig(c) {
      if (!c) throw new Error('Invalid configuration');
      this.shadowRoot.innerHTML =
        `<style>:host{display:block}.s{display:flex;align-items:center;gap:10px;padding:6px 6px;color:var(--primary-text-color);font-weight:600;font-size:15px}
ha-icon{--mdc-icon-size:22px;color:var(--secondary-text-color)}.l{flex:1;height:1px;background:linear-gradient(90deg,var(--divider-color),transparent)}</style>
<div class="s">${c.icon ? `<ha-icon icon="${esc(c.icon)}"></ha-icon>` : ''}<span>${esc(c.name ?? '')}</span><i class="l"></i></div>`;
    }
    getCardSize() { return 1; }
    getGridOptions() { return { columns: 12, rows: 1, min_rows: 1 }; }
  }

  /* ------------------------------------------------------------------ *
   * Card: popup (bottom sheet opened by a #hash, like Bubble Card pop-ups)
   * ------------------------------------------------------------------ */
  const POPUP_CSS = `
*{box-sizing:border-box}
:host{font-family:var(--primary-font-family,Roboto,system-ui,sans-serif)}
.scrim{position:fixed;inset:0;z-index:6;background:rgba(0,0,0,.5);opacity:0;pointer-events:none;transition:opacity .25s;touch-action:none}
.scrim.open{opacity:1;pointer-events:auto}
.sheet{position:fixed;left:0;right:0;bottom:0;margin:0 auto;max-width:640px;max-height:90vh;z-index:6;display:flex;flex-direction:column;
  background:var(--primary-background-color,#111);color:var(--primary-text-color);border-radius:28px 28px 0 0;
  transform:translateY(105%);visibility:hidden;transition:transform .4s cubic-bezier(.2,.9,.25,1),visibility 0s .4s;box-shadow:0 -10px 40px rgba(0,0,0,.4)}
.sheet.open{transform:none;visibility:visible;transition:transform .4s cubic-bezier(.2,.9,.25,1),visibility 0s}
.head{flex:none;touch-action:none;padding:0 12px}
.grab{width:38px;height:4px;border-radius:2px;background:var(--divider-color,#555);margin:10px auto 6px}
.row{display:flex;align-items:center;gap:10px;padding:4px 4px 10px}
.row ha-icon{--mdc-icon-size:24px;color:var(--secondary-text-color)}
h2{flex:1;margin:0;font-size:18px;font-weight:600;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.x{appearance:none;border:0;touch-action:manipulation;color:inherit;width:40px;height:40px;border-radius:50%;display:grid;place-items:center;cursor:pointer;
  background:rgba(var(--rgb-primary-text-color,255,255,255),.08)}
.body{display:flex;flex-direction:column;gap:12px;overflow-y:auto;overscroll-behavior:contain;padding:4px 12px calc(20px + env(safe-area-inset-bottom,0px))}
@media (prefers-reduced-motion:reduce){*{transition:none !important}}
`;

  class MobileDeckPopup extends HTMLElement {
    static getConfigElement() { return document.createElement('mobile-deck-popup-editor'); }
    static getStubConfig() {
      return { hash: '#popup', name: 'Popup', icon: 'mdi:window-maximize', cards: [{ type: 'markdown', content: 'Put any cards in here.' }] };
    }
    constructor() { super(); this.attachShadow({ mode: 'open' }); this._open = false; this._kids = []; this._built = false; }
    setConfig(c) {
      if (!c?.hash) throw new Error('Set a hash, for example #kitchen');
      this._c = { ...c, hash: c.hash.startsWith('#') ? c.hash : '#' + c.hash, cards: Array.isArray(c.cards) ? c.cards : [] };
      this._built = false; this._kids = [];
      if (this._pop) { this._pop.body.innerHTML = ''; this._fillHead(); }
      this._placeholder();
      this._sync();
    }
    set hass(h) { this._h = h; if (this._open) this._kids.forEach((k) => { k.hass = h; }); }
    getCardSize() { return 0; }
    getGridOptions() { return { columns: 12, rows: 1 }; }
    connectedCallback() { this._conn = true; requestAnimationFrame(() => this._start()); }
    disconnectedCallback() { this._conn = false; this._stop(); }

    _placeholder() {
      const c = this._c; if (!c) return;
      this.shadowRoot.innerHTML =
        `<style>${PLACEHOLDER_CSS}</style><div class="ph"><ha-icon icon="${esc(c.icon || 'mdi:window-maximize')}"></ha-icon>` +
        `<div><b>Popup ${esc(c.hash)}</b>${esc(c.name || '')} · ${c.cards.length} card(s). Open it with a dock item or button whose navigation path is ${esc(c.hash)}.</div></div>`;
    }

    _start() {
      if (!this._conn || !this._c || this._pop) return;
      this._placeholder();
      if (inPreview(this)) { this.classList.add('mdeck-edit'); return; }
      const host = document.createElement('div');
      host.className = 'mobile-deck-popup';
      document.body.appendChild(host);
      const r = host.attachShadow({ mode: 'open' });
      r.innerHTML =
        `<style>${POPUP_CSS}</style><div class="scrim"></div><section class="sheet" role="dialog" aria-modal="true">` +
        '<div class="head"><div class="grab"></div><div class="row"><ha-icon></ha-icon><h2></h2>' +
        '<button class="x" aria-label="Close"><ha-icon icon="mdi:close"></ha-icon></button></div></div><div class="body"></div></section>';
      this._pop = { host, scrim: r.querySelector('.scrim'), sheet: r.querySelector('.sheet'), head: r.querySelector('.head'), body: r.querySelector('.body'), root: r };
      this._fillHead();

      // Cards live in <body>, so re-dispatch HA events they fire (more-info, dialogs, toasts…) from inside the HA tree.
      for (const t of ['hass-more-info', 'show-dialog', 'hass-notification', 'll-custom']) {
        host.addEventListener(t, (e) => {
          if (e._mdFwd) return;
          e.stopPropagation();
          const n = new CustomEvent(t, { detail: e.detail, bubbles: true, composed: true });
          n._mdFwd = true;
          eventTarget().dispatchEvent(n);
        });
      }
      r.querySelector('.x').addEventListener('click', () => this.close());
      this._pop.scrim.addEventListener('click', () => this.close());
      this._dragInit();
      this._on = () => this._sync();
      ['location-changed', 'popstate', 'hashchange'].forEach((e) => window.addEventListener(e, this._on));
      this._esc = (e) => { if (e.key === 'Escape' && this._open) this.close(); };
      window.addEventListener('keydown', this._esc);
      Chrome.start();
      this._unsub = Chrome.sub(() => {
        const edit = Chrome.isEdit();
        this.classList.toggle('mdeck-edit', edit);
        this._sync();
      });
      this._sync();
    }

    _stop() {
      this._unsub?.(); this._unsub = null;
      if (this._on) ['location-changed', 'popstate', 'hashchange'].forEach((e) => window.removeEventListener(e, this._on));
      if (this._esc) window.removeEventListener('keydown', this._esc);
      this._pop?.host.remove();
      this._pop = null; this._open = false; this._built = false; this._kids = [];
    }

    _fillHead() {
      if (!this._pop || !this._c) return;
      const r = this._pop.root;
      r.querySelector('.row ha-icon').setAttribute('icon', this._c.icon || 'mdi:window-maximize');
      r.querySelector('h2').textContent = this._c.name || '';
    }

    _dragInit() {
      const { head, sheet } = this._pop;
      let d = null;
      head.addEventListener('pointerdown', (e) => {
        if (e.target.closest('button')) return;
        d = { y: e.clientY, t: Date.now(), dy: 0 };
        head.setPointerCapture(e.pointerId);
        sheet.style.transition = 'none';
      });
      head.addEventListener('pointermove', (e) => {
        if (!d) return;
        d.dy = Math.max(0, e.clientY - d.y);
        sheet.style.transform = `translateY(${d.dy}px)`;
      });
      const end = () => {
        if (!d) return;
        sheet.style.transition = ''; sheet.style.transform = '';
        const fast = d.dy / Math.max(1, Date.now() - d.t) > 0.6;
        const far = d.dy > 110;
        d = null;
        if (far || fast) this.close();
      };
      head.addEventListener('pointerup', end);
      head.addEventListener('pointercancel', end);
    }

    async _buildKids() {
      if (this._built) return;
      this._built = true;
      const helpers = await window.loadCardHelpers();
      for (const cfg of this._c.cards) {
        const el = await helpers.createCardElement(cfg);
        el.hass = this._h;
        this._kids.push(el);
        this._pop.body.appendChild(el);
      }
    }

    _sync() {
      if (!this._pop || !this._c) return;
      const want = !Chrome.isEdit() && location.hash === this._c.hash;
      if (want && !this._open) this._openIt();
      else if (!want && this._open) this._closeIt();
    }

    async _openIt() {
      this._open = true;
      await this._buildKids();
      this._kids.forEach((k) => { k.hass = this._h; });
      requestAnimationFrame(() => {
        if (!this._open || !this._pop) return;
        this._pop.scrim.classList.add('open');
        this._pop.sheet.classList.add('open');
      });
    }

    _closeIt() {
      this._open = false;
      this._pop?.scrim.classList.remove('open');
      this._pop?.sheet.classList.remove('open');
    }

    close() {
      if (history.state?.mdeck) history.back();
      else navigate(location.pathname + location.search, true);
    }
  }

  /* ------------------------------------------------------------------ *
   * Visual editors (every card ships its own setup UI)
   * ------------------------------------------------------------------ */
  let formReady;
  function ensureHaForm() {
    if (customElements.get('ha-form')) return Promise.resolve();
    formReady ??= (async () => {
      try {
        const helpers = await window.loadCardHelpers();
        const c = await helpers.createCardElement({ type: 'entities', entities: [] });
        await c?.constructor?.getConfigElement?.();
      } catch { /* ignore */ }
      await Promise.race([customElements.whenDefined('ha-form'), new Promise((r) => setTimeout(r, 4000))]);
    })();
    return formReady;
  }

  const LABELS = {
    entity: 'Entity', name: 'Name', icon: 'Icon', color: 'Active colour (optional, any CSS colour)',
    icon_bg_inactive: 'Icon circle fill (inactive)', icon_bg_active: 'Icon circle fill (active)',
    show_state: 'Show state', show_slider: 'Swipe-to-adjust slider',
    tap_action: 'Tap action', hold_action: 'Hold action', double_tap_action: 'Double-tap action',
    hash: 'Hash that opens this popup', cards: 'Cards (YAML list)',
    labels: 'Item labels', hide_header: 'Hide the top bar', hide_sidebar: 'Hide the sidebar',
    show_more: 'Show the Menu button', more_icon: 'Menu button icon', more_label: 'Menu button label',
    native_panels: 'Panels that keep the normal Home Assistant menus',
    humidity_entity: 'Humidity sensor (optional)', modes: 'Modes to offer (empty = all supported)', step: 'Temperature step (optional)',
    menu_show_panels: 'Show the panel grid',
    menu_shortcuts: 'Shortcuts to show', menu_profile: 'Show profile', menu_native_toggle: 'Show the "Show Home Assistant menus" switch',
  };

  const EDITOR_CSS = `
:host{display:block}
.h{font-weight:600;margin:18px 0 8px}
.note{color:var(--secondary-text-color);font-size:12px;line-height:1.4;margin:6px 0 0}
details{border:1px solid var(--divider-color);border-radius:12px;margin-bottom:8px;padding:0 12px 10px}
summary{display:flex;align-items:center;gap:10px;padding:10px 0;cursor:pointer;list-style:none;font-weight:500}
summary::-webkit-details-marker{display:none}
summary .n{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.ctl{display:flex;gap:2px}
.ib{appearance:none;border:0;background:none;color:var(--secondary-text-color);width:32px;height:32px;border-radius:50%;cursor:pointer;display:grid;place-items:center}
.ib:hover{background:var(--secondary-background-color)}.ib[disabled]{opacity:.3;pointer-events:none}
.acts{display:flex;flex-wrap:wrap;gap:8px;margin-top:10px}
.pr{display:flex;align-items:center;gap:10px;padding:2px 4px 2px 12px;border:1px solid var(--divider-color);border-radius:12px;margin-bottom:6px}
.pr.miss{opacity:.5}.pr .n{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.add{display:flex;gap:8px;margin-top:8px}
select{flex:1;min-width:0;padding:8px;border-radius:8px;border:1px solid var(--divider-color);background:var(--card-background-color);color:var(--primary-text-color);font:inherit}
.b{appearance:none;border:1px solid var(--primary-color);background:none;color:var(--primary-color);border-radius:18px;padding:8px 14px;font:inherit;font-size:13px;cursor:pointer}
.b.f{background:var(--primary-color);color:var(--text-primary-color,#fff)}.b[disabled]{opacity:.4;pointer-events:none}
`;

  class DeckEditor extends HTMLElement {
    constructor() { super(); this.attachShadow({ mode: 'open' }); this._forms = []; this._config = {}; }
    set hass(h) { this._hass = h; this._forms.forEach((f) => { f.hass = h; }); }
    async setConfig(c) {
      if (this._last && JSON.stringify(c) === this._last) { this._config = c; return; }
      this._config = { ...c };
      await ensureHaForm();
      this._draw();
    }
    _emit(cfg) {
      this._config = cfg;
      this._last = JSON.stringify(cfg);
      fire(this, 'config-changed', { config: cfg });
    }
    _form(schema, data, onChange, labels = LABELS) {
      const f = document.createElement('ha-form');
      f.hass = this._hass;
      f.schema = schema;
      f.data = data;
      f.computeLabel = (s) => labels[s.name] ?? s.label ?? s.name;
      f.addEventListener('value-changed', (e) => { e.stopPropagation(); onChange(e.detail.value); });
      this._forms.push(f);
      return f;
    }
    _shell() {
      this._forms = [];
      this.shadowRoot.innerHTML = `<style>${EDITOR_CSS}</style><div class="wrap"></div>`;
      return this.shadowRoot.querySelector('.wrap');
    }
  }

  const ACTIONS = (label, name, def) => ({ name, label, selector: { ui_action: { default_action: def } } });
  const actionsGroup = () => ({
    type: 'expandable', name: '', title: 'Actions',
    schema: [ACTIONS('Tap', 'tap_action', 'toggle'), ACTIONS('Hold', 'hold_action', 'more-info'), ACTIONS('Double tap', 'double_tap_action', 'none')],
  });

  class ButtonEditor extends DeckEditor {
    _draw() {
      const w = this._shell();
      const schema = [
        { name: 'entity', selector: { entity: {} } },
        { name: 'name', selector: { text: {} } },
        { name: 'icon', selector: { icon: {} }, context: { icon_entity: 'entity' } },
        { type: 'grid', name: '', schema: [{ name: 'show_state', selector: { boolean: {} } }, { name: 'show_slider', selector: { boolean: {} } }] },
        { name: 'color', selector: { text: {} } },
        { type: 'grid', name: '', schema: [
          { name: 'icon_bg_inactive', selector: { select: { mode: 'dropdown', options: ICON_BG_OPTIONS } } },
          { name: 'icon_bg_active', selector: { select: { mode: 'dropdown', options: ICON_BG_OPTIONS } } },
        ] },
        actionsGroup(),
      ];
      w.append(this._form(schema, { show_state: true, show_slider: true, icon_bg_inactive: 'default', icon_bg_active: 'default', ...this._config }, (v) => {
        const o = { ...v };
        for (const k of ['icon_bg_inactive', 'icon_bg_active']) if (o[k] === 'default') delete o[k];
        this._emit(clean(o));
      }));
      const n = document.createElement('p');
      n.className = 'note';
      n.textContent = 'Swipe sideways on the button to dim lights, move covers, set fan speed, media volume or number values. Tap toggles, hold opens details.';
      w.append(n);
    }
  }

  class SeparatorEditor extends DeckEditor {
    _draw() {
      const w = this._shell();
      w.append(this._form(
        [{ type: 'grid', name: '', schema: [{ name: 'name', selector: { text: {} } }, { name: 'icon', selector: { icon: {} } }] }],
        this._config, (v) => this._emit(clean(v))
      ));
    }
  }

  class PopupEditor extends DeckEditor {
    _draw() {
      const w = this._shell();
      const schema = [
        { name: 'hash', selector: { text: {} } },
        { type: 'grid', name: '', schema: [{ name: 'name', selector: { text: {} } }, { name: 'icon', selector: { icon: {} } }] },
        { name: 'cards', selector: { object: {} } },
      ];
      w.append(this._form(schema, this._config, (v) => this._emit(clean(v))));
      const n = document.createElement('p');
      n.className = 'note';
      n.textContent = 'Open this popup from a dock item or button: set its tap action to Navigate with the path equal to the hash (for example #kitchen). Put this card in the same view you open it from.';
      w.append(n);
    }
  }

  class ThermostatEditor extends DeckEditor {
    _draw() {
      const w = this._shell();
      const schema = [
        { name: 'entity', selector: { entity: { domain: 'climate' } } },
        { name: 'name', selector: { text: {} } },
        { name: 'humidity_entity', selector: { entity: { domain: 'sensor', device_class: 'humidity' } } },
        { name: 'modes', selector: { select: { multiple: true, mode: 'list', options: Object.entries(CLIMATE_MODES).map(([value, m]) => ({ value, label: m.label })) } } },
        { name: 'step', selector: { number: { min: 0.1, max: 5, step: 0.1, mode: 'box' } } },
      ];
      w.append(this._form(schema, this._config, (v) => this._emit(clean(v))));
      const n = document.createElement('p');
      n.className = 'note';
      n.textContent = 'One full-width row (12 columns by 1 row). The mode button cycles Heat, Cool and Auto; on wide screens all modes show as buttons. In Heat/Cool, tap a number to choose which end of the range the + and - buttons change. Hold the temperature to open the full controls.';
      w.append(n);
    }
  }

  const ITEM_SCHEMA = [
    { type: 'grid', name: '', schema: [{ name: 'name', selector: { text: {} } }, { name: 'icon', selector: { icon: {} } }] },
    { name: 'tap_action', selector: { ui_action: { default_action: 'navigate' } } },
    { name: 'entity', selector: { entity: {} } },
  ];
  const ITEM_LABELS = { ...LABELS, entity: 'Show a dot while this entity is on (optional)', tap_action: 'When tapped' };
  const dockSchema = (hass) => {
    return [
      { name: 'labels', selector: { select: { mode: 'dropdown', options: [
        { value: 'active', label: 'Only on the active item' }, { value: 'always', label: 'Always' }, { value: 'never', label: 'Never (icons only)' }] } } },
      { type: 'grid', name: '', schema: [{ name: 'hide_header', selector: { boolean: {} } }, { name: 'hide_sidebar', selector: { boolean: {} } }] },
      { type: 'grid', name: '', schema: [{ name: 'show_more', selector: { boolean: {} } }, { name: 'more_icon', selector: { icon: {} } }] },
      { type: 'expandable', name: '', title: 'Menu button contents', schema: [
        { type: 'grid', name: '', schema: [{ name: 'menu_profile', selector: { boolean: {} } }, { name: 'menu_native_toggle', selector: { boolean: {} } }] },
        { name: 'menu_shortcuts', selector: { select: { multiple: true, mode: 'list', options: [
          { value: 'search', label: 'Search' }, { value: 'assist', label: 'Assist' }, { value: 'edit', label: 'Edit dashboard' }, { value: 'reload', label: 'Reload' }] } } },
        { name: 'menu_show_panels', selector: { boolean: {} } },
      ] },
      { name: 'native_panels', selector: { text: { multiple: true } } },
    ];
  };

  class DockEditor extends DeckEditor {
    _draw() {
      const w = this._shell();
      this._open = this._open || new Set();
      const c = this._config;
      const data = {
        labels: 'active', hide_header: true, hide_sidebar: true, show_more: true, more_icon: 'mdi:dots-grid', native_panels: DEFAULT_NATIVE,
        menu_show_panels: true, menu_shortcuts: ['search', 'assist', 'edit', 'reload'], menu_profile: true, menu_native_toggle: true, ...c,
      };
      w.append(this._form(dockSchema(this._hass), data, (v) => this._emit(clean({ ...v, items: this._config.items, menu_panels: this._config.menu_panels }))));
      this._panelBox = document.createElement('div');
      w.append(this._panelBox);
      this._drawPanels();

      const h = document.createElement('div');
      h.className = 'h'; h.textContent = 'Items (up to 5)';
      w.append(h);
      this._list = document.createElement('div');
      w.append(this._list);
      this._drawItems();

      const acts = document.createElement('div');
      acts.className = 'acts';
      this._addBtn = this._btn('Add item', 'f', () => this._setItems([...this._items(), {
        name: 'New', icon: 'mdi:star-outline',
        tap_action: { action: 'navigate', navigation_path: `/${location.pathname.split('/')[1] || 'lovelace'}/0` },
      }]));
      acts.append(
        this._addBtn,
        this._btn('Fill from my dashboard views', '', () => {
          const views = Chrome.huiRoot()?.lovelace?.config?.views || [];
          const base = '/' + (location.pathname.split('/')[1] || 'lovelace');
          this._setItems(views.slice(0, 5).map((v, i) => ({
            name: v.title || v.path || `View ${i + 1}`, icon: v.icon || 'mdi:view-dashboard-outline',
            tap_action: { action: 'navigate', navigation_path: `${base}/${v.path ?? i}` },
          })));
        }),
        this._btn('Fill from the sidebar', '', () => {
          this._setItems(sidebarPanels(this._hass).slice(0, 4).map((p) => ({
            name: p.title, icon: p.icon, tap_action: { action: 'navigate', navigation_path: '/' + p.url },
          })));
        })
      );
      w.append(acts);
      const n = document.createElement('p');
      n.className = 'note';
      n.textContent = 'Under Menu button contents you choose the shortcuts, profile chip and menu switch. The panel list below lets you pick and reorder the panels. The dock stays on every dashboard once it has loaded. Add this card to each view for a seamless handover. Add ?mdeck=off to the URL to disable everything.';
      w.append(n);
    }

    _setPanels(arr) {
      const cfg = { ...this._config };
      if (arr?.length) cfg.menu_panels = arr; else delete cfg.menu_panels;
      this._emit(cfg);
      this._drawPanels();
    }
    _drawPanels() {
      const box = this._panelBox;
      if (!box) return;
      box.innerHTML = '';
      const all = sidebarPanels(this._hass, true);
      const byUrl = new Map(all.map((p) => [p.url, p]));
      const sel = Array.isArray(this._config.menu_panels) ? this._config.menu_panels : [];
      const h = document.createElement('div');
      h.className = 'h'; h.textContent = 'Panels in the Menu button';
      box.append(h);
      if (!sel.length) {
        const n = document.createElement('p');
        n.className = 'note';
        n.textContent = 'Showing every sidebar panel in sidebar order.';
        const acts = document.createElement('div');
        acts.className = 'acts';
        acts.append(this._btn('Choose and order panels', 'f', () => this._setPanels(sidebarPanels(this._hass).map((p) => p.url))));
        box.append(n, acts);
        return;
      }
      sel.forEach((url, i) => {
        const p = byUrl.get(url);
        const r = document.createElement('div');
        r.className = 'pr' + (p ? '' : ' miss');
        r.innerHTML = `<ha-icon icon="${esc(p?.icon || 'mdi:help-circle-outline')}"></ha-icon><span class="n">${esc(p?.title || url + ' (not found)')}</span>` +
          `<span class="ctl"><button class="ib" data-k="up" ${i === 0 ? 'disabled' : ''} aria-label="Move up"><ha-icon icon="mdi:arrow-up"></ha-icon></button>` +
          `<button class="ib" data-k="down" ${i === sel.length - 1 ? 'disabled' : ''} aria-label="Move down"><ha-icon icon="mdi:arrow-down"></ha-icon></button>` +
          '<button class="ib" data-k="del" aria-label="Remove"><ha-icon icon="mdi:close"></ha-icon></button></span>';
        r.addEventListener('click', (e) => {
          const k = e.target.closest('button')?.dataset.k;
          if (!k) return;
          const arr = [...sel];
          if (k === 'del') arr.splice(i, 1);
          else { const j = k === 'up' ? i - 1 : i + 1; [arr[i], arr[j]] = [arr[j], arr[i]]; }
          this._setPanels(arr);
        });
        box.append(r);
      });
      const rest = all.filter((p) => !sel.includes(p.url));
      const add = document.createElement('div');
      add.className = 'add';
      if (rest.length) {
        const dd = document.createElement('select');
        dd.innerHTML = '<option value="">Add a panel…</option>' + rest.map((p) => `<option value="${esc(p.url)}">${esc(p.title)}</option>`).join('');
        dd.addEventListener('change', () => { if (dd.value) this._setPanels([...sel, dd.value]); });
        add.append(dd);
      }
      add.append(this._btn('Reset to all', '', () => this._setPanels([])));
      box.append(add);
    }

    _items() { return Array.isArray(this._config.items) ? this._config.items : []; }
    _setItems(items, redraw = true) {
      this._emit({ ...this._config, items: items.slice(0, 5) });
      if (redraw) { this._drawItems(); this._addBtn.disabled = this._items().length >= 5; }
    }
    _btn(label, cls, fn) {
      const b = document.createElement('button');
      b.className = `b ${cls}`; b.textContent = label;
      b.addEventListener('click', fn);
      return b;
    }
    _drawItems() {
      this._forms = this._forms.filter((f) => !f._item);
      this._list.innerHTML = '';
      const items = this._items();
      items.forEach((it, i) => {
        const d = document.createElement('details');
        d.open = this._open.has(i);
        d.addEventListener('toggle', () => (d.open ? this._open.add(i) : this._open.delete(i)));
        const s = document.createElement('summary');
        s.innerHTML = `<ha-icon icon="${esc(it.icon || 'mdi:circle-outline')}"></ha-icon><span class="n">${esc(it.name || 'Item ' + (i + 1))}</span>` +
          `<span class="ctl"><button class="ib" data-k="up" ${i === 0 ? 'disabled' : ''} aria-label="Move up"><ha-icon icon="mdi:arrow-up"></ha-icon></button>` +
          `<button class="ib" data-k="down" ${i === items.length - 1 ? 'disabled' : ''} aria-label="Move down"><ha-icon icon="mdi:arrow-down"></ha-icon></button>` +
          '<button class="ib" data-k="del" aria-label="Remove"><ha-icon icon="mdi:delete-outline"></ha-icon></button></span>';
        s.addEventListener('click', (e) => {
          const k = e.target.closest('button')?.dataset.k;
          if (!k) return;
          e.preventDefault();
          const arr = [...this._items()];
          if (k === 'del') arr.splice(i, 1);
          else { const j = k === 'up' ? i - 1 : i + 1; [arr[i], arr[j]] = [arr[j], arr[i]]; }
          this._open = new Set();
          this._setItems(arr);
        });
        d.append(s);
        const f = this._form(ITEM_SCHEMA, it, (v) => {
          const arr = [...this._items()];
          arr[i] = clean(v);
          s.querySelector('.n').textContent = arr[i].name || 'Item ' + (i + 1);
          s.querySelector('ha-icon').setAttribute('icon', arr[i].icon || 'mdi:circle-outline');
          this._setItems(arr, false);
        }, ITEM_LABELS);
        f._item = true;
        d.append(f);
        this._list.append(d);
      });
    }
  }

  /* ------------------------------------------------------------------ *
   * Registration
   * ------------------------------------------------------------------ */
  const defs = {
    'mobile-deck-dock': MobileDeckDock,
    'mobile-deck-button': MobileDeckButton,
    'mobile-deck-separator': MobileDeckSeparator,
    'mobile-deck-popup': MobileDeckPopup,
    'mobile-deck-thermostat': MobileDeckThermostat,
    'mobile-deck-dock-editor': DockEditor,
    'mobile-deck-button-editor': ButtonEditor,
    'mobile-deck-separator-editor': SeparatorEditor,
    'mobile-deck-popup-editor': PopupEditor,
    'mobile-deck-thermostat-editor': ThermostatEditor,
  };
  for (const [name, cls] of Object.entries(defs)) if (!customElements.get(name)) customElements.define(name, cls);

  window.customCards = window.customCards || [];
  window.customCards.push(
    { type: 'mobile-deck-dock', name: 'Mobile Deck: Dock', preview: true, description: 'Floating bottom menu that replaces the top bar and sidebar.' },
    { type: 'mobile-deck-button', name: 'Mobile Deck: Button', preview: true, description: 'Pill button with swipe-to-adjust slider for lights, covers, fans, volume and numbers.' },
    { type: 'mobile-deck-popup', name: 'Mobile Deck: Popup', preview: false, description: 'Bottom sheet that opens from a #hash and holds any cards.' },
    { type: 'mobile-deck-thermostat', name: 'Mobile Deck: Thermostat', preview: true, description: 'Full-width single-row thermostat: temperature, humidity, set point, mode and power.' },
    { type: 'mobile-deck-separator', name: 'Mobile Deck: Separator', preview: true, description: 'Section heading with an icon and a fading line.' }
  );

  console.info(`%c MOBILE DECK %c v${VERSION} `, 'background:#03a9f4;color:#fff;font-weight:700', 'background:#222;color:#fff');
})();
