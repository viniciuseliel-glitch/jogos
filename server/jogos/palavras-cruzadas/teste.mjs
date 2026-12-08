// Testes da cruzadinha: grades válidas e o fluxo coop por fases. Rodar: node jogos/palavras-cruzadas/teste.mjs
import fs from 'node:fs';
import assert from 'node:assert/strict';
import { gerarCruzada, conferir } from './cruzada.js';
import { Sala, nivel } from './jogo.js';

const pistas = JSON.parse(fs.readFileSync(new URL('./pistas.json', import.meta.url), 'utf8'));
let falhas = 0, soma = 0; const larguras = [];
for (let i = 0; i < 400; i++) {
  const g = gerarCruzada(pistas);
  if (!g) { falhas++; continue; }
  const e = conferir(g);
  if (e) { falhas++; console.log('grade com problema:', e); }
  assert.ok(g.larg <= 10 && g.alt <= 12, `grade ${g.larg}x${g.alt}`);
  larguras.push(g.larg);
  soma += g.palavras.length;
}
console.log(`400 grades, média de ${(soma / 400).toFixed(1)} palavras, largura média ${(larguras.reduce((a, b) => a + b, 0) / larguras.length).toFixed(1)}, falhas: ${falhas}`);
assert.equal(falhas, 0);

// fluxo coop: dois jogadores, um acerta, outro tenta a mesma, erro com espera
const msgs = { a: [], b: [] };
const cli = (k) => ({ enviar: (m) => msgs[k].push(m), fechar() {} });
const sala = new Sala(pistas);
clearInterval(sala.timer);
const A = cli('a'), B = cli('b');
sala.entrar(A, { nome: 'Ana', token: 'ta' });
sala.entrar(B, { nome: 'Beto', token: 'tb' });
assert.equal(sala.estado, 'inicio');
assert.equal(msgs.a[0].config.coop, true);
sala.novaFase();
assert.equal(sala.fase, 1);
const r = sala.rodada;
assert.ok(r.palavras.length >= 4 && r.palavras.length <= nivel(1).palavras, `fase 1 com ${r.palavras.length} palavras`);
assert.ok(r.palavras.every((w) => w.p.length <= nivel(1).maxLetras));
const w0 = r.palavras[0];
sala.receber(B, { t: 'resposta', i: 0, r: 'ZZZ' });
assert.equal(msgs.b.at(-1).t, 'errada');
sala.receber(B, { t: 'resposta', i: 0, r: w0.p });
assert.equal(msgs.b.at(-1).t, 'espera');
sala.receber(A, { t: 'resposta', i: 0, r: w0.t.toLowerCase() }); // com acento e minúscula também vale
const res = msgs.a.find((m) => m.t === 'resolvida' && m.i === 0);
assert.ok(res, 'Ana resolveu');
assert.ok(!('pts' in res), 'sem pontos no coop');
assert.equal(sala.jogadores.get('ta').qtd, 1);
assert.ok(msgs.b.some((m) => m.t === 'resolvida' && m.i === 0), 'Beto vê a palavra resolvida');
sala.jogadores.get('tb').esperaAte = 0;
sala.receber(B, { t: 'resposta', i: 0, r: w0.p });
assert.equal(msgs.b.at(-1).t, 'jaFoi');
// o jogador nunca recebe as letras escondidas
const rp = sala.rodadaPara(sala.jogadores.get('tb'));
assert.ok(rp.palavras.every((w) => !('p' in w)));
assert.ok(Object.keys(rp.letras).length >= w0.p.length);
// resolver todas completa a fase; depois vem a festa e a próxima fase, maior
for (let i = 0; i < r.palavras.length; i++) if (!r.palavras[i].por) { sala.jogadores.get('tb').esperaAte = 0; sala.receber(B, { t: 'resposta', i, r: r.palavras[i].p }); }
assert.ok(r.completa && r.palavras.every((w) => w.por));
sala.fimFase();
assert.equal(sala.estado, 'festa');
const fim = msgs.a.find((m) => m.t === 'fim');
assert.equal(fim.fase, 1);
assert.equal(fim.equipe.reduce((s, e) => s + e.qtd, 0) <= r.palavras.length, true);
assert.equal(fim.proximaFase.fase, 2);
sala.novaFase();
assert.equal(sala.fase, 2);
assert.equal(sala.publico(sala.jogadores.get('ta')).qtd, 0);
// sem letras de dica: o tempo passa e nada é revelado sozinho
const antes = sala.rodada.reveladas.size;
sala.rodada.inicio -= 60 * 60 * 1000;
for (let k = 0; k < 5; k++) sala.tick();
assert.equal(sala.rodada.reveladas.size, antes);
assert.equal(sala.estado, 'jogando');
// todos saem: a fase congela e é retomada quando alguém volta
sala.sair(A); sala.sair(B);
assert.equal(sala.estado, 'parada');
sala.entrar(cli('a'), { nome: 'Ana', token: 'ta' });
assert.equal(sala.estado, 'jogando');
assert.equal(sala.fase, 2);
// dificuldade cresce
assert.ok(nivel(1).palavras < nivel(5).palavras && nivel(5).palavras <= 14);
for (let f = 1; f <= 12; f++) { const nv = nivel(f); const pool = pistas.filter((e) => e.p.length <= nv.maxLetras); const g = gerarCruzada(pool, { max: nv.palavras, minimo: Math.max(4, nv.palavras - 2) }); assert.ok(g && !conferir(g), `fase ${f} gera grade`); }
console.log('fluxo coop ok');
process.exit(0);
