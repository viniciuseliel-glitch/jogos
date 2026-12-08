// Testes do Rumo ao Topo: banco de perguntas, escada, ajudas e o fluxo de uma partida. Rodar: node jogos/rumo-ao-topo/teste.mjs
import fs from 'node:fs';
import assert from 'node:assert/strict';
import { Sala, lerPerguntas, ESCADA, premioSeguro, premioAte, dificuldade } from './jogo.js';

const banco = lerPerguntas(fs.readFileSync(new URL('./perguntas.txt', import.meta.url), 'utf8'));
const porD = [1, 2, 3, 4].map((d) => banco.filter((p) => p.d === d).length);
console.log(`${banco.length} perguntas (por dificuldade: ${porD.join(' / ')})`);
for (const p of banco) {
  assert.ok(p.d >= 1 && p.d <= 4 && p.q && p.certa && p.erradas.length === 3, `pergunta ${p.id} mal formatada`);
  assert.equal(new Set([p.certa, ...p.erradas].map((x) => x.toLowerCase())).size, 4, `alternativas repetidas: ${p.q}`);
}
assert.ok(porD.every((n) => n >= 40), 'cada dificuldade precisa de perguntas suficientes');

// escada e degraus seguros
assert.equal(ESCADA.length, 15); assert.equal(ESCADA[14], 1000000);
assert.equal(premioSeguro(4), 0); assert.equal(premioSeguro(5), 10000); assert.equal(premioSeguro(9), 10000); assert.equal(premioSeguro(12), 100000);
assert.equal(premioAte(0), 0); assert.equal(premioAte(3), 3000);
assert.deepEqual([1, 4, 5, 8, 9, 12, 13, 15].map(dificuldade), [1, 1, 2, 2, 3, 3, 4, 4]);

// partida com três jogadores
const msgs = { a: [], b: [], c: [], d: [] };
const cli = (k) => ({ enviar: (m) => msgs[k].push(m), fechar() {} });
const sala = new Sala(banco);
clearInterval(sala.timer);
const A = cli('a'), B = cli('b'), C = cli('c');
sala.entrar(A, { nome: 'Ana', token: 'ta' });
sala.entrar(B, { nome: 'Beto', token: 'tb' });
sala.entrar(C, { nome: 'Caio', token: 'tc' });
assert.equal(sala.estado, 'inicio');
sala.novaPartida();
assert.equal(sala.estado, 'pergunta');
const pa = msgs.a.findLast((m) => m.t === 'pergunta');
assert.equal(pa.n, 1); assert.equal(pa.ops.length, 4); assert.ok(!('certa' in pa), 'cliente não recebe a resposta');
const q1 = sala.partida.q;
// alguém que chega no meio vira plateia e só palpita
const D = cli('d');
sala.entrar(D, { nome: 'Duda', token: 'td' });
assert.equal(sala.publico(sala.jogadores.get('td')).status, 'plateia');
sala.receber(D, { t: 'resposta', i: q1.certa });
assert.equal(msgs.d.at(-1).plateia, true);
// Ana acerta, Beto erra, Caio usa "cortar 2" e acerta
sala.receber(A, { t: 'resposta', i: q1.certa });
sala.receber(A, { t: 'resposta', i: (q1.certa + 1) % 4 }); // não pode trocar depois de travar
assert.equal(sala.jogadores.get('ta').resp, q1.certa);
sala.receber(B, { t: 'resposta', i: (q1.certa + 1) % 4 });
sala.receber(C, { t: 'ajuda', tipo: 'corta' });
const cort = msgs.c.findLast((m) => m.t === 'cortadas');
assert.equal(cort.idx.length, 2); assert.ok(!cort.idx.includes(q1.certa));
sala.receber(C, { t: 'ajuda', tipo: 'corta' }); // só uma vez
assert.equal(msgs.c.filter((m) => m.t === 'cortadas').length, 1);
sala.receber(C, { t: 'resposta', i: q1.certa });
assert.ok(sala.partida.fimEm <= Date.now() + 900, 'todos responderam: revela logo');
sala.revelar();
const ra = msgs.a.findLast((m) => m.t === 'revela'), rb = msgs.b.findLast((m) => m.t === 'revela'), rd = msgs.d.findLast((m) => m.t === 'revela');
assert.ok(ra.acertou && ra.eu.premio === 1000 && ra.eu.subiu === 1);
assert.ok(!rb.acertou && rb.eu.status === 'caiu' && rb.eu.premio === 0);
assert.ok(rd.acertou && !rd.subindo, 'palpite da plateia conta como acerto, sem subir');
// próxima pergunta: Caio usa plateia e troca; Ana para
sala.abrirPergunta();
assert.equal(sala.partida.idx, 1);
sala.receber(C, { t: 'ajuda', tipo: 'plateia' });
const pl = msgs.c.findLast((m) => m.t === 'plateia');
assert.equal(pl.pct.length, 4); assert.ok(Math.abs(pl.pct.reduce((a, b) => a + b, 0) - 100) <= 2);
sala.receber(C, { t: 'ajuda', tipo: 'troca' });
const tr = msgs.c.findLast((m) => m.t === 'trocada');
assert.ok(tr.pergunta.propria && tr.pergunta.q !== sala.partida.q.q);
const propria = sala.jogadores.get('tc').propria;
sala.receber(A, { t: 'ajuda', tipo: 'parar' });
assert.equal(sala.jogadores.get('ta').status, 'parou'); assert.equal(sala.jogadores.get('ta').premio, 1000);
sala.receber(C, { t: 'resposta', i: propria.certa });
sala.revelar();
assert.equal(msgs.c.findLast((m) => m.t === 'revela').acertou, true);
assert.equal(sala.jogadores.get('tc').premio, 2000);
// Caio sobe até o fim e ganha o milhão
while (sala.partida.idx < 14) {
  sala.abrirPergunta();
  sala.receber(C, { t: 'resposta', i: sala.partida.q.certa });
  sala.revelar();
}
assert.equal(sala.jogadores.get('tc').status, 'venceu'); assert.equal(sala.jogadores.get('tc').premio, 1000000);
sala.fimPartida();
const fim = msgs.a.findLast((m) => m.t === 'fim');
assert.equal(fim.ranking[0].nome, 'Caio'); assert.equal(fim.recorde.premio, 1000000);
// errar no degrau 7 deixa com o seguro do 5
sala.novaPartida();
for (let k = 0; k < 6; k++) { sala.receber(A, { t: 'resposta', i: sala.partida.q.certa }); sala.revelar(); sala.abrirPergunta(); }
sala.receber(A, { t: 'resposta', i: (sala.partida.q.certa + 1) % 4 });
sala.revelar();
assert.equal(sala.jogadores.get('ta').status, 'caiu'); assert.equal(sala.jogadores.get('ta').premio, 10000);
// todos saem: a sala para
for (const c of [A, B, C, D]) sala.sair(c);
assert.equal(sala.estado, 'parada');
console.log('fluxo do quiz ok');
process.exit(0);
