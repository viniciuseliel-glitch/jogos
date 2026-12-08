// Gera server/jogos/palavras-cruzadas/pistas.json a partir de tools/palavras-cruzadas/pistas.txt
// Uso: node tools/palavras-cruzadas/montar-pistas.mjs
import fs from 'node:fs';
const norm = (s) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toUpperCase().replace(/[^A-Z]/g, '');
const linhas = fs.readFileSync(new URL('./pistas.txt', import.meta.url), 'utf8').split(/\r?\n/);
const vistos = new Set();
const saida = [];
for (const l of linhas) {
  if (!l.trim() || l.startsWith('#')) continue;
  const [texto, pista] = l.split('|').map((s) => s.trim());
  const p = norm(texto);
  if (!pista || p.length < 3 || p.length > 10 || /[KWY]/.test(p)) { console.log('ignorada:', l); continue; }
  const chave = p + '|' + pista;
  if (vistos.has(chave)) continue;
  vistos.add(chave);
  saida.push({ p, t: texto, d: pista });
}
fs.writeFileSync(new URL('../../server/jogos/palavras-cruzadas/pistas.json', import.meta.url), JSON.stringify(saida));
console.log(`${saida.length} pistas`);
