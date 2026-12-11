/* =========================================================
   reward.js —— “我的盘子”页面：战绩统计、积分抽奖、奖励墙、战绩海报
   · 抽奖：消耗积分，按 data.js 中奖池权重抽取；重复获得返还少量积分
   · 动画：奖励卡片快速翻滚后逐渐减速定格（非扭蛋机）
   · 海报：Canvas 绘制 1080×1350，含 logo（缺失则占位）与“我今天吃了 XX 盘”，可下载 PNG
   ========================================================= */
(function () {
  'use strict';
  const S = window.Sushi;
  const D = window.SUSHI_DATA;
  const I = window.I18N;
  const t = (k, v) => I.t(k, v);

  let spinning = false;

  /* ---------- 战绩统计 ---------- */
  function renderStats() {
    const d = S.Store.get();
    const owned = Object.keys(d.rewards).filter((k) => d.rewards[k] > 0).length;
    S.$('#stat-points').textContent = d.points;
    S.$('#stat-plates').textContent = d.plates;
    S.$('#stat-today').textContent = S.Store.todayPlates();
    S.$('#stat-rewards').textContent = `${owned}/${D.REWARDS.length}`;
    S.$('#best-catch').textContent = d.best.catch;
    S.$('#best-kitchen').textContent = d.best.kitchen || 0;
    S.$('#best-checkout').textContent = d.best.checkout;
    const btn = S.$('#draw-btn');
    btn.disabled = spinning || d.points < D.LOTTERY.cost;
    const hint = S.$('#draw-hint');
    hint.setAttribute('data-i18n', d.points < D.LOTTERY.cost ? 'lottery.notEnough' : 'lottery.hint');
    hint.setAttribute('data-i18n-vars', JSON.stringify({ n: D.LOTTERY.cost, r: D.LOTTERY.duplicateRefund, have: d.points }));
    I.apply(hint.parentNode);
  }

  /* ---------- 奖励卡片 ---------- */
  function rewardCardInner(r) {
    return `${S.SushiArt.reward(r)}
      <span class="rarity rarity-${r.rarity}" data-i18n="rarity.${r.rarity}"></span>
      <h4 data-i18n="reward.${r.id}.name"></h4>`;
  }
  function renderWall() {
    const d = S.Store.get();
    S.$('#reward-grid').innerHTML = D.REWARDS.map((r) => {
      const n = d.rewards[r.id] || 0;
      return `<div class="reward-card ${n ? '' : 'is-locked'}">
        ${n > 1 ? `<span class="reward-count">×${n}</span>` : ''}
        ${rewardCardInner(r)}
        <p data-i18n="${n ? `reward.${r.id}.desc` : 'lottery.locked'}"></p>
        ${n && r.type === 'coupon' ? '<p class="demo-note" data-i18n="lottery.demoOnly"></p>' : ''}
      </div>`;
    }).join('');
    I.apply(S.$('#reward-grid'));
  }

  /* ---------- 按权重抽取 ---------- */
  function weightedPick() {
    const total = D.REWARDS.reduce((s, r) => s + r.weight, 0);
    let x = Math.random() * total;
    for (const r of D.REWARDS) { x -= r.weight; if (x < 0) return r; }
    return D.REWARDS[D.REWARDS.length - 1];
  }

  function draw() {
    const d = S.Store.get();
    if (spinning || d.points < D.LOTTERY.cost) return;
    spinning = true;
    const result = weightedPick();
    const isDup = (d.rewards[result.id] || 0) > 0;
    // 先扣积分并写入奖励，避免动画中途刷新造成丢失
    S.Store.update((s) => {
      s.points -= D.LOTTERY.cost;
      s.rewards[result.id] = (s.rewards[result.id] || 0) + 1;
      s.draws++;
      if (isDup) s.points += D.LOTTERY.duplicateRefund;
    });
    renderStats();

    const card = S.$('#lottery-card');
    card.classList.remove('is-landed');
    card.classList.add('is-spinning');
    // 逐渐减速：间隔 60ms → 约 340ms
    const delays = [];
    let ms = 60;
    const steps = S.reducedMotion() ? 0 : 16;
    for (let i = 0; i < steps; i++) { delays.push(ms); ms *= 1.12; }
    let i = 0;
    const step = () => {
      if (i < delays.length) {
        const r = D.REWARDS[Math.floor(Math.random() * D.REWARDS.length)];
        card.innerHTML = rewardCardInner(r);
        I.apply(card);
        S.Sound.play('tick');
        setTimeout(step, delays[i++]);
      } else land();
    };
    const land = () => {
      card.classList.remove('is-spinning');
      card.classList.add('is-landed');
      card.innerHTML = rewardCardInner(result);
      I.apply(card);
      spinning = false;
      renderStats();
      renderWall();
      S.Sound.play(result.rarity === 'common' ? 'good' : 'win');
      if (result.rarity !== 'common') S.confetti(result.rarity === 'ultra' ? 70 : 35);
      S.Modal.open({
        titleKey: isDup ? 'lottery.dupTitle' : 'lottery.winTitle',
        html: `<div class="reward-card" style="margin:0 auto 12px;max-width:220px">${rewardCardInner(result)}</div>
          <p data-i18n="reward.${result.id}.desc"></p>
          ${result.type === 'coupon' ? '<p class="demo-note" data-i18n="lottery.demoOnly"></p>' : ''}
          ${isDup ? `<p data-i18n="lottery.dupRefund" data-i18n-vars='${S.vars({ n: D.LOTTERY.duplicateRefund })}'></p>` : ''}`,
        actions: [{ key: 'common.gotIt', autofocus: true }],
      });
    };
    step();
  }

  /* =========================================================
     战绩海报（Canvas）
     ========================================================= */
  const PW = 1080, PH = 1350;
  let posterUrl = null;

  function wrapText(c, text, maxW) {
    // 中文按字、英文按词换行
    const tokens = I.lang === 'en' ? text.split(/(\s+)/) : Array.from(text);
    const lines = [];
    let line = '';
    tokens.forEach((tk) => {
      const test = line + tk;
      if (c.measureText(test).width > maxW && line.trim()) { lines.push(line.trim()); line = tk.trimStart(); }
      else line = test;
    });
    if (line.trim()) lines.push(line.trim());
    return lines;
  }

  async function drawPoster(canvas) {
    const c = canvas.getContext('2d');
    canvas.width = PW; canvas.height = PH;
    const col = (v) => S.cssColor(v);
    const font = (s, w = 800) => `${w} ${s}px ${I.lang === 'en' ? col('--font-en') : col('--font-zh')}`;
    const rr = (x, y, w, h, r, fill, stroke, lw = 6) => {
      c.beginPath();
      c.moveTo(x + r, y); c.arcTo(x + w, y, x + w, y + h, r); c.arcTo(x + w, y + h, x, y + h, r);
      c.arcTo(x, y + h, x, y, r); c.arcTo(x, y, x + w, y, r); c.closePath();
      if (fill) { c.fillStyle = fill; c.fill(); }
      if (stroke) { c.strokeStyle = stroke; c.lineWidth = lw; c.stroke(); }
    };
    const txt = (s, x, y, size, color, align = 'center', weight = 800, maxW) => {
      c.font = font(size, weight);
      if (maxW) { let sz = size; while (c.measureText(s).width > maxW && sz > 16) { sz -= 2; c.font = font(sz, weight); } }
      c.fillStyle = color; c.textAlign = align; c.textBaseline = 'middle';
      c.fillText(s, x, y);
    };

    const d = S.Store.get();
    const today = S.Store.todayPlates();
    const red = col('--brand-red'), soy = col('--soy'), cream = col('--cream');

    // 背景
    c.fillStyle = cream; c.fillRect(0, 0, PW, PH);
    c.fillStyle = red; c.fillRect(0, 0, PW, 300);
    // 传送带装饰
    c.fillStyle = soy; c.fillRect(0, 300, PW, 44);
    c.fillStyle = 'rgba(255,255,255,.12)';
    for (let x = 0; x < PW; x += 56) c.fillRect(x, 300, 28, 44);

    // Logo（官方素材；缺失时绘制占位框）
    const logo = await S.Assets.load('logo');
    if (logo) {
      const h = 150, w = Math.min(520, ((logo.naturalWidth || 1) / (logo.naturalHeight || 1)) * h);
      // 红色 logo 放在白色圆角底座上，避免与红色背景融在一起
      rr((PW - w) / 2 - 18, 32, w + 36, h + 36, Math.min(60, (h + 36) / 2), '#fff', soy, 6);
      c.drawImage(logo, (PW - w) / 2, 50, w, h);
    } else {
      c.setLineDash([18, 12]);
      rr(PW / 2 - 220, 50, 440, 150, 30, null, '#fff', 6);
      c.setLineDash([]);
      txt(t('ph.logo'), PW / 2, 125, 40, '#fff');
    }
    txt(t('poster.subtitle'), PW / 2, 250, 38, '#fff', 'center', 700, PW - 120);

    // 主标题：我今天吃了 XX 盘
    txt(t('poster.headline', { n: today }), PW / 2, 430, 76, col('--brand-red-dark'), 'center', 900, PW - 100);
    txt(t('poster.total', { n: d.plates }), PW / 2, 510, 36, col('--muted'), 'center', 700, PW - 100);

    // 叠盘插画（根据今天的盘数，最多 14 个）
    const stackN = Math.max(1, Math.min(14, today));
    const ids = D.PLATES.map((p) => p.id);
    const plateW = 300, ph = 26, baseY = 940;
    rr(PW / 2 - plateW / 2 - 40, baseY, plateW + 80, 30, 14, soy);
    for (let i = 0; i < stackN; i++) {
      const y = baseY - (i + 1) * ph;
      const off = Math.sin(i * 1.7) * 14;
      rr(PW / 2 - plateW / 2 + off, y, plateW, ph - 2, 12, S.plateColor(ids[i % ids.length]), soy, 5);
    }
    // 吉祥物（可选素材）
    const mascot = await S.Assets.load('mascot');
    if (mascot) {
      const h = 300, w = (mascot.naturalWidth / mascot.naturalHeight) * h;
      c.drawImage(mascot, PW - w - 50, baseY + 30 - h, w, h);
    }

    // 数据卡片
    const cards = [
      [t('poster.points'), d.points],
      [t('game.catchShort'), d.best.catch],
      [t('game.kitchenShort'), d.best.kitchen || 0],
      [t('game.checkoutShort'), d.best.checkout],
    ];
    const cw = (PW - 120 - 3 * 24) / 4;
    cards.forEach(([label, val], i) => {
      const x = 60 + i * (cw + 24), y = 1000;
      rr(x, y, cw, 150, 30, '#fff', soy, 6);
      txt(String(val), x + cw / 2, y + 62, 60, red, 'center', 900, cw - 20);
      txt(label, x + cw / 2, y + 118, 26, col('--muted'), 'center', 700, cw - 20);
    });
    txt(t('poster.bestNote'), PW / 2, 1180, 26, col('--muted'), 'center', 700, PW - 100);
    const owned = Object.keys(d.rewards).filter((k) => d.rewards[k] > 0).length;
    txt(t('poster.rewards', { n: owned, total: D.REWARDS.length }), PW / 2, 1222, 30, col('--nori'), 'center', 800, PW - 100);

    // 页脚声明（课程作业）
    c.font = font(22, 600);
    const lines = wrapText(c, t('footer.disclaimer'), PW - 140);
    lines.slice(0, 3).forEach((ln, i) => txt(ln, PW / 2, 1270 + i * 30, 22, col('--muted'), 'center', 600));
  }

  async function openPoster() {
    const canvas = document.createElement('canvas');
    await drawPoster(canvas);
    const m = S.Modal.open({
      titleKey: 'poster.title',
      wide: true,
      html: `<img class="poster-preview" id="poster-img" data-i18n-attr="alt:poster.alt">
        <p class="section-sub" style="margin-top:10px;text-align:center" data-i18n="poster.tip"></p>`,
      actions: [
        { key: 'common.close', cls: 'btn-ghost', onClick: (close) => close() },
        { key: 'poster.download', autofocus: true, onClick: () => download(canvas) },
      ],
      onClose: () => { document.removeEventListener('langchange', redraw); },
    });
    const img = m.el.querySelector('#poster-img');
    const show = () => { img.src = canvas.toDataURL('image/png'); };
    show();
    // 弹窗打开时切换语言：重绘海报
    const redraw = async () => { await drawPoster(canvas); show(); };
    document.addEventListener('langchange', redraw);
  }

  function download(canvas) {
    canvas.toBlob((blob) => {
      if (!blob) return;
      if (posterUrl) URL.revokeObjectURL(posterUrl);
      posterUrl = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = posterUrl;
      a.download = `sushiro-plates-${S.todayKey()}-${I.lang}.png`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      S.Toast.show('poster.saved');
    }, 'image/png');
  }

  /* ---------- 初始化 ---------- */
  function init() {
    const card = S.$('#lottery-card');
    card.innerHTML = `${S.SushiArt.svg('maguro', { plate: 'gold' })}<span data-i18n="lottery.ready"></span>`;
    S.$('#draw-btn').setAttribute('data-i18n-vars', JSON.stringify({ n: D.LOTTERY.cost }));
    S.$('#draw-btn').addEventListener('click', draw);
    // 各稀有度概率（由 data.js 权重自动计算）
    const total = D.REWARDS.reduce((s, r) => s + r.weight, 0);
    S.$('#odds').innerHTML = ['common', 'rare', 'ultra'].map((k) => {
      const w = D.REWARDS.filter((r) => r.rarity === k).reduce((s, r) => s + r.weight, 0);
      return `<span class="rarity rarity-${k}"><span data-i18n="rarity.${k}"></span> ${Math.round((w / total) * 100)}%</span>`;
    }).join('');
    S.$('#poster-btn').addEventListener('click', openPoster);
    S.$('#reset-btn').addEventListener('click', () => {
      S.Modal.open({
        titleKey: 'plates.resetTitle',
        html: '<p data-i18n="plates.resetBody"></p>',
        actions: [
          { key: 'common.cancel', cls: 'btn-ghost', autofocus: true },
          { key: 'plates.resetConfirm', onClick: (close) => {
            const keep = S.Store.get();
            const sound = keep.sound;
            S.Store._data = null;
            try { localStorage.removeItem('sushiro.v1'); } catch (e) { /* 忽略 */ }
            S.Store.update((d) => { d.sound = sound; });
            renderStats(); renderWall();
            close();
            S.Toast.show('plates.resetDone');
          } },
        ],
      });
    });
    renderStats();
    renderWall();
    document.addEventListener('storechange', renderStats);
    document.addEventListener('storesync', () => { renderStats(); renderWall(); });
  }

  window.SushiReward = { init, drawPoster };
})();
