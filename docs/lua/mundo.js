// Mundo lunar compartilhado entre o servidor (simulação) e o site (desenho 3D).
// O mundo é infinito: é dividido em regiões de 512 m, e cada região sai de uma semente (crateras, depósitos
// de minerais e pedras). Servidor e site geram exatamente o mesmo mundo, então o servidor só manda o que muda.
// ATENÇÃO: este arquivo existe em server/jogos/lua/mundo.js e em docs/lua/mundo.js — os dois têm de ser iguais
// (o teste confere).

export const REG = 512;            // lado de uma região
export const CEL_EXPL = 16;        // célula do mapa de exploração
export const N_EXPL = REG / CEL_EXPL; // células por lado da região (32)
const SUB = 64, NSUB = REG / SUB;  // baldes para achar crateras rápido

export function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
export function hash(...n) {
  let h = 2166136261 >>> 0;
  for (const v of n) { h ^= (v | 0) + 0x9e3779b9 + (h << 6) + (h >>> 2); h = Math.imul(h, 16777619) >>> 0; }
  return h >>> 0;
}

const suave = (t) => t * t * (3 - 2 * t);
export const smoothstep = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));

function criarRuido(seed) {
  const r = rng(seed);
  const perm = new Uint16Array(512);
  const val = new Float32Array(256);
  const p = [...Array(256).keys()];
  for (let i = 255; i > 0; i--) { const j = Math.floor(r() * (i + 1)); [p[i], p[j]] = [p[j], p[i]]; }
  for (let i = 0; i < 512; i++) perm[i] = p[i & 255];
  for (let i = 0; i < 256; i++) val[i] = r() * 2 - 1;
  const v = (ix, iz) => val[perm[(perm[ix & 255] + iz) & 511] & 255];
  return (x, z) => {
    const ix = Math.floor(x), iz = Math.floor(z);
    const fx = suave(x - ix), fz = suave(z - iz);
    const a = v(ix, iz), b = v(ix + 1, iz), c = v(ix, iz + 1), d = v(ix + 1, iz + 1);
    return a + (b - a) * fx + (c - a) * fz + (a - b - c + d) * fx * fz;
  };
}

// Tipos de depósito (minerais reais da Lua). A cor é a do afloramento desenhado no site.
export const DEPOSITOS = {
  ilmenita:   { nome: 'Ilmenita', cor: '#232224', brilho: 0.6 },
  anortosito: { nome: 'Anortosito', cor: '#e4e1da', brilho: 0.1 },
  gelo:       { nome: 'Gelo de água', cor: '#d8ecff', brilho: 0.9 },
  kreep:      { nome: 'KREEP', cor: '#7b5238', brilho: 0.15 },
  he3:        { nome: 'Hélio-3', cor: '#8f8a84', brilho: 0.05 },
  ferro:      { nome: 'Ferro meteorítico', cor: '#5b4a3e', brilho: 0.8 },
  olivina:    { nome: 'Olivina', cor: '#6c7a34', brilho: 0.35 },
  vidro:      { nome: 'Vidro vulcânico', cor: '#c8692a', brilho: 0.5 },
  armalcolita:{ nome: 'Armalcolita', cor: '#3a3846', brilho: 0.55 },
  troilita:   { nome: 'Troilita', cor: '#a08a52', brilho: 0.85 },
  apatita:    { nome: 'Apatita', cor: '#7fb7a6', brilho: 0.45 },
  espinelio:  { nome: 'Espinélio', cor: '#d98aa4', brilho: 0.6 },
  piroxferroita: { nome: 'Piroxferroíta', cor: '#c9b05a', brilho: 0.5 },
  zircao:     { nome: 'Zircão', cor: '#c44b3a', brilho: 0.8 },
  tranquilitita: { nome: 'Tranquilitita', cor: '#8a3d2a', brilho: 0.6 },
  changesita: { nome: 'Changesita', cor: '#e9e4c8', brilho: 0.7 },
  rochaTerra: { nome: 'Rocha da Terra', cor: '#b5a7a0', brilho: 0.3 },
};

export function criarMundo(seed) {
  const impactos = [];
  const colinas = criarRuido(seed + 1);
  const detalhe = criarRuido(seed + 2);
  const mareN = criarRuido(seed + 3);
  const mare = (x, z) => mareN(x / 520 + 11.3, z / 520 - 4.1) * 0.8 + mareN(x / 210, z / 210) * 0.25;
  const baseLivre = (x, z, folga) => Math.hypot(x, z) > folga;

  // ---------- crateras de cada região ----------
  const cacheCrat = new Map();
  function crateras(ri, rj) {
    const k = ri + ',' + rj;
    let l = cacheCrat.get(k);
    if (l) return l;
    l = [];
    const r = rng(hash(seed, ri, rj, 1));
    const x0 = ri * REG, z0 = rj * REG;
    const poe = (n, rMin, rMax, expo) => {
      for (let q = 0; q < n; q++) {
        const rr = rMin + (rMax - rMin) * Math.pow(r(), expo);
        const x = x0 + r() * REG, z = z0 + r() * REG;
        const idade = 0.45 + r() * 0.55;
        if (!baseLivre(x, z, rr * 1.7 + 85)) continue;
        l.push({ x, z, r: rr, prof: rr * 0.34 * idade, borda: rr * 0.075 * idade, idade });
      }
    };
    poe(1 + (r() < 0.45 ? 1 : 0), 42, 115, 1.2);
    poe(7 + Math.floor(r() * 4), 15, 42, 1.6);
    poe(22 + Math.floor(r() * 10), 6, 15, 1.4);
    for (const im of impactos) if (Math.floor(im.x / REG) === ri && Math.floor(im.z / REG) === rj) l.push(im.c);
    cacheCrat.set(k, l);
    return l;
  }

  // ---------- regiões (baldes de crateras + depósitos) ----------
  const cacheReg = new Map();
  const startR = rng(hash(seed, 777));
  // depósitos garantidos perto da base, para a colônia conseguir começar
  const iniciais = [];
  {
    const tipos = ['ilmenita', 'ilmenita', 'anortosito', 'anortosito', 'ferro'];
    for (const t of tipos) {
      for (let tent = 0; tent < 400; tent++) {
        const a = startR() * Math.PI * 2, d = (t === 'ferro' ? 160 : 110) + startR() * 120;
        const x = Math.cos(a) * d, z = Math.sin(a) * d;
        const m = mare(x, z);
        if (tent < 300 && ((t === 'ilmenita' && m < 0.05) || (t === 'anortosito' && m > 0.05))) continue;
        if (iniciais.some((p) => Math.hypot(p.x - x, p.z - z) < 70)) continue;
        iniciais.push({ tipo: t, x: Math.round(x * 10) / 10, z: Math.round(z * 10) / 10, qtd: Math.round(500 + startR() * 300) });
        break;
      }
    }
  }

  function regiao(ri, rj) {
    const k = ri + ',' + rj;
    let R = cacheReg.get(k);
    if (R) return R;
    R = { ri, rj, baldes: Array.from({ length: NSUB * NSUB }, () => []), deps: [] };
    cacheReg.set(k, R);
    const x0 = ri * REG, z0 = rj * REG;
    for (let di = -1; di <= 1; di++) for (let dj = -1; dj <= 1; dj++) {
      for (const c of crateras(ri + di, rj + dj)) {
        const alc = c.r * 2.6;
        const i0 = Math.max(0, Math.floor((c.x - alc - x0) / SUB)), i1 = Math.min(NSUB - 1, Math.floor((c.x + alc - x0) / SUB));
        const j0 = Math.max(0, Math.floor((c.z - alc - z0) / SUB)), j1 = Math.min(NSUB - 1, Math.floor((c.z + alc - z0) / SUB));
        for (let i = i0; i <= i1; i++) for (let j = j0; j <= j1; j++) R.baldes[j * NSUB + i].push(c);
      }
    }
    // depósitos (ficam longe da borda da região)
    const r = rng(hash(seed, ri, rj, 2));
    const cx = x0 + REG / 2, cz = z0 + REG / 2, dc = Math.hypot(cx, cz);
    const rico = 1 + dc / 2500;
    let n = 0;
    const poe = (tipo, qtd, filtro, tentativas = 40) => {
      for (let t = 0; t < tentativas; t++) {
        const x = x0 + 30 + r() * (REG - 60), z = z0 + 30 + r() * (REG - 60);
        if (!baseLivre(x, z, 95)) continue;
        if (filtro && !filtro(x, z)) continue;
        if (R.deps.some((d) => Math.hypot(d.x - x, d.z - z) < 50)) continue;
        if (inclinacao(x, z) > 0.33) continue;
        R.deps.push({ id: `${ri}.${rj}.${n++}`, tipo, x: Math.round(x * 10) / 10, z: Math.round(z * 10) / 10, qtd: Math.round((qtd[0] + r() * (qtd[1] - qtd[0])) * rico) });
        return;
      }
    };
    const emMare = (x, z) => mare(x, z) > 0.05, emAlto = (x, z) => mare(x, z) < 0.05;
    const vezes = (media) => { let q = Math.floor(media); if (r() < media - q) q++; return q; };
    for (const p of iniciais) if (Math.floor(p.x / REG) === ri && Math.floor(p.z / REG) === rj) R.deps.push({ id: `${ri}.${rj}.${n++}`, ...p });
    const longe = dc > 300;
    if (longe) {
      for (let q = vezes(1.1); q--;) poe('ilmenita', [450, 900], emMare);
      for (let q = vezes(1.1); q--;) poe('anortosito', [450, 900], emAlto);
      if (r() < 0.3) poe('ferro', [120, 240]);
      if (r() < 0.22) poe('olivina', [60, 120]);
      if (r() < 0.18) poe('vidro', [60, 120], emMare);
      if (r() < clamp((dc - 300) / 1600, 0, 0.5)) poe('kreep', [260, 420]);
      if (r() < clamp((dc - 400) / 1600, 0, 0.45)) poe('he3', [220, 380], emMare);
      if (r() < clamp((dc - 300) / 2500, 0, 0.18)) poe('armalcolita', [40, 80], emMare);
      // raridades: quanto mais longe a exploração vai, mais coisas novas aparecem
      if (dc > 700 && r() < 0.14) poe('troilita', [30, 70]);
      if (dc > 1100 && r() < 0.1) poe('apatita', [30, 60], emAlto);
      if (dc > 1500 && r() < 0.09) poe('espinelio', [30, 60], emAlto);
      if (dc > 1900 && r() < 0.08) poe('piroxferroita', [30, 60], emMare);
      if (dc > 2400 && r() < 0.07) poe('zircao', [20, 50], emAlto);
      if (dc > 3000 && r() < 0.06) poe('tranquilitita', [20, 50], emMare);
      if (dc > 3700 && r() < 0.05) poe('changesita', [20, 40], emMare);
      if (dc > 4500 && r() < 0.04) poe('rochaTerra', [15, 30]);
    }
    // gelo no fundo das crateras grandes desta região (sombra permanente)
    for (const c of crateras(ri, rj)) {
      if (c.r < 45 || c.x - x0 < 25 || c.z - z0 < 25 || x0 + REG - c.x < 25 || z0 + REG - c.z < 25) continue;
      if (r() < 0.6 || Math.hypot(c.x, c.z) < 700) R.deps.push({ id: `${ri}.${rj}.${n++}`, tipo: 'gelo', x: Math.round(c.x * 10) / 10, z: Math.round(c.z * 10) / 10, qtd: Math.round((900 + r() * 900) * rico) });
    }
    for (const im of impactos) if (im.dep && Math.floor(im.x / REG) === ri && Math.floor(im.z / REG) === rj) R.deps.push(im.dep);
    return R;
  }

  function alt(x, z) {
    if (!Number.isFinite(x) || !Number.isFinite(z)) return 0;
    let h = colinas(x / 380, z / 380) * 13 + colinas(x / 150 + 7, z / 150 + 3) * 4 + detalhe(x / 42, z / 42) * 0.9;
    h -= smoothstep(-0.1, 0.5, mare(x, z)) * 5;
    const db = Math.hypot(x, z);
    h = h * (0.06 + 0.94 * smoothstep(55, 190, db));
    const ri = Math.floor(x / REG), rj = Math.floor(z / REG);
    const R = regiao(ri, rj);
    const bi = Math.max(0, Math.min(NSUB - 1, Math.floor((x - ri * REG) / SUB))), bj = Math.max(0, Math.min(NSUB - 1, Math.floor((z - rj * REG) / SUB)));
    for (const c of R.baldes[bj * NSUB + bi]) {
      const dx = x - c.x, dz = z - c.z;
      const d2 = dx * dx + dz * dz, lim = c.r * 2.6;
      if (d2 > lim * lim) continue;
      const t = Math.sqrt(d2) / c.r;
      if (t < 1) {
        const tt = c.r > 40 ? Math.max(0, (t - 0.3) / 0.7) : t;
        h += -c.prof * (1 - tt * tt) + c.borda * Math.pow(t, 4);
      } else {
        const q = (t - 1) * 3.2 + 1;
        h += c.borda / (q * q * q);
      }
    }
    return h;
  }
  function normal(x, z, e = 1.5) {
    const hx = alt(x + e, z) - alt(x - e, z);
    const hz = alt(x, z + e) - alt(x, z - e);
    const nx = -hx, ny = 2 * e, nz = -hz;
    const l = Math.hypot(nx, ny, nz);
    return [nx / l, ny / l, nz / l];
  }
  function inclinacao(x, z) { const n = normal(x, z, 3); return Math.sqrt(1 - n[1] * n[1]) / Math.max(0.2, n[1]); }

  // depósitos em volta de um ponto
  function depositosPerto(x, z, raio) {
    const out = [];
    const i0 = Math.floor((x - raio) / REG), i1 = Math.floor((x + raio) / REG);
    const j0 = Math.floor((z - raio) / REG), j1 = Math.floor((z + raio) / REG);
    for (let i = i0; i <= i1; i++) for (let j = j0; j <= j1; j++) for (const d of regiao(i, j).deps) if (Math.hypot(d.x - x, d.z - z) <= raio) out.push(d);
    return out;
  }
  function deposito(id) {
    const [i, j] = id.split('.').map(Number);
    return regiao(i, j).deps.find((d) => d.id === id) || null;
  }
  // crateras perto (para o desenho espalhar pedras)
  function craterasPerto(x, z, raio) {
    const out = [];
    const i0 = Math.floor((x - raio - 300) / REG), i1 = Math.floor((x + raio + 300) / REG);
    const j0 = Math.floor((z - raio - 300) / REG), j1 = Math.floor((z + raio + 300) / REG);
    for (let i = i0; i <= i1; i++) for (let j = j0; j <= j1; j++) for (const c of crateras(i, j)) if (Math.hypot(c.x - x, c.z - z) < raio + c.r * 2) out.push(c);
    return out;
  }
  // pedras soltas num quadrado (só para o desenho), sempre as mesmas
  function pedras(x0, z0, lado, chave) {
    const r = rng(hash(seed, Math.round(x0), Math.round(z0), 9));
    const out = [];
    const add = (x, z, grande) => {
      if (x < x0 || z < z0 || x >= x0 + lado || z >= z0 + lado) return;
      if (Math.hypot(x, z) < 65) return;
      const tam = 0.12 + Math.pow(r(), grande ? 2.2 : 3.4) * (grande ? 2.6 : 1.4);
      out.push({ x, z, tam, rot: r() * 6.283, forma: Math.floor(r() * 4), achat: 0.45 + r() * 0.5 });
    };
    const n = Math.round(lado * lado / 900);
    for (let q = 0; q < n; q++) add(x0 + r() * lado, z0 + r() * lado, false);
    for (const c of craterasPerto(x0 + lado / 2, z0 + lado / 2, lado * 0.75)) {
      const m = Math.round(c.r * 0.9 * c.idade * (c.r < 12 ? 0.3 : 1));
      for (let q = 0; q < m; q++) { const a = r() * 6.283, d = c.r * (0.85 + r() * r() * 1.6); add(c.x + Math.cos(a) * d, c.z + Math.sin(a) * d, true); }
    }
    return out;
  }

  // pedras de um pedaço de PEDACO m (o site desenha por pedaço; o servidor usa as grandes como obstáculo)
  const cachePed = new Map();
  function pedrasDoPedaco(i, j) {
    const k = i + ',' + j;
    let l = cachePed.get(k);
    if (!l) { if (cachePed.size > 500) cachePed.clear(); l = pedras(i * PEDACO, j * PEDACO, PEDACO); cachePed.set(k, l); }
    return l;
  }
  // pedras grandes (que um robô não passa por cima) perto de um ponto
  function pedrasPerto(x, z, raio, min = PEDRA_OBST) {
    const out = [];
    const i0 = Math.floor((x - raio - 3) / PEDACO), i1 = Math.floor((x + raio + 3) / PEDACO);
    const j0 = Math.floor((z - raio - 3) / PEDACO), j1 = Math.floor((z + raio + 3) / PEDACO);
    for (let i = i0; i <= i1; i++) for (let j = j0; j <= j1; j++) for (const p of pedrasDoPedaco(i, j)) {
      if (p.tam < min) continue;
      const dx = p.x - x, dz = p.z - z, lim = raio + p.tam;
      if (dx * dx + dz * dz < lim * lim) out.push(p);
    }
    return out;
  }

  // impacto de meteorito: cratera nova (e às vezes um depósito novo na borda). Mexe no relevo dali em diante.
  // Servidor e site precisam adicionar os mesmos impactos, na mesma ordem.
  function adicionarImpacto(im) {
    if (impactos.some((x) => x.id === im.id)) return;
    const c = { x: im.x, z: im.z, r: im.r, prof: im.r * 0.4, borda: im.r * 0.1, idade: 1, nova: 1 };
    const reg = { id: im.id, x: im.x, z: im.z, c, dep: im.dep ? { id: im.dep.id, tipo: im.dep.tipo, x: im.dep.x, z: im.dep.z, qtd: im.dep.qtd } : null };
    impactos.push(reg);
    const ri = Math.floor(im.x / REG), rj = Math.floor(im.z / REG);
    const lc = cacheCrat.get(ri + ',' + rj); if (lc) lc.push(c);
    // regiões já montadas: a cratera entra nos baldes e o depósito na lista
    for (const R of cacheReg.values()) {
      const x0 = R.ri * REG, z0 = R.rj * REG, alc = c.r * 2.6;
      if (c.x + alc < x0 || c.x - alc > x0 + REG || c.z + alc < z0 || c.z - alc > z0 + REG) continue;
      const i0 = Math.max(0, Math.floor((c.x - alc - x0) / SUB)), i1 = Math.min(NSUB - 1, Math.floor((c.x + alc - x0) / SUB));
      const j0 = Math.max(0, Math.floor((c.z - alc - z0) / SUB)), j1 = Math.min(NSUB - 1, Math.floor((c.z + alc - z0) / SUB));
      for (let i = i0; i <= i1; i++) for (let j = j0; j <= j1; j++) R.baldes[j * NSUB + i].push(c);
      if (reg.dep && R.ri === ri && R.rj === rj) R.deps.push(reg.dep);
    }
    // as pedras em volta mudam (o impacto espalha pedras novas)
    for (const k of [...cachePed.keys()]) { const [i, j] = k.split(',').map(Number); if (Math.hypot((i + 0.5) * PEDACO - c.x, (j + 0.5) * PEDACO - c.z) < PEDACO + c.r * 3) cachePed.delete(k); }
    return reg;
  }
  // pedaços (de PEDACO m) que um impacto altera
  function pedacosDoImpacto(x, z, r) {
    const out = [], alc = r * 3 + 4;
    for (let i = Math.floor((x - alc) / PEDACO); i <= Math.floor((x + alc) / PEDACO); i++) for (let j = Math.floor((z - alc) / PEDACO); j <= Math.floor((z + alc) / PEDACO); j++) out.push([i, j]);
    return out;
  }

  return { seed, alt, normal, inclinacao, mare, regiao, crateras, depositosPerto, deposito, craterasPerto, pedras, pedrasDoPedaco, pedrasPerto, adicionarImpacto, pedacosDoImpacto, impactos };
}

export const PEDACO = 160;      // lado do pedaço de terreno do site (as pedras são sorteadas por pedaço)
export const PEDRA_OBST = 0.32; // pedras a partir deste tamanho são obstáculo (as menores o robô passa por cima)
export const TRAF = 4;          // célula do mapa de tráfego (rastros que viram estradas)
export const ESTRADA_LIMPA = 24; // passagens numa célula para os robôs já terem empurrado as pedras para o lado
// pedra que some: embaixo de uma construção ou no meio de uma estrada bem usada
export function pedraCoberta(p, estruturas, raioDe, trafego) {
  for (const o of estruturas) { const rr = raioDe(o) + p.tam * 0.6; const dx = o.x - p.x, dz = o.z - p.z; if (dx * dx + dz * dz < rr * rr) return true; }
  return !!trafego && trafego(Math.floor(p.x / TRAF), Math.floor(p.z / TRAF)) >= ESTRADA_LIMPA;
}

// ---------- ciclo de dia lunar ----------
// Um "dia lunar" aqui dura 1 hora: ~56% com Sol e ~44% de noite (na Lua de verdade são ~29 dias).
export const CICLO = 3600;
export function sol(t) {
  const fase = (t / CICLO) * Math.PI * 2;
  const s = Math.sin(fase);
  const elev = (s * 40 + 8) * Math.PI / 180;      // altura do Sol no céu (de -32° a 48°)
  const az = fase * 0.5 + 0.6;                     // o Sol vai girando pelo horizonte
  const luz = Math.max(0, Math.min(1, Math.sin(elev) / 0.25));
  return { elev, az, luz, dia: elev > 0, dir: [Math.cos(elev) * Math.cos(az), Math.sin(elev), Math.cos(elev) * Math.sin(az)], diaN: Math.floor(t / CICLO) + 1, fase: (t / CICLO) % 1 };
}
export function proximaVirada(t) {
  const d0 = sol(t).dia;
  for (let k = 5; k < CICLO; k += 5) if (sol(t + k).dia !== d0) return k;
  return CICLO;
}
// Terra parada no céu (como vista da Lua de verdade)
export const TERRA_DIR = (() => { const e = 30 * Math.PI / 180, a = -2.2; return [Math.cos(e) * Math.cos(a), Math.sin(e), Math.cos(e) * Math.sin(a)]; })();
