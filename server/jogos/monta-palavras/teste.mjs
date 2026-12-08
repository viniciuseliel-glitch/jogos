// Confere as rodadas geradas e a regra de "cabe nas letras" (letras repetidas só valem quantas vezes aparecem).
import fs from 'node:fs';
import { cabeNas } from './jogo.js';
let falhas = 0;
const ok = (c, msg) => { if (!c) { falhas++; console.log('FALHOU', msg); } };
ok(cabeNas('GALA', 'GALINHA'), 'GALA cabe em GALINHA (dois A)');
ok(!cabeNas('LALA', 'GALINHA'), 'LALA não cabe (só um L)');
ok(!cabeNas('CASA', 'GALINHA'), 'CASA não cabe');
ok(cabeNas('GALINHA', 'GALINHA'), 'a própria mestra cabe');
const rodadas = JSON.parse(fs.readFileSync(new URL('./rodadas.json', import.meta.url), 'utf8'));
for (const r of rodadas) {
  ok(r.mestra.length === 7 && r.palavras.includes(r.mestra), 'mestra na lista ' + r.mestra);
  for (const w of r.palavras) ok(w.length >= 3 && cabeNas(w, r.mestra), `${w} em ${r.mestra}`);
}
console.log(`${rodadas.length} rodadas conferidas, falhas: ${falhas}`);
process.exit(falhas ? 1 : 0);
