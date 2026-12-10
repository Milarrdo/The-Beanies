/* BEANIES — game data */
window.BEANIES_DATA = (() => {

// customer types. elast = price sensitivity, vol = how many, pref = drink preferences
const SEGMENTS = {
  students: { name: 'Students',          icon: '🎓', elast: 3.0, vol: 1.3, pref: { espresso: 1.2, americano: 1.3, latte: 1.3, cappuccino: 1.1, icedlatte: 1.0, coldbrew: 0.8, mocha: 0.6, flatwhite: 0.6, hotchoc: 0.8 }, desc: 'Lots of them, love cheap drinks.' },
  tourists: { name: 'Tourists',          icon: '📷', elast: 1.1, vol: 0.9, likes: 'decor', pref: { cappuccino: 1.5, flatwhite: 1.3, icedlatte: 1.2, latte: 1.2, mocha: 1.1, espresso: 0.8, americano: 0.7, hotchoc: 1.0, coldbrew: 1.0 }, desc: 'Pay well, want a pretty café.' },
  office:   { name: 'Office workers',    icon: '💼', elast: 2.0, vol: 1.1, pref: { espresso: 1.5, americano: 1.5, flatwhite: 1.3, coldbrew: 1.1, cappuccino: 0.9, latte: 0.8, mocha: 0.5, hotchoc: 0.3, icedlatte: 0.8 }, desc: 'Strong coffee, fast.' },
  families: { name: 'Families & locals', icon: '👨‍👩‍👧', elast: 2.2, vol: 1.0, likes: 'park', pref: { hotchoc: 1.8, latte: 1.3, mocha: 1.4, cappuccino: 1.1, icedlatte: 1.0, espresso: 0.4, americano: 0.5, flatwhite: 0.7, coldbrew: 0.5 }, desc: 'Love parks and hot chocolate.' },
  teens:    { name: 'Teens hanging out', icon: '🛹', elast: 2.6, vol: 0.9, pref: { icedlatte: 1.6, hotchoc: 1.4, coldbrew: 1.2, mocha: 1.2, latte: 1.0, espresso: 0.3, americano: 0.4, cappuccino: 0.8, flatwhite: 0.5 }, desc: 'Sit for hours, order little. Take up seats.' },
  homies:   { name: 'The Homies',        icon: '😎', elast: 0.4, vol: 1.0, tip: 0.6, pref: { flatwhite: 1.5, coldbrew: 1.4, espresso: 1.2, cappuccino: 1.1, latte: 1.0, mocha: 1.0, americano: 1.0, icedlatte: 1.2, hotchoc: 0.6 }, desc: 'Rare legends. Pay anything and tip big.' },
};

// shots = portions of coffee used; extra = milk/syrup/cup cost in Kč; fair = price customers find fair; needs = café equipment
const DRINKS = {
  espresso:   { name: 'Espresso',      shots: 1, extra: 2,  fair: 45, pop: 0.9, tags: ['hot'] },
  americano:  { name: 'Americano',     shots: 1, extra: 2,  fair: 50, pop: 1.0, tags: ['hot'] },
  cappuccino: { name: 'Cappuccino',    shots: 1, extra: 8,  fair: 70, pop: 1.4, tags: ['hot', 'milk'], needs: 'milk' },
  latte:      { name: 'Caffè Latte',   shots: 1, extra: 10, fair: 75, pop: 1.5, tags: ['hot', 'milk'], needs: 'milk' },
  flatwhite:  { name: 'Flat White',    shots: 2, extra: 9,  fair: 85, pop: 1.1, tags: ['hot', 'milk'], needs: 'milk', needLvl: 2 },
  mocha:      { name: 'Mocha',         shots: 1, extra: 15, fair: 90, pop: 1.0, tags: ['hot', 'milk', 'sweet'], needs: 'choc' },
  hotchoc:    { name: 'Hot Chocolate', shots: 0, extra: 16, fair: 70, pop: 0.7, tags: ['hot', 'milk', 'sweet'], needs: 'choc' },
  coldbrew:   { name: 'Cold Brew',     shots: 2, extra: 3,  fair: 80, pop: 0.9, tags: ['cold'], needs: 'cold' },
  icedlatte:  { name: 'Iced Latte',    shots: 1, extra: 12, fair: 85, pop: 1.1, tags: ['cold', 'milk'], needs: 'cold' },
  // seasonal specials (appear automatically during their season)
  punch:      { name: 'Christmas Punch',     shots: 0, extra: 14, fair: 80, pop: 1.4, tags: ['hot', 'sweet'], season: 'christmas' },
  gingerlatte:{ name: 'Gingerbread Latte',   shots: 1, extra: 13, fair: 95, pop: 1.5, tags: ['hot', 'milk', 'sweet'], season: 'christmas', needs: 'milk' },
  pumpkin:    { name: 'Pumpkin Spice Latte', shots: 1, extra: 13, fair: 95, pop: 1.5, tags: ['hot', 'milk', 'sweet'], season: 'autumn', needs: 'milk' },
  tonic:      { name: 'Espresso Tonic',      shots: 1, extra: 9,  fair: 85, pop: 1.4, tags: ['cold'], season: 'summer' },
  lemonade:   { name: 'Elderflower Lemonade',shots: 0, extra: 8,  fair: 65, pop: 1.3, tags: ['cold', 'sweet'], season: 'summer' },
  eastercap:  { name: 'Hazelnut Cappuccino', shots: 1, extra: 11, fair: 85, pop: 1.4, tags: ['hot', 'milk', 'sweet'], season: 'easter', needs: 'milk' },
  rosemocha:  { name: 'Rose Mocha',          shots: 1, extra: 15, fair: 95, pop: 1.4, tags: ['hot', 'milk', 'sweet'], season: 'valentine', needs: 'milk' },
};

// roasted-coffee suppliers. rep = reputation % needed before they will sell to you
const SUPPLIERS = [
  { id: 'automat',  name: 'Automat Blend',       from: 'Vending depot, Slatina',  q: 1.0, price: 0,  fee: 0,  rep: 0,  desc: 'Free. Tastes like a train station at 5 am.' },
  { id: 'zelnak',   name: 'Zelňák Roasters',     from: 'Zelný trh',               q: 2.0, price: 8,  fee: 60, rep: 45, desc: 'Market-stall roasters. Honest, nutty, fine.' },
  { id: 'spilberk', name: 'Špilberk Coffee Co.', from: 'Under the castle',        q: 2.8, price: 14,  fee: 60, rep: 62, desc: 'Chocolatey house blend, a Brno classic.' },
  { id: 'salina',   name: 'Šalina Pražírna',     from: 'Next to the tram depot',  q: 3.4, price: 21, fee: 80, rep: 74, desc: 'Small-batch, bright and sweet. Picky about clients.' },
  { id: 'luzanky',  name: 'Lužánky Specialty',   from: 'A shed in Lužánky park',  q: 4.0, price: 32, fee: 90, rep: 88, desc: 'Competition-level coffee. Only sells to the best.' },
];

// café equipment: each level has cost + label. Effects are read in game.js
const EQUIP = {
  storage: { name: 'Coffee storage',   desc: 'How much coffee the café can keep.', levels: [
    { label: 'Two shelves · 30', cost: 0 }, { label: 'Pantry · 60', cost: 2000 }, { label: 'Back room · 100', cost: 8000 }, { label: 'Cold store · 160', cost: 24000 } ] },
  grinder: { name: 'Grinder',          desc: 'Better grind, better taste.', levels: [
    { label: 'Blade grinder', cost: 0 }, { label: 'Burr grinder · +0.3★', cost: 3000 }, { label: 'Precision grinder · +0.5★', cost: 14000 } ] },
  espresso:{ name: 'Espresso machine', desc: 'Serves customers faster and a little better.', levels: [
    { label: 'Home machine', cost: 0 }, { label: '1-group "Brňenka" · faster', cost: 5000 }, { label: '2-group · much faster', cost: 18000 }, { label: '3-group pro · fastest', cost: 50000 } ] },
  seats:   { name: 'Seating',          desc: 'More seats bring more customers and room for staff.', levels: [
    { label: '6 seats', cost: 0 }, { label: '12 seats', cost: 4000 }, { label: '20 seats', cost: 14000 }, { label: '32 seats + terrace', cost: 40000 } ] },
  decor:   { name: 'Decor & light',    desc: 'Atmosphere raises reputation.', levels: [
    { label: 'Bare walls', cost: 0 }, { label: 'Plants', cost: 2400 }, { label: 'Warm lighting', cost: 8000 }, { label: 'Local art wall', cost: 22000 } ] },
  music:   { name: 'Music',            desc: 'Good music keeps people longer.', levels: [
    { label: 'Silence', cost: 0 }, { label: 'Speaker + playlist', cost: 3000 }, { label: 'Vinyl corner', cost: 12000 } ] },
  milk:    { name: 'Milk steamer',     desc: 'Unlocks milk drinks.', levels: [
    { label: 'None', cost: 0 }, { label: 'Steam wand · cappuccino & latte', cost: 6000 }, { label: 'Pro steamer · flat white', cost: 16000 } ] },
  choc:    { name: 'Chocolate station',desc: 'Unlocks mocha and hot chocolate.', levels: [
    { label: 'None', cost: 0 }, { label: 'Chocolate station', cost: 10000 } ] },
  cold:    { name: 'Cold brew tower',  desc: 'Unlocks cold brew and iced latte.', levels: [
    { label: 'None', cost: 0 }, { label: 'Cold brew tower', cost: 18000 } ] },
};

// baristas. skill = customers per second they can serve; perk effects read in game.js
const STAFF = [
  { id: 'anicka',   name: 'Anička',   hire: 3000, wage: 1.2,  skill: 0.09, perk: 'rep',     perkText: 'Regulars adore her · +reputation', look: { hair: '#1c1714', skin: '#f2d2b6', style: 'long' } },
  { id: 'barbora',  name: 'Barbora',  hire: 3000, wage: 1.2,  skill: 0.10, perk: 'quality', perkText: 'Never pulls a bad shot · +0.15★', look: { hair: '#a07850', skin: '#efcfb2', style: 'bun' } },
  { id: 'pepa',     name: 'Pepa',     hire: 1600,  wage: 0.7, skill: 0.06, perk: null,      perkText: 'Cheap and cheerful', look: { hair: '#6d6d6d', skin: '#e8c3a3', style: 'cap', beard: true } },
  { id: 'tomas',    name: 'Tomáš',    hire: 8000, wage: 1.8,  skill: 0.11, perk: 'art',     perkText: 'Latte art · customers accept +10% prices', look: { hair: '#4a3020', skin: '#e9c4a0', style: 'short', beard: true } },
  { id: 'lucie',    name: 'Lucie',    hire: 5000, wage: 1.4,  skill: 0.10, perk: 'rep',     perkText: 'Remembers every regular · +reputation', look: { hair: '#d8b878', skin: '#f3d6be', style: 'long' } },
  { id: 'ondra',    name: 'Ondra',    hire: 4000, wage: 1.1, skill: 0.09, perk: null,      perkText: 'Solid and reliable', look: { hair: '#2e2620', skin: '#e2b994', style: 'short' } },
  { id: 'tereza',   name: 'Tereza',   hire: 7000, wage: 1.6,  skill: 0.11, perk: 'quality', perkText: 'Former latte-art champion · +0.15★', look: { hair: '#5a3a2a', skin: '#f0cfb4', style: 'bun' } },
  { id: 'marek',    name: 'Marek',    hire: 6000, wage: 1.5, skill: 0.12, perk: null,      perkText: 'Quick and loud', look: { hair: '#8a6a4a', skin: '#e8c3a3', style: 'cap' } },
  { id: 'kristyna', name: 'Kristýna', hire: 12000, wage: 2.0,  skill: 0.14, perk: 'speed',   perkText: 'Fastest hands in Brno', look: { hair: '#c0432f', skin: '#f4d6c0', style: 'bob' } },
];

// green beans for your own roastery. rep = reputation % the importer requires, lab = lab level needed
const ORIGINS = {
  house:    { name: 'House',       country: 'Brazil · Santos',  q: 2.0, price: 5.2,  ideal: 4, flavor: 'Nutty',   color: '#9c8a74', rep: 0 },
  cerrado:  { name: 'Cerrado',     country: 'Brazil · Cerrado', q: 2.6, price: 6.5,  ideal: 4, flavor: 'Cocoa',   color: '#7a5a3c', rep: 0 },
  doichang: { name: 'Doi Chang',   country: 'Thailand',         q: 3.0, price: 9.1,  ideal: 5, flavor: 'Hazel',   color: '#5b4632', rep: 60 },
  tarrazu:  { name: 'Tarrazú',     country: 'Costa Rica',       q: 3.5, price: 10.4,  ideal: 3, flavor: 'Lemon',   color: '#c9a443', rep: 70 },
  huila:    { name: 'Huila',       country: 'Colombia',         q: 3.6, price: 11.7,  ideal: 3, flavor: 'Caramel', color: '#b8743a', rep: 75 },
  yirga:    { name: 'Yirgacheffe', country: 'Ethiopia',         q: 4.5, price: 16.9, ideal: 1, flavor: 'Berry',   color: '#a3473b', rep: 85, lab: 1 },
  gesha:    { name: 'Gesha',       country: 'Panama',           q: 5.0, price: 33.8, ideal: 1, flavor: 'Jasmine', color: '#d8c6a0', rep: 92, lab: 2 },
};
const ROASTS = ['CINNAMON', 'LIGHT', 'CITY', 'MEDIUM', 'FULL CITY', 'DARK', 'FRENCH'];
const ROAST_COLORS = ['#e3c48e', '#d0a160', '#b57f43', '#94592a', '#73441f', '#4f3420', '#2f2420'];

// roastery equipment (bought after you build the roastery)
const R_EQUIP = {
  roaster: { name: 'Roasting machine', desc: 'Bigger drum, bigger batches.', levels: [
    { label: 'Small 5 kg drum · 10 per batch', cost: 0 }, { label: 'Medium 12 kg · 16 per batch', cost: 24000 }, { label: 'Large 25 kg · 24 per batch', cost: 60000 }, { label: 'Industrial · 34 per batch', cost: 140000 } ] },
  storage: { name: 'Green bean store', desc: 'Room for green beans.', levels: [
    { label: 'Pallet corner · 150', cost: 0 }, { label: 'Store room · 300', cost: 12000 }, { label: 'Warehouse bay · 600', cost: 30000 } ] },
  cooling: { name: 'Cooling tray', desc: 'Stops the roast at the right second.', levels: [
    { label: 'None', cost: 0 }, { label: 'Cooling tray · +0.2★', cost: 16000 }, { label: 'Air cooler · +0.4★', cost: 40000 } ] },
  van:     { name: 'Packing & van', desc: 'Your own delivery to SGØK.', levels: [
    { label: 'Old van · carries 12', cost: 0 }, { label: 'Packing line + van · carries 24', cost: 14000 }, { label: 'Two vans · carries 40', cost: 36000 } ] },
  lab:     { name: 'Cupping lab', desc: 'Taste, measure, perfect.', levels: [
    { label: 'None', cost: 0 }, { label: 'Cupping table · blends of 3 origins', cost: 30000 }, { label: 'Roast profiling · bigger bonus at ideal roast', cost: 70000 } ] },
};
const ROASTERY_PRICE = 45000;

// sequential goals; unlock = features opened when claimed
const GOALS = [
  { text: 'Sell 20 cups',                     reward: 400,   unlock: ['supply'],         p: s => s.stats.cups / 20 },
  { text: 'Order coffee from a real roaster', reward: 800,   unlock: ['menu'],           p: s => +(s.stats.paidOrders > 0) },
  { text: 'Earn 2 500 Kč from sales',         reward: 1200,  unlock: ['equipment'],      p: s => s.stats.earned / 2500 },
  { text: 'Buy something for your café',      reward: 1500,  unlock: ['staff', 'speed'], p: s => +(s.stats.equipBought > 0) },
  { text: 'Hire your first barista',          reward: 2000,  unlock: ['daily'],          p: s => +s.cafes.some(c => c.staff.length > 0) },
  { text: 'Put 3 drinks on the menu',         reward: 2500,  p: (s, G) => G.menuCount() / 3 },
  { text: 'Sell 600 cups',                    reward: 4000,  unlock: ['roastery'],       p: s => s.stats.cups / 600 },
  { text: 'Build your own roastery',          reward: 5000,  unlock: ['events'],         p: s => +!!s.roastery },
  { text: 'Sell 1 500 cups',                  reward: 5000,  unlock: ['network'],        p: s => s.stats.cups / 1500 },
  { text: 'Open your second café',            reward: 8000,  unlock: ['warehouse'],      p: s => +(s.cafes.length >= 2) },
  { text: 'Build a warehouse',                reward: 6000,  p: s => +!!s.warehouse },
  { text: 'Roast something new',              reward: 3000,  p: s => +(!!s.roastery && JSON.stringify(s.roastery.blend) !== '{"parts":{"house":100},"roast":4}') },
  { text: 'Reach 80% reputation in a café',   reward: 5000,  p: s => Math.max(...s.cafes.map(c => c.rep)) / 1.17 / 0.8 },
  { text: 'Run 3 cafés',                      reward: 15000, p: s => s.cafes.length / 3 },
  { text: 'Make Big Coffee close a branch',   reward: 20000, p: s => +!!(s.rival && s.rival.closed > 0) },
  { text: 'Build the cupping lab',            reward: 6000,  p: s => +(!!s.roastery && s.roastery.equip.lab > 0) },
  { text: 'Roast a blend of 2+ origins',      reward: 6000,  p: s => s.roastery ? Object.values(s.roastery.blend.parts).filter(v => v > 0).length / 2 : 0 },
  { text: 'Sell 3 000 cups',                  reward: 10000, p: s => s.stats.cups / 3000 },
  { text: 'Serve coffee at 4★ quality',       reward: 12000, p: (s, G) => G.serveQ() / 4 },
  { text: 'Hire 5 baristas in total',         reward: 15000, p: s => s.cafes.reduce((a, c) => a + c.staff.length, 0) / 5 },
  { text: 'Serve The Homies 25 times',        reward: 20000, p: s => (s.stats.homies || 0) / 25 },
  { text: 'Run 5 cafés',                      reward: 50000, p: s => s.cafes.length / 5 },
  { text: 'Earn 500 000 Kč from sales',       reward: 25000, p: s => s.stats.earned / 500000 },
  { text: 'Reach company value 1 000 000 Kč',   reward: 30000, unlock: ['praha'],          p: (s, G) => G.companyValue() / 1000000 },
  { text: 'Open a café in Praha',             reward: 40000, p: s => +(s.city === 'praha' || !!(s.cityData && s.cityData.praha)) },
  { text: 'Roast Gesha',                      reward: 60000, p: s => +(!!s.roastery && (s.roastery.blend.parts.gesha || 0) > 0) },
  { text: 'Reach company value 3 000 000 Kč', reward: 80000, unlock: ['bratislava'],     p: (s, G) => G.companyValue() / 3000000 },
  { text: 'Open a café in Bratislava',        reward: 100000, p: s => +(s.city === 'bratislava' || !!(s.cityData && s.cityData.bratislava)) },
  { text: 'Run 12 cafés across your cities',  reward: 150000, p: s => (s.cafes.length + Object.values(s.cityData || {}).reduce((a, c) => a + c.cafes.length, 0)) / 12 },
  { text: 'Reach company value 12 000 000 Kč', reward: 300000, p: (s, G) => G.companyValue() / 12000000 },
];
const FEATURE_NAMES = { supply: 'Coffee suppliers', menu: 'Drinks menu', equipment: 'Café equipment', staff: 'Baristas', speed: 'Fast forward', daily: 'Daily tasks', roastery: 'Your own roastery', events: 'City events', network: 'More cafés', warehouse: 'Warehouse', praha: 'Praha', bratislava: 'Bratislava' };

// daily tasks (reset at local midnight). k = stat key counted since the day started
const DAILY_POOL = [
  { id: 'cups',    text: n => `Sell ${n} cups`,                 k: 'cups',       n: [150, 250, 400], reward: 2500 },
  { id: 'earn',    text: n => `Earn ${n.toLocaleString('en').replace(/,/g, ' ')} Kč`, k: 'earned', n: [8000, 15000, 30000], reward: 3000 },
  { id: 'orders',  text: n => `Receive ${n} coffee deliveries`, k: 'deliveries', n: [10, 20], reward: 2000 },
  { id: 'milk',    text: n => `Sell ${n} milk drinks`,          k: 'milk',       n: [50, 100], reward: 3000, needsMilk: true },
  { id: 'batches', text: n => `Roast ${n} batches`,             k: 'batches',    n: [15, 30], reward: 3000, needsRoastery: true },
  { id: 'sacks',   text: n => `Buy ${n} sacks of green beans`,  k: 'sacks',      n: [3, 6], reward: 2000, needsRoastery: true },
];

// random city events (only while you play)
const EVENTS = [
  { id: 'rain',     icon: '☔', name: 'Rainy afternoon',      desc: 'Hot drinks +40%, cold drinks −50%', dur: 180, demand: 1.0, drink: d => d.tags.includes('hot') ? 1.4 : d.tags.includes('cold') ? 0.5 : 1 },
  { id: 'heat',     icon: '☀️', name: 'Heatwave',             desc: 'Cold drinks ×2.5, hot drinks −30%', dur: 200, demand: 1.0, drink: d => d.tags.includes('cold') ? 2.5 : 0.7 },
  { id: 'festival', icon: '🎪', name: 'Festival in Lužánky',  desc: '+60% customers', dur: 150, demand: 1.6 },
  { id: 'students', icon: '🎓', name: 'VUT exam week',        desc: '+40% customers, cheap drinks win', dur: 200, demand: 1.4, drink: d => d.fair <= 60 ? 1.6 : 0.9 },
  { id: 'critic',   icon: '📝', name: 'A food critic visits', desc: 'Great coffee → big reputation boost', dur: 90, demand: 1.0, critic: true },
  { id: 'beansale', icon: '🌱', name: 'Importer sale',        desc: 'Green beans and supplier coffee −40%', dur: 180, demand: 1.0, beanMod: 0.6 },
  { id: 'milk',     icon: '🥛', name: 'Milk shortage',        desc: 'Milk drinks cost double to make', dur: 150, demand: 1.0, milkCost: 2 },
  // random holidays & city festivals (with something to see on the map)
  { id: 'coffeeday', icon: '☕', name: 'Coffee Day',            desc: 'Everyone wants coffee: +50% customers, coffee drinks win', dur: 180, demand: 1.5, drink: d => d.shots > 0 ? 1.3 : 0.8, fx: 'confetti' },
  { id: 'majales',   icon: '🎈', name: 'Student Majáles',       desc: 'Students party in the streets: cheap drinks ×1.8', dur: 200, demand: 1.4, drink: d => d.fair <= 60 ? 1.8 : 0.9, fx: 'balloons' },
  { id: 'fireworks', icon: '🎆', name: 'Fireworks show',        desc: 'The whole city is out tonight: +70% customers', dur: 150, demand: 1.7, fx: 'fireworks' },
  { id: 'marathon',  icon: '🏃', name: 'City marathon',         desc: 'Runners want cold drinks, offices are empty', dur: 180, demand: 1.1, drink: d => d.tags.includes('cold') ? 2 : 0.8, fx: 'confetti' },
  { id: 'museum',    icon: '🏛️', name: 'Museum Night',          desc: 'Tourists everywhere until late: fancy drinks sell', dur: 180, demand: 1.3, drink: d => d.fair >= 80 ? 1.5 : 0.9, fx: 'lanterns' },
  { id: 'bigcoffee',icon: '🐙', name: 'Big Coffee promo',     desc: 'A chain gives away free cups: −25% customers', dur: 150, demand: 0.75 },
];

return { SEGMENTS, DRINKS, SUPPLIERS, EQUIP, STAFF, ORIGINS, ROASTS, ROAST_COLORS, R_EQUIP, ROASTERY_PRICE, GOALS, FEATURE_NAMES, DAILY_POOL, EVENTS };
})();
