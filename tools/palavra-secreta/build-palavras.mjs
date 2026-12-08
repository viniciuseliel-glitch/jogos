// Gera palavras.json a partir de palavras.txt (dedup, validação)
import fs from 'node:fs';
const FIX = { couveflor:'couve-flor', batatadoce:'batata-doce', 'arcoíris':'arco-íris', gaitadefole:'gaita-de-fole' };
const DROP = new Set(['quero','lobisomem@Animais','boavista','ouropreto','porto','foz','fernando','noronha','minas','espírito','catarina','mato','grosso','campina','paulista','canela@Cidades e lugares do Brasil','iguaçu','buraco','caça','tesouro@Brinquedos e festa','cabo','esconde','bolinha','gude','pontos','caixinha','língua-de-sogra','ônibus-leito','pé-de-moleque']);
const norm = s => s.normalize('NFD').replace(/[̀-ͯ]/g,'').toUpperCase().replace(/[^A-Z]/g,'');
const txt = fs.readFileSync(new URL('./palavras.txt', import.meta.url), 'utf8');
const out = []; const seen = new Set(); const cats = {}; let cat = null, emoji = '';
for (const line of txt.split(/\r?\n/)) {
  const l = line.trim(); if (!l) continue;
  if (l.startsWith('#')) { [cat, emoji] = l.slice(1).trim().split('|'); cats[cat] = { e: emoji, n: 0 }; continue; }
  for (let w of l.split(',')) {
    w = w.trim().toLowerCase(); if (!w) continue;
    w = FIX[w] || w;
    if (DROP.has(w) || DROP.has(w + '@' + cat)) continue;
    if (!/^[a-zà-ÿç]+(-[a-zà-ÿç]+)*$/.test(w)) { console.warn('inválida:', w); continue; }
    const n = norm(w); if (n.length < 3 || n.length > 16 || seen.has(n)) continue;
    seen.add(n); out.push({ p: w, c: cat }); cats[cat].n++;
  }
}
fs.writeFileSync(new URL('../../server/jogos/palavra-secreta/palavras.json', import.meta.url), JSON.stringify({ categorias: Object.fromEntries(Object.entries(cats).map(([k,v])=>[k,v.e])), palavras: out }));
console.log('total', out.length); for (const [k,v] of Object.entries(cats)) console.log(v.n, k);
