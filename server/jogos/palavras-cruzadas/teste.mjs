// Testes da cruzadinha: grades válidas e o fluxo de resposta/pontos. Rodar: node jogos/palavras-cruzadas/teste.mjs
import fs from 'node:fs';
import assert from 'node:assert/strict';
import { gerarCruzada, conferir } from './cruzada.js';
import { Sala, pontosDe } from './jogo.js';

const pistas = JSON.parse(fs.readFileSync(new URL('./pistas.json', import.meta.url), 'utf8'));
let falhas = 0, soma = 0;
for (let i = 0; i < 400; i++) {
  const g = gerarCruzada(pistas);
  if (!g) { falhas++; continue; }
  const e = conferir(g);
  if (e) { falhas++; console.log('grade com problema:', e); }
  assert.ok(g.larg <= 13 && g.alt <= 13);
  soma += g.palavras.length;
}
console.log(`400 grades, média de ${(soma / 400).toFixed(1)} palavras, falhas: ${falhas}`);
assert.equal(falhas, 0);

// fluxo: dois jogadores, um acerta, outro tenta a mesma, erro com espera
const msgs = { a: [], b: [] };
const cli = (k) => ({ enviar: (m) => msgs[k].push(m), fechar() {} });
const sala = new Sala(pistas);
clearInterval(sala.timer);
const A = cli('a'), B = cli('b');
sala.entrar(A, { nome: 'Ana', token: 'ta' });
sala.entrar(B, { nome: 'Beto', token: 'tb' });
sala.novaRodada();
const r = sala.rodada;
const w0 = r.palavras[0];
sala.receber(B, { t: 'resposta', i: 0, r: 'ZZZ' });
assert.equal(msgs.b.at(-1).t, 'errada');
sala.receber(B, { t: 'resposta', i: 0, r: w0.p });
assert.equal(msgs.b.at(-1).t, 'espera');
sala.receber(A, { t: 'resposta', i: 0, r: w0.t.toLowerCase() }); // com acento e minúscula também vale
const res = msgs.a.find((m) => m.t === 'resolvida' && m.i === 0);
assert.ok(res, 'Ana resolveu');
assert.equal(res.pts, pontosDe(w0.p.length));
assert.equal(sala.jogadores.get('ta').ptsRodada, res.pts);
assert.ok(msgs.b.some((m) => m.t === 'resolvida' && m.i === 0), 'Beto vê a palavra resolvida');
sala.jogadores.get('tb').esperaAte = 0;
sala.receber(B, { t: 'resposta', i: 0, r: w0.p });
assert.equal(msgs.b.at(-1).t, 'jaFoi');
// o jogador nunca recebe as letras escondidas
const rp = sala.rodadaPara(sala.jogadores.get('tb'));
assert.ok(rp.palavras.every((w) => !('p' in w)));
assert.equal(Object.keys(rp.letras).length >= w0.p.length, true);
// resolver todas encerra a rodada
for (let i = 0; i < r.palavras.length; i++) if (!r.palavras[i].por) { sala.jogadores.get('ta').esperaAte = 0; sala.receber(A, { t: 'resposta', i, r: r.palavras[i].p }); }
assert.ok(r.palavras.every((w) => w.por));
assert.ok(r.fim <= Date.now() + 1500);
// dica revela letras
sala.novaRodada();
const antes = sala.rodada.reveladas.size;
sala.darDica();
assert.equal(sala.rodada.reveladas.size, antes + 1);
console.log('fluxo de respostas ok');
process.exit(0);
