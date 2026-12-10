/* BEANIES — sound: procedural lo-fi music, action sounds, city ambience (Web Audio, no files) */
window.Sound = (() => {
  let ac = null, master, musicBus, sfxBus, ambBus, crackle, rainNode, rainGain, humGain;
  const st = { music: true, sfx: true, ambient: true };
  let started = false, nextTime = 0, step = 0, chordIdx = 0, timer = null, lastSfx = {};
  const BPM = 74, STEP = 60 / BPM / 2;        // eighth notes
  const N = n => 440 * Math.pow(2, (n - 69) / 12);
  // Fmaj7 · Em7 · Dm7 · Cmaj7 (two bars each), voiced warm and low
  const CHORDS = [[53, 57, 60, 64], [52, 55, 59, 62], [50, 53, 57, 60], [48, 52, 55, 59]];
  const SCALE = [65, 67, 69, 72, 74, 76, 79];

  function noiseBuffer(sec) {
    const b = ac.createBuffer(1, ac.sampleRate * sec, ac.sampleRate), d = b.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    return b;
  }
  function init() {
    if (ac) return;
    const AC = window.AudioContext || window.webkitAudioContext; if (!AC) return;
    ac = new AC();
    master = ac.createGain(); master.gain.value = 0.9; master.connect(ac.destination);
    const lp = ac.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 2200; lp.Q.value = 0.4;
    musicBus = ac.createGain(); musicBus.gain.value = st.music ? 0.32 : 0; musicBus.connect(lp); lp.connect(master);
    sfxBus = ac.createGain(); sfxBus.gain.value = st.sfx ? 0.55 : 0; sfxBus.connect(master);
    ambBus = ac.createGain(); ambBus.gain.value = st.ambient ? 0.5 : 0; ambBus.connect(master);
    // vinyl crackle
    const nb = noiseBuffer(2);
    crackle = ac.createBufferSource(); crackle.buffer = nb; crackle.loop = true;
    const hp = ac.createBiquadFilter(); hp.type = 'highpass'; hp.frequency.value = 3000;
    const cg = ac.createGain(); cg.gain.value = 0.012; crackle.connect(hp); hp.connect(cg); cg.connect(musicBus); crackle.start();
    // rain + city hum ambience
    rainNode = ac.createBufferSource(); rainNode.buffer = noiseBuffer(3); rainNode.loop = true;
    const rf = ac.createBiquadFilter(); rf.type = 'bandpass'; rf.frequency.value = 1400; rf.Q.value = 0.6;
    rainGain = ac.createGain(); rainGain.gain.value = 0; rainNode.connect(rf); rf.connect(rainGain); rainGain.connect(ambBus); rainNode.start();
    const hum = ac.createBufferSource(); hum.buffer = noiseBuffer(3); hum.loop = true;
    const hf = ac.createBiquadFilter(); hf.type = 'lowpass'; hf.frequency.value = 220;
    humGain = ac.createGain(); humGain.gain.value = 0.05; hum.connect(hf); hf.connect(humGain); humGain.connect(ambBus); hum.start();
    nextTime = ac.currentTime + 0.1;
    timer = setInterval(schedule, 90);
  }
  function env(g, t, a, peak, dec) { g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(peak, t + a); g.gain.exponentialRampToValueAtTime(0.0001, t + a + dec); }
  function keys(note, t, dur, vol) {      // soft electric piano
    const o1 = ac.createOscillator(), o2 = ac.createOscillator(), g = ac.createGain();
    o1.type = 'triangle'; o2.type = 'sine'; o1.frequency.value = N(note); o2.frequency.value = N(note) * 2.001;
    const g2 = ac.createGain(); g2.gain.value = 0.25;
    o1.connect(g); o2.connect(g2); g2.connect(g); g.connect(musicBus);
    env(g, t, 0.015, vol, dur); o1.start(t); o2.start(t); o1.stop(t + dur + 0.1); o2.stop(t + dur + 0.1);
  }
  function bass(note, t) { const o = ac.createOscillator(), g = ac.createGain(); o.type = 'sine'; o.frequency.value = N(note - 12); o.connect(g); g.connect(musicBus); env(g, t, 0.01, 0.5, 0.6); o.start(t); o.stop(t + 0.8); }
  function kick(t) { const o = ac.createOscillator(), g = ac.createGain(); o.frequency.setValueAtTime(110, t); o.frequency.exponentialRampToValueAtTime(42, t + 0.18); o.connect(g); g.connect(musicBus); env(g, t, 0.005, 0.7, 0.22); o.start(t); o.stop(t + 0.3); }
  function noiseHit(t, freq, type, vol, dec, bus) {
    const s = ac.createBufferSource(); s.buffer = noiseBuffer(0.4);
    const f = ac.createBiquadFilter(); f.type = type; f.frequency.value = freq;
    const g = ac.createGain(); s.connect(f); f.connect(g); g.connect(bus || musicBus); env(g, t, 0.003, vol, dec); s.start(t); s.stop(t + dec + 0.05);
  }
  function schedule() {
    if (!ac) return;
    while (nextTime < ac.currentTime + 0.35) {
      const t = nextTime + (step % 2 ? STEP * 0.12 : 0);   // swing
      const beat = step % 16, chord = CHORDS[chordIdx];
      if (st.music) {
        if (beat === 0) chord.forEach((n, i) => keys(n, t + i * 0.012, STEP * 7, 0.08));
        if (beat === 8) chord.forEach((n, i) => keys(n + (i === 3 ? 2 : 0), t + i * 0.012, STEP * 6, 0.06));
        if (beat === 0 || beat === 10) bass(chord[0], t);
        if (beat === 0 || beat === 6 || beat === 9) kick(t);
        if (beat === 4 || beat === 12) noiseHit(t, 1800, 'bandpass', 0.18, 0.14);
        noiseHit(t, 7000, 'highpass', beat % 2 ? 0.025 : 0.045, 0.04);
        if (Math.random() < 0.18 && beat % 2 === 0) keys(SCALE[Math.floor(Math.random() * SCALE.length)], t, STEP * 3, 0.045);
      }
      step++; if (step % 16 === 0) chordIdx = (chordIdx + 1) % CHORDS.length;
      nextTime += STEP;
    }
  }
  function blip(freq, t, dur, vol, type) { const o = ac.createOscillator(), g = ac.createGain(); o.type = type || 'sine'; o.frequency.value = freq; o.connect(g); g.connect(sfxBus); env(g, t, 0.005, vol, dur); o.start(t); o.stop(t + dur + 0.05); }
  function sfx(name) {
    if (!ac || !st.sfx) return;
    const now = performance.now(), gap = { sale: 260, click: 60, roast: 800, tram: 6000, boom: 300 }[name] || 120;
    if (now - (lastSfx[name] || 0) < gap) return; lastSfx[name] = now;
    const t = ac.currentTime;
    switch (name) {
      case 'sale': blip(1568, t, 0.12, 0.12); blip(2093, t + 0.06, 0.18, 0.1); break;                // ka-ching
      case 'tip': blip(1318, t, 0.1, 0.12); blip(1760, t + 0.07, 0.1, 0.12); blip(2637, t + 0.14, 0.3, 0.12); break;
      case 'click': blip(900, t, 0.04, 0.06, 'triangle'); break;
      case 'buy': blip(660, t, 0.08, 0.12, 'triangle'); blip(990, t + 0.07, 0.14, 0.12, 'triangle'); break;
      case 'success': [523, 659, 784, 1046].forEach((f, i) => blip(f, t + i * 0.09, 0.25, 0.11, 'triangle')); break;
      case 'warn': blip(220, t, 0.18, 0.12, 'square'); blip(180, t + 0.16, 0.22, 0.1, 'square'); break;
      case 'roast': noiseHit(t, 2500, 'bandpass', 0.08, 0.3, sfxBus); noiseHit(t + 0.12, 3200, 'bandpass', 0.06, 0.2, sfxBus); break;
      case 'tram': if (st.ambient) { blip(1175, t, 0.25, 0.07); blip(1175, t + 0.3, 0.3, 0.07); } break;
      case 'boom': noiseHit(t, 400, 'lowpass', 0.25, 0.6, sfxBus); break;
    }
  }
  function setWeather(kind) {
    if (!ac) return;
    const r = kind === 'rain' ? 0.12 : kind === 'storm' ? 0.2 : 0;
    rainGain.gain.setTargetAtTime(r, ac.currentTime, 1.5);
  }
  function set(opts) {
    Object.assign(st, opts);
    if (!ac) return;
    musicBus.gain.setTargetAtTime(st.music ? 0.32 : 0, ac.currentTime, 0.3);
    sfxBus.gain.setTargetAtTime(st.sfx ? 0.55 : 0, ac.currentTime, 0.1);
    ambBus.gain.setTargetAtTime(st.ambient ? 0.5 : 0, ac.currentTime, 0.3);
  }
  // browsers only allow audio after the first tap
  const unlock = () => { init(); if (ac && ac.state === 'suspended') ac.resume(); started = true; };
  addEventListener('pointerdown', unlock, { passive: true });
  document.addEventListener('visibilitychange', () => { if (!ac) return; if (document.hidden) ac.suspend(); else ac.resume(); });
  return { sfx, set, setWeather, get started() { return started; } };
})();
