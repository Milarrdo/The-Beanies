/* BEANIES — stage 1: core loop (map of Brno, one café, one roastery, delivery van, idle economy, saving) */
(() => {
'use strict';

// ---------- constants ----------
const SAVE_KEY = 'beanies-save-v1';
const DAY = 120;                 // game seconds per day
const OPEN_H = 6, CLOSE_H = 22;  // café hours
const MAX_OFFLINE = 8 * 3600;    // seconds
const OFFLINE_PACE = 0.5;        // share of real time simulated while away
const SACK = 50, SACK_PRICE = 250, GREEN_CAP = 200;
const MONTHS = ['JANUARY','FEBRUARY','MARCH','APRIL','MAY','JUNE','JULY','AUGUST','SEPTEMBER','OCTOBER','NOVEMBER','DECEMBER'];
const FLAMES = {
  low:    { label:'LOW',    time:30, q:4 },
  medium: { label:'MEDIUM', time:20, q:3 },
  high:   { label:'HIGH',   time:12, q:2 },
};
const MAX_LVL = 10;

// map geometry (blocks 140, streets 40, pitch 180)
const MAP_W = 1640, MAP_H = 1100, P = 180, B = 140;
const blockX = i => 20 + P * i, blockY = j => 20 + P * j;
const CAFE = { x: 450, y: 450, door: [450, 540] };
const ROAST = { x: 1170, y: 630, door: [1170, 720] };
const ROUTE = [[450,540],[900,540],[900,720],[1170,720]];
const PLOTS = [[1,1],[7,1],[5,4],[0,3]];

// ---------- derived stats ----------
const roasterBatch = s => 8 + 4 * (s.roasterLvl - 1);
const roastCap     = s => 40 + 20 * (s.roasterLvl - 1);
const vanCap       = s => 12 + 8 * (s.vanLvl - 1);
const vanSpeed     = s => 110 + 15 * (s.vanLvl - 1);
const shelfCap     = s => 24 + 12 * (s.cafeLvl - 1);
const rentPerDay   = s => 300 + 120 * (s.cafeLvl - 1);
const STAFF_PER_DAY = 400, ROAST_UPKEEP = 150;
const costs = {
  roaster: s => Math.round(1200 * Math.pow(1.8, s.roasterLvl - 1) / 50) * 50,
  van:     s => Math.round(900 * Math.pow(1.7, s.vanLvl - 1) / 50) * 50,
  cafe:    s => Math.round(2000 * Math.pow(1.85, s.cafeLvl - 1) / 50) * 50,
};

// route helpers
const SEGS = []; let ROUTE_LEN = 0;
for (let i = 0; i < ROUTE.length - 1; i++) {
  const [x1,y1] = ROUTE[i], [x2,y2] = ROUTE[i+1];
  const len = Math.hypot(x2-x1, y2-y1);
  SEGS.push({ x1,y1,x2,y2,len,start:ROUTE_LEN,ang:Math.atan2(y2-y1,x2-x1)*180/Math.PI });
  ROUTE_LEN += len;
}
function pointAt(d) {
  d = Math.max(0, Math.min(ROUTE_LEN, d));
  for (const s of SEGS) if (d <= s.start + s.len) {
    const t = (d - s.start) / s.len;
    return { x: s.x1 + (s.x2-s.x1)*t, y: s.y1 + (s.y2-s.y1)*t, ang: s.ang };
  }
  const s = SEGS[SEGS.length-1]; return { x:s.x2, y:s.y2, ang:s.ang };
}

// ---------- state ----------
function newState() {
  return {
    v: 1, money: 2000, cups: 0, t: 0, day: 1, month: 0,
    green: 60, roasted: 0, roastedQ: 3, roastProg: 0, flame: 'medium',
    roasterLvl: 1, vanLvl: 1, cafeLvl: 1, autoBuy: true,
    van: { st: 'toRoastery', pos: 0, load: 0, q: 3, timer: 0, dir: 1 },
    cafe: { shelf: 12, q: 3, price: 65, acc: 0, rep: 1, served: 0, lost: 0, revenue: 0 },
    today: { revenue: 0, beans: 0, cups: 0, lost: 0 },
    yesterday: null,
    speed: 1, tut: 0, lastActive: Date.now(), created: Date.now(),
  };
}
let S;
try { S = JSON.parse(localStorage.getItem(SAVE_KEY)); } catch (e) { S = null; }
if (!S || S.v !== 1) S = newState();

function save() {
  S.lastActive = Date.now();
  try { localStorage.setItem(SAVE_KEY, JSON.stringify(S)); } catch (e) {}
}

// ---------- events (visual hooks; muted while simulating offline) ----------
let silent = false;
const fx = { sale: () => {}, lost: () => {}, delivered: () => {}, warn: () => {}, batch: () => {} };

// ---------- simulation ----------
const hourOf = t => OPEN_H + (CLOSE_H - OPEN_H) * ((t % DAY) / DAY);
function rushFactor(h) {
  return 0.55 + 0.9 * Math.exp(-((h - 8) ** 2) / 3) + 0.45 * Math.exp(-((h - 13) ** 2) / 2) + 0.35 * Math.exp(-((h - 17) ** 2) / 4);
}
function demandPerSec(s) {
  const c = s.cafe;
  const q = c.shelf > 0 ? c.q : s.roastedQ;
  const qf = 0.6 + 0.15 * q;
  const pf = Math.min(2.5, Math.max(0.08, Math.pow(60 / c.price, 1.6)));
  const lf = 1 + 0.3 * (s.cafeLvl - 1);
  return 0.3 * lf * qf * pf * c.rep * rushFactor(hourOf(s.t));
}
function mixQ(aN, aQ, bN, bQ) { return (aN + bN) > 0 ? (aN * aQ + bN * bQ) / (aN + bN) : bQ; }

function buySack(s, auto) {
  if (s.money < SACK_PRICE || s.green + SACK > GREEN_CAP) return false;
  s.money -= SACK_PRICE; s.green += SACK; s.today.beans += SACK_PRICE;
  if (!auto && !silent) toast('BOUGHT A SACK OF GREEN BEANS · 50 CUPS');
  return true;
}

function endOfDay(s) {
  const cost = rentPerDay(s) + STAFF_PER_DAY + ROAST_UPKEEP;
  s.money -= cost;
  s.yesterday = { ...s.today, costs: cost, profit: s.today.revenue - s.today.beans - cost };
  s.today = { revenue: 0, beans: 0, cups: 0, lost: 0 };
  s.day++;
  if (s.day > 30) { s.day = 1; s.month = (s.month + 1) % 12; }
  if (!silent) fx.dayEnd && fx.dayEnd(s.yesterday);
}

function tick(s, dt) {
  const prevDay = Math.floor(s.t / DAY);
  s.t += dt;

  // roastery
  const batch = roasterBatch(s), F = FLAMES[s.flame];
  if (s.autoBuy && s.green < batch * 2) buySack(s, true);
  if (s.green >= batch && s.roasted + batch <= roastCap(s)) {
    s.roastProg += dt / F.time;
    if (s.roastProg >= 1) {
      s.roastProg = 0; s.green -= batch;
      s.roastedQ = mixQ(s.roasted, s.roastedQ, batch, F.q);
      s.roasted += batch;
      if (!silent) fx.batch(batch);
    }
  } else if (s.green < batch && !silent) fx.warn('green');

  // van
  const v = s.van, sp = vanSpeed(s);
  const need = shelfCap(s) - s.cafe.shelf;
  switch (v.st) {
    case 'toRoastery':
      v.pos += sp * dt; v.dir = 1;
      if (v.pos >= ROUTE_LEN) { v.pos = ROUTE_LEN; v.st = 'atRoastery'; v.timer = 0; }
      break;
    case 'atRoastery': {
      v.timer += dt;
      const room = vanCap(s) - v.load;
      const want = Math.min(room, Math.max(0, need - v.load));
      if (v.timer > 1.5 && want > 0 && (s.roasted >= want || (s.roasted > 0 && v.timer > 8))) {
        const take = Math.min(want, s.roasted);
        v.q = mixQ(v.load, v.q, take, s.roastedQ);
        v.load += take; s.roasted -= take;
        v.st = 'toCafe';
      } else if (v.load > 0 && want <= 0 && v.timer > 1.5) v.st = 'toCafe';
      break;
    }
    case 'toCafe':
      v.pos -= sp * dt; v.dir = -1;
      if (v.pos <= 0) { v.pos = 0; v.st = 'atCafe'; v.timer = 0; }
      break;
    case 'atCafe':
      v.timer += dt;
      if (v.timer > 1.5) {
        const put = Math.min(v.load, shelfCap(s) - s.cafe.shelf);
        if (put > 0) {
          s.cafe.q = mixQ(s.cafe.shelf, s.cafe.q, put, v.q);
          s.cafe.shelf += put; v.load -= put;
          if (!silent) fx.delivered(put);
        }
        if (v.load <= 0 || v.timer > 6) v.st = 'toRoastery';
      }
      break;
  }

  // café customers
  const c = s.cafe;
  c.acc += demandPerSec(s) * dt;
  while (c.acc >= 1) {
    c.acc -= 1;
    if (c.shelf >= 1) {
      c.shelf -= 1; s.money += c.price; s.cups++; s.today.cups++; s.today.revenue += c.price;
      c.rep = Math.min(1.3, c.rep + 0.002 * (c.q - 2));
      if (!silent) fx.sale(c.price);
    } else {
      s.today.lost++;
      c.rep = Math.max(0.5, c.rep - 0.012);
      if (!silent) { fx.lost(); fx.warn('shelf'); }
    }
  }
  // price too high hurts reputation slowly
  if (c.price > 90) c.rep = Math.max(0.5, c.rep - 0.00004 * (c.price - 90) * dt);

  if (Math.floor(s.t / DAY) > prevDay) endOfDay(s);
}

function catchUp(seconds) {
  seconds = Math.min(MAX_OFFLINE, Math.floor(seconds));
  if (seconds < 5) return null;
  const before = { money: S.money, cups: S.cups };
  silent = true;
  // the city runs at half pace while you're away
  const sim = Math.floor(seconds * OFFLINE_PACE);
  for (let i = 0; i < sim; i++) tick(S, 1);
  silent = false;
  return { secs: seconds, money: S.money - before.money, cups: S.cups - before.cups };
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
const fmt = n => Math.floor(n).toLocaleString('en-US').replace(/,/g, ' ');
const fmtTime = s => s >= 3600 ? `${Math.floor(s/3600)} H ${Math.floor(s%3600/60)} MIN` : `${Math.max(1,Math.floor(s/60))} MIN`;
let seed = 7; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
const beanSVG = (filled) => `<svg viewBox="0 0 18 22"><ellipse cx="9" cy="11" rx="7.5" ry="10" fill="${filled ? '#2b241f' : '#d9ccb6'}"/><path d="M9 1.5 C5 7 13 15 9 20.5" stroke="${filled ? '#f6ecd9' : '#f6ecd9'}" stroke-width="1.6" fill="none"/></svg>`;
const beans = (q) => `<span class="beans">${[1,2,3,4,5].map(i => beanSVG(i <= Math.round(q))).join('')}</span>`;

// ---------- map build ----------
const svg = $('#map');
svg.setAttribute('preserveAspectRatio', 'xMidYMid meet');
const defs = el('defs', {}, svg);
defs.innerHTML = `
  <radialGradient id="glow"><stop offset="0" stop-color="#ffd58a" stop-opacity=".55"/><stop offset=".45" stop-color="#ffcc77" stop-opacity=".18"/><stop offset="1" stop-color="#ffcc77" stop-opacity="0"/></radialGradient>
  <radialGradient id="bigglow"><stop offset="0" stop-color="#ffc56b" stop-opacity=".35"/><stop offset="1" stop-color="#ffc56b" stop-opacity="0"/></radialGradient>
  <filter id="blur"><feGaussianBlur stdDeviation="6"/></filter>
  <filter id="shadow" x="-50%" y="-50%" width="200%" height="200%"><feDropShadow dx="0" dy="6" stdDeviation="8" flood-color="#000" flood-opacity=".45"/></filter>
  <pattern id="water" width="160" height="40" patternUnits="userSpaceOnUse"><path d="M0 20 Q40 14 80 20 T160 20" stroke="#ffffff0c" stroke-width="2" fill="none"/></pattern>`;

const world = el('g', {}, svg);
el('rect', { x: -2000, y: -2000, width: MAP_W + 4000, height: MAP_H + 4000, fill: '#2f2823' }, world);
el('rect', { x: 0, y: 0, width: MAP_W, height: MAP_H, fill: '#2f2823' }, world);

// river Svratka
const riverD = 'M-200,1010 C200,930 520,1060 860,1000 S1400,930 1840,1040';
el('path', { d: riverD, stroke: '#241e1a', 'stroke-width': 170, fill: 'none' }, world);
el('path', { d: riverD, stroke: 'url(#water)', 'stroke-width': 160, fill: 'none' }, world);
el('text', { x: 1320, y: 1000, class: 'label', 'font-style': 'italic', opacity: .5 }, world).textContent = 'SVRATKA';

// bridges
for (const bx of [540, 1260]) {
  for (const off of [-14, 14]) {
    el('line', { x1: bx + off, y1: 880, x2: bx + off, y2: 1100, stroke: '#d9a95b', 'stroke-width': 3, opacity: .8 }, world);
    el('circle', { cx: bx + off, cy: 880, r: 5, fill: '#f3d9a0' }, world);
  }
}

// lamps layer (under blocks so blocks sit "on top" of light)
const lampLayer = el('g', {}, world);
const blocksLayer = el('g', {}, world);

function isPark(i, j) { return j === 0 && (i === 3 || i === 4); }
for (let j = 0; j < 5; j++) for (let i = 0; i < 9; i++) {
  if (isPark(i, j)) continue;
  const x = blockX(i), y = blockY(j);
  const g = el('g', {}, blocksLayer);
  const type = Math.floor(rnd() * 4);
  const base = rnd() < .5 ? '#5a5149' : '#544b44';
  if (type === 3) { // split into smaller buildings
    const n = 2 + Math.floor(rnd() * 2), w = (B - (n - 1) * 10) / n;
    for (let k = 0; k < n; k++) {
      el('rect', { x: x + k * (w + 10), y, width: w, height: B, rx: 10, fill: base, filter: 'url(#shadow)' }, g);
      el('rect', { x: x + k * (w + 10) + w * .45, y: y + 6, width: w * .2, height: B - 12, fill: '#00000014' }, g);
    }
  } else {
    el('rect', { x, y, width: B, height: B, rx: 12, fill: base, filter: 'url(#shadow)' }, g);
    if (type === 0) { // hip roof
      el('path', { d: `M${x+8},${y+8} L${x+B-8},${y+B-8} M${x+B-8},${y+8} L${x+8},${y+B-8}`, stroke: '#00000022', 'stroke-width': 2 }, g);
      el('path', { d: `M${x+8},${y+8} L${x+B/2},${y+B/2} L${x+B-8},${y+8}Z`, fill: '#ffffff08' }, g);
    } else if (type === 1) { // stripes
      for (let k = 1; k < 7; k++) el('rect', { x: x + k * B / 7 - 2, y: y + 6, width: 4, height: B - 12, fill: '#00000018' }, g);
    } else {
      el('rect', { x: x + 10, y: y + 10, width: B - 20, height: B - 20, rx: 6, fill: '#ffffff07', stroke: '#00000020' }, g);
    }
  }
  // windows lights on edges
  for (let k = 0; k < 2; k++) if (rnd() < .65) {
    const side = Math.floor(rnd() * 4), t = 20 + rnd() * (B - 40);
    const [lx, ly, w, h] = side === 0 ? [x + t, y - 2, 14, 4] : side === 1 ? [x + B - 2, y + t, 4, 14] : side === 2 ? [x + t, y + B - 2, 14, 4] : [x - 2, y + t, 4, 14];
    el('rect', { x: lx, y: ly, width: w, height: h, rx: 2, fill: '#f5d98f' }, g);
    el('circle', { cx: lx + w / 2, cy: ly + h / 2, r: 46, fill: 'url(#glow)' }, lampLayer);
  }
}
// street lamps at some intersections
for (let j = 0; j < 5; j++) for (let i = 0; i < 9; i++) if (rnd() < .35) {
  const cx = 180 + P * i, cy = 180 + P * j;
  el('circle', { cx, cy, r: 60, fill: 'url(#glow)' }, lampLayer);
  el('circle', { cx: cx + 14, cy: cy - 14, r: 3, fill: '#f3d9a0' }, lampLayer);
}

// park Lužánky
const park = el('g', {}, blocksLayer);
el('rect', { x: blockX(3), y: blockY(0) - 60, width: 2 * P - 40, height: B + 60, rx: 40, fill: '#3f6e35' }, park);
for (let k = 0; k < 22; k++) el('circle', { cx: blockX(3) + 20 + rnd() * 280, cy: blockY(0) - 30 + rnd() * 150, r: 9 + rnd() * 14, fill: rnd() < .5 ? '#4d8340' : '#386130' }, park);
el('text', { x: blockX(3) + 160, y: blockY(0) + B - 12, class: 'label', 'text-anchor': 'middle', opacity: .7 }, park).textContent = 'LUŽÁNKY';

// districts
[['VEVEŘÍ', 250, 640], ['ZÁBRDOVICE', 1180, 880], ['KRÁLOVO POLE', 330, 120], ['STARÉ BRNO', 160, 1070], ['ŽIDENICE', 1350, 140]]
  .forEach(([t, x, y]) => el('text', { x, y, class: 'district' }, world).textContent = t);

// plots (locked)
for (const [i, j] of PLOTS) {
  const cx = blockX(i) + B / 2, cy = blockY(j) + B / 2;
  const g = el('g', { class: 'tap' }, world);
  el('rect', { x: blockX(i), y: blockY(j), width: B, height: B, rx: 12, fill: '#5a5149' }, g);
  el('circle', { cx, cy, r: 40, fill: 'none', stroke: '#cbbda6', 'stroke-width': 4, 'stroke-dasharray': '14 12', opacity: .75 }, g);
  el('path', { d: `M${cx-10},${cy} h20 M${cx},${cy-10} v20`, stroke: '#cbbda6', 'stroke-width': 4, 'stroke-linecap': 'round', opacity: .6 }, g);
  onTap(g, () => toast('MORE CAFÉS ARE COMING SOON · STAGE 3'));
}

// route
const routeD = `M${CAFE.x},${CAFE.y} L${ROUTE.map(p => p.join(',')).join(' L')} L${ROAST.x},${ROAST.y}`;
el('path', { d: routeD, stroke: '#ffcf86', 'stroke-width': 30, fill: 'none', opacity: .25, filter: 'url(#blur)', 'stroke-linejoin': 'round' }, world);
el('path', { d: routeD, stroke: '#e8c690', 'stroke-width': 16, fill: 'none', 'stroke-linejoin': 'round', 'stroke-linecap': 'round' }, world);

// café
const cafeG = el('g', { class: 'tap' }, world);
el('circle', { cx: CAFE.x, cy: CAFE.y, r: 110, fill: 'url(#bigglow)' }, cafeG);
el('circle', { cx: CAFE.x, cy: CAFE.y, r: 52, fill: '#f6ecd9', filter: 'url(#shadow)' }, cafeG);
el('circle', { cx: CAFE.x, cy: CAFE.y, r: 47, fill: 'none', stroke: '#8e2f22', 'stroke-width': 3 }, cafeG);
const shelfArc = el('circle', { cx: CAFE.x, cy: CAFE.y, r: 41, fill: 'none', stroke: '#d9a95b', 'stroke-width': 7, transform: `rotate(-90 ${CAFE.x} ${CAFE.y})`, 'stroke-linecap': 'round' }, cafeG);
el('circle', { cx: CAFE.x, cy: CAFE.y, r: 36, fill: '#3a312a' }, cafeG);
// cup icon
el('path', { d: `M${CAFE.x-13},${CAFE.y-6} h22 v10 a11 11 0 0 1 -22 0z`, fill: '#f6ecd9' }, cafeG);
el('path', { d: `M${CAFE.x+9},${CAFE.y-2} a6 6 0 0 1 0 10`, stroke: '#f6ecd9', 'stroke-width': 3, fill: 'none' }, cafeG);
const cafeSteam = el('g', {}, cafeG);
const cafeLabel = el('text', { x: CAFE.x + 70, y: CAFE.y + 6, class: 'label' }, cafeG);
cafeLabel.textContent = 'VEVEŘÍ CAFÉ';
const cafeWarn = el('g', { opacity: 0 }, cafeG);
el('circle', { cx: CAFE.x + 40, cy: CAFE.y - 40, r: 13, fill: '#c96a4a' }, cafeWarn);
el('text', { x: CAFE.x + 40, y: CAFE.y - 34, 'text-anchor': 'middle', fill: '#fff', 'font-size': 18, 'font-weight': 700 }, cafeWarn).textContent = '!';
onTap(cafeG, () => openPanel('cafe'));

// roastery
const roastG = el('g', { class: 'tap' }, world);
el('circle', { cx: ROAST.x, cy: ROAST.y, r: 130, fill: 'url(#bigglow)' }, roastG);
el('rect', { x: ROAST.x - 62, y: ROAST.y - 40, width: 124, height: 96, rx: 10, fill: '#3b322b', filter: 'url(#shadow)' }, roastG);
el('rect', { x: ROAST.x - 62, y: ROAST.y - 52, width: 124, height: 84, rx: 10, fill: '#a35b27' }, roastG);
el('rect', { x: ROAST.x - 62, y: ROAST.y + 18, width: 124, height: 14, fill: '#7d4520' }, roastG);
for (const [dx, inner] of [[-32, '#3a312a'], [32, '#e2a95a']]) {
  el('circle', { cx: ROAST.x + dx, cy: ROAST.y - 56, r: 21, fill: '#2f2823' }, roastG);
  el('circle', { cx: ROAST.x + dx, cy: ROAST.y - 56, r: 16, fill: '#f6ecd9' }, roastG);
  el('circle', { cx: ROAST.x + dx, cy: ROAST.y - 56, r: 10, fill: inner }, roastG);
}
el('circle', { cx: ROAST.x, cy: ROAST.y - 8, r: 22, fill: '#f6ecd9' }, roastG);
el('circle', { cx: ROAST.x, cy: ROAST.y - 8, r: 19, fill: 'none', stroke: '#d8ccb6', 'stroke-width': 5 }, roastG);
const roastArc = el('circle', { cx: ROAST.x, cy: ROAST.y - 8, r: 19, fill: 'none', stroke: '#2b241f', 'stroke-width': 5, transform: `rotate(-90 ${ROAST.x} ${ROAST.y - 8})`, 'stroke-dasharray': `0 200` }, roastG);
el('ellipse', { cx: ROAST.x, cy: ROAST.y - 8, rx: 6, ry: 8.5, fill: '#2b241f' }, roastG);
// output bags (roasted stock)
const bagsG = el('g', {}, roastG);
const roastSmoke = el('g', {}, roastG);
const greenG = el('g', {}, roastG);
const roastLabel = el('text', { x: ROAST.x + 80, y: ROAST.y - 40, class: 'label' }, roastG);
roastLabel.textContent = 'ROASTERY';
onTap(roastG, () => openPanel('roastery'));

// van
const fxLayer = el('g', {}, world);
const vanG = el('g', {}, world);
const vanBody = el('g', {}, vanG);
el('ellipse', { cx: 0, cy: 3, rx: 22, ry: 11, fill: '#0006', filter: 'url(#blur)' }, vanBody);
el('rect', { x: -20, y: -10, width: 40, height: 20, rx: 5, fill: '#f6ecd9' }, vanBody);
el('rect', { x: 6, y: -10, width: 14, height: 20, rx: 4, fill: '#e2d3b8' }, vanBody);
el('rect', { x: 12, y: -8, width: 5, height: 16, rx: 2, fill: '#3a312a' }, vanBody);
el('rect', { x: -16, y: -3, width: 18, height: 6, rx: 2, fill: '#8e2f22' }, vanBody);
el('path', { d: 'M20,-8 L70,-26 L70,26 L20,8Z', fill: '#ffe2a0', opacity: .12 }, vanBody);
const vanLoad = el('text', { x: 0, y: -18, 'text-anchor': 'middle', 'font-size': 13, fill: '#f6ecd9', 'font-family': 'ui-monospace,monospace', 'letter-spacing': 1 }, vanG);

// ---------- camera (pan & pinch) ----------
const cam = { x: 0, y: 0, w: MAP_W, h: MAP_H };
function fitCamera() {
  const ar = innerWidth / innerHeight;
  // show the cafe–roastery area comfortably
  let w = 1250, h = w / ar;
  if (h < 760) { h = 760; w = h * ar; }
  if (ar < 1) { w = 860; h = w / ar; } // portrait: route fits across, map scrolls
  cam.w = w; cam.h = h;
  cam.x = (CAFE.x + ROAST.x) / 2 - w / 2;
  cam.y = (CAFE.y + ROAST.y) / 2 - h / 2 + 20;
  clampCam(); applyCam();
}
function clampCam() {
  const ar = innerWidth / innerHeight;
  cam.w = Math.min(Math.max(cam.w, 420), MAP_W * 1.25); cam.h = cam.w / ar;
  const maxH = ar < 1 ? MAP_H * 2 : MAP_H * 1.4;
  if (cam.h > maxH) { cam.h = maxH; cam.w = cam.h * ar; }
  const m = 140;
  if (cam.w > MAP_W + 2 * m) cam.x = MAP_W / 2 - cam.w / 2;
  else cam.x = Math.min(Math.max(cam.x, -m), MAP_W + m - cam.w);
  if (cam.h > MAP_H + 2 * m + 60) cam.y = ar < 1 ? MAP_H + 90 - cam.h : MAP_H / 2 - cam.h / 2;
  else cam.y = Math.min(Math.max(cam.y, -m - 60), MAP_H + m - cam.h);
}
function applyCam() { svg.setAttribute('viewBox', `${cam.x} ${cam.y} ${cam.w} ${cam.h}`); }
const ptrs = new Map(); let dragged = false, pinch0 = null, downAt = null;
const toWorld = (cx, cy) => ({ x: cam.x + cx / innerWidth * cam.w, y: cam.y + cy / innerHeight * cam.h });
svg.addEventListener('pointerdown', e => {
  ptrs.set(e.pointerId, { x: e.clientX, y: e.clientY });
  if (ptrs.size === 1) { dragged = false; downAt = { x: e.clientX, y: e.clientY }; }
  if (ptrs.size === 2) { const [a, b] = [...ptrs.values()]; pinch0 = { d: Math.hypot(a.x - b.x, a.y - b.y), w: cam.w, mid: toWorld((a.x + b.x) / 2, (a.y + b.y) / 2) }; dragged = true; }
});
svg.addEventListener('pointermove', e => {
  if (!ptrs.has(e.pointerId)) return;
  const prev = ptrs.get(e.pointerId); const cur = { x: e.clientX, y: e.clientY };
  ptrs.set(e.pointerId, cur);
  if (ptrs.size === 1) {
    if (downAt && Math.hypot(cur.x - downAt.x, cur.y - downAt.y) > 8) dragged = true;
    if (dragged) { cam.x -= (cur.x - prev.x) / innerWidth * cam.w; cam.y -= (cur.y - prev.y) / innerHeight * cam.h; clampCam(); applyCam(); }
  } else if (ptrs.size === 2 && pinch0) {
    const [a, b] = [...ptrs.values()];
    const d = Math.hypot(a.x - b.x, a.y - b.y);
    const mx = (a.x + b.x) / 2, my = (a.y + b.y) / 2;
    cam.w = pinch0.w * pinch0.d / d; cam.h = cam.w * innerHeight / innerWidth;
    cam.x = pinch0.mid.x - mx / innerWidth * cam.w; cam.y = pinch0.mid.y - my / innerHeight * cam.h;
    clampCam(); applyCam();
  }
});
const ptrUp = e => { ptrs.delete(e.pointerId); if (ptrs.size < 2) pinch0 = null; };
svg.addEventListener('pointerup', ptrUp); svg.addEventListener('pointercancel', ptrUp);
svg.addEventListener('wheel', e => {
  e.preventDefault();
  const p = toWorld(e.clientX, e.clientY), k = Math.exp(e.deltaY * 0.0015);
  cam.w *= k; cam.h = cam.w * innerHeight / innerWidth;
  cam.x = p.x - e.clientX / innerWidth * cam.w; cam.y = p.y - e.clientY / innerHeight * cam.h;
  clampCam(); applyCam();
}, { passive: false });
svg.addEventListener('click', e => { if (!dragged && !e.target.closest('.tap')) closePanel(); });
function onTap(node, fn) { node.addEventListener('click', e => { if (dragged) return; e.stopPropagation(); fn(); }); }
addEventListener('resize', () => { const cx = cam.x + cam.w / 2, cy = cam.y + cam.h / 2; cam.h = cam.w * innerHeight / innerWidth; cam.x = cx - cam.w / 2; cam.y = cy - cam.h / 2; clampCam(); applyCam(); });

// ---------- visual effects ----------
const walkers = [], floaters = [], puffs = [];
function spawnWalker(lost) {
  const side = Math.random() < .5 ? -1 : 1, dist = 80 + Math.random() * 200;
  const path = lost
    ? [[CAFE.door[0] + side * 30, CAFE.door[1] + 12], [CAFE.door[0] + side * dist, CAFE.door[1] + 12]]
    : [[CAFE.door[0] + side * dist, CAFE.door[1] + 12], [CAFE.door[0] + side * 8, CAFE.door[1] + 12], [CAFE.door[0] + side * 8, CAFE.y + 50]];
  const node = el('circle', { r: 5, fill: lost ? '#c96a4a' : '#f6ecd9', cx: path[0][0], cy: path[0][1] }, fxLayer);
  walkers.push({ node, path, i: 0, t: 0, speed: 60 + Math.random() * 30 });
}
function floatText(x, y, txt, color) {
  const node = el('text', { x, y, 'text-anchor': 'middle', fill: color, 'font-size': 18, 'font-family': 'ui-monospace,monospace', 'font-weight': 600 }, fxLayer);
  node.textContent = txt; floaters.push({ node, y, t: 0 });
}
function puff(x, y, color, size) {
  const node = el('circle', { cx: x, cy: y, r: size, fill: color, opacity: .5 }, fxLayer);
  puffs.push({ node, x, y, t: 0, size, vx: (Math.random() - .5) * 10 });
}
let lastSaleFloat = 0, warnCool = { shelf: 0, green: 0 };
fx.sale = price => {
  spawnWalker(false);
  const now = performance.now();
  if (now - lastSaleFloat > 450) { floatText(CAFE.x, CAFE.y - 62, `+${price}`, '#e8c690'); lastSaleFloat = now; }
  flashMoney();
};
fx.lost = () => spawnWalker(true);
fx.delivered = n => floatText(CAFE.x - 60, CAFE.y + 80, `+${n} ☕`, '#f6ecd9');
fx.batch = n => { floatText(ROAST.x, ROAST.y - 92, `+${n}`, '#f6ecd9'); for (let k = 0; k < 6; k++) puff(ROAST.x + (Math.random() - .5) * 40, ROAST.y - 70, '#d9c3a0', 8 + Math.random() * 8); };
fx.warn = kind => {
  const now = Date.now();
  if (now - warnCool[kind] < 40000) return;
  warnCool[kind] = now;
  if (kind === 'shelf') toast('VEVEŘÍ CAFÉ RAN OUT OF COFFEE · CUSTOMERS ARE LEAVING', true);
  if (kind === 'green') toast(S.money < SACK_PRICE ? 'NO GREEN BEANS AND NOT ENOUGH MONEY FOR A SACK' : 'THE ROASTER IS OUT OF GREEN BEANS · BUY A SACK', true);
};
fx.dayEnd = y => toast(`DAY ${S.day - 1 || 30} CLOSED · ${y.cups} CUPS · PROFIT ${y.profit >= 0 ? '+' : ''}${fmt(y.profit)} KČ`);
let moneyFlashT = 0;
function flashMoney() { const n = performance.now(); if (n - moneyFlashT < 600) return; moneyFlashT = n; const p = $('#money-pill'); p.classList.remove('flash'); void p.offsetWidth; p.classList.add('flash'); }

// ---------- toast ----------
let toastTimer = null; const toastQ = [];
function toast(msg, warn) {
  toastQ.push({ msg, warn });
  if (!toastTimer) nextToast();
}
function nextToast() {
  const t = $('#toast');
  const item = toastQ.shift();
  if (!item) { t.classList.add('hidden'); toastTimer = null; return; }
  t.textContent = item.msg; t.classList.toggle('warn', !!item.warn); t.classList.remove('hidden');
  toastTimer = setTimeout(() => { t.classList.add('hidden'); toastTimer = setTimeout(nextToast, 400); }, 3800);
}

// ---------- panels ----------
const panel = $('#panel'); let panelKind = null, panelUpdate = null;
function closePanel() { panel.classList.add('hidden'); panelKind = null; panelUpdate = null; }
function openPanel(kind) {
  panelKind = kind;
  panel.innerHTML = kind === 'cafe' ? cafeHTML() : roasteryHTML();
  panel.classList.remove('hidden');
  panel.querySelector('.p-close').onclick = closePanel;
  (kind === 'cafe' ? bindCafe : bindRoastery)();
  panelUpdate();
}
const head = (icon, title, sub) => `<div class="p-head"><div class="p-icon">${icon}</div><div class="p-title"><h2>${title}</h2><div data-k="sub">${sub}</div></div><button class="p-close" aria-label="Close">×</button></div>`;
const upg = (key, name) => `<div class="upg"><div><b>${name}</b><span data-k="${key}-desc"></span></div><button class="btn" data-up="${key}"><span data-k="${key}-cost"></span></button></div>`;

function cafeHTML() {
  return head(`<svg viewBox="0 0 52 52" width="52"><circle cx="26" cy="26" r="24" fill="#3a312a" stroke="#d9a95b" stroke-width="3"/><path d="M15 21h18v8a9 9 0 0 1-18 0z" fill="#f6ecd9"/></svg>`, 'VEVEŘÍ CAFÉ', 'VEVEŘÍ · OPEN')
  + `<div class="sec"><div class="lbl"><span>Price per cup</span><span data-k="price"></span></div>
       <input type="range" min="30" max="140" step="5" data-k="priceIn">
       <div class="hint" data-k="priceHint"></div></div>
     <div class="sec two">
       <div><div class="lbl">Coffee on shelf</div><div class="big" data-k="shelf"></div><div class="bar"><i data-k="shelfBar"></i></div></div>
       <div><div class="lbl">Quality</div><div data-k="q"></div></div></div>
     <div class="sec two">
       <div><div class="lbl">Reputation</div><div class="big" data-k="rep"></div><div class="bar g"><i data-k="repBar"></i></div></div>
       <div><div class="lbl">Customers / day</div><div class="big" data-k="cph"></div></div></div>
     <div class="sec"><div class="lbl"><span>Today</span><span data-k="clock"></span></div>
       <div class="row"><span data-k="todayCups"></span><span data-k="todayRev"></span></div>
       <div class="hint" data-k="yesterday"></div></div>
     <div class="sec"><div class="lbl">Upgrades</div>${upg('cafe', 'Bigger café')}</div>
     <div class="sec"><div class="hint">Menu, interior, music and staff arrive in stage 2 and stage 4. Daily costs: rent <span data-k="rent"></span> Kč, staff ${STAFF_PER_DAY} Kč.</div></div>`;
}
function bindCafe() {
  const inp = panel.querySelector('[data-k=priceIn]');
  inp.value = S.cafe.price;
  inp.oninput = () => { S.cafe.price = +inp.value; panelUpdate(); };
  bindUpgrades();
  panelUpdate = () => {
    const c = S.cafe, set = (k, v) => { const n = panel.querySelector(`[data-k=${k}]`); if (n) n.innerHTML = v; };
    set('price', `${c.price} KČ`);
    set('priceHint', c.price < 50 ? 'Cheap — lots of customers, thin margin.' : c.price > 90 ? 'Expensive — few customers and reputation suffers.' : 'A fair price for Brno.');
    set('shelf', `${Math.floor(c.shelf)}<small style="font-size:16px;opacity:.6"> / ${shelfCap(S)}</small>`);
    panel.querySelector('[data-k=shelfBar]').style.width = (c.shelf / shelfCap(S) * 100) + '%';
    panel.querySelector('[data-k=shelfBar]').parentElement.classList.toggle('r', c.shelf < 4);
    set('q', beans(c.q));
    set('rep', Math.round(c.rep / 1.3 * 100) + '%');
    panel.querySelector('[data-k=repBar]').style.width = (c.rep / 1.3 * 100) + '%';
    set('cph', '~' + Math.round(demandPerSec(S) / rushFactor(hourOf(S.t)) * 0.95 * DAY));
    set('clock', clockStr());
    set('todayCups', `${S.today.cups} cups sold · ${S.today.lost} left`);
    set('todayRev', `${fmt(S.today.revenue)} Kč`);
    set('yesterday', S.yesterday ? `Yesterday: ${S.yesterday.cups} cups, profit ${S.yesterday.profit >= 0 ? '+' : ''}${fmt(S.yesterday.profit)} Kč` : '');
    set('rent', fmt(rentPerDay(S)));
    upgUpdate('cafe', `Level ${S.cafeLvl} · shelf ${shelfCap(S)} · +30% customers per level`);
  };
}

function roasteryHTML() {
  const seg = Object.entries(FLAMES).map(([k, f]) => `<button data-flame="${k}">${f.label}</button>`).join('');
  return head(`<svg viewBox="0 0 52 52" width="52"><circle cx="26" cy="26" r="24" fill="#a35b27"/><circle cx="26" cy="26" r="15" fill="#f6ecd9"/><ellipse cx="26" cy="26" rx="5" ry="7" fill="#2b241f"/></svg>`, 'ROASTERY', 'ZÁBRDOVICE · <span data-k="status"></span>')
  + `<div class="sec"><div class="lbl"><span>Flame</span><span data-k="flameInfo"></span></div><div class="seg">${seg}</div>
       <div class="hint">Lower flame roasts slower but makes better coffee. Customers pay more willingly for quality.</div></div>
     <div class="sec"><div class="lbl"><span>Current batch</span><span data-k="batchInfo"></span></div><div class="bar"><i data-k="progBar"></i></div></div>
     <div class="sec two">
       <div><div class="lbl">Green beans</div><div class="big" data-k="green"></div><div class="bar"><i data-k="greenBar" style="background:#7b8a5a"></i></div></div>
       <div><div class="lbl">Roasted</div><div class="big" data-k="roasted"></div><div class="bar"><i data-k="roastBar"></i></div></div></div>
     <div class="sec"><div class="row"><button class="btn" data-k="buy">Buy sack · 50 <small>${SACK_PRICE} Kč</small></button>
       <div class="row" style="gap:10px"><span style="font-size:11px;letter-spacing:.16em;color:#6b6157">AUTO-BUY</span><button class="toggle" data-k="auto"></button></div></div></div>
     <div class="sec"><div class="lbl"><span>Delivery van</span><span data-k="vanState"></span></div><div class="hint" data-k="vanInfo"></div></div>
     <div class="sec"><div class="lbl">Upgrades</div>${upg('roaster', 'Bigger roaster')}${upg('van', 'Faster van')}</div>
     <div class="sec"><div class="hint">Blends, origins and roast profiles arrive in stage 3. Roastery upkeep: ${ROAST_UPKEEP} Kč / day.</div></div>`;
}
function bindRoastery() {
  panel.querySelectorAll('[data-flame]').forEach(b => b.onclick = () => { S.flame = b.dataset.flame; panelUpdate(); });
  panel.querySelector('[data-k=buy]').onclick = () => { if (!buySack(S, false)) toast(S.green + SACK > GREEN_CAP ? 'THE STOREROOM IS FULL' : 'NOT ENOUGH MONEY', true); panelUpdate(); };
  panel.querySelector('[data-k=auto]').onclick = () => { S.autoBuy = !S.autoBuy; panelUpdate(); };
  bindUpgrades();
  panelUpdate = () => {
    const set = (k, v) => { const n = panel.querySelector(`[data-k=${k}]`); if (n) n.innerHTML = v; };
    const F = FLAMES[S.flame], batch = roasterBatch(S);
    const working = S.green >= batch && S.roasted + batch <= roastCap(S);
    set('status', working ? 'ROASTING' : S.green < batch ? 'NO GREEN BEANS' : 'STORE FULL');
    panel.querySelectorAll('[data-flame]').forEach(b => b.classList.toggle('on', b.dataset.flame === S.flame));
    set('flameInfo', `${F.q} ★ · ${batch} every ${F.time}s`);
    set('batchInfo', working ? `${Math.round(S.roastProg * 100)}%` : '—');
    panel.querySelector('[data-k=progBar]').style.width = (S.roastProg * 100) + '%';
    set('green', `${S.green}<small style="font-size:16px;opacity:.6"> / ${GREEN_CAP}</small>`);
    panel.querySelector('[data-k=greenBar]').style.width = (S.green / GREEN_CAP * 100) + '%';
    set('roasted', `${S.roasted}<small style="font-size:16px;opacity:.6"> / ${roastCap(S)}</small>`);
    panel.querySelector('[data-k=roastBar]').style.width = (S.roasted / roastCap(S) * 100) + '%';
    panel.querySelector('[data-k=buy]').disabled = S.money < SACK_PRICE || S.green + SACK > GREEN_CAP;
    panel.querySelector('[data-k=auto]').classList.toggle('on', S.autoBuy);
    const st = { toRoastery: 'DRIVING TO ROASTERY', atRoastery: 'LOADING', toCafe: 'DELIVERING', atCafe: 'UNLOADING' }[S.van.st];
    set('vanState', st);
    set('vanInfo', `Carries ${vanCap(S)} portions · carrying ${S.van.load} now · speed ${vanSpeed(S)}`);
    upgUpdate('roaster', `Level ${S.roasterLvl} · ${batch} per batch · stores ${roastCap(S)}`);
    upgUpdate('van', `Level ${S.vanLvl} · carries ${vanCap(S)} · faster each level`);
  };
}
function bindUpgrades() {
  panel.querySelectorAll('[data-up]').forEach(b => b.onclick = () => {
    const k = b.dataset.up, lvlKey = k + 'Lvl', cost = costs[k](S);
    if (S[lvlKey] >= MAX_LVL || S.money < cost) return;
    S.money -= cost; S[lvlKey]++;
    toast(`${k === 'cafe' ? 'CAFÉ' : k === 'van' ? 'VAN' : 'ROASTER'} UPGRADED TO LEVEL ${S[lvlKey]}`);
    save(); panelUpdate();
  });
}
function upgUpdate(k, desc) {
  const max = S[k + 'Lvl'] >= MAX_LVL, cost = costs[k](S);
  panel.querySelector(`[data-k=${k}-desc]`).textContent = desc;
  panel.querySelector(`[data-k=${k}-cost]`).innerHTML = max ? 'MAX' : `${fmt(cost)} Kč`;
  panel.querySelector(`[data-up=${k}]`).disabled = max || S.money < cost;
}

// ---------- modal ----------
const modal = $('#modal');
function showModal(html, bind) { modal.innerHTML = `<div class="card">${html}</div>`; modal.classList.remove('hidden'); bind && bind(modal); }
function hideModal() { modal.classList.add('hidden'); }
function welcomeBack(r) {
  showModal(`<h2>WELCOME BACK</h2><p>While you were away for ${fmtTime(r.secs)}, your café kept brewing at half pace.</p>
    <div class="stats"><div><b>${fmt(r.cups)}</b><span>Cups sold</span></div><div><b>${r.money >= 0 ? '+' : ''}${fmt(r.money)}</b><span>Kč net</span></div></div>
    ${r.secs >= MAX_OFFLINE ? '<p style="font-size:12px">Offline earnings are capped at 8 hours.</p>' : ''}
    <button class="btn" data-ok>Collect</button>`, m => m.querySelector('[data-ok]').onclick = hideModal);
}
function menu() {
  showModal(`<div class="logo">BEANIES</div><p>Stage 1 of 7 · core loop</p>
    <div class="stats"><div><b>${fmt(S.cups)}</b><span>Cups all time</span></div><div><b>${S.day} ${MONTHS[S.month].slice(0,3)}</b><span>Date</span></div></div>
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
modal.addEventListener('click', e => { if (e.target === modal) hideModal(); });

// speed buttons
document.querySelectorAll('[data-speed]').forEach(b => b.onclick = () => { S.speed = +b.dataset.speed; updateSpeedUI(); });
function updateSpeedUI() { document.querySelectorAll('[data-speed]').forEach(b => b.classList.toggle('on', +b.dataset.speed === S.speed)); }

// ---------- render ----------
function clockStr() {
  const h = hourOf(S.t), hh = Math.floor(h), mm = Math.floor((h - hh) * 6) * 10;
  return `${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}`;
}
let bagCount = -1, greenCount = -1;
function render(dt) {
  $('#money').textContent = fmt(S.money);
  $('#date').textContent = `${MONTHS[S.month]} · DAY ${S.day} · ${clockStr()}`;

  // café shelf arc
  const C = 2 * Math.PI * 41, f = S.cafe.shelf / shelfCap(S);
  shelfArc.setAttribute('stroke-dasharray', `${C * f} ${C}`);
  shelfArc.setAttribute('stroke', S.cafe.shelf < 4 ? '#c96a4a' : '#d9a95b');
  cafeWarn.setAttribute('opacity', S.cafe.shelf < 1 ? (Math.sin(performance.now() / 200) > 0 ? 1 : .4) : 0);

  // roast arc
  const RC = 2 * Math.PI * 19;
  roastArc.setAttribute('stroke-dasharray', `${RC * S.roastProg} ${RC}`);

  // roasted bags next to roastery
  const bags = Math.min(8, Math.ceil(S.roasted / Math.max(1, roastCap(S) / 8)));
  if (bags !== bagCount) {
    bagCount = bags; bagsG.innerHTML = '';
    for (let k = 0; k < bags; k++) {
      const bx = ROAST.x - 58 + (k % 4) * 30, by = ROAST.y + 64 + Math.floor(k / 4) * 22;
      el('rect', { x: bx, y: by, width: 24, height: 18, rx: 4, fill: '#d9a95b', stroke: '#7d4520', 'stroke-width': 1.5 }, bagsG);
    }
  }
  const gs = Math.min(4, Math.ceil(S.green / 50));
  if (gs !== greenCount) {
    greenCount = gs; greenG.innerHTML = '';
    for (let k = 0; k < gs; k++) {
      el('rect', { x: ROAST.x + 72, y: ROAST.y - 20 + k * 24, width: 30, height: 20, rx: 6, fill: '#7b8a5a', stroke: '#4f5a38', 'stroke-width': 1.5 }, greenG);
    }
  }

  // smoke from roaster
  const batch = roasterBatch(S);
  if (S.speed > 0 && S.green >= batch && S.roasted + batch <= roastCap(S) && Math.random() < dt * 4) puff(ROAST.x + (Math.random() - .5) * 20, ROAST.y - 75, '#c8b08c', 6 + Math.random() * 6);
  // steam from café
  if (S.cafe.shelf > 0 && Math.random() < dt * 2) puff(CAFE.x + (Math.random() - .5) * 10, CAFE.y - 22, '#f6ecd9', 3 + Math.random() * 3);

  // van
  const p = pointAt(S.van.pos);
  const ang = S.van.dir > 0 ? p.ang : p.ang + 180;
  vanBody.setAttribute('transform', `translate(${p.x} ${p.y}) rotate(${ang})`);
  vanLoad.setAttribute('x', p.x); vanLoad.setAttribute('y', p.y - 20);
  vanLoad.textContent = S.van.load > 0 ? S.van.load : '';

  // walkers
  for (let k = walkers.length - 1; k >= 0; k--) {
    const w = walkers[k]; const [a, b] = [w.path[w.i], w.path[w.i + 1]];
    const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
    w.t += dt * w.speed * Math.max(1, S.speed) / len;
    if (w.t >= 1) { w.i++; w.t = 0; if (w.i >= w.path.length - 1) { w.node.remove(); walkers.splice(k, 1); continue; } }
    const [c1, c2] = [w.path[w.i], w.path[w.i + 1]];
    w.node.setAttribute('cx', c1[0] + (c2[0] - c1[0]) * w.t); w.node.setAttribute('cy', c1[1] + (c2[1] - c1[1]) * w.t);
  }
  for (let k = floaters.length - 1; k >= 0; k--) {
    const f = floaters[k]; f.t += dt;
    f.node.setAttribute('y', f.y - f.t * 40); f.node.setAttribute('opacity', Math.max(0, 1 - f.t / 1.3));
    if (f.t > 1.3) { f.node.remove(); floaters.splice(k, 1); }
  }
  for (let k = puffs.length - 1; k >= 0; k--) {
    const q = puffs[k]; q.t += dt;
    q.node.setAttribute('cy', q.y - q.t * 30); q.node.setAttribute('cx', q.x + q.vx * q.t);
    q.node.setAttribute('r', q.size * (1 + q.t)); q.node.setAttribute('opacity', Math.max(0, .45 * (1 - q.t / 1.8)));
    if (q.t > 1.8) { q.node.remove(); puffs.splice(k, 1); }
  }
}

// ---------- main loop ----------
let last = performance.now(), acc = 0, saveT = 0, panelT = 0;
function frame(now) {
  const dt = Math.min(0.25, (now - last) / 1000); last = now;
  if (S.speed > 0) {
    acc += dt * S.speed;
    while (acc >= 0.1) { tick(S, 0.1); acc -= 0.1; }
  }
  render(dt);
  panelT += dt; if (panelUpdate && panelT > 0.25) { panelT = 0; panelUpdate(); }
  saveT += dt; if (saveT > 5) { saveT = 0; save(); }
  S.lastActive = Date.now();
  requestAnimationFrame(frame);
}

// background / foreground handling (idle progress)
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
fitCamera();
updateSpeedUI();
const away = (Date.now() - (S.lastActive || Date.now())) / 1000;
const r = catchUp(away);
if (r && r.secs >= 60) welcomeBack(r);
if (S.tut < 3) {
  const tips = [
    'WELCOME TO BEANIES. YOU RUN A TINY ROASTERY AND ONE CAFÉ IN BRNO.',
    'TAP THE ROASTERY TO SET THE FLAME. A LOWER FLAME IS SLOWER BUT MAKES BETTER COFFEE.',
    'TAP THE CAFÉ TO SET YOUR PRICE. KEEP THE SHELF STOCKED OR CUSTOMERS LEAVE.',
  ];
  tips.slice(S.tut).forEach(t => toast(t));
  S.tut = 3;
}
save();
requestAnimationFrame(frame);

if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
})();
