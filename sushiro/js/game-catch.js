/* =========================================================
   game-catch.js —— 游戏 1：回转抓寿司
   玩法：传送带上寿司匀速经过，顶部气泡显示顾客想吃的寿司；
        点击（或键盘在取餐框内按空格）抓取正确寿司得分，连击有倍率。
   ---------------------------------------------------------
   游戏接口（三个游戏统一，由 main.js 的 GameShell 调用）：
     id, titleKey, descKey, helpKeys[], keysKey, pausable, side, duration
     height(W)            根据画布宽度返回高度
     layout(W, H, shell)  尺寸变化时重新计算布局
     reset(shell)         新开一局
     update(dt, shell)    每帧逻辑（秒）
     draw(ctx, shell)     每帧绘制（所有文字通过 shell.t() 取自 i18n）
     onPointer(x, y, shell) / onKey(e, shell) -> 是否已处理
     hud(shell)           返回 HUD 三项 [{ key, value }]
     afterEnd(shell)?     可选，结束后的额外流程（返回 Promise）
   ========================================================= */
(function () {
  'use strict';
  const S = window.Sushi;
  const D = window.SUSHI_DATA;
  const C = D.GAMES.catch;

  const game = {
    id: 'catch',
    titleKey: 'catch.title',
    descKey: 'catch.desc',
    helpKeys: ['catch.help1', 'catch.help2', 'catch.help3', 'catch.help4'],
    keysKey: 'catch.keys',
    pausable: true,
    side: false,
    duration: C.duration,

    height(W) { return S.clamp(W * 0.62, 320, 430); },

    layout(W, H) {
      this.W = W; this.H = H;
      this.size = S.clamp(W / 7, 58, 96);            // 寿司绘制宽度
      this.lanes = [
        { y: H * 0.55, dir: 1 },   // 上层：从左往右
        { y: H * 0.83, dir: -1 },  // 下层：从右往左（25 秒后开放）
      ];
      this.grabX = W / 2;
    },

    reset() {
      this.items = [];
      this.combo = 0;
      this.maxCombo = 0;
      this.correct = 0;
      this.golds = 0;
      this.laneSel = 0;
      this.spawnT = [0, 1.2];
      this.sinceTarget = 0;
      this.beltOffset = 0;
      this.target = null;
      this.prefilled = false;
      this.pool = C.kinds.slice(0, C.startKinds);
      this.newTarget();
    },

    /** 当前可用寿司品种随时间增加 */
    updatePool(elapsed) {
      const n = Math.min(C.kinds.length, C.startKinds + Math.floor(elapsed / C.kindStepSec));
      if (n !== this.pool.length) this.pool = C.kinds.slice(0, n);
    },
    newTarget() {
      let next;
      do { next = S.pick(this.pool); } while (this.pool.length > 1 && next === this.target);
      this.target = next;
      this.sinceTarget = 0;
    },
    speed(sh) { return this.W * (0.16 + 0.006 * sh.elapsed); },
    lanesActive(sh) { return sh.elapsed >= 25 ? 2 : 1; },
    mult() {
      const m = C.combo.find((c) => this.combo >= c.at);
      return m ? m.mult : 1;
    },

    spawn(laneIdx) {
      const lane = this.lanes[laneIdx];
      let dish, gold = false;
      const hasTarget = this.items.some((it) => it.dish === this.target && !it.gone);
      if (Math.random() < C.goldChance) { dish = C.goldDish; gold = true; }
      else if (Math.random() < C.targetChance || (!hasTarget && this.sinceTarget > 2.5)) dish = this.target;
      else dish = S.pick(this.pool);
      const half = this.size * 0.7;
      this.items.push({
        dish, gold, lane: laneIdx,
        x: lane.dir > 0 ? -half : this.W + half,
        shake: 0, gone: false, goneT: 0,
      });
    },

    update(dt, sh) {
      // 开局时先在上层传送带铺满寿司，避免空等
      if (!this.prefilled) {
        this.prefilled = true;
        for (let x = this.W - this.size * 0.8; x > 0; x -= this.size * S.rand(1.4, 1.9)) {
          this.spawn(0);
          this.items[this.items.length - 1].x = x;
        }
      }
      this.updatePool(sh.elapsed);
      this.sinceTarget += dt;
      const v = this.speed(sh);
      this.beltOffset = (this.beltOffset + v * dt) % 40;
      const lanes = this.lanesActive(sh);
      if (this.laneSel >= lanes) this.laneSel = 0;
      for (let i = 0; i < lanes; i++) {
        this.spawnT[i] -= dt;
        if (this.spawnT[i] <= 0) {
          this.spawn(i);
          // 间距 = 寿司宽度 × 1.35 ~ 2.1
          this.spawnT[i] = (this.size * S.rand(1.35, 2.1)) / (v * (i ? 0.85 : 1));
        }
      }
      this.items.forEach((it) => {
        const lane = this.lanes[it.lane];
        if (!it.gone) it.x += lane.dir * v * (it.lane ? 0.85 : 1) * dt;
        it.shake = Math.max(0, it.shake - dt);
        if (it.gone) it.goneT += dt;
      });
      const m = this.size;
      this.items = this.items.filter((it) => (it.gone ? it.goneT < 0.4 : it.x > -m * 1.2 && it.x < this.W + m * 1.2));
    },

    /** 抓取逻辑：正确 / 金色限定 / 错误 */
    grab(it, sh) {
      const lane = this.lanes[it.lane];
      if (it.gold) {
        it.gone = true;
        this.golds++;
        sh.addScore(C.goldBonus);
        sh.points += C.pointsPerGold;
        sh.plates++;
        sh.float(sh.t('catch.goldFloat', { n: C.goldBonus }), it.x, lane.y - this.size * 0.6, '#b58d10');
        sh.flash(sh.color('--mustard'));
        sh.sfx('perfect');
        sh.mood('happy');
        return;
      }
      if (it.dish === this.target) {
        it.gone = true;
        this.combo++;
        this.maxCombo = Math.max(this.maxCombo, this.combo);
        this.correct++;
        const m = this.mult();
        const gain = Math.round(C.correctScore * m);
        sh.addScore(gain);
        sh.points += C.pointsPerCorrect;
        sh.plates++;
        sh.float(m > 1 ? `+${gain} ×${m}` : `+${gain}`, it.x, lane.y - this.size * 0.6, sh.color('--nori'));
        sh.sfx('good');
        if (this.combo % 5 === 0) sh.mood('happy');
        this.newTarget();
      } else {
        it.shake = 0.35;
        this.combo = 0;
        sh.addScore(-C.wrongPenalty);
        sh.float(sh.t('catch.wrongFloat', { n: C.wrongPenalty }), it.x, lane.y - this.size * 0.6, sh.color('--brand-red'));
        sh.flash('rgba(230,0,18,.35)');
        sh.sfx('bad');
        sh.mood('sad');
      }
    },

    hit(x, y) {
      const half = this.size * 0.62;
      // 后生成的在上层，倒序检测
      for (let i = this.items.length - 1; i >= 0; i--) {
        const it = this.items[i];
        if (it.gone) continue;
        const ly = this.lanes[it.lane].y;
        if (Math.abs(x - it.x) < half && Math.abs(y - ly) < half) return it;
      }
      return null;
    },

    onPointer(x, y, sh) {
      const it = this.hit(x, y);
      if (it) this.grab(it, sh);
      else { // 点到所在传送带时同时切换键盘选中的轨道
        this.lanes.forEach((l, i) => { if (i < this.lanesActive(sh) && Math.abs(y - l.y) < this.size * 0.6) this.laneSel = i; });
      }
    },

    onKey(e, sh) {
      const lanes = this.lanesActive(sh);
      if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
        this.laneSel = (this.laneSel + 1) % lanes;
        sh.sfx('switch');
        return true;
      }
      if (e.key === ' ' || e.key === 'Enter') {
        // 取餐框内离中心最近的寿司
        let best = null, bd = this.size * 0.6;
        this.items.forEach((it) => {
          if (it.gone || it.lane !== this.laneSel) return;
          const d = Math.abs(it.x - this.grabX);
          if (d < bd) { bd = d; best = it; }
        });
        if (best) this.grab(best, sh);
        else sh.float(sh.t('catch.empty'), this.grabX, this.lanes[this.laneSel].y - this.size * 0.7, sh.color('--muted'));
        return true;
      }
      return false;
    },

    hud(sh) {
      return [
        { key: 'hud.score', value: sh.score },
        { key: 'hud.time', value: Math.ceil(sh.timeLeft) },
        { key: 'hud.combo', value: this.combo ? `${this.combo} · ×${this.mult()}` : '0' },
      ];
    },

    draw(c, sh) {
      const { W, H } = this;
      const m = this.size;
      // 背景：奶油色墙 + 木质吧台
      c.fillStyle = sh.color('--cream');
      c.fillRect(0, 0, W, H);
      c.fillStyle = sh.color('--cream-deep');
      c.fillRect(0, H * 0.36, W, H * 0.64);

      // 顾客气泡
      const bw = Math.min(W - 24, 360), bh = Math.min(H * 0.26, 96);
      const bx = (W - bw) / 2, by = 10;
      sh.roundRect(bx, by, bw, bh, 22, '#fff', sh.color('--soy'), 3);
      c.beginPath();
      c.moveTo(W / 2 - 12, by + bh - 1); c.lineTo(W / 2, by + bh + 14); c.lineTo(W / 2 + 12, by + bh - 1);
      c.fillStyle = '#fff'; c.fill();
      c.strokeStyle = sh.color('--soy'); c.lineWidth = 3;
      c.beginPath(); c.moveTo(W / 2 - 12, by + bh); c.lineTo(W / 2, by + bh + 14); c.lineTo(W / 2 + 12, by + bh); c.stroke();
      const iconW = Math.min(bh * 1.05, 96);
      sh.sushi(S.dishById(this.target).icon, bx + 14 + iconW / 2, by + bh / 2, iconW);
      const tx = bx + 24 + iconW;
      const tw = bx + bw - tx - 12;
      sh.text(sh.t('catch.want'), tx, by + bh * 0.33, { size: 14, align: 'left', color: sh.color('--muted'), maxWidth: tw });
      sh.text(sh.t(`dish.${this.target}.name`), tx, by + bh * 0.66, { size: 20, weight: 900, align: 'left', color: sh.color('--brand-red-dark'), maxWidth: tw });

      // 传送带
      const lanes = this.lanesActive(sh);
      this.lanes.forEach((lane, i) => {
        const active = i < lanes;
        const bh2 = m * 0.5;
        const y = lane.y + m * 0.18;
        c.globalAlpha = active ? 1 : 0.35;
        sh.roundRect(-6, y - bh2 / 2, W + 12, bh2, 10, sh.color('--soy'));
        // 链节条纹
        c.save();
        c.beginPath(); c.rect(0, y - bh2 / 2, W, bh2); c.clip();
        c.fillStyle = 'rgba(255,255,255,.08)';
        const off = lane.dir > 0 ? this.beltOffset : -this.beltOffset;
        for (let x = -40 + (off % 40); x < W + 40; x += 40) c.fillRect(x, y - bh2 / 2, 20, bh2);
        c.restore();
        if (!active) sh.text(sh.t('catch.laneLocked'), W / 2, y, { size: 13, color: '#fff' });
        c.globalAlpha = 1;
      });

      // 键盘取餐框
      const sel = this.lanes[this.laneSel];
      c.setLineDash([8, 6]);
      sh.roundRect(this.grabX - m * 0.62, sel.y - m * 0.62, m * 1.24, m * 1.18, 18, null, sh.color('--nori'), 3);
      c.setLineDash([]);

      // 寿司
      this.items.forEach((it) => {
        const lane = this.lanes[it.lane];
        let x = it.x, y = lane.y, w = m * 1.1;
        if (it.shake) x += Math.sin(it.shake * 60) * 6;
        if (it.gone) { y -= it.goneT * 160; w *= 1 + it.goneT; c.globalAlpha = 1 - it.goneT / 0.4; }
        if (it.gold) {
          c.fillStyle = 'rgba(242,194,48,.45)';
          c.beginPath(); c.arc(x, y, m * 0.62, 0, Math.PI * 2); c.fill();
        }
        sh.sushi(S.dishById(it.dish).icon, x, y, w, { plate: S.dishById(it.dish).plate, gold: it.gold });
        c.globalAlpha = 1;
      });

      // 时间进度条
      const p = 1 - sh.progress;
      sh.roundRect(10, H - 10, W - 20, 6, 3, 'rgba(91,58,41,.15)');
      if (p > 0) sh.roundRect(10, H - 10, (W - 20) * p, 6, 3, p < 0.2 ? sh.color('--brand-red') : sh.color('--nori'));
    },

    afterEnd(sh) {
      return Promise.resolve({ msgKey: 'catch.summary', msgVars: { n: this.correct, g: this.golds, c: this.maxCombo } });
    },
  };

  window.SushiGames = window.SushiGames || {};
  window.SushiGames.catch = game;
})();
