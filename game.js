/* BEANIES — v3: SGØK café, coffee suppliers, café equipment, baristas, your own roastery on a plot */
(() => {
'use strict';
const { DRINKS, SUPPLIERS, EQUIP, STAFF, ORIGINS, ROASTS, ROAST_COLORS, R_EQUIP, ROASTERY_PRICE, GOALS, FEATURE_NAMES, DAILY_POOL, EVENTS } = window.BEANIES_DATA;

// ---------- constants ----------
const SAVE_KEY = 'beanies-save-v4';
const MAX_OFFLINE = 8 * 3600;      // real seconds counted while away
const OFFLINE_PACE = 0.5;          // the city runs at half pace while you're away
const SACK = 50;
const BASE_DEMAND = 0.25;          // customers per second before modifiers
const OWNER_SKILL = 0.10;          // you serve customers yourself until you hire baristas
const ROASTERY_UPKEEP = 0.8;       // Kč per second
const COURIER_SPEED = 120;
const FLAMES = {
  low:    { label: 'LOW',    time: 30, q: +0.5 },
  medium: { label: 'MEDIUM', time: 20, q: 0 },
  high:   { label: 'HIGH',   time: 12, q: -0.5 },
};
const ROAST_WORDS = ['Blonde', 'Light', 'Bright', 'Medium', 'Rich', 'Dark', 'Smoky'];
const SEATS_F = [1, 1.4, 1.9, 2.6], MACHINE_F = [1, 1.3, 1.7, 2.2], GRINDER_Q = [0, 0.3, 0.5];
const STORAGE_CAP = [30, 60, 100, 160], R_BATCH = [10, 16, 24, 34], R_STORE = [150, 300, 600], R_COOL = [0, 0.2, 0.4];
const VAN_CAP = [12, 24, 40], VAN_SPEED = [110, 130, 150];

// map geometry (blocks 140, streets 40, pitch 180)
const MAP_W = 1640, MAP_H = 1100, P = 180, B = 140;
const blockX = i => 20 + P * i, blockY = j => 20 + P * j;
const CAFE = { x: 450, y: 450, door: [450, 540] };
const PLOTS = [[1, 1], [7, 1], [5, 4], [0, 3]];
const plotCenter = k => ({ x: blockX(PLOTS[k][0]) + B / 2, y: blockY(PLOTS[k][1]) + B / 2 });

// ---------- routes ----------
function makeRoute(pts) {
  const clean = pts.filter((p, i) => i === 0 || p[0] !== pts[i - 1][0] || p[1] !== pts[i - 1][1]);
  const segs = []; let len = 0;
  for (let i = 0; i < clean.length - 1; i++) {
    const [x1, y1] = clean[i], [x2, y2] = clean[i + 1], l = Math.hypot(x2 - x1, y2 - y1);
    segs.push({ x1, y1, x2, y2, len: l, start: len, ang: Math.atan2(y2 - y1, x2 - x1) * 180 / Math.PI });
    len += l;
  }
  return { pts: clean, segs, len };
}
function pointOn(R, d) {
  d = Math.max(0, Math.min(R.len, d));
  for (const s of R.segs) if (d <= s.start + s.len) { const t = (d - s.start) / s.len; return { x: s.x1 + (s.x2 - s.x1) * t, y: s.y1 + (s.y2 - s.y1) * t, ang: s.ang }; }
  const s = R.segs[R.segs.length - 1]; return { x: s.x2, y: s.y2, ang: s.ang };
}
const COURIER_ROUTE = makeRoute([[-200, 540], CAFE.door]);
function roasteryRoute(k) {
  const [i, j] = PLOTS[k], dx = 90 + 180 * i, dy = 180 + 180 * j, vx = i >= 1 ? 180 * i : 180;
  return makeRoute([CAFE.door, [vx, 540], [vx, dy], [dx, dy]]);
}

// ---------- state ----------
function newState() {
  return {
    v: 4, money: 1500, t: 0, speed: 1, feat: [], coach: [], tut: 0,
    cafe: {
      name: 'SGØK', shelf: 20, q: 1, rep: 0.5, acc: 0,
      menu: { espresso: { on: true, price: 40 } },
      equip: { storage: 0, grinder: 0, espresso: 0, seats: 0, decor: 0, music: 0, milk: 0, choc: 0, cold: 0 },
      staff: [],
    },
    supply: { src: 'automat', auto: true, order: null },
    roastery: null,
    goal: 0, daily: null, event: null, nextEvent: 240,
    stats: { cups: 0, earned: 0, invested: 0, milk: 0, sacks: 0, batches: 0, orders: 0, paidOrders: 0, deliveries: 0, equipBought: 0, sold: {} },
    profile: null, hist: { m: {}, long: [] }, ui: { receipts: true }, pendingFriend: null,
    lastActive: Date.now(), created: Date.now(),
  };
}
function fillDefaults() {
  const d = newState();
  for (const k of ['hist', 'ui', 'pendingFriend', 'profile']) if (S[k] === undefined) S[k] = d[k];
}
function newRoastery(plot) {
  return {
    plot, equip: { roaster: 0, storage: 0, cooling: 0, van: 0, lab: 0 },
    green: { house: 50 }, roasted: 0, roastedQ: 2, prog: 0, flame: 'medium',
    blend: { parts: { house: 100 }, roast: 4 }, autoBuy: true,
    van: { st: 'toRoastery', pos: 0, load: 0, q: 2, timer: 0, dir: 1 },
  };
}
let S;
try { S = JSON.parse(localStorage.getItem(SAVE_KEY)); } catch (e) { S = null; }
if (!S || S.v !== 4) S = newState();
['beanies-save-v1', 'beanies-save-v2', 'beanies-save-v3'].forEach(k => localStorage.removeItem(k));
fillDefaults();
let RROUTE = S.roastery ? roasteryRoute(S.roastery.plot) : null;

function save() {
  S.lastActive = Date.now();
  try { localStorage.setItem(SAVE_KEY, JSON.stringify(S)); } catch (e) {}
}

// ---------- derived values ----------
const feat = f => S.feat.includes(f);
const eq = k => S.cafe.equip[k];
const hasStaff = id => S.cafe.staff.includes(id);
const staffDefs = () => S.cafe.staff.map(id => STAFF.find(s => s.id === id));
const repPct = () => Math.min(100, Math.round(S.cafe.rep / 1.17 * 100));
const shelfCap = () => STORAGE_CAP[eq('storage')];
const staffMax = () => 1 + eq('seats');
const wages = () => staffDefs().reduce((a, s) => a + s.wage, 0);
const rentCost = () => 1.0 + 0.4 * eq('seats');
const costPerSec = () => rentCost() + wages() + (S.roastery ? ROASTERY_UPKEEP : 0);
const serviceCap = () => (OWNER_SKILL + staffDefs().reduce((a, s) => a + s.skill, 0)) * MACHINE_F[eq('espresso')];
const curEvent = () => S.event ? EVENTS.find(e => e.id === S.event.id) : null;
const beanMod = () => (curEvent() && curEvent().beanMod) || 1;
const supplierOpen = sp => repPct() >= sp.rep;
const drinkAvailable = id => {
  if (id === 'espresso') return true;
  if (id === 'americano') return feat('menu');
  const d = DRINKS[id]; return !!d.needs && eq(d.needs) >= (d.needLvl || 1);
};
const menuCount = () => Object.entries(S.cafe.menu).filter(([k, m]) => m.on && drinkAvailable(k)).length;
const menuSlots = () => 3 + eq('seats');
const serveQ = () => Math.min(5, S.cafe.q + GRINDER_Q[eq('grinder')] + 0.1 * eq('espresso') + (hasStaff('barbora') ? 0.15 : 0));
const companyValue = () => Math.max(0, S.money) + S.stats.invested * 0.5;
const G = { menuCount, companyValue, serveQ };
// roastery
const R = () => S.roastery;
const rBatch = () => R_BATCH[R().equip.roaster];
const rStore = () => R_STORE[R().equip.storage];
const rRoastCap = () => 40 + 20 * R().equip.roaster;
const originOpen = o => repPct() >= ORIGINS[o].rep && (!ORIGINS[o].lab || (R() && R().equip.lab >= ORIGINS[o].lab));
const sackPrice = o => Math.round(ORIGINS[o].price * SACK * beanMod());
const greenTotal = () => Object.values(R().green).reduce((a, b) => a + b, 0);

function blendParts(b) {
  const tot = Object.values(b.parts).reduce((a, v) => a + v, 0) || 1;
  return Object.entries(b.parts).filter(([, v]) => v > 0).map(([o, v]) => [o, v / tot]);
}
function blendQuality(b, flame) {
  const skill = R() && R().equip.lab >= 2;
  let q = 0;
  for (const [o, f] of blendParts(b)) {
    const O = ORIGINS[o], off = Math.abs(b.roast - O.ideal);
    q += f * (O.q - off * (skill ? 0.25 : 0.38) + (off === 0 ? (skill ? 0.45 : 0.25) : 0));
  }
  if (blendParts(b).length >= 2) q += 0.15;
  q += FLAMES[flame || (R() ? R().flame : 'medium')].q + (R() ? R_COOL[R().equip.cooling] : 0);
  return Math.max(0.5, Math.min(5, q));
}
function blendName(b) {
  const p = blendParts(b).sort((a, c) => c[1] - a[1]);
  if (!p.length) return 'Empty';
  const word = ROAST_WORDS[b.roast];
  if (p.length === 1) return `${ORIGINS[p[0][0]].name} ${word}`;
  return `${word} ${p.slice(0, 2).map(([o]) => ORIGINS[o].flavor).join(' & ')}${p.length === 3 ? ' Trio' : ''}`;
}

// ---------- events (visual hooks; muted while simulating offline) ----------
let silent = false;
const fx = { sale() {}, lost() {}, delivered() {}, warn() {}, batch() {}, event() {}, courier() {} };

// ---------- daily tasks ----------
const todayKey = () => { const d = new Date(); return `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`; };
function ensureDaily() {
  const k = todayKey();
  if (S.daily && S.daily.date === k) return;
  let h = 0; for (const c of k) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  const pool = DAILY_POOL.filter(t => (!t.needsMilk || eq('milk') > 0) && (!t.needsRoastery || S.roastery)), tasks = [];
  while (tasks.length < 3 && pool.length) {
    h = (h * 1103515245 + 12345) >>> 0;
    const t = pool.splice(h % pool.length, 1)[0];
    tasks.push({ id: t.id, k: t.k, n: t.n[(h >> 8) % t.n.length], reward: t.reward, claimed: false });
  }
  S.daily = { date: k, tasks, base: { ...S.stats } };
}
const dailyProgress = t => Math.min(1, ((S.stats[t.k] || 0) - (S.daily.base[t.k] || 0)) / t.n);

// ---------- simulation ----------
function mixQ(aN, aQ, bN, bQ) { return (aN + bN) > 0 ? (aN * aQ + bN * bQ) / (aN + bN) : bQ; }
function placeOrder(id, auto) {
  const sp = SUPPLIERS.find(x => x.id === id);
  if (!sp || S.supply.order) return 'busy';
  if (!supplierOpen(sp)) return 'locked';
  const qty = Math.floor(shelfCap() - S.cafe.shelf);
  if (qty < 4) return 'full';
  const cost = Math.round(qty * sp.price * beanMod() + sp.fee);
  if (S.money < cost) return 'money';
  S.money -= cost; S.stats.orders++; if (sp.price > 0) S.stats.paidOrders++;
  S.supply.order = { sup: id, qty, q: sp.q, pos: 0, st: 'in', timer: 0 };
  if (!auto && !silent) toast(`ORDERED ${qty} PORTIONS FROM ${sp.name.toUpperCase()} · ${fmt(cost)} KČ`);
  return 'ok';
}
function buySack(o, auto) {
  const r = R(), price = sackPrice(o);
  if (S.money < price || greenTotal() + SACK > rStore()) return false;
  S.money -= price; r.green[o] = (r.green[o] || 0) + SACK; S.stats.sacks++;
  if (!auto && !silent) toast(`BOUGHT A SACK OF ${ORIGINS[o].name.toUpperCase()} · ${fmt(price)} KČ`);
  return true;
}
function priceAttr(d, m) { const fair = d.fair * (hasStaff('tomas') ? 1.1 : 1); return Math.min(2.5, Math.max(0.04, Math.pow(fair / m.price, 2.2))); }
function menuWeights() {
  const ev = curEvent(), out = [];
  for (const [id, m] of Object.entries(S.cafe.menu)) {
    if (!m.on || !drinkAvailable(id)) continue;
    const d = DRINKS[id];
    out.push([id, d.pop * priceAttr(d, m) * (ev && ev.drink ? ev.drink(d) : 1)]);
  }
  return out;
}
function rawDemand() {
  const ws = menuWeights(); if (!ws.length) return 0;
  const sumW = ws.reduce((a, [, w]) => a + w, 0), sumPop = ws.reduce((a, [id]) => a + DRINKS[id].pop, 0);
  const priceF = Math.pow(Math.min(1.8, Math.max(0.1, sumW / sumPop)), 0.8);
  const variety = Math.min(1.7, 0.7 + 0.12 * ws.length);
  const qf = 0.55 + 0.15 * serveQ();
  const ev = curEvent();
  return BASE_DEMAND * SEATS_F[eq('seats')] * variety * priceF * qf * S.cafe.rep * (1 + 0.05 * eq('music')) * (ev ? ev.demand : 1);
}
const salesRate = () => Math.min(rawDemand(), serviceCap());
function pickDrink() {
  const ws = menuWeights(); let r = Math.random() * ws.reduce((a, [, w]) => a + w, 0);
  for (const [id, w] of ws) { r -= w; if (r <= 0) return id; }
  return ws.length ? ws[ws.length - 1][0] : null;
}

function tickRoastery(dt) {
  const r = R(); if (!r) return;
  const batch = rBatch(), F = FLAMES[r.flame], parts = blendParts(r.blend);
  if (r.autoBuy) for (const [o, f] of parts) if ((r.green[o] || 0) < batch * f * 2) buySack(o, true);
  const enough = parts.length && parts.every(([o, f]) => (r.green[o] || 0) >= batch * f - 1e-6);
  if (enough && r.roasted + batch <= rRoastCap()) {
    r.prog += dt / F.time;
    if (r.prog >= 1) {
      r.prog = 0;
      for (const [o, f] of parts) r.green[o] = Math.max(0, r.green[o] - batch * f);
      r.roastedQ = mixQ(r.roasted, r.roastedQ, batch, blendQuality(r.blend));
      r.roasted += batch; S.stats.batches++;
      if (!silent) fx.batch(batch);
    }
  } else if (!enough && !silent) fx.warn('green');
  // own van only drives when SGØK is supplied from the roastery
  const v = r.van, sp = VAN_SPEED[r.equip.van], cap = VAN_CAP[r.equip.van];
  const need = S.supply.src === 'roastery' ? shelfCap() - S.cafe.shelf : 0;
  switch (v.st) {
    case 'toRoastery': v.pos += sp * dt; v.dir = 1; if (v.pos >= RROUTE.len) { v.pos = RROUTE.len; v.st = 'atRoastery'; v.timer = 0; } break;
    case 'atRoastery': {
      v.timer += dt;
      const want = Math.min(cap - v.load, Math.max(0, need - v.load));
      if (v.timer > 1.5 && want > 0 && (r.roasted >= want || (r.roasted > 0 && v.timer > 8))) {
        const take = Math.min(want, r.roasted);
        v.q = mixQ(v.load, v.q, take, r.roastedQ); v.load += take; r.roasted -= take; v.st = 'toCafe';
      } else if (v.load > 0 && want <= 0 && v.timer > 1.5 && need > 0) v.st = 'toCafe';
      break;
    }
    case 'toCafe': v.pos -= sp * dt; v.dir = -1; if (v.pos <= 0) { v.pos = 0; v.st = 'atCafe'; v.timer = 0; } break;
    case 'atCafe':
      v.timer += dt;
      if (v.timer > 1.5) {
        const put = Math.min(v.load, shelfCap() - S.cafe.shelf);
        if (put > 0) { S.cafe.q = mixQ(S.cafe.shelf, S.cafe.q, put, v.q); S.cafe.shelf += put; v.load -= put; S.stats.deliveries++; if (!silent) fx.delivered(put); }
        if (v.load <= 0 || v.timer > 6) v.st = 'toRoastery';
      }
      break;
  }
}

function tick(dt) {
  S.t += dt;
  S.money -= costPerSec() * dt;

  // events (only while actively playing)
  if (!silent && feat('events')) {
    if (S.event && S.t >= S.event.end) { S.event = null; S.nextEvent = S.t + 240 + Math.random() * 300; }
    if (!S.event && S.t >= S.nextEvent) {
      const E = EVENTS[Math.floor(Math.random() * EVENTS.length)];
      S.event = { id: E.id, end: S.t + E.dur };
      if (E.critic) S.cafe.rep = Math.max(0.4, Math.min(1.4, S.cafe.rep + (serveQ() - 3) * 0.1));
      fx.event(E);
    }
  } else if (S.event && S.t >= S.event.end) S.event = null;

  // supplier courier
  const sup = S.supply;
  if (sup.src !== 'roastery' && sup.auto && !sup.order && S.cafe.shelf < shelfCap() * 0.4) {
    const res = placeOrder(sup.src, true);
    if (res === 'money' && sup.src !== 'automat') { placeOrder('automat', true); if (!silent) fx.warn('money'); }
  }
  const o = sup.order;
  if (o) {
    if (o.st === 'in') { o.pos += COURIER_SPEED * dt; if (o.pos >= COURIER_ROUTE.len) { o.pos = COURIER_ROUTE.len; o.st = 'unload'; o.timer = 0; } }
    else if (o.st === 'unload') {
      o.timer += dt;
      if (o.timer > 1.5) {
        const put = Math.min(o.qty, shelfCap() - S.cafe.shelf);
        S.cafe.q = mixQ(S.cafe.shelf, S.cafe.q, put, o.q); S.cafe.shelf += put; S.stats.deliveries++;
        if (!silent) fx.delivered(put);
        o.st = 'out';
      }
    } else { o.pos -= COURIER_SPEED * dt; if (o.pos <= 0) sup.order = null; }
  }

  tickRoastery(dt);

  // café
  const c = S.cafe, ev = curEvent();
  const repTarget = Math.max(0.4, Math.min(1.4, 0.45 + 0.15 * serveQ() + 0.05 * eq('decor') + 0.04 * eq('music') + (hasStaff('anicka') ? 0.05 : 0)));
  c.rep += (repTarget - c.rep) * Math.min(1, 0.004 * dt);
  c.acc += salesRate() * dt;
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
  const before = { money: S.money, cups: S.stats.cups };
  silent = true;
  const sim = Math.floor(realSeconds * OFFLINE_PACE);
  for (let i = 0; i < sim; i++) tick(1);
  silent = false;
  return { secs: realSeconds, money: S.money - before.money, cups: S.stats.cups - before.cups };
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
// illustrated barista portraits
function avatar(look, size = 56) {
  const h = look.hair, sk = look.skin;
  let back = '', front = '';
  if (look.style === 'long') { back = `<path d="M14 30 Q12 12 28 10 Q44 12 42 30 L44 50 Q28 56 12 50 Z" fill="${h}"/>`; front = `<path d="M16 24 Q20 13 28 13 Q36 13 40 24 Q34 18 28 19 Q22 18 16 24Z" fill="${h}"/>`; }
  else if (look.style === 'bun') { back = `<circle cx="28" cy="9" r="7" fill="${h}"/><path d="M15 28 Q14 13 28 12 Q42 13 41 28 Q40 20 28 18 Q16 20 15 28Z" fill="${h}"/>`; front = `<path d="M17 23 Q22 15 30 16 Q24 18 20 26Z" fill="${h}"/>`; }
  else if (look.style === 'bob') { back = `<path d="M13 32 Q12 12 28 11 Q44 12 43 32 L40 36 L16 36Z" fill="${h}"/>`; front = `<path d="M16 23 Q22 14 32 15 Q38 16 40 23 Q30 19 16 23Z" fill="${h}"/>`; }
  else if (look.style === 'cap') { front = `<path d="M15 21 Q16 11 28 11 Q40 11 41 21Z" fill="#2f4f6f"/><rect x="26" y="19" width="20" height="4" rx="2" fill="#2f4f6f"/>`; }
  else { front = `<path d="M16 22 Q18 12 28 12 Q38 12 40 22 Q34 17 28 18 Q22 17 16 22Z" fill="${h}"/>`; }
  const beard = look.beard ? `<path d="M19 32 Q28 44 37 32 Q37 40 28 42 Q19 40 19 32Z" fill="${h}" opacity=".85"/>` : '';
  return `<svg viewBox="0 0 56 56" width="${size}" height="${size}" class="ava"><circle cx="28" cy="28" r="28" fill="#e9dcc6"/>${back}
    <path d="M12 56 Q14 42 28 42 Q42 42 44 56Z" fill="#8e2f22"/><rect x="24" y="35" width="8" height="8" fill="${sk}"/>
    <ellipse cx="28" cy="27" rx="11" ry="12.5" fill="${sk}"/>${beard}${front}
    <circle cx="24" cy="28" r="1.4" fill="#2b241f"/><circle cx="32" cy="28" r="1.4" fill="#2b241f"/>
    <path d="M25 33 Q28 35 31 33" stroke="#9a5a4a" stroke-width="1.3" fill="none" stroke-linecap="round"/></svg>`;
}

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
  el('circle', { cx: CAFE.x, cy: CAFE.y, r: 120, fill: 'url(#bigglow)' }, st);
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
  cam.x = 700 - w / 2;
  cam.y = 520 - h / 2;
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
  if (Math.hypot(p.x - CAFE.x, p.y - CAFE.y) < 80) return openPanel('cafe');
  for (let k = 0; k < PLOTS.length; k++) {
    const [i, j] = PLOTS[k];
    if (p.x > blockX(i) - 10 && p.x < blockX(i) + B + 10 && p.y > blockY(j) - 30 && p.y < blockY(j) + B + 10) {
      if (R() && R().plot === k) return openPanel('roastery');
      return openPanel('plot', 'plot', false, k);
    }
  }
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
const warnCool = { shelf: 0, green: 0, money: 0 };
fx.sale = (price, id) => {
  spawnWalker(false); histSale(price); addReceipt(id, price);
  const now = performance.now();
  if (now - lastSaleFloat > 500) { floatText(CAFE.x, CAFE.y - 62, `+${price}`, '#e8c690'); lastSaleFloat = now; }
};
fx.lost = () => spawnWalker(true);
fx.delivered = n => floatText(CAFE.x - 60, CAFE.y + 80, `+${n} ☕`, '#f6ecd9');
fx.batch = n => { const c = plotCenter(R().plot); floatText(c.x, c.y - 70, `+${n}`, '#f6ecd9'); for (let k = 0; k < 5; k++) puff(c.x + (Math.random() - .5) * 40, c.y - 50, '#d9c3a0', 7 + Math.random() * 7); };
fx.event = E => toast(`${E.icon} ${E.name.toUpperCase()} · ${E.desc.toUpperCase()}`);
fx.warn = kind => {
  if (S.tut < TUT_STEPS.length) return;
  const now = Date.now();
  if (now - warnCool[kind] < 45000) return;
  warnCool[kind] = now;
  if (kind === 'shelf') toast(`${S.cafe.name} RAN OUT OF COFFEE · CUSTOMERS ARE LEAVING`, true);
  if (kind === 'money') toast('NOT ENOUGH MONEY FOR YOUR SUPPLIER · THE FREE AUTOMAT BLEND IS COMING INSTEAD', true);
  if (kind === 'green') toast(R().autoBuy ? 'NOT ENOUGH MONEY FOR GREEN BEANS · THE ROASTER IS IDLE' : 'THE ROASTER IS OUT OF GREEN BEANS · BUY A SACK', true);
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
let panelKind = null, panelTab = null, panelUpdate = null, panelArg = null;
function closePanel() { panel.classList.add('hidden'); panelKind = null; panelUpdate = null; }
function refreshPanel() { if (panelKind) openPanel(panelKind, panelTab, true, panelArg); }
function openPanel(kind, tab, keepScroll, arg) {
  const scroll = keepScroll ? panel.scrollTop : 0;
  if (arg !== undefined) panelArg = arg;
  panelKind = kind; panelTab = tab || { cafe: 'info', roastery: 'roast', goals: 'goals', plot: 'plot', stats: 'stats', board: 'friends' }[kind];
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
const tabs = list => list.length < 2 ? '' : `<div class="tabs">${list.map(([k, n]) => `<button data-tab="${k}" class="${panelTab === k ? 'on' : ''}">${n}</button>`).join('')}</div>`;
const setK = (k, v) => { const n = panel.querySelector(`[data-k="${k}"]`); if (n && n.innerHTML !== String(v)) n.innerHTML = v; };
const barK = (k, f) => { const n = panel.querySelector(`[data-k="${k}"]`); if (n) n.style.width = Math.max(0, Math.min(100, f * 100)) + '%'; };
const cafeIcon = `<svg viewBox="0 0 52 52" width="52"><circle cx="26" cy="26" r="24" fill="#3a312a" stroke="#d9a95b" stroke-width="3"/><path d="M15 21h18v8a9 9 0 0 1-18 0z" fill="#f6ecd9"/></svg>`;
const roastIcon = `<svg viewBox="0 0 52 52" width="52"><circle cx="26" cy="26" r="24" fill="#a35b27"/><circle cx="26" cy="26" r="15" fill="#f6ecd9"/><ellipse cx="26" cy="26" rx="5" ry="7" fill="#2b241f"/></svg>`;
const plotIcon = `<svg viewBox="0 0 52 52" width="52"><circle cx="26" cy="26" r="24" fill="#5a5149"/><circle cx="26" cy="26" r="14" fill="none" stroke="#cbbda6" stroke-width="3" stroke-dasharray="6 5"/><path d="M21 26h10M26 21v10" stroke="#cbbda6" stroke-width="3" stroke-linecap="round"/></svg>`;
const curSource = () => S.supply.src === 'roastery' ? { name: 'Your roastery', q: R() ? R().roastedQ : 2, price: 0 } : SUPPLIERS.find(s => s.id === S.supply.src);

const BUILD = {};
// --- café ---
BUILD.cafe = {
  html: () => {
    const t = [['info', 'INFO']];
    if (feat('menu')) t.push(['menu', 'MENU']);
    if (feat('supply')) t.push(['supply', 'COFFEE']);
    if (feat('equipment')) t.push(['equip', 'SHOP']);
    if (feat('staff')) t.push(['staff', 'STAFF']);
    if (!t.some(x => x[0] === panelTab)) panelTab = 'info';
    return head(cafeIcon, S.cafe.name, 'VEVEŘÍ · OPEN NONSTOP') + tabs(t) + ({ info: cafeInfoHTML, menu: menuHTML, supply: supplyHTML, equip: equipHTML, staff: staffHTML }[panelTab])();
  },
  bind: () => ({ info: bindCafeInfo, menu: bindMenu, supply: bindSupply, equip: bindEquip, staff: bindStaff }[panelTab])(),
};
function cafeInfoHTML() {
  return `${feat('menu') ? '' : `
    <div class="sec" data-k="priceBox"><div class="lbl"><span>Espresso price</span><span>fair ${DRINKS.espresso.fair} Kč</span></div>
      <div class="row"><div class="bar" style="flex:1;height:8px"><i data-k="attr-espresso"></i></div>
      <div class="row" style="gap:6px"><button class="btn ghost" data-pb="-">−</button><span data-k="price-espresso" style="min-width:62px;text-align:center;font-size:16px">${S.cafe.menu.espresso.price} Kč</span><button class="btn ghost" data-pb="+">+</button></div></div></div>`}
    <div class="sec" data-k="sourceBox"><div class="lbl"><span>Your coffee</span><span data-k="srcQ"></span></div>
      <div class="row"><b data-k="srcName" style="letter-spacing:.1em"></b><span data-k="srcPrice" style="font-size:12px;color:#6b6157"></span></div>
      <div class="hint" data-k="srcHint"></div></div>
    <div class="sec two">
      <div><div class="lbl">Coffee on shelf</div><div class="big" data-k="shelf"></div><div class="bar"><i data-k="shelfBar"></i></div></div>
      <div><div class="lbl">Cup quality</div><div data-k="q"></div><div class="hint" data-k="qhint"></div></div></div>
    <div class="sec two">
      <div><div class="lbl">Reputation</div><div class="big" data-k="rep"></div><div class="bar g"><i data-k="repBar"></i></div></div>
      <div><div class="lbl">Customers / min</div><div class="big" data-k="cpm"></div><div class="hint" data-k="cpmHint"></div></div></div>
    <div class="sec"><div class="row"><span>Running costs</span><span data-k="costs"></span></div>
      <div class="hint">Rent${S.cafe.staff.length ? ', wages' : ''}${S.roastery ? ' and roastery upkeep' : ''} are paid continuously.</div></div>`;
}
function bindCafeInfo() {
  panel.querySelectorAll('[data-pb]').forEach(b => b.onclick = () => {
    const m = S.cafe.menu.espresso; m.price = Math.max(20, Math.min(250, m.price + (b.dataset.pb === '+' ? 5 : -5)));
    setK('price-espresso', `${m.price} Kč`); updateDrinkBars();
  });
  return () => {
    const c = S.cafe, src = curSource();
    updateDrinkBars();
    setK('srcName', src.name.toUpperCase()); setK('srcQ', beans(src.q));
    setK('srcPrice', src.price ? `${src.price} Kč / portion` : S.supply.src === 'roastery' ? 'own roast' : 'free');
    setK('srcHint', S.supply.src === 'automat' ? 'Free, but bad. Customers notice — it keeps your reputation low.' : S.supply.src === 'roastery' ? 'Delivered by your own van.' : SUPPLIERS.find(s => s.id === S.supply.src).desc);
    setK('shelf', `${Math.floor(c.shelf)}<small style="font-size:16px;opacity:.6"> / ${shelfCap()}</small>`);
    barK('shelfBar', c.shelf / shelfCap());
    const sb = panel.querySelector('[data-k=shelfBar]'); if (sb) sb.parentElement.classList.toggle('r', c.shelf < 4);
    setK('q', beans(serveQ())); setK('qhint', `${serveQ().toFixed(1)} of 5`);
    setK('rep', repPct() + '%'); barK('repBar', c.rep / 1.17);
    setK('cpm', (salesRate() * 60).toFixed(1));
    const raw = rawDemand(), cap = serviceCap();
    setK('cpmHint', raw > cap * 1.02 ? `<span style="color:#c96a4a">${(raw * 60).toFixed(1)} want coffee · you can serve ${(cap * 60).toFixed(1)}</span>` : `you could serve ${(cap * 60).toFixed(1)}`);
    setK('costs', `−${fmt(costPerSec() * 60)} Kč / min`);
  };
}
function menuHTML() {
  const ids = Object.keys(DRINKS).filter(drinkAvailable);
  const locked = Object.keys(DRINKS).filter(id => !drinkAvailable(id) && DRINKS[id].needs);
  return `<div class="sec"><div class="lbl"><span>Drinks on the menu</span><span data-k="slots"></span></div>
    ${ids.map(id => {
      const d = DRINKS[id], m = S.cafe.menu[id] || (S.cafe.menu[id] = { on: false, price: d.fair });
      return `<div class="drink ${m.on ? '' : 'off'}" data-drink="${id}">
        <button class="chk ${m.on ? 'on' : ''}" data-act="toggle" aria-label="On menu"></button>
        <div><b>${d.name}</b><small>${d.shots ? d.shots + (d.shots > 1 ? ' shots' : ' shot') : 'no coffee'} · costs ${d.extra} Kč · fair ${d.fair} Kč</small>
          <div class="bar" style="height:5px;margin-top:6px"><i data-k="attr-${id}"></i></div></div>
        <div class="pr"><button data-act="minus">−</button><span data-k="price-${id}">${m.price} Kč</span><button data-act="plus">+</button></div></div>`;
    }).join('')}
    ${locked.length ? `<div class="hint" style="margin-top:10px">More drinks: ${locked.map(id => `${DRINKS[id].name} (${EQUIP[DRINKS[id].needs].name}${DRINKS[id].needLvl ? ' lvl ' + DRINKS[id].needLvl : ''})`).join(', ')}.</div>` : ''}
    <div class="hint">More drinks bring more customers. The bar shows how attractive your price is.</div></div>`;
}
function bindMenu() {
  panel.querySelectorAll('[data-drink]').forEach(row => {
    const id = row.dataset.drink, m = S.cafe.menu[id];
    row.querySelector('[data-act=toggle]').onclick = () => {
      if (!m.on && menuCount() >= menuSlots()) { toast('THE MENU BOARD IS FULL · MORE SEATING = BIGGER MENU', true); return; }
      if (m.on && menuCount() <= 1) { toast('KEEP AT LEAST ONE DRINK ON THE MENU', true); return; }
      m.on = !m.on; refreshPanel();
    };
    row.querySelector('[data-act=minus]').onclick = () => { m.price = Math.max(20, m.price - 5); setK(`price-${id}`, `${m.price} Kč`); updateDrinkBars(); };
    row.querySelector('[data-act=plus]').onclick = () => { m.price = Math.min(250, m.price + 5); setK(`price-${id}`, `${m.price} Kč`); updateDrinkBars(); };
  });
  return () => { setK('slots', `${menuCount()} / ${menuSlots()}`); updateDrinkBars(); };
}
function updateDrinkBars() {
  for (const id of Object.keys(DRINKS)) {
    const m = S.cafe.menu[id]; if (!m || !drinkAvailable(id)) continue;
    const a = priceAttr(DRINKS[id], m), n = panel.querySelector(`[data-k="attr-${id}"]`);
    if (!n) continue;
    n.style.width = Math.min(100, a / 2 * 100) + '%';
    n.style.background = a < 0.5 ? '#c96a4a' : a < 0.9 ? '#d9a95b' : '#4c8a3f';
  }
}
function supplyHTML() {
  const rows = SUPPLIERS.map(sp => `<div class="rs ${supplierOpen(sp) ? '' : 'locked'}" data-sup="${sp.id}"><div><span class="cat">${sp.from}</span><b>${sp.name}</b>
      <small>${sp.desc}<br>${beans(sp.q)} · ${sp.price ? sp.price + ' Kč per portion + ' + sp.fee + ' Kč delivery' : 'free'}${supplierOpen(sp) ? '' : ` · <b style="display:inline;color:#8e2f22">needs ${sp.rep}% reputation</b>`}</small></div>
      <div><button class="btn ${S.supply.src === sp.id ? 'ghost' : ''}" data-use="${sp.id}" ${supplierOpen(sp) && S.supply.src !== sp.id ? '' : 'disabled'}>${S.supply.src === sp.id ? 'IN USE ✓' : 'USE'}</button></div></div>`).join('');
  const own = S.roastery ? `<div class="rs" data-sup="roastery"><div><span class="cat">Zábrdovice</span><b>Your roastery</b><small>Your own roast, delivered by your van.<br>${beans(R().roastedQ)}</small></div>
      <div><button class="btn ${S.supply.src === 'roastery' ? 'ghost' : ''}" data-use="roastery" ${S.supply.src === 'roastery' ? 'disabled' : ''}>${S.supply.src === 'roastery' ? 'IN USE ✓' : 'USE'}</button></div></div>` : '';
  return `<div class="sec"><div class="lbl"><span>Delivery</span><span data-k="courier"></span></div>
      ${S.supply.src === 'roastery' ? '<div class="hint">Your van keeps the shelf full automatically.</div>' : `<div class="row"><button class="btn" data-k="orderNow">Order now</button>
      <div class="row" style="gap:10px"><span style="font-size:11px;letter-spacing:.16em;color:#6b6157">AUTO-ORDER</span><button class="toggle" data-k="auto"></button></div></div>
      <div class="hint">Auto-order sends the courier when the shelf drops below 40%. If you can't afford your supplier, the free Automat Blend comes instead.</div>`}</div>
    <div class="sec"><div class="lbl"><span>Suppliers</span><span>reputation ${repPct()}%</span></div>${own}${rows}
      <div class="hint">Better coffee → better reputation → better suppliers will work with you.</div></div>`;
}
function bindSupply() {
  panel.querySelectorAll('[data-use]').forEach(b => b.onclick = () => { S.supply.src = b.dataset.use; if (b.dataset.use !== 'roastery' && !S.supply.order) placeOrder(b.dataset.use, true); toast(`COFFEE NOW FROM ${b.dataset.use === 'roastery' ? 'YOUR ROASTERY' : SUPPLIERS.find(s => s.id === b.dataset.use).name.toUpperCase()}`); save(); refreshPanel(); });
  const on = panel.querySelector('[data-k=orderNow]');
  if (on) on.onclick = () => {
    const r = placeOrder(S.supply.src, false);
    if (r !== 'ok') toast({ busy: 'THE COURIER IS ALREADY ON THE WAY', full: 'THE SHELF IS ALREADY FULL', money: 'NOT ENOUGH MONEY', locked: 'THIS SUPPLIER WON\'T SELL TO YOU YET' }[r], true);
  };
  const at = panel.querySelector('[data-k=auto]');
  if (at) at.onclick = () => { S.supply.auto = !S.supply.auto; panelUpdate(); };
  return () => {
    const o = S.supply.order;
    setK('courier', o ? (o.st === 'in' ? 'COURIER ON THE WAY' : o.st === 'unload' ? 'UNLOADING' : 'COURIER LEAVING') : S.supply.src === 'roastery' ? 'OWN VAN' : 'NO DELIVERY RUNNING');
    if (at) at.classList.toggle('on', S.supply.auto);
  };
}
function equipHTML() {
  return `<div class="sec"><div class="lbl"><span>Buy for ${S.cafe.name}</span></div>${Object.entries(EQUIP).map(([k, E]) => {
    const lvl = eq(k), next = E.levels[lvl + 1];
    return `<div class="upg"><div><b>${E.name}</b><span>${E.levels[lvl].label}${next ? ` → <b style="display:inline;font-weight:600;letter-spacing:0;text-transform:none">${next.label}</b>` : ''}</span></div>
      ${next ? `<button class="btn" data-eq="${k}">${fmt(next.cost)} Kč</button>` : '<span style="font-size:11px;letter-spacing:.16em">MAX</span>'}</div>`;
  }).join('')}</div>`;
}
function bindEquip() {
  panel.querySelectorAll('[data-eq]').forEach(b => b.onclick = () => {
    const k = b.dataset.eq, next = EQUIP[k].levels[eq(k) + 1];
    if (!next || S.money < next.cost) return;
    S.money -= next.cost; S.stats.invested += next.cost; S.stats.equipBought++; S.cafe.equip[k]++;
    for (const id of Object.keys(DRINKS)) if (drinkAvailable(id) && !S.cafe.menu[id]) S.cafe.menu[id] = { on: menuCount() < menuSlots(), price: DRINKS[id].fair };
    toast(`BOUGHT · ${next.label.toUpperCase()}`); save(); refreshPanel();
  });
  return () => panel.querySelectorAll('[data-eq]').forEach(b => { const n = EQUIP[b.dataset.eq].levels[eq(b.dataset.eq) + 1]; b.disabled = !n || S.money < n.cost; });
}
function staffHTML() {
  const hired = staffDefs(), cand = STAFF.filter(s => !hasStaff(s.id));
  const card = (s, isHired) => `<div class="staff" data-staff="${s.id}">${avatar(s.look)}<div><b>${s.name}</b><small>${s.perkText}<br>serves ${(s.skill * 60).toFixed(1)}/min · wage ${fmt(s.wage * 60)} Kč/min</small></div>
    ${isHired ? `<button class="btn ghost" data-fire="${s.id}">Let go</button>` : `<button class="btn" data-hire="${s.id}">Hire · ${fmt(s.hire)} Kč</button>`}</div>`;
  return `<div class="sec"><div class="lbl"><span>Your team</span><span>${hired.length} / ${staffMax()}</span></div>
      ${hired.length ? hired.map(s => card(s, true)).join('') : '<div class="hint">Right now you make every coffee yourself (6/min).</div>'}</div>
    <div class="sec"><div class="lbl">Looking for work</div>${cand.map(s => card(s, false)).join('')}
      <div class="hint">More seating = room for more baristas.</div></div>`;
}
function bindStaff() {
  panel.querySelectorAll('[data-hire]').forEach(b => b.onclick = () => {
    const s = STAFF.find(x => x.id === b.dataset.hire);
    if (S.cafe.staff.length >= staffMax()) { toast('NO ROOM BEHIND THE COUNTER · BUY MORE SEATING', true); return; }
    if (S.money < s.hire) { toast('NOT ENOUGH MONEY', true); return; }
    S.money -= s.hire; S.cafe.staff.push(s.id); toast(`${s.name.toUpperCase()} JOINED ${S.cafe.name}!`); save(); refreshPanel();
  });
  panel.querySelectorAll('[data-fire]').forEach(b => b.onclick = () => { S.cafe.staff = S.cafe.staff.filter(x => x !== b.dataset.fire); save(); refreshPanel(); });
  return () => panel.querySelectorAll('[data-hire]').forEach(b => { const s = STAFF.find(x => x.id === b.dataset.hire); b.disabled = S.money < s.hire || S.cafe.staff.length >= staffMax(); });
}

// --- plot ---
BUILD.plot = {
  html: () => {
    const can = feat('roastery') && !S.roastery;
    return head(plotIcon, 'FREE PLOT', can ? 'FOR SALE' : 'NOT FOR SALE YET') + `<div class="sec">${can
      ? `<div class="hint" style="font-size:14px;color:#2b241f">Build your own roastery here. It comes with a small roasting machine and an old van. Your coffee, your rules.</div>
         <div class="preview"><div><b>ROASTERY</b><small style="font-size:11px;color:#6b6157">upkeep ${fmt(ROASTERY_UPKEEP * 60)} Kč / min</small></div><b>${fmt(ROASTERY_PRICE)} Kč</b></div>
         <button class="btn" style="width:100%;margin-top:12px;padding:15px" data-k="buyPlot">Build roastery here</button>`
      : `<div class="hint">${S.roastery ? 'More cafés are coming in the network update.' : 'Keep growing. A goal will let you build your own roastery here.'}</div>`}</div>`;
  },
  bind() {
    const b = panel.querySelector('[data-k=buyPlot]');
    if (b) b.onclick = () => {
      if (S.money < ROASTERY_PRICE) { toast('NOT ENOUGH MONEY', true); return; }
      S.money -= ROASTERY_PRICE; S.stats.invested += ROASTERY_PRICE;
      S.roastery = newRoastery(panelArg); RROUTE = roasteryRoute(panelArg);
      S.coach.push({ f: 'roasteryBuilt', i: 0 });
      toast('YOUR ROASTERY IS OPEN!'); save(); closePanel();
    };
    return () => { if (b) b.disabled = S.money < ROASTERY_PRICE; };
  },
};

// --- roastery ---
BUILD.roastery = {
  html: () => head(roastIcon, 'ROASTERY', '<span data-k="status"></span>') + tabs([['roast', 'ROASTING'], ['blend', 'BEANS'], ['equip', 'EQUIPMENT']]) + ({ roast: roastHTML, blend: blendHTML, equip: rEquipHTML }[panelTab])(),
  bind: () => ({ roast: bindRoast, blend: bindBlend, equip: bindREquip }[panelTab])(),
};
function roastStatus() {
  const r = R(), batch = rBatch(), parts = blendParts(r.blend);
  const enough = parts.every(([o, f]) => (r.green[o] || 0) >= batch * f - 1e-6);
  setK('status', !enough ? 'NO GREEN BEANS' : r.roasted + batch > rRoastCap() ? 'STORE FULL · WAITING FOR THE VAN' : 'ROASTING');
}
function roastHTML() {
  return `${S.supply.src !== 'roastery' ? `<div class="sec"><div class="hint" style="color:#8e2f22">${S.cafe.name} still buys coffee from a supplier.</div><button class="btn" style="width:100%;margin-top:8px" data-k="useOwn">Supply ${S.cafe.name} from here</button></div>` : ''}
    <div class="sec"><div class="lbl"><span>Now roasting</span><span data-k="batchInfo"></span></div>
      <div class="preview" style="margin-top:0"><div><b data-k="blendName"></b><small style="font-size:11px;color:#6b6157;letter-spacing:.1em" data-k="blendSub"></small></div><div data-k="blendQ"></div></div>
      <div class="bar" style="margin-top:12px"><i data-k="progBar"></i></div></div>
    <div class="sec"><div class="lbl"><span>Flame</span><span data-k="flameInfo"></span></div>
      <div class="seg">${Object.entries(FLAMES).map(([k, f]) => `<button data-flame="${k}">${f.label}</button>`).join('')}</div>
      <div class="hint">Low flame: slower, +0.5★. High flame: faster, −0.5★.</div></div>
    <div class="sec"><div class="lbl"><span>Green beans</span><span data-k="greenTot"></span></div><div data-k="stock"></div>
      <div class="row" style="margin-top:8px"><span style="font-size:11px;letter-spacing:.16em;color:#6b6157">AUTO-BUY GREEN BEANS</span><button class="toggle" data-k="auto"></button></div></div>
    <div class="sec two">
      <div><div class="lbl">Roasted, waiting</div><div class="big" data-k="roasted"></div><div class="bar"><i data-k="roastBar"></i></div></div>
      <div><div class="lbl">Roasted quality</div><div data-k="rq"></div></div></div>`;
}
function bindRoast() {
  const r = R();
  const uo = panel.querySelector('[data-k=useOwn]');
  if (uo) uo.onclick = () => { S.supply.src = 'roastery'; toast(`${S.cafe.name} NOW GETS YOUR OWN ROAST`); save(); refreshPanel(); };
  panel.querySelectorAll('[data-flame]').forEach(b => b.onclick = () => { r.flame = b.dataset.flame; panelUpdate(); });
  panel.querySelector('[data-k=auto]').onclick = () => { r.autoBuy = !r.autoBuy; panelUpdate(); };
  let sig0 = '';
  return () => {
    roastStatus();
    const F = FLAMES[r.flame];
    panel.querySelectorAll('[data-flame]').forEach(b => b.classList.toggle('on', b.dataset.flame === r.flame));
    setK('flameInfo', `${rBatch()} every ${F.time}s`);
    setK('batchInfo', `${Math.round(r.prog * 100)}%`); barK('progBar', r.prog);
    setK('blendName', blendName(r.blend).toUpperCase());
    setK('blendSub', blendParts(r.blend).map(([o, f]) => `${ORIGINS[o].name} ${Math.round(f * 100)}%`).join(' · ') + ' · ' + ROASTS[r.blend.roast]);
    setK('blendQ', beans(blendQuality(r.blend)));
    setK('greenTot', `${Math.floor(greenTotal())} / ${rStore()}`);
    const ids = Object.keys(ORIGINS).filter(o => (r.green[o] || 0) > 0 || blendParts(r.blend).some(p => p[0] === o));
    const sig = ids.map(o => Math.floor(r.green[o] || 0) + ':' + sackPrice(o) + ':' + (S.money >= sackPrice(o))).join();
    if (sig !== sig0) {
      sig0 = sig;
      setK('stock', ids.map(o => `<div class="stock"><i style="background:${ORIGINS[o].color}"></i><div><b style="font-size:12.5px;letter-spacing:.1em">${ORIGINS[o].name.toUpperCase()}</b> <small style="color:#6b6157">${Math.floor(r.green[o] || 0)}</small></div><span></span><button class="btn" data-buy="${o}" ${S.money < sackPrice(o) ? 'disabled' : ''}>+50 · ${fmt(sackPrice(o))} Kč</button></div>`).join(''));
      panel.querySelectorAll('[data-buy]').forEach(b => b.onclick = () => {
        if (!buySack(b.dataset.buy, false)) toast(greenTotal() + SACK > rStore() ? 'THE BEAN STORE IS FULL' : 'NOT ENOUGH MONEY', true);
        sig0 = ''; panelUpdate();
      });
    }
    panel.querySelector('[data-k=auto]').classList.toggle('on', r.autoBuy);
    setK('roasted', `${Math.floor(r.roasted)}<small style="font-size:16px;opacity:.6"> / ${rRoastCap()}</small>`);
    barK('roastBar', r.roasted / rRoastCap());
    setK('rq', beans(r.roastedQ));
  };
}
let draft = null;
function blendHTML() {
  const r = R();
  if (!draft) draft = JSON.parse(JSON.stringify(r.blend));
  const canBlend = r.equip.lab >= 1;
  return `<div class="sec"><div class="lbl"><span>${canBlend ? 'Origins · up to 3' : 'Origin'}</span><span data-k="sum"></span></div>
    ${Object.keys(ORIGINS).map(o => { const O = ORIGINS[o], open = originOpen(o); return `<div class="origin ${open ? '' : 'locked'}" data-o="${o}" style="${open ? '' : 'opacity:.45'}"><i style="background:${O.color}"></i>
      <div><b>${O.name.toUpperCase()}</b><small>${O.country} · ${O.flavor} · best ${ROASTS[O.ideal].toLowerCase()} · ${O.q}★ · ${O.price} Kč${open ? '' : ` · needs ${O.rep}% rep${O.lab ? ' + lab lvl ' + O.lab : ''}`}</small>
      ${canBlend && open ? `<input type="range" min="0" max="100" step="5" value="${draft.parts[o] || 0}">` : ''}</div>
      ${canBlend ? `<span data-k="pct-${o}"></span>` : open ? `<button class="chk ${draft.parts[o] ? 'on' : ''}" data-pick="${o}"></button>` : '<span></span>'}</div>`; }).join('')}
    ${canBlend ? '' : '<div class="hint">Build the <b>Cupping lab</b> to mix up to 3 origins.</div>'}</div>
    <div class="sec"><div class="lbl"><span>Roast level</span><span data-k="roastName"></span></div>
      <div class="roastbar">${ROAST_COLORS.map((c, i) => `<button data-roast="${i}" style="background:${c}" aria-label="${ROASTS[i]}"></button>`).join('')}</div>
      <div class="hint">Each origin tastes best at its own roast level.</div></div>
    <div class="sec"><div class="preview"><div><b data-k="dName"></b><small style="font-size:11px;color:#6b6157;letter-spacing:.1em" data-k="dCost"></small></div><div data-k="dQ"></div></div>
      <button class="btn" style="width:100%;margin-top:12px;padding:15px" data-k="apply">Roast this</button></div>`;
}
function bindBlend() {
  const r = R(), canBlend = r.equip.lab >= 1;
  panel.querySelectorAll('[data-o] input').forEach(inp => inp.oninput = () => {
    const o = inp.closest('[data-o]').dataset.o, v = +inp.value;
    const others = Object.entries(draft.parts).filter(([k, x]) => k !== o && x > 0).length;
    if (v > 0 && !(draft.parts[o] > 0) && others >= 3) { inp.value = 0; toast('A BLEND CAN HAVE AT MOST 3 ORIGINS', true); return; }
    draft.parts[o] = v; panelUpdate();
  });
  panel.querySelectorAll('[data-pick]').forEach(b => b.onclick = () => { draft.parts = { [b.dataset.pick]: 100 }; openPanel('roastery', 'blend', true); });
  panel.querySelectorAll('[data-roast]').forEach(b => b.onclick = () => { draft.roast = +b.dataset.roast; panelUpdate(); });
  panel.querySelector('[data-k=apply]').onclick = () => {
    if (!blendParts(draft).length) { toast('PICK AT LEAST ONE ORIGIN', true); return; }
    const clean = { parts: {}, roast: draft.roast };
    for (const [o, f] of blendParts(draft)) { clean.parts[o] = Math.round(f * 100); if (r.green[o] === undefined) r.green[o] = 0; }
    r.blend = clean; r.prog = 0; draft = null;
    toast(`NOW ROASTING · ${blendName(r.blend).toUpperCase()}`); save(); openPanel('roastery', 'roast');
  };
  return () => {
    roastStatus();
    const parts = blendParts(draft);
    if (canBlend) {
      setK('sum', parts.length ? `${parts.length} origin${parts.length > 1 ? 's' : ''}` : 'empty');
      for (const o of Object.keys(ORIGINS)) { const f = parts.find(p => p[0] === o); setK(`pct-${o}`, f ? Math.round(f[1] * 100) + '%' : '—'); }
    }
    panel.querySelectorAll('[data-roast]').forEach(b => b.classList.toggle('on', +b.dataset.roast === draft.roast));
    setK('roastName', ROASTS[draft.roast]); setK('dName', blendName(draft).toUpperCase());
    const cost = parts.reduce((a, [o, f]) => a + f * ORIGINS[o].price, 0);
    setK('dCost', `${cost.toFixed(1)} Kč per portion · ${FLAMES[r.flame].label.toLowerCase()} flame`);
    setK('dQ', beans(blendQuality(draft)));
  };
}
function rEquipHTML() {
  const r = R();
  return `<div class="sec"><div class="lbl">Roastery equipment</div>${Object.entries(R_EQUIP).map(([k, E]) => {
    const lvl = r.equip[k], next = E.levels[lvl + 1];
    return `<div class="upg"><div><b>${E.name}</b><span>${E.levels[lvl].label}${next ? ` → <b style="display:inline;font-weight:600;letter-spacing:0;text-transform:none">${next.label}</b>` : ''}</span></div>
      ${next ? `<button class="btn" data-req="${k}">${fmt(next.cost)} Kč</button>` : '<span style="font-size:11px;letter-spacing:.16em">MAX</span>'}</div>`;
  }).join('')}<div class="hint">You only need the roasting machine. Everything else is a bonus.</div></div>`;
}
function bindREquip() {
  const r = R();
  panel.querySelectorAll('[data-req]').forEach(b => b.onclick = () => {
    const k = b.dataset.req, next = R_EQUIP[k].levels[r.equip[k] + 1];
    if (!next || S.money < next.cost) return;
    S.money -= next.cost; S.stats.invested += next.cost; r.equip[k]++;
    toast(`BOUGHT · ${next.label.toUpperCase()}`); save(); refreshPanel();
  });
  return () => { roastStatus(); panel.querySelectorAll('[data-req]').forEach(b => { const n = R_EQUIP[b.dataset.req].levels[r.equip[b.dataset.req] + 1]; b.disabled = !n || S.money < n.cost; }); };
}

// --- goals ---
const goalIcon = `<svg viewBox="0 0 52 52" width="52"><circle cx="26" cy="26" r="24" fill="#2b241f"/><circle cx="26" cy="26" r="13" fill="none" stroke="#d9a95b" stroke-width="3"/><circle cx="26" cy="26" r="5" fill="#d9a95b"/></svg>`;
BUILD.goals = {
  html: () => {
    ensureDaily();
    const g = GOALS[S.goal];
    return head(goalIcon, 'GOALS', `${S.goal} / ${GOALS.length} COMPLETED`)
      + `<div class="sec"><div class="lbl">Main goal</div>${g ? `<div class="goal"><b>${g.text}</b><div class="bar g"><i data-k="gbar"></i></div>
        <div class="row"><span style="font-size:12px;color:#6b6157">Reward ${fmt(g.reward)} Kč${g.unlock ? ' + unlocks ' + g.unlock.map(f => FEATURE_NAMES[f]).join(' & ') : ''}</span><button class="btn" data-k="gclaim">Claim</button></div></div>` : '<div class="hint">All goals done — more are coming.</div>'}</div>
      ${feat('daily') ? `<div class="sec"><div class="lbl"><span>Today</span><span data-k="reset"></span></div>
        ${S.daily.tasks.map((t, i) => { const Pd = DAILY_POOL.find(p => p.id === t.id); return `<div class="goal"><b>${Pd.text(t.n)}</b><div class="bar"><i data-k="d${i}"></i></div>
          <div class="row"><span style="font-size:12px;color:#6b6157" data-k="dt${i}"></span><button class="btn" data-daily="${i}">${t.claimed ? 'Claimed ✓' : 'Claim ' + fmt(t.reward) + ' Kč'}</button></div></div>`; }).join('')}
        <div class="hint">New daily tasks every midnight.</div></div>` : ''}`;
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
      if (feat('daily')) {
        S.daily.tasks.forEach((t, i) => {
          const p = dailyProgress(t); barK(`d${i}`, p); setK(`dt${i}`, `${Math.floor(Math.max(0, p) * 100)}%`);
          const b = panel.querySelector(`[data-daily="${i}"]`); if (b) b.disabled = t.claimed || p < 1;
        });
        const now = new Date(), mid = new Date(now); mid.setHours(24, 0, 0, 0);
        setK('reset', 'resets in ' + fmtDur((mid - now) / 1000));
      }
    };
  },
};

// ---------- modal ----------
const modal = $('#modal');
function showModal(html, bind) { modal.innerHTML = `<div class="card">${html}</div>`; modal.classList.remove('hidden'); if (bind) bind(modal); }
function hideModal() { modal.classList.add('hidden'); }
function welcomeBack(r) {
  showModal(`<h2>WELCOME BACK</h2><p>You were away for ${fmtAway(r.secs)}. ${S.cafe.name} kept brewing at half pace.</p>
    <div class="stats"><div><b>${fmt(r.cups)}</b><span>Cups sold</span></div><div><b>${r.money >= 0 ? '+' : ''}${fmt(r.money)}</b><span>Kč net</span></div></div>
    ${r.secs >= MAX_OFFLINE ? '<p style="font-size:12px">Away time is counted up to 8 hours.</p>' : ''}
    <button class="btn" data-ok>Collect</button>`, m => { m.querySelector('[data-ok]').onclick = hideModal; });
}
$('#menu-btn').onclick = menu;
$('#goals-btn').onclick = () => panelKind === 'goals' ? closePanel() : openPanel('goals');
$('#stats-btn').onclick = () => panelKind === 'stats' ? closePanel() : openPanel('stats');
$('#board-btn').onclick = () => { if (panelKind === 'board') return closePanel(); boardData = null; boardTried = false; openPanel('board', 'friends'); };
$('#event').onclick = () => { const E = curEvent(); if (E) toast(`${E.icon} ${E.name.toUpperCase()} · ${E.desc.toUpperCase()}`); };
modal.addEventListener('click', e => { if (e.target === modal) hideModal(); });
document.querySelectorAll('[data-speed]').forEach(b => b.onclick = () => { S.speed = +b.dataset.speed; updateSpeedUI(); });
function updateSpeedUI() { document.querySelectorAll('[data-speed]').forEach(b => b.classList.toggle('on', +b.dataset.speed === S.speed)); }

// ---------- coach: arrows + spotlight tutorial ----------
const TUT_STEPS = [
  { target: 'cafe',                 text: 'This is SGØK, your café. Tap it.', done: () => panelKind === 'cafe' },
  { target: '[data-k="priceBox"]',  text: 'Customers pay this for an espresso. Near the fair price, more of them come.', ok: true, need: 'cafe' },
  { target: '[data-k="sourceBox"]', text: 'Your coffee comes from Automat Blend. It\'s free — and pretty bad.', ok: true, need: 'cafe' },
  { target: '.p-close',             text: 'Close the café.', done: () => !panelKind },
  { target: 'courier',              text: 'A courier brings the free coffee whenever your shelf runs low.', ok: true },
  { target: '#goals-btn',           text: 'Goals unlock new parts of the game. Tap Goals.', done: () => panelKind === 'goals' },
  { target: '.goal',                text: 'Sell 20 cups, then come back and claim your reward.', ok: true, need: 'goals' },
];
const FEATURE_COACH = {
  supply: [
    { target: 'cafe', text: 'Real roasters will sell to you now. Tap your café.', done: () => panelKind === 'cafe' },
    { target: '[data-tab="supply"]', text: 'Open the COFFEE tab.', done: () => panelKind === 'cafe' && panelTab === 'supply', need: 'cafe' },
    { target: '[data-sup="zelnak"]', text: 'Switch to Zelňák Roasters. Better coffee → better reputation → even better suppliers.', ok: true, need: 'cafe' },
  ],
  menu: [
    { target: 'cafe', text: 'New: the drinks menu. Tap your café.', done: () => panelKind === 'cafe' },
    { target: '[data-tab="menu"]', text: 'Open the MENU tab.', done: () => panelKind === 'cafe' && panelTab === 'menu', need: 'cafe' },
    { target: '[data-drink="americano"]', text: 'Americano is on the menu. Tick drinks on or off and set prices.', ok: true, need: 'cafe' },
  ],
  equipment: [
    { target: 'cafe', text: 'The shop is open. Tap your café.', done: () => panelKind === 'cafe' },
    { target: '[data-tab="equip"]', text: 'Open the SHOP tab.', done: () => panelKind === 'cafe' && panelTab === 'equip', need: 'cafe' },
    { target: '[data-eq="grinder"]', text: 'Buy things for SGØK. A burr grinder makes every cup better.', ok: true, need: 'cafe' },
  ],
  staff: [
    { target: 'cafe', text: 'You can hire baristas now. Tap your café.', done: () => panelKind === 'cafe' },
    { target: '[data-tab="staff"]', text: 'Open the STAFF tab.', done: () => panelKind === 'cafe' && panelTab === 'staff', need: 'cafe' },
    { target: '[data-staff="anicka"]', text: 'Anička and Barbora are looking for work. Baristas serve more customers.', ok: true, need: 'cafe' },
  ],
  daily: [{ target: '#goals-btn', text: 'Daily tasks unlocked. Three new ones every day in Goals.', ok: true }],
  roastery: [
    { target: 'plot', text: 'Time for your own roastery. Tap a free plot.', done: () => panelKind === 'plot' },
    { target: '[data-k="buyPlot"]', text: 'Build it here when you have the money. You can pick any free plot.', ok: true, need: 'plot' },
  ],
  roasteryBuilt: [
    { target: 'roastery', text: 'Your roastery! Tap it.', done: () => panelKind === 'roastery' },
    { target: '[data-k="useOwn"]', text: 'Supply SGØK with your own roast. Your van will deliver it.', ok: true, need: 'roastery' },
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
function advanceStep() { if (S.tut < TUT_STEPS.length) S.tut++; else if (S.coach[0]) S.coach[0].i++; save(); }
bubbleBtn.onclick = () => advanceStep();
function targetRect(t) {
  const k = VW / cam.w;
  const around = (x, y, r, round) => { const p = toScreen(x, y); return { x: p.x - r * k, y: p.y - r * k, w: 2 * r * k, h: 2 * r * k, round }; };
  if (t === 'cafe') return around(CAFE.x, CAFE.y, 62, true);
  if (t === 'roastery') { if (!R()) return null; const c = plotCenter(R().plot); return around(c.x, c.y, 85); }
  if (t === 'plot') { const k0 = PLOTS.findIndex((_, i) => !R() || R().plot !== i); const c = plotCenter(k0); return around(c.x, c.y, 60, true); }
  if (t === 'courier') { const o = S.supply.order; if (!o) return around(CAFE.door[0], CAFE.door[1], 50, true); const v = pointOn(COURIER_ROUTE, o.pos); return around(v.x, v.y, 36, true); }
  const n = document.querySelector(t);
  if (!n || n.offsetParent === null) return null;
  let r = n.getBoundingClientRect(); if (!r.width) return null;
  if (panel.contains(n) && scrolledFor !== t + coachSig) {   // bring the target into view inside the panel once
    scrolledFor = t + coachSig;
    const pr = panel.getBoundingClientRect();
    if (r.top < pr.top + 10 || r.bottom > pr.bottom - 10) { panel.scrollTop += r.top - pr.top - pr.height / 3; r = n.getBoundingClientRect(); }
  }
  return { x: r.left - 6, y: r.top - 6, w: r.width + 12, h: r.height + 12, inPanel: panel.contains(n) };
}
let scrolledFor = '';
let coachSig = '';
function renderCoach() {
  let step = currentStep();
  if (!step || !modal.classList.contains('hidden')) { coachEl.classList.add('hidden'); return; }
  if (step.done && step.done()) { advanceStep(); step = currentStep(); if (!step) { coachEl.classList.add('hidden'); return; } }
  let target = step.target, text = step.text, ok = !!step.ok;
  if (step.need && panelKind !== step.need) {
    target = step.need === 'goals' ? '#goals-btn' : step.need;
    text = `Tap the ${step.need === 'cafe' ? 'café' : step.need} to continue.`; ok = false;
  } else if (!step.need && panelKind && ['cafe', 'roastery', 'plot', 'courier'].includes(target) && (VW < 900 || VH > VW)) {
    target = '.p-close'; text = 'Close this panel first.'; ok = false;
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
  const cx = r.x + r.w / 2, cy = r.y + r.h / 2, bob = Math.sin(performance.now() / 180) * 5;
  bubbleEl.style.width = bw + 'px';
  if (r.inPanel && r.x > bw + 50) {               // panel on the right (landscape): bubble to the left of the target
    bubbleEl.style.left = (r.x - bw - 40) + 'px';
    bubbleEl.style.top = Math.max(10, Math.min(VH - bh - 10, cy - bh / 2)) + 'px';
    arrowEl.style.transform = `translate(${r.x - 30 + bob}px, ${cy - 9}px) rotate(90deg)`;
    return;
  }
  const below = r.y + r.h + bh + 40 < VH || r.y - bh - 40 < 0;
  bubbleEl.style.left = Math.max(12, Math.min(VW - bw - 12, cx - bw / 2)) + 'px';
  bubbleEl.style.top = Math.max(10, Math.min(VH - bh - 10, below ? r.y + r.h + 30 : r.y - bh - 30)) + 'px';
  arrowEl.style.transform = `translate(${cx - 12}px, ${below ? r.y + r.h + 4 + bob : r.y - 26 - bob}px) rotate(${below ? 0 : 180}deg)`;
}

// ---------- stats, receipts, leaderboard, onboarding, account ----------
const Cloud = window.BeaniesCloud;
function histSale(price) {
  const k = Math.floor(Date.now() / 60000), m = S.hist.m;
  const e = m[k] || (m[k] = [0, 0]); e[0]++; e[1] += price;
}
function histPrune() {
  const k = Math.floor(Date.now() / 60000);
  for (const key of Object.keys(S.hist.m)) if (+key < k - 70) delete S.hist.m[key];
}
function histLong() {
  const L = S.hist.long;
  L.push([Date.now(), Math.round(companyValue()), S.stats.cups]);
  if (L.length > 1200) S.hist.long = L.filter((_, i) => i % 2 === 0 || i === L.length - 1);
}

// receipts strip
const receiptsEl = $('#receipts'), receiptQ = [];
let receiptDirty = false;
function addReceipt(id, price) {
  const staff = staffDefs(), who = staff.length ? staff[Math.floor(Math.random() * staff.length)].name : 'You';
  receiptQ.unshift({ name: DRINKS[id].name, price, who });
  if (receiptQ.length > 4) receiptQ.length = 4;
  receiptDirty = true;
}
function renderReceipts() {
  receiptsEl.classList.toggle('hidden', S.tut < 5 || !receiptQ.length);
  receiptsEl.classList.toggle('closed', !S.ui.receipts);
  if (!receiptDirty) return; receiptDirty = false;
  receiptsEl.querySelector('.list').innerHTML = receiptQ.map((r, i) => `<div class="rc" style="opacity:${1 - i * 0.2}"><span>${r.name.toUpperCase()}</span><span>${r.price} KČ</span><small>${r.who.toUpperCase()}</small></div>`).join('');
}
receiptsEl.onclick = () => { S.ui.receipts = !S.ui.receipts; renderReceipts(); };

// stats panel
const statIcon = `<svg viewBox="0 0 52 52" width="52"><circle cx="26" cy="26" r="24" fill="#2b241f"/><rect x="15" y="28" width="5" height="10" fill="#d9a95b"/><rect x="23.5" y="20" width="5" height="18" fill="#d9a95b"/><rect x="32" y="14" width="5" height="24" fill="#d9a95b"/></svg>`;
BUILD.stats = {
  html: () => head(statIcon, 'STATS', `${S.cafe.name} · ${S.profile ? S.profile.chain.toUpperCase() : ''}`) + `
    <div class="sec"><div class="lbl"><span>Last hour · cups per minute</span><span data-k="hourTot"></span></div><canvas class="chart" data-k="hourChart"></canvas>
      <div class="row hint" style="margin-top:4px"><span>60 min ago</span><span>now</span></div></div>
    <div class="sec"><div class="lbl"><span>Since you started · company value</span><span data-k="growth"></span></div><canvas class="chart" data-k="longChart"></canvas>
      <div class="row hint" style="margin-top:4px"><span data-k="since"></span><span>now</span></div></div>
    <div class="sec two">
      <div><div class="lbl">Cups all time</div><div class="big" data-k="cupsAll"></div></div>
      <div><div class="lbl">Earned all time</div><div class="big" data-k="earnAll" style="font-size:26px"></div></div></div>
    <div class="sec"><div class="lbl">Top drinks</div><div data-k="top"></div></div>`,
  bind() {
    let t0 = 0;
    return () => {
      const now = Date.now(), k = Math.floor(now / 60000);
      const mins = []; let cups = 0, rev = 0;
      for (let i = 59; i >= 0; i--) { const e = S.hist.m[k - i] || [0, 0]; mins.push(e[0]); cups += e[0]; rev += e[1]; }
      setK('hourTot', `${fmt(cups)} cups · ${fmt(rev)} Kč`);
      drawBars(panel.querySelector('[data-k=hourChart]'), mins);
      const L = S.hist.long.concat([[now, Math.round(companyValue()), S.stats.cups]]);
      drawLine(panel.querySelector('[data-k=longChart]'), L.map(p => p[1]));
      setK('growth', `${fmt(companyValue())} Kč`);
      setK('since', new Date(S.created).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' }));
      setK('cupsAll', fmt(S.stats.cups)); setK('earnAll', fmt(S.stats.earned) + ' Kč');
      const tot = Object.values(S.stats.sold).reduce((a, b) => a + b, 0) || 1;
      setK('top', Object.entries(S.stats.sold).sort((a, b) => b[1] - a[1]).slice(0, 5).map(([id, n]) =>
        `<div style="padding:5px 0"><div class="row"><span>${DRINKS[id].name}</span><span>${fmt(n)}×</span></div><div class="bar" style="height:6px;margin-top:4px"><i style="width:${n / tot * 100}%"></i></div></div>`).join('') || '<div class="hint">Nothing sold yet.</div>');
    };
  },
};
function prepCanvas(c) {
  const w = c.clientWidth, h = c.clientHeight, d = Math.min(3, devicePixelRatio || 1);
  if (c.width !== Math.round(w * d)) { c.width = Math.round(w * d); c.height = Math.round(h * d); }
  const x = c.getContext('2d'); x.setTransform(d, 0, 0, d, 0, 0); x.clearRect(0, 0, w, h); return [x, w, h];
}
function drawBars(c, vals) {
  if (!c) return; const [x, w, h] = prepCanvas(c);
  const max = Math.max(4, ...vals), bw = w / vals.length;
  x.strokeStyle = '#2b241f14'; x.lineWidth = 1;
  for (let i = 1; i <= 3; i++) { x.beginPath(); x.moveTo(0, h - h * i / 4); x.lineTo(w, h - h * i / 4); x.stroke(); }
  vals.forEach((v, i) => { const bh = v / max * (h - 6); x.fillStyle = i === vals.length - 1 ? '#8e2f22' : '#d9a95b'; x.fillRect(i * bw + 1, h - bh, Math.max(1, bw - 2), bh); });
  x.fillStyle = '#6b6157'; x.font = '10px Menlo, monospace'; x.fillText(String(max), 2, 10);
}
function drawLine(c, vals) {
  if (!c) return; const [x, w, h] = prepCanvas(c);
  if (vals.length < 2) { x.fillStyle = '#6b6157'; x.font = '12px sans-serif'; x.fillText('Collecting data…', 8, h / 2); return; }
  const max = Math.max(...vals), min = Math.min(0, ...vals), rng = max - min || 1;
  const px = i => i / (vals.length - 1) * w, py = v => h - 4 - (v - min) / rng * (h - 10);
  x.beginPath(); vals.forEach((v, i) => i ? x.lineTo(px(i), py(v)) : x.moveTo(px(i), py(v)));
  x.lineTo(w, h); x.lineTo(0, h); x.closePath(); x.fillStyle = '#d9a95b33'; x.fill();
  x.beginPath(); vals.forEach((v, i) => i ? x.lineTo(px(i), py(v)) : x.moveTo(px(i), py(v)));
  x.strokeStyle = '#8e2f22'; x.lineWidth = 2; x.stroke();
}

// leaderboard panel
const trophyIcon = `<svg viewBox="0 0 52 52" width="52"><circle cx="26" cy="26" r="24" fill="#2b241f"/><path d="M18 15h16v6a8 8 0 0 1-16 0zM26 29v6M20 37h12" stroke="#d9a95b" stroke-width="2.6" fill="none" stroke-linecap="round"/></svg>`;
let boardData = null, boardLoading = false, boardTried = false;
async function loadBoard() {
  if (boardLoading || boardTried) return; boardLoading = true; boardTried = true;
  try { await syncNow(); boardData = await Cloud.leaderboard(); } catch (e) { boardData = null; }
  boardLoading = false; if (panelKind === 'board') refreshPanel();
}
BUILD.board = {
  html: () => {
    const online = Cloud.status === 'online', code = Cloud.profile ? Cloud.profile.friend_code : '…';
    const list = boardData ? (panelTab === 'global' ? boardData.global : boardData.friends) : null;
    return head(trophyIcon, 'LEADERBOARD', 'COMPANY VALUE') + tabs([['friends', 'FRIENDS'], ['global', 'ALL PLAYERS']]) + (!online
      ? `<div class="sec"><div class="hint">Offline — the leaderboard needs an internet connection. Your game is still saved on this device.</div></div>`
      : `<div class="sec">${!list ? '<div class="hint">Loading…</div>' : list.map((p, i) => `<div class="lb ${p.id === boardData.me ? 'me' : ''}"><span class="pos">${i + 1}</span>
          <div><b>${esc(p.nickname)}</b><small>${esc(p.chain)} · ${fmt(p.cups)} cups</small></div><span class="val">${fmt(p.value)} Kč</span></div>`).join('')}
          ${list && list.length < 2 && panelTab !== 'global' ? '<div class="hint">Add friends below to compete with them.</div>' : ''}</div>
        <div class="sec"><div class="lbl"><span>Your friend code</span></div>
          <div class="row"><b style="font-size:24px;letter-spacing:.2em">${code}</b><button class="btn" data-k="share">Invite</button></div></div>
        <div class="sec"><div class="lbl">Add a friend</div>
          <div class="row" style="gap:8px"><input class="inp" data-k="fcode" placeholder="ABC-123" maxlength="7" autocapitalize="characters"><button class="btn" data-k="addf">Add</button></div></div>`);
  },
  bind() {
    if (!boardData && Cloud.status === 'online') loadBoard();
    const sh = panel.querySelector('[data-k=share]');
    if (sh) sh.onclick = async () => {
      const code = Cloud.profile && Cloud.profile.friend_code; if (!code) return;
      const url = location.origin + location.pathname + '?friend=' + code;
      const text = `Come run a coffee chain with me in Beanies! My friend code: ${code}`;
      try { if (navigator.share) await navigator.share({ title: 'Beanies', text, url }); else { await navigator.clipboard.writeText(text + ' ' + url); toast('INVITE LINK COPIED'); } } catch (e) {}
    };
    const ad = panel.querySelector('[data-k=addf]');
    if (ad) ad.onclick = async () => {
      const code = panel.querySelector('[data-k=fcode]').value.trim().toUpperCase(); if (!code) return;
      const r = await Cloud.addFriend(code);
      if (r && r.ok) { toast('FRIEND ADDED!'); boardData = null; boardTried = false; loadBoard(); }
      else toast(r && r.error === 'self' ? 'THAT IS YOUR OWN CODE' : 'NO PLAYER WITH THAT CODE', true);
    };
    return null;
  },
};
const esc = s => String(s || '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

// onboarding: name yourself and your chain
function onboarding() {
  showModal(`<div class="logo">BEANIES</div><p>Your own coffee chain in Brno. First, a few names.</p>
    <label class="fld">Your nickname<input class="inp" data-k="nick" maxlength="20" placeholder="e.g. Milarrdo"></label>
    <label class="fld">Name of your coffee chain<input class="inp" data-k="chain" maxlength="24" placeholder="e.g. SGØK Coffee"></label>
    <label class="fld">Name of your first café<input class="inp" data-k="cafe" maxlength="16" value="${esc(S.cafe.name)}"></label>
    <button class="btn" data-ok>Open the café</button>`, m => {
    m.querySelector('[data-ok]').onclick = () => {
      const nick = m.querySelector('[data-k=nick]').value.trim(), chain = m.querySelector('[data-k=chain]').value.trim(), cafe = m.querySelector('[data-k=cafe]').value.trim();
      if (!nick || !chain) { toast('PICK A NICKNAME AND A CHAIN NAME', true); return; }
      S.profile = { nick, chain }; if (cafe) S.cafe.name = cafe;
      save(); hideModal(); syncNow();
    };
  });
}

// settings + account (from the ☰ menu)
function menu() {
  const email = Cloud.email, online = Cloud.status === 'online';
  showModal(`<div class="logo">BEANIES</div><p>${esc(S.profile ? S.profile.nick : '')} · ${esc(S.profile ? S.profile.chain : '')}</p>
    <div class="stats"><div><b>${fmt(companyValue())}</b><span>Company value Kč</span></div><div><b>${fmt(S.stats.cups)}</b><span>Cups all time</span></div></div>
    <label class="fld">Nickname<input class="inp" data-k="nick" maxlength="20" value="${esc(S.profile ? S.profile.nick : '')}"></label>
    <label class="fld">Coffee chain<input class="inp" data-k="chain" maxlength="24" value="${esc(S.profile ? S.profile.chain : '')}"></label>
    <label class="fld">First café<input class="inp" data-k="cafe" maxlength="16" value="${esc(S.cafe.name)}"></label>
    <button class="btn" data-save>Save names</button>
    <div class="acct"><b>ACCOUNT</b><p>${!online ? 'Offline — progress is saved on this device.' : email ? `Linked to ${esc(email)}. Your progress syncs to every device.` : 'Guest account. Add your email to play on your iPad too.'}</p>
      ${online && !email ? `<button class="btn ghost" data-link>Add email (keep this progress)</button>` : ''}
      ${online ? `<button class="btn ghost" data-signin>I already have an account</button>` : ''}</div>
    <button class="btn" data-ok>Resume</button>
    <button class="btn ghost" data-reset>Start over</button>`, m => {
    m.querySelector('[data-ok]').onclick = hideModal;
    m.querySelector('[data-save]').onclick = () => {
      const nick = m.querySelector('[data-k=nick]').value.trim(), chain = m.querySelector('[data-k=chain]').value.trim(), cafe = m.querySelector('[data-k=cafe]').value.trim();
      if (nick && chain) S.profile = { nick, chain };
      if (cafe) S.cafe.name = cafe;
      save(); syncNow(); toast('NAMES SAVED'); hideModal();
    };
    const l = m.querySelector('[data-link]'); if (l) l.onclick = () => emailFlow('link');
    const si = m.querySelector('[data-signin]'); if (si) si.onclick = () => emailFlow('signin');
    const r = m.querySelector('[data-reset]'); let armed = false;
    r.onclick = () => {
      if (!armed) { armed = true; r.textContent = 'Tap again to erase everything'; r.style.background = '#c96a4a'; r.style.color = '#fff'; return; }
      const prof = S.profile; S = newState(); S.profile = prof; save(); syncNow().then(() => location.reload());
    };
  });
}
function emailFlow(mode) {
  showModal(`<h2>${mode === 'link' ? 'ADD EMAIL' : 'SIGN IN'}</h2>
    <p>${mode === 'link' ? 'We send you a 6-digit code. Your current progress stays and syncs.' : 'Enter the email you linked on your other device. We send you a 6-digit code.'}</p>
    <label class="fld">Email<input class="inp" data-k="email" type="email" autocomplete="email" inputmode="email"></label>
    <button class="btn" data-send>Send code</button>
    <label class="fld hidden" data-k="codeBox">Code from the email<input class="inp" data-k="code" inputmode="numeric" maxlength="8" autocomplete="one-time-code"></label>
    <button class="btn hidden" data-verify>Confirm</button>
    <button class="btn ghost" data-cancel>Cancel</button>`, m => {
    const email = () => m.querySelector('[data-k=email]').value.trim();
    m.querySelector('[data-cancel]').onclick = hideModal;
    m.querySelector('[data-send]').onclick = async () => {
      if (!email()) return;
      const err = mode === 'link' ? await Cloud.linkEmail(email()) : await Cloud.sendCode(email());
      if (err) { toast(mode === 'signin' && /not found|signups/i.test(err) ? 'NO ACCOUNT WITH THIS EMAIL YET' : 'COULD NOT SEND THE CODE · ' + err.toUpperCase().slice(0, 60), true); return; }
      toast('CODE SENT · CHECK YOUR EMAIL');
      m.querySelector('[data-k=codeBox]').classList.remove('hidden'); m.querySelector('[data-verify]').classList.remove('hidden');
    };
    m.querySelector('[data-verify]').onclick = async () => {
      const code = m.querySelector('[data-k=code]').value.trim(); if (!code) return;
      const err = mode === 'link' ? await Cloud.verifyLink(email(), code) : await Cloud.verifyCode(email(), code);
      if (err) { toast('WRONG OR EXPIRED CODE', true); return; }
      if (mode === 'link') { toast('EMAIL ADDED · PROGRESS SYNCS NOW'); hideModal(); syncNow(); return; }
      const cloud = await Cloud.pullSave();
      if (cloud) { S = cloud; localStorage.setItem(SAVE_KEY, JSON.stringify(S)); toast('SIGNED IN · LOADING YOUR GAME'); setTimeout(() => location.reload(), 800); }
      else { toast('SIGNED IN'); hideModal(); syncNow(); }
    };
  });
}

// cloud sync
let syncing = false, lastPush = 0;
async function syncNow() {
  if (Cloud.status !== 'online' || syncing || !S.profile) return;
  syncing = true;
  try { await Cloud.ensureProfile(S.profile.nick, S.profile.chain); S.lastActive = Date.now(); await Cloud.pushSave(S, companyValue(), S.stats.cups); lastPush = Date.now(); } catch (e) {}
  syncing = false;
}
async function cloudBoot() {
  const u = await Cloud.init();
  if (!u) return;
  try {
    const cloud = await Cloud.pullSave();
    if (cloud && cloud.v === S.v && (cloud.lastActive || 0) > (S.lastActive || 0) + 5000) {
      S = cloud; RROUTE = S.roastery ? roasteryRoute(S.roastery.plot) : null;
      fillDefaults();
      const r = catchUp((Date.now() - S.lastActive) / 1000); save();
      toast('LOADED YOUR LATEST PROGRESS FROM THE CLOUD');
      if (r && r.secs >= 60) welcomeBack(r);
    }
    if (S.profile) await syncNow();
    const pf = S.pendingFriend || new URLSearchParams(location.search).get('friend');
    if (pf) { S.pendingFriend = pf; const res = await Cloud.addFriend(pf); if (res && (res.ok || res.error === 'self' || res.error === 'not_found')) { S.pendingFriend = null; if (res.ok) toast('FRIEND ADDED FROM YOUR INVITE!'); history.replaceState(null, '', location.pathname); } }
  } catch (e) {}
}

// ---------- render ----------
const cache = {};
function put(key, node, attr, val) { if (cache[key] !== val) { cache[key] = val; if (attr === 'text') node.textContent = val; else node.setAttribute(attr, val); } }
const moneyEl = $('#money'), valueEl = $('#value'), eventEl = $('#event');
const goalsBtn = $('#goals-btn'), speedPill = $('.pill.speed'), goalsBadge = $('#goals-btn .badge');
let uiT = 1;
function rrect(x, y, w, h, r) { ctx.beginPath(); if (ctx.roundRect) ctx.roundRect(x, y, w, h, r); else ctx.rect(x, y, w, h); }
function circle(x, y, r, fill, stroke, lw) { ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); if (fill) { ctx.fillStyle = fill; ctx.fill(); } if (stroke) { ctx.strokeStyle = stroke; ctx.lineWidth = lw || 1; ctx.stroke(); } }
function arc(x, y, r, f, color, lw) { if (f <= 0) return; ctx.beginPath(); ctx.arc(x, y, r, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * Math.min(1, f)); ctx.strokeStyle = color; ctx.lineWidth = lw; ctx.lineCap = 'round'; ctx.stroke(); ctx.lineCap = 'butt'; }
function drawVan(p, dir, body, stripe) {
  const ang = (dir > 0 ? p.ang : p.ang + 180) * Math.PI / 180;
  ctx.save(); ctx.translate(p.x, p.y); ctx.rotate(ang);
  ctx.fillStyle = '#ffe2a01f'; ctx.beginPath(); ctx.moveTo(20, -8); ctx.lineTo(70, -26); ctx.lineTo(70, 26); ctx.lineTo(20, 8); ctx.fill();
  ctx.fillStyle = '#00000055'; ctx.beginPath(); ctx.ellipse(2, 5, 22, 10, 0, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = body; rrect(-20, -10, 40, 20, 5); ctx.fill();
  ctx.fillStyle = '#00000018'; rrect(6, -10, 14, 20, 4); ctx.fill();
  ctx.fillStyle = '#3a312a'; rrect(12, -8, 5, 16, 2); ctx.fill();
  ctx.fillStyle = stripe; rrect(-16, -3, 18, 6, 2); ctx.fill();
  ctx.restore();
}

function renderHUD(dt) {
  put('money', moneyEl, 'text', fmt(S.money));
  uiT += dt;
  if (uiT < 0.5) return;
  uiT = 0;
  put('value', valueEl, 'text', `VALUE ${fmt(companyValue())} KČ`);
  ensureDaily();
  goalsBtn.classList.toggle('hidden', S.tut < 5);
  $('#stats-btn').classList.toggle('hidden', S.tut < 5);
  $('#board-btn').classList.toggle('hidden', S.tut < 5 || !S.profile);
  speedPill.classList.toggle('hidden', !feat('speed'));
  const claim = (GOALS[S.goal] && GOALS[S.goal].p(S, G) >= 1) || (feat('daily') && S.daily.tasks.some(t => !t.claimed && dailyProgress(t) >= 1));
  goalsBadge.classList.toggle('hidden', !claim);
  const E = curEvent();
  eventEl.classList.toggle('hidden', !E);
  if (E) put('event', eventEl, 'text', `${E.icon} ${E.name.toUpperCase()} · ${fmtDur((S.event.end - S.t) / Math.max(1, S.speed))}`);
}

function renderMap(dt, lag) {
  if (ptrs.size === 0 && (Math.abs(vel.x) > 0.05 || Math.abs(vel.y) > 0.05)) {
    cam.x -= vel.x * dt * 60; cam.y -= vel.y * dt * 60; clampCam();
    vel.x *= Math.pow(0.004, dt); vel.y *= Math.pow(0.004, dt);
  }
  const s = VW / cam.w, now = performance.now();
  ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
  ctx.fillStyle = '#2f2823'; ctx.fillRect(0, 0, VW, VH);
  ctx.setTransform(DPR * s, 0, 0, DPR * s, -cam.x * DPR * s, -cam.y * DPR * s);
  if (staticMap) ctx.drawImage(staticMap, -200, -200, MAP_W + 400, MAP_H + 400);

  // roastery route + building
  const r = R();
  if (r) {
    const pc = plotCenter(r.plot), pts = [[CAFE.x, CAFE.y], ...RROUTE.pts, [pc.x, pc.y]];
    ctx.lineJoin = 'round'; ctx.lineCap = 'round';
    ctx.strokeStyle = S.supply.src === 'roastery' ? '#e8c690' : '#e8c69055'; ctx.lineWidth = 16;
    ctx.beginPath(); pts.forEach(([x, y], i) => i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)); ctx.stroke();
    ctx.lineCap = 'butt';
    const bx = blockX(PLOTS[r.plot][0]), by = blockY(PLOTS[r.plot][1]);
    ctx.fillStyle = '#5a5149'; rrect(bx, by, B, B, 12); ctx.fill();
    const X = pc.x, Y = pc.y + 6;
    ctx.fillStyle = '#3b322b'; rrect(X - 50, Y - 30, 100, 76, 9); ctx.fill();
    ctx.fillStyle = '#a35b27'; rrect(X - 50, Y - 40, 100, 66, 9); ctx.fill();
    ctx.fillStyle = '#7d4520'; ctx.fillRect(X - 50, Y + 14, 100, 12);
    for (const [dx, inner] of [[-26, '#3a312a'], [26, '#e2a95a']]) { circle(X + dx, Y - 44, 17, '#2f2823'); circle(X + dx, Y - 44, 13, '#f6ecd9'); circle(X + dx, Y - 44, 8, inner); }
    circle(X, Y - 6, 18, '#f6ecd9'); circle(X, Y - 6, 15, null, '#d8ccb6', 4);
    const batch = rBatch(), parts = blendParts(r.blend);
    const roasting = parts.every(([o, f]) => (r.green[o] || 0) >= batch * f - 1e-6) && r.roasted + batch <= rRoastCap();
    arc(X, Y - 6, 15, Math.min(1, r.prog + (roasting && S.speed ? lag / FLAMES[r.flame].time : 0)), '#2b241f', 4);
    ctx.fillStyle = '#2b241f'; ctx.beginPath(); ctx.ellipse(X, Y - 6, 5, 7, 0, 0, Math.PI * 2); ctx.fill();
    const bags = Math.min(4, Math.ceil(r.roasted / Math.max(1, rRoastCap() / 4)));
    for (let k = 0; k < bags; k++) { ctx.fillStyle = '#d9a95b'; rrect(X - 50 + k * 26, Y + 52, 20, 14, 3); ctx.fill(); }
    ctx.font = '15px Menlo, monospace'; ctx.fillStyle = '#d9c9ae'; ctx.textAlign = 'center';
    ctx.fillText('R O A S T E R Y', X, by - 10);
    if (S.speed > 0 && roasting && Math.random() < dt * 3) puff(X + (Math.random() - .5) * 16, Y - 62, '#c8b08c', 5 + Math.random() * 5);
  }

  // café SGØK with visible equipment
  const C = CAFE, cs = eq('seats'), dec = eq('decor');
  const chairs = [4, 8, 12, 16][cs];
  for (let k = 0; k < chairs; k++) {
    const a = (k / chairs) * Math.PI * 2 + 0.3;
    if (Math.abs(Math.sin(a)) > 0.92 && Math.cos(a) > -0.1 && Math.sin(a) > 0) continue; // keep the door clear
    const x = C.x + Math.cos(a) * 66, y = C.y + Math.sin(a) * 66;
    ctx.fillStyle = '#c9a77a'; rrect(x - 5, y - 5, 10, 10, 3); ctx.fill();
  }
  if (cs >= 3) { ctx.fillStyle = '#8e2f22'; rrect(C.x - 70, C.y + 74, 140, 6, 3); ctx.fill(); }
  for (let k = 0; k < dec * 2; k++) { const a = -Math.PI * 0.75 + k * 0.42; circle(C.x + Math.cos(a) * 82, C.y + Math.sin(a) * 82, 7, k % 2 ? '#4d8340' : '#3f6e35'); }
  if (dec >= 2) { ctx.globalAlpha = 0.18 + 0.05 * Math.sin(now / 600); circle(C.x, C.y, 96, '#ffcf86'); ctx.globalAlpha = 1; }
  const shelfF = S.cafe.shelf / shelfCap();
  circle(C.x, C.y, 52, '#f6ecd9');
  circle(C.x, C.y, 47, null, '#8e2f22', 3);
  circle(C.x, C.y, 41, null, '#e2d6c1', 7);
  arc(C.x, C.y, 41, shelfF, S.cafe.shelf < 4 ? '#c96a4a' : '#d9a95b', 7);
  circle(C.x, C.y, 36, '#3a312a');
  ctx.fillStyle = '#f6ecd9'; ctx.font = '600 20px "Avenir Next", Futura, sans-serif'; ctx.textAlign = 'center';
  ctx.fillText('SGØK', C.x, C.y + 7);
  ctx.font = '15px Menlo, monospace'; ctx.fillStyle = '#d9c9ae'; ctx.textAlign = 'left';
  ctx.fillText('S G Ø K   ·   C A F É', C.x + 76, C.y + 6);
  if (eq('music') && Math.random() < dt * 0.8) floatText(C.x + 30 + Math.random() * 20, C.y - 40, '♪', '#d9a95b');
  if (S.cafe.shelf < 1 && Math.sin(now / 200) > 0) { circle(C.x + 40, C.y - 40, 13, '#c96a4a'); ctx.fillStyle = '#fff'; ctx.font = 'bold 18px sans-serif'; ctx.textAlign = 'center'; ctx.fillText('!', C.x + 40, C.y - 34); }
  if (S.cafe.shelf > 0 && Math.random() < dt * 1.5) puff(C.x + (Math.random() - .5) * 10, C.y - 26, '#f6ecd9', 3 + Math.random() * 3);

  // puffs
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

  // supplier courier (interpolated)
  const o = S.supply.order;
  if (o) {
    let pos = o.pos;
    if (S.speed && o.st === 'in') pos = Math.min(COURIER_ROUTE.len, pos + COURIER_SPEED * lag);
    if (S.speed && o.st === 'out') pos = Math.max(0, pos - COURIER_SPEED * lag);
    const p = pointOn(COURIER_ROUTE, pos);
    drawVan(p, o.st === 'out' ? -1 : 1, o.sup === 'automat' ? '#b9b2a6' : '#dfe8c9', o.sup === 'automat' ? '#555' : '#4c8a3f');
    if (o.st !== 'out') { ctx.font = '13px Menlo, monospace'; ctx.fillStyle = '#f6ecd9'; ctx.textAlign = 'center'; ctx.fillText(String(o.qty), p.x, p.y - 20); }
  }
  // own van (interpolated)
  if (r) {
    const v = r.van, sp = VAN_SPEED[r.equip.van];
    let pos = v.pos;
    if (S.speed && v.st === 'toRoastery') pos = Math.min(RROUTE.len, pos + sp * lag);
    if (S.speed && v.st === 'toCafe') pos = Math.max(0, pos - sp * lag);
    const p = pointOn(RROUTE, pos);
    drawVan(p, v.dir, '#f6ecd9', '#8e2f22');
    if (v.load > 0) { ctx.font = '13px Menlo, monospace'; ctx.fillStyle = '#f6ecd9'; ctx.textAlign = 'center'; ctx.fillText(String(v.load), p.x, p.y - 20); }
  }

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
let last = performance.now(), acc = 0, saveT = 0, panelT = 0, histT = 0;
function frame(now) {
  const dt = Math.min(0.25, (now - last) / 1000); last = now;
  if (S.speed > 0) { acc += dt * S.speed; while (acc >= 0.1) { tick(0.1); acc -= 0.1; } }
  renderMap(dt, S.speed ? acc : 0); renderHUD(dt); renderCoach(); renderReceipts();
  histT += dt; if (histT > 60) { histT = 0; histLong(); histPrune(); }
  if (Date.now() - lastPush > 30000) syncNow();
  panelT += dt; if (panelUpdate && panelT > 0.3) { panelT = 0; panelUpdate(); }
  saveT += dt; if (saveT > 5) { saveT = 0; save(); }
  S.lastActive = Date.now();
  requestAnimationFrame(frame);
}
let hiddenAt = null;
document.addEventListener('visibilitychange', () => {
  if (document.hidden) { hiddenAt = Date.now(); save(); syncNow(); }
  else {
    const away = (Date.now() - (hiddenAt || S.lastActive)) / 1000; hiddenAt = null;
    const r = catchUp(away); last = performance.now();
    if (r && r.secs >= 60) welcomeBack(r);
  }
});
addEventListener('pagehide', save);

// ---------- boot ----------
fitCamera(); updateSpeedUI(); ensureDaily();
if (!S.hist.long.length) histLong();
const r0 = catchUp((Date.now() - (S.lastActive || Date.now())) / 1000);
if (r0 && r0.secs >= 60) welcomeBack(r0);
if (!S.profile) onboarding();
save();
requestAnimationFrame(frame);
cloudBoot();
if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
window.__beanies = { get S() { return S; }, tick, rawDemand, serviceCap, salesRate, catchUp };
})();
