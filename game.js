/* BEANIES — stage 2: nonstop idle loop, drinks menu & recipes, research, blends, goals, daily tasks, events */
(() => {
'use strict';
const { DRINKS, ORIGINS, ROASTS, ROAST_COLORS, RESEARCH, GOALS, DAILY_POOL, EVENTS, FEATURE_NAMES } = window.BEANIES_DATA;

// ---------- constants ----------
const SAVE_KEY = 'beanies-save-v3';
const MAX_OFFLINE = 8 * 3600;      // real seconds counted while away
const OFFLINE_PACE = 0.5;          // the city runs at half pace while you're away
const SACK = 50, GREEN_CAP = 300;
const BASE_DEMAND = 0.18;          // customers per second before modifiers
const STAFF_COST = 1.2, ROAST_UPKEEP = 0.5; // Kč per second
const MAX_LVL = 10;
const FLAMES = {
  low:    { label: 'LOW',    time: 30, q: +0.5 },
  medium: { label: 'MEDIUM', time: 20, q: 0 },
  high:   { label: 'HIGH',   time: 12, q: -0.5 },
};
const ROAST_WORDS = ['Blonde', 'Light', 'Bright', 'Medium', 'Rich', 'Dark', 'Smoky'];

// map geometry (blocks 140, streets 40, pitch 180)
const MAP_W = 1640, MAP_H = 1100, P = 180, B = 140;
const blockX = i => 20 + P * i, blockY = j => 20 + P * j;
const CAFE = { x: 450, y: 450, door: [450, 540] };
const ROAST = { x: 1170, y: 630, door: [1170, 720] };
const ROUTE = [[450, 540], [900, 540], [900, 720], [1170, 720]];
const PLOTS = [[1, 1], [7, 1], [5, 4], [0, 3]];

// ---------- state ----------
function newState() {
  return {
    v: 3, money: 2500, feat: [], coach: [], t: 0, speed: 1,
    green: { house: 80 }, roasted: 0, roastedQ: 2.3, roastProg: 0, flame: 'medium',
    blend: { parts: { house: 100 }, roast: 4 },
    roasterLvl: 1, vanLvl: 1, cafeLvl: 1, autoBuy: true,
    van: { st: 'toRoastery', pos: 0, load: 0, q: 2.3, timer: 0, dir: 1 },
    cafe: {
      shelf: 16, q: 2.3, rep: 0.9, acc: 0,
      menu: { espresso: { on: true, price: 45 } },
    },
    research: { done: [], active: null },
    goal: 0,
    daily: null,
    event: null, nextEvent: 240,
    stats: { cups: 0, earned: 0, invested: 0, milk: 0, sacks: 0, batches: 0, researchDone: 0, sold: {} },
    tut: 0, lastActive: Date.now(), created: Date.now(),
  };
}
let S;
try { S = JSON.parse(localStorage.getItem(SAVE_KEY)); } catch (e) { S = null; }
if (!S || S.v !== 3) S = newState();
localStorage.removeItem('beanies-save-v1'); localStorage.removeItem('beanies-save-v2');

function save() {
  S.lastActive = Date.now();
  try { localStorage.setItem(SAVE_KEY, JSON.stringify(S)); } catch (e) {}
}

// ---------- derived values ----------
const has = id => S.research.done.includes(id);
const fxSum = key => RESEARCH.filter(r => has(r.id) && r.effect && r.effect[key]).reduce((a, r) => a + (r.effect[key] === true ? 1 : r.effect[key]), 0);
const drinkUnlocked = id => id === 'espresso' || id === 'americano' || RESEARCH.some(r => r.unlock && r.unlock.drink === id && has(r.id));
const originUnlocked = id => id === 'house' || id === 'cerrado' || RESEARCH.some(r => r.unlock && r.unlock.origin === id && has(r.id));
const roasterBatch = () => 8 + 4 * (S.roasterLvl - 1);
const roastCap     = () => 40 + 20 * (S.roasterLvl - 1);
const vanCap       = () => 12 + 8 * (S.vanLvl - 1);
const vanSpeed     = () => 110 + 15 * (S.vanLvl - 1);
const shelfCap     = () => 24 + 12 * (S.cafeLvl - 1);
const rentCost     = () => 1.0 + 0.5 * (S.cafeLvl - 1);
const costPerSec   = () => rentCost() + STAFF_COST + ROAST_UPKEEP;
const menuSlots    = () => 3 + (S.cafeLvl - 1) + fxSum('slots');
const menuCount    = () => Object.entries(S.cafe.menu).filter(([k, m]) => m.on && drinkUnlocked(k)).length;
const curEvent     = () => S.event ? EVENTS.find(e => e.id === S.event.id) : null;
const sackPrice    = o => Math.round(ORIGINS[o].price * SACK * (1 - fxSum('beanDiscount')) * ((curEvent() && curEvent().beanMod) || 1));
const companyValue = () => Math.max(0, S.money) + S.stats.invested * 0.5 + S.roasted * 5 + Object.values(S.green).reduce((a, b) => a + b, 0) * 3;
const costs = {
  roaster: () => Math.round(3000 * Math.pow(1.9, S.roasterLvl - 1) / 100) * 100,
  van:     () => Math.round(2500 * Math.pow(1.85, S.vanLvl - 1) / 100) * 100,
  cafe:    () => Math.round(5000 * Math.pow(2.0, S.cafeLvl - 1) / 100) * 100,
};
const G = { menuCount, companyValue };

function blendParts(b) {
  const tot = Object.values(b.parts).reduce((a, v) => a + v, 0) || 1;
  return Object.entries(b.parts).filter(([, v]) => v > 0).map(([o, v]) => [o, v / tot]);
}
function blendQuality(b, flame) {
  const skill = has('profiling');
  let q = 0;
  for (const [o, f] of blendParts(b)) {
    const O = ORIGINS[o], off = Math.abs(b.roast - O.ideal);
    q += f * (O.q - off * (skill ? 0.25 : 0.38) + (off === 0 ? (skill ? 0.45 : 0.25) : 0));
  }
  if (blendParts(b).length >= 2) q += 0.15;   // a balanced blend is a bit better than a single origin
  q += FLAMES[flame || S.flame].q;
  return Math.max(0.5, Math.min(5, q));
}
function blendName(b) {
  const p = blendParts(b).sort((a, c) => c[1] - a[1]);
  if (!p.length) return 'Empty';
  const flav = p.slice(0, 2).map(([o]) => ORIGINS[o].flavor);
  const word = ROAST_WORDS[b.roast];
  if (p.length === 1) return `${ORIGINS[p[0][0]].name} ${word}`;
  return `${word} ${flav.join(' & ')}${p.length === 3 ? ' Trio' : ''}`;
}
const serveQ = q => Math.min(5, q + fxSum('quality'));

// ---------- events (visual hooks; muted while simulating offline) ----------
let silent = false;
const fx = { sale() {}, lost() {}, delivered() {}, warn() {}, batch() {}, research() {}, event() {} };

// ---------- daily tasks ----------
const todayKey = () => { const d = new Date(); return `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`; };
function ensureDaily() {
  const k = todayKey();
  if (S.daily && S.daily.date === k) return;
  let h = 0; for (const c of k) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  const pool = DAILY_POOL.slice(), tasks = [];
  while (tasks.length < 3) {
    h = (h * 1103515245 + 12345) >>> 0;
    const t = pool.splice(h % pool.length, 1)[0];
    const n = t.n[(h >> 8) % t.n.length];
    tasks.push({ id: t.id, k: t.k, n, reward: t.reward, claimed: false });
  }
  S.daily = { date: k, tasks, base: { ...S.stats } };
}
const dailyProgress = t => Math.min(1, ((S.stats[t.k] || 0) - (S.daily.base[t.k] || 0)) / t.n);

// ---------- simulation ----------
function mixQ(aN, aQ, bN, bQ) { return (aN + bN) > 0 ? (aN * aQ + bN * bQ) / (aN + bN) : bQ; }
function buySack(o, auto) {
  const price = sackPrice(o), total = Object.values(S.green).reduce((a, b) => a + b, 0);
  if (S.money < price || total + SACK > GREEN_CAP) return false;
  S.money -= price; S.green[o] = (S.green[o] || 0) + SACK; S.stats.sacks++;
  if (!auto && !silent) toast(`BOUGHT A SACK OF ${ORIGINS[o].name.toUpperCase()} · ${fmt(price)} KČ`);
  return true;
}
function priceAttr(d, m) { return Math.min(2.5, Math.max(0.04, Math.pow(d.fair / m.price, 2.2))); }
function menuWeights() {
  const ev = curEvent(), out = [];
  for (const [id, m] of Object.entries(S.cafe.menu)) {
    if (!m.on || !drinkUnlocked(id)) continue;
    const d = DRINKS[id];
    out.push([id, d.pop * priceAttr(d, m) * (ev && ev.drink ? ev.drink(d) : 1)]);
  }
  return out;
}
function demandPerSec() {
  const ws = menuWeights(); if (!ws.length) return 0;
  const sumW = ws.reduce((a, [, w]) => a + w, 0);
  const sumPop = ws.reduce((a, [id]) => a + DRINKS[id].pop, 0);
  const priceF = Math.pow(Math.min(1.8, Math.max(0.1, sumW / sumPop)), 0.8);
  const variety = Math.min(1.7, 0.7 + 0.12 * ws.length);
  const q = serveQ(S.cafe.shelf > 0 ? S.cafe.q : S.roastedQ);
  const qf = 0.55 + 0.15 * q;
  const lvl = 1 + 0.35 * (S.cafeLvl - 1);
  const ev = curEvent();
  return BASE_DEMAND * lvl * variety * priceF * qf * S.cafe.rep * (1 + fxSum('demand')) * (ev ? ev.demand : 1);
}
function pickDrink() {
  const ws = menuWeights(); let r = Math.random() * ws.reduce((a, [, w]) => a + w, 0);
  for (const [id, w] of ws) { r -= w; if (r <= 0) return id; }
  return ws.length ? ws[ws.length - 1][0] : null;
}

function tick(dt) {
  S.t += dt;
  S.money -= costPerSec() * dt;

  // research
  const ra = S.research.active;
  if (ra && S.t >= ra.end) {
    S.research.done.push(ra.id); S.research.active = null; S.stats.researchDone++;
    const R = RESEARCH.find(r => r.id === ra.id);
    if (R.unlock && R.unlock.drink && !S.cafe.menu[R.unlock.drink]) S.cafe.menu[R.unlock.drink] = { on: menuCount() < menuSlots(), price: DRINKS[R.unlock.drink].fair };
    if (R.unlock && R.unlock.origin) S.green[R.unlock.origin] = S.green[R.unlock.origin] || 0;
    if (!silent) fx.research(R);
  }

  // events (only while actively playing)
  if (!silent && S.feat.includes('events')) {
    if (S.event && S.t >= S.event.end) { S.event = null; S.nextEvent = S.t + 240 + Math.random() * 300; }
    if (!S.event && S.t >= S.nextEvent) {
      const E = EVENTS[Math.floor(Math.random() * EVENTS.length)];
      S.event = { id: E.id, end: S.t + E.dur };
      if (E.critic) S.cafe.rep = Math.max(0.4, Math.min(1.4, S.cafe.rep + (serveQ(S.cafe.q) - 3) * 0.1));
      fx.event(E);
    }
  } else if (S.event && S.t >= S.event.end) S.event = null;

  // roastery
  const batch = roasterBatch(), F = FLAMES[S.flame], parts = blendParts(S.blend);
  if (S.autoBuy) for (const [o, f] of parts) if ((S.green[o] || 0) < batch * f * 2) buySack(o, true);
  const enough = parts.length && parts.every(([o, f]) => (S.green[o] || 0) >= batch * f - 1e-6);
  if (enough && S.roasted + batch <= roastCap()) {
    S.roastProg += dt / F.time;
    if (S.roastProg >= 1) {
      S.roastProg = 0;
      for (const [o, f] of parts) S.green[o] = Math.max(0, S.green[o] - batch * f);
      S.roastedQ = mixQ(S.roasted, S.roastedQ, batch, blendQuality(S.blend));
      S.roasted += batch; S.stats.batches++;
      if (!silent) fx.batch(batch);
    }
  } else if (!enough && !silent) fx.warn('green');

  // van
  const v = S.van, need = shelfCap() - S.cafe.shelf;
  switch (v.st) {
    case 'toRoastery':
      v.pos += vanSpeed() * dt; v.dir = 1;
      if (v.pos >= ROUTE_LEN) { v.pos = ROUTE_LEN; v.st = 'atRoastery'; v.timer = 0; }
      break;
    case 'atRoastery': {
      v.timer += dt;
      const want = Math.min(vanCap() - v.load, Math.max(0, need - v.load));
      if (v.timer > 1.5 && want > 0 && (S.roasted >= want || (S.roasted > 0 && v.timer > 8))) {
        const take = Math.min(want, S.roasted);
        v.q = mixQ(v.load, v.q, take, S.roastedQ); v.load += take; S.roasted -= take; v.st = 'toCafe';
      } else if (v.load > 0 && want <= 0 && v.timer > 1.5) v.st = 'toCafe';
      break;
    }
    case 'toCafe':
      v.pos -= vanSpeed() * dt; v.dir = -1;
      if (v.pos <= 0) { v.pos = 0; v.st = 'atCafe'; v.timer = 0; }
      break;
    case 'atCafe':
      v.timer += dt;
      if (v.timer > 1.5) {
        const put = Math.min(v.load, shelfCap() - S.cafe.shelf);
        if (put > 0) { S.cafe.q = mixQ(S.cafe.shelf, S.cafe.q, put, v.q); S.cafe.shelf += put; v.load -= put; if (!silent) fx.delivered(put); }
        if (v.load <= 0 || v.timer > 6) v.st = 'toRoastery';
      }
      break;
  }

  // café
  const c = S.cafe, ev = curEvent();
  const repTarget = Math.max(0.4, Math.min(1.4, 0.55 + 0.15 * serveQ(c.q) + fxSum('rep')));
  c.rep += (repTarget - c.rep) * Math.min(1, 0.004 * dt);
  c.acc += demandPerSec() * dt;
  let guard = 0;
  while (c.acc >= 1 && guard++ < 50) {
    c.acc -= 1;
    const id = pickDrink(); if (!id) break;
    const d = DRINKS[id], m = c.menu[id];
    if (c.shelf >= d.shots) {
      c.shelf -= d.shots;
      const extra = d.extra * (ev && ev.milkCost && d.tags.includes('milk') ? ev.milkCost : 1);
      S.money += m.price - extra;
      S.stats.cups++; S.stats.earned += m.price; S.stats.sold[id] = (S.stats.sold[id] || 0) + 1;
      if (d.tags.includes('milk')) S.stats.milk++;
      if (!silent) fx.sale(m.price, id);
    } else {
      c.rep = Math.max(0.4, c.rep - 0.01);
      if (!silent) { fx.lost(); fx.warn('shelf'); }
    }
  }
}

function catchUp(realSeconds) {
  realSeconds = Math.min(MAX_OFFLINE, Math.floor(realSeconds));
  if (realSeconds < 5) return null;
  const before = { money: S.money, cups: S.stats.cups, research: S.stats.researchDone };
  silent = true;
  const sim = Math.floor(realSeconds * OFFLINE_PACE);
  for (let i = 0; i < sim; i++) tick(1);
  silent = false;
  return { secs: realSeconds, money: S.money - before.money, cups: S.stats.cups - before.cups, research: S.stats.researchDone - before.research };
}

// ---------- route ----------
const SEGS = []; let ROUTE_LEN = 0;
for (let i = 0; i < ROUTE.length - 1; i++) {
  const [x1, y1] = ROUTE[i], [x2, y2] = ROUTE[i + 1], len = Math.hypot(x2 - x1, y2 - y1);
  SEGS.push({ x1, y1, x2, y2, len, start: ROUTE_LEN, ang: Math.atan2(y2 - y1, x2 - x1) * 180 / Math.PI });
  ROUTE_LEN += len;
}
function pointAt(d) {
  d = Math.max(0, Math.min(ROUTE_LEN, d));
  for (const s of SEGS) if (d <= s.start + s.len) { const t = (d - s.start) / s.len; return { x: s.x1 + (s.x2 - s.x1) * t, y: s.y1 + (s.y2 - s.y1) * t, ang: s.ang }; }
  const s = SEGS[SEGS.length - 1]; return { x: s.x2, y: s.y2, ang: s.ang };
}

// ---------- utils ----------
const $ = sel => document.querySelector(sel);
const NS = 'http://www.w3.org/2000/svg';
function el(tag, attrs = {}, parent) {
  const e = document.createElementNS(NS, tag);
  for (const k in attrs) e.setAttribute(k, attrs[k]);
  if (parent) parent.appendChild(e);
  return e;
}
const fmt = n => (n < 0 ? '−' : '') + Math.floor(Math.abs(n)).toLocaleString('en-US').replace(/,/g, ' ');
const fmtDur = s => { s = Math.max(0, Math.ceil(s)); return s >= 3600 ? `${Math.floor(s / 3600)}h ${Math.floor(s % 3600 / 60)}m` : s >= 60 ? `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}` : `${s}s`; };
const fmtAway = s => s >= 3600 ? `${Math.floor(s / 3600)} H ${Math.floor(s % 3600 / 60)} MIN` : `${Math.max(1, Math.floor(s / 60))} MIN`;
let seed = 7; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
const beanSVG = f => `<svg viewBox="0 0 18 22"><ellipse cx="9" cy="11" rx="7.5" ry="10" fill="${f >= 1 ? '#2b241f' : f > 0 ? '#8d7f6e' : '#d9ccb6'}"/><path d="M9 1.5 C5 7 13 15 9 20.5" stroke="#f6ecd9" stroke-width="1.6" fill="none"/></svg>`;
const beans = q => `<span class="beans">${[1, 2, 3, 4, 5].map(i => beanSVG(q >= i - 0.25 ? 1 : q >= i - 0.75 ? 0.5 : 0)).join('')}</span>`;

// ---------- canvas renderer ----------
// The static city is painted once into an offscreen bitmap; every frame we only draw that bitmap
// plus a handful of moving things. This keeps panning and animation smooth at 120 Hz.
const cv = $('#map'), ctx = cv.getContext('2d');
let DPR = 1, VW = innerWidth, VH = innerHeight;
function resizeCanvas() {
  DPR = Math.min(window.devicePixelRatio || 1, 3); VW = innerWidth; VH = innerHeight;
  cv.width = Math.round(VW * DPR); cv.height = Math.round(VH * DPR);
  cv.style.width = VW + 'px'; cv.style.height = VH + 'px';
}
resizeCanvas();
let staticMap = null; const STATIC_K = 2;   // bitmap pixels per map unit
function buildStaticMap() {
  const st = document.createElementNS(NS, 'svg');
  st.setAttribute('xmlns', NS);
  st.setAttribute('viewBox', `-200 -200 ${MAP_W + 400} ${MAP_H + 400}`);
  st.setAttribute('width', MAP_W + 400); st.setAttribute('height', MAP_H + 400);
  const defs = el('defs', {}, st);
  defs.innerHTML = `
    <radialGradient id="glow"><stop offset="0" stop-color="#ffd58a" stop-opacity=".5"/><stop offset=".45" stop-color="#ffcc77" stop-opacity=".16"/><stop offset="1" stop-color="#ffcc77" stop-opacity="0"/></radialGradient>
    <radialGradient id="bigglow"><stop offset="0" stop-color="#ffc56b" stop-opacity=".32"/><stop offset="1" stop-color="#ffc56b" stop-opacity="0"/></radialGradient>
    <filter id="blur"><feGaussianBlur stdDeviation="8"/></filter>
    <pattern id="water" width="160" height="40" patternUnits="userSpaceOnUse"><path d="M0 20 Q40 14 80 20 T160 20" stroke="#ffffff0d" stroke-width="2" fill="none"/></pattern>`;
  el('rect', { x: -200, y: -200, width: MAP_W + 400, height: MAP_H + 400, fill: '#2f2823' }, st);
  const riverD = 'M-200,1010 C200,930 520,1060 860,1000 S1400,930 1840,1040';
  el('path', { d: riverD, stroke: '#241e1a', 'stroke-width': 170, fill: 'none' }, st);
  el('path', { d: riverD, stroke: 'url(#water)', 'stroke-width': 160, fill: 'none' }, st);
  const txt = (t, x, y, a) => { const n = el('text', Object.assign({ x, y, 'font-family': 'Menlo, monospace', 'font-size': 15, 'letter-spacing': 2, fill: '#d9c9ae' }, a || {}), st); n.textContent = t; return n; };
  txt('SVRATKA', 1320, 1000, { 'font-style': 'italic', opacity: .5 });
  for (const bx of [540, 1260]) for (const off of [-14, 14]) {
    el('line', { x1: bx + off, y1: 880, x2: bx + off, y2: 1100, stroke: '#d9a95b', 'stroke-width': 3, opacity: .8 }, st);
    el('circle', { cx: bx + off, cy: 880, r: 5, fill: '#f3d9a0' }, st);
  }
  const lamps = el('g', {}, st), blocks = el('g', {}, st);
  const isPark = (i, j) => j === 0 && (i === 3 || i === 4);
  const isPlot = (i, j) => PLOTS.some(([a, b]) => a === i && b === j);
  for (let j = 0; j < 5; j++) for (let i = 0; i < 9; i++) {
    if (isPark(i, j)) continue;
    const x = blockX(i), y = blockY(j), g = el('g', {}, blocks);
    const type = isPlot(i, j) ? 2 : Math.floor(rnd() * 4);
    const base = rnd() < .5 ? '#5a5149' : '#544b44';
    const shadow = (bx, by, w, h) => el('rect', { x: bx + 4, y: by + 8, width: w, height: h, rx: 12, fill: '#0000004d' }, g);
    if (type === 3) {
      const n = 2 + Math.floor(rnd() * 2), w = (B - (n - 1) * 10) / n;
      for (let k = 0; k < n; k++) { shadow(x + k * (w + 10), y, w, B); el('rect', { x: x + k * (w + 10), y, width: w, height: B, rx: 10, fill: base }, g); el('rect', { x: x + k * (w + 10) + w * .45, y: y + 6, width: w * .2, height: B - 12, fill: '#00000014' }, g); }
    } else {
      shadow(x, y, B, B);
      el('rect', { x, y, width: B, height: B, rx: 12, fill: base }, g);
      if (type === 0) {
        el('path', { d: `M${x + 8},${y + 8} L${x + B - 8},${y + B - 8} M${x + B - 8},${y + 8} L${x + 8},${y + B - 8}`, stroke: '#00000022', 'stroke-width': 2 }, g);
        el('path', { d: `M${x + 8},${y + 8} L${x + B / 2},${y + B / 2} L${x + B - 8},${y + 8}Z`, fill: '#ffffff08' }, g);
      } else if (type === 1) {
        for (let k = 1; k < 7; k++) el('rect', { x: x + k * B / 7 - 2, y: y + 6, width: 4, height: B - 12, fill: '#00000018' }, g);
      } else if (!isPlot(i, j)) el('rect', { x: x + 10, y: y + 10, width: B - 20, height: B - 20, rx: 6, fill: '#ffffff07', stroke: '#00000020' }, g);
    }
    for (let k = 0; k < 2; k++) if (rnd() < .65) {
      const side = Math.floor(rnd() * 4), t = 20 + rnd() * (B - 40);
      const [lx, ly, w, h] = side === 0 ? [x + t, y - 2, 14, 4] : side === 1 ? [x + B - 2, y + t, 4, 14] : side === 2 ? [x + t, y + B - 2, 14, 4] : [x - 2, y + t, 4, 14];
      el('rect', { x: lx, y: ly, width: w, height: h, rx: 2, fill: '#f5d98f' }, g);
      el('circle', { cx: lx + w / 2, cy: ly + h / 2, r: 46, fill: 'url(#glow)' }, lamps);
    }
  }
  for (let j = 0; j < 5; j++) for (let i = 0; i < 9; i++) if (rnd() < .35) {
    const cx = 180 + P * i, cy = 180 + P * j;
    el('circle', { cx, cy, r: 60, fill: 'url(#glow)' }, lamps);
    el('circle', { cx: cx + 14, cy: cy - 14, r: 3, fill: '#f3d9a0' }, lamps);
  }
  const park = el('g', {}, st);
  el('rect', { x: blockX(3), y: blockY(0) - 60, width: 2 * P - 40, height: B + 60, rx: 40, fill: '#3f6e35' }, park);
  for (let k = 0; k < 22; k++) el('circle', { cx: blockX(3) + 20 + rnd() * 280, cy: blockY(0) - 30 + rnd() * 150, r: 9 + rnd() * 14, fill: rnd() < .5 ? '#4d8340' : '#386130' }, park);
  txt('LUŽÁNKY', blockX(3) + 160, blockY(0) + B - 12, { 'text-anchor': 'middle', opacity: .7 });
  [['VEVEŘÍ', 250, 640], ['ZÁBRDOVICE', 1180, 880], ['KRÁLOVO POLE', 330, 120], ['STARÉ BRNO', 160, 1070], ['ŽIDENICE', 1350, 140]]
    .forEach(([t, x, y]) => txt(t, x, y, { 'font-family': 'Avenir Next, Futura, sans-serif', 'font-size': 34, 'letter-spacing': 17, fill: '#ffffff12', 'font-weight': 600 }));
  const routeD = `M${CAFE.x},${CAFE.y} L${ROUTE.map(p => p.join(',')).join(' L')} L${ROAST.x},${ROAST.y}`;
  el('path', { d: routeD, stroke: '#ffcf86', 'stroke-width': 34, fill: 'none', opacity: .28, filter: 'url(#blur)', 'stroke-linejoin': 'round' }, st);
  el('path', { d: routeD, stroke: '#e8c690', 'stroke-width': 16, fill: 'none', 'stroke-linejoin': 'round', 'stroke-linecap': 'round' }, st);
  el('circle', { cx: CAFE.x, cy: CAFE.y, r: 120, fill: 'url(#bigglow)' }, st);
  el('circle', { cx: ROAST.x, cy: ROAST.y, r: 140, fill: 'url(#bigglow)' }, st);
  el('rect', { x: ROAST.x - 58, y: ROAST.y - 32, width: 124, height: 96, rx: 10, fill: '#0000004d' }, st);
  el('circle', { cx: CAFE.x + 4, cy: CAFE.y + 8, r: 52, fill: '#0000004d' }, st);
  // plots (dashed "for sale" circles)
  for (const [i, j] of PLOTS) {
    const cx = blockX(i) + B / 2, cy = blockY(j) + B / 2;
    el('circle', { cx, cy, r: 40, fill: 'none', stroke: '#cbbda6', 'stroke-width': 4, 'stroke-dasharray': '14 12', opacity: .75 }, st);
    el('path', { d: `M${cx - 10},${cy} h20 M${cx},${cy - 10} v20`, stroke: '#cbbda6', 'stroke-width': 4, 'stroke-linecap': 'round', opacity: .6 }, st);
  }
  const url = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(new XMLSerializer().serializeToString(st));
  const img = new Image();
  img.onload = () => {
    const c = document.createElement('canvas');
    c.width = (MAP_W + 400) * STATIC_K; c.height = (MAP_H + 400) * STATIC_K;
    c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
    staticMap = c;
  };
  img.src = url;
}
buildStaticMap();

// ---------- camera (pan & pinch) ----------
const cam = { x: 0, y: 0, w: MAP_W, h: MAP_H };
function fitCamera() {
  const ar = VW / VH;
  let w = 1250, h = w / ar;
  if (h < 760) { h = 760; w = h * ar; }
  if (ar < 1) { w = 860; h = w / ar; }
  cam.w = w; cam.h = h;
  cam.x = (CAFE.x + ROAST.x) / 2 - w / 2;
  cam.y = (CAFE.y + ROAST.y) / 2 - h / 2 + 20;
  clampCam();
}
function clampCam() {
  const ar = VW / VH;
  cam.w = Math.min(Math.max(cam.w, 420), MAP_W * 1.25); cam.h = cam.w / ar;
  const maxH = ar < 1 ? MAP_H * 2 : MAP_H * 1.4;
  if (cam.h > maxH) { cam.h = maxH; cam.w = cam.h * ar; }
  const m = 140;
  if (cam.w > MAP_W + 2 * m) cam.x = MAP_W / 2 - cam.w / 2;
  else cam.x = Math.min(Math.max(cam.x, -m), MAP_W + m - cam.w);
  if (cam.h > MAP_H + 2 * m + 60) cam.y = ar < 1 ? MAP_H + 90 - cam.h : MAP_H / 2 - cam.h / 2;
  else cam.y = Math.min(Math.max(cam.y, -m - 60), MAP_H + m - cam.h);
}
const toWorld = (cx, cy) => ({ x: cam.x + cx / VW * cam.w, y: cam.y + cy / VH * cam.h });
const toScreen = (x, y) => ({ x: (x - cam.x) / cam.w * VW, y: (y - cam.y) / cam.h * VH, k: VW / cam.w });
const ptrs = new Map(); let dragged = false, pinch0 = null, downAt = null, vel = { x: 0, y: 0 }, lastMove = 0;
cv.addEventListener('pointerdown', e => {
  ptrs.set(e.pointerId, { x: e.clientX, y: e.clientY });
  vel = { x: 0, y: 0 };
  if (ptrs.size === 1) { dragged = false; downAt = { x: e.clientX, y: e.clientY }; }
  if (ptrs.size === 2) { const [a, b] = [...ptrs.values()]; pinch0 = { d: Math.hypot(a.x - b.x, a.y - b.y), w: cam.w, mid: toWorld((a.x + b.x) / 2, (a.y + b.y) / 2) }; dragged = true; }
});
cv.addEventListener('pointermove', e => {
  if (!ptrs.has(e.pointerId)) return;
  const prev = ptrs.get(e.pointerId), cur = { x: e.clientX, y: e.clientY };
  ptrs.set(e.pointerId, cur);
  if (ptrs.size === 1) {
    if (downAt && Math.hypot(cur.x - downAt.x, cur.y - downAt.y) > 8) dragged = true;
    if (dragged) {
      const dx = (cur.x - prev.x) / VW * cam.w, dy = (cur.y - prev.y) / VH * cam.h;
      cam.x -= dx; cam.y -= dy; clampCam();
      const now = performance.now(), dtm = Math.max(1, now - lastMove); lastMove = now;
      vel = { x: dx / dtm * 16, y: dy / dtm * 16 };
    }
  } else if (ptrs.size === 2 && pinch0) {
    const [a, b] = [...ptrs.values()], d = Math.hypot(a.x - b.x, a.y - b.y);
    const mx = (a.x + b.x) / 2, my = (a.y + b.y) / 2;
    cam.w = pinch0.w * pinch0.d / d; cam.h = cam.w * VH / VW;
    cam.x = pinch0.mid.x - mx / VW * cam.w; cam.y = pinch0.mid.y - my / VH * cam.h;
    clampCam();
  }
});
const ptrUp = e => {
  ptrs.delete(e.pointerId);
  if (ptrs.size < 2) pinch0 = null;
  if (performance.now() - lastMove > 80) vel = { x: 0, y: 0 };
  if (e.type === 'pointerup' && !dragged && ptrs.size === 0) mapTap(e.clientX, e.clientY);
};
cv.addEventListener('pointerup', ptrUp); cv.addEventListener('pointercancel', ptrUp);
cv.addEventListener('wheel', e => {
  e.preventDefault();
  const p = toWorld(e.clientX, e.clientY), k = Math.exp(e.deltaY * 0.0015);
  cam.w *= k; cam.h = cam.w * VH / VW;
  cam.x = p.x - e.clientX / VW * cam.w; cam.y = p.y - e.clientY / VH * cam.h;
  clampCam();
}, { passive: false });
function mapTap(sx, sy) {
  const p = toWorld(sx, sy);
  if (Math.hypot(p.x - CAFE.x, p.y - CAFE.y) < 75) return openPanel('cafe');
  if (Math.abs(p.x - ROAST.x - 20) < 100 && Math.abs(p.y - ROAST.y) < 100) return openPanel('roastery');
  for (const [i, j] of PLOTS) if (p.x > blockX(i) && p.x < blockX(i) + B && p.y > blockY(j) && p.y < blockY(j) + B) return toast('MORE CAFÉS ARRIVE WITH THE NETWORK UPDATE');
  closePanel();
}
addEventListener('resize', () => { const cx = cam.x + cam.w / 2, cy = cam.y + cam.h / 2; resizeCanvas(); cam.h = cam.w * VH / VW; cam.x = cx - cam.w / 2; cam.y = cy - cam.h / 2; clampCam(); });

// ---------- visual effects ----------
const walkers = [], floaters = [], puffs = [];
function spawnWalker(lost) {
  if (walkers.length > 30) return;
  const side = Math.random() < .5 ? -1 : 1, dist = 80 + Math.random() * 200;
  const path = lost
    ? [[CAFE.door[0] + side * 30, CAFE.door[1] + 12], [CAFE.door[0] + side * dist, CAFE.door[1] + 12]]
    : [[CAFE.door[0] + side * dist, CAFE.door[1] + 12], [CAFE.door[0] + side * 8, CAFE.door[1] + 12], [CAFE.door[0] + side * 8, CAFE.y + 50]];
  walkers.push({ path, i: 0, t: 0, speed: 60 + Math.random() * 30, lost, x: path[0][0], y: path[0][1] });
}
function floatText(x, y, txt, color) { if (floaters.length < 12) floaters.push({ x, y, txt, color, t: 0 }); }
function puff(x, y, color, size) { if (puffs.length < 40) puffs.push({ x, y, color, size, t: 0, vx: (Math.random() - .5) * 10 }); }
let lastSaleFloat = 0;
const warnCool = { shelf: 0, green: 0 };
fx.sale = price => {
  spawnWalker(false);
  const now = performance.now();
  if (now - lastSaleFloat > 500) { floatText(CAFE.x, CAFE.y - 62, `+${price}`, '#e8c690'); lastSaleFloat = now; }
};
fx.lost = () => spawnWalker(true);
fx.delivered = n => floatText(CAFE.x - 60, CAFE.y + 80, `+${n} ☕`, '#f6ecd9');
fx.batch = n => { floatText(ROAST.x, ROAST.y - 92, `+${n}`, '#f6ecd9'); for (let k = 0; k < 5; k++) puff(ROAST.x + (Math.random() - .5) * 40, ROAST.y - 70, '#d9c3a0', 8 + Math.random() * 8); };
fx.research = R => { toast(`RESEARCH DONE · ${R.name.toUpperCase()}`); refreshPanel(); };
fx.event = E => toast(`${E.icon} ${E.name.toUpperCase()} · ${E.desc.toUpperCase()}`);
fx.warn = kind => {
  if (S.tut < TUT_STEPS.length) return;
  const now = Date.now();
  if (now - warnCool[kind] < 45000) return;
  warnCool[kind] = now;
  if (kind === 'shelf') toast('VEVEŘÍ CAFÉ RAN OUT OF COFFEE · CUSTOMERS ARE LEAVING', true);
  if (kind === 'green') toast(S.autoBuy ? 'NOT ENOUGH MONEY FOR GREEN BEANS · THE ROASTER IS IDLE' : 'THE ROASTER IS OUT OF GREEN BEANS · BUY A SACK', true);
};

// ---------- toast ----------
let toastTimer = null; const toastQ = [];
function toast(msg, warn) { if (toastQ.length > 4) toastQ.shift(); toastQ.push({ msg, warn }); if (!toastTimer) nextToast(); }
function nextToast() {
  const t = $('#toast'), item = toastQ.shift();
  if (!item) { t.classList.add('hidden'); toastTimer = null; return; }
  t.textContent = item.msg; t.classList.toggle('warn', !!item.warn); t.classList.remove('hidden');
  toastTimer = setTimeout(() => { t.classList.add('hidden'); toastTimer = setTimeout(nextToast, 400); }, 3800);
}

// ---------- panels ----------
const panel = $('#panel');
let panelKind = null, panelTab = null, panelUpdate = null;
function closePanel() { panel.classList.add('hidden'); panelKind = null; panelUpdate = null; }
function refreshPanel() { if (panelKind) openPanel(panelKind, panelTab, true); }
function openPanel(kind, tab, keepScroll) {
  const scroll = keepScroll ? panel.scrollTop : 0;
  panelKind = kind; panelTab = tab || { cafe: 'overview', roastery: 'roast', research: 'all', goals: 'goals' }[kind];
  if (kind !== 'roastery' || panelTab !== 'blend') draft = null;
  const Bd = BUILD[kind];
  panel.innerHTML = Bd.html();
  panel.classList.remove('hidden');
  panel.querySelector('.p-close').onclick = closePanel;
  panel.querySelectorAll('[data-tab]').forEach(b => b.onclick = () => openPanel(kind, b.dataset.tab));
  panelUpdate = Bd.bind() || null;
  if (panelUpdate) panelUpdate();
  panel.scrollTop = scroll;
}
const head = (icon, title, sub) => `<div class="p-head"><div class="p-icon">${icon}</div><div class="p-title"><h2>${title}</h2><div data-k="sub">${sub}</div></div><button class="p-close" aria-label="Close">×</button></div>`;
const tabs = list => `<div class="tabs">${list.map(([k, n]) => `<button data-tab="${k}" class="${panelTab === k ? 'on' : ''}">${n}</button>`).join('')}</div>`;
const upg = (key, name) => `<div class="upg"><div><b>${name}</b><span data-k="${key}-desc"></span></div><button class="btn" data-up="${key}"><span data-k="${key}-cost"></span></button></div>`;
const setK = (k, v) => { const n = panel.querySelector(`[data-k="${k}"]`); if (n && n.innerHTML !== String(v)) n.innerHTML = v; };
const barK = (k, f) => { const n = panel.querySelector(`[data-k="${k}"]`); if (n) n.style.width = Math.max(0, Math.min(100, f * 100)) + '%'; };
const cafeIcon = `<svg viewBox="0 0 52 52" width="52"><circle cx="26" cy="26" r="24" fill="#3a312a" stroke="#d9a95b" stroke-width="3"/><path d="M15 21h18v8a9 9 0 0 1-18 0z" fill="#f6ecd9"/></svg>`;
const roastIcon = `<svg viewBox="0 0 52 52" width="52"><circle cx="26" cy="26" r="24" fill="#a35b27"/><circle cx="26" cy="26" r="15" fill="#f6ecd9"/><ellipse cx="26" cy="26" rx="5" ry="7" fill="#2b241f"/></svg>`;

const BUILD = {};
// --- café ---
BUILD.cafe = {
  html: () => head(cafeIcon, 'VEVEŘÍ CAFÉ', 'VEVEŘÍ · OPEN NONSTOP') + (feat('menu') ? tabs([['overview', 'OVERVIEW'], ['menu', 'MENU']]) : '') + (panelTab === 'menu' && feat('menu') ? `
    <div class="sec"><div class="lbl"><span>Drinks on the menu</span><span data-k="slots"></span></div>
      <div data-k="drinks">${drinkRows()}</div>
      <div class="hint">More drinks on the menu bring more customers. Customers compare your price with the fair price — the bar under each drink shows how attractive it is right now. Unlock new drinks in Research.</div></div>`
  : `${feat('menu') ? '' : `
    <div class="sec" data-k="priceBox"><div class="lbl"><span>Espresso price</span><span>fair ${DRINKS.espresso.fair} Kč</span></div>
      <div class="row"><div class="bar" style="flex:1;height:8px"><i data-k="attr-espresso"></i></div>
      <div class="row" style="gap:6px"><button class="btn ghost" data-pb="-">−</button><span data-k="price-espresso" style="min-width:62px;text-align:center;font-size:16px">${S.cafe.menu.espresso.price} Kč</span><button class="btn ghost" data-pb="+">+</button></div></div></div>`}
    <div class="sec two">
      <div><div class="lbl">Coffee on shelf</div><div class="big" data-k="shelf"></div><div class="bar"><i data-k="shelfBar"></i></div></div>
      <div><div class="lbl">Quality</div><div data-k="q"></div><div class="hint" data-k="qhint"></div></div></div>
    <div class="sec two">
      <div><div class="lbl">Reputation</div><div class="big" data-k="rep"></div><div class="bar g"><i data-k="repBar"></i></div></div>
      <div><div class="lbl">Customers</div><div class="big" data-k="cpm"></div><div class="hint">per minute</div></div></div>
    <div class="sec"><div class="lbl"><span>Best sellers</span></div><div data-k="best"></div></div>
    <div class="sec"><div class="lbl"><span>Per minute</span></div>
      <div class="row"><span>Running costs</span><span data-k="costs"></span></div>
      <div class="hint">Rent, staff and roastery upkeep are paid continuously.</div></div>
    ${feat('upgrades') ? `<div class="sec"><div class="lbl">Upgrades</div>${upg('cafe', 'Bigger café')}</div>` : ''}`),
  bind() {
    if (panelTab === 'menu' && feat('menu')) {
      bindDrinks();
      return () => { setK('slots', `${menuCount()} / ${menuSlots()}`); updateDrinkBars(); };
    }
    bindUpgrades();
    panel.querySelectorAll('[data-pb]').forEach(b => b.onclick = () => {
      const m = S.cafe.menu.espresso; m.price = Math.max(20, Math.min(250, m.price + (b.dataset.pb === '+' ? 5 : -5)));
      setK('price-espresso', `${m.price} Kč`); updateDrinkBars();
    });
    return () => {
      const c = S.cafe;
      updateDrinkBars();
      setK('shelf', `${Math.floor(c.shelf)}<small style="font-size:16px;opacity:.6"> / ${shelfCap()}</small>`);
      barK('shelfBar', c.shelf / shelfCap());
      const sb = panel.querySelector('[data-k=shelfBar]'); if (sb) sb.parentElement.classList.toggle('r', c.shelf < 4);
      setK('q', beans(serveQ(c.q)));
      setK('qhint', `${serveQ(c.q).toFixed(1)} of 5 · set by your blend`);
      setK('rep', Math.min(100, Math.round(c.rep / 1.17 * 100)) + '%');
      barK('repBar', c.rep / 1.17);
      setK('cpm', (demandPerSec() * 60).toFixed(1));
      const best = Object.entries(S.stats.sold).sort((a, b) => b[1] - a[1]).slice(0, 3);
      setK('best', best.length ? best.map(([id, n]) => `<div class="row" style="padding:3px 0"><span>${DRINKS[id].name}</span><span>${fmt(n)}×</span></div>`).join('') : '<div class="hint">Nothing sold yet.</div>');
      setK('costs', `−${fmt(costPerSec() * 60)} Kč`);
      upgUpdate('cafe', `Level ${S.cafeLvl} · shelf ${shelfCap()} · +35% customers · +1 menu slot`);
    };
  },
};
function drinkRows() {
  return Object.keys(DRINKS).filter(drinkUnlocked).map(id => {
    const d = DRINKS[id], m = S.cafe.menu[id] || (S.cafe.menu[id] = { on: false, price: d.fair });
    return `<div class="drink ${m.on ? '' : 'off'}" data-drink="${id}">
      <button class="chk ${m.on ? 'on' : ''}" data-act="toggle" aria-label="On menu"></button>
      <div><b>${d.name}</b><small>${d.shots ? d.shots + (d.shots > 1 ? ' shots' : ' shot') : 'no coffee'} · costs ${d.extra} Kč · fair ${d.fair} Kč</small>
        <div class="bar" style="height:5px;margin-top:6px"><i data-k="attr-${id}"></i></div></div>
      <div class="pr"><button data-act="minus">−</button><span data-k="price-${id}">${m.price} Kč</span><button data-act="plus">+</button></div></div>`;
  }).join('');
}
function bindDrinks() {
  panel.querySelectorAll('[data-drink]').forEach(row => {
    const id = row.dataset.drink, m = S.cafe.menu[id];
    row.querySelector('[data-act=toggle]').onclick = () => {
      if (!m.on && menuCount() >= menuSlots()) { toast('THE MENU IS FULL · UPGRADE THE CAFÉ OR RESEARCH A BIGGER MENU BOARD', true); return; }
      if (m.on && menuCount() <= 1) { toast('KEEP AT LEAST ONE DRINK ON THE MENU', true); return; }
      m.on = !m.on; refreshPanel();
    };
    row.querySelector('[data-act=minus]').onclick = () => { m.price = Math.max(20, m.price - 5); setK(`price-${id}`, `${m.price} Kč`); updateDrinkBars(); };
    row.querySelector('[data-act=plus]').onclick = () => { m.price = Math.min(250, m.price + 5); setK(`price-${id}`, `${m.price} Kč`); updateDrinkBars(); };
  });
}
function updateDrinkBars() {
  for (const id of Object.keys(DRINKS)) {
    const m = S.cafe.menu[id]; if (!m || !drinkUnlocked(id)) continue;
    const a = priceAttr(DRINKS[id], m);
    barK(`attr-${id}`, a / 2);
    const n = panel.querySelector(`[data-k="attr-${id}"]`);
    if (n) n.style.background = a < 0.5 ? '#c96a4a' : a < 0.9 ? '#d9a95b' : '#4c8a3f';
  }
}

// --- roastery ---
BUILD.roastery = {
  html: () => head(roastIcon, 'ROASTERY', 'ZÁBRDOVICE · <span data-k="status"></span>') + ((feat('blend') || feat('upgrades')) ? tabs([['roast', 'ROASTING'], ...(feat('blend') ? [['blend', 'BLEND']] : []), ...(feat('upgrades') ? [['upgrades', 'UPGRADES']] : [])]) : '') + (
    panelTab === 'blend' ? blendHTML() : panelTab === 'upgrades' ? `
    <div class="sec"><div class="lbl">Upgrades</div>${upg('roaster', 'Bigger roaster')}${upg('van', 'Faster van')}</div>
    <div class="sec"><div class="lbl"><span>Delivery van</span><span data-k="vanState"></span></div><div class="hint" data-k="vanInfo"></div></div>` : `
    <div class="sec"><div class="lbl"><span>Now roasting</span><span data-k="batchInfo"></span></div>
      <div class="preview" style="margin-top:0"><div><b data-k="blendName"></b><small style="font-size:11px;color:#6b6157;letter-spacing:.1em" data-k="blendSub"></small></div><div data-k="blendQ"></div></div>
      <div class="bar" style="margin-top:12px"><i data-k="progBar"></i></div></div>
    ${feat('flame') ? `<div class="sec"><div class="lbl"><span>Flame</span><span data-k="flameInfo"></span></div>
      <div class="seg">${Object.entries(FLAMES).map(([k, f]) => `<button data-flame="${k}">${f.label}</button>`).join('')}</div>
      <div class="hint">Low flame: slower, +0.5 quality. High flame: faster, −0.5 quality.</div></div>` : ''}
    <div class="sec"><div class="lbl"><span>Green beans</span><span data-k="greenTot"></span></div><div data-k="stock"></div>
      <div class="row" data-k="autoBox" style="margin-top:8px"><span style="font-size:11px;letter-spacing:.16em;color:#6b6157">AUTO-BUY GREEN BEANS</span><button class="toggle" data-k="auto"></button></div></div>
    <div class="sec two">
      <div><div class="lbl">Roasted, waiting</div><div class="big" data-k="roasted"></div><div class="bar"><i data-k="roastBar"></i></div></div>
      <div><div class="lbl">Roasted quality</div><div data-k="rq"></div></div></div>`),
  bind() {
    if (panelTab === 'blend') return bindBlend();
    if (panelTab === 'upgrades') {
      bindUpgrades();
      return () => {
        roastStatus();
        const st = { toRoastery: 'DRIVING TO ROASTERY', atRoastery: 'LOADING', toCafe: 'DELIVERING', atCafe: 'UNLOADING' }[S.van.st];
        setK('vanState', st);
        setK('vanInfo', `Carries ${vanCap()} portions · carrying ${S.van.load} now · speed ${vanSpeed()}`);
        upgUpdate('roaster', `Level ${S.roasterLvl} · ${roasterBatch()} per batch · stores ${roastCap()}`);
        upgUpdate('van', `Level ${S.vanLvl} · carries ${vanCap()} · faster each level`);
      };
    }
    panel.querySelectorAll('[data-flame]').forEach(b => b.onclick = () => { S.flame = b.dataset.flame; panelUpdate(); });
    panel.querySelector('[data-k=auto]').onclick = () => { S.autoBuy = !S.autoBuy; panelUpdate(); };
    let stockSig = '';
    return () => {
      roastStatus();
      const F = FLAMES[S.flame], batch = roasterBatch();
      panel.querySelectorAll('[data-flame]').forEach(b => b.classList.toggle('on', b.dataset.flame === S.flame));
      setK('flameInfo', `${batch} every ${F.time}s`);
      setK('batchInfo', `${Math.round(S.roastProg * 100)}%`);
      barK('progBar', S.roastProg);
      setK('blendName', blendName(S.blend).toUpperCase());
      setK('blendSub', blendParts(S.blend).map(([o, f]) => `${ORIGINS[o].name} ${Math.round(f * 100)}%`).join(' · ') + ' · ' + ROASTS[S.blend.roast]);
      setK('blendQ', beans(blendQuality(S.blend)));
      const tot = Object.values(S.green).reduce((a, b) => a + b, 0);
      setK('greenTot', `${Math.floor(tot)} / ${GREEN_CAP}`);
      const ids = Object.keys(ORIGINS).filter(o => originUnlocked(o) && (S.green[o] > 0 || blendParts(S.blend).some(p => p[0] === o)));
      const sig = ids.map(o => Math.floor(S.green[o] || 0) + ':' + sackPrice(o) + ':' + (S.money >= sackPrice(o))).join();
      if (sig !== stockSig) {
        stockSig = sig;
        setK('stock', ids.map(o => `<div class="stock"><i style="background:${ORIGINS[o].color}"></i><div><b style="font-size:12.5px;letter-spacing:.1em">${ORIGINS[o].name.toUpperCase()}</b> <small style="color:#6b6157">${Math.floor(S.green[o] || 0)} portions</small></div><span></span><button class="btn" data-buy="${o}" ${S.money < sackPrice(o) ? 'disabled' : ''}>+50 · ${fmt(sackPrice(o))} Kč</button></div>`).join(''));
        panel.querySelectorAll('[data-buy]').forEach(b => b.onclick = () => {
          const total = Object.values(S.green).reduce((a, x) => a + x, 0);
          if (!buySack(b.dataset.buy, false)) toast(total + SACK > GREEN_CAP ? 'THE STOREROOM IS FULL' : 'NOT ENOUGH MONEY', true);
          stockSig = ''; panelUpdate();
        });
      }
      panel.querySelector('[data-k=auto]').classList.toggle('on', S.autoBuy);
      setK('roasted', `${Math.floor(S.roasted)}<small style="font-size:16px;opacity:.6"> / ${roastCap()}</small>`);
      barK('roastBar', S.roasted / roastCap());
      setK('rq', beans(S.roastedQ));
    };
  },
};
function roastStatus() {
  const batch = roasterBatch(), parts = blendParts(S.blend);
  const enough = parts.every(([o, f]) => (S.green[o] || 0) >= batch * f - 1e-6);
  setK('status', !enough ? 'NO GREEN BEANS' : S.roasted + batch > roastCap() ? 'STORE FULL' : 'ROASTING');
}
let draft = null;
function blendHTML() {
  if (!draft) draft = JSON.parse(JSON.stringify(S.blend));
  const canBlend = has('blending');
  const ids = Object.keys(ORIGINS).filter(originUnlocked);
  return `<div class="sec"><div class="lbl"><span>${canBlend ? 'Origins · up to 3' : 'Origin'}</span><span data-k="sum"></span></div>
    ${ids.map(o => { const O = ORIGINS[o]; return `<div class="origin" data-o="${o}"><i style="background:${O.color}"></i>
      <div><b>${O.name.toUpperCase()}</b><small>${O.country} · ${O.flavor} · best ${ROASTS[O.ideal].toLowerCase()} · ${O.q}★ · ${O.price} Kč</small>
      ${canBlend ? `<input type="range" min="0" max="100" step="5" value="${draft.parts[o] || 0}">` : ''}</div>
      ${canBlend ? `<span data-k="pct-${o}"></span>` : `<button class="chk ${draft.parts[o] ? 'on' : ''}" data-pick="${o}"></button>`}</div>`; }).join('')}
    ${canBlend ? '' : '<div class="hint">Research <b>Blending</b> to mix up to 3 origins.</div>'}</div>
    <div class="sec"><div class="lbl"><span>Roast level</span><span data-k="roastName"></span></div>
      <div class="roastbar">${ROAST_COLORS.map((c, i) => `<button data-roast="${i}" style="background:${c}" aria-label="${ROASTS[i]}"></button>`).join('')}</div>
      <div class="hint">Each origin tastes best at its own roast. Far from it, quality drops.</div></div>
    <div class="sec"><div class="preview"><div><b data-k="dName"></b><small style="font-size:11px;color:#6b6157;letter-spacing:.1em" data-k="dCost"></small></div><div data-k="dQ"></div></div>
      <button class="btn" style="width:100%;margin-top:12px;padding:15px" data-k="apply">Roast this blend</button></div>`;
}
function bindBlend() {
  const canBlend = has('blending');
  panel.querySelectorAll('[data-o] input').forEach(inp => inp.oninput = () => {
    const o = inp.closest('[data-o]').dataset.o; const v = +inp.value;
    const others = Object.entries(draft.parts).filter(([k, x]) => k !== o && x > 0).length;
    if (v > 0 && !(draft.parts[o] > 0) && others >= 3) { inp.value = 0; toast('A BLEND CAN HAVE AT MOST 3 ORIGINS', true); return; }
    draft.parts[o] = v; panelUpdate();
  });
  panel.querySelectorAll('[data-pick]').forEach(b => b.onclick = () => { draft.parts = { [b.dataset.pick]: 100 }; openPanel('roastery', 'blend', true); });
  panel.querySelectorAll('[data-roast]').forEach(b => b.onclick = () => { draft.roast = +b.dataset.roast; panelUpdate(); });
  panel.querySelector('[data-k=apply]').onclick = () => {
    if (!blendParts(draft).length) { toast('ADD AT LEAST ONE ORIGIN', true); return; }
    const clean = { parts: {}, roast: draft.roast };
    for (const [o, f] of blendParts(draft)) { clean.parts[o] = Math.round(f * 100); if (S.green[o] === undefined) S.green[o] = 0; }
    S.blend = clean; S.roastProg = 0; draft = null;
    toast(`NOW ROASTING · ${blendName(S.blend).toUpperCase()}`); save(); openPanel('roastery', 'roast');
  };
  return () => {
    roastStatus();
    const parts = blendParts(draft);
    if (canBlend) {
      setK('sum', parts.length ? `${parts.length} origin${parts.length > 1 ? 's' : ''}` : 'empty');
      for (const o of Object.keys(ORIGINS).filter(originUnlocked)) { const f = parts.find(p => p[0] === o); setK(`pct-${o}`, f ? Math.round(f[1] * 100) + '%' : '—'); }
    }
    panel.querySelectorAll('[data-roast]').forEach(b => b.classList.toggle('on', +b.dataset.roast === draft.roast));
    setK('roastName', ROASTS[draft.roast]);
    setK('dName', blendName(draft).toUpperCase());
    const cost = parts.reduce((a, [o, f]) => a + f * ORIGINS[o].price, 0) * (1 - fxSum('beanDiscount'));
    setK('dCost', `${cost.toFixed(1)} Kč per portion · ${FLAMES[S.flame].label.toLowerCase()} flame`);
    setK('dQ', beans(blendQuality(draft)));
  };
}

// --- research ---
const rState = r => has(r.id) ? 'done' : S.research.active && S.research.active.id === r.id ? 'active' : (r.req || []).every(has) ? 'open' : 'locked';
BUILD.research = {
  html: () => {
    const cats = [['all', 'ALL'], ['Menu', 'MENU'], ['Café', 'CAFÉ'], ['Roast', 'ROAST'], ['Origin', 'BEANS']];
    const order = { active: 0, open: 1, locked: 2, done: 3 };
    const list = RESEARCH.filter(r => panelTab === 'all' || r.cat === panelTab).sort((a, b) => order[rState(a)] - order[rState(b)] || a.cost - b.cost);
    return head(`<svg viewBox="0 0 52 52" width="52"><circle cx="26" cy="26" r="24" fill="#2b241f"/><path d="M22 14h8M23 14v9l-7 12a2 2 0 0 0 2 3h16a2 2 0 0 0 2-3l-7-12v-9" stroke="#d9a95b" stroke-width="2.5" fill="none"/></svg>`, 'RESEARCH', '<span data-k="rsub"></span>')
      + tabs(cats) + `<div class="sec">${list.map(r => {
        const st = rState(r);
        const req = (r.req || []).filter(x => !has(x)).map(x => RESEARCH.find(y => y.id === x).name).join(', ');
        return `<div class="rs ${st}" data-r="${r.id}"><div><span class="cat">${r.cat}</span><b>${r.name}</b><small>${r.desc}${st === 'locked' ? `<br>Needs: ${req}` : ''}</small>
          ${st === 'active' ? '<div class="bar" style="margin-top:8px"><i data-k="rprog"></i></div>' : ''}</div>
          <div>${st === 'done' ? '<span style="font-size:11px;letter-spacing:.16em">DONE ✓</span>' : st === 'active' ? '<span data-k="rleft" style="font-variant-numeric:tabular-nums"></span>' : `<button class="btn" data-start="${r.id}" ${st === 'locked' ? 'disabled' : ''}>${fmt(r.cost)} Kč<small>${fmtDur(r.time)}</small></button>`}</div></div>`;
      }).join('')}</div><div class="sec"><div class="hint">One project at a time. Research keeps going while you're away (at half pace).</div></div>`;
  },
  bind() {
    panel.querySelectorAll('[data-start]').forEach(b => b.onclick = () => {
      const r = RESEARCH.find(x => x.id === b.dataset.start);
      if (S.research.active) { toast('THE LAB IS BUSY · ONE PROJECT AT A TIME', true); return; }
      if (S.money < r.cost) { toast('NOT ENOUGH MONEY', true); return; }
      S.money -= r.cost; S.stats.invested += r.cost;
      S.research.active = { id: r.id, end: S.t + r.time, start: S.t };
      toast(`RESEARCH STARTED · ${r.name.toUpperCase()}`); save(); refreshPanel();
    });
    return () => {
      const a = S.research.active;
      setK('rsub', a ? 'WORKING ON ' + RESEARCH.find(r => r.id === a.id).name.toUpperCase() : `${S.research.done.length} / ${RESEARCH.length} DONE · LAB IS FREE`);
      if (a) { barK('rprog', (S.t - a.start) / (a.end - a.start)); setK('rleft', fmtDur((a.end - S.t) / Math.max(1, S.speed))); }
      panel.querySelectorAll('[data-start]').forEach(b => { const r = RESEARCH.find(x => x.id === b.dataset.start); if (rState(r) === 'open') b.disabled = !!a || S.money < r.cost; });
    };
  },
};

// --- goals ---
BUILD.goals = {
  html: () => {
    ensureDaily();
    const g = GOALS[S.goal];
    return head(`<svg viewBox="0 0 52 52" width="52"><circle cx="26" cy="26" r="24" fill="#2b241f"/><circle cx="26" cy="26" r="13" fill="none" stroke="#d9a95b" stroke-width="3"/><circle cx="26" cy="26" r="5" fill="#d9a95b"/></svg>`, 'GOALS', `${S.goal} / ${GOALS.length} COMPLETED`)
      + `<div class="sec"><div class="lbl">Main goal</div>${g ? `<div class="goal"><b>${g.text}</b><div class="bar g"><i data-k="gbar"></i></div>
        <div class="row"><span style="font-size:12px;color:#6b6157">Reward ${fmt(g.reward)} Kč</span><button class="btn" data-k="gclaim">Claim</button></div></div>` : '<div class="hint">All goals done — the next update brings more.</div>'}</div>
      ${feat('daily') ? `<div class="sec"><div class="lbl"><span>Today</span><span data-k="reset"></span></div>
        ${S.daily.tasks.map((t, i) => { const Pd = DAILY_POOL.find(p => p.id === t.id); return `<div class="goal"><b>${Pd.text(t.n)}</b><div class="bar"><i data-k="d${i}"></i></div>
          <div class="row"><span style="font-size:12px;color:#6b6157" data-k="dt${i}"></span><button class="btn" data-daily="${i}">${t.claimed ? 'Claimed ✓' : 'Claim ' + fmt(t.reward) + ' Kč'}</button></div></div>`; }).join('')}
        <div class="hint">Daily tasks reset at midnight.</div></div>` : `<div class="sec"><div class="hint">Each goal unlocks something new. Next: <b>${GOALS[S.goal] && GOALS[S.goal].unlock ? GOALS[S.goal].unlock.map(f => FEATURE_NAMES[f]).join(' & ') : 'a reward'}</b>.</div></div>`}`;
  },
  bind() {
    const gc = panel.querySelector('[data-k=gclaim]');
    if (gc) gc.onclick = () => {
      const g = GOALS[S.goal]; if (!g || g.p(S, G) < 1) return;
      S.money += g.reward; S.goal++; toast(`GOAL COMPLETE · +${fmt(g.reward)} KČ`);
      if (g.unlock) {
        for (const f of g.unlock) {
          if (!S.feat.includes(f)) S.feat.push(f);
          if (FEATURE_COACH[f]) S.coach.push({ f, i: 0 });
          toast(`UNLOCKED · ${FEATURE_NAMES[f].toUpperCase()}`);
        }
        if (g.unlock.includes('menu')) S.cafe.menu.americano = { on: true, price: DRINKS.americano.fair };
        save(); closePanel(); return;
      }
      save(); refreshPanel();
    };
    panel.querySelectorAll('[data-daily]').forEach(b => b.onclick = () => {
      const t = S.daily.tasks[+b.dataset.daily];
      if (t.claimed || dailyProgress(t) < 1) return;
      t.claimed = true; S.money += t.reward; toast(`DAILY TASK DONE · +${fmt(t.reward)} KČ`); save(); refreshPanel();
    });
    return () => {
      const g = GOALS[S.goal];
      if (g) { const p = Math.min(1, g.p(S, G)); barK('gbar', p); panel.querySelector('[data-k=gclaim]').disabled = p < 1; }
      if (feat('daily')) S.daily.tasks.forEach((t, i) => {
        const p = dailyProgress(t); barK(`d${i}`, p);
        setK(`dt${i}`, `${Math.floor(Math.max(0, p) * 100)}%`);
        const b = panel.querySelector(`[data-daily="${i}"]`); if (b) b.disabled = t.claimed || p < 1;
      });
      const now = new Date(), mid = new Date(now); mid.setHours(24, 0, 0, 0);
      if (feat('daily')) setK('reset', 'resets in ' + fmtDur((mid - now) / 1000));
    };
  },
};

function bindUpgrades() {
  panel.querySelectorAll('[data-up]').forEach(b => b.onclick = () => {
    const k = b.dataset.up, lvlKey = k + 'Lvl', cost = costs[k]();
    if (S[lvlKey] >= MAX_LVL || S.money < cost) return;
    S.money -= cost; S.stats.invested += cost; S[lvlKey]++;
    toast(`${k === 'cafe' ? 'CAFÉ' : k === 'van' ? 'VAN' : 'ROASTER'} UPGRADED TO LEVEL ${S[lvlKey]}`);
    save(); panelUpdate();
  });
}
function upgUpdate(k, desc) {
  const max = S[k + 'Lvl'] >= MAX_LVL, cost = costs[k]();
  setK(`${k}-desc`, desc);
  setK(`${k}-cost`, max ? 'MAX' : `${fmt(cost)} Kč`);
  const b = panel.querySelector(`[data-up=${k}]`); if (b) b.disabled = max || S.money < cost;
}

// ---------- modal ----------
const modal = $('#modal');
function showModal(html, bind) { modal.innerHTML = `<div class="card">${html}</div>`; modal.classList.remove('hidden'); if (bind) bind(modal); }
function hideModal() { modal.classList.add('hidden'); }
function welcomeBack(r) {
  showModal(`<h2>WELCOME BACK</h2><p>You were away for ${fmtAway(r.secs)}. Your café kept brewing at half pace.</p>
    <div class="stats"><div><b>${fmt(r.cups)}</b><span>Cups sold</span></div><div><b>${r.money >= 0 ? '+' : ''}${fmt(r.money)}</b><span>Kč net</span></div></div>
    ${r.research ? '<p style="font-size:13px">Research finished while you were gone.</p>' : ''}
    ${r.secs >= MAX_OFFLINE ? '<p style="font-size:12px">Away time is counted up to 8 hours.</p>' : ''}
    <button class="btn" data-ok>Collect</button>`, m => { m.querySelector('[data-ok]').onclick = hideModal; });
}
function menu() {
  showModal(`<div class="logo">BEANIES</div><p>Stage 2 of 7 · menu, research, blends</p>
    <div class="stats"><div><b>${fmt(companyValue())}</b><span>Company value Kč</span></div><div><b>${fmt(S.stats.cups)}</b><span>Cups all time</span></div></div>
    <p style="font-size:12px">Leaderboard with friends arrives with accounts.</p>
    <button class="btn" data-ok>Resume</button>
    <button class="btn ghost" data-reset>Start over</button>`, m => {
    m.querySelector('[data-ok]').onclick = hideModal;
    const r = m.querySelector('[data-reset]'); let armed = false;
    r.onclick = () => {
      if (!armed) { armed = true; r.textContent = 'Tap again to erase everything'; r.style.background = '#c96a4a'; r.style.color = '#fff'; return; }
      S = newState(); save(); location.reload();
    };
  });
}
$('#menu-btn').onclick = menu;
$('#goals-btn').onclick = () => panelKind === 'goals' ? closePanel() : openPanel('goals');
$('#research-btn').onclick = () => panelKind === 'research' ? closePanel() : openPanel('research');
$('#event').onclick = () => { const E = curEvent(); if (E) toast(`${E.icon} ${E.name.toUpperCase()} · ${E.desc.toUpperCase()}`); };
modal.addEventListener('click', e => { if (e.target === modal) hideModal(); });
document.querySelectorAll('[data-speed]').forEach(b => b.onclick = () => { S.speed = +b.dataset.speed; updateSpeedUI(); });
function updateSpeedUI() { document.querySelectorAll('[data-speed]').forEach(b => b.classList.toggle('on', +b.dataset.speed === S.speed)); }

// ---------- coach: arrows + spotlight tutorial ----------
const feat = f => S.feat.includes(f);
const TUT_STEPS = [
  { target: 'cafe',               text: 'This is your café. Tap it.',                                   done: () => panelKind === 'cafe' },
  { target: '[data-k="priceBox"]', text: 'Customers pay this for an espresso. Near the fair price, more of them come.', ok: true, need: 'cafe' },
  { target: '.p-close',           text: 'Close the café.',                                              done: () => !panelKind },
  { target: 'roastery',           text: 'Your roastery turns green beans into coffee. Tap it.',         done: () => panelKind === 'roastery' },
  { target: '[data-k="autoBox"]', text: 'Auto-buy orders green beans for you. Leave it on.',            ok: true, need: 'roastery' },
  { target: '.p-close',           text: 'Close the roastery.',                                          done: () => !panelKind },
  { target: 'van',                text: 'The van brings fresh coffee to your café by itself.',          ok: true },
  { target: '#goals-btn',         text: 'Goals unlock new parts of the game. Tap Goals.',              done: () => panelKind === 'goals' },
  { target: '.goal',              text: 'Sell 20 cups, then come back and claim your reward.',          ok: true, need: 'goals' },
];
const FEATURE_COACH = {
  menu: [
    { target: 'cafe', text: 'New: the drinks menu. Tap your café.', done: () => panelKind === 'cafe' },
    { target: '[data-tab="menu"]', text: 'Open the MENU tab.', done: () => panelKind === 'cafe' && panelTab === 'menu', need: 'cafe' },
    { target: '[data-drink="americano"]', text: 'Americano is on the menu now. Tick drinks on or off and set their prices.', ok: true, need: 'cafe' },
  ],
  upgrades: [
    { target: 'cafe', text: 'Upgrades unlocked. Tap your café.', done: () => panelKind === 'cafe' },
    { target: '[data-up]', text: 'A bigger café brings more customers. The roastery has its own upgrades.', ok: true, need: 'cafe' },
  ],
  research: [
    { target: '#research-btn', text: 'The research lab is open. Tap it.', done: () => panelKind === 'research' },
    { target: '[data-start="cappuccino"]', text: 'Start with Cappuccino. Customers love it.', ok: true, need: 'research' },
  ],
  flame: [
    { target: 'roastery', text: 'New: flame control. Tap the roastery.', done: () => panelKind === 'roastery' },
    { target: '.seg', text: 'Low flame is slower but tastier. High flame is faster but worse.', ok: true, need: 'roastery' },
  ],
  daily: [
    { target: '#goals-btn', text: 'Daily tasks unlocked. You get three new ones every day in Goals.', ok: true },
  ],
  blend: [
    { target: 'roastery', text: 'New: pick your beans and roast level. Tap the roastery.', done: () => panelKind === 'roastery' },
    { target: '[data-tab="blend"]', text: 'Open the BLEND tab.', done: () => panelKind === 'roastery' && panelTab === 'blend', need: 'roastery' },
    { target: '.roastbar', text: 'Every bean has its best roast level. Try Cerrado and press Roast this blend.', ok: true, need: 'roastery' },
  ],
};
const coachEl = $('#coach'), spotEl = coachEl.querySelector('.spot'), bubbleEl = coachEl.querySelector('.bubble'), arrowEl = coachEl.querySelector('.arrow');
const bubbleText = bubbleEl.querySelector('p'), bubbleBtn = bubbleEl.querySelector('button');
function currentStep() {
  if (S.tut < TUT_STEPS.length) return TUT_STEPS[S.tut];
  const c = S.coach[0]; if (!c) return null;
  const steps = FEATURE_COACH[c.f]; if (!steps || c.i >= steps.length) { S.coach.shift(); return currentStep(); }
  return steps[c.i];
}
function advanceStep() {
  if (S.tut < TUT_STEPS.length) S.tut++;
  else if (S.coach[0]) S.coach[0].i++;
  save();
}
bubbleBtn.onclick = () => advanceStep();
function targetRect(t) {
  const k = VW / cam.w;
  if (t === 'cafe') { const p = toScreen(CAFE.x, CAFE.y); return { x: p.x - 62 * k, y: p.y - 62 * k, w: 124 * k, h: 124 * k, round: true }; }
  if (t === 'roastery') { const p = toScreen(ROAST.x, ROAST.y); return { x: p.x - 80 * k, y: p.y - 90 * k, w: 160 * k, h: 180 * k }; }
  if (t === 'van') { const v = pointAt(S.van.pos), p = toScreen(v.x, v.y); return { x: p.x - 34 * k, y: p.y - 34 * k, w: 68 * k, h: 68 * k, round: true }; }
  const n = document.querySelector(t);
  if (!n || n.offsetParent === null) return null;
  const r = n.getBoundingClientRect(); if (!r.width) return null;
  return { x: r.left - 6, y: r.top - 6, w: r.width + 12, h: r.height + 12 };
}
let coachSig = '';
function renderCoach() {
  let step = currentStep();
  if (!step || !modal.classList.contains('hidden')) { coachEl.classList.add('hidden'); return; }
  if (step.done && step.done()) { advanceStep(); step = currentStep(); if (!step) { coachEl.classList.add('hidden'); return; } }
  let target = step.target, text = step.text, ok = !!step.ok;
  if (step.need && panelKind !== step.need) {   // the needed panel was closed: guide back to it
    target = step.need === 'goals' ? '#goals-btn' : step.need === 'research' ? '#research-btn' : step.need;
    text = `Tap the ${step.need === 'cafe' ? 'café' : step.need} to continue.`; ok = false;
  }
  if (!step.need && step.done && panelKind && !['.p-close', '[data-tab="menu"]', '[data-tab="blend"]'].includes(target) && !String(target).startsWith('#')) {
    // a map target is hidden behind an open panel → first close it
    if (VW < 900 || VH > VW) { target = '.p-close'; text = 'Close this panel first.'; ok = false; }
  }
  const r = targetRect(target);
  coachEl.classList.remove('hidden');
  const sig = text + ok;
  if (sig !== coachSig) { coachSig = sig; bubbleText.textContent = text; bubbleBtn.classList.toggle('hidden', !ok); }
  if (!r) { spotEl.style.opacity = 0; arrowEl.style.opacity = 0; bubbleEl.style.left = (VW / 2 - 150) + 'px'; bubbleEl.style.top = (VH / 2 - 40) + 'px'; return; }
  spotEl.style.opacity = 1; arrowEl.style.opacity = 1;
  spotEl.style.transform = `translate(${r.x}px, ${r.y}px)`; spotEl.style.width = r.w + 'px'; spotEl.style.height = r.h + 'px';
  spotEl.style.borderRadius = r.round ? '50%' : '14px';
  const bw = Math.min(300, VW - 24), bh = bubbleEl.offsetHeight || 80;
  const below = r.y + r.h + bh + 40 < VH;
  const cx = r.x + r.w / 2;
  const bx = Math.max(12, Math.min(VW - bw - 12, cx - bw / 2));
  const by = below ? r.y + r.h + 30 : Math.max(10, r.y - bh - 30);
  bubbleEl.style.width = bw + 'px'; bubbleEl.style.left = bx + 'px'; bubbleEl.style.top = by + 'px';
  const bob = Math.sin(performance.now() / 180) * 5;
  arrowEl.style.transform = `translate(${cx - 12}px, ${below ? r.y + r.h + 4 + bob : r.y - 26 - bob}px) rotate(${below ? 0 : 180}deg)`;
}

// ---------- render ----------
const cache = {};
function put(key, node, attr, val) { if (cache[key] !== val) { cache[key] = val; if (attr === 'text') node.textContent = val; else node.setAttribute(attr, val); } }
const moneyEl = $('#money'), valueEl = $('#value'), eventEl = $('#event');
const goalsBtn = $('#goals-btn'), resBtn = $('#research-btn'), speedPill = $('.pill.speed');
const goalsBadge = $('#goals-btn .badge'), resBadge = $('#research-btn .badge'), resRing = $('#research-btn .ring circle');
let uiT = 1;
function rrect(x, y, w, h, r) { ctx.beginPath(); ctx.roundRect ? ctx.roundRect(x, y, w, h, r) : ctx.rect(x, y, w, h); }
function circle(x, y, r, fill, stroke, lw) { ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); if (fill) { ctx.fillStyle = fill; ctx.fill(); } if (stroke) { ctx.strokeStyle = stroke; ctx.lineWidth = lw || 1; ctx.stroke(); } }
function arc(x, y, r, f, color, lw) { if (f <= 0) return; ctx.beginPath(); ctx.arc(x, y, r, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * Math.min(1, f)); ctx.strokeStyle = color; ctx.lineWidth = lw; ctx.lineCap = 'round'; ctx.stroke(); ctx.lineCap = 'butt'; }

function renderHUD(dt) {
  put('money', moneyEl, 'text', fmt(S.money));
  uiT += dt;
  if (uiT < 0.5) return;
  uiT = 0;
  put('value', valueEl, 'text', `VALUE ${fmt(companyValue())} KČ`);
  ensureDaily();
  goalsBtn.classList.toggle('hidden', S.tut < 7);
  resBtn.classList.toggle('hidden', !feat('research'));
  speedPill.classList.toggle('hidden', !feat('speed'));
  const claim = (GOALS[S.goal] && GOALS[S.goal].p(S, G) >= 1) || (feat('daily') && S.daily.tasks.some(t => !t.claimed && dailyProgress(t) >= 1));
  goalsBadge.classList.toggle('hidden', !claim);
  resBadge.classList.toggle('hidden', !!S.research.active);
  const a = S.research.active;
  put('ring', resRing, 'stroke-dasharray', a ? `${(170 * (S.t - a.start) / (a.end - a.start)).toFixed(1)} 200` : '0 200');
  const E = curEvent();
  eventEl.classList.toggle('hidden', !E);
  if (E) put('event', eventEl, 'text', `${E.icon} ${E.name.toUpperCase()} · ${fmtDur((S.event.end - S.t) / Math.max(1, S.speed))}`);
}

function renderMap(dt, lag) {
  // inertia after a flick
  if (ptrs.size === 0 && (Math.abs(vel.x) > 0.05 || Math.abs(vel.y) > 0.05)) {
    cam.x -= vel.x * dt * 60; cam.y -= vel.y * dt * 60; clampCam();
    vel.x *= Math.pow(0.004, dt); vel.y *= Math.pow(0.004, dt);
  }
  const s = VW / cam.w;
  ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
  ctx.fillStyle = '#2f2823'; ctx.fillRect(0, 0, VW, VH);
  ctx.setTransform(DPR * s, 0, 0, DPR * s, -cam.x * DPR * s, -cam.y * DPR * s);
  if (staticMap) ctx.drawImage(staticMap, -200, -200, MAP_W + 400, MAP_H + 400);

  // café
  const shelfF = S.cafe.shelf / shelfCap();
  circle(CAFE.x, CAFE.y, 52, '#f6ecd9');
  circle(CAFE.x, CAFE.y, 47, null, '#8e2f22', 3);
  circle(CAFE.x, CAFE.y, 41, null, '#e2d6c1', 7);
  arc(CAFE.x, CAFE.y, 41, shelfF, S.cafe.shelf < 4 ? '#c96a4a' : '#d9a95b', 7);
  circle(CAFE.x, CAFE.y, 36, '#3a312a');
  ctx.fillStyle = '#f6ecd9';
  ctx.beginPath(); ctx.moveTo(CAFE.x - 13, CAFE.y - 6); ctx.lineTo(CAFE.x + 9, CAFE.y - 6); ctx.lineTo(CAFE.x + 9, CAFE.y + 4); ctx.arc(CAFE.x - 2, CAFE.y + 4, 11, 0, Math.PI); ctx.closePath(); ctx.fill();
  ctx.beginPath(); ctx.arc(CAFE.x + 9, CAFE.y + 3, 5, -Math.PI / 2, Math.PI / 2); ctx.strokeStyle = '#f6ecd9'; ctx.lineWidth = 3; ctx.stroke();
  ctx.font = '15px Menlo, monospace'; ctx.fillStyle = '#d9c9ae'; ctx.textAlign = 'left';
  ctx.fillText('V E V E Ř Í   C A F É', CAFE.x + 70, CAFE.y + 6);
  if (S.cafe.shelf < 1 && Math.sin(performance.now() / 200) > 0) { circle(CAFE.x + 40, CAFE.y - 40, 13, '#c96a4a'); ctx.fillStyle = '#fff'; ctx.font = 'bold 18px sans-serif'; ctx.textAlign = 'center'; ctx.fillText('!', CAFE.x + 40, CAFE.y - 34); }

  // roastery machine
  const R = ROAST;
  ctx.fillStyle = '#3b322b'; rrect(R.x - 62, R.y - 40, 124, 96, 10); ctx.fill();
  ctx.fillStyle = '#a35b27'; rrect(R.x - 62, R.y - 52, 124, 84, 10); ctx.fill();
  ctx.fillStyle = '#7d4520'; ctx.fillRect(R.x - 62, R.y + 18, 124, 14);
  for (const [dx, inner] of [[-32, '#3a312a'], [32, '#e2a95a']]) { circle(R.x + dx, R.y - 56, 21, '#2f2823'); circle(R.x + dx, R.y - 56, 16, '#f6ecd9'); circle(R.x + dx, R.y - 56, 10, inner); }
  circle(R.x, R.y - 8, 22, '#f6ecd9'); circle(R.x, R.y - 8, 19, null, '#d8ccb6', 5);
  const batch = roasterBatch(), parts = blendParts(S.blend);
  const roasting = parts.every(([o, f]) => (S.green[o] || 0) >= batch * f - 1e-6) && S.roasted + batch <= roastCap();
  const prog = Math.min(1, S.roastProg + (roasting && S.speed ? lag / FLAMES[S.flame].time : 0));
  arc(R.x, R.y - 8, 19, prog, '#2b241f', 5);
  ctx.fillStyle = '#2b241f'; ctx.beginPath(); ctx.ellipse(R.x, R.y - 8, 6, 8.5, 0, 0, Math.PI * 2); ctx.fill();
  const bags = Math.min(8, Math.ceil(S.roasted / Math.max(1, roastCap() / 8)));
  for (let k = 0; k < bags; k++) { ctx.fillStyle = '#d9a95b'; rrect(R.x - 58 + (k % 4) * 30, R.y + 64 + Math.floor(k / 4) * 22, 24, 18, 4); ctx.fill(); ctx.strokeStyle = '#7d4520'; ctx.lineWidth = 1.5; ctx.stroke(); }
  const gs = Math.min(5, Math.ceil(Object.values(S.green).reduce((a, b) => a + b, 0) / 60));
  for (let k = 0; k < gs; k++) { ctx.fillStyle = '#7b8a5a'; rrect(R.x + 72, R.y - 30 + k * 22, 30, 18, 6); ctx.fill(); ctx.strokeStyle = '#4f5a38'; ctx.lineWidth = 1.5; ctx.stroke(); }
  ctx.font = '15px Menlo, monospace'; ctx.fillStyle = '#d9c9ae'; ctx.textAlign = 'left';
  ctx.fillText('R O A S T E R Y', R.x + 112, R.y - 40);

  // smoke & steam
  if (S.speed > 0 && roasting && Math.random() < dt * 3) puff(R.x + (Math.random() - .5) * 20, R.y - 75, '#c8b08c', 6 + Math.random() * 6);
  if (S.cafe.shelf > 0 && Math.random() < dt * 1.5) puff(CAFE.x + (Math.random() - .5) * 10, CAFE.y - 22, '#f6ecd9', 3 + Math.random() * 3);
  for (let k = puffs.length - 1; k >= 0; k--) {
    const q = puffs[k]; q.t += dt;
    if (q.t > 1.8) { puffs.splice(k, 1); continue; }
    ctx.globalAlpha = Math.max(0, .45 * (1 - q.t / 1.8));
    circle(q.x + q.vx * q.t, q.y - q.t * 30, q.size * (1 + q.t), q.color);
  }
  ctx.globalAlpha = 1;

  // walkers
  for (let k = walkers.length - 1; k >= 0; k--) {
    const w = walkers[k], a = w.path[w.i], b = w.path[w.i + 1];
    w.t += dt * w.speed * Math.max(1, S.speed) / Math.hypot(b[0] - a[0], b[1] - a[1]);
    if (w.t >= 1) { w.i++; w.t = 0; if (w.i >= w.path.length - 1) { walkers.splice(k, 1); continue; } }
    const c1 = w.path[w.i], c2 = w.path[w.i + 1];
    circle(c1[0] + (c2[0] - c1[0]) * w.t, c1[1] + (c2[1] - c1[1]) * w.t, 5, w.lost ? '#c96a4a' : '#f6ecd9');
  }

  // van (interpolated between simulation steps → smooth motion)
  const v = S.van;
  let pos = v.pos;
  if (S.speed && v.st === 'toRoastery') pos = Math.min(ROUTE_LEN, pos + vanSpeed() * lag);
  if (S.speed && v.st === 'toCafe') pos = Math.max(0, pos - vanSpeed() * lag);
  const p = pointAt(pos), ang = (v.dir > 0 ? p.ang : p.ang + 180) * Math.PI / 180;
  ctx.save(); ctx.translate(p.x, p.y); ctx.rotate(ang);
  ctx.fillStyle = '#ffe2a01f'; ctx.beginPath(); ctx.moveTo(20, -8); ctx.lineTo(70, -26); ctx.lineTo(70, 26); ctx.lineTo(20, 8); ctx.fill();
  ctx.fillStyle = '#00000055'; ctx.beginPath(); ctx.ellipse(2, 5, 22, 10, 0, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = '#f6ecd9'; rrect(-20, -10, 40, 20, 5); ctx.fill();
  ctx.fillStyle = '#e2d3b8'; rrect(6, -10, 14, 20, 4); ctx.fill();
  ctx.fillStyle = '#3a312a'; rrect(12, -8, 5, 16, 2); ctx.fill();
  ctx.fillStyle = '#8e2f22'; rrect(-16, -3, 18, 6, 2); ctx.fill();
  ctx.restore();
  if (v.load > 0) { ctx.font = '13px Menlo, monospace'; ctx.fillStyle = '#f6ecd9'; ctx.textAlign = 'center'; ctx.fillText(String(v.load), p.x, p.y - 20); }

  // floating numbers
  ctx.font = '600 18px Menlo, monospace'; ctx.textAlign = 'center';
  for (let k = floaters.length - 1; k >= 0; k--) {
    const f = floaters[k]; f.t += dt;
    if (f.t > 1.3) { floaters.splice(k, 1); continue; }
    ctx.globalAlpha = Math.max(0, 1 - f.t / 1.3); ctx.fillStyle = f.color; ctx.fillText(f.txt, f.x, f.y - f.t * 40);
  }
  ctx.globalAlpha = 1;
}

// ---------- main loop ----------
let last = performance.now(), acc = 0, saveT = 0, panelT = 0;
function frame(now) {
  const dt = Math.min(0.25, (now - last) / 1000); last = now;
  if (S.speed > 0) { acc += dt * S.speed; while (acc >= 0.1) { tick(0.1); acc -= 0.1; } }
  renderMap(dt, S.speed ? acc : 0); renderHUD(dt); renderCoach();
  panelT += dt; if (panelUpdate && panelT > 0.3) { panelT = 0; panelUpdate(); }
  saveT += dt; if (saveT > 5) { saveT = 0; save(); }
  S.lastActive = Date.now();
  requestAnimationFrame(frame);
}
let hiddenAt = null;
document.addEventListener('visibilitychange', () => {
  if (document.hidden) { hiddenAt = Date.now(); save(); }
  else {
    const away = (Date.now() - (hiddenAt || S.lastActive)) / 1000; hiddenAt = null;
    const r = catchUp(away); last = performance.now();
    if (r && r.secs >= 60) welcomeBack(r);
  }
});
addEventListener('pagehide', save);

// ---------- boot ----------
fitCamera(); updateSpeedUI(); ensureDaily();
const r0 = catchUp((Date.now() - (S.lastActive || Date.now())) / 1000);
if (r0 && r0.secs >= 60) welcomeBack(r0);
save();
requestAnimationFrame(frame);
if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});

// debug hook for automated tests
window.__beanies = { get S() { return S; }, tick, demandPerSec, catchUp };
})();
