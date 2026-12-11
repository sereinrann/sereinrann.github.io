/* =========================================================
   game-kitchen.js —— 游戏 2：寿司小厨房（俯视角走动式厨房）
   玩法：操控原创角色“饭团小厨”在厨房里走动——
        到食材箱拿食材 → 鱼和玉子放到砧板上切 → 拿盘子装盘 → 送到出餐口。
        台面可以临时放东西，垃圾桶可以丢掉食材或倒空盘子。
   操作：键盘 WASD/方向键移动、空格/回车 拿放、E/J 切；
        鼠标/触屏：点哪里小厨就走到哪里，点到设施会自动拿放，点有食材的砧板会开始切。
   接口说明见 game-catch.js 顶部注释。
   ========================================================= */
(function () {
  'use strict';
  const S = window.Sushi;
  const D = window.SUSHI_DATA;
  const C = D.GAMES.kitchen;

  const SOY = '#5b3a29';
  const st = `stroke="${SOY}" stroke-width="3" stroke-linejoin="round"`;

  /* ---------- 厨房地图 ----------
     #=台面（可放东西）  .=地板  B=砧板  W=出餐口  D=盘子架  X=垃圾桶
     小写字母=食材箱：r 醋饭 n 海苔 t 金枪鱼 s 三文鱼 h 甜虾 e 玉子 i 鱼籽 */
  const MAP = [
    '#rnts#hei##',
    '#.........#',
    'B.........W',
    '#...##....W',
    'B...##....#',
    '#.........D',
    '#.........X',
    '###########',
  ];
  const CRATES = { r: 'rice', n: 'nori', t: 'tuna', s: 'salmon', h: 'shrimp', e: 'tamago', i: 'ikura' };
  const NEEDS_CUT = { tuna: true, salmon: true, tamago: true };
  const ROWS = MAP.length, COLS = MAP[0].length;
  const START = { x: 5.5, y: 5.5 };

  /* ---------- 食材插画（viewBox 60×60，原创扁平造型） ---------- */
  const block = (c, lines) => `<rect x="8" y="16" width="44" height="28" rx="8" fill="${c}" ${st}/>` +
    (lines ? `<path d="M20 20 L16 40 M32 19 L28 41 M44 20 L40 40" stroke="${lines}" stroke-width="3" stroke-linecap="round"/>` : '');
  const slices = (c, lines) => [0, 1, 2].map((i) =>
    `<path d="M${10 + i * 14} 44 L${18 + i * 14} 16 L${26 + i * 14} 16 L${18 + i * 14} 44Z" fill="${c}" ${st}/>` +
    (lines ? `<path d="M${16 + i * 14} 36 L${20 + i * 14} 22" stroke="${lines}" stroke-width="2" stroke-linecap="round"/>` : '')).join('');
  const ART = {
    rice: `<path d="M8 28 H52 Q50 50 30 50 Q10 50 8 28Z" fill="#fff" ${st}/><path d="M12 28 Q14 16 30 16 Q46 16 48 28Z" fill="#fffdf7" ${st}/>` +
      '<circle cx="22" cy="23" r="2" fill="#e8dcc2"/><circle cx="32" cy="21" r="2" fill="#e8dcc2"/><circle cx="40" cy="24" r="2" fill="#e8dcc2"/>',
    nori: `<rect x="10" y="12" width="40" height="36" rx="5" fill="#2f5d3a" ${st}/><path d="M18 20 L42 20 M18 30 L42 30 M18 40 L42 40" stroke="#3f7a4d" stroke-width="2"/>`,
    tuna: block('#d7263d', '#ff8b99'),
    tunaCut: slices('#d7263d'),
    salmon: block('#ff8a5b', '#ffd9c7'),
    salmonCut: slices('#ff8a5b', '#ffd9c7'),
    tamago: `<rect x="8" y="16" width="44" height="28" rx="6" fill="#ffd23f" ${st}/><path d="M8 25 H52 M8 34 H52" stroke="#e6b422" stroke-width="2"/>`,
    tamagoCut: [0, 1, 2].map((i) => `<rect x="${8 + i * 15}" y="18" width="13" height="26" rx="4" fill="#ffd23f" ${st}/>`).join(''),
    shrimp: `<path d="M14 40 Q10 22 28 18 Q46 16 48 30 L40 32 Q38 24 28 26 Q20 28 22 40Z" fill="#ff9e80" ${st}/><path d="M48 30 L56 24 L54 38Z" fill="#ff6b4a" ${st}/>`,
    ikura: `<path d="M8 30 H52 Q50 50 30 50 Q10 50 8 30Z" fill="#fff" ${st}/>` +
      [[20, 26], [30, 24], [40, 26], [25, 31], [35, 31]].map(([x, y]) => `<circle cx="${x}" cy="${y}" r="5" fill="#ff7b29" stroke="#c2410c" stroke-width="1.5"/>`).join(''),
    trash: `<rect x="14" y="20" width="32" height="32" rx="5" fill="#b9c2cc" ${st}/><rect x="10" y="12" width="40" height="8" rx="3" fill="#8a96a3" ${st}/><path d="M24 26 V46 M36 26 V46" stroke="${SOY}" stroke-width="3" stroke-linecap="round"/>`,
    plates: `<ellipse cx="30" cy="44" rx="24" ry="8" fill="#fff" ${st}/><ellipse cx="30" cy="36" rx="24" ry="8" fill="#fff" ${st}/><ellipse cx="30" cy="28" rx="24" ry="8" fill="#fff" ${st}/>`,
    knife: `<rect x="6" y="12" width="48" height="36" rx="8" fill="#e9c79a" ${st}/><path d="M18 40 L42 18 L46 22 L24 44Z" fill="#dfe6ec" stroke="${SOY}" stroke-width="2"/><path d="M42 18 L50 10" stroke="${SOY}" stroke-width="5" stroke-linecap="round"/>`,
  };
  const imgCache = {};
  function artImg(key) {
    if (!imgCache[key]) {
      const img = new Image();
      img.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 60 60">${ART[key]}</svg>`);
      imgCache[key] = img;
    }
    return imgCache[key];
  }

  const sameItems = (a, b) => a.length === b.length && a.slice().sort().join() === b.slice().sort().join();
  const isReady = (ing) => !NEEDS_CUT[ing.id] || ing.cut;
  const DIRS = { up: [0, -1], down: [0, 1], left: [-1, 0], right: [1, 0] };
  const KEYMAP = { ArrowUp: 'up', w: 'up', W: 'up', ArrowDown: 'down', s: 'down', S: 'down', ArrowLeft: 'left', a: 'left', A: 'left', ArrowRight: 'right', d: 'right', D: 'right' };

  const game = {
    id: 'kitchen',
    titleKey: 'kitchen.title',
    descKey: 'kitchen.desc',
    helpKeys: ['kitchen.help1', 'kitchen.help2', 'kitchen.help3', 'kitchen.help4'],
    keysKey: 'kitchen.keys',
    pausable: true,
    side: false,
    duration: C.duration,

    _keys: {},
    _bound: false,

    height(W) {
      const ts = Math.min(W / COLS, 62);
      return Math.round(this.stripH(W) + ts * ROWS + 44); // 底部留出提示栏
    },
    stripH(W) { return S.clamp(W * 0.22, 84, 112); },

    layout(W, H) {
      this.W = W; this.H = H;
      this.ts = Math.min(W / COLS, 62);
      this.strip = this.stripH(W);
      this.gx = (W - this.ts * COLS) / 2;
      this.gy = this.strip + 6;
      if (!this._bound) { // 方向键松开（GameShell 只转发 keydown）
        this._bound = true;
        document.addEventListener('keyup', (e) => { if (KEYMAP[e.key]) this._keys[KEYMAP[e.key]] = false; });
        window.addEventListener('blur', () => { this._keys = {}; });
      }
    },

    reset() {
      this.chef = { x: START.x, y: START.y, face: 'up', bob: 0 };
      this.hand = null;            // null | { kind:'ing', id, cut } | { kind:'plate', items:[] }
      this.counter = {};           // 'x,y' -> 放在台面/砧板上的东西
      this.progress = {};          // 'x,y' -> 砧板切菜进度 0–1
      this.chopping = null;        // 正在切的砧板 key
      this.path = null;            // 点按移动的路径
      this.pendingTap = null;      // 到达后要交互的设施
      this.queue = [];             // 连续点击的设施排队依次处理（不会互相打断）
      this.orders = [];
      this.orderT = 0.5;
      this.served = 0;
      this.wrong = 0;
      this.missed = 0;
      this._keys = {};
    },

    tile(x, y) { return (MAP[y] || '')[x] || '#'; },
    walkable(x, y) { return this.tile(x, y) === '.'; },
    key(x, y) { return x + ',' + y; },

    /* ---------- 移动与碰撞 ---------- */
    tryMove(dx, dy) {
      const r = 0.3, c = this.chef;
      const nx = c.x + dx, ny = c.y + dy;
      const free = (px, py) => this.walkable(Math.floor(px - r), Math.floor(py - r)) && this.walkable(Math.floor(px + r), Math.floor(py - r)) &&
        this.walkable(Math.floor(px - r), Math.floor(py + r)) && this.walkable(Math.floor(px + r), Math.floor(py + r));
      if (free(nx, c.y)) c.x = nx;
      if (free(c.x, ny)) c.y = ny;
    },
    /** 面前的格子 */
    facing() {
      const [dx, dy] = DIRS[this.chef.face];
      return { x: Math.floor(this.chef.x) + dx, y: Math.floor(this.chef.y) + dy };
    },

    /** BFS：从小厨所在格走到 goal（地板格列表之一） */
    findPath(goals) {
      const sx = Math.floor(this.chef.x), sy = Math.floor(this.chef.y);
      const goalSet = new Set(goals.map((g) => this.key(g.x, g.y)));
      const prev = { [this.key(sx, sy)]: null };
      const q = [[sx, sy]];
      while (q.length) {
        const [x, y] = q.shift();
        if (goalSet.has(this.key(x, y))) {
          const path = [];
          let k = this.key(x, y);
          while (k) { const [px, py] = k.split(',').map(Number); path.unshift({ x: px, y: py }); k = prev[k]; }
          return path;
        }
        Object.values(DIRS).forEach(([dx, dy]) => {
          const nx = x + dx, ny = y + dy, nk = this.key(nx, ny);
          if (!(nk in prev) && this.walkable(nx, ny)) { prev[nk] = this.key(x, y); q.push([nx, ny]); }
        });
      }
      return null;
    },

    update(dt, sh) {
      const p = sh.progress;
      // 订单
      this.orderT -= dt;
      const maxOrders = Math.round(S.lerp(C.maxOrdersStart, C.maxOrdersEnd, p));
      if (this.orderT <= 0 && this.orders.length < maxOrders) {
        const r = S.pick(C.recipes.filter((x) => sh.elapsed >= x.unlockAt));
        this.orders.push({ dish: r.dish, items: r.items, t: 0, max: S.lerp(C.patienceStart, C.patienceEnd, p) });
        this.orderT = S.lerp(C.orderGapStart, C.orderGapEnd, p) * S.rand(0.85, 1.15);
        sh.sfx('tick');
      } else if (!this.orders.length) this.orderT = Math.min(this.orderT, 0.5);
      for (let i = this.orders.length - 1; i >= 0; i--) {
        const o = this.orders[i];
        o.t += dt;
        if (o.t >= o.max) {
          this.orders.splice(i, 1);
          this.missed++;
          sh.addScore(-C.timeoutPenalty);
          sh.float(sh.t('kitchen.timeout', { n: C.timeoutPenalty }), this.W / 2, this.strip * 0.5, sh.color('--brand-red'));
          sh.sfx('bad'); sh.mood('sad');
        }
      }

      // 移动：键盘优先，其次点按路径
      const c = this.chef;
      const spd = C.chefSpeed * dt;
      let mx = 0, my = 0;
      if (this._keys.left) mx -= 1;
      if (this._keys.right) mx += 1;
      if (this._keys.up) my -= 1;
      if (this._keys.down) my += 1;
      if (mx || my) {
        this.path = null; this.pendingTap = null; this.chopping = null; this.queue = [];
        const len = Math.hypot(mx, my);
        this.tryMove((mx / len) * spd, (my / len) * spd);
        c.face = Math.abs(mx) > Math.abs(my) ? (mx > 0 ? 'right' : 'left') : (my > 0 ? 'down' : 'up');
        c.bob += dt * 14;
      } else if (this.path && this.path.length) {
        const n = this.path[0];
        const tx = n.x + 0.5, ty = n.y + 0.5;
        const dx = tx - c.x, dy = ty - c.y, d = Math.hypot(dx, dy);
        if (d <= spd) { c.x = tx; c.y = ty; this.path.shift(); }
        else {
          c.x += (dx / d) * spd; c.y += (dy / d) * spd;
          c.face = Math.abs(dx) > Math.abs(dy) ? (dx > 0 ? 'right' : 'left') : (dy > 0 ? 'down' : 'up');
        }
        c.bob += dt * 14;
        if (!this.path.length) {
          this.path = null;
          if (this.pendingTap) { // 到达：面向设施并交互
            const t = this.pendingTap; this.pendingTap = null;
            const fx = t.x - Math.floor(c.x), fy = t.y - Math.floor(c.y);
            c.face = fx > 0 ? 'right' : fx < 0 ? 'left' : fy > 0 ? 'down' : 'up';
            this.interact(sh);
          }
          if (!this.chopping) this.nextInQueue(); // 正在切菜时，等切完再去下一个设施
        }
      } else if (this.queue.length && !this.chopping) this.nextInQueue();

      // 切菜：小厨站在砧板前时自动进行
      if (this.chopping) {
        const f = this.facing(), k = this.key(f.x, f.y), it = this.counter[k];
        if (k !== this.chopping || !it || it.kind !== 'ing' || it.cut) this.chopping = null;
        else {
          this.progress[k] = (this.progress[k] || 0) + dt / C.chopTime;
          if (Math.floor(this.progress[k] * 6) !== Math.floor((this.progress[k] - dt / C.chopTime) * 6)) sh.sfx('switch');
          if (this.progress[k] >= 1) { it.cut = true; delete this.progress[k]; this.chopping = null; sh.sfx('good'); }
        }
      }
    },

    /* ---------- 交互（拿 / 放 / 切 / 出餐） ---------- */
    say(sh, key, color) {
      const c = this.chef;
      sh.float(sh.t(key), this.gx + c.x * this.ts, this.gy + (c.y - 0.6) * this.ts, color || sh.color('--muted'));
    },
    addToPlate(plate, ing, sh) {
      if (!isReady(ing)) { this.say(sh, 'kitchen.cutFirst'); return false; }
      if (plate.items.length >= C.plateMax) { this.say(sh, 'kitchen.plateFull'); return false; }
      plate.items.push(ing.id);
      sh.sfx('click');
      return true;
    },

    interact(sh) {
      const f = this.facing();
      const ch = this.tile(f.x, f.y);
      const k = this.key(f.x, f.y);
      const hand = this.hand;
      if (ch === '.') return;

      if (CRATES[ch]) { // 食材箱
        const ing = { kind: 'ing', id: CRATES[ch], cut: false };
        if (!hand) { this.hand = ing; sh.sfx('click'); }
        else if (hand.kind === 'plate') {
          if (NEEDS_CUT[ing.id]) this.say(sh, 'kitchen.cutFirst'); else this.addToPlate(hand, ing, sh);
        } else this.say(sh, 'kitchen.handsFull');
        return;
      }
      if (ch === 'D') { // 盘子架
        if (!hand) { this.hand = { kind: 'plate', items: [] }; sh.sfx('click'); }
        else if (hand.kind === 'ing') {
          if (!isReady(hand)) { this.say(sh, 'kitchen.cutFirst'); return; }
          this.hand = { kind: 'plate', items: [hand.id] }; sh.sfx('click');
        } else this.say(sh, 'kitchen.handsFull');
        return;
      }
      if (ch === 'X') { // 垃圾桶
        if (!hand) return;
        if (hand.kind === 'plate') hand.items = []; else this.hand = null;
        sh.sfx('bad');
        return;
      }
      if (ch === 'W') return this.deliver(sh);

      // 台面 / 砧板
      const it = this.counter[k];
      // 砧板上有没切的食材：无论手上拿着什么，都开始切
      if (ch === 'B' && it && it.kind === 'ing' && !it.cut && NEEDS_CUT[it.id]) { this.chopping = k; return; }
      if (!hand) {
        if (!it) return;
        this.hand = it; delete this.counter[k]; delete this.progress[k]; sh.sfx('click');
        return;
      }
      if (!it) {
        if (ch === 'B' && !(hand.kind === 'ing')) { this.say(sh, 'kitchen.boardOnly'); return; }
        this.counter[k] = hand; this.hand = null; sh.sfx('click');
        if (ch === 'B' && !hand.cut && NEEDS_CUT[hand.id]) this.chopping = k; // 放上砧板就开始切
        return;
      }
      if (hand.kind === 'ing' && it.kind === 'plate') {
        if (!isReady(hand)) { this.say(sh, 'kitchen.cutFirst'); return; }
        if (this.addToPlate(it, hand, sh)) this.hand = null;
        return;
      }
      // 两样处理好的食材直接放在一起：自动装进一个盘子
      if (hand.kind === 'ing' && it.kind === 'ing' && ch !== 'B') {
        if (!isReady(hand) || !isReady(it)) { this.say(sh, 'kitchen.cutFirst'); return; }
        this.counter[k] = { kind: 'plate', items: [it.id, hand.id] }; this.hand = null; sh.sfx('click');
        return;
      }
      if (hand.kind === 'plate' && it.kind === 'ing') { if (this.addToPlate(hand, it, sh)) { delete this.counter[k]; delete this.progress[k]; } return; }
      this.say(sh, 'kitchen.spotTaken');
    },

    chopKey(sh) {
      const f = this.facing(), k = this.key(f.x, f.y), it = this.counter[k];
      if (this.tile(f.x, f.y) === 'B' && it && it.kind === 'ing' && !it.cut && NEEDS_CUT[it.id]) this.chopping = k;
      else this.say(sh, 'kitchen.nothingToCut');
    },

    deliver(sh) {
      const hand = this.hand;
      if (!hand || hand.kind !== 'plate' || !hand.items.length) { this.say(sh, 'kitchen.needPlate'); return; }
      const matches = this.orders.filter((o) => sameItems(o.items, hand.items)).sort((a, b) => (b.t / b.max) - (a.t / a.max));
      const x = this.gx + this.chef.x * this.ts, y = this.gy + (this.chef.y - 0.6) * this.ts;
      if (matches.length) {
        const o = matches[0];
        const tip = Math.round(C.tipMax * (1 - o.t / o.max));
        this.orders.splice(this.orders.indexOf(o), 1);
        sh.addScore(C.orderScore + tip);
        sh.points += C.pointsPerOrder;
        sh.plates++;
        this.served++;
        sh.float(tip ? `+${C.orderScore} +${tip}` : `+${C.orderScore}`, x, y, sh.color('--nori'));
        sh.sfx('good'); sh.mood('happy');
      } else {
        this.wrong++;
        sh.addScore(-C.wrongPenalty);
        sh.float(sh.t('kitchen.wrong', { n: C.wrongPenalty }), x, y, sh.color('--brand-red'));
        sh.flash('rgba(230,0,18,.3)'); sh.sfx('bad'); sh.mood('sad');
      }
      this.hand = null;
    },

    onPointer(px, py, sh) {
      const tx = Math.floor((px - this.gx) / this.ts), ty = Math.floor((py - this.gy) / this.ts);
      if (tx < 0 || ty < 0 || tx >= COLS || ty >= ROWS) return;
      if (this.walkable(tx, ty)) { // 点地板：清空排队，直接走过去
        this.queue = []; this.pendingTap = null; this.chopping = null;
        this.path = this.findPath([{ x: tx, y: ty }]);
        return;
      }
      // 点设施：加入排队，依次走过去处理（连续点击不会打断上一步）
      if (this.queue.length < 6) this.queue.push({ x: tx, y: ty });
      if (!this.path && !this.pendingTap) { this.chopping = null; this.nextInQueue(); }
    },

    /** 处理排队中的下一个设施 */
    nextInQueue() {
      while (this.queue.length) {
        const t = this.queue.shift();
        const goals = Object.values(DIRS).map(([dx, dy]) => ({ x: t.x + dx, y: t.y + dy })).filter((g) => this.walkable(g.x, g.y));
        const path = this.findPath(goals);
        if (!path) continue;
        this.path = path.length > 1 ? path.slice(1) : [{ x: Math.floor(this.chef.x), y: Math.floor(this.chef.y) }];
        this.pendingTap = t;
        return;
      }
    },

    /** 底部提示栏：告诉玩家下一步该做什么 */
    hint(sh) {
      const name = (id) => sh.t(`kitchen.ing.${id}`);
      const sep = sh.t('kitchen.sep');
      if (this.chopping) return sh.t('kitchen.hintChopping');
      const h = this.hand;
      if (!h) return sh.t(this.orders.length ? 'kitchen.hintStart' : 'kitchen.hintWait');
      if (h.kind === 'ing') return sh.t(isReady(h) ? 'kitchen.hintReady' : 'kitchen.hintCut', { item: name(h.id) });
      if (!h.items.length) return sh.t('kitchen.hintEmptyPlate');
      if (this.orders.some((o) => sameItems(o.items, h.items))) return sh.t('kitchen.hintServe');
      // 找一张包含当前食材的订单，提示还缺什么
      const o = this.orders.find((x) => { const rest = x.items.slice(); return h.items.every((i) => { const k = rest.indexOf(i); if (k < 0) return false; rest.splice(k, 1); return true; }); });
      if (!o) return sh.t('kitchen.hintWrong');
      const rest = o.items.slice(); h.items.forEach((i) => rest.splice(rest.indexOf(i), 1));
      return sh.t('kitchen.hintMissing', { items: rest.map(name).join(sep) });
    },

    onKey(e, sh) {
      if (KEYMAP[e.key]) { this._keys[KEYMAP[e.key]] = true; return true; }
      if (e.key === ' ' || e.key === 'Enter' || e.key === 'k' || e.key === 'K') { if (!e.repeat) this.interact(sh); return true; }
      if (e.key === 'e' || e.key === 'E' || e.key === 'j' || e.key === 'J') { this.chopKey(sh); return true; }
      return false;
    },

    hud(sh) {
      return [
        { key: 'hud.score', value: sh.score },
        { key: 'hud.time', value: Math.ceil(sh.timeLeft) },
        { key: 'hud.served', value: this.served },
      ];
    },

    /* ---------- 绘制 ---------- */
    drawArt(c, key, x, y, s) {
      const img = artImg(key);
      if (img.complete && img.naturalWidth) c.drawImage(img, x - s / 2, y - s / 2, s, s);
      else img.onload = () => { S.GameShell._dirty = true; };
    },
    cutKey(ing) { return NEEDS_CUT[ing.id] && ing.cut ? ing.id + 'Cut' : ing.id; },

    /** 画一件物品（食材或盘子），(x, y) 为中心 */
    drawThing(c, sh, thing, x, y, s) {
      if (thing.kind === 'ing') { this.drawArt(c, this.cutKey(thing), x, y, s); return; }
      c.beginPath(); c.ellipse(x, y + s * 0.12, s * 0.5, s * 0.3, 0, 0, Math.PI * 2);
      c.fillStyle = '#fff'; c.fill(); c.strokeStyle = SOY; c.lineWidth = 2.5; c.stroke();
      const done = C.recipes.find((r) => sameItems(r.items, thing.items));
      if (done) sh.sushi(S.dishById(done.dish).icon, x, y - s * 0.05, s * 0.95);
      else thing.items.forEach((id, i) => {
        const n = thing.items.length, ss = s * 0.45;
        this.drawArt(c, NEEDS_CUT[id] ? id + 'Cut' : id, x + (i - (n - 1) / 2) * ss * 0.8, y + s * 0.02, ss);
      });
    },

    /** 原创角色“饭团小厨”：白色饭团身体 + 红色头巾 */
    drawChef(c, sh) {
      const ts = this.ts, ch = this.chef;
      const x = this.gx + ch.x * ts, y = this.gy + ch.y * ts + Math.sin(ch.bob) * ts * 0.03;
      const r = ts * 0.36;
      const [fx, fy] = DIRS[ch.face];
      // 影子
      c.fillStyle = 'rgba(91,58,41,.2)';
      c.beginPath(); c.ellipse(x, y + r * 0.85, r * 0.9, r * 0.3, 0, 0, Math.PI * 2); c.fill();
      // 身体（三角饭团）
      c.beginPath();
      c.moveTo(x, y - r * 1.05);
      c.quadraticCurveTo(x + r * 1.2, y + r * 0.9, x, y + r * 0.85);
      c.quadraticCurveTo(x - r * 1.2, y + r * 0.9, x, y - r * 1.05);
      c.fillStyle = '#fffdf7'; c.fill(); c.strokeStyle = SOY; c.lineWidth = 2.5; c.stroke();
      // 海苔腰带
      c.fillStyle = '#2f5d3a';
      c.fillRect(x - r * 0.42, y + r * 0.28, r * 0.84, r * 0.52);
      // 红色头巾
      c.strokeStyle = sh.color('--brand-red'); c.lineWidth = Math.max(3, r * 0.22); c.lineCap = 'round';
      c.beginPath(); c.moveTo(x - r * 0.42, y - r * 0.42); c.lineTo(x + r * 0.42, y - r * 0.42); c.stroke();
      c.lineWidth = Math.max(2, r * 0.14);
      c.beginPath(); c.moveTo(x + r * 0.42, y - r * 0.42); c.lineTo(x + r * 0.75, y - r * 0.62); c.moveTo(x + r * 0.42, y - r * 0.42); c.lineTo(x + r * 0.78, y - r * 0.3); c.stroke();
      // 脸（朝向偏移）
      const ex = fx * r * 0.18, ey = fy * r * 0.1;
      if (ch.face !== 'up') {
        c.fillStyle = '#2b1d16';
        c.beginPath(); c.arc(x - r * 0.2 + ex, y - r * 0.08 + ey, r * 0.08, 0, Math.PI * 2); c.arc(x + r * 0.2 + ex, y - r * 0.08 + ey, r * 0.08, 0, Math.PI * 2); c.fill();
        c.fillStyle = 'rgba(255,143,163,.8)';
        c.beginPath(); c.arc(x - r * 0.36 + ex, y + r * 0.06 + ey, r * 0.08, 0, Math.PI * 2); c.arc(x + r * 0.36 + ex, y + r * 0.06 + ey, r * 0.08, 0, Math.PI * 2); c.fill();
      }
      // 手 + 手上的东西
      const hx = x + fx * r * 0.95, hy = y + fy * r * 0.7 + r * 0.15;
      if (this.hand) this.drawThing(c, sh, this.hand, hx, hy, ts * 0.62);
      c.fillStyle = '#fffdf7'; c.strokeStyle = SOY; c.lineWidth = 2;
      [[-1, 1], [1, 1]].forEach(([s]) => {
        const ox = fy ? s * r * 0.45 : 0, oy = fx ? s * r * 0.3 : 0;
        c.beginPath(); c.arc(hx + ox, hy + oy, r * 0.17, 0, Math.PI * 2); c.fill(); c.stroke();
      });
    },

    draw(c, sh) {
      const { W, H } = this;
      if (!this.chef) return;
      const ts = this.ts, soy = sh.color('--soy'), red = sh.color('--brand-red');
      c.fillStyle = sh.color('--cream'); c.fillRect(0, 0, W, H);

      // 订单票
      const slots = 4, pad = 8, tw = (W - pad * (slots + 1)) / slots, th = this.strip - 12;
      for (let i = 0; i < slots; i++) {
        const x = pad + i * (tw + pad), y = 6, o = this.orders[i];
        if (!o) { c.setLineDash([6, 6]); sh.roundRect(x, y, tw, th, 14, null, 'rgba(91,58,41,.25)', 2); c.setLineDash([]); continue; }
        const left = 1 - o.t / o.max;
        const match = this.hand && this.hand.kind === 'plate' && sameItems(o.items, this.hand.items);
        sh.roundRect(x, y, tw, th, 14, '#fffbe9', match ? sh.color('--nori') : soy, match ? 4 : 3);
        sh.text(sh.t(`dish.${o.dish}.name`), x + tw / 2, y + 12, { size: 11, maxWidth: tw - 8 });
        sh.sushi(S.dishById(o.dish).icon, x + tw / 2, y + th * 0.42, Math.min(tw * 0.55, th * 0.45));
        const s = Math.min(18, (tw - 10) / o.items.length);
        o.items.forEach((it, k) => this.drawArt(c, NEEDS_CUT[it] ? it + 'Cut' : it, x + tw / 2 + (k - (o.items.length - 1) / 2) * s, y + th * 0.73, s));
        sh.roundRect(x + 6, y + th - 9, tw - 12, 5, 3, 'rgba(91,58,41,.15)');
        sh.roundRect(x + 6, y + th - 9, Math.max(3, (tw - 12) * left), 5, 3, left < 0.3 ? red : left < 0.6 ? sh.color('--mustard') : sh.color('--nori'));
      }

      // 地图
      const f = this.facing();
      for (let y = 0; y < ROWS; y++) {
        for (let x = 0; x < COLS; x++) {
          const ch = MAP[y][x];
          const px = this.gx + x * ts, py = this.gy + y * ts;
          if (ch === '.') {
            c.fillStyle = (x + y) % 2 ? '#f6e4c8' : '#fbeed8';
            c.fillRect(px, py, ts, ts);
            continue;
          }
          // 台面底色
          const base = ch === 'W' ? red : ch === 'X' ? '#d7dde3' : '#c98f5a';
          sh.roundRect(px + 1, py + 1, ts - 2, ts - 2, Math.min(8, ts * 0.2), base, soy, 2);
          if (ch !== 'W' && ch !== 'X') sh.roundRect(px + 4, py + 4, ts - 8, ts - 10, Math.min(6, ts * 0.15), '#e3b27f');
          if (CRATES[ch]) this.drawArt(c, CRATES[ch], px + ts / 2, py + ts / 2, ts * 0.7);
          else if (ch === 'B') this.drawArt(c, 'knife', px + ts / 2, py + ts / 2, ts * 0.8);
          else if (ch === 'D') this.drawArt(c, 'plates', px + ts / 2, py + ts / 2, ts * 0.72);
          else if (ch === 'X') this.drawArt(c, 'trash', px + ts / 2, py + ts / 2, ts * 0.7);
          else if (ch === 'W') sh.text(sh.t('kitchen.window'), px + ts / 2, py + ts / 2, { size: Math.max(9, ts * 0.24), color: '#fff', weight: 900, maxWidth: ts - 4 });
          // 台面上的东西
          const it = this.counter[this.key(x, y)];
          if (it) this.drawThing(c, sh, it, px + ts / 2, py + ts / 2, ts * 0.7);
          // 切菜进度
          const pg = this.progress[this.key(x, y)];
          if (pg) {
            sh.roundRect(px + 4, py + ts - 9, ts - 8, 6, 3, 'rgba(91,58,41,.3)');
            sh.roundRect(px + 4, py + ts - 9, Math.max(3, (ts - 8) * pg), 6, 3, sh.color('--nori'));
          }
          // 面前格子高亮
          if (f.x === x && f.y === y) sh.roundRect(px + 2, py + 2, ts - 4, ts - 4, 8, null, sh.color('--mustard'), 3);
        }
      }
      // 点按目标标记
      if (this.pendingTap) {
        const px = this.gx + this.pendingTap.x * ts, py = this.gy + this.pendingTap.y * ts;
        c.setLineDash([4, 4]); sh.roundRect(px + 2, py + 2, ts - 4, ts - 4, 8, null, sh.color('--nori'), 2); c.setLineDash([]);
      }
      // 排队中的设施编号
      this.queue.forEach((q, i) => {
        const px = this.gx + q.x * ts, py = this.gy + q.y * ts;
        sh.roundRect(px + ts - 18, py + 2, 16, 16, 8, sh.color('--nori'));
        sh.text(String(i + 1), px + ts - 10, py + 10, { size: 10, color: '#fff', weight: 900 });
      });
      this.drawChef(c, sh);
      // 切菜动画提示
      if (this.chopping) sh.text('✂', this.gx + (f.x + 0.5) * ts, this.gy + f.y * ts - 4 + Math.sin(sh.elapsed * 30) * 3, { size: ts * 0.35, color: soy });

      // 提示栏
      const hy = this.gy + ROWS * ts + 4;
      sh.roundRect(8, hy, W - 16, 26, 13, '#fff', soy, 2);
      sh.text('💡 ' + this.hint(sh), W / 2, hy + 13, { size: 12, weight: 700, maxWidth: W - 30 });

      // 时间进度条
      const p = 1 - sh.progress;
      sh.roundRect(10, H - 7, W - 20, 4, 2, 'rgba(91,58,41,.15)');
      if (p > 0) sh.roundRect(10, H - 7, (W - 20) * p, 4, 2, p < 0.2 ? red : sh.color('--nori'));
    },

    afterEnd() {
      this._keys = {};
      return Promise.resolve({ msgKey: 'kitchen.summary', msgVars: { n: this.served, w: this.wrong, m: this.missed } });
    },
  };

  window.SushiGames = window.SushiGames || {};
  window.SushiGames.kitchen = game;
})();
