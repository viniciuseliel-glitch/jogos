// Gerador de cruzadinhas: encaixa palavras cruzando letras iguais, sem encostar uma na outra.
import crypto from 'node:crypto';

const rnd = (n) => crypto.randomInt(n);
function embaralhar(arr) {
  const a = arr.slice();
  for (let i = a.length - 1; i > 0; i--) { const j = rnd(i + 1); [a[i], a[j]] = [a[j], a[i]]; }
  return a;
}
const H = [1, 0], V = [0, 1];

// Tenta montar uma grade. Retorna { larg, alt, palavras: [{p, x, y, dir:'H'|'V', ...entrada}] } ou null.
function tentar(pool, { max = 12, larg = 10, alt = 12 }) {
  const cel = new Map(); // "x,y" -> { l, dirs:Set }
  const k = (x, y) => x + ',' + y;
  const usadas = [];
  const usadasP = new Set();
  let minX = 0, maxX = 0, minY = 0, maxY = 0;

  const cabe = (p, x0, y0, d) => {
    const [dx, dy] = d;
    const nome = d === H ? 'H' : 'V';
    // antes e depois precisam estar vazios
    if (cel.has(k(x0 - dx, y0 - dy)) || cel.has(k(x0 + dx * p.length, y0 + dy * p.length))) return -1;
    let cruzes = 0;
    let nx = Math.min(minX, x0), mx = Math.max(maxX, x0 + dx * (p.length - 1));
    let ny = Math.min(minY, y0), my = Math.max(maxY, y0 + dy * (p.length - 1));
    if (mx - nx + 1 > larg || my - ny + 1 > alt) return -1;
    for (let i = 0; i < p.length; i++) {
      const x = x0 + dx * i, y = y0 + dy * i;
      const c = cel.get(k(x, y));
      if (c) {
        if (c.l !== p[i] || c.dirs.has(nome)) return -1;
        cruzes++;
      } else {
        // casa nova: os vizinhos dos lados (perpendiculares) precisam estar vazios
        if (cel.has(k(x + dy, y + dx)) || cel.has(k(x - dy, y - dx))) return -1;
      }
    }
    return cruzes;
  };
  const por = (e, x0, y0, d) => {
    const [dx, dy] = d;
    const nome = d === H ? 'H' : 'V';
    for (let i = 0; i < e.p.length; i++) {
      const x = x0 + dx * i, y = y0 + dy * i;
      const c = cel.get(k(x, y)) || { l: e.p[i], dirs: new Set() };
      c.dirs.add(nome); cel.set(k(x, y), c);
    }
    minX = Math.min(minX, x0); maxX = Math.max(maxX, x0 + dx * (e.p.length - 1));
    minY = Math.min(minY, y0); maxY = Math.max(maxY, y0 + dy * (e.p.length - 1));
    usadas.push({ ...e, x: x0, y: y0, dir: nome });
    usadasP.add(e.p);
  };

  const lista = embaralhar(pool);
  const primeira = lista.find((e) => e.p.length >= 6 && e.p.length <= Math.min(9, larg));
  if (!primeira) return null;
  por(primeira, 0, 0, rnd(2) ? H : V);

  let falhas = 0;
  for (const e of lista) {
    if (usadas.length >= max) break;
    if (usadasP.has(e.p)) continue;
    let melhor = null;
    for (const [chave, c] of cel) {
      const [cx, cy] = chave.split(',').map(Number);
      for (let i = 0; i < e.p.length; i++) {
        if (e.p[i] !== c.l) continue;
        for (const d of [H, V]) {
          const x0 = cx - d[0] * i, y0 = cy - d[1] * i;
          const cr = cabe(e.p, x0, y0, d);
          if (cr <= 0) continue;
          const nota = cr * 10 + rnd(8);
          if (!melhor || nota > melhor.nota) melhor = { nota, x0, y0, d };
        }
      }
    }
    if (melhor) por(e, melhor.x0, melhor.y0, melhor.d);
    else if (++falhas > 400) break;
  }

  // normaliza as coordenadas para começar em 0,0
  const palavras = usadas.map((u) => ({ ...u, x: u.x - minX, y: u.y - minY }));
  return { larg: maxX - minX + 1, alt: maxY - minY + 1, palavras };
}

// Numera como numa cruzadinha de revista: da esquerda para a direita, de cima para baixo.
function numerar(g) {
  const inicios = new Map();
  for (const w of g.palavras) inicios.set(w.x + ',' + w.y, true);
  const ordem = [...inicios.keys()].map((s) => s.split(',').map(Number)).sort((a, b) => a[1] - b[1] || a[0] - b[0]);
  const num = new Map(ordem.map(([x, y], i) => [x + ',' + y, i + 1]));
  for (const w of g.palavras) w.n = num.get(w.x + ',' + w.y);
  g.palavras.sort((a, b) => (a.dir === b.dir ? 0 : a.dir === 'H' ? -1 : 1) || a.n - b.n);
  return g;
}

const contaCruzes = (g) => {
  const c = new Map();
  for (const w of g.palavras) for (let i = 0; i < w.p.length; i++) { const kk = w.dir === 'H' ? (w.x + i) + ',' + w.y : w.x + ',' + (w.y + i); c.set(kk, (c.get(kk) || 0) + 1); }
  return [...c.values()].filter((v) => v > 1).length;
};

// Gera várias e fica com a melhor (mais palavras, mais cruzamentos, mais quadrada)
export function gerarCruzada(pool, opts = {}) {
  // formato retrato (mais alta que larga) para os quadrinhos ficarem grandes no celular
  const { tentativas = 60, minimo = 9, max = 12, larg = 10, alt = 12 } = opts;
  let melhor = null, notaMelhor = -1;
  for (let t = 0; t < tentativas; t++) {
    const g = tentar(pool, { max, larg, alt });
    if (!g || g.palavras.length < minimo) continue;
    const nota = g.palavras.length * 100 + contaCruzes(g) * 10 - g.larg * 6;
    if (nota > notaMelhor) { notaMelhor = nota; melhor = g; }
  }
  return melhor && numerar(melhor);
}

// Confere a grade: letras batem nos cruzamentos e nenhuma palavra "encosta" formando lixo
export function conferir(g) {
  const cel = new Map();
  for (const w of g.palavras) {
    for (let i = 0; i < w.p.length; i++) {
      const x = w.dir === 'H' ? w.x + i : w.x, y = w.dir === 'H' ? w.y : w.y + i;
      if (x < 0 || y < 0 || x >= g.larg || y >= g.alt) return 'fora da grade';
      const kk = x + ',' + y;
      if (cel.has(kk) && cel.get(kk) !== w.p[i]) return 'cruzamento errado em ' + kk;
      cel.set(kk, w.p[i]);
    }
  }
  // toda sequência horizontal/vertical de 2+ letras precisa ser uma palavra da lista
  const existe = new Set(g.palavras.map((w) => w.dir + w.x + ',' + w.y + w.p));
  for (const dir of ['H', 'V']) {
    for (let a = 0; a < (dir === 'H' ? g.alt : g.larg); a++) {
      let atual = '', ini = null;
      for (let b = 0; b <= (dir === 'H' ? g.larg : g.alt); b++) {
        const x = dir === 'H' ? b : a, y = dir === 'H' ? a : b;
        const l = cel.get(x + ',' + y);
        if (l) { if (!atual) ini = [x, y]; atual += l; }
        else {
          if (atual.length > 1 && !existe.has(dir + ini[0] + ',' + ini[1] + atual)) return `sequência solta ${atual} em ${dir}${ini}`;
          atual = '';
        }
      }
    }
  }
  // tudo conectado
  const chaves = [...cel.keys()];
  const visto = new Set([chaves[0]]); const fila = [chaves[0]];
  while (fila.length) {
    const [x, y] = fila.pop().split(',').map(Number);
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { const kk = (x + dx) + ',' + (y + dy); if (cel.has(kk) && !visto.has(kk)) { visto.add(kk); fila.push(kk); } }
  }
  if (visto.size !== cel.size) return 'grade desconectada';
  return null;
}
