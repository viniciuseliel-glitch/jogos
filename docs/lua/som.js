// Som ambiente da Lua ao Vivo, todo sintetizado (sem arquivos): trilha espacial suave, rádio da base com bipes,
// motor do robô seguido e os eventos (foguete, meteoro, terremoto, tempestade, marcos). Começa desligado.
let ctx = null, mestre = null, eco = null, ligado = false, padT = null, radioT = null, motor = null;

function criar() {
  ctx = new (window.AudioContext || window.webkitAudioContext)();
  mestre = ctx.createGain(); mestre.gain.value = 0;
  const comp = ctx.createDynamicsCompressor(); comp.threshold.value = -18; comp.ratio.value = 3;
  mestre.connect(comp).connect(ctx.destination);
  // eco longo (reverberação gerada)
  eco = ctx.createConvolver();
  const n = ctx.sampleRate * 3.2, b = ctx.createBuffer(2, n, ctx.sampleRate);
  for (let c = 0; c < 2; c++) { const d = b.getChannelData(c); for (let i = 0; i < n; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / n, 2.6); }
  eco.buffer = b;
  const ret = ctx.createGain(); ret.gain.value = 0.55; eco.connect(ret).connect(mestre);
  // motor (ruído filtrado + serra baixa), volume conforme a velocidade do robô
  const ruido = ctx.createBufferSource(); ruido.buffer = bufRuido(2); ruido.loop = true;
  const bp = ctx.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = 420; bp.Q.value = 1.2;
  const serra = ctx.createOscillator(); serra.type = 'sawtooth'; serra.frequency.value = 55;
  const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 320;
  const g = ctx.createGain(); g.gain.value = 0;
  ruido.connect(bp).connect(g); serra.connect(lp).connect(g); g.connect(mestre);
  ruido.start(); serra.start();
  motor = { g, serra, bp };
}
function bufRuido(seg) { const n = ctx.sampleRate * seg, b = ctx.createBuffer(1, n, ctx.sampleRate), d = b.getChannelData(0); for (let i = 0; i < n; i++) d[i] = Math.random() * 2 - 1; return b; }

// acordes lentos e suaves (pad), trocando a cada ~14 s
const ACORDES = [[110, 164.8, 220, 277.2], [98, 146.8, 196, 246.9], [87.3, 130.8, 174.6, 220], [103.8, 155.6, 207.7, 261.6]];
let ac = 0;
function pad() {
  if (!ligado) return;
  const t = ctx.currentTime, notas = ACORDES[ac++ % ACORDES.length];
  for (const f of notas) for (const det of [-4, 4]) {
    const o = ctx.createOscillator(); o.type = 'triangle'; o.frequency.value = f; o.detune.value = det;
    const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.setValueAtTime(380, t); lp.frequency.linearRampToValueAtTime(900, t + 7); lp.frequency.linearRampToValueAtTime(350, t + 16);
    const g = ctx.createGain(); g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(0.018, t + 5); g.gain.linearRampToValueAtTime(0.014, t + 12); g.gain.linearRampToValueAtTime(0, t + 18);
    o.connect(lp).connect(g); g.connect(eco); g.connect(mestre);
    o.start(t); o.stop(t + 18.5);
  }
  padT = setTimeout(pad, 14000);
}
// rádio da base: bipe de Quindar (como na Apollo) e chiado de conversa
function radio() {
  if (!ligado) return;
  bipe(2525, 0.25, 0.05);
  const t = ctx.currentTime + 0.3, dur = 1.2 + Math.random() * 1.6;
  const s = ctx.createBufferSource(); s.buffer = bufRuido(3);
  const bp = ctx.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = 1400; bp.Q.value = 2.5;
  const g = ctx.createGain(); g.gain.setValueAtTime(0, t);
  for (let k = 0; k < dur * 7; k++) g.gain.setValueAtTime(Math.random() < 0.6 ? 0.025 + Math.random() * 0.02 : 0.004, t + k / 7);
  g.gain.setValueAtTime(0, t + dur);
  s.connect(bp).connect(g).connect(mestre); s.start(t); s.stop(t + dur + 0.1);
  setTimeout(() => ligado && bipe(2475, 0.25, 0.04), (dur + 0.4) * 1000);
  radioT = setTimeout(radio, 30000 + Math.random() * 60000);
}
function bipe(f, dur, vol, quando = 0) {
  const t = ctx.currentTime + quando, o = ctx.createOscillator(); o.type = 'sine'; o.frequency.value = f;
  const g = ctx.createGain(); g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(vol, t + 0.01); g.gain.setValueAtTime(vol, t + dur - 0.02); g.gain.linearRampToValueAtTime(0, t + dur);
  o.connect(g).connect(mestre); g.connect(eco); o.start(t); o.stop(t + dur + 0.05);
}
function estrondo(dur, vol, freq = 90, quando = 0) {
  const t = ctx.currentTime + quando, s = ctx.createBufferSource(); s.buffer = bufRuido(dur + 0.5);
  const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.setValueAtTime(freq * 3, t); lp.frequency.exponentialRampToValueAtTime(freq * 0.6, t + dur);
  const g = ctx.createGain(); g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(vol, t + Math.min(0.4, dur * 0.1)); g.gain.exponentialRampToValueAtTime(0.0008, t + dur);
  s.connect(lp).connect(g).connect(mestre); g.connect(eco); s.start(t); s.stop(t + dur + 0.3);
}

export const Som = {
  get ligado() { return ligado; },
  ligar() {
    if (!ctx) criar();
    ctx.resume?.();
    ligado = true;
    mestre.gain.cancelScheduledValues(ctx.currentTime); mestre.gain.linearRampToValueAtTime(0.9, ctx.currentTime + 1.5);
    clearTimeout(padT); clearTimeout(radioT); pad(); radioT = setTimeout(radio, 6000);
  },
  desligar() {
    ligado = false; clearTimeout(padT); clearTimeout(radioT);
    if (ctx) { mestre.gain.cancelScheduledValues(ctx.currentTime); mestre.gain.linearRampToValueAtTime(0, ctx.currentTime + 0.4); }
  },
  // velocidade do robô seguido (m/s) e quão perto a câmera está (0..1)
  motor(vel, perto) {
    if (!ligado || !motor) return;
    const v = Math.min(1, vel / 3) * perto;
    motor.g.gain.setTargetAtTime(v * 0.05, ctx.currentTime, 0.2);
    motor.serra.frequency.setTargetAtTime(45 + v * 50, ctx.currentTime, 0.3);
    motor.bp.frequency.setTargetAtTime(300 + v * 500, ctx.currentTime, 0.3);
  },
  evento(tipo) {
    if (!ligado) return;
    switch (tipo) {
      case 'lancamento': estrondo(9, 0.5, 70); estrondo(4, 0.25, 220, 0.3); break;
      case 'impacto': estrondo(3.5, 0.6, 60); bipe(880, 0.12, 0.03, 0.6); break;
      case 'meteoro': estrondo(1.6, 0.3, 120); break;
      case 'tremor': estrondo(4, 0.55, 35); break;
      case 'tempestade': for (let k = 0; k < 6; k++) bipe(1800 + Math.random() * 900, 0.05, 0.02, k * 0.13); estrondo(2, 0.12, 2000); break;
      case 'marco': case 'missao': [523.3, 659.3, 784, 1046.5].forEach((f, k) => bipe(f, 0.35, 0.045, k * 0.12)); break;
      case 'batismo': [784, 988, 1175].forEach((f, k) => bipe(f, 0.22, 0.04, k * 0.1)); break;
      case 'impulso': [392, 523.3, 659.3, 784, 1046.5].forEach((f, k) => bipe(f, 0.3, 0.04, k * 0.07)); estrondo(2.5, 0.15, 400); break;
      case 'descoberta': [659.3, 830.6, 987.8, 1318.5].forEach((f, k) => bipe(f, 0.3, 0.04, k * 0.1)); break;
      case 'aviso': bipe(1046.5, 0.12, 0.03); break;
    }
  },
};
