// Gera server/rodadas.json: para cada palavra-mestra de 7 letras, todas as palavras (3+ letras) que dá para formar com elas.
// Uso: node tools/montar-rodadas.mjs <palavras.json do banco> <dicionário, ex.: /usr/share/dict/brazilian>
import fs from 'node:fs';
const [banco, dic] = process.argv.slice(2);
const norm = (s) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toUpperCase();
const conta = (w) => { const c = {}; for (const ch of w) c[ch] = (c[ch] || 0) + 1; return c; };
const cabe = (cw, cm) => Object.keys(cw).every((k) => (cm[k] || 0) >= cw[k]);

// dicionário: só palavras comuns (minúsculas = não é nome próprio), 3 a 7 letras
const dicio = [...new Set(fs.readFileSync(dic, 'utf8').split('\n')
  .filter((w) => /^[a-zà-ÿç]{3,7}$/.test(w)).map(norm).filter((w) => /^[A-Z]{3,7}$/.test(w)))];
const dicSet = new Set(dicio);
const dicConta = dicio.map((w) => [w, conta(w)]);

const b = JSON.parse(fs.readFileSync(banco, 'utf8'));
const vistas = new Set();
const rodadas = [];
for (const w of b.palavras) {
  const n = norm(w.p);
  if (!/^[A-Z]{7}$/.test(n) || /[KWY]/.test(n) || vistas.has(n) || !dicSet.has(n)) continue;
  vistas.add(n);
  const cm = conta(n);
  const palavras = dicConta.filter(([x, cx]) => cabe(cx, cm)).map(([x]) => x);
  // nem fácil demais nem com centenas de palavras esquisitas
  if (palavras.length < 25 || palavras.length > 220) continue;
  palavras.sort((a, b) => b.length - a.length || a.localeCompare(b));
  rodadas.push({ mestra: n, texto: w.p.toUpperCase(), c: w.c, palavras });
}
fs.writeFileSync(new URL('../../server/jogos/monta-palavras/rodadas.json', import.meta.url), JSON.stringify(rodadas));
const tot = rodadas.map((r) => r.palavras.length);
console.log(`${dicio.length} palavras no dicionário (3-7 letras); ${rodadas.length} rodadas; palavras por rodada: min ${Math.min(...tot)}, média ${Math.round(tot.reduce((a, b) => a + b, 0) / tot.length)}, máx ${Math.max(...tot)}`);
console.log(rodadas.slice(0, 3).map((r) => `${r.texto}: ${r.palavras.slice(0, 15).join(' ')}…`).join('\n'));
