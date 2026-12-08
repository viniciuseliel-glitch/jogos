// Sons sintetizados na hora (Web Audio) — nenhum arquivo de áudio para baixar.
const Som = (() => {
  let ctx = null, mestre, sfx, musGanho, ruidoBuf;
  let efeitosOn = lerPref('ps_som', true);
  let musicaOn = lerPref('ps_musica', true);
  let musicaTimer = null, passo = 0, proxNota = 0;

  function lerPref(k, padrao) { try { const v = localStorage.getItem(k); return v == null ? padrao : v === '1'; } catch { return padrao; } }
  function salvarPref(k, v) { try { localStorage.setItem(k, v ? '1' : '0'); } catch {} }

  function iniciar() {
    if (ctx) { if (ctx.state === 'suspended') ctx.resume(); return; }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    ctx = new AC();
    mestre = ctx.createDynamicsCompressor();
    mestre.connect(ctx.destination);
    sfx = ctx.createGain(); sfx.gain.value = efeitosOn ? 0.9 : 0; sfx.connect(mestre);
    musGanho = ctx.createGain(); musGanho.gain.value = musicaOn ? 0.16 : 0; musGanho.connect(mestre);
    ruidoBuf = ctx.createBuffer(1, ctx.sampleRate * 0.5, ctx.sampleRate);
    const d = ruidoBuf.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    if (musicaOn) tocarMusica();
  }

  function tom(freq, quando = 0, dur = 0.15, tipo = 'sine', vol = 0.25, freqFim = null, destino = sfx) {
    if (!ctx) return;
    const t = ctx.currentTime + quando;
    const o = ctx.createOscillator();
    const g = ctx.createGain();
    o.type = tipo;
    o.frequency.setValueAtTime(freq, t);
    if (freqFim) o.frequency.exponentialRampToValueAtTime(freqFim, t + dur);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(vol, t + 0.012);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g); g.connect(destino);
    o.start(t); o.stop(t + dur + 0.05);
  }

  function ruido(quando = 0, dur = 0.2, vol = 0.2, filtroHz = 3000, tipo = 'highpass', destino = sfx) {
    if (!ctx) return;
    const t = ctx.currentTime + quando;
    const s = ctx.createBufferSource(); s.buffer = ruidoBuf;
    const f = ctx.createBiquadFilter(); f.type = tipo; f.frequency.value = filtroHz;
    const g = ctx.createGain();
    g.gain.setValueAtTime(vol, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    s.connect(f); f.connect(g); g.connect(destino);
    s.start(t); s.stop(t + dur + 0.05);
  }

  const notas = (base, semis) => semis.map((s) => base * Math.pow(2, s / 12));

  const efeitos = {
    clique() { tom(660, 0, 0.06, 'triangle', 0.15); },
    pop() { tom(420, 0, 0.12, 'sine', 0.3, 900); },
    entrar() { notas(523.25, [0, 4, 7, 12]).forEach((f, i) => tom(f, i * 0.07, 0.18, 'triangle', 0.22)); },
    rodada() {
      ruido(0, 0.45, 0.12, 800, 'bandpass');
      notas(392, [0, 5, 9, 12]).forEach((f, i) => tom(f, 0.1 + i * 0.06, 0.2, 'square', 0.07));
    },
    contagem(n) { tom(n > 0 ? 587 : 1175, 0, n > 0 ? 0.18 : 0.45, 'square', 0.12); },
    dica() {
      tom(1318, 0, 0.12, 'sine', 0.22); tom(1760, 0.07, 0.25, 'sine', 0.2);
      ruido(0, 0.25, 0.05, 6000);
    },
    tique(urgente) { tom(urgente ? 1400 : 1000, 0, 0.04, 'square', urgente ? 0.1 : 0.06); },
    erro() { tom(190, 0, 0.18, 'sawtooth', 0.12, 120); },
    chuteOutro() { tom(520 + Math.random() * 120, 0, 0.07, 'triangle', 0.08); },
    quase() { tom(659, 0, 0.12, 'square', 0.12); tom(784, 0.1, 0.12, 'square', 0.12); tom(740, 0.2, 0.25, 'square', 0.1); },
    acerto() {
      const seq = notas(523.25, [0, 4, 7, 12, 16, 19, 24]);
      seq.forEach((f, i) => tom(f, i * 0.065, 0.3, 'square', 0.1));
      notas(523.25, [12, 16, 19]).forEach((f) => tom(f, 0.5, 0.9, 'triangle', 0.16));
      tom(130.8, 0.5, 0.8, 'sawtooth', 0.12);
      for (let i = 0; i < 8; i++) tom(2000 + Math.random() * 2500, 0.5 + i * 0.06, 0.12, 'sine', 0.06);
      ruido(0.5, 0.6, 0.12, 5000);
    },
    outroAcertou() { tom(1046, 0, 0.18, 'sine', 0.2); tom(1568, 0.09, 0.3, 'sine', 0.18); },
    fimSemAcerto() { notas(392, [0, -2, -5, -9]).forEach((f, i) => tom(f, i * 0.14, 0.3, 'triangle', 0.16)); },
    fim() { notas(523.25, [7, 4, 0]).forEach((f, i) => tom(f, i * 0.11, 0.25, 'triangle', 0.15)); },
    podio() {
      const m = [[0, 0.15], [4, 0.15], [7, 0.15], [12, 0.45], [7, 0.15], [12, 0.8]];
      let t = 0;
      m.forEach(([s, d]) => { tom(392 * Math.pow(2, s / 12), t, d + 0.1, 'square', 0.11); tom(196 * Math.pow(2, s / 12), t, d + 0.1, 'triangle', 0.12); t += d; });
      for (let i = 0; i < 6; i++) ruido(0.6 + i * 0.25, 0.3, 0.08, 1500, 'bandpass');
    },
    fogos() { ruido(0, 0.5, 0.18, 400, 'lowpass'); ruido(0.02, 0.35, 0.07, 4000); },
    reacao() { tom(880 + Math.random() * 400, 0, 0.09, 'sine', 0.12, 1600); },
    sair() { tom(500, 0, 0.15, 'sine', 0.12, 250); },
    // caça-palavras: cada letra a mais na seleção sobe um tom
    letra(n) { tom(440 * Math.pow(2, Math.min(n, 14) / 12), 0, 0.06, 'triangle', 0.09); },
    achei(combo = 0) {
      const b = 523.25 * Math.pow(2, Math.min(combo, 4) * 2 / 12);
      notas(b, [0, 4, 7, 12]).forEach((f, i) => tom(f, i * 0.055, 0.22, 'square', 0.09));
      tom(b * 2, 0.24, 0.5, 'triangle', 0.14);
      for (let i = 0; i < 4; i++) tom(2200 + Math.random() * 2200, 0.22 + i * 0.05, 0.1, 'sine', 0.05);
    },
    tarde() { tom(330, 0, 0.12, 'triangle', 0.14); tom(262, 0.12, 0.25, 'triangle', 0.14); },
  };

  // Música de fundo: arpejo animado em loop, gerado por agendamento
  const ACORDES = [[0, 4, 7], [-3, 0, 4], [-7, -3, 0], [-5, -1, 2]]; // C Am F G
  const BPM = 116;
  function tocarMusica() {
    if (!ctx || musicaTimer) return;
    proxNota = ctx.currentTime + 0.1;
    musicaTimer = setInterval(agendar, 60);
  }
  function pararMusica() { clearInterval(musicaTimer); musicaTimer = null; }
  function agendar() {
    const semi = 60 / BPM / 2;
    while (proxNota < ctx.currentTime + 0.25) {
      const compasso = Math.floor(passo / 8) % 4;
      const ac = ACORDES[compasso];
      const p = passo % 8;
      const base = 523.25;
      const padrao = [0, 1, 2, 1, 0, 2, 1, 2];
      const oit = p >= 4 ? 12 : 0;
      tom(base * Math.pow(2, (ac[padrao[p]] + oit) / 12), proxNota - ctx.currentTime, semi * 0.9, 'triangle', 0.09, null, musGanho);
      if (p % 4 === 0) tom(130.81 * Math.pow(2, ac[0] / 12), proxNota - ctx.currentTime, semi * 3.5, 'sine', 0.22, null, musGanho);
      if (p % 2 === 1) ruido(proxNota - ctx.currentTime, 0.04, 0.035, 8000, 'highpass', musGanho);
      if (p === 4) ruido(proxNota - ctx.currentTime, 0.1, 0.06, 1800, 'bandpass', musGanho);
      proxNota += semi;
      passo++;
    }
  }

  return {
    iniciar,
    tocar(nome, ...a) { if (efeitosOn && ctx && efeitos[nome]) try { efeitos[nome](...a); } catch {} },
    get efeitos() { return efeitosOn; },
    get musica() { return musicaOn; },
    alternarEfeitos() {
      efeitosOn = !efeitosOn; salvarPref('ps_som', efeitosOn);
      if (sfx) sfx.gain.setTargetAtTime(efeitosOn ? 0.9 : 0, ctx.currentTime, 0.05);
      return efeitosOn;
    },
    alternarMusica() {
      musicaOn = !musicaOn; salvarPref('ps_musica', musicaOn);
      if (ctx) {
        musGanho.gain.setTargetAtTime(musicaOn ? 0.16 : 0, ctx.currentTime, 0.1);
        if (musicaOn) tocarMusica(); else setTimeout(() => { if (!musicaOn) pararMusica(); }, 400);
      }
      return musicaOn;
    },
    abafarMusica(on) { if (ctx && musicaOn) musGanho.gain.setTargetAtTime(on ? 0.05 : 0.16, ctx.currentTime, 0.2); },
  };
})();

// Voz: lê em voz alta os chutes (síntese de fala do próprio aparelho, pt-BR)
const Voz = (() => {
  const ss = window.speechSynthesis;
  let on = (() => { try { const v = localStorage.getItem('ps_voz'); return v == null ? true : v === '1'; } catch { return true; } })();
  let voz = null;
  function escolher() {
    if (!ss) return;
    const vs = ss.getVoices();
    const pt = vs.filter((v) => /^pt[-_]BR/i.test(v.lang));
    voz = pt.find((v) => /google|francisca|thalita|luciana|natural/i.test(v.name)) || pt[0] || vs.find((v) => /^pt/i.test(v.lang)) || null;
  }
  if (ss) { escolher(); ss.addEventListener?.('voiceschanged', escolher); }
  function falar(texto, { rapido = false, prioridade = false } = {}) {
    if (!ss || !on || !texto) return;
    if (prioridade) ss.cancel();
    // não deixa acumular fila quando muita gente chuta ao mesmo tempo
    else if (ss.pending) return;
    const u = new SpeechSynthesisUtterance(texto);
    u.lang = 'pt-BR'; if (voz) u.voice = voz;
    u.rate = rapido ? 1.15 : 1.05; u.pitch = 1.05; u.volume = 1;
    u.onstart = () => Som.abafarMusica(true);
    u.onend = u.onerror = () => { if (!ss.speaking && !ss.pending) Som.abafarMusica(false); };
    ss.speak(u);
  }
  return {
    disponivel: !!ss,
    get ligada() { return on; },
    // no iOS a fala só funciona depois de um toque: chamar no clique de "Jogar"
    destravar() { if (ss) { try { const u = new SpeechSynthesisUtterance(' '); u.volume = 0; ss.speak(u); } catch {} } },
    alternar() { on = !on; try { localStorage.setItem('ps_voz', on ? '1' : '0'); } catch {} if (!on && ss) ss.cancel(); return on; },
    falar,
  };
})();
