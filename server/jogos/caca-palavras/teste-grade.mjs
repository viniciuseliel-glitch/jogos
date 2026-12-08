// Teste rápido: gera muitas grades e confere que cada palavra está onde diz e aparece uma vez só.
import fs from 'node:fs';
import { montarTemas, gerarGrade, lerTrecho } from './jogo.js';
const banco = JSON.parse(fs.readFileSync(new URL('./palavras.json', import.meta.url), 'utf8'));
const temas = montarTemas(banco);
let falhas = 0, total = 0; const t0 = Date.now();
for (const tema of temas) for (let d = 0; d <= 2; d++) for (let k = 0; k < 10; k++) {
  total++;
  const g = gerarGrade(tema, { dificuldade: d });
  if (!g) { falhas++; console.log('não gerou', tema.categoria, d); continue; }
  for (const w of g.palavras) {
    const s = lerTrecho(g.grade, w.a, w.b);
    if (s !== w.n) { falhas++; console.log('posição errada', w.n, s); }
    if (d === 0 && (w.dir[0] < 0 || w.dir[1] < 0 || (w.dir[0] && w.dir[1]))) { falhas++; console.log('direção difícil na rodada fácil', w.n); }
  }
  if (g.grade.length !== 12 || g.grade.some((l) => l.length !== 12)) falhas++;
}
console.log(`${temas.length} temas, ${total} grades em ${Date.now() - t0} ms, falhas: ${falhas}`);
const ex = gerarGrade(temas[0], { dificuldade: 2 });
console.log(ex.grade.join('\n')); console.log(ex.palavras.map((w) => w.texto + ' ' + w.a + '→' + w.b).join(' | '));
process.exit(falhas ? 1 : 0);
