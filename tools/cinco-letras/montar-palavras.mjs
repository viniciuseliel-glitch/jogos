// Gera server/palavras5.json: palavras secretas (do banco temático) + lista de chutes válidos (dicionário pt-BR).
// Uso: node tools/montar-palavras.mjs <palavras.json do banco> <dicionário, ex.: /usr/share/dict/brazilian>
import fs from 'node:fs';
const [banco, dic] = process.argv.slice(2);
const norm = (s) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toUpperCase();
// palavras estrangeiras ou estranhas demais para serem a palavra secreta
const FORA = new Set(['KEBAB', 'SUSHI', 'UVAIA', 'JAMBU', 'CIDRA', 'SORGO', 'CURAU', 'BAIAO', 'JAMBO', 'ARACA', 'XAMPU']);
const b = JSON.parse(fs.readFileSync(banco, 'utf8'));
const secretas = new Map();
for (const w of b.palavras) {
  const n = norm(w.p);
  if (!/^[A-Z]{5}$/.test(n) || /[KWY]/.test(n) || FORA.has(n) || secretas.has(n)) continue;
  secretas.set(n, { n, texto: w.p.toUpperCase(), c: w.c });
}
const validas = new Set(fs.readFileSync(dic, 'utf8').split('\n').filter((w) => /^[a-zà-ÿç]{5}$/.test(w)).map(norm).filter((w) => /^[A-Z]{5}$/.test(w)));
for (const n of secretas.keys()) validas.add(n);
const saida = { secretas: [...secretas.values()], validas: [...validas].sort() };
fs.writeFileSync(new URL('../../server/jogos/cinco-letras/palavras5.json', import.meta.url), JSON.stringify(saida));
console.log(`${saida.secretas.length} secretas, ${saida.validas.length} chutes válidos`);
