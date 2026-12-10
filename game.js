/* BEANIES — v3: SGØK café, coffee suppliers, café equipment, baristas, your own roastery on a plot */
(() => {
'use strict';
const { SEGMENTS, DRINKS, SUPPLIERS, EQUIP, STAFF, ORIGINS, ROASTS, ROAST_COLORS, R_EQUIP, ROASTERY_PRICE, GOALS, FEATURE_NAMES, DAILY_POOL, EVENTS } = window.BEANIES_DATA;

// ---------- constants ----------
const SAVE_KEY = 'beanies-save-v5';
const MAX_OFFLINE = 8 * 3600;      // real seconds counted while away
const OFFLINE_PACE = 0.5;          // the city runs at half pace while you're away
const SACK = 50;
const BASE_DEMAND = 0.25;          // customers per second before modifiers
const OWNER_SKILL = 0.10;          // you serve customers yourself until you hire baristas
const ROASTERY_UPKEEP = 2.0;       // Kč per second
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
// ---------- city layout (unique per player, seeded) ----------
// ---------- cities ----------
const CITIES = {
  brno: { name: 'Brno', river: 'SVRATKA', park: 'LUŽÁNKY', lat: 49.195, lon: 16.608, tram: '#b8322a', price: 0,
    landmarks: [{ id: 'spilberk', style: 'fortress', name: 'Špilberk' }, { id: 'petrov', style: 'church', name: 'Petrov' }, { id: 'svobody', style: 'square', name: 'nám. Svobody' }, { id: 'station', style: 'station', name: 'Hlavní nádraží' }],
    districts: ['VEVEŘÍ', 'ZÁBRDOVICE', 'KRÁLOVO POLE', 'STARÉ BRNO', 'ŽIDENICE'], students: [[260, 60], [1250, 280]] },
  praha: { name: 'Praha', river: 'VLTAVA', park: 'LETNÁ', lat: 50.087, lon: 14.421, tram: '#c22f2f', price: 300000,
    landmarks: [{ id: 'hrad', style: 'castle', name: 'Pražský hrad' }, { id: 'tyn', style: 'church', name: 'Týnský chrám' }, { id: 'staromak', style: 'square', name: 'Staroměstské nám.' }, { id: 'hlnadr', style: 'station', name: 'Hlavní nádraží' }],
    districts: ['MALÁ STRANA', 'KARLÍN', 'DEJVICE', 'SMÍCHOV', 'VINOHRADY'], students: [[200, 60], [900, 320]] },
  bratislava: { name: 'Bratislava', river: 'DUNAJ', park: 'SAD J. KRÁĽA', lat: 48.148, lon: 17.107, tram: '#d0402c', price: 900000,
    landmarks: [{ id: 'bhrad', style: 'whitecastle', name: 'Bratislavský hrad' }, { id: 'modry', style: 'bluechurch', name: 'Modrý kostolík' }, { id: 'hlavne', style: 'square', name: 'Hlavné námestie' }, { id: 'ufo', style: 'ufo', name: 'Most SNP · UFO' }],
    districts: ['STARÉ MESTO', 'NIVY', 'KARLOVA VES', 'PETRŽALKA', 'RUŽINOV'], students: [[700, 420], [200, 80]] },
};
const LANDMARK_SPOTS = [[1, 3], [3, 3], [4, 2], [6, 4]];
let CITY = 'brno';
let LANDMARKS = [];
function setCityGlobals(id) { CITY = id; LANDMARKS = CITIES[id].landmarks.map((l, k) => ({ ...l, i: LANDMARK_SPOTS[k][0], j: LANDMARK_SPOTS[k][1] })); }
setCityGlobals('brno');
const PARK_BLOCKS = [[3, 0], [4, 0]];
const TRAM_Y = 720;                                  // tram line runs along this street
const TRAM_STOPS = [[300, TRAM_Y], [1020, TRAM_Y], [1500, TRAM_Y]];
function seededRng(seed) { let s = (seed % 2147483646) + 1; return () => (s = (s * 16807) % 2147483647) / 2147483647; }
function genLayout(seed) {
  const taken = new Set([...LANDMARKS.map(l => l.i + ',' + l.j), ...PARK_BLOCKS.map(p => p.join(','))]);
  let cafe, plots;
  if (!seed) { cafe = [2, 2]; plots = [[1, 1], [7, 1], [5, 4], [0, 3]]; }
  else {
    const r = seededRng(seed), pick = arr => arr.splice(Math.floor(r() * arr.length), 1)[0];
    const cands = [];
    for (let j = 1; j <= 3; j++) for (let i = 1; i <= 7; i++) if (!taken.has(i + ',' + j)) cands.push([i, j]);
    cafe = pick(cands); taken.add(cafe.join(','));
    const free = [];
    for (let j = 0; j < 5; j++) for (let i = 0; i < 9; i++) if (!taken.has(i + ',' + j)) free.push([i, j]);
    plots = []; for (let k = 0; k < 5; k++) plots.push(pick(free));
  }
  const cx = blockX(cafe[0]) + B / 2, cy = blockY(cafe[1]) + B / 2;
  return { seed, city: CITY, cafeBlock: cafe, cafe: { x: cx, y: cy, door: [cx, 180 + 180 * cafe[1]] }, plots };
}
let LAYOUT, PLOTS;
const plotCenter = (k, L) => { const p = (L || LAYOUT).plots[k]; return { x: blockX(p[0]) + B / 2, y: blockY(p[1]) + B / 2 }; };
function applyLayout() { setCityGlobals(S.city || 'brno'); LAYOUT = genLayout(S.citySeed); PLOTS = LAYOUT.plots; }
// location bonus of the café: parks nearby, tram stop, landmarks
function locationInfo(c, parks, L) {
  L = L || LAYOUT; const out = [];
  let demand = 0, rep = 0;
  for (const k of parks || []) {
    const p = plotCenter(k, L), d = Math.hypot(p.x - c.x, p.y - c.y), f = Math.max(0, 1 - d / 800);
    if (f > 0) { demand += 0.15 * f; rep += 0.04 * f; out.push([`Park ${Math.round(d / 18) * 10} m away`, `+${Math.round(15 * f)}%`]); }
  }
  const tram = Math.min(...TRAM_STOPS.map(([x, y]) => Math.hypot(x - c.door[0], y - c.door[1])));
  if (tram < 400) { const f = 0.1 * (1 - tram / 400); demand += f; out.push(['Tram stop nearby', `+${Math.round(f * 100)}%`]); }
  for (const l of LANDMARKS) {
    const d = Math.hypot(blockX(l.i) + B / 2 - c.x, blockY(l.j) + B / 2 - c.y);
    if (d < 420) { const f = 0.08 * (1 - d / 420); demand += f; out.push([`Near ${l.name}`, `+${Math.round(f * 100)}%`]); }
  }
  return { demand, rep, out };
}
// which customer types live around a spot
const zones = () => ({
  students: CITIES[CITY].students,
  tourists: LANDMARKS.map(l => [blockX(l.i) + B / 2, blockY(l.j) + B / 2]),
  office: [[blockX(4) + 70, blockY(2) + 70], [blockX(6) + 70, blockY(4) + 70], [1400, 820]],
  families: [[720, 60]],
  teens: [...TRAM_STOPS, [blockX(6) + 70, blockY(4) + 70]],
});
function segmentMix(c, parks, L) {
  L = L || LAYOUT; const w = {};
  for (const k of Object.keys(SEGMENTS)) {
    if (k === 'homies') { w[k] = 0.035; continue; }
    let v = 0.15;
    const Z = zones();
    const pts = k === 'families' ? [...Z.families, ...(parks || []).map(p => { const q = plotCenter(p, L); return [q.x, q.y]; })] : Z[k];
    for (const [x, y] of pts) v += Math.max(0, 1 - Math.hypot(x - c.x, y - c.y) / 480);
    w[k] = v;
  }
  const tot = Object.entries(w).filter(([k]) => k !== 'homies').reduce((a, [, v]) => a + v, 0);
  for (const k of Object.keys(w)) if (k !== 'homies') w[k] = w[k] / tot * (1 - w.homies);
  return w;
}

// ---------- state ----------
const CAFE_PRICES = [0, 40000, 100000, 220000, 450000], MAX_CAFES = 5;
const WAREHOUSE_PRICE = 30000, WH_CAP = 300, WH_UPKEEP = 1.5, WH_VAN_CAP = 30, WH_VAN_SPEED = 135;
function newCafe(name, plot) {
  return {
    name, plot, shelf: 20, q: 1, rep: 0.5, acc: 0,
    menu: { espresso: { on: true, price: 40 } },
    equip: { storage: 0, grinder: 0, espresso: 0, seats: 0, decor: 0, music: 0, milk: 0, choc: 0, cold: 0 },
    staff: [], look: { color: 'red', shape: 'round', awning: false }, type: 'classic', typeSet: false,
    supply: { src: 'automat', auto: true, order: null },
  };
}
function newState() {
  return {
    v: 5, money: 1500, t: 0, speed: 1, feat: [], coach: [], tut: 0,
    citySeed: 1 + Math.floor(Math.random() * 1e9), parks: [],
    cafes: [newCafe('SGØK', null)],
    roastery: null, warehouse: null, rival: null, city: 'brno', cityData: {},
    goal: 0, daily: null, event: null, nextEvent: 600, buffs: [], loan: null, rushReady: 0, meetAt: 0,
    stats: { cups: 0, earned: 0, invested: 0, milk: 0, sacks: 0, batches: 0, orders: 0, paidOrders: 0, deliveries: 0, equipBought: 0, homies: 0, sold: {} },
    profile: null, hist: { m: {}, long: [] }, ui: { receipts: true }, pendingFriend: null,
    lastActive: Date.now(), created: Date.now(),
  };
}
function fillDefaults() {
  const d = newState();
  for (const k of ['hist', 'ui', 'pendingFriend', 'profile', 'parks', 'warehouse', 'rival', 'city', 'cityData']) if (S[k] === undefined) S[k] = d[k];
  if (S.ui.music === undefined) { S.ui.music = true; S.ui.sfx = true; S.ui.ambient = true; }
  if (S.citySeed === undefined) S.citySeed = 0;   // older saves keep the original layout
  S.speed = 1;   // no time controls any more: the city always runs in real time
  for (const c of S.cafes) { if (!c.look) c.look = d.cafes[0].look; if (!c.supply) c.supply = { src: 'automat', auto: true, order: null }; }
  if (S.stats.homies === undefined) S.stats.homies = 0;
  for (const k of ['buffs', 'loan', 'rushReady', 'meetAt']) if (S[k] === undefined) S[k] = d[k];
  for (const c of S.cafes) if (!c.type) { c.type = 'classic'; c.typeSet = false; }
  for (const cd of Object.values(S.cityData || {})) for (const c of cd.cafes) if (!c.type) { c.type = 'classic'; c.typeSet = false; }
}
function newRoastery(plot) {
  return {
    plot, equip: { roaster: 0, storage: 0, cooling: 0, van: 0, lab: 0 },
    green: { house: 50 }, roasted: 0, roastedQ: 2, prog: 0, flame: 'medium',
    blend: { parts: { house: 100 }, roast: 4 }, autoBuy: true,
    van: { st: 'home', pos: 0, load: 0, q: 2, timer: 0, dir: 1, target: null },
  };
}
function newWarehouse(plot) {
  return { plot, stock: 0, q: 2, src: 'automat', auto: true, order: null, van: { st: 'home', pos: 0, load: 0, q: 2, timer: 0, dir: 1, target: null } };
}
let S;
try { S = JSON.parse(localStorage.getItem(SAVE_KEY)) || JSON.parse(localStorage.getItem('beanies-save-v4')); } catch (e) { S = null; }
if (S && S.v === 4) {   // migrate one café → café network
  S.cafes = [{ ...S.cafe, plot: null, supply: S.supply }]; delete S.cafe; delete S.supply;
  if (S.roastery) S.roastery.van = { st: 'home', pos: 0, load: 0, q: 2, timer: 0, dir: 1, target: null };
  S.v = 5;
}
if (!S || S.v !== 5) S = newState();
['beanies-save-v1', 'beanies-save-v2', 'beanies-save-v3', 'beanies-save-v4'].forEach(k => localStorage.removeItem(k));
fillDefaults();
applyLayout();

function save() {
  S.lastActive = Date.now();
  try { localStorage.setItem(SAVE_KEY, JSON.stringify(S)); } catch (e) {}
}

// ---------- cities: shared money, one map each ----------
const CITY_KEYS = ['citySeed', 'parks', 'cafes', 'roastery', 'warehouse', 'rival'];
const pickCity = () => Object.fromEntries(CITY_KEYS.map(k => [k, S[k]]));
function withCity(id, fn) {          // run fn with another city's state swapped in (background simulation)
  const keepData = pickCity(), keepCity = S.city, keepL = LAYOUT, keepCC = CC;
  Object.assign(S, S.cityData[id]); S.city = id; setCityGlobals(id); CC = 0; applyLayout();
  try { fn(); } finally {
    S.cityData[id] = pickCity(); Object.assign(S, keepData); S.city = keepCity; CC = keepCC;
    setCityGlobals(keepCity); LAYOUT = keepL; PLOTS = keepL.plots;
  }
}
function newCityData(name) { return { citySeed: 1 + Math.floor(Math.random() * 1e9), parks: [], cafes: [Object.assign(newCafe(name, null), { menu: { espresso: { on: true, price: 45 }, americano: { on: true, price: 55 } } })], roastery: null, warehouse: null, rival: null }; }

// ---------- current café (panels and per-café simulation work on C()) ----------
let CC = 0;
const C = () => S.cafes[CC] || S.cafes[0];
function cafePos(c) {
  if (c.plot === null || c.plot === undefined) return LAYOUT.cafe;
  const p = plotCenter(c.plot); return { x: p.x, y: p.y, door: [p.x, 180 + 180 * PLOTS[c.plot][1]] };
}
const plotDoor = k => [90 + 180 * PLOTS[k][0], 180 + 180 * PLOTS[k][1]];
const plotUsed = k => (S.rival && S.rival.branches.some(b => b.plot === k)) || S.parks.includes(k) || (S.roastery && S.roastery.plot === k) || (S.warehouse && S.warehouse.plot === k) || S.cafes.some(c => c.plot === k);
const routeCache = {};
function routeKey(a, b) { return a.join(',') + '>' + b.join(','); }
function routeBetween(a, b) {        // automatic street route between two doors
  const k = routeKey(a, b); if (routeCache[k]) return routeCache[k];
  let pts;
  if (Math.abs(a[1] - b[1]) < 1) pts = [a, b];
  else {
    let vx = Math.round(((a[0] + b[0]) / 2) / 180) * 180;
    vx = Math.max(180, Math.min(1440, vx));
    pts = [a, [vx, a[1]], [vx, b[1]], b];
  }
  return (routeCache[k] = makeRoute(pts));
}
const courierRoute = door => routeBetween([-200, door[1]], door);
// targets the vans can drive to: café index or 'wh'
const targetDoor = t => t === 'wh' ? plotDoor(S.warehouse.plot) : cafePos(S.cafes[t]).door;

// ---------- derived values ----------
const feat = f => S.feat.includes(f);
const eq = (k, c = C()) => c.equip[k];
const hasStaff = (id, c = C()) => c.staff.includes(id);
const staffDefs = (c = C()) => c.staff.map(id => STAFF.find(s => s.id === id));
const repPct = (c = C()) => Math.min(100, Math.round(c.rep / 1.17 * 100));
const chainRep = () => Math.max(...S.cafes.map(c => repPct(c)));
const shelfCap = (c = C()) => STORAGE_CAP[c.equip.storage];
const staffMax = (c = C()) => 1 + c.equip.seats;
const wages = (c = C()) => staffDefs(c).reduce((a, s) => a + s.wage, 0);
const rentCost = (c = C()) => (1.6 + 1.0 * c.equip.seats) * cType(c).rent * buffMul('rent');
const cityCost = d => d.cafes.reduce((a, c) => a + rentCost(c) + wages(c), 0) + (d.roastery ? ROASTERY_UPKEEP : 0) + (d.warehouse ? WH_UPKEEP : 0);
const costPerSec = () => cityCost(S);
const serviceCap = (c = C()) => (OWNER_SKILL + staffDefs(c).reduce((a, s) => a + s.skill, 0)) * MACHINE_F[c.equip.espresso] * cType(c).speed * buffMul('service');
const curEvent = () => S.event ? EVENTS.find(e => e.id === S.event.id) : null;
const beanMod = () => (curEvent() && curEvent().beanMod) || 1;
const supplierOpen = sp => chainRep() >= sp.rep;
const drinkAvailable = (id, c = C()) => {
  if (id === 'espresso') return true;
  if (DRINKS[id].season) return feat('menu') && typeof seasonActive === 'function' && seasonActive(DRINKS[id].season) && (!DRINKS[id].needs || c.equip[DRINKS[id].needs] >= 1);
  if (id === 'americano') return feat('menu');
  const d = DRINKS[id]; return !!d.needs && c.equip[d.needs] >= (d.needLvl || 1);
};
const menuCount = (c = C()) => Object.entries(c.menu).filter(([k, m]) => m.on && drinkAvailable(k, c)).length;
const menuSlots = (c = C()) => Math.max(2, 3 + c.equip.seats + cType(c).slots);
const serveQ = (c = C()) => Math.min(5, c.q + GRINDER_Q[c.equip.grinder] + 0.1 * c.equip.espresso + (staffDefs(c).some(x => x.perk === 'quality') ? 0.15 : 0));
const companyValue = () => Math.max(0, S.money + S.stats.invested * 0.5);
const G = { menuCount: () => Math.max(...S.cafes.map(c => menuCount(c))), companyValue, serveQ: () => Math.max(...S.cafes.map(c => serveQ(c))) };
const locCache = {};
const LOC = (c = C()) => {
  const k = S.citySeed + ':' + (c.plot ?? 'main') + ':' + S.parks.join(',');
  if (!locCache[k]) locCache[k] = locationInfo(cafePos(c), S.parks);
  return locCache[k];
};
const segCache = {};
const SEG = (c = C()) => {
  const k = S.citySeed + ':' + (c.plot ?? 'main') + ':' + S.parks.join(',');
  if (!segCache[k]) segCache[k] = segmentMix(cafePos(c), S.parks);
  return segCache[k];
};
// roastery
const R = () => S.roastery;
const rBatch = () => R_BATCH[R().equip.roaster];
const rStore = () => R_STORE[R().equip.storage];
const rRoastCap = () => 40 + 20 * R().equip.roaster;
const originOpen = o => chainRep() >= ORIGINS[o].rep && (!ORIGINS[o].lab || (R() && R().equip.lab >= ORIGINS[o].lab));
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
const fx = { sale() {}, lost() {}, delivered() {}, warn() {}, batch() {}, event() {}, courier() {}, homies() {} };

// ---------- daily tasks ----------
const todayKey = () => { const d = new Date(); return `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`; };
function ensureDaily() {
  const k = todayKey();
  if (S.daily && S.daily.date === k) return;
  let h = 0; for (const c of k) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  const pool = DAILY_POOL.filter(t => (!t.needsMilk || S.cafes.some(c => c.equip.milk > 0)) && (!t.needsRoastery || S.roastery)), tasks = [];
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
// order from a supplier for a café (holder = café) or the warehouse (holder = S.warehouse)
function placeOrder(id, auto, holder) {
  holder = holder || C();
  const isWh = holder === S.warehouse, sup = isWh ? holder : holder.supply;
  const sp = SUPPLIERS.find(x => x.id === id);
  if (!sp || sup.order) return 'busy';
  if (!supplierOpen(sp)) return 'locked';
  const qty = Math.floor(isWh ? WH_CAP - holder.stock : shelfCap(holder) - holder.shelf);
  if (qty < 4) return 'full';
  const bulk = isWh ? 0.85 : 1;
  const cost = Math.round(qty * sp.price * beanMod() * bulk + sp.fee);
  if (S.money < cost) return 'money';
  S.money -= cost; S.stats.orders++; if (sp.price > 0) S.stats.paidOrders++;
  sup.order = { sup: id, qty, q: sp.q, pos: 0, st: 'in', timer: 0 };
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
function priceAttr(d, m, elast = 2.2, c = C()) { const fair = d.fair * cType(c).fair * buffMul('fair') * (staffDefs(c).some(x => x.perk === 'art') ? 1.1 : 1); return Math.min(2.5, Math.max(0.04, Math.pow(fair / m.price, elast))); }
function menuWeights(seg, c = C()) {
  const ev = curEvent(), out = [], S_ = seg ? SEGMENTS[seg] : null;
  for (const [id, m] of Object.entries(c.menu)) {
    if (!m.on || !drinkAvailable(id, c)) continue;
    const d = DRINKS[id], pref = S_ ? (S_.pref[id] ?? 1) : d.pop;
    out.push([id, pref * priceAttr(d, m, S_ ? S_.elast : 2.2, c) * (ev && ev.drink ? ev.drink(d) : 1) * weatherDrink(d) * (d.tags.includes('milk') ? buffMul('milk') : 1)]);
  }
  return out;
}
// how strongly each customer type wants to come right now (before café size/quality)
function segmentRates(c = C()) {
  const mix = SEG(c), out = {};
  for (const [k, S_] of Object.entries(SEGMENTS)) {
    const ws = menuWeights(k, c); if (!ws.length) { out[k] = 0; continue; }
    const sumW = ws.reduce((a, [, w]) => a + w, 0), sumP = ws.reduce((a, [id]) => a + (S_.pref[id] ?? 1), 0);
    let r = mix[k] * S_.vol * Math.pow(Math.min(1.8, Math.max(0.05, sumW / sumP)), 0.8);
    if (S_.likes === 'decor') r *= 1 + (0.12 * c.equip.decor + 0.06 * c.equip.music) * (cType(c).decor || 1);
    r *= (cType(c).seg[k] || 1) * buffMul('seg_' + k);
    if (S_.likes === 'park') r *= 1 + 2 * LOC(c).demand;
    if (k === 'homies') r *= 1 + 0.25 * (c.look.awning ? 1 : 0) + 0.1 * c.equip.decor;
    out[k] = r;
  }
  return out;
}
function rawDemand(c = C()) {
  const rates = segmentRates(c), total = Object.values(rates).reduce((a, b) => a + b, 0);
  if (!total) return 0;
  const n = menuCount(c), variety = Math.min(1.7, 0.7 + 0.12 * n);
  const teens = (rates.teens || 0) / total;
  const seatsF = SEATS_F[c.equip.seats] * (1 - 0.3 * teens);   // teens hog seats for hours
  const ev = curEvent();
  return BASE_DEMAND * seatsF * variety * total * (0.55 + 0.15 * serveQ(c)) * c.rep * (1 + 0.05 * c.equip.music) * (ev ? ev.demand : 1) * (1 + LOC(c).demand) * weatherDemand() * (1 - rivalPull(c).total) * typeQualityF(c) * buffMul('demand');
}
const salesRate = (c = C()) => Math.min(rawDemand(c), serviceCap(c));
function pickSale(c = C()) {
  const rates = segmentRates(c); let r = Math.random() * Object.values(rates).reduce((a, b) => a + b, 0), seg = 'students';
  for (const [k, v] of Object.entries(rates)) { r -= v; if (r <= 0) { seg = k; break; } }
  const ws = menuWeights(seg, c); let q = Math.random() * ws.reduce((a, [, w]) => a + w, 0);
  for (const [id, w] of ws) { q -= w; if (q <= 0) return [id, seg]; }
  return ws.length ? [ws[ws.length - 1][0], seg] : [null, seg];
}
function deliverTo(t, amount, q) {
  if (t === 'wh') { const w = S.warehouse, put = Math.min(amount, WH_CAP - w.stock); w.q = mixQ(w.stock, w.q, put, q); w.stock += put; return put; }
  const c = S.cafes[t], put = Math.min(amount, shelfCap(c) - c.shelf);
  c.q = mixQ(c.shelf, c.q, put, q); c.shelf += put; S.stats.deliveries++;
  if (!silent) { const p = cafePos(c); fx.delivered(put, p); }
  return put;
}
// a van that shuttles from a home base to targets; pick(): next target or null; take(max): load from base
function tickVan(v, homeDoor, speed, cap, pick, available, take, dt) {
  const route = v.target !== null && v.target !== undefined ? routeBetween(homeDoor, targetDoor(v.target)) : null;
  switch (v.st) {
    case 'home': {
      v.timer += dt;
      if (v.timer < 1.5) break;
      const t = pick(); if (t === null) break;
      const need = t === 'wh' ? WH_CAP - S.warehouse.stock : shelfCap(S.cafes[t]) - S.cafes[t].shelf;
      const amt = Math.min(cap, need, available());
      if (amt >= Math.min(6, need) && amt > 0) { const q = take(amt); v.load = amt; v.q = q; v.target = t; v.pos = 0; v.st = 'out'; }
      break;
    }
    case 'out': v.dir = 1; v.pos += speed * dt; if (v.pos >= route.len) { v.pos = route.len; v.st = 'drop'; v.timer = 0; } break;
    case 'drop': v.timer += dt; if (v.timer > 1.5) { v.load -= deliverTo(v.target, v.load, v.q); v.st = 'back'; } break;
    case 'back': v.dir = -1; v.pos -= speed * dt; if (v.pos <= 0) { v.pos = 0; v.st = 'home'; v.timer = 0; if (v.load > 0) { /* leftover stays on the van */ } } break;
    default: v.st = 'home'; v.timer = 0;
  }
}
function neediest(src) {   // café index with source `src` and the emptiest shelf (below 60%)
  let best = null, bf = 0.6;
  S.cafes.forEach((c, i) => { if (c.supply.src === src) { const f = c.shelf / shelfCap(c); if (f < bf) { bf = f; best = i; } } });
  return best;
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
  tickVan(r.van, plotDoor(r.plot), VAN_SPEED[r.equip.van], VAN_CAP[r.equip.van],
    () => (S.warehouse && S.warehouse.src === 'roastery' && S.warehouse.stock < WH_CAP * 0.7) ? 'wh' : neediest('roastery'),
    () => Math.floor(r.roasted), amt => { r.roasted -= amt; return r.roastedQ; }, dt);
}
function tickWarehouse(dt) {
  const w = S.warehouse; if (!w) return;
  if (w.src !== 'roastery' && w.auto && !w.order && w.stock < WH_CAP * 0.5) placeOrder(w.src, true, w);
  const o = w.order;
  if (o) {
    const route = courierRoute(plotDoor(w.plot));
    if (o.st === 'in') { o.pos += COURIER_SPEED * dt; if (o.pos >= route.len) { o.pos = route.len; o.st = 'unload'; o.timer = 0; } }
    else if (o.st === 'unload') { o.timer += dt; if (o.timer > 1.5) { deliverTo('wh', o.qty, o.q); o.st = 'out'; } }
    else { o.pos -= COURIER_SPEED * dt; if (o.pos <= 0) w.order = null; }
  }
  tickVan(w.van, plotDoor(w.plot), WH_VAN_SPEED, WH_VAN_CAP, () => neediest('warehouse'),
    () => Math.floor(w.stock), amt => { w.stock -= amt; return w.q; }, dt);
}
// ---------- Big Coffee: the rival chain ----------
const RIVAL_Q = 2.5, RIVAL_REP = 77, RIVAL_RANGE = 650, MAX_BRANCHES = 3;
const rivalBranchAt = k => S.rival && S.rival.branches.find(b => b.plot === k);
function rivalPull(c = C()) {        // share of customers Big Coffee takes from café c (never more than 50%)
  if (!S.rival) return { total: 0, list: [] };
  const p = cafePos(c), list = [];
  let total = 0;
  for (const b of S.rival.branches) {
    const q = plotCenter(b.plot), d = Math.hypot(q.x - p.x, q.y - p.y);
    if (d > RIVAL_RANGE) continue;
    const adv = Math.max(0.15, Math.min(1.6, 1 + (RIVAL_Q + (campaign() ? campaign().q : 0) - serveQ(c)) * 0.35 + (RIVAL_REP - repPct(c)) / 100));
    const pull = 0.26 * (1 - d / RIVAL_RANGE) * adv * (b.health / 100);
    total += pull; list.push([b, pull]);
  }
  return { total: Math.min(0.6, total * (campaign() ? campaign().pull : 1) * buffMul('rival')), list };
}
function nearestCafe(k) {
  const q = plotCenter(k); let best = null, bd = 1e9;
  S.cafes.forEach((c, i) => { const p = cafePos(c), d = Math.hypot(q.x - p.x, q.y - p.y); if (d < bd) { bd = d; best = i; } });
  return [best, bd];
}
function tickRival(dt) {
  if (!S.rival) {
    if (S.cafes.length < 2) return;
    S.rival = { branches: [], next: S.t + 300, petition: null, petitionReady: 0, closed: 0 };
    if (!silent) toast('🐙 BIG COFFEE HAS NOTICED YOUR CHAIN. THEY ARE LOOKING FOR LOCATIONS IN BRNO…', true);
  }
  const R_ = S.rival;
  if (S.t >= R_.next && R_.branches.length < MAX_BRANCHES) {
    const free = PLOTS.map((_, k) => k).filter(k => !plotUsed(k));
    if (free.length >= 2) {
      free.sort((a, b) => nearestCafe(a)[1] - nearestCafe(b)[1]);
      const k = free[0]; R_.branches.push({ plot: k, health: 100 });
      if (!silent) { toast(`🐙 BIG COFFEE OPENED A BRANCH NEAR ${S.cafes[nearestCafe(k)[0]].name.toUpperCase()}`, true); if (!S.coach.some(x => x.f === 'rival') && !(S.seen || {}).rival) { S.coach.push({ f: 'rival', i: 0 }); S.seen = { ...(S.seen || {}), rival: 1 }; } }
    }
    R_.next = S.t + 600 + Math.random() * 300;
  }
  for (const b of [...R_.branches]) {
    const [ci, d] = nearestCafe(b.plot), c = S.cafes[ci];
    const better = serveQ(c) - RIVAL_Q, repF = repPct(c) / 100;
    if (d < RIVAL_RANGE + 100 && better > 0 && repF > 0.7) b.health -= dt * 0.045 * better * repF;
    else b.health = Math.min(100, b.health + dt * 0.01);
    if (b.health <= 0) closeBranch(b, `🐙 BIG COFFEE CLOSED ITS BRANCH · CUSTOMERS PREFER ${c.name.toUpperCase()}!`);
  }
  const pt = R_.petition;
  if (pt && S.t >= pt.end) {
    const b = rivalBranchAt(pt.plot); R_.petition = null; R_.petitionReady = S.t + 600;
    if (b) {
      const [ci] = nearestCafe(b.plot);
      if (repPct(S.cafes[ci]) >= 85) closeBranch(b, '📜 THE PETITION WORKED · THE CITY CLOSED THE BIG COFFEE BRANCH!');
      else if (!silent) toast('📜 THE PETITION FAILED · YOUR NEARBY CAFÉ NEEDS 85% REPUTATION', true);
    }
  }
}
function closeBranch(b, msg) {
  const R_ = S.rival; R_.branches = R_.branches.filter(x => x !== b); R_.closed++;
  R_.next = Math.max(R_.next, S.t + 900);
  if (!silent) toast(msg);
}
function tickCafe(dt) {
  const c = C(), ev = curEvent(), sup = c.supply;
  if (SUPPLIERS.some(s => s.id === sup.src) && sup.auto && !sup.order && c.shelf < shelfCap(c) * 0.4) {
    const res = placeOrder(sup.src, true, c);
    if (res === 'money' && sup.src !== 'automat') { placeOrder('automat', true, c); if (!silent) fx.warn('money'); }
  }
  const o = sup.order;
  if (o) {
    const route = courierRoute(cafePos(c).door);
    if (o.st === 'in') { o.pos += COURIER_SPEED * dt; if (o.pos >= route.len) { o.pos = route.len; o.st = 'unload'; o.timer = 0; } }
    else if (o.st === 'unload') { o.timer += dt; if (o.timer > 1.5) { deliverTo(CC, o.qty, o.q); o.st = 'out'; } }
    else { o.pos -= COURIER_SPEED * dt; if (o.pos <= 0) sup.order = null; }
  }
  const repTarget = Math.max(0.4, Math.min(1.4, 0.45 + 0.15 * serveQ(c) + 0.05 * c.equip.decor + 0.04 * c.equip.music + (staffDefs(c).some(x => x.perk === 'rep') ? 0.05 : 0) + LOC(c).rep));
  c.rep += (repTarget - c.rep) * Math.min(1, 0.004 * dt);
  c.acc += salesRate(c) * dt;
  let guard = 0;
  while (c.acc >= 1 && guard++ < 50) {
    c.acc -= 1;
    const [id, seg] = pickSale(c); if (!id) break;
    const d = DRINKS[id], m = c.menu[id];
    if (c.shelf >= d.shots) {
      c.shelf -= d.shots;
      const extra = d.extra * (ev && ev.milkCost && d.tags.includes('milk') ? ev.milkCost : 1);
      const tip = seg === 'homies' ? Math.round(m.price * SEGMENTS.homies.tip) : 0;
      const paid = Math.round(m.price * buffMul('margin'));
      S.money += paid + tip - extra;
      S.stats.cups++; S.stats.earned += paid + tip; S.stats.sold[id] = (S.stats.sold[id] || 0) + 1;
      if (d.tags.includes('milk')) S.stats.milk++;
      if (tip) S.stats.homies++;
      if (!silent) fx.sale(m.price, id, seg, tip);
    } else {
      c.rep = Math.max(0.4, c.rep - 0.01);
      if (!silent) { fx.lost(); fx.warn('shelf'); }
    }
  }
}
function tick(dt) {
  S.t += dt;
  // events (only while actively playing)
  if (!silent && feat('events')) {
    if (S.event && S.t >= S.event.end) { S.event = null; S.nextEvent = S.t + 600 + Math.random() * 600; }
    if (!S.event && S.t >= S.nextEvent) {
      const E = EVENTS[Math.floor(Math.random() * EVENTS.length)];
      S.event = { id: E.id, end: S.t + E.dur };
      if (E.critic) for (const c of S.cafes) c.rep = Math.max(0.4, Math.min(1.4, c.rep + (serveQ(c) - 3) * 0.1));
      fx.event(E);
    }
  } else if (S.event && S.t >= S.event.end) S.event = null;
  tickCity(dt);
  const ids = Object.keys(S.cityData);
  if (ids.length) { const was = silent; silent = true; for (const id of ids) withCity(id, () => tickCity(dt)); silent = was; }
  tickBank(dt);
}
function tickCity(dt) {
  S.money -= costPerSec() * dt;
  tickRoastery(dt);
  tickWarehouse(dt);
  tickRival(dt);
  tickCampaign();
  const keep = CC;
  for (let i = 0; i < S.cafes.length; i++) { CC = i; tickCafe(dt); }
  CC = keep;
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
const staticCache = {};          // seed → painted city bitmap
let staticMap = null; const STATIC_K = 2;
function buildStaticMap(L, done) {
  const cacheKey = (L.city || CITY) + ':' + L.seed, CT = CITIES[L.city || CITY];
  if (staticCache[cacheKey]) { done(staticCache[cacheKey]); return; }
  const LMS = CT.landmarks.map((l, k) => ({ ...l, i: LANDMARK_SPOTS[k][0], j: LANDMARK_SPOTS[k][1] }));
  const r = seededRng((L.seed || 7) + 11);
  const st = document.createElementNS(NS, 'svg');
  st.setAttribute('xmlns', NS);
  st.setAttribute('viewBox', `-200 -200 ${MAP_W + 400} ${MAP_H + 400}`);
  st.setAttribute('width', MAP_W + 400); st.setAttribute('height', MAP_H + 400);
  const defs = el('defs', {}, st);
  defs.innerHTML = `
    <radialGradient id="glow"><stop offset="0" stop-color="#ffd58a" stop-opacity=".5"/><stop offset=".45" stop-color="#ffcc77" stop-opacity=".16"/><stop offset="1" stop-color="#ffcc77" stop-opacity="0"/></radialGradient>
    <radialGradient id="bigglow"><stop offset="0" stop-color="#ffc56b" stop-opacity=".32"/><stop offset="1" stop-color="#ffc56b" stop-opacity="0"/></radialGradient>
    <pattern id="water" width="160" height="40" patternUnits="userSpaceOnUse"><path d="M0 20 Q40 14 80 20 T160 20" stroke="#ffffff0d" stroke-width="2" fill="none"/></pattern>
    <pattern id="cobble" width="12" height="12" patternUnits="userSpaceOnUse"><rect width="12" height="12" fill="#6a5f55"/><circle cx="6" cy="6" r="4.4" fill="#73685d"/></pattern>`;
  el('rect', { x: -200, y: -200, width: MAP_W + 400, height: MAP_H + 400, fill: '#2f2823' }, st);
  // sidewalks: slightly lighter border along every block
  const riverD = 'M-200,1010 C200,930 520,1060 860,1000 S1400,930 1840,1040';
  el('path', { d: riverD, stroke: '#3c4a3f', 'stroke-width': 186, fill: 'none', opacity: .35 }, st);
  el('path', { d: riverD, stroke: '#1f2a2c', 'stroke-width': 170, fill: 'none' }, st);
  el('path', { d: riverD, stroke: 'url(#water)', 'stroke-width': 160, fill: 'none' }, st);
  const txt = (t, x, y, a) => { const n = el('text', Object.assign({ x, y, 'font-family': 'Menlo, monospace', 'font-size': 15, 'letter-spacing': 2, fill: '#d9c9ae' }, a || {}), st); n.textContent = t; return n; };
  txt(CT.river, 1320, 1000, { 'font-style': 'italic', opacity: .5 });
  for (const bx of [540, 1260]) { el('rect', { x: bx - 22, y: 880, width: 44, height: 220, fill: '#3a312a' }, st); for (const off of [-14, 14]) el('line', { x1: bx + off, y1: 880, x2: bx + off, y2: 1100, stroke: '#d9a95b', 'stroke-width': 3, opacity: .8 }, st); }
  // tram rails
  for (const off of [-9, -3, 3, 9]) el('line', { x1: -200, y1: TRAM_Y + off, x2: MAP_W + 200, y2: TRAM_Y + off, stroke: off % 2 ? '#8a7f72' : '#8a7f72', 'stroke-width': 1.6, opacity: .55 }, st);
  for (const [x, y] of TRAM_STOPS) { el('rect', { x: x - 26, y: y - 24, width: 52, height: 7, rx: 3, fill: '#c9b48e' }, st); el('rect', { x: x - 24, y: y - 30, width: 48, height: 5, rx: 2, fill: '#8e2f22' }, st); }

  const lamps = el('g', {}, st), blocks = el('g', {}, st);
  const isPark = (i, j) => PARK_BLOCKS.some(([a, b]) => a === i && b === j);
  const isPlot = (i, j) => L.plots.some(([a, b]) => a === i && b === j);
  const lm = (i, j) => LMS.find(l => l.i === i && l.j === j);
  const roofs = ['#5a5149', '#544b44', '#5c4c45', '#4e4a46', '#5d5348', '#4c4642'];
  for (let j = 0; j < 5; j++) for (let i = 0; i < 9; i++) {
    if (isPark(i, j) || lm(i, j)) continue;
    const x = blockX(i), y = blockY(j), g = el('g', {}, blocks);
    el('rect', { x: x - 6, y: y - 6, width: B + 12, height: B + 12, rx: 16, fill: '#3a322b' }, g);   // sidewalk
    const isCafe = L.cafeBlock[0] === i && L.cafeBlock[1] === j;
    const type = isPlot(i, j) ? -1 : isCafe ? 2 : Math.floor(r() * 5);
    const base = roofs[Math.floor(r() * roofs.length)];
    const shadow = (bx, by, w, h) => el('rect', { x: bx + 4, y: by + 8, width: w, height: h, rx: 12, fill: '#0000004d' }, g);
    if (type === -1) { el('rect', { x, y, width: B, height: B, rx: 12, fill: '#4a4239' }, g); for (let k = 0; k < 5; k++) el('circle', { cx: x + 15 + r() * (B - 30), cy: y + 15 + r() * (B - 30), r: 2 + r() * 3, fill: '#5a5047' }, g); }
    else if (type === 3) {
      const n = 2 + Math.floor(r() * 2), w = (B - (n - 1) * 10) / n;
      for (let k = 0; k < n; k++) { shadow(x + k * (w + 10), y, w, B); el('rect', { x: x + k * (w + 10), y, width: w, height: B, rx: 10, fill: roofs[Math.floor(r() * roofs.length)] }, g); el('rect', { x: x + k * (w + 10) + w * .45, y: y + 6, width: w * .2, height: B - 12, fill: '#00000014' }, g); }
    } else if (type === 4) {   // courtyard block, very Brno
      shadow(x, y, B, B);
      el('rect', { x, y, width: B, height: B, rx: 12, fill: base }, g);
      el('rect', { x: x + 34, y: y + 34, width: B - 68, height: B - 68, rx: 6, fill: '#3f5a35' }, g);
      el('circle', { cx: x + B / 2, cy: y + B / 2, r: 14, fill: '#4d8340' }, g);
    } else {
      shadow(x, y, B, B);
      el('rect', { x, y, width: B, height: B, rx: 12, fill: base }, g);
      if (type === 0) {
        el('path', { d: `M${x + 8},${y + 8} L${x + B - 8},${y + B - 8} M${x + B - 8},${y + 8} L${x + 8},${y + B - 8}`, stroke: '#00000022', 'stroke-width': 2 }, g);
        el('path', { d: `M${x + 8},${y + 8} L${x + B / 2},${y + B / 2} L${x + B - 8},${y + 8}Z`, fill: '#ffffff08' }, g);
      } else if (type === 1) for (let k = 1; k < 7; k++) el('rect', { x: x + k * B / 7 - 2, y: y + 6, width: 4, height: B - 12, fill: '#00000018' }, g);
      else el('rect', { x: x + 10, y: y + 10, width: B - 20, height: B - 20, rx: 6, fill: '#ffffff07', stroke: '#00000020' }, g);
      // chimneys
      for (let k = 0; k < 2; k++) if (r() < .6) el('rect', { x: x + 14 + r() * (B - 40), y: y + 14 + r() * (B - 40), width: 9, height: 9, rx: 1.5, fill: '#7b5e4c' }, g);
    }
    // lit windows
    for (let k = 0; k < 3; k++) if (r() < .6 && type !== -1) {
      const side = Math.floor(r() * 4), t = 20 + r() * (B - 40);
      const [lx, ly, w, h] = side === 0 ? [x + t, y - 2, 14, 4] : side === 1 ? [x + B - 2, y + t, 4, 14] : side === 2 ? [x + t, y + B - 2, 14, 4] : [x - 2, y + t, 4, 14];
      el('rect', { x: lx, y: ly, width: w, height: h, rx: 2, fill: '#f5d98f' }, g);
      el('circle', { cx: lx + w / 2, cy: ly + h / 2, r: 46, fill: 'url(#glow)' }, lamps);
    }
    // street trees
    for (let k = 0; k < 2; k++) if (r() < .45) { const tx = x + 10 + r() * (B - 20), ty = r() < .5 ? y - 14 : y + B + 14; el('circle', { cx: tx, cy: ty, r: 7, fill: '#3f6e35' }, g); el('circle', { cx: tx - 2, cy: ty - 2, r: 4, fill: '#4d8340' }, g); }
  }
  for (let j = 0; j < 5; j++) for (let i = 0; i < 9; i++) if (r() < .35) {
    const cx = 180 + P * i, cy = 180 + P * j;
    el('circle', { cx, cy, r: 60, fill: 'url(#glow)' }, lamps);
    el('circle', { cx: cx + 14, cy: cy - 14, r: 3, fill: '#f3d9a0' }, lamps);
  }
  // Lužánky park
  const park = el('g', {}, st);
  el('rect', { x: blockX(3), y: blockY(0) - 60, width: 2 * P - 40, height: B + 60, rx: 40, fill: '#3f6e35' }, park);
  el('path', { d: `M${blockX(3) + 20},${blockY(0) + 90} Q${blockX(3) + 160},${blockY(0) - 10} ${blockX(3) + 300},${blockY(0) + 80}`, stroke: '#c9b48e', 'stroke-width': 6, fill: 'none', opacity: .6 }, park);
  for (let k = 0; k < 24; k++) el('circle', { cx: blockX(3) + 20 + r() * 280, cy: blockY(0) - 30 + r() * 150, r: 9 + r() * 14, fill: r() < .5 ? '#4d8340' : '#386130' }, park);
  txt(CT.park, blockX(3) + 160, blockY(0) + B - 12, { 'text-anchor': 'middle', opacity: .7 });
  // landmarks
  for (const l of LMS) {
    const x = blockX(l.i), y = blockY(l.j), cx = x + B / 2, cy = y + B / 2, g = el('g', {}, st);
    if (l.style === 'fortress') {
      el('circle', { cx, cy, r: 82, fill: '#3f6e35' }, g); el('circle', { cx, cy, r: 70, fill: '#4a7a3e' }, g);
      const star = []; for (let k = 0; k < 10; k++) { const a = k * Math.PI / 5 - Math.PI / 2, rr = k % 2 ? 28 : 50; star.push(`${cx + Math.cos(a) * rr},${cy + Math.sin(a) * rr}`); }
      el('polygon', { points: star.join(' '), fill: '#8a7a68', stroke: '#5f5246', 'stroke-width': 3 }, g);
      el('rect', { x: cx - 18, y: cy - 18, width: 36, height: 36, fill: '#a39079' }, g);
      el('circle', { cx: cx + 22, cy: cy - 30, r: 46, fill: 'url(#glow)' }, lamps);
    } else if (l.style === 'church' || l.style === 'bluechurch') {
      el('rect', { x: x - 6, y: y - 6, width: B + 12, height: B + 12, rx: 16, fill: '#3a322b' }, g);
      el('rect', { x: x + 4, y: y + 4, width: B - 8, height: B - 8, rx: 10, fill: '#4f5a3f' }, g);
      el('rect', { x: cx - 22, y: cy - 50, width: 44, height: 96, rx: 4, fill: '#9a8b79' }, g);
      el('path', { d: `M${cx - 22},${cy - 50} L${cx},${cy - 66} L${cx + 22},${cy - 50}Z`, fill: '#7d6f60' }, g);
      for (const dx of [-16, 16]) { el('rect', { x: cx + dx - 8, y: cy + 34, width: 16, height: 16, fill: '#6f8f86' }, g); el('path', { d: `M${cx + dx - 8},${cy + 34} L${cx + dx},${cy + 8} L${cx + dx + 8},${cy + 34}Z`, fill: '#5d8a7e' }, g); }
    } else if (l.style === 'square') {
      el('rect', { x: x - 6, y: y - 6, width: B + 12, height: B + 12, rx: 16, fill: 'url(#cobble)' }, g);
      el('ellipse', { cx, cy, rx: 10, ry: 26, fill: '#1c1a19' }, g);
      el('ellipse', { cx: cx - 3, cy: cy - 6, rx: 3, ry: 12, fill: '#4a4744' }, g);
      for (let k = 0; k < 4; k++) el('rect', { x: x + 12 + k * 32, y: y + 10, width: 14, height: 8, rx: 2, fill: '#c9a77a' }, g);
      el('circle', { cx, cy, r: 70, fill: 'url(#glow)' }, lamps);
    } else if (l.style === 'station') {
      el('rect', { x: x - 6, y: y - 6, width: B + 12, height: B + 12, rx: 16, fill: '#3a322b' }, g);
      el('rect', { x: x - 20, y: y + 20, width: B + 40, height: 60, rx: 6, fill: '#a3927c' }, g);
      el('rect', { x: x - 20, y: y + 20, width: B + 40, height: 12, rx: 4, fill: '#7d6f60' }, g);
      for (let k = 0; k < 7; k++) el('rect', { x: x - 10 + k * 24, y: y + 46, width: 12, height: 16, rx: 6, fill: '#f5d98f' }, g);
      el('rect', { x: cx - 10, y: y - 4, width: 20, height: 26, fill: '#8e7d68' }, g);
      el('circle', { cx, cy: y + 6, r: 6, fill: '#f6ecd9' }, g);
      el('circle', { cx, cy: y + 50, r: 90, fill: 'url(#glow)' }, lamps);
    } else if (l.style === 'castle' || l.style === 'whitecastle') {
      const wall = l.style === 'whitecastle' ? '#ece6d8' : '#a89a86', roof = l.style === 'whitecastle' ? '#b5462f' : '#5d7d70';
      el('circle', { cx, cy, r: 84, fill: '#3f6e35' }, g);
      el('rect', { x: cx - 58, y: cy - 30, width: 116, height: 60, rx: 4, fill: wall }, g);
      el('rect', { x: cx - 50, y: cy - 22, width: 100, height: 44, rx: 2, fill: l.style === 'whitecastle' ? '#d9d1c0' : '#8f826f' }, g);
      for (const [dx, dy] of [[-58, -30], [58, -30], [-58, 30], [58, 30]]) { el('rect', { x: cx + dx - 11, y: cy + dy - 11, width: 22, height: 22, rx: 3, fill: wall }, g); el('rect', { x: cx + dx - 7, y: cy + dy - 7, width: 14, height: 14, fill: roof }, g); }
      if (l.style === 'castle') { el('rect', { x: cx - 12, y: cy - 42, width: 24, height: 60, fill: '#7d7262' }, g); el('path', { d: `M${cx - 12},${cy - 42} L${cx},${cy - 66} L${cx + 12},${cy - 42}Z`, fill: '#4f6f63' }, g); }
      el('circle', { cx, cy, r: 80, fill: 'url(#glow)' }, lamps);
    } else if (l.style === 'ufo') {
      el('rect', { x: x - 6, y: y - 6, width: B + 12, height: B + 12, rx: 16, fill: '#3a322b' }, g);
      el('line', { x1: cx - 70, y1: cy + 40, x2: cx + 70, y2: cy + 40, stroke: '#9aa5ad', 'stroke-width': 10 }, g);
      el('path', { d: `M${cx - 50},${cy + 40} L${cx},${cy - 30} L${cx + 50},${cy + 40}`, stroke: '#9aa5ad', 'stroke-width': 6, fill: 'none' }, g);
      el('ellipse', { cx, cy: cy - 34, rx: 34, ry: 12, fill: '#c9d2d8' }, g);
      el('ellipse', { cx, cy: cy - 38, rx: 16, ry: 7, fill: '#8fa0aa' }, g);
      el('circle', { cx, cy: cy - 34, r: 70, fill: 'url(#glow)' }, lamps);
    }
    if (l.style === 'bluechurch') { el('rect', { x: cx - 22, y: cy - 50, width: 44, height: 96, rx: 4, fill: '#8fb4d4' }, g); el('path', { d: `M${cx - 22},${cy - 50} L${cx},${cy - 66} L${cx + 22},${cy - 50}Z`, fill: '#5b8fbd' }, g); el('rect', { x: cx - 8, y: cy + 30, width: 16, height: 30, fill: '#5b8fbd' }, g); }
    txt(l.name.toUpperCase(), cx, l.style === 'station' ? y + B + 14 : y + B + 2, { 'text-anchor': 'middle', 'font-size': 12, opacity: .75 });
  }
  [[250, 640], [1180, 880], [330, 120], [160, 1070], [1350, 140]].map(([x, y], k) => [CT.districts[k], x, y])
    .forEach(([t, x, y]) => txt(t, x, y, { 'font-family': 'Avenir Next, Futura, sans-serif', 'font-size': 34, 'letter-spacing': 17, fill: '#ffffff12', 'font-weight': 600 }));
  el('circle', { cx: L.cafe.x, cy: L.cafe.y, r: 130, fill: 'url(#bigglow)' }, st);
  for (const [i, j] of L.plots) {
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
    staticCache[cacheKey] = c; done(c);
  };
  img.src = url;
}
buildStaticMap(LAYOUT, c => { staticMap = c; });

// ---------- camera (pan & pinch) ----------
const cam = { x: 0, y: 0, w: MAP_W, h: MAP_H };
function fitCamera() {
  const ar = VW / VH;
  let w = 1250, h = w / ar;
  if (h < 760) { h = 760; w = h * ar; }
  if (ar < 1) { w = 860; h = w / ar; }
  cam.w = w; cam.h = h;
  const c0 = LAYOUT.cafe;
  cam.x = (c0.x + 820) / 2 - w / 2;
  cam.y = (c0.y + 560) / 2 - h / 2;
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
  if (VIEW) return;
  const p = toWorld(sx, sy);
  for (let i = 0; i < S.cafes.length; i++) { const cp = cafePos(S.cafes[i]); if (Math.hypot(p.x - cp.x, p.y - cp.y) < 80) return openPanel('cafe', null, false, i); }
  for (let k = 0; k < PLOTS.length; k++) {
    const [i, j] = PLOTS[k];
    if (p.x > blockX(i) - 10 && p.x < blockX(i) + B + 10 && p.y > blockY(j) - 30 && p.y < blockY(j) + B + 10) {
      if (R() && R().plot === k) return openPanel('roastery');
      if (S.warehouse && S.warehouse.plot === k) return openPanel('warehouse');
      if (rivalBranchAt(k)) return openPanel('rival', 'rival', false, k);
      return openPanel('plot', 'plot', false, k);
    }
  }
  closePanel();
}
addEventListener('resize', () => { const cx = cam.x + cam.w / 2, cy = cam.y + cam.h / 2; resizeCanvas(); cam.h = cam.w * VH / VW; cam.x = cx - cam.w / 2; cam.y = cy - cam.h / 2; clampCam(); });

// ---------- visual effects ----------
const walkers = [], floaters = [], puffs = [];
function spawnWalker(lost) {
  const CAFE = cafePos(C());
  if (walkers.length > 30) return;
  const side = Math.random() < .5 ? -1 : 1, dist = 80 + Math.random() * 200;
  const path = lost
    ? [[CAFE.door[0] + side * 30, CAFE.door[1] + 12], [CAFE.door[0] + side * dist, CAFE.door[1] + 12]]
    : [[CAFE.door[0] + side * dist, CAFE.door[1] + 12], [CAFE.door[0] + side * 8, CAFE.door[1] + 12], [CAFE.door[0] + side * 8, CAFE.y + 50]];
  walkers.push({ path, i: 0, t: 0, speed: 60 + Math.random() * 30, lost, x: path[0][0], y: path[0][1] });
}
function floatText(x, y, txt, color) { if (floaters.length < 12) floaters.push({ x, y, txt, color, t: 0 }); }
function puff(x, y, color, size) { if (puffs.length < 40) puffs.push({ x, y, color, size, t: 0, vx: (Math.random() - .5) * 10 }); }
let lastSaleFloat = 0, lastHomies = 0;
const warnCool = { shelf: 0, green: 0, money: 0 };
fx.sale = (price, id, seg, tip) => {
  Sound.sfx(tip ? 'tip' : 'sale');
  spawnWalker(false); histSale(price + (tip || 0)); addReceipt(id, price, seg, tip);
  const now = performance.now();
  const cp = cafePos(C());
  if (seg === 'homies') { floatText(cp.x, cp.y - 80, `😎 +${price + tip}`, '#f3c45a'); if (performance.now() - lastHomies > 30000) { lastHomies = performance.now(); toast(`😎 THE HOMIES STOPPED BY ${C().name.toUpperCase()} · +${tip} KČ TIP`); } }
  else if (now - lastSaleFloat > 500) { floatText(cp.x, cp.y - 62, `+${price}`, '#e8c690'); lastSaleFloat = now; }
};
fx.lost = () => spawnWalker(true);
fx.delivered = (n, p) => { p = p || cafePos(C()); floatText(p.x - 60, p.y + 80, `+${n} ☕`, '#f6ecd9'); };
fx.batch = n => { Sound.sfx('roast'); const c = plotCenter(R().plot); floatText(c.x, c.y - 70, `+${n}`, '#f6ecd9'); for (let k = 0; k < 5; k++) puff(c.x + (Math.random() - .5) * 40, c.y - 50, '#d9c3a0', 7 + Math.random() * 7); };
fx.event = E => toast(`${E.icon} ${E.name.toUpperCase()} · ${E.desc.toUpperCase()}`);
fx.warn = kind => {
  if (S.tut < TUT_STEPS.length) return;
  const now = Date.now();
  if (now - warnCool[kind] < 45000) return;
  warnCool[kind] = now;
  if (kind === 'shelf') toast(`${C().name} RAN OUT OF COFFEE · CUSTOMERS ARE LEAVING`, true);
  if (kind === 'money') toast('NOT ENOUGH MONEY FOR YOUR SUPPLIER · THE FREE AUTOMAT BLEND IS COMING INSTEAD', true);
  if (kind === 'green') toast(R().autoBuy ? 'NOT ENOUGH MONEY FOR GREEN BEANS · THE ROASTER IS IDLE' : 'THE ROASTER IS OUT OF GREEN BEANS · BUY A SACK', true);
};

// ---------- toast ----------
let toastTimer = null; const toastQ = [];
function toast(msg, warn) {
  if (warn) Sound.sfx('warn'); else if (/COMPLETE|UNLOCKED|OPEN!|CLOSED ITS|PETITION WORKED|DONE/.test(msg)) Sound.sfx('success'); if (toastQ.length > 4) toastQ.shift(); toastQ.push({ msg, warn }); if (!toastTimer) nextToast(); }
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
  if (arg !== undefined && arg !== null) panelArg = arg;
  if (kind === 'cafe') { if (arg === undefined || arg === null) { if (panelKind !== 'cafe') panelArg = 0; } CC = panelArg; }
  Sound.sfx('click');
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
const curSource = () => C().supply.src === 'roastery' ? { name: 'Your roastery', q: R() ? R().roastedQ : 2, price: 0 } : C().supply.src === 'warehouse' ? { name: 'Your warehouse', q: S.warehouse ? S.warehouse.q : 2, price: 0 } : SUPPLIERS.find(s => s.id === C().supply.src);

const BUILD = {};
// --- café ---
BUILD.cafe = {
  html: () => {
    const t = [['info', 'INFO']];
    if (feat('menu')) t.push(['menu', 'MENU']);
    if (feat('supply')) t.push(['supply', 'COFFEE']);
    if (feat('equipment')) t.push(['equip', 'SHOP']);
    if (feat('staff')) t.push(['staff', 'STAFF']);
    if (feat('equipment')) t.push(['look', 'LOOK']);
    if (!t.some(x => x[0] === panelTab)) panelTab = 'info';
    const sw = S.cafes.length > 1 ? `<div class="cafesw"><button data-sw="-1">‹</button><span>CAFÉ ${CC + 1} OF ${S.cafes.length}</span><button data-sw="1">›</button></div>` : '';
    return head(cafeIcon, esc(C().name), 'OPEN NONSTOP · <span data-k="cpmTop"></span>') + sw + tabs(t) + ({ info: cafeInfoHTML, menu: menuHTML, supply: supplyHTML, equip: equipHTML, staff: staffHTML, look: lookHTML }[panelTab])();
  },
  bind: () => {
    panel.querySelectorAll('[data-sw]').forEach(b => b.onclick = () => openPanel('cafe', panelTab, false, (CC + +b.dataset.sw + S.cafes.length) % S.cafes.length));
    const inner = ({ info: bindCafeInfo, menu: bindMenu, supply: bindSupply, equip: bindEquip, staff: bindStaff, look: bindLook }[panelTab])();
    return () => { setK('cpmTop', `${(salesRate() * 60).toFixed(1)} CUPS / MIN`); if (inner) inner(); };
  },
};
function cafeInfoHTML() {
  const T = cType();
  return `<div class="sec"><button class="btn serve" style="width:100%" data-k="counter">☕ Open the counter${rushReadyIn() > 0 ? ' · ' + fmtDur(rushReadyIn()) : ''}</button>
      <div class="hint">Serve customers yourself for 75 s: build each order, earn tips and reputation.</div></div>
    ${feat('menu') ? `<div class="sec"><div class="lbl"><span>Café style</span><button class="btn ghost" data-k="style" style="padding:6px 12px">${C().typeSet ? 'Change' : 'Choose'}</button></div><div class="row"><b>${T.icon} ${T.name.toUpperCase()}</b></div><div class="hint">${T.desc}</div></div>` : ''}
    ${feat('menu') ? '' : `
    <div class="sec" data-k="priceBox"><div class="lbl"><span>Espresso price</span><span>fair ${DRINKS.espresso.fair} Kč</span></div>
      <div class="row"><div class="bar" style="flex:1;height:8px"><i data-k="attr-espresso"></i></div>
      <div class="row" style="gap:6px"><button class="btn ghost" data-pb="-">−</button><span data-k="price-espresso" style="min-width:62px;text-align:center;font-size:16px">${C().menu.espresso.price} Kč</span><button class="btn ghost" data-pb="+">+</button></div></div></div>`}
    <div class="sec" data-k="sourceBox"><div class="lbl"><span>Your coffee</span><span data-k="srcQ"></span></div>
      <div class="row"><b data-k="srcName" style="letter-spacing:.1em"></b><span data-k="srcPrice" style="font-size:12px;color:#6b6157"></span></div>
      <div class="hint" data-k="srcHint"></div></div>
    <div class="sec two">
      <div><div class="lbl">Coffee on shelf</div><div class="big" data-k="shelf"></div><div class="bar"><i data-k="shelfBar"></i></div></div>
      <div><div class="lbl">Cup quality</div><div data-k="q"></div><div class="hint" data-k="qhint"></div></div></div>
    <div class="sec two">
      <div><div class="lbl">Reputation</div><div class="big" data-k="rep"></div><div class="bar g"><i data-k="repBar"></i></div></div>
      <div><div class="lbl">Customers / min</div><div class="big" data-k="cpm"></div><div class="hint" data-k="cpmHint"></div></div></div>
    <div class="sec"><div class="lbl"><span>Who comes here</span></div><div data-k="segs"></div></div>
    <div class="sec"><div class="lbl"><span>Location</span><span data-k="locTot"></span></div><div data-k="loc"></div></div>
    <div class="sec"><div class="lbl"><span>Brno right now</span><span data-k="wx"></span></div><div class="hint" data-k="wxHint"></div></div>
    <div class="sec"><div class="row"><span>Running costs</span><span data-k="costs"></span></div>
      <div class="hint">Rent${C().staff.length ? ', wages' : ''}${S.roastery ? ' and roastery upkeep' : ''} are paid continuously.</div></div>`;
}
function bindCafeInfo() {
  const cb = panel.querySelector('[data-k=counter]'); if (cb) cb.onclick = () => openCounter(CC);
  const sb = panel.querySelector('[data-k=style]'); if (sb) sb.onclick = () => styleModal(CC);
  panel.querySelectorAll('[data-pb]').forEach(b => b.onclick = () => {
    const m = C().menu.espresso; m.price = Math.max(20, Math.min(250, m.price + (b.dataset.pb === '+' ? 5 : -5)));
    setK('price-espresso', `${m.price} Kč`); updateDrinkBars();
  });
  return () => {
    const c = C(), src = curSource();
    updateDrinkBars();
    setK('srcName', src.name.toUpperCase()); setK('srcQ', beans(src.q));
    setK('srcPrice', src.price ? `${src.price} Kč / portion` : ['roastery', 'warehouse'].includes(C().supply.src) ? 'your own' : 'free');
    setK('srcHint', C().supply.src === 'automat' ? 'Free, but bad. Customers notice — it keeps your reputation low.' : C().supply.src === 'roastery' ? 'Delivered by your roastery van.' : C().supply.src === 'warehouse' ? 'Delivered from your warehouse.' : SUPPLIERS.find(s => s.id === C().supply.src).desc);
    setK('shelf', `${Math.floor(c.shelf)}<small style="font-size:16px;opacity:.6"> / ${shelfCap()}</small>`);
    barK('shelfBar', c.shelf / shelfCap());
    const sb = panel.querySelector('[data-k=shelfBar]'); if (sb) sb.parentElement.classList.toggle('r', c.shelf < 4);
    setK('q', beans(serveQ())); setK('qhint', `${serveQ().toFixed(1)} of 5`);
    setK('rep', repPct() + '%'); barK('repBar', c.rep / 1.17);
    setK('cpm', (salesRate() * 60).toFixed(1));
    const raw = rawDemand(), cap = serviceCap();
    setK('cpmHint', raw > cap * 1.02 ? `<span style="color:#c96a4a">${(raw * 60).toFixed(1)} want coffee · you can serve ${(cap * 60).toFixed(1)}</span>` : `you could serve ${(cap * 60).toFixed(1)}`);
    setK('costs', `−${fmt(costPerSec() * 60)} Kč / min`);
    const rates = segmentRates(), tot = Object.values(rates).reduce((a, b) => a + b, 0) || 1;
    setK('segs', Object.entries(rates).sort((a, b) => b[1] - a[1]).map(([k, v]) => `<div style="padding:4px 0"><div class="row"><span>${SEGMENTS[k].icon} ${SEGMENTS[k].name}</span><span>${Math.round(v / tot * 100)}%</span></div><div class="bar" style="height:5px;margin-top:3px"><i style="width:${v / tot * 100}%"></i></div><small style="font-size:10.5px;color:#6b6157">${SEGMENTS[k].desc}</small></div>`).join(''));
    const loc = LOC();
    setK('locTot', `+${Math.round(loc.demand * 100)}% customers`);
    const rp = rivalPull();
    const locOut = rp.total > 0 ? [...loc.out, [`🐙 Big Coffee nearby`, `<span style="color:#c96a4a">−${Math.round(rp.total * 100)}%</span>`]] : loc.out;
    setK('loc', locOut.length ? locOut.map(([a, b]) => `<div class="row" style="padding:3px 0"><span>${a}</span><span>${b}</span></div>`).join('') : '<div class="hint">Nothing special nearby. Build a park on a free plot close to the café.</div>');
    if (WEATHER) {
      setK('wx', `${WEATHER_ICON[WEATHER.kind]} ${WEATHER.temp}°C`);
      setK('wxHint', { rain: 'Rain: hot drinks sell better, cold drinks worse.', storm: 'Storm: fewer people out, hot drinks win.', snow: 'Snow: hot chocolate weather.', fog: 'Foggy and quiet.', cloud: 'Grey sky, normal day.', clear: 'Clear sky: a few more people out.' }[WEATHER.kind] + (WEATHER.temp >= 25 ? ' Hot — cold drinks fly.' : WEATHER.temp <= 5 ? ' Cold — hot drinks are popular.' : ''));
    } else { setK('wx', '—'); setK('wxHint', 'Weather loads when you are online.'); }
  };
}
function lookHTML() {
  const L = C().look;
  return `<div class="sec"><div class="lbl">Colour</div><div class="swatches">${Object.entries(CAFE_COLORS).map(([k, c]) => `<button data-col="${k}" class="${L.color === k ? 'on' : ''}" style="background:${c}" aria-label="${k}"></button>`).join('')}</div></div>
    <div class="sec"><div class="lbl">Shape</div><div class="seg"><button data-shape="round" class="${L.shape === 'round' ? 'on' : ''}">ROUND</button><button data-shape="square" class="${L.shape === 'square' ? 'on' : ''}">SQUARE</button></div></div>
    <div class="sec"><div class="row"><span style="font-size:11px;letter-spacing:.16em;color:#6b6157">STRIPED AWNING</span><button class="toggle ${L.awning ? 'on' : ''}" data-k="awning"></button></div>
      <div class="hint">Friends can visit your city and see your café. Make it yours.</div></div>`;
}
function bindLook() {
  const L = C().look;
  panel.querySelectorAll('[data-col]').forEach(b => b.onclick = () => { L.color = b.dataset.col; save(); refreshPanel(); });
  panel.querySelectorAll('[data-shape]').forEach(b => b.onclick = () => { L.shape = b.dataset.shape; save(); refreshPanel(); });
  panel.querySelector('[data-k=awning]').onclick = () => { L.awning = !L.awning; save(); refreshPanel(); };
  return null;
}
function menuHTML() {
  const ids = Object.keys(DRINKS).filter(id => drinkAvailable(id));
  const locked = Object.keys(DRINKS).filter(id => !drinkAvailable(id) && DRINKS[id].needs && (!DRINKS[id].season || seasonActive(DRINKS[id].season)));
  return `<div class="sec"><div class="lbl"><span>Drinks on the menu</span><span data-k="slots"></span></div>
    ${ids.map(id => {
      const d = DRINKS[id], m = C().menu[id] || (C().menu[id] = { on: false, price: d.fair });
      return `<div class="drink ${m.on ? '' : 'off'}" data-drink="${id}">
        <button class="chk ${m.on ? 'on' : ''}" data-act="toggle" aria-label="On menu"></button>
        <div><b>${d.name}${d.season && SEASON_INFO[d.season] ? ` <span style="font-size:11px">${SEASON_INFO[d.season].icon} LIMITED</span>` : ''}</b><small>${d.shots ? d.shots + (d.shots > 1 ? ' shots' : ' shot') : 'no coffee'} · costs ${d.extra} Kč · fair ${Math.round(d.fair * cType().fair)} Kč</small>
          <div class="bar" style="height:5px;margin-top:6px"><i data-k="attr-${id}"></i></div></div>
        <div class="pr"><button data-act="minus">−</button><span data-k="price-${id}">${m.price} Kč</span><button data-act="plus">+</button></div></div>`;
    }).join('')}
    ${locked.length ? `<div class="hint" style="margin-top:10px">More drinks: ${locked.map(id => `${DRINKS[id].name} (${EQUIP[DRINKS[id].needs].name}${DRINKS[id].needLvl ? ' lvl ' + DRINKS[id].needLvl : ''})`).join(', ')}.</div>` : ''}
    <div class="hint">More drinks bring more customers. The bar shows how attractive your price is.</div></div>`;
}
function bindMenu() {
  panel.querySelectorAll('[data-drink]').forEach(row => {
    const id = row.dataset.drink, m = C().menu[id];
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
    const m = C().menu[id]; if (!m || !drinkAvailable(id)) continue;
    const a = priceAttr(DRINKS[id], m), n = panel.querySelector(`[data-k="attr-${id}"]`);
    if (!n) continue;
    n.style.width = Math.min(100, a / 2 * 100) + '%';
    n.style.background = a < 0.5 ? '#c96a4a' : a < 0.9 ? '#d9a95b' : '#4c8a3f';
  }
}
function supplyHTML() {
  const rows = SUPPLIERS.map(sp => `<div class="rs ${supplierOpen(sp) ? '' : 'locked'}" data-sup="${sp.id}"><div><span class="cat">${sp.from}</span><b>${sp.name}</b>
      <small>${sp.desc}<br>${beans(sp.q)} · ${sp.price ? sp.price + ' Kč per portion + ' + sp.fee + ' Kč delivery' : 'free'}${supplierOpen(sp) ? '' : ` · <b style="display:inline;color:#8e2f22">needs ${sp.rep}% reputation</b>`}</small></div>
      <div><button class="btn ${C().supply.src === sp.id ? 'ghost' : ''}" data-use="${sp.id}" ${supplierOpen(sp) && C().supply.src !== sp.id ? '' : 'disabled'}>${C().supply.src === sp.id ? 'IN USE ✓' : 'USE'}</button></div></div>`).join('');
  const own = S.roastery ? `<div class="rs" data-sup="roastery"><div><span class="cat">Zábrdovice</span><b>Your roastery</b><small>Your own roast, delivered by your van.<br>${beans(R().roastedQ)}</small></div>
      <div><button class="btn ${C().supply.src === 'roastery' ? 'ghost' : ''}" data-use="roastery" ${C().supply.src === 'roastery' ? 'disabled' : ''}>${C().supply.src === 'roastery' ? 'IN USE ✓' : 'USE'}</button></div></div>` : '';
  const whRow = S.warehouse ? `<div class="rs" data-sup="warehouse"><div><span class="cat">Your network</span><b>Your warehouse</b><small>The warehouse van keeps this café stocked.<br>${beans(S.warehouse.q)} · ${Math.floor(S.warehouse.stock)} in stock</small></div>
      <div><button class="btn ${C().supply.src === 'warehouse' ? 'ghost' : ''}" data-use="warehouse" ${C().supply.src === 'warehouse' ? 'disabled' : ''}>${C().supply.src === 'warehouse' ? 'IN USE ✓' : 'USE'}</button></div></div>` : '';
  return `<div class="sec"><div class="lbl"><span>Delivery</span><span data-k="courier"></span></div>
      ${['roastery', 'warehouse'].includes(C().supply.src) ? '<div class="hint">Your own van keeps the shelf full automatically.</div>' : `<div class="row"><button class="btn" data-k="orderNow">Order now</button>
      <div class="row" style="gap:10px"><span style="font-size:11px;letter-spacing:.16em;color:#6b6157">AUTO-ORDER</span><button class="toggle" data-k="auto"></button></div></div>
      <div class="hint">Auto-order sends the courier when the shelf drops below 40%. If you can't afford your supplier, the free Automat Blend comes instead.</div>`}</div>
    <div class="sec"><div class="lbl"><span>Suppliers</span><span>best reputation ${chainRep()}%</span></div>${whRow}${own}${rows}
      <div class="hint">Better coffee → better reputation → better suppliers will work with you.</div></div>`;
}
function bindSupply() {
  panel.querySelectorAll('[data-use]').forEach(b => b.onclick = () => { C().supply.src = b.dataset.use; if (!['roastery', 'warehouse'].includes(b.dataset.use) && !C().supply.order) placeOrder(b.dataset.use, true); toast(`COFFEE NOW FROM ${b.dataset.use === 'roastery' ? 'YOUR ROASTERY' : b.dataset.use === 'warehouse' ? 'YOUR WAREHOUSE' : SUPPLIERS.find(s => s.id === b.dataset.use).name.toUpperCase()}`); save(); refreshPanel(); });
  const on = panel.querySelector('[data-k=orderNow]');
  if (on) on.onclick = () => {
    const r = placeOrder(C().supply.src, false);
    if (r !== 'ok') toast({ busy: 'THE COURIER IS ALREADY ON THE WAY', full: 'THE SHELF IS ALREADY FULL', money: 'NOT ENOUGH MONEY', locked: 'THIS SUPPLIER WON\'T SELL TO YOU YET' }[r], true);
  };
  const at = panel.querySelector('[data-k=auto]');
  if (at) at.onclick = () => { C().supply.auto = !C().supply.auto; panelUpdate(); };
  return () => {
    const o = C().supply.order;
    setK('courier', o ? (o.st === 'in' ? 'COURIER ON THE WAY' : o.st === 'unload' ? 'UNLOADING' : 'COURIER LEAVING') : ['roastery', 'warehouse'].includes(C().supply.src) ? 'OWN VAN' : 'NO DELIVERY RUNNING');
    if (at) at.classList.toggle('on', C().supply.auto);
  };
}
function equipHTML() {
  return `<div class="sec"><div class="lbl"><span>Buy for ${C().name}</span></div>${Object.entries(EQUIP).map(([k, E]) => {
    const lvl = eq(k), next = E.levels[lvl + 1];
    return `<div class="upg"><div><b>${E.name}</b><span>${E.levels[lvl].label}${next ? ` → <b style="display:inline;font-weight:600;letter-spacing:0;text-transform:none">${next.label}</b>` : ''}</span></div>
      ${next ? `<button class="btn" data-eq="${k}">${fmt(next.cost)} Kč</button>` : '<span style="font-size:11px;letter-spacing:.16em">MAX</span>'}</div>`;
  }).join('')}</div>`;
}
function bindEquip() {
  panel.querySelectorAll('[data-eq]').forEach(b => b.onclick = () => {
    const k = b.dataset.eq, next = EQUIP[k].levels[eq(k) + 1];
    if (!next || S.money < next.cost) return;
    S.money -= next.cost; S.stats.invested += next.cost; S.stats.equipBought++; C().equip[k]++;
    for (const id of Object.keys(DRINKS)) if (drinkAvailable(id) && !C().menu[id]) C().menu[id] = { on: menuCount() < menuSlots(), price: DRINKS[id].fair };
    toast(`BOUGHT · ${next.label.toUpperCase()}`); Sound.sfx('buy'); save(); refreshPanel();
  });
  return () => panel.querySelectorAll('[data-eq]').forEach(b => { const n = EQUIP[b.dataset.eq].levels[eq(b.dataset.eq) + 1]; b.disabled = !n || S.money < n.cost; });
}
function staffHTML() {
  const hired = staffDefs(), cand = STAFF.filter(s => !S.cafes.some(c => c.staff.includes(s.id)));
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
    if (C().staff.length >= staffMax()) { toast('NO ROOM BEHIND THE COUNTER · BUY MORE SEATING', true); return; }
    if (S.money < s.hire) { toast('NOT ENOUGH MONEY', true); return; }
    S.money -= s.hire; C().staff.push(s.id); toast(`${s.name.toUpperCase()} JOINED ${C().name}!`); save(); refreshPanel();
  });
  panel.querySelectorAll('[data-fire]').forEach(b => b.onclick = () => { C().staff = C().staff.filter(x => x !== b.dataset.fire); save(); refreshPanel(); });
  return () => panel.querySelectorAll('[data-hire]').forEach(b => { const s = STAFF.find(x => x.id === b.dataset.hire); b.disabled = S.money < s.hire || C().staff.length >= staffMax(); });
}

// --- plot: park or roastery ---
const PARK_PRICE = 15000;
const parkGain = (parks, k) => Math.max(...S.cafes.map(c => locationInfo(cafePos(c), [...parks, k]).demand - locationInfo(cafePos(c), parks).demand));
BUILD.plot = {
  html: () => {
    const k = panelArg;
    if (S.parks.includes(k)) {
      const g = parkGain(S.parks.filter(x => x !== k), k);
      return head(plotIcon, 'YOUR PARK', 'A LITTLE GREEN IN BRNO') + `<div class="sec"><div class="hint" style="font-size:14px;color:#2b241f">People love a park near their café. This one brings up to <b>+${Math.round(g * 100)}%</b> customers to your nearest café and attracts families.</div></div>`;
    }
    const canRoast = feat('roastery') && !S.roastery, canPark = feat('equipment');
    const canCafe = feat('network') && S.cafes.length < MAX_CAFES, cafePrice = CAFE_PRICES[S.cafes.length];
    const canWh = feat('warehouse') && !S.warehouse;
    const mix = segmentMix({ x: plotCenter(k).x, y: plotCenter(k).y }, S.parks);
    const top = Object.entries(mix).filter(([s_]) => s_ !== 'homies').sort((a, b) => b[1] - a[1]).slice(0, 2).map(([s_]) => SEGMENTS[s_].icon + ' ' + SEGMENTS[s_].name).join(', ');
    const opt = (title, price, text, key, btn) => `<div class="sec"><div class="lbl"><span>${title}</span><span>${fmt(price)} Kč</span></div><div class="hint" style="color:#2b241f">${text}</div>
        <button class="btn" style="width:100%;margin-top:10px;padding:14px" data-k="${key}">${btn}</button></div>`;
    return head(plotIcon, 'FREE PLOT', canRoast || canPark || canCafe || canWh ? 'FOR SALE' : 'NOT FOR SALE YET')
      + (canCafe ? opt(`Café #${S.cafes.length + 1}`, cafePrice, `A new café of your chain. Customers around here: <b>${top}</b>. It starts with the free Automat Blend, a home machine and 6 seats.`, 'buyCafe', 'Open a café here') : '')
      + (canWh ? opt('Warehouse', WAREHOUSE_PRICE, `Stores ${WH_CAP} portions. Suppliers deliver in bulk (15% cheaper) or your roastery fills it, and a van supplies your cafés automatically.`, 'buyWh', 'Build a warehouse') : '')
      + (canRoast ? opt('Roastery', ROASTERY_PRICE, `Your own roastery with a small roasting machine and an old van. Upkeep ${fmt(ROASTERY_UPKEEP * 60)} Kč / min.`, 'buyPlot', 'Build roastery here') : '')
      + (canPark ? opt('Park', PARK_PRICE, `Trees, a fountain and benches. Brings families, and the closer to a café the more customers: <b>+${Math.round(parkGain(S.parks, k) * 100)}%</b>.`, 'buyPark', 'Build a park') : '')
      + (!canRoast && !canPark && !canCafe && !canWh ? `<div class="sec"><div class="hint">Keep growing — goals unlock what you can build here.</div></div>` : '');
  },
  bind() {
    const k = panelArg, q = key => panel.querySelector(`[data-k=${key}]`);
    const buy = (key, price, fn) => { const b = q(key); if (b) b.onclick = () => { if (S.money < price) { toast('NOT ENOUGH MONEY', true); return; } S.money -= price; S.stats.invested += price; fn(); save(); }; };
    buy('buyPlot', ROASTERY_PRICE, () => { S.roastery = newRoastery(k); S.coach.push({ f: 'roasteryBuilt', i: 0 }); toast('YOUR ROASTERY IS OPEN!'); closePanel(); });
    buy('buyPark', PARK_PRICE, () => { S.parks.push(k); toast('A NEW PARK FOR BRNO!'); closePanel(); });
    buy('buyWh', WAREHOUSE_PRICE, () => { S.warehouse = newWarehouse(k); toast('WAREHOUSE BUILT · SET YOUR CAFÉS TO "YOUR WAREHOUSE"'); openPanel('warehouse'); });
    const bc = q('buyCafe');
    if (bc) bc.onclick = () => {
      const price = CAFE_PRICES[S.cafes.length];
      if (S.money < price) { toast('NOT ENOUGH MONEY', true); return; }
      const base = S.profile ? S.profile.chain.split(' ')[0] : S.cafes[0].name;
      showModal(`<h2>NEW CAFÉ</h2><p>Name your café #${S.cafes.length + 1}.</p><label class="fld">Name<input class="inp" data-k="nm" maxlength="16" value="${esc(base + ' ' + (S.cafes.length + 1))}"></label>
        <button class="btn" data-ok>Open it · ${fmt(price)} Kč</button><button class="btn ghost" data-no>Cancel</button>`, m => {
        m.querySelector('[data-no]').onclick = hideModal;
        m.querySelector('[data-ok]').onclick = () => {
          if (S.money < price) return;
          S.money -= price; S.stats.invested += price;
          const c = newCafe(m.querySelector('[data-k=nm]').value.trim() || base, k);
          if (feat('menu')) c.menu.americano = { on: true, price: DRINKS.americano.fair };
          S.cafes.push(c); save(); hideModal(); toast(`${c.name.toUpperCase()} IS OPEN!`); openPanel('cafe', 'info', false, S.cafes.length - 1);
        };
      });
    };
    return () => {
      const dis = (key, p) => { const b = q(key); if (b) b.disabled = S.money < p; };
      dis('buyPlot', ROASTERY_PRICE); dis('buyPark', PARK_PRICE); dis('buyWh', WAREHOUSE_PRICE); dis('buyCafe', CAFE_PRICES[S.cafes.length] || 1e12);
    };
  },
};

// --- Big Coffee branch ---
const octoIcon = `<svg viewBox="0 0 52 52" width="52"><circle cx="26" cy="26" r="24" fill="#1f2b26"/><text x="26" y="34" font-size="24" text-anchor="middle">🐙</text></svg>`;
BUILD.rival = {
  html: () => {
    const b = rivalBranchAt(panelArg); if (!b) return head(octoIcon, 'BIG COFFEE', 'GONE') + '<div class="sec"><div class="hint">This branch is closed.</div></div>';
    const [ci] = nearestCafe(b.plot), c = S.cafes[ci], R_ = S.rival;
    return head(octoIcon, 'BIG COFFEE', 'BRANCH · "COFFEE FOR EVERYONE"') + `
      <div class="sec"><div class="hint" style="color:#2b241f;font-size:14px">A chain branch: ${RIVAL_Q}★ coffee, ${RIVAL_REP}% reputation, huge ads. It takes customers from <b>${esc(c.name)}</b>.</div></div>
      <div class="sec"><div class="lbl"><span>Customer loyalty to Big Coffee</span><span data-k="hp"></span></div><div class="bar r"><i data-k="hpBar"></i></div>
        <div class="hint" data-k="hpHint"></div></div>
      <div class="sec"><div class="lbl"><span>Petition of the neighbours</span><span data-k="petSt"></span></div>
        <div class="hint">With ${esc(c.name)} at 85% reputation or more, the neighbours can ask the city to close this branch. It takes 3 minutes.</div>
        <button class="btn" style="width:100%;margin-top:10px;padding:14px" data-k="petition">Start a petition</button></div>
      <div class="sec"><div class="hint">How to beat them: serve better coffee than ${RIVAL_Q}★ and keep reputation high. Customers will slowly leave Big Coffee until the branch closes. Closed so far: ${R_.closed}.</div></div>`;
  },
  bind() {
    const k = panelArg, pb = panel.querySelector('[data-k=petition]');
    if (pb) pb.onclick = () => {
      const R_ = S.rival, b = rivalBranchAt(k); if (!b) return;
      if (R_.petition) { toast('A PETITION IS ALREADY RUNNING', true); return; }
      if (S.t < R_.petitionReady) { toast('THE NEIGHBOURS NEED A BREAK BEFORE THE NEXT PETITION', true); return; }
      R_.petition = { plot: k, end: S.t + 180 }; toast('📜 PETITION STARTED · KEEP YOUR REPUTATION UP FOR 3 MINUTES'); save(); panelUpdate();
    };
    return () => {
      const b = rivalBranchAt(k); if (!b) return;
      const [ci] = nearestCafe(b.plot), c = S.cafes[ci], R_ = S.rival;
      setK('hp', Math.ceil(b.health) + '%'); barK('hpBar', b.health / 100);
      const better = serveQ(c) - RIVAL_Q;
      setK('hpHint', better > 0 && repPct(c) > 70 ? `<span style="color:#4c8a3f">Customers are leaving them — ${esc(c.name)} serves ${serveQ(c).toFixed(1)}★ at ${repPct(c)}%.</span>` : `They are holding on. ${esc(c.name)} needs more than ${RIVAL_Q}★ and over 70% reputation.`);
      const pt = R_.petition;
      setK('petSt', pt ? (pt.plot === k ? `${fmtDur((pt.end - S.t) / Math.max(1, S.speed))} left` : 'running elsewhere') : S.t < R_.petitionReady ? `ready in ${fmtDur(R_.petitionReady - S.t)}` : repPct(c) >= 85 ? 'ready' : `needs 85% (now ${repPct(c)}%)`);
      if (pb) pb.disabled = !!pt || S.t < R_.petitionReady || repPct(c) < 85;
    };
  },
};

// --- warehouse ---
const whIcon = `<svg viewBox="0 0 52 52" width="52"><circle cx="26" cy="26" r="24" fill="#5d6b74"/><path d="M13 24l13-8 13 8v13H13z" fill="#d8e6f0"/><rect x="21" y="29" width="10" height="8" fill="#2f3b43"/></svg>`;
BUILD.warehouse = {
  html: () => {
    const w = S.warehouse;
    const srcs = [...SUPPLIERS.map(sp => [sp.id, sp.name, supplierOpen(sp), `${sp.q}★ · ${sp.price ? Math.round(sp.price * 0.85 * 10) / 10 + ' Kč bulk' : 'free'}`]), ...(S.roastery ? [['roastery', 'Your roastery', true, `${R().roastedQ.toFixed(1)}★ · own roast`]] : [])];
    const served = S.cafes.filter(c => c.supply.src === 'warehouse');
    return head(whIcon, 'WAREHOUSE', '<span data-k="whStatus"></span>') + `
      <div class="sec two"><div><div class="lbl">Stock</div><div class="big" data-k="stock"></div><div class="bar"><i data-k="stockBar"></i></div></div>
        <div><div class="lbl">Quality</div><div data-k="q"></div></div></div>
      <div class="sec"><div class="lbl"><span>Fills up from</span></div>
        ${srcs.map(([id, name, open, info]) => `<div class="rs ${open ? '' : 'locked'}"><div><b>${name}</b><small>${info}</small></div><button class="btn ${w.src === id ? 'ghost' : ''}" data-src="${id}" ${open && w.src !== id ? '' : 'disabled'}>${w.src === id ? 'IN USE ✓' : 'USE'}</button></div>`).join('')}
        ${w.src !== 'roastery' ? `<div class="row" style="margin-top:8px"><span style="font-size:11px;letter-spacing:.16em;color:#6b6157">AUTO-ORDER BELOW 50%</span><button class="toggle" data-k="auto"></button></div>` : ''}</div>
      <div class="sec"><div class="lbl"><span>Supplies</span><span>${served.length} / ${S.cafes.length} cafés</span></div>
        ${S.cafes.map((c, i) => `<div class="row" style="padding:6px 0"><span>${esc(c.name)}</span><button class="btn ${c.supply.src === 'warehouse' ? 'ghost' : ''}" data-serve="${i}">${c.supply.src === 'warehouse' ? 'SUPPLIED ✓' : 'SUPPLY FROM HERE'}</button></div>`).join('')}
        <div class="hint">The warehouse van (${WH_VAN_CAP} portions) drives to whichever café runs lowest.</div></div>`;
  },
  bind() {
    const w = S.warehouse;
    panel.querySelectorAll('[data-src]').forEach(b => b.onclick = () => { w.src = b.dataset.src; save(); refreshPanel(); });
    panel.querySelectorAll('[data-serve]').forEach(b => b.onclick = () => { const c = S.cafes[+b.dataset.serve]; c.supply.src = c.supply.src === 'warehouse' ? 'automat' : 'warehouse'; save(); refreshPanel(); });
    const at = panel.querySelector('[data-k=auto]'); if (at) at.onclick = () => { w.auto = !w.auto; panelUpdate(); };
    return () => {
      setK('stock', `${Math.floor(w.stock)}<small style="font-size:16px;opacity:.6"> / ${WH_CAP}</small>`); barK('stockBar', w.stock / WH_CAP);
      setK('q', beans(w.q));
      setK('whStatus', w.order ? 'DELIVERY ON THE WAY' : w.van.st === 'home' ? 'VAN READY' : 'VAN OUT');
      if (at) at.classList.toggle('on', w.auto);
    };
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
  const notServed = S.cafes.filter(c => c.supply.src !== 'roastery' && c.supply.src !== 'warehouse');
  return `${notServed.length ? `<div class="sec"><div class="hint" style="color:#8e2f22">${notServed.map(c => esc(c.name)).join(', ')} still ${notServed.length > 1 ? 'buy' : 'buys'} from a supplier.</div><button class="btn" style="width:100%;margin-top:8px" data-k="useOwn">Supply ${notServed.length > 1 ? 'them' : esc(notServed[0].name)} from here</button></div>` : ''}
    <div class="sec"><div class="lbl"><span>Now roasting</span><span data-k="batchInfo"></span></div>
      <div class="preview" style="margin-top:0"><div><b data-k="blendName"></b><small style="font-size:11px;color:#6b6157;letter-spacing:.1em" data-k="blendSub"></small></div><div data-k="blendQ"></div></div>
      <div class="bar" style="margin-top:12px"><i data-k="progBar"></i></div></div>
    <div class="sec"><button class="btn serve" style="width:100%" data-k="hand">🔥 Roast a batch by hand</button><div class="hint">Time the drop yourself — a perfect roast beats the machine by up to +0.7★.</div></div>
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
  if (uo) uo.onclick = () => { S.cafes.forEach(c => { if (c.supply.src !== 'warehouse') c.supply.src = 'roastery'; }); toast('YOUR CAFÉS NOW GET YOUR OWN ROAST'); save(); refreshPanel(); };
  panel.querySelectorAll('[data-flame]').forEach(b => b.onclick = () => { r.flame = b.dataset.flame; panelUpdate(); });
  panel.querySelector('[data-k=auto]').onclick = () => { r.autoBuy = !r.autoBuy; panelUpdate(); };
  panel.querySelector('[data-k=hand]').onclick = handRoast;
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
    return head(goalIcon, 'GOALS', `CHAPTER ${chapterIdx() + 1} · ${CHAPTERS[chapterIdx()].name.toUpperCase()}`)
      + `<div class="sec"><div class="hint">${CHAPTERS[chapterIdx()].text} <b>${S.goal} / ${GOALS.length}</b> goals done.</div></div>`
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
      S.money += g.reward; S.goal++; toast(`GOAL COMPLETE · +${fmt(g.reward)} KČ`); afterGoal();
      if (g.unlock) {
        for (const f of g.unlock) {
          if (!S.feat.includes(f)) S.feat.push(f);
          if (FEATURE_COACH[f]) S.coach.push({ f, i: 0 });
          toast(`UNLOCKED · ${FEATURE_NAMES[f].toUpperCase()}`);
        }
        if (g.unlock.includes('menu')) S.cafes.forEach(c => { c.menu.americano = c.menu.americano || { on: true, price: DRINKS.americano.fair }; });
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
function startOver() {
  showModal(`<h2>START OVER?</h2><p>All cafés, cities, money and goals are gone for good. Your name, chain name, login and friends stay.</p>
    <button class="btn" data-yes style="background:#c96a4a;color:#fff">Yes, start from zero</button><button class="btn ghost" data-no>Keep playing</button>`, m => {
    m.querySelector('[data-no]').onclick = hideModal;
    m.querySelector('[data-yes]').onclick = async () => {
      const keep = { profile: S.profile, cafe: S.city === 'brno' ? S.cafes[0].name : S.cityData.brno.cafes[0].name, ui: { music: S.ui.music, sfx: S.ui.sfx, ambient: S.ui.ambient } };
      S = newState(); S.profile = keep.profile; Object.assign(S.ui, keep.ui);
      S.cafes[0].name = keep.cafe;
      S.lastActive = Date.now();
      localStorage.setItem(SAVE_KEY, JSON.stringify(S));
      m.querySelector('[data-yes]').textContent = 'Resetting…';
      try { await syncNow(); } catch (e) {}
      location.reload();
    };
  });
}
function welcomeBack(r) {
  showModal(`<h2>WELCOME BACK</h2><p>You were away for ${fmtAway(r.secs)}. ${C().name} kept brewing at half pace.</p>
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
  network: [
    { target: 'plot', text: 'You can open more cafés now (up to 5). Tap a free plot — each part of Brno has different customers.', done: () => panelKind === 'plot' },
    { target: '[data-k="buyCafe"]', text: 'Open a café here when you have the money. Each café has its own menu, staff and look.', ok: true, need: 'plot' },
  ],
  warehouse: [
    { target: 'plot', text: 'Warehouse unlocked. It buys coffee in bulk and a van keeps your cafés stocked. Tap a free plot.', done: () => panelKind === 'plot' },
    { target: '[data-k="buyWh"]', text: 'Build it here, then choose which cafés it supplies.', ok: true, need: 'plot' },
  ],
  rival: [
    { target: 'rivalPlot', text: 'Big Coffee opened a branch near you. Tap it to see what it does.', done: () => panelKind === 'rival' },
    { target: '[data-k="hpBar"]', text: 'Beat them with better coffee and reputation — their customers will leave. At 85% reputation you can also start a petition.', ok: true, need: 'rival' },
  ],
  counter: [{ target: '#serve-btn', text: 'New: serve customers yourself! Open the counter, build each order and earn big tips.', ok: true }],
  praha: [{ target: '#hud .city h1', text: 'Praha is unlocked! Tap the city name any time to see your cities.', ok: true }],
  bratislava: [{ target: '#hud .city h1', text: 'Bratislava is unlocked! Tap the city name to expand there.', ok: true }],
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
  if (t === 'cafe') { const c0 = cafePos(S.cafes[0]); return around(c0.x, c0.y, 62, true); }
  if (t === 'roastery') { if (!R()) return null; const c = plotCenter(R().plot); return around(c.x, c.y, 85); }
  if (t === 'plot') { const k0 = PLOTS.findIndex((_, i) => !plotUsed(i)); const c = plotCenter(k0); return around(c.x, c.y, 60, true); }
  if (t === 'rivalPlot') { if (!S.rival || !S.rival.branches.length) return null; const c = plotCenter(S.rival.branches[S.rival.branches.length - 1].plot); return around(c.x, c.y, 70); }
  if (t === 'courier') { const c0 = cafePos(S.cafes[0]), o = S.cafes[0].supply.order; if (!o) return around(c0.door[0], c0.door[1], 50, true); const v = pointOn(courierRoute(c0.door), o.pos); return around(v.x, v.y, 36, true); }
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
  if (!step || VIEW || !modal.classList.contains('hidden')) { coachEl.classList.add('hidden'); return; }
  if (step.done && step.done()) { advanceStep(); step = currentStep(); if (!step) { coachEl.classList.add('hidden'); return; } }
  let target = step.target, text = step.text, ok = !!step.ok;
  if (step.need && panelKind !== step.need) {
    target = step.need === 'goals' ? '#goals-btn' : step.need === 'rival' ? 'rivalPlot' : step.need;
    text = `Tap the ${step.need === 'cafe' ? 'café' : step.need} to continue.`; ok = false;
  } else if (!step.need && panelKind && ['cafe', 'roastery', 'plot', 'courier', 'rivalPlot'].includes(target) && (VW < 900 || VH > VW)) {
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
let receiptSeq = 0;
let receiptDirty = false;
function addReceipt(id, price, seg, tip) {
  const staff = staffDefs(), who = staff.length ? staff[Math.floor(Math.random() * staff.length)].name : 'You';
  const S_ = SEGMENTS[seg] || {};
  receiptQ.unshift({ name: DRINKS[id].name, price: price + (tip || 0), who: `${S_.icon || ''} ${who}${S.cafes.length > 1 ? ' · ' + C().name : ''}${tip ? ' · TIP' : ''}` });
  if (receiptQ.length > 3) receiptQ.length = 3;
  receiptSeq++;
  receiptDirty = true;
}
function renderReceipts() {
  receiptsEl.classList.toggle('hidden', S.tut < 5 || !receiptQ.length || !!VIEW);
  receiptsEl.classList.toggle('closed', !S.ui.receipts);
  if (!receiptDirty) return; receiptDirty = false;
  receiptsEl.querySelector('.list').innerHTML = receiptQ.map((r, i) => `<div class="rc ${i === 0 ? 'new' : ''}" data-seq="${receiptSeq}" style="opacity:${1 - i * 0.25}"><span>${r.name.toUpperCase()}</span><span>${r.price} KČ</span><small>${r.who.toUpperCase()}</small></div>`).join('');
}
receiptsEl.onclick = () => { S.ui.receipts = !S.ui.receipts; renderReceipts(); };

// stats panel
const statIcon = `<svg viewBox="0 0 52 52" width="52"><circle cx="26" cy="26" r="24" fill="#2b241f"/><rect x="15" y="28" width="5" height="10" fill="#d9a95b"/><rect x="23.5" y="20" width="5" height="18" fill="#d9a95b"/><rect x="32" y="14" width="5" height="24" fill="#d9a95b"/></svg>`;
BUILD.stats = {
  html: () => head(statIcon, 'STATS', `${C().name} · ${S.profile ? S.profile.chain.toUpperCase() : ''}`) + `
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
      : `<div class="sec">${!list ? '<div class="hint">Loading…</div>' : list.map((p, i) => `<div class="lb ${p.id === boardData.me ? 'me' : ''}" data-visit="${i}"><span class="pos">${i + 1}</span>
          <div><b>${esc(p.nickname)}</b><small>${esc(p.chain)} · ${fmt(p.cups)} cups · ❤️ ${p.likes || 0}</small></div><span class="val">${fmt(p.value)} Kč<small style="display:block;text-align:right">${p.id === boardData.me ? 'you' : 'visit ›'}</small></span></div>`).join('')}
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
    panel.querySelectorAll('[data-visit]').forEach(row => row.onclick = () => {
      const list = panelTab === 'global' ? boardData.global : boardData.friends, p = list[+row.dataset.visit];
      if (p && p.id !== boardData.me) startVisit(p);
    });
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

// ---------- city picker ----------
function switchCity(id) {
  if (id === S.city) return;
  closePanel(); hideModal();
  S.cityData[S.city] = pickCity();
  Object.assign(S, S.cityData[id]); delete S.cityData[id];
  S.city = id; CC = 0; applyLayout();
  staticMap = null; buildStaticMap(LAYOUT, c => { staticMap = c; });
  walkers.length = 0; fitCamera(); fetchWeather();
  toast(`WELCOME TO ${CITIES[id].name.toUpperCase()}`); save();
}
function cityPicker() {
  const rows = Object.entries(CITIES).map(([id, c]) => {
    const here = id === S.city, owned = here || !!S.cityData[id], unlocked = id === 'brno' || feat(id);
    const n = here ? S.cafes.length : owned ? S.cityData[id].cafes.length : 0;
    return `<div class="rs ${unlocked ? '' : 'locked'}"><div><b>${c.name.toUpperCase()}</b><small>${owned ? `${n} café${n > 1 ? 's' : ''}${here ? ' · you are here' : ''}` : unlocked ? `Open your first café here · ${fmt(c.price)} Kč` : 'Unlocks with a goal'}</small></div>
      ${here ? '<span style="font-size:11px;letter-spacing:.16em">HERE</span>' : owned ? `<button class="btn" data-go="${id}">Go</button>` : `<button class="btn" data-open="${id}" ${unlocked && S.money >= c.price ? '' : 'disabled'}>Open</button>`}</div>`;
  }).join('');
  showModal(`<h2>YOUR CITIES</h2><p>Money is shared. Every city has its own cafés, roastery and customers, and keeps running while you are elsewhere.</p><div style="text-align:left">${rows}</div><button class="btn ghost" data-x>Close</button>`, m => {
    m.querySelector('[data-x]').onclick = hideModal;
    m.querySelectorAll('[data-go]').forEach(b => b.onclick = () => switchCity(b.dataset.go));
    m.querySelectorAll('[data-open]').forEach(b => b.onclick = () => {
      const id = b.dataset.open, c = CITIES[id];
      if (S.money < c.price) return;
      S.money -= c.price; S.stats.invested += c.price;
      const base = S.profile ? S.profile.chain.split(' ')[0] : S.cafes[0].name;
      S.cityData[id] = newCityData(`${base} ${c.name.slice(0, 3).toUpperCase()}`);
      switchCity(id);
    });
  });
}
$('#hud .city h1').onclick = cityPicker;

// visiting a friend's city
const visitEl = $('#visit');
function startVisit(p) {
  const c = p.city;
  if (!c) { toast(`${(p.nickname || 'THIS PLAYER').toUpperCase()} HASN'T OPENED THEIR CITY YET`, true); return; }
  const prevCity = CITY; setCityGlobals(c.city || 'brno'); const layout = genLayout(c.seed || 0); setCityGlobals(prevCity);
  VIEW = { city: c.city || 'brno', id: p.id, nick: p.nickname, chain: p.chain, likes: p.likes || 0, layout, static: staticCache[(c.city || 'brno') + ':' + layout.seed] || null,
    parks: c.parks || [], roasteryPlot: c.roasteryPlot ?? null, warehousePlot: c.warehousePlot ?? null, rivalPlots: c.rivalPlots || [], name: c.name || p.chain,
    cafes: (c.cafes || [{ plot: null, name: c.name, look: c.look, equip: c.equip }]).map(x => ({ name: x.name || p.chain, look: x.look || { color: 'red', shape: 'round', awning: false }, equip: x.equip || {},
      pos: x.plot === null || x.plot === undefined ? layout.cafe : (() => { const q = plotCenter(x.plot, layout); return { x: q.x, y: q.y, door: [q.x, 180 + 180 * layout.plots[x.plot][1]] }; })() })) };
  if (!VIEW.static) buildStaticMap(layout, img => { if (VIEW && VIEW.layout.seed === layout.seed) VIEW.static = img; });
  closePanel(); hideModal();
  cam.x = layout.cafe.x - cam.w / 2; cam.y = layout.cafe.y - cam.h / 2; clampCam();
  visitEl.querySelector('b').textContent = `${p.nickname} · ${VIEW.name}`;
  visitEl.querySelector('small').textContent = p.chain;
  visitEl.querySelector('[data-k=likes]').textContent = `❤️ ${VIEW.likes}`;
  visitEl.classList.remove('hidden'); document.body.classList.add('visiting');
}
function endVisit() { VIEW = null; setCityGlobals(S.city); visitEl.classList.add('hidden'); document.body.classList.remove('visiting'); fitCamera(); }
visitEl.querySelector('[data-k=back]').onclick = endVisit;
visitEl.querySelector('[data-k=like]').onclick = async () => {
  if (!VIEW) return;
  const r = await Cloud.likeCity(VIEW.id);
  if (r && r.ok) { VIEW.likes++; visitEl.querySelector('[data-k=likes]').textContent = `❤️ ${VIEW.likes}`; toast(`YOU LIKED ${VIEW.nick.toUpperCase()}'S CITY`); }
  else toast(r && r.error === 'already' ? 'YOU ALREADY LIKED THIS CITY' : 'COULD NOT SEND THE LIKE', true);
};
const citySnapshot = () => ({ city: S.city, seed: S.citySeed, name: S.cafes[0].name, look: S.cafes[0].look, equip: { seats: S.cafes[0].equip.seats, decor: S.cafes[0].equip.decor, music: S.cafes[0].equip.music }, parks: S.parks, roasteryPlot: S.roastery ? S.roastery.plot : null, warehousePlot: S.warehouse ? S.warehouse.plot : null, rivalPlots: S.rival ? S.rival.branches.map(b => b.plot) : [],
  cafes: S.cafes.map(c => ({ plot: c.plot, name: c.name, look: c.look, equip: { seats: c.equip.seats, decor: c.equip.decor, music: c.equip.music } })) });

// onboarding: name yourself and your chain
function onboarding() {
  showModal(`<div class="logo">BEANIES</div><p>Your own coffee chain in Brno. First, a few names.</p>
    <label class="fld">Your nickname<input class="inp" data-k="nick" maxlength="20" placeholder="e.g. Milarrdo"></label>
    <label class="fld">Name of your coffee chain<input class="inp" data-k="chain" maxlength="24" placeholder="e.g. SGØK Coffee"></label>
    <label class="fld">Name of your first café<input class="inp" data-k="cafe" maxlength="16" value="${esc(C().name)}"></label>
    <button class="btn" data-ok>Open the café</button>`, m => {
    m.querySelector('[data-ok]').onclick = () => {
      const nick = m.querySelector('[data-k=nick]').value.trim(), chain = m.querySelector('[data-k=chain]').value.trim(), cafe = m.querySelector('[data-k=cafe]').value.trim();
      if (!nick || !chain) { toast('PICK A NICKNAME AND A CHAIN NAME', true); return; }
      S.profile = { nick, chain }; if (cafe) C().name = cafe;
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
    <label class="fld">First café<input class="inp" data-k="cafe" maxlength="16" value="${esc(C().name)}"></label>
    <button class="btn" data-save>Save names</button>
    <div class="acct"><b>SOUND</b><div class="row" style="margin-top:8px"><span>Lo-fi music</span><button class="toggle ${S.ui.music ? 'on' : ''}" data-snd="music"></button></div>
      <div class="row" style="margin-top:8px"><span>Sound effects</span><button class="toggle ${S.ui.sfx ? 'on' : ''}" data-snd="sfx"></button></div>
      <div class="row" style="margin-top:8px"><span>City sounds</span><button class="toggle ${S.ui.ambient ? 'on' : ''}" data-snd="ambient"></button></div></div>
    <button class="btn ghost" data-cities>Your cities</button>
    <div class="acct"><b>ACCOUNT</b><p>${!online ? 'Offline — progress is saved on this device.' : email ? `Linked to ${esc(email)}. Your progress syncs to every device.` : 'Guest account. Save it with an email and password to play on your iPad too.'}</p>
      ${online && !email ? `<button class="btn ghost" data-link>Save account (email + password)</button>` : ''}
      ${online ? `<button class="btn ghost" data-signin>I already have an account</button>` : ''}</div>
    <button class="btn" data-ok>Resume</button>
    <button class="btn ghost" data-reset>Start over</button>`, m => {
    m.querySelector('[data-ok]').onclick = hideModal;
    m.querySelectorAll('[data-snd]').forEach(b => b.onclick = () => { const k = b.dataset.snd; S.ui[k] = !S.ui[k]; b.classList.toggle('on', S.ui[k]); Sound.set({ [k]: S.ui[k] }); save(); });
    m.querySelector('[data-cities]').onclick = cityPicker;
    m.querySelector('[data-save]').onclick = () => {
      const nick = m.querySelector('[data-k=nick]').value.trim(), chain = m.querySelector('[data-k=chain]').value.trim(), cafe = m.querySelector('[data-k=cafe]').value.trim();
      if (nick && chain) S.profile = { nick, chain };
      if (cafe) C().name = cafe;
      save(); syncNow(); toast('NAMES SAVED'); hideModal();
    };
    const l = m.querySelector('[data-link]'); if (l) l.onclick = () => emailFlow('link');
    const si = m.querySelector('[data-signin]'); if (si) si.onclick = () => emailFlow('signin');
    m.querySelector('[data-reset]').onclick = startOver;
  });
}
function emailFlow(mode) {
  showModal(`<h2>${mode === 'link' ? 'SAVE YOUR ACCOUNT' : 'SIGN IN'}</h2>
    <p>${mode === 'link' ? 'Pick an email and password. Your current progress stays and syncs to your other devices.' : 'Use the email and password you saved on your other device. This device will load that game.'}</p>
    <label class="fld">Email<input class="inp" data-k="email" type="email" autocomplete="email" inputmode="email"></label>
    <label class="fld">Password<input class="inp" data-k="pw" type="password" autocomplete="${mode === 'link' ? 'new-password' : 'current-password'}" minlength="6"></label>
    <button class="btn" data-go>${mode === 'link' ? 'Save account' : 'Sign in'}</button>
    <button class="btn ghost" data-cancel>Cancel</button>`, m => {
    m.querySelector('[data-cancel]').onclick = hideModal;
    m.querySelector('[data-go]').onclick = async () => {
      const email = m.querySelector('[data-k=email]').value.trim(), pw = m.querySelector('[data-k=pw]').value;
      if (!email || pw.length < 6) { toast('ENTER AN EMAIL AND A PASSWORD OF AT LEAST 6 CHARACTERS', true); return; }
      if (mode === 'link') {
        const r = await Cloud.linkEmail(email, pw);
        if (r.error) { toast(/registered|exists/i.test(r.error) ? 'THIS EMAIL ALREADY HAS AN ACCOUNT · USE SIGN IN' : 'COULD NOT SAVE · ' + r.error.toUpperCase().slice(0, 60), true); return; }
        toast(r.confirmNeeded ? 'ALMOST DONE · CONFIRM THE LINK WE EMAILED YOU' : 'ACCOUNT SAVED · PROGRESS SYNCS NOW');
        hideModal(); syncNow(); return;
      }
      const err = await Cloud.signIn(email, pw);
      if (err) { toast('WRONG EMAIL OR PASSWORD', true); return; }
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
  try { await Cloud.ensureProfile(S.profile.nick, S.profile.chain); S.lastActive = Date.now(); await Cloud.pushSave(S, companyValue(), S.stats.cups, citySnapshot()); lastPush = Date.now(); } catch (e) {}
  syncing = false;
}
async function cloudBoot() {
  const u = await Cloud.init();
  if (!u) return;
  try {
    const cloud = await Cloud.pullSave();
    if (cloud && (cloud.v === S.v || cloud.v === 4) && (cloud.lastActive || 0) > (S.lastActive || 0) + 5000) {
      S = cloud;
      if (S.v === 4) { S.cafes = [{ ...S.cafe, plot: null, supply: S.supply }]; delete S.cafe; delete S.supply; if (S.roastery) S.roastery.van = { st: 'home', pos: 0, load: 0, q: 2, timer: 0, dir: 1, target: null }; S.v = 5; }
      fillDefaults(); applyLayout(); CC = 0;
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
  put('cityname', $('#hud .city h1'), 'text', CITIES[S.city].name.toUpperCase()); $('#hud .city h1').classList.toggle('long', CITIES[S.city].name.length > 6);
  put('value', valueEl, 'text', `VALUE ${fmt(companyValue())} KČ${WEATHER ? ` · ${WEATHER_ICON[WEATHER.kind]} ${WEATHER.temp}°C` : ''}${SEASON ? ' · ' + SEASON_INFO[SEASON].icon : ''}`);
  $('#money-pill').classList.toggle('debt', S.money < 0);
  if (typeof Sound !== 'undefined' && WEATHER) Sound.setWeather(WEATHER.kind);
  ensureDaily();
  goalsBtn.classList.toggle('hidden', S.tut < 5);
  $('#stats-btn').classList.toggle('hidden', S.tut < 5);
  $('#board-btn').classList.toggle('hidden', S.tut < 5 || !S.profile);
  speedPill.classList.add('hidden');
  const claim = (GOALS[S.goal] && GOALS[S.goal].p(S, G) >= 1) || (feat('daily') && S.daily.tasks.some(t => !t.claimed && dailyProgress(t) >= 1));
  goalsBadge.classList.toggle('hidden', !claim);
  renderChip();
  $('#serve-btn').classList.toggle('hidden', S.tut < TUT_STEPS.length || !!VIEW);
  put('serveL', $('#serve-btn span'), 'text', rushReadyIn() > 0 ? fmtDur(rushReadyIn()) : 'SERVE');
  $('#money-pill').classList.toggle('loan', !!S.loan);
  const E = curEvent(), K = campaign();
  eventEl.classList.toggle('hidden', !E && !K);
  if (E) put('event', eventEl, 'text', `${E.icon} ${E.name.toUpperCase()} · ${fmtDur(S.event.end - S.t)}`);
  else if (K) put('event', eventEl, 'text', `🐙 BIG COFFEE ${K.name.toUpperCase()} · ${fmtDur(S.rival.camp.end - S.t)}`);
}

let VIEW = null;   // friend's city snapshot while visiting
// ---------- weather (real Brno weather from Open-Meteo) & daylight ----------
let WEATHER = null;   // { kind: 'clear'|'cloud'|'rain'|'snow'|'fog'|'storm', temp, isDay }
try { WEATHER = JSON.parse(localStorage.getItem('beanies-weather') || 'null'); } catch (e) {}
async function fetchWeather() {
  try {
    const ct = CITIES[(typeof S !== 'undefined' && S && S.city) || 'brno'];
    const res = await fetch(`https://api.open-meteo.com/v1/forecast?latitude=${ct.lat}&longitude=${ct.lon}&current=temperature_2m,weather_code,is_day&timezone=Europe%2FPrague`);
    const j = await res.json(), c = j.current, w = c.weather_code;
    const kind = w >= 95 ? 'storm' : (w >= 71 && w <= 77) || w === 85 || w === 86 ? 'snow' : (w >= 51 && w <= 67) || (w >= 80 && w <= 82) ? 'rain' : w === 45 || w === 48 ? 'fog' : w >= 2 ? 'cloud' : 'clear';
    WEATHER = { kind, temp: Math.round(c.temperature_2m), isDay: !!c.is_day, at: Date.now() };
    localStorage.setItem('beanies-weather', JSON.stringify(WEATHER));
  } catch (e) {}
}
fetchWeather(); setInterval(fetchWeather, 15 * 60 * 1000);
const WEATHER_ICON = { clear: '☀️', cloud: '☁️', rain: '🌧️', snow: '❄️', fog: '🌫️', storm: '⛈️' };
function weatherDrink(d) {
  if (!WEATHER) return 1;
  const hot = d.tags.includes('hot'), cold = d.tags.includes('cold');
  let m = 1;
  if (WEATHER.kind === 'rain' || WEATHER.kind === 'storm') m *= hot ? 1.25 : cold ? 0.6 : 1;
  if (WEATHER.kind === 'snow') m *= hot ? 1.35 : cold ? 0.4 : 1;
  if (WEATHER.temp >= 25) m *= cold ? 1.8 : hot ? 0.85 : 1;
  else if (WEATHER.temp <= 5) m *= hot ? 1.15 : cold ? 0.7 : 1;
  return m;
}
function weatherDemand() {
  if (!WEATHER) return 1;
  return { rain: 0.9, storm: 0.8, snow: 0.85, fog: 0.95, cloud: 1, clear: 1.05 }[WEATHER.kind] || 1;
}
// 0 = night, 1 = full day (real local time)
function daylight() {
  const d = new Date(), h = d.getHours() + d.getMinutes() / 60;
  const doy = Math.floor((d - new Date(d.getFullYear(), 0, 0)) / 864e5);
  const len = 12 + 4.2 * Math.cos(2 * Math.PI * (doy - 172) / 365);            // day length in Brno
  const noon = (d.getMonth() >= 3 && d.getMonth() <= 9) ? 12.9 : 11.9;          // CET / CEST
  const up = noon - len / 2, down = noon + len / 2;
  if (h < up - 0.6 || h > down + 0.6) return 0;
  if (h < up + 0.6) return (h - (up - 0.6)) / 1.2;
  if (h > down - 0.6) return 1 - (h - (down - 0.6)) / 1.2;
  return 1;
}

// ---------- ambient traffic: trams, cars, pedestrians ----------
const trams = [{ x: -100, dir: 1 }, { x: 900, dir: 1 }, { x: 1500, dir: -1 }, { x: 300, dir: -1 }];
const cars = [], peds = [];
const CAR_COLORS = ['#c96a4a', '#d9c9ae', '#6f8f86', '#c89a3c', '#9aa5b1', '#7a5a8c', '#e8e2d6'];
function spawnCar() {
  const horiz = Math.random() < .5, dir = Math.random() < .5 ? 1 : -1;
  const line = horiz ? 180 + 180 * Math.floor(Math.random() * 5) : 180 + 180 * Math.floor(Math.random() * 8);
  if (horiz && line === TRAM_Y) return spawnCar();
  const off = (horiz ? 1 : -1) * dir * 8;
  return { horiz, dir, line: line + off, p: dir > 0 ? -150 : (horiz ? MAP_W + 150 : MAP_H + 150), speed: 70 + Math.random() * 50, color: CAR_COLORS[Math.floor(Math.random() * CAR_COLORS.length)] };
}
for (let k = 0; k < 9; k++) { const c = spawnCar(); c.p = Math.random() * (c.horiz ? MAP_W : MAP_H); cars.push(c); }
function spawnPed() {
  const horiz = Math.random() < .5, side = Math.random() < .5 ? -1 : 1;
  const line = (horiz ? 180 + 180 * Math.floor(Math.random() * 5) : 180 + 180 * Math.floor(Math.random() * 8)) + side * 24;
  return { horiz, line, p: Math.random() * (horiz ? MAP_W : MAP_H), dir: Math.random() < .5 ? 1 : -1, speed: 12 + Math.random() * 14, color: ['#f6ecd9', '#d9a95b', '#c96a4a', '#9fb7c9', '#b6d0a0'][Math.floor(Math.random() * 5)] };
}
for (let k = 0; k < 26; k++) peds.push(spawnPed());
function drawTraffic(dt) {
  // trams (Brno red & cream)
  for (const t of trams) {
    const before = t.x;
    t.x += t.dir * 55 * dt;
    const mid = cam.x + cam.w / 2; if ((before - mid) * (t.x - mid) < 0 && TRAM_Y > cam.y && TRAM_Y < cam.y + cam.h) Sound.sfx('tram');
    if (t.x > MAP_W + 300) t.x = -300; if (t.x < -300) t.x = MAP_W + 300;
    const y = TRAM_Y + (t.dir > 0 ? 6 : -6);
    ctx.fillStyle = '#00000044'; rrect(t.x - 58, y - 5, 120, 14, 6); ctx.fill();
    ctx.fillStyle = CITIES[VIEW ? VIEW.city : CITY].tram; rrect(t.x - 60, y - 8, 120, 16, 6); ctx.fill();
    ctx.fillStyle = '#f2e6cf'; ctx.fillRect(t.x - 56, y - 3, 112, 6);
    ctx.fillStyle = '#2b241f'; for (let k = -1; k <= 1; k++) ctx.fillRect(t.x + k * 40 - 1, y - 8, 2, 16);
    ctx.fillStyle = '#ffe2a066'; ctx.beginPath(); const fx = t.x + t.dir * 60; ctx.moveTo(fx, y - 6); ctx.lineTo(fx + t.dir * 50, y - 18); ctx.lineTo(fx + t.dir * 50, y + 18); ctx.lineTo(fx, y + 6); ctx.fill();
  }
  // cars
  for (let k = 0; k < cars.length; k++) {
    const c = cars[k]; c.p += c.dir * c.speed * dt;
    const lim = c.horiz ? MAP_W : MAP_H;
    if (c.p > lim + 200 || c.p < -200) { cars[k] = spawnCar(); continue; }
    const x = c.horiz ? c.p : c.line, y = c.horiz ? c.line : c.p;
    ctx.save(); ctx.translate(x, y); if (!c.horiz) ctx.rotate(Math.PI / 2); if (c.dir < 0) ctx.rotate(Math.PI);
    ctx.fillStyle = '#00000044'; rrect(-11, -5, 24, 12, 4); ctx.fill();
    ctx.fillStyle = c.color; rrect(-12, -6, 24, 12, 4); ctx.fill();
    ctx.fillStyle = '#2b241f88'; rrect(-3, -5, 9, 10, 2); ctx.fill();
    ctx.fillStyle = '#fff3c4'; ctx.fillRect(10, -5, 2, 3); ctx.fillRect(10, 2, 2, 3);
    ctx.restore();
  }
  // pedestrians
  for (const p of peds) {
    p.p += p.dir * p.speed * dt;
    const lim = p.horiz ? MAP_W : MAP_H;
    if (p.p > lim + 50) p.p = -50; if (p.p < -50) p.p = lim + 50;
    circle(p.horiz ? p.p : p.line, p.horiz ? p.line : p.p, 3.2, p.color);
  }
}
// screen-space weather particles
const drops = [];
for (let k = 0; k < 90; k++) drops.push({ x: Math.random(), y: Math.random(), s: 0.6 + Math.random() * 0.8 });
function drawWeather(dt) {
  if (!WEATHER || !['rain', 'storm', 'snow'].includes(WEATHER.kind)) return;
  const snow = WEATHER.kind === 'snow';
  ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
  ctx.strokeStyle = '#cfe0ff55'; ctx.fillStyle = '#ffffffcc'; ctx.lineWidth = 1.2;
  for (const d of drops) {
    d.y += dt * (snow ? 0.06 : 0.9) * d.s; d.x += dt * (snow ? 0.02 * Math.sin(d.y * 20) : -0.08);
    if (d.y > 1) { d.y = 0; d.x = Math.random(); } if (d.x < 0) d.x += 1;
    const x = d.x * VW, y = d.y * VH;
    if (snow) { ctx.beginPath(); ctx.arc(x, y, 1.6 * d.s + 0.6, 0, Math.PI * 2); ctx.fill(); }
    else { ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x - 3, y + 12 * d.s); ctx.stroke(); }
  }
  if (WEATHER.kind === 'storm' && Math.random() < dt * 0.15) { ctx.fillStyle = '#ffffff30'; ctx.fillRect(0, 0, VW, VH); }
}

// ---------- café look ----------
const CAFE_COLORS = { red: '#8e2f22', green: '#2f6b4f', blue: '#2f4f7a', mustard: '#b8862c', pink: '#b85a73', black: '#2b241f' };
function drawCafe(C, look, equip, name, now, shelfF, empty) {
  const col = CAFE_COLORS[look.color] || CAFE_COLORS.red, cs = equip.seats || 0, dec = equip.decor || 0;
  const chairs = [4, 8, 12, 16][cs];
  for (let k = 0; k < chairs; k++) {
    const a = (k / chairs) * Math.PI * 2 + 0.3;
    if (Math.sin(a) > 0.9) continue;
    const x = C.x + Math.cos(a) * 68, y = C.y + Math.sin(a) * 68;
    ctx.fillStyle = '#c9a77a'; rrect(x - 5, y - 5, 10, 10, 3); ctx.fill();
  }
  if (cs >= 3) { ctx.fillStyle = col; rrect(C.x - 70, C.y + 74, 140, 6, 3); ctx.fill(); }
  for (let k = 0; k < dec * 2; k++) { const a = -Math.PI * 0.8 + k * 0.42; circle(C.x + Math.cos(a) * 84, C.y + Math.sin(a) * 84, 7, k % 2 ? '#4d8340' : '#3f6e35'); }
  if (dec >= 2) { ctx.globalAlpha = 0.16 + 0.05 * Math.sin(now / 600); circle(C.x, C.y, 98, '#ffcf86'); ctx.globalAlpha = 1; }
  const sq = look.shape === 'square';
  const body = (r, fill, stroke, lw) => { if (sq) { rrect(C.x - r, C.y - r, 2 * r, 2 * r, r * 0.28); if (fill) { ctx.fillStyle = fill; ctx.fill(); } if (stroke) { ctx.strokeStyle = stroke; ctx.lineWidth = lw; ctx.stroke(); } } else circle(C.x, C.y, r, fill, stroke, lw); };
  body(53, '#f6ecd9');
  if (look.awning) {   // striped awning ring
    const n = 16;
    for (let k = 0; k < n; k++) { ctx.beginPath(); ctx.arc(C.x, C.y, 49, k / n * Math.PI * 2, (k + 1) / n * Math.PI * 2); ctx.strokeStyle = k % 2 ? col : '#f6ecd9'; ctx.lineWidth = 7; ctx.stroke(); }
  } else body(47, null, col, 3);
  body(41, null, '#e2d6c1', 6);
  if (shelfF !== null) {
    if (sq) { ctx.save(); ctx.beginPath(); ctx.moveTo(C.x, C.y); ctx.arc(C.x, C.y, 80, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * Math.min(1, shelfF)); ctx.closePath(); ctx.clip(); body(41, null, empty ? '#c96a4a' : '#d9a95b', 6); ctx.restore(); }
    else arc(C.x, C.y, 41, shelfF, empty ? '#c96a4a' : '#d9a95b', 6);
  }
  body(36, '#3a312a');
  ctx.fillStyle = '#f6ecd9'; ctx.textAlign = 'center';
  const nm = (name || '').toUpperCase(); ctx.font = `600 ${nm.length > 6 ? 13 : 19}px "Avenir Next", Futura, sans-serif`;
  ctx.fillText(nm.slice(0, 10), C.x, C.y + 7);
}
function drawRival(b, L, now) {
  const p = L.plots[b.plot], x = blockX(p[0]), y = blockY(p[1]), cx = x + B / 2, cy = y + B / 2;
  ctx.fillStyle = '#3a322b'; rrect(x - 6, y - 6, B + 12, B + 12, 16); ctx.fill();
  ctx.fillStyle = '#1f2b26'; rrect(x + 6, y + 6, B - 12, B - 12, 10); ctx.fill();
  ctx.fillStyle = '#2b3d34'; rrect(x + 16, y + 16, B - 32, B - 32, 6); ctx.fill();
  const glow = 0.5 + 0.2 * Math.sin(now / 500);
  ctx.globalAlpha = 0.25 * glow; circle(cx, cy, 90, '#3fbf7f'); ctx.globalAlpha = 1;
  circle(cx, cy - 6, 26, '#2f8f5f'); circle(cx, cy - 6, 21, '#1f2b26');
  ctx.font = '24px sans-serif'; ctx.textAlign = 'center'; ctx.fillText('🐙', cx, cy + 2);
  ctx.fillStyle = '#3fbf7f'; ctx.font = '600 12px "Avenir Next", sans-serif'; ctx.fillText('BIG COFFEE', cx, cy + 40);
  if (b.health < 100) { ctx.fillStyle = '#00000088'; rrect(x + 20, y + B - 16, B - 40, 6, 3); ctx.fill(); ctx.fillStyle = '#c96a4a'; rrect(x + 20, y + B - 16, (B - 40) * b.health / 100, 6, 3); ctx.fill(); }
  if (S.rival && S.rival.petition && S.rival.petition.plot === b.plot) { ctx.font = '22px sans-serif'; ctx.fillText('📜', x + B - 14, y + 18); }
}
function drawWarehouse(k, L, fill) {
  const p = L.plots[k], x = blockX(p[0]), y = blockY(p[1]), cx = x + B / 2;
  ctx.fillStyle = '#3a322b'; rrect(x - 6, y - 6, B + 12, B + 12, 16); ctx.fill();
  ctx.fillStyle = '#5d6b74'; rrect(x + 8, y + 16, B - 16, B - 30, 8); ctx.fill();
  ctx.fillStyle = '#6d7c86'; for (let i = 0; i < 6; i++) ctx.fillRect(x + 14 + i * 19, y + 22, 10, B - 42);
  ctx.fillStyle = '#2f3b43'; rrect(cx - 22, y + B - 34, 44, 20, 3); ctx.fill();
  ctx.fillStyle = '#d9a95b'; for (let i = 0; i < Math.round(fill * 6); i++) rrect(x + 14 + (i % 3) * 18, y + B - 12 + Math.floor(i / 3) * -0, 14, 10, 2), ctx.fill();
  ctx.font = '15px Menlo, monospace'; ctx.fillStyle = '#d9c9ae'; ctx.textAlign = 'center'; ctx.fillText('W A R E H O U S E', cx, y - 10);
}
function drawPark(k, L) {
  const p = L.plots[k], x = blockX(p[0]), y = blockY(p[1]);
  ctx.fillStyle = '#3a322b'; rrect(x - 6, y - 6, B + 12, B + 12, 16); ctx.fill();
  ctx.fillStyle = '#3f6e35'; rrect(x, y, B, B, 18); ctx.fill();
  ctx.strokeStyle = '#c9b48e99'; ctx.lineWidth = 5; ctx.beginPath(); ctx.moveTo(x + 10, y + B - 20); ctx.quadraticCurveTo(x + B / 2, y + 20, x + B - 10, y + B - 30); ctx.stroke();
  const r = seededRng(k * 97 + 5);
  for (let i = 0; i < 9; i++) circle(x + 18 + r() * (B - 36), y + 18 + r() * (B - 36), 8 + r() * 9, r() < .5 ? '#4d8340' : '#386130');
  circle(x + B / 2, y + B / 2, 9, '#7aa6b8'); circle(x + B / 2, y + B / 2, 4, '#cfe6ee');
  ctx.fillStyle = '#c9a77a'; rrect(x + 20, y + B - 22, 22, 6, 2); ctx.fill(); rrect(x + B - 44, y + 18, 22, 6, 2); ctx.fill();
}
function drawRoasteryBuilding(k, L, prog) {
  const pc = plotCenter(k, L), bx = blockX(L.plots[k][0]), by = blockY(L.plots[k][1]);
  ctx.fillStyle = '#5a5149'; rrect(bx, by, B, B, 12); ctx.fill();
  const X = pc.x, Y = pc.y + 6;
  ctx.fillStyle = '#3b322b'; rrect(X - 50, Y - 30, 100, 76, 9); ctx.fill();
  ctx.fillStyle = '#a35b27'; rrect(X - 50, Y - 40, 100, 66, 9); ctx.fill();
  ctx.fillStyle = '#7d4520'; ctx.fillRect(X - 50, Y + 14, 100, 12);
  for (const [dx, inner] of [[-26, '#3a312a'], [26, '#e2a95a']]) { circle(X + dx, Y - 44, 17, '#2f2823'); circle(X + dx, Y - 44, 13, '#f6ecd9'); circle(X + dx, Y - 44, 8, inner); }
  circle(X, Y - 6, 18, '#f6ecd9'); circle(X, Y - 6, 15, null, '#d8ccb6', 4);
  arc(X, Y - 6, 15, prog, '#2b241f', 4);
  ctx.fillStyle = '#2b241f'; ctx.beginPath(); ctx.ellipse(X, Y - 6, 5, 7, 0, 0, Math.PI * 2); ctx.fill();
  ctx.font = '15px Menlo, monospace'; ctx.fillStyle = '#d9c9ae'; ctx.textAlign = 'center';
  ctx.fillText('R O A S T E R Y', X, by - 10);
  return { X, Y };
}

// ---------- seasons & holidays (real calendar) ----------
function easterDate(y) {   // anonymous Gregorian algorithm
  const a = y % 19, b = Math.floor(y / 100), c = y % 100, d = Math.floor(b / 4), e = b % 4, f = Math.floor((b + 8) / 25), g = Math.floor((b - f + 1) / 3);
  const h = (19 * a + b - d - g + 15) % 30, i = Math.floor(c / 4), k = c % 4, l = (32 + 2 * e + 2 * i - h - k) % 7, m = Math.floor((a + 11 * h + 22 * l) / 451);
  const month = Math.floor((h + l - 7 * m + 114) / 31), day = ((h + l - 7 * m + 114) % 31) + 1;
  return new Date(y, month - 1, day);
}
const SEASON_INFO = {
  christmas: { name: 'Christmas', icon: '🎄', hello: 'Christmas market on the square! Punch and gingerbread lattes are on the menu.' },
  newyear:   { name: 'New Year',  icon: '🎆', hello: 'Happy New Year! Fireworks over the city.' },
  valentine: { name: "Valentine's", icon: '💝', hello: "Valentine's week: Rose Mocha is on the menu." },
  easter:    { name: 'Easter',    icon: '🐣', hello: 'Easter! Hazelnut cappuccino and painted eggs in the parks.' },
  summer:    { name: 'Summer',    icon: '🌞', hello: 'Summer terraces are open: Espresso Tonic and lemonade on the menu.' },
  autumn:    { name: 'Autumn',    icon: '🍂', hello: 'Autumn is here: Pumpkin Spice Latte season.' },
  halloween: { name: 'Halloween', icon: '🎃', hello: 'Halloween! Pumpkins everywhere and spooky prices… just kidding.' },
};
function currentSeason(now = new Date()) {
  const m = now.getMonth() + 1, d = now.getDate(), y = now.getFullYear();
  const ea = easterDate(y), diff = Math.round((new Date(y, m - 1, d) - ea) / 864e5);
  if (m === 12 && d <= 26) return 'christmas';
  if ((m === 12 && d >= 27) || (m === 1 && d <= 3)) return 'newyear';
  if (m === 2 && d >= 10 && d <= 14) return 'valentine';
  if (diff >= -7 && diff <= 1) return 'easter';
  if ((m === 10 && d >= 25) || (m === 11 && d <= 2)) return 'halloween';
  if ((m === 6 && d >= 15) || m === 7 || m === 8) return 'summer';
  if (m === 9 || m === 10 || (m === 11 && d <= 15)) return 'autumn';
  return null;
}
let SEASON = currentSeason();
const seasonActive = tag => SEASON === tag || (tag === 'autumn' && SEASON === 'halloween');
function checkSeason() {
  SEASON = currentSeason();
  const key = SEASON ? SEASON + new Date().getFullYear() : null;
  if (!key || S.ui.seasonSeen === key) return;
  S.ui.seasonSeen = key;
  const all = [S.cafes, ...Object.values(S.cityData || {}).map(c => c.cafes)].flat();
  for (const c of all) for (const [id, d] of Object.entries(DRINKS)) if (d.season && seasonActive(d.season)) {
    if (!c.menu[id]) c.menu[id] = { on: false, price: d.fair };
    if (!c.menu[id].on && menuCount(c) < menuSlots(c)) c.menu[id].on = true;
  }
  const I = SEASON_INFO[SEASON];
  if (S.tut >= TUT_STEPS.length) toast(`${I.icon} ${I.hello.toUpperCase()}`);
  save();
}

// seasonal map decorations + holiday effects
const fxParts = [];
function snowRoofs() {            // snowy roofs in winter (drawn under cafés)
  const m = new Date().getMonth() + 1;
  if (SEASON === 'christmas' || SEASON === 'newyear' || ([12, 1, 2].includes(m) && WEATHER && (WEATHER.kind === 'snow' || WEATHER.temp <= 0))) {
    ctx.fillStyle = 'rgba(245,248,255,0.34)';
    for (let j = 0; j < 5; j++) for (let i = 0; i < 9; i++) { if (PARK_BLOCKS.some(([a, b]) => a === i && b === j) || LANDMARKS.some(l => l.i === i && l.j === j)) continue; rrect(blockX(i) + 4, blockY(j) + 4, B - 8, B - 8, 10); ctx.fill(); }
  }
}
function seasonalDecor(L, cafesPos, parks, dt, now) {
  const blocksNear = [];
  for (const p of cafesPos) for (let j = 0; j < 5; j++) for (let i = 0; i < 9; i++) {
    const x = blockX(i) + B / 2, y = blockY(j) + B / 2;
    if (Math.hypot(x - p.x, y - p.y) < 400 && !blocksNear.some(b => b[0] === i && b[1] === j)) blocksNear.push([i, j]);
  }
  if (SEASON === 'christmas') {
    const cols = ['#ff5a5a', '#ffd166', '#6ee7a8', '#7fb3ff'];
    for (const [i, j] of blocksNear) {
      const x = blockX(i), y = blockY(j);
      for (let k = 0; k < 8; k++) { const on = Math.sin(now / 300 + k + i * 3 + j) > 0; circle(x + 8 + k * 17.5, y - 3, 2.6, on ? cols[(k + i) % 4] : '#5a4a3a'); }
    }
    const sq = LANDMARKS.find(l => l.style === 'square');
    if (sq) {   // christmas tree + market stalls
      const cx = blockX(sq.i) + B / 2, cy = blockY(sq.j) + B / 2;
      ctx.fillStyle = '#2f6b3a'; ctx.beginPath(); ctx.moveTo(cx + 34, cy - 40); ctx.lineTo(cx + 54, cy + 10); ctx.lineTo(cx + 14, cy + 10); ctx.fill();
      ctx.beginPath(); ctx.moveTo(cx + 34, cy - 56); ctx.lineTo(cx + 50, cy - 18); ctx.lineTo(cx + 18, cy - 18); ctx.fill();
      circle(cx + 34, cy - 58, 4, '#ffd166');
      for (let k = 0; k < 6; k++) circle(cx + 22 + (k % 3) * 12, cy - 30 + Math.floor(k / 3) * 24, 2.5, Math.sin(now / 250 + k) > 0 ? '#ff5a5a' : '#ffd166');
      for (let k = 0; k < 3; k++) { const sx = cx - 60 + k * 30, sy = cy + 44; ctx.fillStyle = '#7a4a2a'; ctx.fillRect(sx, sy, 24, 14); ctx.fillStyle = k % 2 ? '#c0392b' : '#f6ecd9'; ctx.beginPath(); ctx.moveTo(sx - 3, sy); ctx.lineTo(sx + 12, sy - 10); ctx.lineTo(sx + 27, sy); ctx.fill(); }
    }
  }
  if (SEASON === 'halloween') for (const p of cafesPos) for (let k = 0; k < 4; k++) {
    const a = k * 1.6 + 0.4, x = p.x + Math.cos(a) * 92, y = p.y + Math.sin(a) * 92;
    circle(x, y, 8, '#e67e22'); ctx.fillStyle = '#3f6e35'; ctx.fillRect(x - 1.5, y - 11, 3, 5);
    if (Math.sin(now / 400 + k) > 0.3) { ctx.fillStyle = '#ffe08a'; ctx.fillRect(x - 3, y - 2, 2, 2); ctx.fillRect(x + 1, y - 2, 2, 2); }
  }
  if (SEASON === 'summer') for (const p of cafesPos) for (let k = 0; k < 3; k++) {
    const x = p.x - 60 + k * 60, y = p.y + 96;
    circle(x, y, 14, k % 2 ? '#f6ecd9' : '#c0392b'); circle(x, y, 3, '#7a5a3c');
  }
  if (SEASON === 'easter') for (const k of parks || []) {
    const pl = L.plots[k], x = blockX(pl[0]), y = blockY(pl[1]), r = seededRng(k * 31 + 7);
    for (let e = 0; e < 6; e++) { ctx.fillStyle = ['#ff8fb1', '#ffd166', '#7fb3ff', '#8be0a4'][e % 4]; ctx.beginPath(); ctx.ellipse(x + 20 + r() * (B - 40), y + 20 + r() * (B - 40), 5, 7, 0, 0, Math.PI * 2); ctx.fill(); }
  }
  if (SEASON === 'valentine' && Math.random() < dt * 2) { const p = cafesPos[Math.floor(Math.random() * cafesPos.length)]; floatText(p.x + (Math.random() - .5) * 60, p.y - 50, '♥', '#ff6b8a'); }
  // holiday effects
  const ev = curEvent(), kind = SEASON === 'newyear' ? 'fireworks' : ev && ev.fx;
  if (kind === 'fireworks' && Math.random() < dt * 2.5) {
    const x = cam.x + Math.random() * cam.w, y = cam.y + Math.random() * cam.h * 0.6, col = ['#ff5a5a', '#ffd166', '#6ee7a8', '#7fb3ff', '#ff8fb1'][Math.floor(Math.random() * 5)];
    for (let k = 0; k < 24; k++) { const a = k / 24 * Math.PI * 2, v = 60 + Math.random() * 40; fxParts.push({ x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v, t: 0, life: 1.6, col, r: 3.2, g: 30 }); }
    if (typeof Sound !== 'undefined') Sound.sfx('boom');
  }
  if (kind === 'balloons' && Math.random() < dt * 3) fxParts.push({ x: cam.x + Math.random() * cam.w, y: cam.y + cam.h + 20, vx: (Math.random() - .5) * 10, vy: -40 - Math.random() * 20, t: 0, life: 12, col: ['#ff5a5a', '#ffd166', '#7fb3ff', '#8be0a4'][Math.floor(Math.random() * 4)], r: 9, g: 0, balloon: true });
  if (kind === 'lanterns' && Math.random() < dt * 2) fxParts.push({ x: cam.x + Math.random() * cam.w, y: cam.y + cam.h, vx: (Math.random() - .5) * 6, vy: -25, t: 0, life: 14, col: '#ffcf86', r: 5, g: 0, glow: true });
  if (kind === 'confetti' && Math.random() < dt * 10) fxParts.push({ x: cam.x + Math.random() * cam.w, y: cam.y - 10, vx: (Math.random() - .5) * 30, vy: 40 + Math.random() * 30, t: 0, life: 8, col: ['#ff5a5a', '#ffd166', '#7fb3ff', '#8be0a4', '#ff8fb1'][Math.floor(Math.random() * 5)], r: 3, g: 0, conf: true });
  if (SEASON === 'autumn' && Math.random() < dt * 4) fxParts.push({ x: cam.x + Math.random() * cam.w, y: cam.y - 10, vx: 10 + Math.random() * 15, vy: 25 + Math.random() * 15, t: 0, life: 14, col: ['#d9822b', '#c0392b', '#e0a43a'][Math.floor(Math.random() * 3)], r: 4, g: 0, leaf: true });
  for (let k = fxParts.length - 1; k >= 0; k--) {
    const p = fxParts[k]; p.t += dt; p.x += p.vx * dt; p.y += p.vy * dt; p.vy += p.g * dt;
    if (p.t > p.life || fxParts.length > 400) { fxParts.splice(k, 1); continue; }
    ctx.globalAlpha = Math.max(0, 1 - p.t / p.life);
    if (p.balloon) { circle(p.x, p.y, p.r, p.col); ctx.strokeStyle = '#ffffff66'; ctx.lineWidth = 1; ctx.beginPath(); ctx.moveTo(p.x, p.y + p.r); ctx.lineTo(p.x, p.y + p.r + 14); ctx.stroke(); }
    else if (p.glow) { ctx.globalAlpha *= 0.5; circle(p.x, p.y, p.r * 3, p.col); ctx.globalAlpha *= 2; circle(p.x, p.y, p.r, '#fff3c4'); }
    else if (p.conf || p.leaf) { ctx.save(); ctx.translate(p.x, p.y); ctx.rotate(p.t * 3); ctx.fillStyle = p.col; if (p.leaf) { ctx.beginPath(); ctx.ellipse(0, 0, p.r * 1.6, p.r, 0, 0, Math.PI * 2); ctx.fill(); } else ctx.fillRect(-p.r, -p.r / 2, p.r * 2, p.r); ctx.restore(); }
    else circle(p.x, p.y, p.r, p.col);
  }
  ctx.globalAlpha = 1;
}

function renderMap(dt, lag) {
  if (ptrs.size === 0 && (Math.abs(vel.x) > 0.05 || Math.abs(vel.y) > 0.05)) {
    cam.x -= vel.x * dt * 60; cam.y -= vel.y * dt * 60; clampCam();
    vel.x *= Math.pow(0.004, dt); vel.y *= Math.pow(0.004, dt);
  }
  const s = VW / cam.w, now = performance.now();
  const V = VIEW;                                   // visiting a friend's city?
  const L = V ? V.layout : LAYOUT;
  const parks = V ? V.parks : S.parks;
  const rPlot = V ? V.roasteryPlot : (R() ? R().plot : null);
  ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
  ctx.fillStyle = '#2f2823'; ctx.fillRect(0, 0, VW, VH);
  ctx.setTransform(DPR * s, 0, 0, DPR * s, -cam.x * DPR * s, -cam.y * DPR * s);
  const img = V ? V.static : staticMap;
  if (img) ctx.drawImage(img, -200, -200, MAP_W + 400, MAP_H + 400);

  snowRoofs();
  for (const k of parks || []) drawPark(k, L);

  // supply lines from roastery / warehouse to the cafés they serve
  const r = V ? null : R(), w = V ? null : S.warehouse;
  if (!V) {
    ctx.lineJoin = 'round'; ctx.lineCap = 'round'; ctx.lineWidth = 12;
    const line = (from, t, col) => { const R_ = routeBetween(from, targetDoor(t)); ctx.strokeStyle = col; ctx.beginPath(); R_.pts.forEach(([x, y], i) => i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)); ctx.stroke(); };
    if (r) { S.cafes.forEach((c, i) => { if (c.supply.src === 'roastery') line(plotDoor(r.plot), i, '#e8c690cc'); }); if (w && w.src === 'roastery') line(plotDoor(r.plot), 'wh', '#e8c690cc'); }
    if (w) S.cafes.forEach((c, i) => { if (c.supply.src === 'warehouse') line(plotDoor(w.plot), i, '#b9d3a8bb'); });
    ctx.lineCap = 'butt';
  }
  if (rPlot !== null && rPlot !== undefined) {
    let prog = 0, roasting = false;
    if (r) {
      const batch = rBatch(), parts = blendParts(r.blend);
      roasting = parts.every(([o, f]) => (r.green[o] || 0) >= batch * f - 1e-6) && r.roasted + batch <= rRoastCap();
      prog = Math.min(1, r.prog + (roasting && S.speed ? lag / FLAMES[r.flame].time : 0));
    }
    const { X, Y } = drawRoasteryBuilding(rPlot, L, prog);
    if (r) {
      const bags = Math.min(4, Math.ceil(r.roasted / Math.max(1, rRoastCap() / 4)));
      for (let k = 0; k < bags; k++) { ctx.fillStyle = '#d9a95b'; rrect(X - 50 + k * 26, Y + 52, 20, 14, 3); ctx.fill(); }
      if (S.speed > 0 && roasting && Math.random() < dt * 3) puff(X + (Math.random() - .5) * 16, Y - 62, '#c8b08c', 5 + Math.random() * 5);
    }
  }
  for (const b of (V ? (V.rivalPlots || []).map(p => ({ plot: p, health: 100 })) : (S.rival ? S.rival.branches : []))) drawRival(b, L, now);
  const whPlot = V ? V.warehousePlot : (w ? w.plot : null);
  if (whPlot !== null && whPlot !== undefined) drawWarehouse(whPlot, L, w ? w.stock / WH_CAP : 0.5);

  drawTraffic(dt);

  // cafés
  if (V) for (const c of V.cafes) drawCafe(c.pos, c.look, c.equip, c.name, now, null, false);
  else S.cafes.forEach((c, i) => {
    const P_ = cafePos(c);
    drawCafe(P_, c.look, c.equip, c.name, now, c.shelf / shelfCap(c), c.shelf < 4);
    if (c.equip.music && Math.random() < dt * 0.8) floatText(P_.x + 30 + Math.random() * 20, P_.y - 40, '♪', '#d9a95b');
    if (c.shelf < 1 && Math.sin(now / 200) > 0) { circle(P_.x + 40, P_.y - 40, 13, '#c96a4a'); ctx.fillStyle = '#fff'; ctx.font = 'bold 18px sans-serif'; ctx.textAlign = 'center'; ctx.fillText('!', P_.x + 40, P_.y - 34); }
    if (c.shelf > 0 && Math.random() < dt * 1.2) puff(P_.x + (Math.random() - .5) * 10, P_.y - 26, '#f6ecd9', 3 + Math.random() * 3);
  });

  // puffs
  for (let k = puffs.length - 1; k >= 0; k--) {
    const q = puffs[k]; q.t += dt;
    if (q.t > 1.8) { puffs.splice(k, 1); continue; }
    ctx.globalAlpha = Math.max(0, .45 * (1 - q.t / 1.8));
    circle(q.x + q.vx * q.t, q.y - q.t * 30, q.size * (1 + q.t), q.color);
  }
  ctx.globalAlpha = 1;

  if (!V) {
    // customers
    for (let k = walkers.length - 1; k >= 0; k--) {
      const w = walkers[k], a = w.path[w.i], b = w.path[w.i + 1];
      w.t += dt * w.speed * Math.max(1, S.speed) / Math.hypot(b[0] - a[0], b[1] - a[1]);
      if (w.t >= 1) { w.i++; w.t = 0; if (w.i >= w.path.length - 1) { walkers.splice(k, 1); continue; } }
      const c1 = w.path[w.i], c2 = w.path[w.i + 1];
      circle(c1[0] + (c2[0] - c1[0]) * w.t, c1[1] + (c2[1] - c1[1]) * w.t, 5, w.lost ? '#c96a4a' : '#f6ecd9');
    }
    // supplier couriers (interpolated) for each café and the warehouse
    const courier = (o, door) => {
      if (!o) return;
      const route = courierRoute(door);
      let pos = o.pos;
      if (S.speed && o.st === 'in') pos = Math.min(route.len, pos + COURIER_SPEED * lag);
      if (S.speed && o.st === 'out') pos = Math.max(0, pos - COURIER_SPEED * lag);
      const p = pointOn(route, pos);
      drawVan(p, o.st === 'out' ? -1 : 1, o.sup === 'automat' ? '#b9b2a6' : '#dfe8c9', o.sup === 'automat' ? '#555' : '#4c8a3f');
      if (o.st !== 'out') { ctx.font = '13px Menlo, monospace'; ctx.fillStyle = '#f6ecd9'; ctx.textAlign = 'center'; ctx.fillText(String(o.qty), p.x, p.y - 20); }
    };
    S.cafes.forEach(c => courier(c.supply.order, cafePos(c).door));
    if (w) courier(w.order, plotDoor(w.plot));
    const van = (v, home, speed, body, stripe) => {
      if (v.st === 'home' || v.target === null || v.target === undefined) return;
      const route = routeBetween(home, targetDoor(v.target));
      let pos = v.pos;
      if (S.speed && v.st === 'out') pos = Math.min(route.len, pos + speed * lag);
      if (S.speed && v.st === 'back') pos = Math.max(0, pos - speed * lag);
      const p = pointOn(route, pos);
      drawVan(p, v.st === 'back' ? -1 : 1, body, stripe);
      if (v.load > 0) { ctx.font = '13px Menlo, monospace'; ctx.fillStyle = '#f6ecd9'; ctx.textAlign = 'center'; ctx.fillText(String(v.load), p.x, p.y - 20); }
    };
    if (r) van(r.van, plotDoor(r.plot), VAN_SPEED[r.equip.van], '#f6ecd9', '#8e2f22');
    if (w) van(w.van, plotDoor(w.plot), WH_VAN_SPEED, '#d8e6f0', '#2f4f7a');
    ctx.font = '600 18px Menlo, monospace'; ctx.textAlign = 'center';
    for (let k = floaters.length - 1; k >= 0; k--) {
      const f = floaters[k]; f.t += dt;
      if (f.t > 1.3) { floaters.splice(k, 1); continue; }
      ctx.globalAlpha = Math.max(0, 1 - f.t / 1.3); ctx.fillStyle = f.color; ctx.fillText(f.txt, f.x, f.y - f.t * 40);
    }
    ctx.globalAlpha = 1;
  }

  seasonalDecor(L, V ? V.cafes.map(c => c.pos) : S.cafes.map(cafePos), parks, dt, now);

  // daylight: warm wash by day, deep blue by night
  const day = daylight();
  ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
  if (day > 0) { ctx.fillStyle = `rgba(255,236,205,${0.13 * day})`; ctx.fillRect(0, 0, VW, VH); }
  if (day < 1) { ctx.fillStyle = `rgba(12,14,34,${0.22 * (1 - day)})`; ctx.fillRect(0, 0, VW, VH); }
  if (WEATHER && (WEATHER.kind === 'cloud' || WEATHER.kind === 'fog' || WEATHER.kind === 'rain')) { ctx.fillStyle = WEATHER.kind === 'fog' ? 'rgba(200,200,200,.12)' : 'rgba(60,70,80,.08)'; ctx.fillRect(0, 0, VW, VH); }
  drawWeather(dt);
}

// ---------- café styles ----------
const CAFE_TYPES = {
  classic:   { name: 'Neighbourhood',    icon: '☕', desc: 'A bit of everyone. No strengths, no weaknesses.', seg: {}, fair: 1, speed: 1, rent: 1, slots: 0 },
  student:   { name: 'Student hangout',  icon: '🎒', desc: 'Students and teens pour in and rent is cheaper — but they pay less.', seg: { students: 1.7, teens: 1.5, office: 0.6, tourists: 0.7 }, fair: 0.85, speed: 1, rent: 0.85, slots: 0 },
  specialty: { name: 'Specialty bar',    icon: '🌱', desc: 'Higher prices, tourists and The Homies. Only great coffee keeps them coming.', seg: { tourists: 1.3, office: 1.2, homies: 1.6, students: 0.6, teens: 0.5 }, fair: 1.3, speed: 0.9, rent: 1.1, slots: 0, quality: true },
  express:   { name: 'Express bar',      icon: '⚡', desc: 'Fast service for office people and travellers. One menu slot less.', seg: { office: 1.6, tourists: 1.2, families: 0.6, teens: 0.3 }, fair: 1, speed: 1.35, rent: 1, slots: -1 },
  cozy:      { name: 'Cozy living room', icon: '🛋️', desc: 'Families and long chats. Decoration counts double. Slower service.', seg: { families: 1.6, teens: 1.2, homies: 1.2, office: 0.7 }, fair: 1.1, speed: 0.9, rent: 1, slots: 0, decor: 2 },
};
const STYLE_CHANGE = 5000;
const cType = (c = C()) => CAFE_TYPES[c.type] || CAFE_TYPES.classic;
const typeQualityF = c => cType(c).quality ? Math.max(0.55, Math.min(1.5, (serveQ(c) - 1) / 2.2)) : 1;
function styleModal(i) {
  const c = S.cafes[i], free = !c.typeSet;
  showModal(`<h2>CAFÉ STYLE</h2><p>${esc(c.name)} · ${free ? 'the first choice is free' : `changing costs ${fmt(STYLE_CHANGE)} Kč`}</p><div style="text-align:left">
    ${Object.entries(CAFE_TYPES).map(([k, T]) => `<div class="rs"><div><b>${T.icon} ${T.name.toUpperCase()}</b><small>${T.desc}</small></div>
      ${c.type === k ? '<span style="font-size:11px;letter-spacing:.16em">NOW</span>' : `<button class="btn" data-ty="${k}" ${!free && S.money < STYLE_CHANGE ? 'disabled' : ''}>Pick</button>`}</div>`).join('')}</div>
    <button class="btn ghost" data-x>Close</button>`, m => {
    m.querySelector('[data-x]').onclick = hideModal;
    m.querySelectorAll('[data-ty]').forEach(b => b.onclick = () => {
      if (!free) { if (S.money < STYLE_CHANGE) return; S.money -= STYLE_CHANGE; }
      c.type = b.dataset.ty; c.typeSet = true;
      while (menuCount(c) > menuSlots(c)) { const on = Object.entries(c.menu).filter(([k, x]) => x.on && drinkAvailable(k, c) && k !== 'espresso'); if (!on.length) break; on[on.length - 1][1].on = false; }
      Sound.sfx('buy'); toast(`${c.name.toUpperCase()} IS NOW A ${cType(c).name.toUpperCase()}`); save(); hideModal(); refreshPanel();
    });
  });
}

// ---------- temporary effects (morning meeting, rival campaigns) ----------
function buffMul(kind) {
  let m = 1;
  for (const b of S.buffs || []) if (b.end > S.t && b[kind] !== undefined) m *= b[kind];
  return m;
}
function addBuff(b, secs) { S.buffs = (S.buffs || []).filter(x => x.end > S.t); S.buffs.push({ ...b, end: S.t + secs }); }

// ---------- Big Coffee reacts to you ----------
const RIVAL_CAMPS = {
  app:      { name: 'Loyalty app', icon: '📱', pull: 1.3, q: 0,   msg: '🐙 BIG COFFEE LAUNCHED A LOYALTY APP · THEY TAKE MORE OF YOUR CUSTOMERS FOR 10 MIN' },
  pricewar: { name: 'Price war',   icon: '💸', pull: 1.6, q: 0,   msg: '🐙 YOUR SUCCESS ANNOYED BIG COFFEE · PRICE WAR FOR 10 MIN' },
  reserve:  { name: 'Reserve',     icon: '🥇', pull: 1.2, q: 0.6, msg: '🐙 BIG COFFEE COPIED YOU WITH "RESERVE" SPECIALTY COFFEE · 10 MIN' },
};
const campaign = () => (S.rival && S.rival.camp && S.rival.camp.end > S.t) ? RIVAL_CAMPS[S.rival.camp.kind] : null;
function tickCampaign() {
  const R_ = S.rival; if (!R_ || !R_.branches.length) return;
  if (!R_.campNext) R_.campNext = S.t + 900 + Math.random() * 600;
  if (R_.camp && S.t > R_.camp.end) { R_.camp = null; if (!silent) toast('🐙 BIG COFFEE\'S CAMPAIGN IS OVER'); }
  if (!R_.camp && S.t > R_.campNext) {
    const top = Math.max(...S.cafes.map(c => repPct(c)));
    let kind = 'app';
    if (S.cafes.some(c => c.type === 'specialty') && Math.random() < 0.6) kind = 'reserve';
    if (top >= 85) kind = 'pricewar';
    R_.camp = { kind, end: S.t + 600 };
    R_.campNext = S.t + 1500 + Math.random() * 900;
    if (!silent) toast(RIVAL_CAMPS[kind].msg, true);
  }
}

// ---------- bank & loans ----------
const LOAN_RATE = 0.15, LOAN_TIME = 3 * 3600, LOAN_GRACE = 3600;
const loanLimit = () => Math.max(5000, Math.round(companyValue() * 0.3 / 1000) * 1000);
const owed = () => S.loan ? Math.round(S.loan.owed) : 0;
function takeLoan(amount, auto) {
  const L = S.loan || (S.loan = { owed: 0, due: 0, late: 0, warned: false });
  if (L.owed <= 0) { L.due = S.t + LOAN_TIME; L.late = 0; L.warned = false; }
  L.owed += amount * (1 + LOAN_RATE + (auto ? 0.05 : 0));
  S.money += amount;
}
function repay(amount) {
  const L = S.loan; if (!L) return;
  amount = Math.min(amount, L.owed, Math.max(0, S.money));
  S.money -= amount; L.owed -= amount;
  if (L.owed < 1) S.loan = null;
}
function tickBank(dt) {
  if (S.money < 0) {
    const need = Math.ceil((-S.money + 3000) / 1000) * 1000;
    takeLoan(need, true);
    if (!silent) toast(`🏦 YOU RAN OUT OF MONEY · THE BANK LENT YOU ${fmt(need)} KČ · YOU OWE ${fmt(owed())} KČ`, true);
  }
  const L = S.loan; if (!L || L.owed <= 0) return;
  if (!L.warned && L.due - S.t < 900 && !silent) { L.warned = true; toast(`🏦 YOUR LOAN IS DUE IN 15 MIN · ${fmt(owed())} KČ · TAP YOUR MONEY TO REPAY`, true); }
  if (S.t > L.due) {
    L.late += dt;
    L.owed *= 1 + 0.00005 * dt;          // about +3% every 10 minutes late
    if (L.late > LOAN_GRACE) seize();
  }
}
function seize() {           // the bank takes something to cover an unpaid loan
  const L = S.loan; let msg;
  if (S.cafes.length > 1) {
    let wi = 1;
    S.cafes.forEach((c, i) => { if (i > 0 && salesRate(c) < salesRate(S.cafes[wi])) wi = i; });
    const c = S.cafes[wi];
    const worth = (CAFE_PRICES[wi] || CAFE_PRICES[CAFE_PRICES.length - 1]) + Object.entries(c.equip).reduce((a, [k, l]) => a + EQUIP[k].levels.slice(1, l + 1).reduce((s, x) => s + x.cost, 0), 0);
    S.cafes.splice(wi, 1); CC = 0;
    S.stats.invested = Math.max(0, S.stats.invested - worth);
    if (S.roastery) Object.assign(S.roastery.van, { st: 'home', pos: 0, timer: 0, target: null });
    if (S.warehouse) Object.assign(S.warehouse.van, { st: 'home', pos: 0, timer: 0, target: null });
    L.owed -= worth * 0.5; msg = `🏦 THE BANK TOOK ${c.name.toUpperCase()} FOR YOUR UNPAID LOAN`;
    if (panelKind === 'cafe' && !silent) closePanel();
  } else {
    const c = S.cafes[0], lost = [];
    while (L.owed > 0) {
      let best = null, bc = 0;
      for (const [k, l] of Object.entries(c.equip)) if (l > 0 && EQUIP[k].levels[l].cost > bc) { bc = EQUIP[k].levels[l].cost; best = k; }
      if (!best) break;
      c.equip[best]--; L.owed -= bc * 0.5; S.stats.invested = Math.max(0, S.stats.invested - bc); lost.push(EQUIP[best].levels[c.equip[best] + 1].label);
    }
    msg = lost.length ? `🏦 THE BANK TOOK YOUR ${lost.join(', ').toUpperCase()}` : '🏦 THE BANK GAVE YOU MORE TIME — PLEASE PAY';
  }
  if (L.owed <= 0) { S.money += -L.owed; S.loan = null; }
  else { L.due = S.t + LOAN_TIME; L.late = 0; L.warned = false; }
  if (!silent) { toast(msg, true); save(); }
}
function bankModal() {
  const L = S.loan, o = owed(), room = Math.max(0, loanLimit() - o);
  const amounts = [5000, 10000, 25000, 50000, 100000, 250000, 500000, 1000000].filter(a => a <= room).slice(-3);
  const dueTxt = L ? (S.t > L.due ? `<b style="color:#c96a4a">LATE · the bank takes ${S.cafes.length > 1 ? 'a café' : 'equipment'} in ${fmtDur(L.due + LOAN_GRACE - S.t)}</b>` : `due in ${fmtDur(L.due - S.t)}`) : '';
  showModal(`<h2>🏦 BANK</h2>
    <div class="stats"><div><b>${fmt(S.money)}</b><span>Kč cash</span></div><div><b>${fmt(o)}</b><span>Kč you owe</span></div></div>
    ${L ? `<p>${dueTxt}</p><div class="row" style="gap:8px"><button class="btn" data-pay="all" ${S.money < o ? 'disabled' : ''}>Repay all</button><button class="btn ghost" data-pay="half" ${S.money < 1 ? 'disabled' : ''}>Repay ${fmt(Math.min(Math.max(0, S.money), Math.ceil(o / 2)))} Kč</button></div>` : '<p>No loans. Borrow to grow faster — but pay it back in 3 hours, or the bank takes something.</p>'}
    ${amounts.length ? `<div class="lbl" style="margin-top:14px">BORROW · PAY BACK +15% WITHIN 3 H</div><div class="row" style="gap:8px;flex-wrap:wrap">${amounts.map(a => `<button class="btn ghost" data-loan="${a}">+${fmt(a)} Kč</button>`).join('')}</div>` : '<p style="font-size:12px">The bank won\'t lend you more right now.</p>'}
    <button class="btn ghost" data-x style="margin-top:12px">Close</button>`, m => {
    m.querySelector('[data-x]').onclick = hideModal;
    m.querySelectorAll('[data-loan]').forEach(b => b.onclick = () => { takeLoan(+b.dataset.loan, false); Sound.sfx('buy'); toast(`🏦 BORROWED ${fmt(+b.dataset.loan)} KČ · PAY BACK ${fmt(owed())} KČ`); save(); bankModal(); });
    m.querySelectorAll('[data-pay]').forEach(b => b.onclick = () => { repay(b.dataset.pay === 'all' ? owed() : Math.ceil(owed() / 2)); Sound.sfx('success'); toast(S.loan ? 'PART OF THE LOAN REPAID' : 'LOAN REPAID · THE BANK LIKES YOU'); save(); bankModal(); });
  });
}
$('#money-pill').onclick = () => { if (!VIEW) bankModal(); };

// ---------- chapters ----------
const CHAPTERS = [
  { from: 0,  name: 'The first month',        text: 'Keep SGØK alive and turn it into a real café: real coffee, a menu, your first barista.' },
  { from: 7,  name: 'Your own roast',         text: 'Stop buying coffee. Build a roastery, open a second café and supply them yourself.' },
  { from: 13, name: 'Beat Big Coffee',        text: 'Big Coffee wants Brno. Grow to 3+ cafés, serve better coffee and push their branches out.' },
  { from: 23, name: 'Praha',                  text: 'Brno is yours. Now take your chain to the capital.' },
  { from: 26, name: 'Bratislava & beyond',    text: 'A chain across two countries. Become the biggest coffee company around.' },
];
const chapterIdx = (g = S.goal) => CHAPTERS.filter(c => c.from <= g).length - 1;
function afterGoal() {
  const ch = CHAPTERS.findIndex(c => c.from === S.goal);
  if (ch > 0) setTimeout(() => showModal(`<h2>CHAPTER ${ch + 1}</h2><p style="font-size:20px;letter-spacing:.14em;color:var(--ink)">${CHAPTERS[ch].name.toUpperCase()}</p><p>${CHAPTERS[ch].text}</p><button class="btn" data-ok>Let's go</button>`, m => { Sound.sfx('success'); m.querySelector('[data-ok]').onclick = hideModal; }), 600);
}
const chipEl = $('#goalchip');
chipEl.onclick = () => panelKind === 'goals' ? closePanel() : openPanel('goals');
function renderChip() {
  const g = GOALS[S.goal], show = S.tut >= 5 && !VIEW && !!g;
  chipEl.classList.toggle('hidden', !show);
  if (!show) return;
  const p = Math.max(0, Math.min(1, g.p(S, G)));
  put('chipT', chipEl.querySelector('small'), 'text', `CHAPTER ${chapterIdx() + 1} · ${CHAPTERS[chapterIdx()].name.toUpperCase()}`);
  put('chipG', chipEl.querySelector('b'), 'text', p >= 1 ? `✓ ${g.text} — claim!` : g.text);
  chipEl.querySelector('.bar i').style.width = (p * 100).toFixed(1) + '%';
  chipEl.classList.toggle('done', p >= 1);
}

// ---------- the counter: serve customers yourself ----------
const RUSH_LEN = 75, RUSH_COOL = 180;
const INGR = { shot: ['☕', 'SHOT'], milk: ['🥛', 'MILK'], foam: ['☁️', 'FOAM'], choco: ['🍫', 'CHOCO'], water: ['💧', 'WATER'], ice: ['🧊', 'ICE'], syrup: ['✨', 'SYRUP'] };
const RECIPES = {
  espresso: { shot: 1 }, americano: { shot: 1, water: 1 }, cappuccino: { shot: 1, foam: 1 }, latte: { shot: 1, milk: 1 }, flatwhite: { shot: 2, milk: 1 },
  mocha: { shot: 1, milk: 1, choco: 1 }, hotchoc: { milk: 1, choco: 1 }, coldbrew: { shot: 2, ice: 1 }, icedlatte: { shot: 1, milk: 1, ice: 1 },
  punch: { syrup: 1, water: 1 }, gingerlatte: { shot: 1, milk: 1, syrup: 1 }, pumpkin: { shot: 1, milk: 1, syrup: 1 }, tonic: { shot: 1, ice: 1, syrup: 1 },
  lemonade: { water: 1, ice: 1, syrup: 1 }, eastercap: { shot: 1, foam: 1, syrup: 1 }, rosemocha: { shot: 1, milk: 1, choco: 1, syrup: 1 },
};
const recipeOf = id => RECIPES[id] || { shot: DRINKS[id].shots || 1 };
const recipeTxt = r => Object.entries(r).map(([k, n]) => INGR[k][0].repeat(n)).join('');
const sameCup = (a, b) => Object.keys(INGR).every(k => (a[k] || 0) === (b[k] || 0));
const PATIENCE = { students: 1.1, tourists: 1, office: 0.75, families: 1.2, teens: 1.4, homies: 0.9 };
const playEl = $('#play');
let RUSH = null;
const rushReadyIn = () => Math.max(0, (S.rushReady || 0) - S.t);
function openCounter(i = CC) {
  if (RUSH || VIEW) return;
  if (rushReadyIn() > 0) { toast(`YOUR BARISTA ARMS NEED A REST · READY IN ${fmtDur(rushReadyIn())}`, true); return; }
  closePanel(); hideModal(); CC = i;
  const c = C(), ids = Object.entries(c.menu).filter(([k, m]) => m.on && drinkAvailable(k, c)).map(([k]) => k);
  const used = Object.keys(INGR).filter(k => ids.some(id => recipeOf(id)[k]));
  RUSH = { ci: i, t: RUSH_LEN, queue: [], cup: {}, served: 0, came: 0, tips: 0, money: 0, lost: 0, wrong: 0, combo: 0, best: 0, spawn: 0.6, used, rep0: c.rep, id: 0, msg: '', msgT: 0 };
  playEl.innerHTML = `<div class="rush">
    <div class="rtop"><b>${esc(c.name)} · COUNTER</b><span data-r="time"></span><span data-r="score"></span><button class="btn ghost" data-r="quit">Close</button></div>
    <div class="queue" data-r="queue"></div>
    <div class="rbottom"><div class="cup"><small>YOUR CUP</small><div data-r="cup"></div><small data-r="shelf"></small></div>
      <div class="ingr">${used.map(k => `<button class="btn" data-in="${k}"><i>${INGR[k][0]}</i>${INGR[k][1]}</button>`).join('')}</div>
      <div class="acts"><button class="btn ghost" data-r="trash">🗑 Trash</button><button class="btn serve" data-r="serve">Serve →</button></div></div>
    <div class="rmsg" data-r="msg"></div></div>`;
  playEl.classList.remove('hidden');
  const q = k => playEl.querySelector(`[data-r=${k}]`);
  playEl.querySelectorAll('[data-in]').forEach(b => b.onclick = () => addIngr(b.dataset.in));
  q('trash').onclick = () => { RUSH.cup = {}; Sound.sfx('click'); drawRush(); };
  q('serve').onclick = serveCup;
  q('quit').onclick = () => endRush(true);
  Sound.sfx('success');
  drawRush();
}
function rushMsg(t, bad) { RUSH.msg = t; RUSH.msgT = 1.6; RUSH.msgBad = !!bad; }
function addIngr(k) {
  const c = C(), cup = RUSH.cup;
  if (k === 'shot' && c.shelf < 1) { rushMsg('NO COFFEE ON THE SHELF!', true); Sound.sfx('warn'); return; }
  if ((cup[k] || 0) >= (k === 'shot' ? 3 : 1)) return;
  if (k === 'shot') c.shelf -= 1;
  cup[k] = (cup[k] || 0) + 1; Sound.sfx('click'); drawRush();
}
function serveCup() {
  const R_ = RUSH, c = C();
  if (!Object.keys(R_.cup).length) return;
  const i = R_.queue.findIndex(x => sameCup(R_.cup, recipeOf(x.drink)));
  if (i < 0) { R_.wrong++; R_.combo = 0; c.rep = Math.max(0.4, c.rep - 0.003); rushMsg('NOBODY ORDERED THAT 😬', true); Sound.sfx('warn'); R_.cup = {}; drawRush(); return; }
  const x = R_.queue.splice(i, 1)[0], d = DRINKS[x.drink], price = c.menu[x.drink].price;
  R_.combo++; R_.best = Math.max(R_.best, R_.combo);
  const tip = Math.round(price * (0.15 + 0.5 * (x.pat / x.max)) * (x.seg === 'homies' ? 2 : 1) * (1 + Math.min(0.5, (R_.combo - 1) * 0.05)));
  const extraCost = d.extra - (R_.cup.shot ? 0 : 0);
  S.money += price + tip - extraCost; R_.money += price + tip - extraCost; R_.tips += tip; R_.served++;
  S.stats.cups++; S.stats.earned += price + tip; S.stats.sold[x.drink] = (S.stats.sold[x.drink] || 0) + 1;
  if (d.tags.includes('milk')) S.stats.milk++;
  if (x.seg === 'homies') S.stats.homies++;
  S.stats.served = (S.stats.served || 0) + 1;
  c.rep = Math.min(1.4, c.rep + 0.003);
  rushMsg(`+${fmt(price)} Kč  ·  TIP +${fmt(tip)}${R_.combo >= 3 ? `  ·  ${R_.combo}× COMBO` : ''}`);
  Sound.sfx(tip > price * 0.4 ? 'tip' : 'sale');
  R_.cup = {}; drawRush();
}
function tickRush(dt) {
  const R_ = RUSH, c = S.cafes[R_.ci]; if (!c) { endRush(true); return; }
  R_.t -= dt; R_.msgT -= dt;
  R_.spawn -= dt;
  if (R_.spawn <= 0 && R_.t > 4 && R_.queue.length < 4) {
    const [drink, seg] = pickSale(c);
    if (drink) { const max = 15 * (PATIENCE[seg] || 1) * (1 + 0.08 * c.equip.decor); R_.queue.push({ id: ++R_.id, drink, seg, pat: max, max }); R_.came++; }
    const dem = Math.min(2.5, rawDemand(c) * 3);
    R_.spawn = (4.6 - dem) * (0.75 + Math.random() * 0.5);
  }
  for (const x of [...R_.queue]) {
    x.pat -= dt;
    if (x.pat <= 0) { R_.queue.splice(R_.queue.indexOf(x), 1); R_.lost++; R_.combo = 0; c.rep = Math.max(0.4, c.rep - 0.006); rushMsg(`${SEGMENTS[x.seg].icon} LEFT WITHOUT COFFEE`, true); Sound.sfx('warn'); }
  }
  if (R_.t <= 0) { endRush(false); return; }
  drawRush();
}
function drawRush() {
  const R_ = RUSH, c = S.cafes[R_.ci], q = k => playEl.querySelector(`[data-r=${k}]`);
  q('time').textContent = `⏱ ${Math.ceil(R_.t)}s`;
  q('score').textContent = `${R_.served} served · +${fmt(R_.money)} Kč`;
  const sig = R_.queue.map(x => x.id).join();
  if (q('queue').dataset.sig !== sig) {
    q('queue').dataset.sig = sig;
    q('queue').innerHTML = R_.queue.length ? R_.queue.map(x => `<div class="cust" data-id="${x.id}"><span class="av">${SEGMENTS[x.seg].icon}</span><b>${DRINKS[x.drink].name}</b><small>${recipeTxt(recipeOf(x.drink))}</small><div class="bar"><i></i></div></div>`).join('') : '<div class="hint" style="color:#f6ecd9aa">Waiting for customers…</div>';
  }
  R_.queue.forEach(x => { const el = q('queue').querySelector(`[data-id="${x.id}"] .bar i`); if (el) { const f = x.pat / x.max; el.style.width = (f * 100) + '%'; el.style.background = f < 0.3 ? '#c96a4a' : f < 0.6 ? '#e0a43a' : '#7fae6a'; } });
  q('cup').textContent = Object.keys(R_.cup).length ? recipeTxt(R_.cup) : '—';
  q('shelf').textContent = `${Math.floor(c.shelf)} shots on the shelf`;
  const m = q('msg'); m.textContent = R_.msgT > 0 ? R_.msg : ''; m.classList.toggle('bad', !!R_.msgBad);
}
function endRush(quit) {
  const R_ = RUSH; RUSH = null;
  playEl.classList.add('hidden'); playEl.innerHTML = '';
  if (!R_) return;
  if (R_.served + R_.lost + R_.wrong === 0 && quit) return;      // closed right away: no cooldown
  S.rushReady = S.t + RUSH_COOL;
  const total = R_.served + R_.lost, stars = total ? (R_.served / total >= 0.9 && R_.wrong <= 1 ? 3 : R_.served / total >= 0.65 ? 2 : 1) : 0;
  S.stats.rushes = (S.stats.rushes || 0) + 1; S.stats.bestRush = Math.max(S.stats.bestRush || 0, R_.served);
  const c = S.cafes[R_.ci], drep = c ? Math.round((repPct(c) - Math.round(R_.rep0 / 1.17 * 100))) : 0;
  save();
  showModal(`<h2>${'★'.repeat(stars)}${'☆'.repeat(3 - stars)}</h2><p>${quit ? 'You closed the counter.' : 'Rush is over!'}</p>
    <div class="stats"><div><b>${R_.served}</b><span>Served</span></div><div><b>+${fmt(R_.money)}</b><span>Kč incl. ${fmt(R_.tips)} tips</span></div></div>
    <p style="font-size:12px">${R_.lost} walked out · best combo ${R_.best}× · ${drep >= 0 ? '+' : ''}${drep}% reputation<br>The counter is ready again in ${fmtDur(RUSH_COOL)}.</p>
    <button class="btn" data-ok>Back to the city</button>`, m => { Sound.sfx(stars >= 2 ? 'success' : 'click'); m.querySelector('[data-ok]').onclick = hideModal; });
}
$('#serve-btn').onclick = () => { if (S.cafes.length > 1 && panelKind !== 'cafe') { pickCafeForCounter(); return; } openCounter(panelKind === 'cafe' ? CC : 0); };
function pickCafeForCounter() {
  showModal(`<h2>WHICH COUNTER?</h2><div style="text-align:left">${S.cafes.map((c, i) => `<div class="rs"><div><b>${esc(c.name)}</b><small>${Math.floor(c.shelf)} shots · ${repPct(c)}% rep</small></div><button class="btn" data-ci="${i}">Serve here</button></div>`).join('')}</div><button class="btn ghost" data-x>Close</button>`, m => {
    m.querySelector('[data-x]').onclick = hideModal;
    m.querySelectorAll('[data-ci]').forEach(b => b.onclick = () => { hideModal(); openCounter(+b.dataset.ci); });
  });
}

// ---------- roast by hand ----------
let HAND = null;
function handRoast() {
  const r = R(); if (!r || HAND) return;
  const batch = rBatch(), parts = blendParts(r.blend);
  if (!parts.length || !parts.every(([o, f]) => (r.green[o] || 0) >= batch * f - 1e-6)) { toast('NOT ENOUGH GREEN BEANS FOR A BATCH', true); return; }
  if (r.roasted + batch > rRoastCap()) { toast('THE ROASTED STORE IS FULL', true); return; }
  closePanel();
  const target = 0.28 + r.blend.roast / 6 * 0.6;
  HAND = { p: 0, target, done: false, crack: false };
  playEl.innerHTML = `<div class="rush roast"><div class="rtop"><b>ROAST BY HAND · ${blendName(r.blend).toUpperCase()}</b><span data-h="temp"></span><button class="btn ghost" data-h="quit">Cancel</button></div>
    <div class="bean" data-h="bean"></div>
    <div class="track"><div class="zone" style="left:${(target - 0.05) * 100}%;width:10%"></div><div class="needle" data-h="needle"></div>
      <span style="left:0">GREEN</span><span style="left:30%">YELLOW</span><span style="left:58%">BROWN</span><span style="left:86%">DARK</span></div>
    <p class="hint" style="color:#f6ecd9cc;text-align:center">Drop the beans when the needle is in the gold zone (${ROASTS[r.blend.roast]}). Perfect timing = much better coffee.</p>
    <button class="btn serve" data-h="drop" style="align-self:center;min-width:220px">DROP THE BEANS</button></div>`;
  playEl.classList.remove('hidden');
  playEl.querySelector('[data-h=drop]').onclick = () => finishHand(false);
  playEl.querySelector('[data-h=quit]').onclick = () => { HAND = null; playEl.classList.add('hidden'); playEl.innerHTML = ''; };
}
function beanColor(p) {
  const stops = [[0, [142, 168, 92]], [0.3, [214, 190, 110]], [0.55, [168, 110, 60]], [0.8, [92, 56, 32]], [1, [30, 20, 14]]];
  for (let i = 1; i < stops.length; i++) if (p <= stops[i][0]) { const [a, ca] = stops[i - 1], [b, cb] = stops[i], f = (p - a) / (b - a); return `rgb(${ca.map((v, k) => Math.round(v + (cb[k] - v) * f)).join(',')})`; }
  return 'rgb(30,20,14)';
}
function tickHand(dt) {
  const H = HAND; H.p += dt / 13 * (0.7 + H.p * 0.6);
  if (!H.crack && H.p > 0.5) { H.crack = true; Sound.sfx('roast'); }
  if (H.p >= 1) { finishHand(true); return; }
  playEl.querySelector('[data-h=needle]').style.left = (H.p * 100) + '%';
  playEl.querySelector('[data-h=bean]').style.background = beanColor(H.p);
  playEl.querySelector('[data-h=temp]').textContent = `${Math.round(90 + H.p * 140)}°C${H.crack ? ' · first crack!' : ''}`;
  if (Math.random() < dt * (2 + H.p * 6)) Sound.sfx('roast');
}
function finishHand(burnt) {
  const H = HAND; HAND = null; playEl.classList.add('hidden'); playEl.innerHTML = '';
  const r = R(); if (!H || !r) return;
  const batch = rBatch(), parts = blendParts(r.blend);
  if (!parts.every(([o, f]) => (r.green[o] || 0) >= batch * f - 1e-6)) return;
  for (const [o, f] of parts) r.green[o] = Math.max(0, r.green[o] - batch * f);
  const err = burnt ? 1 : Math.abs(H.p - H.target);
  const [bonus, word] = err < 0.025 ? [0.7, 'PERFECT ROAST'] : err < 0.05 ? [0.4, 'GREAT ROAST'] : err < 0.1 ? [0.1, 'OKAY ROAST'] : burnt ? [-1, 'BURNT!'] : [-0.4, 'BAD ROAST'];
  const q = Math.max(0.5, Math.min(5, blendQuality(r.blend) + bonus));
  r.roastedQ = mixQ(r.roasted, r.roastedQ, batch, q); r.roasted += batch; S.stats.batches++; S.stats.handRoasts = (S.stats.handRoasts || 0) + 1;
  save();
  showModal(`<h2>${word}</h2><p>${batch} portions of ${blendName(r.blend)} at</p><div style="font-size:22px;margin:6px 0 14px">${beans(q)}</div><p style="font-size:12px">${bonus > 0 ? `+${bonus}★ better than the machine.` : 'The machine would have done better this time.'}</p><button class="btn" data-ok>Nice</button>`, m => { Sound.sfx(bonus > 0 ? 'success' : 'warn'); m.querySelector('[data-ok]').onclick = () => { hideModal(); openPanel('roastery', 'roast'); }; });
}

// ---------- morning meeting: a few decisions with consequences ----------
const pickStaff = () => { const all = S.cafes.flatMap(c => c.staff); return all.length ? STAFF.find(s => s.id === all[Math.floor(Math.random() * all.length)]) : null; };
const MEETING = [
  { id: 'milk', when: () => S.cafes.some(c => c.equip.milk), title: '🥛 The milk delivery is late', text: 'The dairy truck broke down. No fresh milk until noon.',
    a: { t: 'Buy milk at the shop (−900 Kč)', fx: () => { S.money -= 900; return 'Milk drinks are saved.'; } },
    b: { t: 'Skip milk drinks for 30 min', fx: () => { addBuff({ milk: 0.05 }, 1800); return 'Milk drinks are off for 30 minutes.'; } } },
  { id: 'flu', when: () => S.cafes.some(c => c.staff.length), title: '🤧 A barista is sick', text: () => `${(pickStaff() || { name: 'Your barista' }).name} called in with the flu.`,
    a: { t: 'Pay a stand-in (−1 500 Kč)', fx: () => { S.money -= 1500; return 'A stand-in covers the shift.'; } },
    b: { t: 'Manage without them', fx: () => { addBuff({ service: 0.8 }, 1800); return 'Service is 20% slower for 30 minutes.'; } } },
  { id: 'blogger', title: '📸 A food blogger is in town', text: 'She asks for free drinks for a review.',
    a: { t: 'Treat her (−400 Kč)', fx: () => { S.money -= 400; if (Math.random() < 0.75) { S.cafes.forEach(c => c.rep = Math.min(1.4, c.rep + 0.06)); return 'Great review! Reputation up everywhere.'; } S.cafes.forEach(c => c.rep = Math.max(0.4, c.rep - 0.03)); return 'She hated the cups. Ouch — reputation down.'; } },
    b: { t: 'Politely say no', fx: () => 'Nothing happens.' } },
  { id: 'pricewar', when: () => S.rival && S.rival.branches.length, title: '🐙 Big Coffee runs a 2-for-1 deal', text: 'Their branch is giving away coffee this morning.',
    a: { t: 'Match it: cheaper prices for 30 min', fx: () => { addBuff({ rival: 0.5, fair: 1.25, margin: 0.85 }, 1800); return 'You keep your customers, but earn less per cup.'; } },
    b: { t: 'Ignore them', fx: () => { addBuff({ rival: 1.5 }, 1800); return 'They take more of your customers for 30 minutes.'; } } },
  { id: 'landlord', title: '🏠 The landlord has an offer', text: 'Pay part of the rent upfront and get a discount.',
    a: { t: () => `Pay ${fmt(meetRent())} Kč now`, fx: () => { S.money -= meetRent(); addBuff({ rent: 0.6 }, 7200); return 'Rent is 40% lower for 2 hours.'; } },
    b: { t: 'No thanks', fx: () => 'Rent stays as it is.' } },
  { id: 'festival', title: '🎪 A street festival needs a coffee stand', text: 'Lots of people, but the stand costs money.',
    a: { t: () => `Rent a stand (−${fmt(meetStand())} Kč)`, fx: () => { S.money -= meetStand(); addBuff({ demand: 1.35 }, 1200); return '35% more customers for 20 minutes.'; } },
    b: { t: 'Stay at home', fx: () => 'A quiet day.' } },
  { id: 'machine', title: '🔧 The espresso machine makes weird noises', text: 'Could be nothing. Could be the pump.',
    a: { t: 'Call the technician (−1 200 Kč)', fx: () => { S.money -= 1200; return 'Fixed. Purrs like a cat.'; } },
    b: { t: 'Hope for the best', fx: () => { if (Math.random() < 0.5) { addBuff({ service: 0.65 }, 1800); return 'It broke down. Service is much slower for 30 minutes.'; } return 'Lucky — it was nothing.'; } } },
  { id: 'students', title: '🎓 The students\' union wants a discount card', text: 'They promise to send everyone your way.',
    a: { t: 'Agree for an hour', fx: () => { addBuff({ seg_students: 1.6, margin: 0.92 }, 3600); return 'Students flood in, each cup earns a bit less.'; } },
    b: { t: 'No discounts', fx: () => 'Students go elsewhere today.' } },
  { id: 'noise', title: '🔊 A neighbour complains about noise', text: 'Your terrace kept him awake.',
    a: { t: 'Close the terrace early', fx: () => { addBuff({ demand: 0.9 }, 1800); S.cafes.forEach(c => c.rep = Math.min(1.4, c.rep + 0.02)); return 'Fewer customers for a while, but the street likes you.'; } },
    b: { t: 'Ignore him', fx: () => { S.cafes.forEach(c => c.rep = Math.max(0.4, c.rep - 0.03)); return 'He left a 1-star review. Reputation down.'; } } },
  { id: 'magazine', title: '📰 A coffee magazine wants an interview', text: 'They can come with a photographer — for a fee.',
    a: { t: 'Full photo shoot (−2 000 Kč)', fx: () => { S.money -= 2000; S.cafes.forEach(c => c.rep = Math.min(1.4, c.rep + 0.07)); return 'Beautiful article. Reputation up a lot.'; } },
    b: { t: 'Quick phone interview', fx: () => { S.cafes.forEach(c => c.rep = Math.min(1.4, c.rep + 0.02)); return 'A small mention. Reputation up a little.'; } } },
  { id: 'beans', when: () => !!S.roastery, title: '🌱 Green bean prices are rising', text: 'Your importer says prices go up next week.',
    a: { t: 'Stock up: 2 sacks now', fx: () => { const o = blendParts(R().blend)[0]?.[0] || 'house'; let n = 0; for (let k = 0; k < 2; k++) if (buySack(o, true)) n++; return n ? `Bought ${n} sack${n > 1 ? 's' : ''} at the old price.` : 'No room or money for more sacks.'; } },
    b: { t: 'Wait and see', fx: () => 'You keep your cash.' } },
  { id: 'rain', title: '☔ Rain all morning', text: 'People hide inside. An umbrella stand could pull them into yours.',
    a: { t: 'Umbrellas at the door (−700 Kč)', fx: () => { S.money -= 700; addBuff({ demand: 1.15 }, 1800); return '15% more customers for 30 minutes.'; } },
    b: { t: 'Do nothing', fx: () => 'Some people walk past.' } },
];
const meetRent = () => Math.round(cityCost(S) * 3600 * 0.35 / 100) * 100;
const meetStand = () => Math.max(1000, Math.round(salesRate(S.cafes[0]) * 60 * 60 * 0.5 / 100) * 100);
const MEET_EVERY = 5 * 3600 * 1000;
function meetingDue() { return S.tut >= TUT_STEPS.length && feat('staff') && Date.now() - (S.meetAt || 0) > MEET_EVERY; }
function morningMeeting() {
  S.meetAt = Date.now();
  const pool = MEETING.filter(m => !m.when || m.when()).sort(() => Math.random() - 0.5).slice(0, 2);
  const val = (v) => typeof v === 'function' ? v() : v;
  const show = (k, log) => {
    if (k >= pool.length) {
      showModal(`<h2>☀️ GOOD MORNING</h2><p>Your decisions:</p><div style="text-align:left">${log.map(l => `<div class="rs"><div><b>${l[0]}</b><small>${l[1]}</small></div></div>`).join('')}</div><button class="btn" data-ok>Open the cafés</button>`, m => { m.querySelector('[data-ok]').onclick = hideModal; });
      save(); return;
    }
    const M = pool[k];
    showModal(`<h2>MORNING MEETING ${k + 1}/${pool.length}</h2><p style="font-size:17px;color:var(--ink)">${M.title}</p><p>${val(M.text)}</p>
      <button class="btn" data-a>${val(M.a.t)}</button><button class="btn ghost" data-b>${val(M.b.t)}</button>`, m => {
      Sound.sfx('click');
      m.querySelector('[data-a]').onclick = () => show(k + 1, [...log, [M.title, M.a.fx()]]);
      m.querySelector('[data-b]').onclick = () => show(k + 1, [...log, [M.title, M.b.fx()]]);
    });
  };
  show(0, []);
}
let meetT = 0;
function tickMeta(dt) {
  meetT += dt; if (meetT < 2) return; meetT = 0;
  if (!RUSH && !HAND && !VIEW && modal.classList.contains('hidden') && !panelKind && !currentStep() && meetingDue()) morningMeeting();
  if (S.tut >= TUT_STEPS.length && !(S.seen || {}).counter && !currentStep()) { S.seen = { ...(S.seen || {}), counter: 1 }; S.coach.push({ f: 'counter', i: 0 }); }
}

// ---------- main loop ----------
let last = performance.now(), acc = 0, saveT = 0, panelT = 0, histT = 0;
function frame(now) {
  const dt = Math.min(0.25, (now - last) / 1000); last = now;
  if (S.speed > 0) { acc += dt * S.speed; while (acc >= 0.1) { tick(0.1); acc -= 0.1; } }
  if (RUSH) tickRush(dt); if (HAND) tickHand(dt);
  renderMap(dt, S.speed ? acc : 0); renderHUD(dt); renderCoach(); renderReceipts(); tickMeta(dt);
  histT += dt; if (histT > 60) { histT = 0; histLong(); histPrune(); checkSeason(); }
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
checkSeason();
Sound.set({ music: S.ui.music, sfx: S.ui.sfx, ambient: S.ui.ambient });
save();
requestAnimationFrame(frame);
cloudBoot();
if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
window.__beanies = { get S() { return S; }, tick, rawDemand, serviceCap, salesRate, catchUp, startVisit, endVisit, setWeather: w => { WEATHER = w; },
  switchCity: id => switchCity(id), cityPicker, checkSeason, setSeason: x => { SEASON = x; }, get SEASON() { return SEASON; }, setEvent: id => { S.event = { id, end: S.t + 60 }; fx.event(EVENTS.find(e => e.id === id)); },
  __mkRoast: () => { S.roastery = newRoastery(PLOTS.findIndex((_, k) => !plotUsed(k))); },
  openCounter, get RUSH() { return RUSH; }, recipeOf, addIngr, serveCup, morningMeeting, bankModal, handRoast, finishHand, get HAND() { return HAND; }, styleModal, takeLoan, seize, owed,
  plotScreen: k => { const c = plotCenter(k); const q = toScreen(c.x, c.y); return [q.x, q.y]; }, cafeScreen: i => { const c = cafePos(S.cafes[i]); const q = toScreen(c.x, c.y); return [q.x, q.y]; } };
})();
