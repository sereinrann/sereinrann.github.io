/* =========================================================
   main.js —— 全站共用逻辑
   · 工具函数 / 主题色读取
   · Store：localStorage 存储（积分、最高分、奖励、盘数、音效）
   · Assets：/assets 官方素材加载与缺失容错（占位框）
   · SushiArt：内联 SVG 绘制的可爱寿司 / 盘子 / 奖励插画
   · Modal / Toast：替代 alert() 的弹窗与提示
   · Sound：WebAudio 合成音效（默认静音）
   · Chrome：顶部栏、底部导航、页脚
   · 页面初始化：首页、菜单页、游戏页框架（GameShell）
   依赖：i18n.js（window.I18N）、data.js（window.SUSHI_DATA）
   ========================================================= */
(function () {
  'use strict';

  const D = window.SUSHI_DATA;
  const I = window.I18N;
  const t = (k, v) => I.t(k, v);

  /* ---------------- 1. 工具函数 ---------------- */
  const $ = (sel, root = document) => root.querySelector(sel);
  const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const lerp = (a, b, p) => a + (b - a) * p;
  const rand = (a, b) => a + Math.random() * (b - a);
  const pick = (arr) => arr[Math.floor(Math.random() * arr.length)];
  const fmtPrice = (n) => D.CURRENCY + n;
  const vars = (obj) => JSON.stringify(obj).replace(/'/g, '&#39;'); // 用于 data-i18n-vars 属性
  const reducedMotion = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  const dishById = (id) => D.DISHES.find((d) => d.id === id);
  const plateById = (id) => D.PLATES.find((p) => p.id === id);
  const priceOfDish = (id) => plateById(dishById(id).plate).price;

  /** 读取 CSS 变量（Canvas 与 SVG 字符串使用，保证与 style.css 的品牌色一致） */
  const colorCache = {};
  function cssColor(varName, fallback) {
    if (colorCache[varName]) return colorCache[varName];
    const v = getComputedStyle(document.documentElement).getPropertyValue(varName).trim();
    return (colorCache[varName] = v || fallback || '#000');
  }
  const plateColor = (plateId) => {
    const p = plateById(plateId);
    return p ? cssColor(p.cssVar, p.fallback) : '#fff';
  };

  /* ---------------- 2. Store（localStorage） ---------------- */
  const STORE_KEY = 'sushiro.v1';
  const DEFAULTS = () => ({
    points: 0,                       // 盘子积分
    plates: 0,                       // 累计“吃掉”的盘数
    platesByDay: {},                 // { 'YYYY-MM-DD': n } 用于海报“今天吃了 XX 盘”
    best: { catch: 0, kitchen: 0, checkout: 0 },
    rounds: { catch: 0, kitchen: 0, checkout: 0 },
    rewards: {},                     // { rewardId: count }
    draws: 0,
    sound: false,                    // 音效默认关闭
    skipHelp: {},                    // { gameId: true } 不再显示玩法说明
  });
  const todayKey = () => {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  };
  const Store = {
    _data: null,
    get() {
      if (this._data) return this._data;
      let data = DEFAULTS();
      try {
        const raw = localStorage.getItem(STORE_KEY);
        if (raw) {
          const saved = JSON.parse(raw);
          data = Object.assign(data, saved);
          data.best = Object.assign(DEFAULTS().best, saved.best || {});
          data.rounds = Object.assign(DEFAULTS().rounds, saved.rounds || {});
        }
      } catch (e) { /* 存储不可用或数据损坏时使用默认值 */ }
      return (this._data = data);
    },
    save() {
      try { localStorage.setItem(STORE_KEY, JSON.stringify(this._data)); } catch (e) { /* 忽略（隐私模式等） */ }
      document.dispatchEvent(new CustomEvent('storechange'));
    },
    update(fn) { fn(this.get()); this.save(); },
    addPoints(n) { this.update((d) => { d.points = Math.max(0, d.points + n); }); },
    todayPlates() { return this.get().platesByDay[todayKey()] || 0; },
    /** 记录一局游戏结果，返回是否新纪录 */
    recordGame(id, { score, points, plates }) {
      let isBest = false;
      this.update((d) => {
        if (score > (d.best[id] || 0)) { d.best[id] = score; isBest = score > 0; }
        d.rounds[id] = (d.rounds[id] || 0) + 1;
        d.points += points;
        d.plates += plates;
        const k = todayKey();
        d.platesByDay[k] = (d.platesByDay[k] || 0) + plates;
      });
      return isBest;
    },
  };

  /* ---------------- 3. Assets（官方素材 + 容错） ----------------
     先读取 /assets/ 目录列表（python http.server 会返回文件清单），
     只加载确实存在的文件，避免空目录时产生 404；
     若目录列表不可用（如其他服务器），则直接尝试加载图片，失败即显示占位框。 */
  const ASSET_FILES = {
    logo: 'logo.png',
    logoSvg: 'logo.svg',               // 也支持矢量 logo
    mascot: 'mascot.png',
    mascotHappy: 'mascot-happy.png',
    mascotSad: 'mascot-sad.png',
  };
  // 缺失时的回退顺序
  const ASSET_FALLBACK = {
    logo: ['logo', 'logoSvg'],
    mascot: ['mascot', 'mascotHappy'],
    mascotHappy: ['mascotHappy'],
    mascotSad: ['mascotSad'],
  };
  const Assets = {
    _listing: undefined, // Set<string> | null(未知)
    _cache: {},
    listing() {
      if (this._listing !== undefined) return Promise.resolve(this._listing);
      if (this._listingP) return this._listingP;
      this._listingP = (location.protocol.startsWith('http')
        ? fetch('assets/', { cache: 'no-store' })
            .then((r) => (r.ok ? r.text() : Promise.reject()))
            .then((html) => {
              const set = new Set();
              html.replace(/href="([^"?#]+)"/g, (_, f) => { set.add(decodeURIComponent(f).replace(/^.*\//, '')); });
              return set;
            })
            .catch(() => null)
        : Promise.resolve(null)
      ).then((s) => (this._listing = s));
      return this._listingP;
    },
    /** 加载单个素材，成功返回 HTMLImageElement，失败返回 null（不会抛错） */
    loadOne(name) {
      if (this._cache[name]) return this._cache[name];
      const file = ASSET_FILES[name];
      this._cache[name] = this.listing().then((set) => {
        if (!file || (set && !set.has(file))) return null;
        return new Promise((res) => {
          const img = new Image();
          img.onload = () => res(img);
          img.onerror = () => res(null);
          img.src = 'assets/' + file;
        });
      });
      return this._cache[name];
    },
    /** 按回退顺序加载 */
    async load(name) {
      for (const n of ASSET_FALLBACK[name] || [name]) {
        const img = await this.loadOne(n);
        if (img) return img;
      }
      return null;
    },
    /** 将 <div class="asset" data-asset="logo"> 渲染为图片或占位框 */
    async mount(el) {
      const name = el.dataset.asset;
      const img = await this.load(name);
      el.innerHTML = '';
      if (img) {
        (el.closest('.kv-mascot') || el).hidden = false;
        const tag = document.createElement('img');
        tag.src = img.src;
        tag.setAttribute('data-i18n-attr', `alt:${name === 'logo' ? 'alt.logo' : 'alt.mascot'}`);
        tag.dataset.base = img.src;
        el.appendChild(tag);
      } else if (name !== 'logo') {
        // 吉祥物素材缺失：整块隐藏（不显示占位框）。以后放入 assets/mascot.png 会自动出现
        const wrap = el.closest('.kv-mascot') || el;
        wrap.hidden = true;
        const kv = el.closest('.kv-inner');
        if (kv) kv.classList.add('no-mascot');
        return;
      } else {
        const ph = document.createElement('div');
        ph.className = 'asset-placeholder';
        ph.setAttribute('data-i18n', name === 'logo' ? 'ph.logo' : 'ph.mascot');
        el.appendChild(ph);
      }
      I.apply(el);
    },
    mountAll(root = document) { $$('.asset[data-asset]', root).forEach((el) => this.mount(el)); },
    /** 吉祥物表情：有对应表情素材则切换图片，否则用抖动/跳跃动画代替 */
    async mood(el, mood) {
      if (!el) return;
      const img = $('img', el);
      const alt = await this.loadOne(mood === 'sad' ? 'mascotSad' : 'mascotHappy');
      clearTimeout(el._moodTimer);
      el.classList.remove('is-sad', 'is-happy');
      if (img && alt) {
        img.src = alt.src;
        el._moodTimer = setTimeout(() => { img.src = img.dataset.base; }, 800);
      } else {
        void el.offsetWidth; // 重新触发动画
        el.classList.add(mood === 'sad' ? 'is-sad' : 'is-happy');
        el._moodTimer = setTimeout(() => el.classList.remove('is-sad', 'is-happy'), 600);
      }
    },
  };

  /* ---------------- 4. SushiArt：可爱寿司 SVG ----------------
     viewBox 120×100，盘子在底部。所有颜色写成具体色值，
     以便转为 data URL 后在 Canvas 中绘制。 */
  const SOY = '#5b3a29';
  const RICE = '#fffdf7';
  function face(cx, cy, dark) {
    const ink = dark ? '#fff6e6' : '#2b1d16';
    return `<g>
      <ellipse cx="${cx - 9}" cy="${cy}" rx="2.7" ry="3.4" fill="${ink}"/>
      <ellipse cx="${cx + 9}" cy="${cy}" rx="2.7" ry="3.4" fill="${ink}"/>
      ${dark ? '' : `<circle cx="${cx - 8}" cy="${cy - 1.2}" r="1" fill="#fff"/><circle cx="${cx + 10}" cy="${cy - 1.2}" r="1" fill="#fff"/>`}
      <ellipse cx="${cx - 16}" cy="${cy + 5}" rx="4" ry="2.4" fill="#ff8fa3" opacity=".8"/>
      <ellipse cx="${cx + 16}" cy="${cy + 5}" rx="4" ry="2.4" fill="#ff8fa3" opacity=".8"/>
      <path d="M${cx - 4} ${cy + 4} Q${cx} ${cy + 8.5} ${cx + 4} ${cy + 4}" stroke="${ink}" stroke-width="2.2" fill="none" stroke-linecap="round"/>
    </g>`;
  }
  const st = `stroke="${SOY}" stroke-width="3" stroke-linejoin="round"`;
  const rice = `<rect x="24" y="50" width="72" height="28" rx="14" fill="${RICE}" ${st}/>`;
  const topping = (c) => `<path d="M18 56 C18 37 40 30 60 30 C82 30 102 37 102 56 C102 62 96 64 90 62 L30 62 C24 64 18 62 18 56Z" fill="${c}" ${st}/>`;
  const lines = (d, c, w = 3.5) => `<path d="${d}" stroke="${c}" stroke-width="${w}" fill="none" stroke-linecap="round"/>`;
  const gunkanBody = `<rect x="26" y="40" width="68" height="40" rx="12" fill="#2f5d3a" ${st}/><ellipse cx="60" cy="41" rx="33" ry="9" fill="${RICE}" ${st}/>`;

  const SHAPES = {
    maguro: () => rice + topping('#d7263d') + lines('M34 38 Q44 34 52 35', '#ff8b99', 3) + face(60, 47),
    salmon: () => rice + topping('#ff8a5b') + lines('M36 35 L30 58 M54 32 L48 60 M72 32 L66 60 M88 36 L84 59', '#ffd9c7') + face(60, 47),
    otoro: () => rice + topping('#f7a6b4') + lines('M30 40 Q40 46 34 56 M50 33 Q58 42 50 58 M72 33 Q80 44 72 58 M90 40 Q96 48 90 56', '#fff', 3) + face(60, 47),
    chutoro: () => rice + topping('#e8607a') + lines('M40 36 Q46 46 40 58 M80 36 Q86 46 80 58', '#ffc2cd', 3) + face(60, 47),
    buri: () => rice + topping('#f6dccb') + lines('M22 52 C30 40 44 34 60 34 C78 34 92 40 98 52', '#c9475a', 4) + face(60, 48),
    tako: () => rice + topping('#fff0f2') + lines('M20 52 C22 38 40 32 60 32 C80 32 98 38 100 52', '#b8475d', 7) +
      `<circle cx="32" cy="42" r="2.5" fill="#fbd3da"/><circle cx="60" cy="33" r="2.5" fill="#fbd3da"/><circle cx="88" cy="42" r="2.5" fill="#fbd3da"/>` + face(60, 50),
    amaebi: () => `<path d="M96 46 L116 34 L113 58Z" fill="#ff6b4a" ${st}/>` + rice + topping('#ff9e80') +
      lines('M40 33 L36 60 M58 31 L56 61 M76 32 L76 61', '#ffe0d6') + face(58, 47),
    tamago: () => rice + `<rect x="20" y="30" width="80" height="30" rx="9" fill="#ffd23f" ${st}/>` +
      `<rect x="74" y="27" width="14" height="52" rx="4" fill="#2f5d3a" ${st}/>` + face(46, 45),
    gunkan: () => gunkanBody +
      [[44, 37], [54, 34], [64, 34], [74, 37], [49, 41], [60, 40], [70, 41]].map(([x, y]) =>
        `<circle cx="${x}" cy="${y}" r="5" fill="#ff7b29" stroke="#c2410c" stroke-width="1.5"/><circle cx="${x - 1.5}" cy="${y - 1.5}" r="1.4" fill="#fff"/>`).join('') +
      face(60, 60, true),
    uni: () => gunkanBody +
      [[44, 37, -20], [54, 34, 10], [65, 35, -10], [75, 38, 20], [58, 41, 0]].map(([x, y, r]) =>
        `<ellipse cx="${x}" cy="${y}" rx="8" ry="4.5" transform="rotate(${r} ${x} ${y})" fill="#f6a623" stroke="#b86e00" stroke-width="1.5"/>`).join('') +
      face(60, 60, true),
    maki: () => `<rect x="28" y="22" width="64" height="60" rx="24" fill="#2f5d3a" ${st}/>` +
      `<rect x="35" y="29" width="50" height="46" rx="18" fill="${RICE}"/>` +
      `<rect x="52" y="34" width="16" height="13" rx="4" fill="#d7263d"/>` + face(60, 59),
    dessert: () => `<path d="M34 80 L43 44 Q60 37 77 44 L86 80 Z" fill="#ffd65c" ${st}/>` +
      `<path d="M43 44 Q60 36 77 44 L75 53 Q60 59 45 53Z" fill="#9c5b2e" ${st}/>` +
      `<circle cx="60" cy="37" r="8" fill="#fff" ${st}/>` +
      `<path d="M63 26 Q66 18 72 16" stroke="${SOY}" stroke-width="2.5" fill="none" stroke-linecap="round"/>` +
      `<circle cx="63" cy="28" r="5" fill="#e60012" ${st}/>` + face(60, 66),
  };
  const PLATE_SVG = (color) =>
    `<ellipse cx="60" cy="84" rx="54" ry="13" fill="${color}" ${st}/><ellipse cx="60" cy="82" rx="36" ry="7" fill="none" stroke="rgba(0,0,0,.15)" stroke-width="2"/>`;
  const SPARKLE = (x, y, s = 1) =>
    `<path transform="translate(${x} ${y}) scale(${s})" d="M0 -9 L2.5 -2.5 L9 0 L2.5 2.5 L0 9 L-2.5 2.5 L-9 0 L-2.5 -2.5Z" fill="#f2c230" stroke="${SOY}" stroke-width="1.5"/>`;

  const SushiArt = {
    shapes: Object.keys(SHAPES),
    /** 返回内部图形（不含 <svg> 外壳），opts: { plate: plateId|null, gold: bool } */
    inner(icon, opts = {}) {
      const body = (SHAPES[icon] || SHAPES.maguro)();
      const plate = opts.plate ? PLATE_SVG(plateColor(opts.plate)) : '';
      const gold = opts.gold ? SPARKLE(14, 22) + SPARKLE(106, 18, .8) + SPARKLE(104, 60, .6) : '';
      return plate + body + gold;
    },
    svg(icon, opts = {}) {
      const label = opts.label ? ` role="img" aria-label="${opts.label}"` : ' aria-hidden="true" focusable="false"';
      return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 120 100"${label}>${this.inner(icon, opts)}</svg>`;
    },
    /** 嵌套在其他 SVG 中使用 */
    nested(icon, x, y, w, h, opts = {}) {
      return `<svg x="${x}" y="${y}" width="${w}" height="${h}" viewBox="0 0 120 100">${this.inner(icon, opts)}</svg>`;
    },
    /** 侧视盘子图标（菜单分组标题、账单） */
    plateIcon(plateId) {
      return `<svg viewBox="0 0 60 32" aria-hidden="true" focusable="false"><ellipse cx="30" cy="18" rx="27" ry="10" fill="${plateColor(plateId)}" ${st}/><ellipse cx="30" cy="16" rx="16" ry="5" fill="none" stroke="rgba(0,0,0,.18)" stroke-width="2"/></svg>`;
    },
    /** Canvas 使用的图片缓存（data URL SVG） */
    _imgs: {},
    image(icon, opts = {}) {
      const key = `${icon}|${opts.plate || ''}|${opts.gold ? 1 : 0}`;
      if (!this._imgs[key]) {
        const img = new Image();
        img.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(this.svg(icon, opts));
        this._imgs[key] = img;
      }
      return this._imgs[key];
    },
    /** 奖励插画 */
    reward(r) {
      const tone = { common: '#8fb996', rare: '#5aa9e6', ultra: '#f2b705' }[r.rarity];
      let g = '';
      switch (r.type) {
        case 'title':
          g = `<path d="M44 62 L36 96 L50 88 L58 98 L60 64Z M76 62 L84 96 L70 88 L62 98 L60 64Z" fill="#e60012" ${st}/>
               <circle cx="60" cy="44" r="34" fill="${tone}" ${st}/><circle cx="60" cy="44" r="26" fill="#fff6e6" ${st}/>` +
              (r.art === 'belt' ? this.miniBelt(36, 34, 48) : this.nested(r.art, 38, 26, 44, 37));
          break;
        case 'sticker':
          g = `<g transform="rotate(-8 60 50)"><rect x="14" y="10" width="92" height="80" rx="24" fill="#fff" ${st} stroke-dasharray="7 5"/>` +
              this.nested(r.art, 18, 14, 84, 70) + `</g>`;
          break;
        case 'wallpaper':
          g = `<rect x="34" y="4" width="52" height="92" rx="12" fill="#2b1d16" ${st}/>
               <rect x="39" y="12" width="42" height="76" rx="6" fill="${r.art === 'buri' ? '#2f5d3a' : '#e60012'}"/>` +
              (r.art === 'belt' ? this.miniBelt(39, 44, 42) : this.nested(r.art, 41, 30, 38, 32) + SPARKLE(48, 22, .5) + SPARKLE(74, 74, .5));
          break;
        case 'frame': {
          const c = r.art === 'gold' ? '#f2b705' : '#e60012';
          g = `<circle cx="60" cy="50" r="40" fill="${c}" ${st}/><circle cx="60" cy="50" r="28" fill="#fff6e6" ${st}/>` +
              [0, 60, 120, 180, 240, 300].map((a) => {
                const x = 60 + 34 * Math.cos(a * Math.PI / 180), y = 50 + 34 * Math.sin(a * Math.PI / 180);
                return `<circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="3.5" fill="#fff"/>`;
              }).join('') + face(60, 50);
          break;
        }
        case 'coupon':
          g = `<path d="M10 24 H110 V42 A8 8 0 0 0 110 58 V76 H10 V58 A8 8 0 0 0 10 42Z" fill="#f2b705" ${st}/>
               <path d="M40 28 V72" stroke="${SOY}" stroke-width="3" stroke-dasharray="5 5"/>` +
              this.nested('otoro', 46, 30, 52, 44) + SPARKLE(22, 50, .8);
          break;
      }
      return `<svg viewBox="0 0 120 100" aria-hidden="true" focusable="false">${g}</svg>`;
    },
    miniBelt(x, y, w) {
      const h = w * 0.42;
      return `<rect x="${x}" y="${y + h * .55}" width="${w}" height="${h * .35}" rx="4" fill="${SOY}"/>` +
        this.nested('maguro', x, y, w / 2, h * .8) + this.nested('salmon', x + w / 2, y, w / 2, h * .8);
    },
  };

  /* ---------------- 5. Modal / Toast ---------------- */
  const Modal = {
    stack: [],
    isOpen() { return this.stack.length > 0; },
    /**
     * opts: { titleKey, titleVars, html, wide, closable(默认 true), actions:[{ key, cls, onClick(close), autofocus }], onClose }
     * html 中的文字请使用 data-i18n 标记，切换语言会自动更新。
     */
    open(opts) {
      const prev = document.activeElement;
      const back = document.createElement('div');
      back.className = 'modal-backdrop';
      const titleId = 'm-title-' + Date.now();
      back.innerHTML = `
        <div class="modal ${opts.wide ? 'modal-wide' : ''}" role="dialog" aria-modal="true" aria-labelledby="${titleId}">
          ${opts.closable === false ? '' : '<button class="modal-close" type="button" data-i18n-attr="aria-label:common.close">✕</button>'}
          <h2 id="${titleId}" data-i18n="${opts.titleKey}" ${opts.titleVars ? `data-i18n-vars='${vars(opts.titleVars)}'` : ''}></h2>
          <div class="modal-body">${opts.html || ''}</div>
          <div class="modal-actions"></div>
        </div>`;
      const modal = $('.modal', back);
      const actions = $('.modal-actions', back);
      let closed = false;
      const close = (result) => {
        if (closed) return;
        closed = true;
        back.remove();
        this.stack = this.stack.filter((m) => m !== api);
        document.removeEventListener('keydown', onKey, true);
        if (prev && prev.focus && document.contains(prev)) prev.focus();
        if (opts.onClose) opts.onClose(result);
      };
      (opts.actions || []).forEach((a) => {
        const b = document.createElement('button');
        b.type = 'button';
        b.className = 'btn ' + (a.cls || '');
        b.setAttribute('data-i18n', a.key);
        if (a.vars) b.setAttribute('data-i18n-vars', JSON.stringify(a.vars));
        if (a.autofocus) b.dataset.autofocus = '1';
        b.addEventListener('click', () => (a.onClick ? a.onClick(close) : close()));
        actions.appendChild(b);
      });
      if (!actions.children.length) actions.remove();
      const onKey = (e) => {
        if (this.stack[this.stack.length - 1] !== api) return;
        if (e.key === 'Escape' && opts.closable !== false) { e.preventDefault(); close(); }
        if (e.key === 'Tab') { // 焦点限制在弹窗内
          const f = $$('button, a[href], input, select, textarea, [tabindex]:not([tabindex="-1"])', modal).filter((x) => !x.disabled);
          if (!f.length) return;
          const first = f[0], last = f[f.length - 1];
          if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
          else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
        }
      };
      document.addEventListener('keydown', onKey, true);
      if (opts.closable !== false) {
        $('.modal-close', back).addEventListener('click', () => close());
        back.addEventListener('pointerdown', (e) => { if (e.target === back) close(); });
      }
      document.body.appendChild(back);
      I.apply(back);
      Assets.mountAll(back);
      const api = { el: modal, close };
      this.stack.push(api);
      const af = $('[data-autofocus]', modal) || $('.modal-actions .btn', modal) || $('.modal-close', modal);
      if (af) af.focus();
      return api;
    },
  };

  const Toast = {
    show(key, v, ms = 1800) {
      let zone = $('.toast-zone');
      if (!zone) {
        zone = document.createElement('div');
        zone.className = 'toast-zone';
        zone.setAttribute('role', 'status');
        zone.setAttribute('aria-live', 'polite');
        document.body.appendChild(zone);
      }
      const el = document.createElement('div');
      el.className = 'toast';
      el.setAttribute('data-i18n', key);
      if (v) el.setAttribute('data-i18n-vars', JSON.stringify(v));
      zone.appendChild(el);
      I.apply(el.parentNode);
      setTimeout(() => el.remove(), ms);
    },
  };

  /** 庆祝纸屑（遵循减少动态效果设置） */
  function confetti(n = 40) {
    if (reducedMotion()) return;
    const colors = [cssColor('--brand-red'), cssColor('--mustard'), cssColor('--salmon'), cssColor('--nori'), '#fff'];
    for (let i = 0; i < n; i++) {
      const c = document.createElement('i');
      c.className = 'confetti';
      c.style.left = rand(0, 100) + 'vw';
      c.style.background = pick(colors);
      c.style.animationDelay = rand(0, .4) + 's';
      c.style.animationDuration = rand(1.2, 2) + 's';
      document.body.appendChild(c);
      setTimeout(() => c.remove(), 2600);
    }
  }

  /* ---------------- 6. Sound（WebAudio 合成，默认静音） ---------------- */
  const Sound = {
    ctx: null,
    get on() { return !!Store.get().sound; },
    toggle() { Store.update((d) => { d.sound = !d.sound; }); if (this.on) this.play('click'); },
    tone(freq, dur, type = 'sine', when = 0, vol = 0.12) {
      const c = this.ctx;
      const o = c.createOscillator(), g = c.createGain();
      o.type = type; o.frequency.value = freq;
      const t0 = c.currentTime + when;
      g.gain.setValueAtTime(0.0001, t0);
      g.gain.exponentialRampToValueAtTime(vol, t0 + 0.01);
      g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
      o.connect(g).connect(c.destination);
      o.start(t0); o.stop(t0 + dur + 0.02);
    },
    play(name) {
      if (!this.on) return;
      try {
        if (!this.ctx) this.ctx = new (window.AudioContext || window.webkitAudioContext)();
        if (this.ctx.state === 'suspended') this.ctx.resume();
        const seq = {
          click: [[660, .06, 'triangle']],
          good: [[660, .08, 'triangle'], [990, .1, 'triangle', .07]],
          bad: [[180, .18, 'square', 0, .06]],
          perfect: [[784, .08, 'triangle'], [988, .08, 'triangle', .07], [1318, .14, 'triangle', .14]],
          tick: [[1200, .03, 'square', 0, .04]],
          win: [[523, .12, 'triangle'], [659, .12, 'triangle', .12], [784, .12, 'triangle', .24], [1046, .25, 'triangle', .36]],
          switch: [[440, .05, 'square', 0, .05]],
        }[name] || [];
        seq.forEach(([f, d, ty, w, v]) => this.tone(f, d, ty, w || 0, v || 0.12));
      } catch (e) { /* 浏览器不支持时静默 */ }
    },
  };

  /* ---------------- 7. Chrome：顶部栏 / 底部导航 / 页脚 ---------------- */
  const ICONS = {
    home: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 11 12 4l9 7"/><path d="M5 10v10h14V10"/><path d="M10 20v-5h4v5"/></svg>',
    menu: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><ellipse cx="12" cy="17" rx="9" ry="3"/><path d="M6 15c0-4 2.5-7 6-7s6 3 6 7"/><path d="M9 11h6"/></svg>',
    play: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="2" y="7" width="20" height="11" rx="5"/><path d="M7 11v3M5.5 12.5h3"/><circle cx="16" cy="11.5" r=".8" fill="currentColor"/><circle cx="18" cy="13.5" r=".8" fill="currentColor"/></svg>',
    plates: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><ellipse cx="12" cy="18" rx="9" ry="2.5"/><ellipse cx="12" cy="13" rx="8" ry="2.2"/><ellipse cx="12" cy="8" rx="7" ry="2"/></svg>',
    soundOn: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 9v6h4l5 4V5L8 9z"/><path d="M16 9a4 4 0 0 1 0 6M18.5 6.5a8 8 0 0 1 0 11"/></svg>',
    soundOff: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 9v6h4l5 4V5L8 9z"/><path d="m17 9 5 6M22 9l-5 6"/></svg>',
    coin: '<svg viewBox="0 0 32 32" aria-hidden="true"><ellipse cx="16" cy="20" rx="13" ry="6" fill="#f2b705" stroke="#5b3a29" stroke-width="2.5"/><ellipse cx="16" cy="18" rx="7" ry="3" fill="none" stroke="rgba(0,0,0,.2)" stroke-width="2"/></svg>',
  };
  const NAV = [
    { id: 'home', href: 'index.html', key: 'nav.home', icon: 'home' },
    { id: 'menu', href: 'menu.html', key: 'nav.menu', icon: 'menu' },
    { id: 'play', href: 'play.html', key: 'nav.play', icon: 'play' },
    { id: 'plates', href: 'my-plates.html', key: 'nav.plates', icon: 'plates' },
  ];

  function renderChrome() {
    const page = document.body.dataset.page;
    const header = document.createElement('header');
    header.className = 'site-header';
    header.innerHTML = `
      <div class="container">
        <a class="brand-link" href="index.html" data-i18n-attr="aria-label:nav.homeAria">
          <span class="asset" data-asset="logo"></span>
          <span class="brand-tag" data-i18n="brand.tag"></span>
        </a>
        <div class="header-actions">
          <a class="points-pill" href="my-plates.html" data-i18n-attr="aria-label:header.pointsAria;title:header.pointsAria">
            ${ICONS.coin}<span id="points-count">0</span>
          </a>
          <button class="icon-btn" type="button" id="sound-toggle"></button>
          <button class="lang-toggle" type="button" id="lang-toggle" data-i18n-attr="aria-label:header.langAria;title:header.langAria">
            <span data-l="zh">中</span>/<span data-l="en">EN</span>
          </button>
        </div>
      </div>`;
    document.body.prepend(header);

    const nav = document.createElement('nav');
    nav.className = 'bottom-nav';
    nav.setAttribute('data-i18n-attr', 'aria-label:nav.aria');
    nav.innerHTML = NAV.map((n) =>
      `<a href="${n.href}" ${n.id === page ? 'aria-current="page"' : ''}>${ICONS[n.icon]}<span data-i18n="${n.key}"></span></a>`
    ).join('');
    document.body.appendChild(nav);

    const footer = document.createElement('footer');
    footer.className = 'site-footer';
    footer.innerHTML = `<div class="container">
      <p data-i18n="footer.disclaimer"></p>
      <p data-i18n="footer.note"></p>
    </div>`;
    (document.querySelector('main') || document.body).after(footer);

    $('#lang-toggle').addEventListener('click', () => { I.toggle(); Sound.play('click'); });
    $('#sound-toggle').addEventListener('click', () => Sound.toggle());
    updateChrome();
  }

  function updateChrome() {
    const pc = $('#points-count');
    if (pc) pc.textContent = Store.get().points;
    const sb = $('#sound-toggle');
    if (sb) {
      sb.innerHTML = Sound.on ? ICONS.soundOn : ICONS.soundOff;
      sb.setAttribute('aria-pressed', String(Sound.on));
      sb.setAttribute('data-i18n-attr', `aria-label:${Sound.on ? 'header.soundOn' : 'header.soundOff'};title:${Sound.on ? 'header.soundOn' : 'header.soundOff'}`);
      I.apply(sb.parentNode);
    }
    $$('#lang-toggle span[data-l]').forEach((s) => s.classList.toggle('is-active', s.dataset.l === I.lang));
  }

  /* ---------------- 8. 菜品详情卡（首页 / 菜单共用） ---------------- */
  function showDish(id) {
    const d = dishById(id);
    const p = plateById(d.plate);
    const tags = d.tags.map((tg) => `<span class="chip chip-${tg}" data-i18n="tag.${tg}"></span>`).join(' ');
    Modal.open({
      titleKey: `dish.${id}.name`,
      html: `
        <div class="dish-detail-art">${SushiArt.svg(d.icon, { plate: d.plate, gold: d.tags.includes('seasonal') })}</div>
        <div class="btn-row" style="margin-bottom:10px">
          <span class="price-dot"><i style="background:${plateColor(d.plate)}"></i><span data-i18n="${p.nameKey}"></span></span>
          <span class="price-tag">${fmtPrice(p.price)}</span> ${tags}
        </div>
        <p data-i18n="dish.${id}.desc"></p>
        <p class="section-sub" data-i18n="common.pricePlaceholder"></p>`,
      actions: [
        { key: 'common.gotIt', cls: 'btn-ghost' },
        { key: 'home.cta', onClick: () => { location.href = 'play.html'; } },
      ],
    });
  }

  /* ---------------- 9. 首页 ---------------- */
  const QUICK_ICONS = {
    menu: ICONS.menu,
    store: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 21s-7-6.2-7-11.5A7 7 0 0 1 19 9.5C19 14.8 12 21 12 21z"/><circle cx="12" cy="9.5" r="2.5"/></svg>',
    queue: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="4" y="3" width="16" height="18" rx="3"/><path d="M8 8h8M8 12h8M8 16h5"/></svg>',
    takeout: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 8h14l-1.5 12h-11z"/><path d="M9 8V6a3 3 0 0 1 6 0v2"/></svg>',
    points: ICONS.plates,
  };

  /** 远程取号（演示）：随机号码 + 前方组数 */
  function takeQueue(storeId) {
    const q = D.QUEUE;
    const s = D.STORES.find((x) => x.id === storeId) || D.STORES[0];
    const ahead = s._wait != null ? s._wait : s.waitBase;
    const no = q.prefix + Math.floor(rand(100, 999));
    Sound.play('good');
    Modal.open({
      titleKey: 'home.queueTitle',
      html: `<div class="tablet"><div class="tablet-screen">
          <small data-i18n="store.${s.id}.name"></small>
          <div class="queue-no">${no}</div>
          <div data-i18n="home.queueAhead" data-i18n-vars='${vars({ n: ahead, m: ahead * q.minutesPerGroup })}'></div>
        </div></div>
        <p class="section-sub" style="margin-top:12px" data-i18n="home.demoNote"></p>`,
      actions: [{ key: 'common.gotIt', autofocus: true }],
    });
  }

  function initHome() {
    // 主视觉旁的寿司
    $('#kv-sushi').innerHTML = ['otoro', 'buri', 'salmon'].map((i, k) =>
      SushiArt.svg(i, { plate: ['black', 'gold', 'white'][k], gold: k === 1 })).join('');

    // 快捷服务（对应官网常见的：菜单 / 找门店 / 取号预约 / 外带外卖 / 会员）
    const quick = [
      { id: 'menu', href: 'menu.html' },
      { id: 'store', href: '#stores' },
      { id: 'queue', action: () => takeQueue(D.STORES[0].id) },
      { id: 'takeout', action: () => Modal.open({ titleKey: 'home.qTakeout', html: '<p data-i18n="home.takeoutBody"></p><p class="section-sub" data-i18n="home.demoNote"></p>', actions: [{ key: 'common.gotIt' }] }) },
      { id: 'points', href: 'my-plates.html' },
    ];
    $('#quick').innerHTML = quick.map((q) => {
      const inner = `${QUICK_ICONS[q.id]}<span data-i18n="home.q${q.id[0].toUpperCase() + q.id.slice(1)}"></span>`;
      return q.href ? `<a class="quick-item" href="${q.href}">${inner}</a>` : `<button type="button" class="quick-item" data-q="${q.id}">${inner}</button>`;
    }).join('');
    $('#quick').addEventListener('click', (e) => {
      const b = e.target.closest('button[data-q]');
      if (b) quick.find((q) => q.id === b.dataset.q).action();
    });

    // 推荐活动（横向滑动卡片）
    const rec = $('#rec-list');
    rec.innerHTML = D.CAMPAIGNS.map((c) => `
      <button type="button" class="promo" data-c="${c.id}" style="--promo-bg: var(${c.bg})">
        <span class="promo-art">${SushiArt.svg(c.art, { plate: c.plate, gold: c.id === 'winter' })}</span>
        <span class="promo-text">
          <small data-i18n="campaign.${c.id}.period"></small>
          <b data-i18n="campaign.${c.id}.title"></b>
          <span class="promo-price" data-i18n="home.priceFrom" data-i18n-vars='${vars({ p: fmtPrice(c.priceFrom) })}'></span>
        </span>
      </button>`).join('');
    rec.addEventListener('click', (e) => {
      const b = e.target.closest('.promo');
      if (!b) return;
      const c = D.CAMPAIGNS.find((x) => x.id === b.dataset.c);
      Sound.play('click');
      Modal.open({
        titleKey: `campaign.${c.id}.title`,
        html: `<div class="dish-detail-art">${SushiArt.svg(c.art, { plate: c.plate, gold: c.id === 'winter' })}</div>
          <p><span class="chip chip-seasonal" data-i18n="campaign.${c.id}.period"></span>
          <span class="price-tag" data-i18n="home.priceFrom" data-i18n-vars='${vars({ p: fmtPrice(c.priceFrom) })}'></span></p>
          <p data-i18n="campaign.${c.id}.desc"></p>
          <p class="section-sub" data-i18n="home.demoNote"></p>`,
        actions: [{ key: 'common.close', cls: 'btn-ghost' }, { key: 'home.kvMenu', onClick: () => { location.href = 'menu.html'; } }],
      });
    });
    const scrollBy = (dir) => rec.scrollBy({ left: dir * rec.clientWidth * 0.8, behavior: reducedMotion() ? 'auto' : 'smooth' });
    $('#rec-prev').addEventListener('click', () => scrollBy(-1));
    $('#rec-next').addEventListener('click', () => scrollBy(1));

    // 传送带：复制一份实现无缝循环，复制品对读屏隐藏且不可聚焦
    const track = $('#conveyor-track');
    const plateBtn = (id, clone) => {
      const d = dishById(id);
      const flag = d.tags.includes('seasonal') ? 'tag.seasonal' : 'tag.popular';
      return `<button type="button" class="plate-btn" data-dish="${id}" ${clone ? 'tabindex="-1" aria-hidden="true"' : ''}>
        <span class="plate-flag" data-i18n="${flag}"></span>
        ${SushiArt.svg(d.icon, { plate: d.plate, gold: d.tags.includes('seasonal') })}
        <span class="plate-label"><span data-i18n="dish.${id}.name"></span> · ${fmtPrice(priceOfDish(id))}</span>
      </button>`;
    };
    const list = D.CONVEYOR_FEATURED;
    track.innerHTML = list.map((id) => plateBtn(id, false)).join('') + list.map((id) => plateBtn(id, true)).join('');
    track.addEventListener('click', (e) => {
      const b = e.target.closest('.plate-btn');
      if (b) { Sound.play('click'); showDish(b.dataset.dish); }
    });

    // 菜单入口
    $('#ml-season').innerHTML = SushiArt.svg('buri', { plate: 'gold', gold: true });
    $('#price-row').innerHTML = D.PLATES.map((p) =>
      `<span class="price-dot"><i style="background:${plateColor(p.id)}"></i>${fmtPrice(p.price)}</span>`).join('');
    $('#ml-soldout').innerHTML = SushiArt.svg('uni', { plate: 'black' });
    $('#soldout-btn').addEventListener('click', () => Modal.open({
      titleKey: 'home.menuSoldout',
      html: `<ul>${D.SOLDOUT.map((id) => `<li><b data-i18n="dish.${id}.name"></b> — <span data-i18n="home.soldoutItem"></span></li>`).join('')}</ul>
        <p class="section-sub" data-i18n="home.demoNote"></p>`,
      actions: [{ key: 'common.gotIt' }],
    }));

    // 门店与远程取号（虚构示例门店）
    const renderStores = () => {
      const q = ($('#store-search').value || '').trim().toLowerCase();
      const items = D.STORES.filter((s) => !q || (t(`store.${s.id}.name`) + t(`store.${s.id}.addr`)).toLowerCase().includes(q));
      $('#store-list').innerHTML = items.length ? items.map((s) => {
        const w = s._wait;
        return `<li class="card store">
          <div class="store-info"><b data-i18n="store.${s.id}.name"></b><small data-i18n="store.${s.id}.addr"></small></div>
          <span class="store-wait ${w === 0 ? 'is-free' : ''}" data-i18n="${w === 0 ? 'home.noWait' : 'home.waitGroups'}" data-i18n-vars='${vars({ n: w })}'></span>
          <button type="button" class="btn btn-sm btn-green" data-store="${s.id}" data-i18n="home.takeNumber"></button>
        </li>`;
      }).join('') : '<li class="section-sub" data-i18n="home.noStore"></li>';
      I.apply($('#store-list'));
    };
    D.STORES.forEach((s) => { s._wait = s.waitBase ? Math.max(1, s.waitBase + Math.floor(rand(-2, 3))) : 0; });
    $('#store-search').addEventListener('input', renderStores);
    $('#store-list').addEventListener('click', (e) => {
      const b = e.target.closest('[data-store]');
      if (b) takeQueue(b.dataset.store);
    });
    document.addEventListener('langchange', renderStores);
    renderStores();

    // 店内体验
    const featArt = {
      plates: `<span class="price-row">${D.PLATES.map((p) => `<span class="price-dot"><i style="background:${plateColor(p.id)}"></i>${fmtPrice(p.price)}</span>`).join('')}</span>`,
      express: `<svg viewBox="0 0 260 110" aria-hidden="true">
        <rect x="6" y="30" width="56" height="50" rx="12" fill="${cssColor('--soy')}"/>
        <path d="M62 55 H120 C140 55 140 25 160 25 H250 M120 55 C140 55 140 85 160 85 H250" stroke="${cssColor('--brand-red')}" stroke-width="8" fill="none" stroke-linecap="round"/>
        <circle cx="120" cy="55" r="10" fill="${cssColor('--mustard')}" stroke="${SOY}" stroke-width="3"/>
        ${SushiArt.nested('salmon', 168, 2, 52, 44, { plate: 'white' })}
        <rect x="226" y="66" width="30" height="38" rx="8" fill="#fff" stroke="${SOY}" stroke-width="3"/></svg>`,
      tablet: `<svg viewBox="0 0 200 110" aria-hidden="true"><rect x="50" y="8" width="100" height="94" rx="12" fill="#2b1d16"/>
        <rect x="58" y="16" width="84" height="70" rx="6" fill="#fff"/>
        ${SushiArt.nested('maguro', 62, 20, 36, 30)}${SushiArt.nested('tamago', 102, 20, 36, 30)}
        <rect x="66" y="60" width="68" height="18" rx="9" fill="${cssColor('--brand-red')}"/></svg>`,
      cashless: `<svg viewBox="0 0 200 110" aria-hidden="true"><rect x="40" y="22" width="120" height="72" rx="12" fill="${cssColor('--mustard')}" stroke="${SOY}" stroke-width="3"/>
        <rect x="40" y="38" width="120" height="14" fill="${SOY}"/><rect x="54" y="66" width="40" height="10" rx="5" fill="#fff"/>
        <circle cx="140" cy="72" r="10" fill="${cssColor('--brand-red')}"/></svg>`,
    };
    $('#features').innerHTML = D.FEATURES.map((f) => `
      <article class="card feature-card">
        <div class="feature-icon">${featArt[f]}</div>
        <h3 data-i18n="feature.${f}.title"></h3>
        <p data-i18n="feature.${f}.body"></p>
      </article>`).join('');

    // 资讯
    $('#news-list').innerHTML = D.NEWS.map((n) => `
      <li><button type="button" class="news-item" data-n="${n.id}">
        <time datetime="${n.date}">${n.date.replace(/-/g, '.')}</time>
        <span class="chip news-cat news-${n.cat}" data-i18n="news.cat.${n.cat}"></span>
        <span class="news-title" data-i18n="news.${n.id}.title"></span>
      </button></li>`).join('');
    $('#news-list').addEventListener('click', (e) => {
      const b = e.target.closest('[data-n]');
      if (!b) return;
      const n = D.NEWS.find((x) => x.id === b.dataset.n);
      Modal.open({
        titleKey: `news.${n.id}.title`,
        html: `<p><time>${n.date.replace(/-/g, '.')}</time> · <span data-i18n="news.cat.${n.cat}"></span></p>
          <p data-i18n="news.${n.id}.body"></p><p class="section-sub" data-i18n="home.demoNote"></p>`,
        actions: [{ key: 'common.close' }],
      });
    });

    // 会员积分 / 小游戏插画
    $('#app-art').innerHTML = ['maguro', 'salmon', 'tamago'].map((i) => SushiArt.svg(i, { plate: 'gold' })).join('');
  }

  /* ---------------- 10. 菜单页 ---------------- */
  function initMenu() {
    $('#season-icons').innerHTML = D.DISHES.filter((d) => d.tags.includes('seasonal'))
      .map((d) => SushiArt.svg(d.icon, { plate: d.plate, gold: true })).join('');

    const bar = $('#filter-bar');
    const groupsEl = $('#menu-groups');
    bar.innerHTML = `<button type="button" class="chip chip-btn" data-filter="all" aria-pressed="true" data-i18n="menu.all"></button>` +
      D.PLATES.map((p) => `<button type="button" class="chip chip-btn" data-filter="${p.id}" aria-pressed="false">
        <span class="dot" style="background:${plateColor(p.id)}"></span><span data-i18n="${p.nameKey}"></span> ${fmtPrice(p.price)}</button>`).join('');

    groupsEl.innerHTML = D.PLATES.map((p) => {
      const dishes = D.DISHES.filter((d) => d.plate === p.id);
      if (!dishes.length) return '';
      return `<section class="plate-group" data-plate="${p.id}" aria-labelledby="g-${p.id}">
        <div class="plate-group-head">${SushiArt.plateIcon(p.id)}
          <h2 id="g-${p.id}" data-i18n="${p.nameKey}"></h2><span class="price-tag">${fmtPrice(p.price)}</span>
        </div>
        <div class="dish-grid">${dishes.map((d) => `
          <button type="button" class="dish-card bouncy" data-dish="${d.id}">
            ${SushiArt.svg(d.icon, { plate: d.plate, gold: d.tags.includes('seasonal') })}
            <h3 data-i18n="dish.${d.id}.name"></h3>
            <p class="quip" data-i18n="dish.${d.id}.quip"></p>
            <div class="meta"><span class="price-tag">${fmtPrice(p.price)}</span>
              <span>${d.tags.map((tg) => `<span class="chip chip-${tg}" data-i18n="tag.${tg}"></span>`).join(' ')}</span></div>
          </button>`).join('')}
        </div></section>`;
    }).join('');

    bar.addEventListener('click', (e) => {
      const b = e.target.closest('[data-filter]');
      if (!b) return;
      $$('[data-filter]', bar).forEach((x) => x.setAttribute('aria-pressed', String(x === b)));
      $$('.plate-group', groupsEl).forEach((g) => { g.hidden = b.dataset.filter !== 'all' && g.dataset.plate !== b.dataset.filter; });
      Sound.play('click');
    });
    groupsEl.addEventListener('click', (e) => {
      const c = e.target.closest('.dish-card');
      if (c) { Sound.play('click'); showDish(c.dataset.dish); }
    });
  }

  /* ---------------- 11. GameShell：三个游戏共用的外壳 ----------------
     负责：画布尺寸/高清屏、主循环、计时、暂停、开始/结束界面、
     玩法说明弹窗、结算与存档、飘字和闪光、键盘/鼠标/触屏输入分发。
     每个游戏通过 window.SushiGames[id] 注册，接口见 game-catch.js 顶部注释。 */
  const GameShell = {
    game: null, state: 'idle', ctx: null, W: 0, H: 0,
    score: 0, points: 0, plates: 0, elapsed: 0, floats: [], flashT: 0, flashColor: '#fff',

    init() {
      this.canvas = $('#game-canvas');
      this.ctx = this.canvas.getContext('2d');
      this.stage = $('#stage');
      this.overlay = $('#stage-overlay');
      this.mascotEl = $('#hud-mascot');

      // 指针（鼠标 + 触屏统一）
      this.canvas.addEventListener('pointerdown', (e) => {
        if (this.state !== 'running') return;
        e.preventDefault();
        const r = this.canvas.getBoundingClientRect();
        this.game.onPointer((e.clientX - r.left) * (this.W / r.width), (e.clientY - r.top) * (this.H / r.height), this);
      });
      // 键盘
      document.addEventListener('keydown', (e) => this.onKey(e));
      $('#btn-start').addEventListener('click', () => this.requestStart());
      $('#btn-pause').addEventListener('click', () => this.togglePause());
      $('#btn-help').addEventListener('click', () => this.showHelp(false));
      $('#btn-restart').addEventListener('click', () => { this.stop(); this.requestStart(); });
      window.addEventListener('resize', () => this.resize());
      document.addEventListener('visibilitychange', () => { if (document.hidden && this.state === 'running') this.pause(); });
      document.addEventListener('langchange', () => { this.renderOverlay(); this.renderHud(); this.draw(); });

      let last = performance.now();
      const loop = (now) => {
        const dt = Math.min(0.1, (now - last) / 1000); // 掉帧时最多补 0.1 秒，避免游戏变慢动作
        last = now;
        this.tick(dt);
        requestAnimationFrame(loop);
      };
      requestAnimationFrame(loop);
    },

    select(id) {
      this.stop();
      this.game = window.SushiGames[id];
      $('#game-layout').classList.toggle('has-side', !!this.game.side);
      $('#bill-panel').hidden = !this.game.side;
      $('#btn-pause').hidden = !this.game.pausable;
      $('#keys-hint').setAttribute('data-i18n-html', this.game.keysKey);
      I.apply($('#keys-hint').parentNode);
      this.resetRound();
      this.resize();
      this.state = 'idle';
      this.renderOverlay();
    },

    resize() {
      if (!this.game) return;
      const w = Math.max(260, this.stage.clientWidth);
      const h = Math.round(this.game.height(w));
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      this.W = w; this.H = h;
      this.canvas.width = Math.round(w * dpr);
      this.canvas.height = Math.round(h * dpr);
      this.canvas.style.height = h + 'px';
      this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      this.game.layout(w, h, this);
      this.draw();
    },

    resetRound() {
      this.score = 0; this.points = 0; this.plates = 0; this.elapsed = 0;
      this.floats = []; this.flashT = 0;
      this.game.reset(this);
      this.renderHud();
    },

    get timeLeft() { return this.game.duration ? Math.max(0, this.game.duration - this.elapsed) : null; },
    get progress() { return this.game.duration ? clamp(this.elapsed / this.game.duration, 0, 1) : 0; },

    requestStart() {
      if (!this.game) return;
      if (Store.get().skipHelp[this.game.id]) this.start();
      else this.showHelp(true);
    },

    /** 玩法说明弹窗；startAfter=true 时关闭即开始游戏（可跳过） */
    showHelp(startAfter) {
      const g = this.game;
      const wasRunning = this.state === 'running';
      if (wasRunning) this.pause();
      const items = g.helpKeys.map((k) => `<li data-i18n-html="${k}"></li>`).join('');
      Modal.open({
        titleKey: 'help.title', titleVars: null,
        html: `<p><b data-i18n="${g.titleKey}"></b></p><ul>${items}</ul>
          <label class="check-row"><input type="checkbox" id="help-skip" ${Store.get().skipHelp[g.id] ? 'checked' : ''}>
          <span data-i18n="help.dontShow"></span></label>`,
        actions: startAfter
          ? [{ key: 'help.skip', cls: 'btn-ghost', onClick: (c) => c('go') }, { key: 'help.start', autofocus: true, onClick: (c) => c('go') }]
          : [{ key: 'common.gotIt', autofocus: true, onClick: (c) => c() }],
        onClose: (res) => {
          if (startAfter && res === 'go') this.start();
          else if (wasRunning) this.resume();
        },
      });
      // 复选框变化即时保存（onClose 时弹窗已移除，无法再读取）
      const cb = $('#help-skip');
      if (cb) cb.addEventListener('change', () => Store.update((d) => { d.skipHelp[g.id] = cb.checked; }));
    },

    start() {
      this.resetRound();
      this.state = 'running';
      this.renderOverlay();
      Sound.play('click');
      this.stage.focus({ preventScroll: true });
    },
    stop() { this.state = 'idle'; },
    pause() {
      if (this.state !== 'running' || !this.game.pausable) return;
      this.state = 'paused';
      this.renderOverlay();
    },
    resume() {
      if (this.state !== 'paused') return;
      this.state = 'running';
      this.renderOverlay();
      this.stage.focus({ preventScroll: true });
    },
    togglePause() { if (this.state === 'running') this.pause(); else if (this.state === 'paused') this.resume(); },

    onKey(e) {
      if (!this.game || Modal.isOpen()) return;
      const tag = (document.activeElement && document.activeElement.tagName) || '';
      if (['INPUT', 'TEXTAREA', 'SELECT'].includes(tag)) return;
      const onStage = document.activeElement === this.stage;
      if ((e.key === 'p' || e.key === 'P' || e.key === 'Escape') && this.game.pausable && (this.state === 'running' || this.state === 'paused')) {
        e.preventDefault(); this.togglePause(); return;
      }
      if (this.state === 'running') {
        // 焦点在其他按钮上时，不拦截其回车/空格
        if (!onStage && ['BUTTON', 'A'].includes(tag) && (e.key === 'Enter' || e.key === ' ')) return;
        if (this.game.onKey(e, this)) e.preventDefault();
      } else if (onStage && (e.key === 'Enter' || e.key === ' ')) {
        e.preventDefault();
        if (this.state === 'paused') this.resume(); else this.requestStart();
      }
    },

    tick(dt) {
      if (!this.game) return;
      if (this.state === 'running') {
        this.elapsed += dt;
        this.game.update(dt, this);
        this.floats.forEach((f) => { f.t += dt; f.y -= 40 * dt; });
        this.floats = this.floats.filter((f) => f.t < 0.9);
        this.flashT = Math.max(0, this.flashT - dt);
        if (this.game.duration && this.elapsed >= this.game.duration) this.end();
        this.renderHud();
      }
      if (this.state !== 'idle' || this._dirty) { this.draw(); this._dirty = false; }
    },

    draw() {
      if (!this.game || !this.W) return;
      const c = this.ctx;
      c.save();
      c.clearRect(0, 0, this.W, this.H);
      this.game.draw(c, this);
      // 飘字
      this.floats.forEach((f) => {
        c.globalAlpha = 1 - f.t / 0.9;
        // 限制在画布内，避免英文长文案被裁切
        c.font = this.font(18, 900);
        const half = Math.min(c.measureText(f.text).width, this.W - 12) / 2;
        const x = clamp(f.x, half + 6, this.W - half - 6);
        this.text(f.text, x, f.y, { size: 18, weight: 900, color: f.color, stroke: '#fff', maxWidth: this.W - 12 });
      });
      c.globalAlpha = 1;
      if (this.flashT > 0) {
        c.fillStyle = this.flashColor;
        c.globalAlpha = this.flashT * 1.5;
        c.fillRect(0, 0, this.W, this.H);
        c.globalAlpha = 1;
      }
      c.restore();
    },

    /* ---- 给游戏用的小工具 ---- */
    t,
    color: cssColor,
    plateColor,
    font(size, weight = 800) {
      return `${weight} ${size}px ${I.lang === 'en' ? cssColor('--font-en') : cssColor('--font-zh')}`;
    },
    text(str, x, y, o = {}) {
      const c = this.ctx;
      c.font = this.font(o.size || 16, o.weight || 800);
      c.textAlign = o.align || 'center';
      c.textBaseline = o.baseline || 'middle';
      // 文字过长时自动缩小，避免英文溢出
      if (o.maxWidth) {
        let s = o.size || 16;
        while (c.measureText(str).width > o.maxWidth && s > 9) { s -= 1; c.font = this.font(s, o.weight || 800); }
      }
      if (o.stroke) { c.lineWidth = 4; c.strokeStyle = o.stroke; c.lineJoin = 'round'; c.strokeText(str, x, y); }
      c.fillStyle = o.color || cssColor('--ink');
      c.fillText(str, x, y);
    },
    roundRect(x, y, w, h, r, fill, stroke, lw = 3) {
      const c = this.ctx;
      r = Math.min(r, w / 2, h / 2);
      c.beginPath();
      c.moveTo(x + r, y);
      c.arcTo(x + w, y, x + w, y + h, r);
      c.arcTo(x + w, y + h, x, y + h, r);
      c.arcTo(x, y + h, x, y, r);
      c.arcTo(x, y, x + w, y, r);
      c.closePath();
      if (fill) { c.fillStyle = fill; c.fill(); }
      if (stroke) { c.strokeStyle = stroke; c.lineWidth = lw; c.stroke(); }
    },
    sushi(icon, x, y, w, opts = {}) { // 以 (x, y) 为中心绘制寿司
      const img = SushiArt.image(icon, opts);
      const h = w * (100 / 120);
      if (img.complete && img.naturalWidth) this.ctx.drawImage(img, x - w / 2, y - h / 2, w, h);
      else img.onload = () => { this._dirty = true; };
    },
    float(text, x, y, color) { this.floats.push({ text, x, y, t: 0, color: color || cssColor('--brand-red-dark') }); },
    flash(color) { this.flashColor = color || '#fff'; this.flashT = 0.35; },
    addScore(n) { this.score = Math.max(0, Math.round(this.score + n)); },
    mood(m) { Assets.mood(this.mascotEl, m); },
    sfx(name) { Sound.play(name); },

    renderHud() {
      if (!this.game) return;
      const stats = this.game.hud(this);
      const wrap = $('#hud-stats');
      if (wrap.children.length !== stats.length) {
        wrap.innerHTML = stats.map(() => '<div class="stat"><small></small><b></b></div>').join('');
      }
      stats.forEach((s, i) => {
        const el = wrap.children[i];
        const sm = el.firstChild, b = el.lastChild;
        if (sm.getAttribute('data-i18n') !== s.key) { sm.setAttribute('data-i18n', s.key); sm.textContent = t(s.key); }
        const v = String(s.value);
        if (b.textContent !== v) b.textContent = v;
      });
    },

    renderOverlay() {
      const o = this.overlay;
      if (!this.game) return;
      if (this.state === 'running') { o.hidden = true; return; }
      o.hidden = false;
      const g = this.game;
      if (this.state === 'paused') {
        $('#ov-title').setAttribute('data-i18n', 'game.paused');
        $('#ov-desc').setAttribute('data-i18n', 'game.pausedDesc');
        $('#btn-start').setAttribute('data-i18n', 'game.resume');
      } else {
        $('#ov-title').setAttribute('data-i18n', g.titleKey);
        $('#ov-desc').setAttribute('data-i18n', g.descKey);
        $('#btn-start').setAttribute('data-i18n', this.state === 'ended' ? 'game.again' : 'game.start');
      }
      $('#btn-start').onclick = null;
      $('#btn-pause').setAttribute('data-i18n', this.state === 'paused' ? 'game.resume' : 'game.pause');
      $('#btn-pause').disabled = !(this.state === 'running' || this.state === 'paused');
      I.apply(o.parentNode.parentNode);
    },

    /** 一局结束：可选的游戏后流程（如结账测验）→ 存档 → 结算弹窗 */
    async end() {
      if (this.state !== 'running') return;
      this.state = 'ended';
      this.renderOverlay();
      this.draw();
      const g = this.game;
      let extra = null;
      if (g.afterEnd) extra = await g.afterEnd(this);
      if (extra && extra.bonusPoints) this.points += extra.bonusPoints;
      const isBest = Store.recordGame(g.id, { score: this.score, points: this.points, plates: this.plates });
      Sound.play('win');
      if (isBest) confetti();
      Modal.open({
        titleKey: 'result.title',
        html: `${isBest ? '<div class="badge-new" data-i18n="result.newBest"></div>' : ''}
          <div class="result-grid">
            <div class="stat"><small data-i18n="result.score"></small><b>${this.score}</b></div>
            <div class="stat"><small data-i18n="result.best"></small><b>${Store.get().best[g.id]}</b></div>
            <div class="stat"><small data-i18n="result.points"></small><b>+${this.points}</b></div>
            <div class="stat"><small data-i18n="result.plates"></small><b>${this.plates}</b></div>
          </div>
          ${extra && extra.msgKey ? `<p style="margin-top:12px" data-i18n="${extra.msgKey}" data-i18n-vars='${vars(extra.msgVars || {})}'></p>` : ''}
          <p class="section-sub" style="margin-top:12px" data-i18n="result.hint" data-i18n-vars='${vars({ n: D.LOTTERY.cost })}'></p>`,
        actions: [
          { key: 'result.toLottery', cls: 'btn-ghost', onClick: () => { location.href = 'my-plates.html#lottery'; } },
          { key: 'game.again', autofocus: true, onClick: (c) => { c(); this.start(); } },
        ],
      });
    },
  };

  function initPlay() {
    if (!window.SushiGames) return;
    GameShell.init();
    const tabs = $$('.tab');
    const choose = (id, focus) => {
      tabs.forEach((b) => {
        const on = b.dataset.game === id;
        b.setAttribute('aria-selected', String(on));
        b.tabIndex = on ? 0 : -1;
        if (on && focus) b.focus();
      });
      GameShell.select(id);
      try { history.replaceState(null, '', '#' + id); } catch (e) { /* 忽略 */ }
    };
    tabs.forEach((b, i) => {
      b.innerHTML = `${SushiArt.svg(b.dataset.icon)}<span data-i18n="${b.dataset.key}"></span>`;
      b.addEventListener('click', () => { Sound.play('click'); choose(b.dataset.game); });
      b.addEventListener('keydown', (e) => { // 方向键切换 Tab（WAI-ARIA tabs 模式）
        if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') {
          e.preventDefault();
          const n = tabs[(i + (e.key === 'ArrowRight' ? 1 : tabs.length - 1)) % tabs.length];
          choose(n.dataset.game, true);
        }
      });
    });
    I.apply($('.tabs'));
    const initial = (location.hash || '').slice(1);
    choose(window.SushiGames[initial] ? initial : 'catch');
  }

  /* ---------------- 12. 启动 ---------------- */
  window.Sushi = {
    $, $$, clamp, lerp, rand, pick, fmtPrice, vars, reducedMotion, cssColor, plateColor,
    dishById, plateById, priceOfDish, todayKey,
    Store, Assets, SushiArt, Modal, Toast, Sound, GameShell, confetti, showDish,
  };

  document.addEventListener('DOMContentLoaded', () => {
    renderChrome();
    const page = document.body.dataset.page;
    if (page === 'home') initHome();
    if (page === 'menu') initMenu();
    if (page === 'play') initPlay();
    if (page === 'plates' && window.SushiReward) window.SushiReward.init();
    I.apply(document);
    Assets.mountAll();
  });
  document.addEventListener('storechange', updateChrome);
  document.addEventListener('langchange', updateChrome);
  // 其他标签页修改了存档时同步
  window.addEventListener('storage', (e) => { if (e.key === STORE_KEY) { Store._data = null; updateChrome(); document.dispatchEvent(new CustomEvent('storesync')); } });
})();
