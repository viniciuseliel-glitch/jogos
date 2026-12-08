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
