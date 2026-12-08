// Teste da Lua ao Vivo: a simulação avança, evolui e salva/recarrega; o site usa os mesmos mundo.js/dados.js.
import fs from 'node:fs';
import assert from 'node:assert/strict';
import { Colonia } from './sim.js';

for (const f of ['mundo.js', 'dados.js']) {
  const a = fs.readFileSync(new URL('./' + f, import.meta.url), 'utf8');
  const b = fs.readFileSync(new URL('../../../docs/lua/' + f, import.meta.url), 'utf8');
  assert.equal(a, b, `docs/lua/${f} difere de server/jogos/lua/${f}`);
}

const eventos = {};
const c = new Colonia(null, { ouvir: (t) => { eventos[t] = (eventos[t] || 0) + 1; } });
const t0 = Date.now();
for (let i = 0; i < 6 * 3600; i++) c.tick(1);
const ms = Date.now() - t0;
const R = c.resumo();
const prontas = c.e.est.filter((o) => o.pronta).length;
console.log(`lua: 6 h simuladas em ${ms} ms · ${c.e.robos.length} robôs · ${prontas} construções · ${R.explorado} km² · minerais ${R.minerais.join(',')}`);
assert.ok(prontas >= 6, 'a base deveria ter várias construções em 6 h');
assert.ok(R.explorado > 0.05, 'os robôs deveriam explorar');
assert.ok(c.e.robos.every((r) => Number.isFinite(r.x) && Number.isFinite(r.z) && r.bat >= 0), 'robôs com posição/bateria válidas');
assert.ok(eventos.diario > 5 && eventos.robo > 10, 'eventos para o site');

// marcos, histórico, eventos e votação
assert.ok(c.e.marcos.painel, 'marco do primeiro painel');
assert.ok(c.e.hist.length >= 30, 'histórico com um ponto a cada 10 min');
const tr0 = c.e.stats.tremores; c.e.proxTremor = c.e.t; for (let i = 0; i < 4; i++) c.tick(1);
assert.equal(c.e.stats.tremores, tr0 + 1, 'terremoto lunar');
const tp0 = c.e.stats.tempestades; c.e.proxTempestade = c.e.t;
let viuModoSeguro = false;
for (let i = 0; i < 6 * 3600 && c.e.stats.tempestades < tp0 + 1; i++) { c.tick(1); if (c.emTempestade() && c.e.robos.some((r) => r.tarefa === 'Modo seguro')) viuModoSeguro = true; }
assert.equal(c.e.stats.tempestades, tp0 + 1, 'tempestade solar começa e termina');
assert.ok(viuModoSeguro, 'robôs entram em modo seguro na tempestade');
assert.ok(c.e.robos.every((r) => r.tarefaAntes == null && r.tarefa !== 'Modo seguro'), 'robôs voltam ao trabalho depois da tempestade');
const ops = c.opcoesPesquisa();
assert.ok(ops.length >= 2, 'há opções de pesquisa para votar');
c.votoPublico = (o) => ({ id: o[1], n: 3 });
c.e.pesquisa.pontos = 1e6; c.tickPesquisa();
assert.equal(c.e.pesquisa.atual, ops[1], 'a pesquisa mais votada é a escolhida');
c.votoPublico = null;

// save antigo (sem marcos/histórico) ganha os campos novos sem encher o diário
const antigo = JSON.parse(JSON.stringify(c.salvar()));
delete antigo.marcos; delete antigo.hist; delete antigo.stats.noites;
const nDiario = antigo.diario.length;
const c3 = new Colonia(antigo, { ouvir: () => {} });
c3.tickMarcos();
assert.ok(c3.e.marcos.painel && c3.e.hist.length === 1 && c3.e.diario.length === nDiario, 'save antigo migra em silêncio');

// salvar e carregar continua de onde parou
const salvo = JSON.parse(JSON.stringify(c.salvar()));
const c2 = new Colonia(salvo, { ouvir: () => {} });
assert.equal(c2.e.robos.length, c.e.robos.length);
assert.equal(c2.e.est.length, c.e.est.length);
assert.equal(c2.explorado(), c.explorado());
for (let i = 0; i < 600; i++) c2.tick(1);
const ini = c2.inicial();
assert.ok(JSON.stringify(ini).length < 2_000_000, 'estado inicial cabe na conexão');
console.log('lua: ok');
