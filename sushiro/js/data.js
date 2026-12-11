/* =========================================================
   data.js —— 全站配置数据（菜品、价格、盘子颜色、游戏参数、奖励池）
   修改这里即可调整网站与游戏内容，无需改动其他代码。
   文案（菜名、俏皮话等）不在这里，统一放在 js/i18n.js。
   ========================================================= */
(function () {
  'use strict';

  /* ---------- 货币符号 ---------- */
  const CURRENCY = '¥';

  /* ---------- 价格分色盘子 ----------
     ⚠️ 价格为占位数据，请小组按当地门店菜单核实后修改 price。
     cssVar 对应 css/style.css 中的盘子颜色变量；fallback 在读取失败时使用。
     nameKey 为 i18n 字典中的盘子名称 key。 */
  const PLATES = [
    { id: 'white',  price: 10, cssVar: '--plate-white',  fallback: '#ffffff', nameKey: 'plate.white' },
    { id: 'red',    price: 15, cssVar: '--plate-red',    fallback: '#e8414b', nameKey: 'plate.red' },
    { id: 'silver', price: 20, cssVar: '--plate-silver', fallback: '#b9c2cc', nameKey: 'plate.silver' },
    { id: 'gold',   price: 28, cssVar: '--plate-gold',   fallback: '#f2b705', nameKey: 'plate.gold' },
    { id: 'black',  price: 38, cssVar: '--plate-black',  fallback: '#3a3a3a', nameKey: 'plate.black' },
  ];

  /* ---------- 菜品 ----------
     icon  : 对应 main.js 中 SushiArt 的可爱寿司 SVG 造型
     plate : 盘子颜色 id（决定价格）
     tags  : 'seasonal' 季节限定 / 'popular' 人气单品
     名称与俏皮文案在 i18n.js：dish.<id>.name / dish.<id>.quip / dish.<id>.desc
     ⚠️ 菜品与价位为提案占位，请小组按当地门店菜单核实。 */
  const DISHES = [
    { id: 'maguro',   icon: 'maguro',  plate: 'red',    tags: ['popular'] },
    { id: 'salmon',   icon: 'salmon',  plate: 'white',  tags: ['popular'] },
    { id: 'amaebi',   icon: 'amaebi',  plate: 'red',    tags: [] },
    { id: 'tamago',   icon: 'tamago',  plate: 'white',  tags: [] },
    { id: 'ikura',    icon: 'gunkan',  plate: 'silver', tags: [] },
    { id: 'tekka',    icon: 'maki',    plate: 'white',  tags: [] },
    { id: 'tako',     icon: 'tako',    plate: 'red',    tags: [] },
    { id: 'pudding',  icon: 'dessert', plate: 'silver', tags: [] },
    { id: 'otoro',    icon: 'otoro',   plate: 'black',  tags: ['popular', 'seasonal'] },
    { id: 'kanburi',  icon: 'buri',    plate: 'gold',   tags: ['seasonal'] },
    { id: 'chutoro',  icon: 'chutoro', plate: 'gold',   tags: ['popular'] },
    { id: 'uni',      icon: 'uni',     plate: 'black',  tags: ['seasonal'] },
  ];

  /* 首页传送带上展示的菜品（季节限定 + 人气单品），按顺序循环 */
  const CONVEYOR_FEATURED = ['kanburi', 'maguro', 'otoro', 'salmon', 'uni', 'chutoro', 'amaebi', 'ikura'];

  /* ---------- 游戏参数 ---------- */
  const GAMES = {
    catch: {
      duration: 60,            // 秒
      // 寿司品种随时间增加：开局品种 → 每 stepSec 秒增加 1 种
      startKinds: 4,
      kindStepSec: 10,
      kinds: ['maguro', 'salmon', 'tamago', 'tekka', 'amaebi', 'tako', 'ikura', 'pudding'],
      goldDish: 'kanburi',     // “季节限定”金色寿司
      goldChance: 0.03,
      targetChance: 0.35,      // 生成目标寿司的概率（保证可玩）
      correctScore: 10,
      wrongPenalty: 5,
      goldBonus: 30,
      combo: [ { at: 20, mult: 3 }, { at: 10, mult: 2 }, { at: 5, mult: 1.5 } ],
      pointsPerCorrect: 1,
      pointsPerGold: 1,
    },
    kitchen: {
      duration: 90,
      // 菜谱：items 为需要放上盘子的食材（鱼和玉子需先在砧板上切好）；unlockAt 秒后才会有人点
      // 厨房地图在 js/game-kitchen.js 顶部的 MAP 中，可自行修改布局
      recipes: [
        { dish: 'maguro', items: ['rice', 'tuna'],           unlockAt: 0 },
        { dish: 'salmon', items: ['rice', 'salmon'],         unlockAt: 0 },
        { dish: 'amaebi', items: ['rice', 'shrimp'],         unlockAt: 0 },
        { dish: 'ikura',  items: ['rice', 'nori', 'ikura'],  unlockAt: 20 },
        { dish: 'tamago', items: ['rice', 'nori', 'tamago'], unlockAt: 40 },
        { dish: 'tekka',  items: ['rice', 'nori', 'tuna'],   unlockAt: 55 },
      ],
      chefSpeed: 4.2,         // 小厨移动速度（格/秒）
      chopTime: 1.4,          // 在砧板前切好一份需要的秒数
      plateMax: 3,            // 盘子最多放几样
      patienceStart: 50,      // 订单等待时间（秒），随时间减少（要走动，所以比较宽松）
      patienceEnd: 34,
      orderGapStart: 11,      // 新订单间隔（秒）
      orderGapEnd: 7,
      maxOrdersStart: 2,      // 同时订单上限
      maxOrdersEnd: 4,
      orderScore: 20,
      tipMax: 10,             // 越快出餐小费越多
      wrongPenalty: 5,
      timeoutPenalty: 10,
      pointsPerOrder: 2,
    },
    checkout: {
      perfectPx: 4,           // 误差小于该像素视为 Perfect
      plateScore: 10,
      perfectBonus: 15,
      pointsPerPlate: 1,
      quizBonusPoints: 5,
      speedStart: 0.45,       // 摆动速度（画布宽度/秒）
      speedStep: 0.035,
      speedMax: 1.4,
    },
  };

  /* ---------- 积分抽奖 ----------
     cost: 抽一次消耗积分；duplicateRefund: 重复获得返还积分。
     奖池 weight 为权重（越大越容易抽到）。名称与说明在 i18n.js：reward.<id>.name / reward.<id>.desc
     type: title 称号 / sticker 贴纸 / wallpaper 手机壁纸 / frame 头像框 / coupon 虚拟优惠券
     art : 卡面插画（sticker 使用寿司造型 id；其他使用类型默认插画）
     ⚠️ 超稀有“虚拟优惠券”仅为展示，无任何实际效果。 */
  const LOTTERY = { cost: 10, duplicateRefund: 3 };
  const REWARDS = [
    // 普通
    { id: 'title_tuna',     rarity: 'common', type: 'title',     weight: 14, art: 'maguro' },
    { id: 'title_belt',     rarity: 'common', type: 'title',     weight: 14, art: 'belt' },
    { id: 'sticker_tamago', rarity: 'common', type: 'sticker',   weight: 14, art: 'tamago' },
    { id: 'sticker_salmon', rarity: 'common', type: 'sticker',   weight: 14, art: 'salmon' },
    { id: 'sticker_shrimp', rarity: 'common', type: 'sticker',   weight: 14, art: 'amaebi' },
    // 稀有
    { id: 'wall_belt',      rarity: 'rare',   type: 'wallpaper', weight: 7,  art: 'belt' },
    { id: 'wall_winter',    rarity: 'rare',   type: 'wallpaper', weight: 7,  art: 'buri' },
    { id: 'frame_red',      rarity: 'rare',   type: 'frame',     weight: 6,  art: 'red' },
    { id: 'frame_gold',     rarity: 'rare',   type: 'frame',     weight: 5,  art: 'gold' },
    // 超稀有
    { id: 'coupon_virtual', rarity: 'ultra',  type: 'coupon',    weight: 3,  art: 'coupon' },
    { id: 'title_master',   rarity: 'ultra',  type: 'title',     weight: 2,  art: 'otoro' },
  ];

  /* ---------- 远程取号演示 ---------- */
  const QUEUE = { prefix: 'A', minAhead: 2, maxAhead: 18, minutesPerGroup: 3 };

  /* ---------- 首页：推荐活动（演示数据） ----------
     文案在 i18n.js：campaign.<id>.title / .desc / .period
     art: 寿司造型；bg: 卡片底色 CSS 变量；priceFrom: “¥xx 起”（占位价格） */
  const CAMPAIGNS = [
    { id: 'winter',  art: 'buri',    plate: 'gold',   bg: '--nori',      priceFrom: 28 },
    { id: 'tuna',    art: 'otoro',   plate: 'black',  bg: '--brand-red', priceFrom: 20 },
    { id: 'lunch',   art: 'salmon',  plate: 'white',  bg: '--salmon',    priceFrom: 10 },
    { id: 'gunkan',  art: 'gunkan',  plate: 'silver', bg: '--soy',       priceFrom: 15 },
    { id: 'dessert', art: 'dessert', plate: 'silver', bg: '--mustard',   priceFrom: 15 },
  ];

  /* ---------- 首页：资讯（演示数据，日期为占位） ----------
     cat: menu 菜单 / notice 公告 / campaign 活动 / app 会员；文案 news.<id>.title / .body */
  const NEWS = [
    { id: 'n1', date: '2026-12-10', cat: 'campaign' },
    { id: 'n2', date: '2026-12-09', cat: 'notice' },
    { id: 'n3', date: '2026-12-08', cat: 'menu' },
    { id: 'n4', date: '2026-12-05', cat: 'app' },
    { id: 'n5', date: '2026-12-01', cat: 'menu' },
  ];

  /* ---------- 首页：示例门店（虚构，仅用于演示远程取号） ----------
     文案 store.<id>.name / .addr；waitBase 为基础等待组数（演示时会随机浮动） */
  const STORES = [
    { id: 's1', waitBase: 8 },
    { id: 's2', waitBase: 3 },
    { id: 's3', waitBase: 14 },
    { id: 's4', waitBase: 0 },
  ];

  /* ---------- 首页：今日售罄（演示） ---------- */
  const SOLDOUT = ['uni', 'otoro'];

  /* ---------- 首页：店内体验 ----------
     文案 feature.<id>.title / .body */
  const FEATURES = ['plates', 'express', 'tablet', 'cashless'];

  window.SUSHI_DATA = { CURRENCY, PLATES, DISHES, CONVEYOR_FEATURED, GAMES, LOTTERY, REWARDS, QUEUE, CAMPAIGNS, NEWS, STORES, SOLDOUT, FEATURES };
})();
