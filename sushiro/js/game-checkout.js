/* =========================================================
   game-checkout.js —— 游戏 3：叠盘子结账
   玩法：彩色盘子在顶部左右摆动，点击 / 空格放下；
        与下方盘子未对齐的部分被削掉，误差 < 4px 为 Perfect（不削盘 + 闪光加分）。
        每个盘子按颜色计价，右侧实时显示“当前账单”；
        结束后进入“结账小测验”，选对本局账单总额额外奖励积分。
   接口说明见 game-catch.js 顶部注释。
   ========================================================= */
(function () {
  'use strict';
  const S = window.Sushi;
  const D = window.SUSHI_DATA;
  const I = window.I18N;
  const C = D.GAMES.checkout;

  const game = {
    id: 'checkout',
    titleKey: 'checkout.title',
    descKey: 'checkout.desc',
    helpKeys: ['checkout.help1', 'checkout.help2', 'checkout.help3', 'checkout.help4'],
    keysKey: 'checkout.keys',
    pausable: false,
    side: true,          // 显示右侧账单面板
    duration: null,      // 无时间限制，盘子掉落即结束

    height(W) { return S.clamp(W * 0.9, 400, 520); },

    layout(W, H) {
      const oldW = this.W;
      this.W = W; this.H = H;
      this.ph = S.clamp(H / 26, 14, 20);   // 盘子厚度
      this.baseY = H - 30;                // 托盘顶部
      // 窗口尺寸变化时按比例缩放已叠的盘子
      if (oldW && oldW !== W && this.stack) {
        const k = W / oldW;
        this.stack.forEach((p) => { p.x *= k; p.w *= k; });
        if (this.cur) { this.cur.x *= k; this.cur.w *= k; }
      }
      if (!this.stack || !this.stack.length) this.reset();
    },

    reset() {
      if (!this.W) return;
      const w = Math.min(this.W * 0.5, 240);
      // 第 0 层为托盘（不计价）
      this.stack = [{ x: (this.W - w) / 2, w, plate: null }];
      this.bill = [];
      this.falling = [];
      this.perfects = 0;
      this.camY = 0;
      this.over = false;
      this.overT = 0;
      this.glow = 0;
      this.newPlate();
      this.renderBill();
    },

    newPlate() {
      const top = this.stack[this.stack.length - 1];
      const n = this.stack.length - 1;
      const dir = n % 2 ? -1 : 1;
      this.cur = {
        w: top.w,
        x: dir > 0 ? -top.w * 0.2 : this.W - top.w * 0.8,
        dir,
        plate: S.pick(D.PLATES).id,
        speed: this.W * Math.min(C.speedMax, C.speedStart + n * C.speedStep),
      };
    },

    yOf(level) { return this.baseY - level * this.ph; }, // 第 level 层盘子顶部 y（世界坐标）

    drop(sh) {
      if (this.over || !this.cur) return;
      const top = this.stack[this.stack.length - 1];
      const cur = this.cur;
      const level = this.stack.length;
      const delta = cur.x - top.x;
      const price = S.plateById(cur.plate).price;

      if (Math.abs(delta) < C.perfectPx) {
        // Perfect：对齐到下方，不削盘
        this.stack.push({ x: top.x, w: top.w, plate: cur.plate });
        this.perfects++;
        sh.addScore(C.plateScore + C.perfectBonus);
        sh.float(sh.t('checkout.perfect'), top.x + top.w / 2, this.yOf(level) - this.camY - 16, '#b58d10');
        sh.flash('rgba(242,194,48,.55)');
        this.glow = 0.5;
        sh.sfx('perfect');
        sh.mood('happy');
      } else {
        const L = Math.max(cur.x, top.x), R = Math.min(cur.x + cur.w, top.x + top.w);
        const ow = R - L;
        if (ow < 1) { // 完全没对上：整盘掉落，游戏结束
          this.falling.push({ x: cur.x, w: cur.w, y: this.yOf(level), vy: 0, plate: cur.plate });
          this.cur = null;
          this.over = true;
          sh.sfx('bad');
          sh.mood('sad');
          return;
        }
        this.stack.push({ x: L, w: ow, plate: cur.plate });
        // 削掉的部分掉落
        const cutX = cur.x < top.x ? cur.x : R;
        this.falling.push({ x: cutX, w: cur.w - ow, y: this.yOf(level), vy: 0, plate: cur.plate });
        sh.addScore(C.plateScore);
        sh.sfx('good');
      }
      this.bill.push({ plate: cur.plate, price });
      sh.points += C.pointsPerPlate;
      sh.plates++;
      this.renderBill();
      this.newPlate();
    },

    update(dt, sh) {
      if (this.cur) {
        const c = this.cur;
        c.x += c.dir * c.speed * dt;
        const minX = -c.w * 0.25, maxX = this.W - c.w * 0.75;
        if (c.x < minX) { c.x = minX; c.dir = 1; }
        if (c.x > maxX) { c.x = maxX; c.dir = -1; }
      }
      this.falling.forEach((f) => { f.vy += 1400 * dt; f.y += f.vy * dt; });
      this.falling = this.falling.filter((f) => f.y - this.camY < this.H + 60);
      // 镜头跟随：保持顶部在画面 45% 高度附近
      const topY = this.yOf(this.stack.length);
      const want = Math.min(0, topY - this.H * 0.45);
      this.camY += (want - this.camY) * Math.min(1, dt * 6);
      this.glow = Math.max(0, this.glow - dt);
      if (this.over) {
        this.overT += dt;
        if (this.overT > 0.9) sh.end();
      }
    },

    onPointer(x, y, sh) { this.drop(sh); },
    onKey(e, sh) {
      if (e.key === ' ' || e.key === 'Enter' || e.key === 'ArrowDown') { this.drop(sh); return true; }
      return false;
    },

    total() { return this.bill.reduce((s, b) => s + b.price, 0); },

    hud(sh) {
      return [
        { key: 'hud.score', value: sh.score },
        { key: 'hud.plates', value: this.bill ? this.bill.length : 0 },
        { key: 'hud.bill', value: S.fmtPrice(this.bill ? this.total() : 0) },
      ];
    },

    /** 右侧“当前账单”面板（DOM，文字走 i18n） */
    renderBill() {
      const list = document.getElementById('bill-list');
      const totalEl = document.getElementById('bill-total');
      if (!list) return;
      if (!this.bill.length) {
        list.innerHTML = '<li class="bill-empty" data-i18n="checkout.billEmpty"></li>';
      } else {
        list.innerHTML = D.PLATES.map((p) => {
          const n = this.bill.filter((b) => b.plate === p.id).length;
          if (!n) return '';
          return `<li><span><i style="background:${S.plateColor(p.id)}"></i>
            <span data-i18n="checkout.billLine" data-i18n-vars='${S.vars({ plate: '@' + p.nameKey, n, price: S.fmtPrice(p.price) })}'></span></span>
            <span>${S.fmtPrice(n * p.price)}</span></li>`;
        }).join('');
      }
      totalEl.textContent = S.fmtPrice(this.total());
      I.apply(list);
    },

    drawPlate(c, sh, x, y, w, plate, glow) {
      const ph = this.ph;
      const col = sh.plateColor(plate);
      sh.roundRect(x, y, w, ph, Math.min(ph / 2, w / 2), col, sh.color('--soy'), 2.5);
      // 盘沿高光
      if (w > 12) {
        c.strokeStyle = 'rgba(255,255,255,.55)';
        c.lineWidth = 2;
        c.beginPath(); c.moveTo(x + 6, y + 4); c.lineTo(x + w - 6, y + 4); c.stroke();
      }
      if (glow) {
        c.strokeStyle = `rgba(242,194,48,${glow * 2})`;
        c.lineWidth = 6;
        c.strokeRect(x - 3, y - 3, w + 6, ph + 6);
      }
    },

    draw(c, sh) {
      const { W, H } = this;
      if (!this.stack) return;
      c.fillStyle = sh.color('--cream');
      c.fillRect(0, 0, W, H);
      // 背景装饰：价格色带提示
      const bandH = 26;
      const pw = W / D.PLATES.length;
      D.PLATES.forEach((p, i) => {
        sh.roundRect(i * pw + 4, 6, pw - 8, bandH, 13, sh.plateColor(p.id), sh.color('--soy'), 2);
        sh.text(S.fmtPrice(p.price), i * pw + pw / 2, 6 + bandH / 2, { size: 12, weight: 900, color: p.id === 'black' ? '#fff' : sh.color('--ink') });
      });

      c.save();
      c.translate(0, -this.camY);
      // 托盘 / 吧台
      const base = this.stack[0];
      sh.roundRect(base.x - 20, this.baseY, base.w + 40, 26, 10, sh.color('--soy'));
      for (let i = 1; i < this.stack.length; i++) {
        const p = this.stack[i];
        const isTop = i === this.stack.length - 1;
        this.drawPlate(c, sh, p.x, this.yOf(i), p.w, p.plate, isTop ? this.glow : 0);
      }
      this.falling.forEach((f) => this.drawPlate(c, sh, f.x, f.y, f.w, f.plate));
      if (this.cur) {
        const y = this.yOf(this.stack.length) - this.ph * 2.2;
        // 对齐参考虚线
        const top = this.stack[this.stack.length - 1];
        c.setLineDash([5, 5]);
        c.strokeStyle = 'rgba(91,58,41,.35)'; c.lineWidth = 2;
        c.beginPath(); c.moveTo(top.x, y); c.lineTo(top.x, this.yOf(this.stack.length - 1));
        c.moveTo(top.x + top.w, y); c.lineTo(top.x + top.w, this.yOf(this.stack.length - 1)); c.stroke();
        c.setLineDash([]);
        this.drawPlate(c, sh, this.cur.x, y, this.cur.w, this.cur.plate);
      }
      c.restore();
      if (this.over) sh.text(sh.t('checkout.fell'), W / 2, H * 0.3, { size: 24, weight: 900, color: sh.color('--brand-red'), stroke: '#fff', maxWidth: W - 20 });
    },

    /** 结账小测验：三个金额选项，选对额外奖励积分 */
    afterEnd() {
      const total = this.total();
      const plates = this.bill.length;
      if (!plates) return Promise.resolve({ msgKey: 'checkout.summaryNone' });
      const prices = D.PLATES.map((p) => p.price);
      const opts = new Set([total]);
      let guard = 0;
      while (opts.size < 3 && guard++ < 50) {
        const d = S.pick(prices) * (Math.random() < 0.5 ? 1 : 2);
        const v = Math.random() < 0.5 ? total + d : total - d;
        if (v > 0) opts.add(v);
      }
      while (opts.size < 3) opts.add(total + opts.size * 5);
      const options = Array.from(opts).sort(() => Math.random() - 0.5);

      return new Promise((resolve) => {
        let answered = null;
        const m = S.Modal.open({
          titleKey: 'quiz.title',
          closable: false,
          html: `<p data-i18n="quiz.q" data-i18n-vars='${S.vars({ n: plates })}'></p>
            <div class="quiz-options">${options.map((v) =>
              `<button type="button" class="btn btn-ghost" data-v="${v}">${S.fmtPrice(v)}</button>`).join('')}</div>
            <p id="quiz-feedback" aria-live="polite" style="margin-top:12px;font-weight:800"></p>`,
          actions: [{ key: 'quiz.continue', onClick: (close) => close() }],
          onClose: () => {
            const ok = answered === total;
            resolve(ok
              ? { bonusPoints: C.quizBonusPoints, msgKey: 'checkout.summaryOk', msgVars: { n: plates, total: S.fmtPrice(total), b: C.quizBonusPoints, p: this.perfects } }
              : { msgKey: 'checkout.summaryNo', msgVars: { n: plates, total: S.fmtPrice(total), p: this.perfects } });
          },
        });
        const cont = m.el.querySelector('.modal-actions .btn');
        cont.disabled = true;
        m.el.querySelector('.quiz-options .btn').focus();
        m.el.querySelectorAll('.quiz-options .btn').forEach((b) => b.addEventListener('click', () => {
          if (answered !== null) return;
          answered = Number(b.dataset.v);
          m.el.querySelectorAll('.quiz-options .btn').forEach((x) => {
            x.disabled = true;
            if (Number(x.dataset.v) === total) x.classList.add('is-correct');
            else if (x === b) x.classList.add('is-wrong');
          });
          const fb = m.el.querySelector('#quiz-feedback');
          const ok = answered === total;
          fb.setAttribute('data-i18n', ok ? 'quiz.right' : 'quiz.wrong');
          fb.setAttribute('data-i18n-vars', JSON.stringify({ b: C.quizBonusPoints, total: S.fmtPrice(total) }));
          I.apply(fb.parentNode);
          S.Sound.play(ok ? 'perfect' : 'bad');
          cont.disabled = false;
          cont.focus();
        }));
      });
    },
  };

  window.SushiGames = window.SushiGames || {};
  window.SushiGames.checkout = game;
})();
