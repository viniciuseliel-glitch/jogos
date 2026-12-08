// Testes da avaliação de cores (letras repetidas são a parte traiçoeira) e das listas de palavras.
import fs from 'node:fs';
import { avaliar } from './jogo.js';
const testes = [
  // [palpite, secreta, esperado]  C = lugar certo, L = em outro lugar, A = não tem
  ['CARRO', 'CARRO', 'CCCCC'],
  ['OSSOS', 'SOPAS', 'LLAAC'],
  ['AAAAA', 'BANCO', 'ACAAA'],
  ['TERRA', 'RATOS', 'LALAL'],
  ['MANGA', 'MAMAO', 'CCAAL'],
  ['LIMAO', 'MELAO', 'LALCC'],
  ['ARARA', 'ABRIR', 'CLALA'],
];
let falhas = 0;
for (const [p, s, e] of testes) { const r = avaliar(p, s); if (r !== e) { falhas++; console.log('FALHOU', p, s, r, 'esperado', e); } }
const banco = JSON.parse(fs.readFileSync(new URL('./palavras5.json', import.meta.url), 'utf8'));
const validas = new Set(banco.validas);
for (const w of banco.secretas) if (!/^[A-Z]{5}$/.test(w.n) || !validas.has(w.n)) { falhas++; console.log('secreta ruim', w); }
console.log(`${testes.length} casos de cor, ${banco.secretas.length} secretas, ${validas.size} válidas, falhas: ${falhas}`);
process.exit(falhas ? 1 : 0);
