/* BEANIES — game data: drinks, origins, research, goals, daily tasks, events */
window.BEANIES_DATA = (() => {

// shots = portions of roasted coffee used; extra = milk/syrup/cup cost in Kč; fair = price customers find fair
const DRINKS = {
  espresso:   { name: 'Espresso',      shots: 1, extra: 2,  fair: 45, pop: 0.9, tags: ['hot'] },
  americano:  { name: 'Americano',     shots: 1, extra: 2,  fair: 50, pop: 1.0, tags: ['hot'] },
  cappuccino: { name: 'Cappuccino',    shots: 1, extra: 8,  fair: 70, pop: 1.4, tags: ['hot','milk'] },
  latte:      { name: 'Caffè Latte',   shots: 1, extra: 10, fair: 75, pop: 1.5, tags: ['hot','milk'] },
  flatwhite:  { name: 'Flat White',    shots: 2, extra: 9,  fair: 85, pop: 1.1, tags: ['hot','milk'] },
  mocha:      { name: 'Mocha',         shots: 1, extra: 15, fair: 90, pop: 1.0, tags: ['hot','milk','sweet'] },
  hotchoc:    { name: 'Hot Chocolate', shots: 0, extra: 16, fair: 70, pop: 0.7, tags: ['hot','milk','sweet'] },
  coldbrew:   { name: 'Cold Brew',     shots: 2, extra: 3,  fair: 80, pop: 0.9, tags: ['cold'] },
  icedlatte:  { name: 'Iced Latte',    shots: 1, extra: 12, fair: 85, pop: 1.1, tags: ['cold','milk'] },
};

// q = base quality (beans 1–5), price = Kč per portion of green beans, ideal = best roast 0 (light) – 6 (dark)
const ORIGINS = {
  house:    { name: 'House',      country: 'Brazil · Santos',      q: 2.0, price: 4,  ideal: 4, flavor: 'Nutty',    color: '#9c8a74' },
  cerrado:  { name: 'Cerrado',    country: 'Brazil · Cerrado',     q: 2.6, price: 5,  ideal: 4, flavor: 'Cocoa',    color: '#7a5a3c' },
  doichang: { name: 'Doi Chang',  country: 'Thailand',             q: 3.0, price: 7,  ideal: 5, flavor: 'Hazel',    color: '#5b4632' },
  tarrazu:  { name: 'Tarrazú',    country: 'Costa Rica',           q: 3.5, price: 8,  ideal: 3, flavor: 'Lemon',    color: '#c9a443' },
  huila:    { name: 'Huila',      country: 'Colombia',             q: 3.6, price: 9,  ideal: 3, flavor: 'Caramel',  color: '#b8743a' },
  yirga:    { name: 'Yirgacheffe',country: 'Ethiopia',             q: 4.5, price: 13, ideal: 1, flavor: 'Berry',    color: '#a3473b' },
  gesha:    { name: 'Gesha',      country: 'Panama',               q: 5.0, price: 26, ideal: 1, flavor: 'Jasmine',  color: '#d8c6a0' },
};
const ROASTS = ['CINNAMON','LIGHT','CITY','MEDIUM','FULL CITY','DARK','FRENCH'];
const ROAST_COLORS = ['#e3c48e','#d0a160','#b57f43','#94592a','#73441f','#4f3420','#2f2420'];

// research: cost Kč, time = game seconds, req = prerequisites
const RESEARCH = [
  { id: 'cappuccino', cat: 'Menu',   name: 'Cappuccino',        desc: 'Steamed milk & foam. A crowd favourite.', cost: 2500,  time: 120, unlock: { drink: 'cappuccino' } },
  { id: 'hotchoc',    cat: 'Menu',   name: 'Hot Chocolate',     desc: 'Sells even when you run out of coffee.',  cost: 3000,  time: 150, unlock: { drink: 'hotchoc' } },
  { id: 'latte',      cat: 'Menu',   name: 'Caffè Latte',       desc: 'The most popular drink in town.',         cost: 4500,  time: 180, req: ['cappuccino'], unlock: { drink: 'latte' } },
  { id: 'mocha',      cat: 'Menu',   name: 'Mocha',             desc: 'Chocolate and espresso. Expensive, loved.', cost: 8000, time: 240, req: ['latte','hotchoc'], unlock: { drink: 'mocha' } },
  { id: 'flatwhite',  cat: 'Menu',   name: 'Flat White',        desc: 'Double shot, velvet milk. Coffee people pay well.', cost: 10000, time: 300, req: ['latte'], unlock: { drink: 'flatwhite' } },
  { id: 'coldbrew',   cat: 'Menu',   name: 'Cold Brew',         desc: 'Steeped for hours. Shines in a heatwave.', cost: 12000, time: 360, unlock: { drink: 'coldbrew' } },
  { id: 'icedlatte',  cat: 'Menu',   name: 'Iced Latte',        desc: 'Cold, milky, very Instagrammable.',       cost: 16000, time: 360, req: ['coldbrew','latte'], unlock: { drink: 'icedlatte' } },
  { id: 'menuboard',  cat: 'Café',   name: 'Bigger menu board', desc: '+2 drinks on the menu.',                  cost: 5000,  time: 200, effect: { slots: 2 } },
  { id: 'marketing',  cat: 'Café',   name: 'Instagram page',    desc: '+15% customers.',                         cost: 6000,  time: 240, effect: { demand: 0.15 } },
  { id: 'machine',    cat: 'Café',   name: 'Two-group espresso machine', desc: '+20% customers, faster service.', cost: 15000, time: 420, req: ['marketing'], effect: { demand: 0.2 } },
  { id: 'loyalty',    cat: 'Café',   name: 'Loyalty cards',     desc: 'Reputation grows higher.',                cost: 20000, time: 600, req: ['marketing'], effect: { rep: 0.1 } },
  { id: 'blending',   cat: 'Roast',  name: 'Blending',          desc: 'Mix up to 3 origins into your own blend.', cost: 3500, time: 150, effect: { blending: true } },
  { id: 'grinder',    cat: 'Roast',  name: 'Burr grinder',      desc: '+0.3 quality on every cup.',              cost: 8000,  time: 300, effect: { quality: 0.3 } },
  { id: 'bulkbuy',    cat: 'Roast',  name: 'Importer contract', desc: 'Green beans 20% cheaper.',                cost: 10000, time: 300, effect: { beanDiscount: 0.2 } },
  { id: 'profiling',  cat: 'Roast',  name: 'Roast profiling',   desc: 'Hitting the ideal roast gives a bigger bonus.', cost: 14000, time: 420, req: ['blending'], effect: { roastSkill: true } },
  { id: 'o_doichang', cat: 'Origin', name: 'Doi Chang · Thailand', desc: 'Heavy body, hazelnut. Loves a dark roast.', cost: 6000, time: 240, unlock: { origin: 'doichang' } },
  { id: 'o_tarrazu',  cat: 'Origin', name: 'Tarrazú · Costa Rica', desc: 'Bright and citrusy. Medium roast.',     cost: 8000,  time: 300, unlock: { origin: 'tarrazu' } },
  { id: 'o_huila',    cat: 'Origin', name: 'Huila · Colombia',  desc: 'Sweet caramel. Medium roast.',            cost: 9000,  time: 300, unlock: { origin: 'huila' } },
  { id: 'o_yirga',    cat: 'Origin', name: 'Yirgacheffe · Ethiopia', desc: 'Berries and florals. Light roast only.', cost: 25000, time: 600, req: ['o_tarrazu'], unlock: { origin: 'yirga' } },
  { id: 'o_gesha',    cat: 'Origin', name: 'Gesha · Panama',    desc: 'The legendary bean. Very expensive.',     cost: 80000, time: 1200, req: ['o_yirga','profiling'], unlock: { origin: 'gesha' } },
];

// sequential goals; p(s, G) returns progress 0..1; unlock = features opened when claimed
const GOALS = [
  { text: 'Sell 20 cups',                  reward: 500,   unlock: ['menu'],              p: (s) => s.stats.cups / 20 },
  { text: 'Earn 3 000 Kč from sales',      reward: 1000,  unlock: ['upgrades'],          p: (s) => s.stats.earned / 3000 },
  { text: 'Upgrade your café or roaster',  reward: 1500,  unlock: ['research', 'speed'], p: (s) => +(s.cafeLvl + s.roasterLvl + s.vanLvl > 3) },
  { text: 'Research Cappuccino',           reward: 2000,  unlock: ['flame'],             p: (s) => +s.research.done.includes('cappuccino') },
  { text: 'Have 3 drinks on the menu',     reward: 2500,  unlock: ['daily'],             p: (s, G) => G.menuCount() / 3 },
  { text: 'Sell 400 cups',                 reward: 3000,  unlock: ['blend'],             p: (s) => s.stats.cups / 400 },
  { text: 'Roast something new',           reward: 3000,  unlock: ['events'],            p: (s) => +(JSON.stringify(s.blend) !== '{"parts":{"house":100},"roast":4}') },
  { text: 'Research Blending',             reward: 3000,  p: (s) => +s.research.done.includes('blending') },
  { text: 'Roast a blend of 2+ origins',   reward: 4000,  p: (s) => Object.values(s.blend.parts).filter(v => v > 0).length / 2 },
  { text: 'Reach 90% reputation',          reward: 5000,  p: (s) => s.cafe.rep / 1.05 },
  { text: 'Sell 1 500 cups',               reward: 6000,  p: (s) => s.stats.cups / 1500 },
  { text: 'Serve coffee at 4★ quality',    reward: 8000,  p: (s) => s.cafe.q / 4 },
  { text: 'Finish 8 research projects',    reward: 10000, p: (s) => s.research.done.length / 8 },
  { text: 'Earn 150 000 Kč from sales',    reward: 15000, p: (s) => s.stats.earned / 150000 },
  { text: 'Reach company value 300 000 Kč',reward: 25000, p: (s, G) => G.companyValue() / 300000 },
  { text: 'Sell 10 000 cups',              reward: 40000, p: (s) => s.stats.cups / 10000 },
  { text: 'Unlock Gesha',                  reward: 60000, p: (s) => +s.research.done.includes('o_gesha') },
  { text: 'Reach company value 2 000 000 Kč', reward: 150000, p: (s, G) => G.companyValue() / 2000000 },
];
const FEATURE_NAMES = { menu: 'Drinks menu', upgrades: 'Upgrades', research: 'Research lab', speed: 'Fast forward', flame: 'Flame control', daily: 'Daily tasks', blend: 'Beans & roast level', events: 'City events' };

// daily tasks (reset at local midnight). k = stat key counted since the day started
const DAILY_POOL = [
  { id: 'cups',     text: n => `Sell ${n} cups`,             k: 'cups',     n: [150, 250, 400], reward: 2500 },
  { id: 'earn',     text: n => `Earn ${n.toLocaleString('en').replace(/,/g,' ')} Kč`, k: 'earned', n: [10000, 20000, 35000], reward: 3000 },
  { id: 'research', text: n => n > 1 ? `Finish ${n} research projects` : 'Finish a research project', k: 'researchDone', n: [1, 2], reward: 3500 },
  { id: 'sacks',    text: n => `Buy ${n} sacks of green beans`, k: 'sacks',  n: [4, 8], reward: 2000 },
  { id: 'milk',     text: n => `Sell ${n} milk drinks`,      k: 'milk',     n: [60, 120], reward: 3000 },
  { id: 'batches',  text: n => `Roast ${n} batches`,         k: 'batches',  n: [20, 40], reward: 2500 },
];

// random events (only while you play). mod(drink) multiplies that drink's demand
const EVENTS = [
  { id: 'rain',     icon: '☔', name: 'Rainy afternoon',      desc: 'Hot drinks +40%, cold drinks −50%', dur: 180, demand: 1.0,  drink: d => d.tags.includes('hot') ? 1.4 : d.tags.includes('cold') ? 0.5 : 1 },
  { id: 'heat',     icon: '☀️', name: 'Heatwave',             desc: 'Cold drinks ×2.5, hot drinks −30%', dur: 200, demand: 1.0,  drink: d => d.tags.includes('cold') ? 2.5 : 0.7 },
  { id: 'festival', icon: '🎪', name: 'Festival in Lužánky',  desc: '+60% customers',                     dur: 150, demand: 1.6 },
  { id: 'students', icon: '🎓', name: 'VUT exam week',        desc: 'Students everywhere: +40% customers, cheap drinks win', dur: 200, demand: 1.4, drink: d => d.fair <= 60 ? 1.6 : 0.9 },
  { id: 'critic',   icon: '📝', name: 'A food critic visits', desc: 'Great coffee → big reputation boost. Bad coffee → ouch.', dur: 90, demand: 1.0, critic: true },
  { id: 'beansale', icon: '🌱', name: 'Importer sale',        desc: 'Green beans 40% cheaper',            dur: 180, demand: 1.0, beanMod: 0.6 },
  { id: 'milk',     icon: '🥛', name: 'Milk shortage',        desc: 'Milk drinks cost double to make',    dur: 150, demand: 1.0, milkCost: 2 },
  { id: 'bigcoffee',icon: '🐙', name: 'Big Coffee promo',     desc: 'A chain is giving away free cups: −25% customers', dur: 150, demand: 0.75 },
];

return { DRINKS, ORIGINS, ROASTS, ROAST_COLORS, RESEARCH, GOALS, DAILY_POOL, EVENTS, FEATURE_NAMES };
})();
