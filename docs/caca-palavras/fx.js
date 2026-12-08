// Efeitos visuais: confete, fogos de artifício e faíscas num canvas de tela cheia.
const FX = (() => {
  const cv = document.getElementById('fx');
  const c = cv.getContext('2d');
  const CORES = ['#ff4fa3', '#29d8ff', '#ffd23f', '#3ff28d', '#ff8a3d', '#8b5cff', '#ffffff'];
  let ps = [], foguetes = [], rodando = false, dpr = 1, W = 0, H = 0;
  const reduzido = matchMedia('(prefers-reduced-motion: reduce)').matches;

  function ajustar() {
    dpr = Math.min(2, window.devicePixelRatio || 1);
    W = innerWidth; H = innerHeight;
    cv.width = W * dpr; cv.height = H * dpr;
    c.setTransform(dpr, 0, 0, dpr, 0, 0);
  }
  addEventListener('resize', ajustar);
  ajustar();

  const r = (a, b) => a + Math.random() * (b - a);
  const cor = () => CORES[(Math.random() * CORES.length) | 0];

  function confete(x, y, n = 80, forca = 9, ang = -Math.PI / 2, abertura = Math.PI * 0.9) {
    if (reduzido) n = Math.min(n, 15);
    for (let i = 0; i < n; i++) {
      const a = ang + r(-abertura / 2, abertura / 2);
      const v = r(forca * 0.4, forca);
      ps.push({ t: 'conf', x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v, g: 0.22, arrasto: 0.985, w: r(6, 11), h: r(9, 16), rot: r(0, 6.28), vr: r(-0.25, 0.25), cor: cor(), vida: r(110, 180), forma: Math.random() < 0.3 ? 'c' : 'r' });
    }
    iniciar();
  }

  function chuva(n = 160) {
    for (let i = 0; i < n; i++) {
      ps.push({ t: 'conf', x: r(0, W), y: r(-H * 0.6, -10), vx: r(-1.5, 1.5), vy: r(1, 4), g: 0.06, arrasto: 0.995, w: r(6, 11), h: r(9, 16), rot: r(0, 6.28), vr: r(-0.2, 0.2), cor: cor(), vida: r(220, 320), forma: Math.random() < 0.3 ? 'c' : 'r' });
    }
    iniciar();
  }

  function explosao(x, y, corBase, n = 70) {
    if (reduzido) n = 20;
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2 + r(-0.05, 0.05);
      const v = r(2, 6.5);
      ps.push({ t: 'faisca', x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v, g: 0.05, arrasto: 0.97, cor: Math.random() < 0.25 ? '#fff' : corBase, vida: r(55, 85), tam: r(1.6, 3), px: x, py: y });
    }
    iniciar();
  }

  function fogos(qtd = 5, intervalo = 260) {
    for (let i = 0; i < qtd; i++) {
      setTimeout(() => {
        foguetes.push({ x: r(W * 0.15, W * 0.85), y: H + 10, vy: r(-13, -10), vx: r(-1.2, 1.2), alvo: r(H * 0.15, H * 0.45), cor: cor() });
        iniciar();
      }, i * intervalo);
    }
  }

  function brilhos(x, y, n = 14, corB = '#ffd23f') {
    for (let i = 0; i < n; i++) {
      const a = r(0, Math.PI * 2), v = r(1, 4);
      ps.push({ t: 'faisca', x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v - 1, g: 0.08, arrasto: 0.95, cor: Math.random() < 0.5 ? '#fff' : corB, vida: r(25, 45), tam: r(1.5, 2.8), px: x, py: y });
    }
    iniciar();
  }

  function iniciar() { if (!rodando) { rodando = true; requestAnimationFrame(quadro); } }

  function quadro() {
    c.clearRect(0, 0, W, H);
    for (let i = foguetes.length - 1; i >= 0; i--) {
      const f = foguetes[i];
      f.x += f.vx; f.y += f.vy; f.vy += 0.12;
      c.fillStyle = '#fff';
      c.beginPath(); c.arc(f.x, f.y, 2.5, 0, 6.28); c.fill();
      ps.push({ t: 'faisca', x: f.x, y: f.y, vx: r(-0.4, 0.4), vy: r(0.5, 1.5), g: 0.02, arrasto: 0.95, cor: '#ffd9a0', vida: 18, tam: 1.6, px: f.x, py: f.y });
      if (f.y <= f.alvo || f.vy >= 0) {
        explosao(f.x, f.y, f.cor, 80);
        if (Math.random() < 0.6) Som.tocar('fogos');
        foguetes.splice(i, 1);
      }
    }
    c.globalCompositeOperation = 'source-over';
    for (let i = ps.length - 1; i >= 0; i--) {
      const p = ps[i];
      p.vx *= p.arrasto; p.vy = p.vy * p.arrasto + p.g;
      p.px = p.x; p.py = p.y;
      p.x += p.vx; p.y += p.vy; p.vida--;
      if (p.vida <= 0 || p.y > H + 40) { ps.splice(i, 1); continue; }
      const alfa = Math.min(1, p.vida / 30);
      c.globalAlpha = alfa;
      if (p.t === 'conf') {
        p.rot += p.vr;
        c.save(); c.translate(p.x, p.y); c.rotate(p.rot);
        c.fillStyle = p.cor;
        const esc = Math.abs(Math.cos(p.rot * 2));
        if (p.forma === 'c') { c.beginPath(); c.arc(0, 0, p.w * 0.45, 0, 6.28); c.fill(); }
        else c.fillRect(-p.w / 2, (-p.h / 2) * esc, p.w, p.h * esc);
        c.restore();
      } else {
        c.strokeStyle = p.cor; c.lineWidth = p.tam; c.lineCap = 'round';
        c.beginPath(); c.moveTo(p.px - p.vx * 1.5, p.py - p.vy * 1.5); c.lineTo(p.x, p.y); c.stroke();
      }
    }
    c.globalAlpha = 1;
    if (ps.length || foguetes.length) requestAnimationFrame(quadro);
    else { rodando = false; c.clearRect(0, 0, W, H); }
  }

  function flash() {
    const f = document.getElementById('flash');
    f.classList.remove('on'); void f.offsetWidth; f.classList.add('on');
  }

  return { confete, chuva, explosao, fogos, brilhos, flash };
})();
