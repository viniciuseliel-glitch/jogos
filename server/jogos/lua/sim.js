// Simulação da colônia lunar. Roda sempre no servidor, em tempo real, com ou sem ninguém assistindo.
// Os robôs decidem sozinhos o que fazer (recarregar, explorar, coletar amostras, minerar, construir, consertar),
// a colônia planeja o que construir, o laboratório analisa amostras e a fábrica monta robôs novos.
import { criarMundo, REG, CEL_EXPL, N_EXPL, sol, rng, pedraCoberta, TRAF, ESTRADA_LIMPA } from './mundo.js';
import { ESTRUTURAS, ENERGIA, ROBOS, CUSTO_ROBO, TEMPO_ROBO, NOMES_ROBOS, PESQUISAS, custoPesquisa, MINERAIS, RECURSOS, A, MARCOS, NOMES_CRATERAS } from './dados.js';

export const SEMENTE = 20261208;
const CEL = 8;                          // grade de caminhos (8 m)
const chaveCel = (i, j) => (i + 32768) * 65536 + (j + 32768);
const MAX_ROBOS = 24;
const MAX_ESTRUT = 600;
const VERSAO = 1;
const HIST_PASSO = 600;   // um ponto do gráfico de evolução a cada 10 min
const HIST_MAX = 400;

const dist = (ax, az, bx, bz) => Math.hypot(ax - bx, az - bz);
const r1 = (v) => Math.round(v * 10) / 10;
const somaObj = (o) => Object.values(o).reduce((a, b) => a + b, 0);
const ANCORAS = {
  energia: [48, 4], industria: [-50, 2], ciencia: [2, -50], robos: [0, 50], foguete: [120, 115], cidade: [-95, -90],
};
const SETOR = {
  painel: 'energia', bateria: 'energia', reator: 'energia', fundicao: 'industria', refinaria: 'industria', vidraria: 'industria',
  eletrolise: 'industria', silo: 'industria', laboratorio: 'ciencia', antena: 'ciencia', telescopio: 'ciencia', estufa: 'ciencia',
  fabrica: 'robos', doca: 'robos', plataforma: 'foguete', habitat: 'cidade',
};
const VAGAS = { modulo: 1, doca: 2, posto: 1 };
const ARMAZEM = { modulo: true, silo: true, posto: true };
const MINERAVEL = { regolito: 'regolito', ilmenita: 'ilmenita', anortosito: 'anortosito', kreep: 'kreep', he3: 'he3', ferro: 'metal' };
const ESC = { selene: 1, minerador: 1.12, construtor: 1.05, batedor: 0.88, drone: 1 }; // tamanho dos robôs (igual ao site)
const DESVIOS = [0, 0.22, 0.45, 0.7, 0.95, 1.25, 1.6, 2.0, 2.5];
const RASTRO_MAX = 1500;     // pontos guardados por robô (≈1,5 km de marcas de pneu)
const NIVEIS_TRAF = [3, 6, 10, 16, 24, 36, 54, 80, 120, 180, 255]; // o site fica sabendo quando uma célula passa destes
const CRAT_NOME = 75;   // crateras a partir deste raio ganham nome quando são descobertas
const IMPULSO = 180;    // duração do impulso do Sinal da Terra (s)
// pedidos da Terra: metas com prazo, calculadas pelo ritmo da colônia
const MISSOES = {
  minerar:   { ic: '⛏️', min: 120, passo: 10, stat: (c) => c.e.stats.minerado, txt: (a) => `Minerar ${a} kg de minério` },
  construir: { ic: '🏗️', min: 2, passo: 1, stat: (c) => c.e.stats.construidas, txt: (a) => `Terminar ${a} construções novas` },
  rodar:     { ic: '🛞', min: 4, passo: 1, stat: (c) => c.e.stats.km, txt: (a) => `Rodar ${a} km com os robôs` },
  explorar:  { ic: '🗺️', min: 0.2, passo: 0.1, stat: (c) => c.explorado(), txt: (a) => `Mapear mais ${String(Math.round(a * 10) / 10).replace('.', ',')} km² da Lua` },
  amostras:  { ic: '🔬', min: 2, passo: 1, stat: (c) => c.e.stats.amostras, txt: (a) => `Analisar ${a} amostras no laboratório`, ok: (c) => c.prontas('laboratorio').length },
  foguetes:  { ic: '🚀', min: 1, passo: 1, stat: (c) => c.e.stats.foguetes, txt: (a) => `Lançar ${a} foguete${a > 1 ? 's' : ''} com hélio-3`, ok: (c) => c.prontas('plataforma').length },
  robos:     { ic: '🤖', min: 1, passo: 1, stat: (c) => c.e.stats.robosFeitos, txt: (a) => `Fabricar ${a} robô${a > 1 ? 's' : ''} novo${a > 1 ? 's' : ''}`, ok: (c) => c.prontas('fabrica').length && c.e.robos.length < c.maxRobos() },
};
const DUR_MISSAO = 4 * 3600;
// o que um meteorito grande pode trazer (peso)
const IMPACTO_MIN = [['ferro', 4], ['troilita', 2], ['olivina', 1.5], ['armalcolita', 1.2], ['espinelio', 0.9], ['apatita', 0.8], ['zircao', 0.5], ['rochaTerra', 0.25]];

export class Colonia {
  constructor(salvo, { ouvir = () => {}, semente = SEMENTE } = {}) {
    this.ouvir = ouvir;            // (tipo, dados) -> avisa a rede
    const s = salvo && salvo.versao === VERSAO ? salvo : null;
    this.mundo = criarMundo(s ? s.semente : semente);
    this.r = rng((Date.now() & 0xffffff) ^ 0x5bd1e995);
    if (s) this.carregar(s); else this.novo(semente);
    this.completar(!s);
    for (const im of this.e.impactos) this.mundo.adicionarImpacto(im);
    this.verLimpa = 1;
    this.montarGrade();
    this.acumPlan = 0; this.acumScan = 0;
  }

  // ---------------- estado inicial ----------------
  novo(semente) {
    this.e = {
      versao: VERSAO, semente, t: 60, criado: Date.now(), nid: 1,
      robos: [], est: [], dep: {}, descobertos: [], expl: {},
      estoque: { metal: 50, silicio: 30, regolito: 0 },
      energia: 40,
      pesquisa: { pontos: 0, atual: null, feitas: {}, niveis: {} },
      minerais: { regolito: 1 }, amostras: [], analise: null,
      diario: [], proxMeteoro: 1800, proxNome: 0,
      stats: { minerado: 0, km: 0, construidas: 0, robosFeitos: 0, foguetes: 0, amostras: 0 },
      pedido: null, // suprimentos vindos da Terra
    };
    const mod = this.criarEstrutura('modulo', 0, 0, 0.4);
    mod.prog = 1; mod.pronta = true;
    this.revelar(0, 0, 60);
    const sel = this.criarRobo('selene', 4, 10);
    sel.nome = 'Selene';
    this.diario('🚀', 'Pouso concluído no Mar da Tranquilidade. A Selene acordou e começou a missão.');
    this.pensar(sel, 'Sistemas ligados. Primeiro passo: montar os painéis solares que vieram no módulo.');
  }

  // campos que vieram depois da primeira versão (saves antigos continuam funcionando)
  completar(nova) {
    const e = this.e;
    e.stats.noites ??= Math.max(0, sol(e.t).diaN - 1);
    e.stats.tempestades ??= 0; e.stats.tremores ??= 0;
    e.proxTempestade ??= e.t + 5 * 3600 + this.r() * 5 * 3600;
    e.proxTremor ??= e.t + 3 * 3600 + this.r() * 4 * 3600;
    e.evento ??= null;
    if (!e.hist) { e.hist = []; if (!nova) e.hist.push([60, 1, 1, 0.01, 1, 80, 0, 0]); }
    // marcos: num save antigo, os que já valem são marcados em silêncio (sem encher o diário)
    if (!e.marcos) { e.marcos = {}; if (!nova) for (const m of MARCOS) if (this.marcoValeu(m.id)) e.marcos[m.id] = Math.round(e.t); }
    // recursos da 3ª leva: estradas, meteoros, pedidos da Terra, batismos, robô do dia, tripulação
    const st = e.stats;
    st.missoes ??= 0; st.missoesPerdidas ??= 0; st.impulsos ??= 0; st.impactos ??= 0; st.batismos ??= 0; st.fantasmas ??= 0;
    e.impactos ??= []; e.chuva ??= null; e.proxChuva ??= e.t + 4 * 3600 + this.r() * 6 * 3600;
    e.missao ??= null; e.proxMissao ??= e.t + (nova ? 3600 : 600); e.ritmo ??= {}; e.ritmoUlt ??= null;
    e.impulso ??= null; e.nomes ??= {}; e.filaBat ??= []; e.infoMin ??= {}; e.roboDia ??= null; e.trip ??= {};
    e.diaN ??= Math.floor(e.t / 86400); e.proxSinal ??= 0;
    if (!this.traf) this.traf = new Map();
    if (!this.rastros) this.rastros = new Map();
    for (const r of e.robos) { r.st ??= { obras: 0, reparos: 0, achados: 0, amostras: 0, minerado: 0 }; r.hoje ??= { obras: 0, reparos: 0, achados: 0, amostras: 0, minerado: 0, km: r.km }; r.medalhas ??= 0; }
    for (const o of e.est) if (o.pronta && o.feita == null) o.feita = null;
    // crateras grandes que já estavam no mapa não entram na fila de batismo (só as descobertas daqui em diante)
    if (!e.cratConh) {
      e.cratConh = {};
      if (!nova) for (const k of Object.keys(e.expl)) { const [ri, rj] = k.split(',').map(Number); this.mundo.crateras(ri, rj).forEach((c, i) => { if (c.r >= CRAT_NOME && !c.nova && this.explorada(c.x, c.z)) e.cratConh[`${ri}.${rj}.c${i}`] = 1; }); }
    }
  }

  carregar(s) {
    this.e = s;
    const ex = {};
    for (const [k, v] of Object.entries(s.expl || {})) ex[k] = Uint8Array.from(Buffer.from(v, 'base64'));
    this.e.expl = ex;
    for (const r of this.e.robos) { r.caminho = null; r.plano = []; r.vaga = null; }
    for (const o of this.e.est) o.transito = 0;
    this.traf = new Map();
    if (s.trafegoB) { const b = Buffer.from(s.trafegoB, 'base64'); for (let o = 0; o + 5 <= b.length; o += 5) this.traf.set(chaveCel(b.readInt16LE(o), b.readInt16LE(o + 2)), b.readUInt8(o + 4)); }
    delete this.e.trafegoB;
    this.rastros = new Map();
    if (s.rastrosB) this.lerRastros(Buffer.from(s.rastrosB, 'base64'));
    delete this.e.rastrosB;
  }

  salvar() {
    const c = { ...this.e, expl: this.explB64() };
    c.robos = this.e.robos.map(({ caminho, plano, vaga, ...r }) => r);
    c.trafegoB = this.trafegoBuf(2).toString('base64');
    c.rastrosB = this.rastrosBuf().toString('base64');
    return c;
  }

  // ---------------- ajudantes ----------------
  id() { return this.e.nid++; }
  // exploração em bits (8x menor) para mandar ao site
  explBits() {
    const o = {};
    for (const [k, v] of Object.entries(this.e.expl)) {
      const b = new Uint8Array(v.length / 8);
      for (let i = 0; i < v.length; i++) if (v[i]) b[i >> 3] |= 1 << (i & 7);
      o[k] = Buffer.from(b).toString('base64');
    }
    return o;
  }
  explB64() { const o = {}; for (const [k, v] of Object.entries(this.e.expl)) o[k] = Buffer.from(v).toString('base64'); return o; }
  depE(id) { return this.e.dep[id] || (this.e.dep[id] = { rest: this.mundo.deposito(id)?.qtd || 0, desc: 0 }); }
  achados() { return this.e.descobertos.map((id) => this.mundo.deposito(id)).filter(Boolean); }
  alt(x, z) { return this.mundo.alt(x, z); }
  get sol() { return sol(this.e.t); }
  tem(req) {
    if (!req) return true;
    return req.every((q) => q.startsWith('t:') ? this.e.pesquisa.feitas[q.slice(2)] : this.e.minerais[q.slice(2)]);
  }
  nivel(id) { return this.e.pesquisa.niveis[id] || 0; }
  diario(ic, txt) {
    const d = { t: Math.round(this.e.t), ic, txt };
    this.e.diario.push(d);
    if (this.e.diario.length > 120) this.e.diario.splice(0, this.e.diario.length - 120);
    this.ouvir('diario', d);
  }
  pensar(r, txt) { if (r.pensa !== txt) { r.pensa = txt; this.ouvir('robo', r); } }
  prontas(tipo) { return this.e.est.filter((o) => o.pronta && (!tipo || o.tipo === tipo)); }
  conta(tipo) { return this.e.est.filter((o) => o.tipo === tipo).length; }
  cap(res) {
    const silos = this.prontas('silo').length;
    if (res === 'metal' || res === 'silicio') return 250 + silos * 200;
    return 200 + silos * 300;
  }
  vagasTotais() { return this.prontas().reduce((a, o) => a + (VAGAS[o.tipo] || 0), 0); }
  maxRobos() { return Math.min(MAX_ROBOS, 1 + this.vagasTotais() * 2); }
  mult(id, por) { return 1 + this.nivel(id) * por; }

  criarEstrutura(tipo, x, z, ang = 0) {
    const o = { id: this.id(), tipo, x: r1(x), z: r1(z), ang: Math.round(ang * 100) / 100, prog: 0, pronta: false, hp: 1, naBase: {}, noLocal: {}, transito: 0, ativo: false, dados: {} };
    this.e.est.push(o);
    this.marcarGrade(o);
    this.verLimpa = (this.verLimpa || 0) + 1;
    return o;
  }

  criarRobo(tipo, x, z) {
    const T = ROBOS[tipo];
    const nome = tipo === 'selene' ? 'Selene' : NOMES_ROBOS[this.e.proxNome++ % NOMES_ROBOS.length] + (this.e.proxNome > NOMES_ROBOS.length ? '-' + Math.ceil(this.e.proxNome / NOMES_ROBOS.length) : '');
    const r = {
      id: this.id(), nome, tipo, x: r1(x), z: r1(z), ang: 0, bat: this.batMax({ tipo }), acao: A.parado, prog: 0,
      carga: {}, cargaObra: null, amostra: null, pensa: '', tarefa: '', nasceu: Math.round(this.e.t), km: 0, alvo: null,
      plano: [], caminho: null, vaga: null,
      st: { obras: 0, reparos: 0, achados: 0, amostras: 0, minerado: 0 }, hoje: { obras: 0, reparos: 0, achados: 0, amostras: 0, minerado: 0, km: 0 }, medalhas: 0,
    };
    this.e.robos.push(r);
    this.ouvir('robo', r);
    return r;
  }
  batMax(r) { return ROBOS[r.tipo].bat * this.mult('autonomia', 0.15); }
  vel(r) { return ROBOS[r.tipo].vel * this.mult('motores', 0.08) * (this.impulsoAtivo() ? 1.35 : 1); }
  impulsoAtivo() { const v = this.e.impulso; return !!v && this.e.t < v.fim; }
  raioRobo(r) { return 1.2 * (ESC[r.tipo] || 1); }
  cargaMax(r) { return ROBOS[r.tipo].carga; }
  gastoMetro(r) { return (ROBOS[r.tipo].voa ? 0.16 : 0.12) / this.vel(r); }

  // ---------------- grade de caminhos ----------------
  montarGrade() {
    this.custoCache = new Map();
    this.ocup = new Map();
    for (const o of this.e.est) this.marcarGrade(o);
  }
  marcarGrade(o) {
    if (!this.ocup) return;
    const rr = ESTRUTURAS[o.tipo].r;
    const i0 = Math.floor((o.x - rr) / CEL), i1 = Math.floor((o.x + rr) / CEL);
    const j0 = Math.floor((o.z - rr) / CEL), j1 = Math.floor((o.z + rr) / CEL);
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
      if (dist((i + 0.5) * CEL, (j + 0.5) * CEL, o.x, o.z) < rr + 1) this.ocup.set(chaveCel(i, j), 60);
    }
  }
  celula(x, z) { return [Math.floor(x / CEL), Math.floor(z / CEL)]; }
  custoCel(i, j) {
    const k = chaveCel(i, j);
    let c = this.custoCache.get(k);
    if (c === undefined) {
      if (this.custoCache.size > 600000) this.custoCache.clear();
      const s = this.mundo.inclinacao((i + 0.5) * CEL, (j + 0.5) * CEL);
      c = s > 0.8 ? Infinity : 1 + s * s * 6;
      this.custoCache.set(k, c);
    }
    const o = this.ocup.get(k);
    if (o) return Math.max(c, o);
    // estrada bem usada: chão compactado e sem pedras, os robôs preferem
    const tr = this.traf.get(chaveCel(Math.floor((i + 0.5) * CEL / TRAF), Math.floor((j + 0.5) * CEL / TRAF))) || 0;
    return tr > 6 && isFinite(c) ? c * (1 - 0.35 * Math.min(1, (tr - 6) / 50)) : c;
  }
  // ---------------- obstáculos: pedras, construções e outros robôs ----------------
  pedraLimpa(p) {
    if (p._v === this.verLimpa) return p._l;
    p._v = this.verLimpa;
    const perto = this.e.est.filter((o) => Math.abs(o.x - p.x) < 22 && Math.abs(o.z - p.z) < 22);
    return (p._l = pedraCoberta(p, perto, (o) => ESTRUTURAS[o.tipo].r, (i, j) => this.traf.get(chaveCel(i, j)) || 0));
  }
  // escolhe a direção mais parecida com a desejada que não bate em nada nos próximos metros
  desviar(r, ang0, fx, fz, L) {
    const R0 = this.raioRobo(r), busca = L + R0 + 3, obs = [];
    const noAlvo = (x, z, rad) => dist(x, z, fx, fz) < rad + R0 + 0.4; // obstáculo em cima do destino: ignora (é o lugar de trabalho)
    for (const p of this.mundo.pedrasPerto(r.x, r.z, busca)) {
      const rad = p.tam * 0.9, dd = dist(p.x, p.z, r.x, r.z);
      if (dd < rad + R0 - 0.2 || noAlvo(p.x, p.z, rad) || this.pedraLimpa(p)) continue;
      obs.push(p.x, p.z, rad);
    }
    for (const o of this.e.est) {
      const rad = ESTRUTURAS[o.tipo].r * 0.92, dd = dist(o.x, o.z, r.x, r.z);
      if (dd > busca + rad || dd < rad + R0 - 0.3 || noAlvo(o.x, o.z, rad)) continue;
      obs.push(o.x, o.z, rad);
    }
    if ((r.bloq || 0) < 4) for (const x of this.e.robos) {
      if (x === r || ROBOS[x.tipo].voa) continue;
      const rad = this.raioRobo(x) * 0.85, dd = dist(x.x, x.z, r.x, r.z);
      if (dd > busca + rad || dd < rad + R0 - 0.3) continue;
      obs.push(x.x, x.z, rad);
    }
    const res = { ang: ang0, desvio: 0, obs, R0 };
    if (!obs.length) return res;
    const livre = (a) => {
      const sx = Math.sin(a), sz = Math.cos(a);
      for (let k = 0; k < obs.length; k += 3) {
        const ox = obs[k] - r.x, oz = obs[k + 1] - r.z;
        // já encostado: só não pode chegar mais perto do que está agora
        const lim = Math.min(obs[k + 2] + R0 + 0.15, Math.hypot(ox, oz) - 0.03);
        const t = Math.max(0, Math.min(L, ox * sx + oz * sz));
        const px = ox - sx * t, pz = oz - sz * t;
        if (px * px + pz * pz < lim * lim) return false;
      }
      return true;
    };
    const lado = r.lado || 1;
    for (const off of DESVIOS) for (const sg of off ? [lado, -lado] : [1]) {
      const a = ang0 + off * sg;
      if (livre(a)) { if (off) r.lado = sg; res.ang = a; res.desvio = off; return res; }
    }
    res.bloqueado = true;
    return res;
  }
  // o passo entraria numa pedra/construção/robô?
  bate(x, z, nx, nz, obs, R0) {
    for (let k = 0; k < obs.length; k += 3) {
      const lim = obs[k + 2] + R0 - 0.05, d1 = dist(nx, nz, obs[k], obs[k + 1]);
      if (d1 < lim && d1 < dist(x, z, obs[k], obs[k + 1])) return true;
    }
    return false;
  }
  // rastros: cada vez que um robô entra numa célula de 4 m, ela fica mais marcada (vira estrada)
  marcarTrafego(r) {
    const i = Math.floor(r.x / TRAF), j = Math.floor(r.z / TRAF), k = chaveCel(i, j);
    if (k === r.tc) return;
    r.tc = k;
    const v = Math.min(255, (this.traf.get(k) || 0) + 1);
    this.traf.set(k, v);
    if (NIVEIS_TRAF.includes(v)) { this.ouvir('traf', [i, j, v]); if (v === ESTRADA_LIMPA) this.verLimpa++; }
  }
  // marcas de pneu: o caminho recente de cada robô (pontos a cada 1 m, em quartos de metro) para o site desenhar
  marcarRastro(r) {
    let l = this.rastros.get(r.id);
    if (!l) { l = []; this.rastros.set(r.id, l); }
    const qx = Math.max(-32767, Math.min(32767, Math.round(r.x * 4))), qz = Math.max(-32767, Math.min(32767, Math.round(r.z * 4)));
    const n = l.length;
    if (n && Math.hypot(qx - l[n - 2], qz - l[n - 1]) < 4) return;
    l.push(qx, qz);
    if (l.length > RASTRO_MAX * 2 + 200) l.splice(0, 200);
  }
  // [Int32 id, Uint16 n, n × (Int16 x·4, Int16 z·4)] por robô; robôs que já não existem saem primeiro quando passa do limite
  rastrosBuf() {
    const vivos = new Set(this.e.robos.map((r) => r.id));
    if (this.rastros.size > vivos.size + 20) for (const id of [...this.rastros.keys()]) { if (this.rastros.size <= vivos.size + 20) break; if (!vivos.has(id)) this.rastros.delete(id); }
    let tam = 0; for (const l of this.rastros.values()) tam += 6 + l.length * 2;
    const b = Buffer.alloc(tam); let o = 0;
    for (const [id, l] of this.rastros) {
      b.writeInt32LE(id, o); b.writeUInt16LE(l.length / 2, o + 4); o += 6;
      for (const v of l) { b.writeInt16LE(v, o); o += 2; }
    }
    return b;
  }
  lerRastros(b) {
    for (let o = 0; o + 6 <= b.length;) {
      const id = b.readInt32LE(o), n = b.readUInt16LE(o + 4); o += 6;
      const l = [];
      for (let k = 0; k < n && o + 4 <= b.length; k++, o += 4) l.push(b.readInt16LE(o), b.readInt16LE(o + 2));
      this.rastros.set(id, l);
    }
  }
  // células de tráfego compactadas (Int16 i, Int16 j, Uint8 passagens). Para o site vai só o nível já anunciado.
  trafegoBuf(min, niveis = false) {
    if (this.traf.size > 250000) for (const [k, v] of this.traf) if (v <= 2) this.traf.delete(k);
    const l = []; for (const [k, v] of this.traf) if (v >= min) l.push(k, v);
    const b = Buffer.alloc(l.length / 2 * 5);
    for (let q = 0, o = 0; q < l.length; q += 2, o += 5) {
      const k = l[q]; let v = l[q + 1];
      if (niveis) { let nv = 0; for (const n of NIVEIS_TRAF) if (v >= n) nv = n; v = nv; }
      b.writeInt16LE(Math.floor(k / 65536) - 32768, o); b.writeInt16LE((k % 65536) - 32768, o + 2); b.writeUInt8(v, o + 4);
    }
    return b;
  }
  andavel(x, z) { const [i, j] = this.celula(x, z); return isFinite(this.custoCel(i, j)); }

  // A* numa janela em volta da origem e do destino
  caminho(x0, z0, x1, z1) {
    const [si, sj] = this.celula(x0, z0), [ti, tj] = this.celula(x1, z1);
    if (si === ti && sj === tj) return [[x1, z1]];
    const M = 24;
    const bi = Math.min(si, ti) - M, bj = Math.min(sj, tj) - M;
    const W = Math.abs(si - ti) + 2 * M + 1, H = Math.abs(sj - tj) + 2 * M + 1;
    if (W * H > 260000) return [[x1, z1]];
    const N = W * H;
    const loc = (i, j) => (j - bj) * W + (i - bi);
    const S = loc(si, sj), T = loc(ti, tj);
    const g = new Float32Array(N).fill(Infinity);
    const de = new Int32Array(N).fill(-1);
    const fechado = new Uint8Array(N);
    const custo = new Float32Array(N).fill(-1);
    const heap = [];
    const push = (f, i) => { heap.push([f, i]); let k = heap.length - 1; while (k > 0) { const p = (k - 1) >> 1; if (heap[p][0] <= heap[k][0]) break; [heap[p], heap[k]] = [heap[k], heap[p]]; k = p; } };
    const pop = () => { const top = heap[0]; const last = heap.pop(); if (heap.length) { heap[0] = last; let k = 0; for (;;) { const a = 2 * k + 1, b = a + 1; let m = k; if (a < heap.length && heap[a][0] < heap[m][0]) m = a; if (b < heap.length && heap[b][0] < heap[m][0]) m = b; if (m === k) break; [heap[m], heap[k]] = [heap[k], heap[m]]; k = m; } } return top; };
    const tiL = ti - bi, tjL = tj - bj;
    const h = (i) => { const dx = Math.abs((i % W) - tiL), dz = Math.abs(((i / W) | 0) - tjL); return (dx + dz + (1.414 - 2) * Math.min(dx, dz)); };
    g[S] = 0; push(h(S), S);
    let it = 0;
    while (heap.length && it++ < 90000) {
      const [, cur] = pop();
      if (cur === T) break;
      if (fechado[cur]) continue;
      fechado[cur] = 1;
      const ci = cur % W, cj = (cur / W) | 0;
      for (let dj = -1; dj <= 1; dj++) for (let di = -1; di <= 1; di++) {
        if (!di && !dj) continue;
        const ni = ci + di, nj = cj + dj;
        if (ni < 0 || nj < 0 || ni >= W || nj >= H) continue;
        const n = nj * W + ni;
        if (fechado[n]) continue;
        let c = custo[n];
        if (c < 0) c = custo[n] = this.custoCel(ni + bi, nj + bj);
        if (n === T || n === S) c = Math.min(c, 2);
        if (!isFinite(c)) continue;
        const ng = g[cur] + c * (di && dj ? 1.414 : 1);
        if (ng < g[n]) { g[n] = ng; de[n] = cur; push(ng + h(n), n); }
      }
    }
    if (de[T] < 0) return [[x1, z1]];
    const cels = [];
    for (let c = T; c !== S && c >= 0; c = de[c]) cels.push(c);
    cels.reverse();
    const pts = cels.map((c) => [((c % W) + bi + 0.5) * CEL, (((c / W) | 0) + bj + 0.5) * CEL]);
    pts[pts.length - 1] = [x1, z1];
    const out = [];
    let ax = x0, az = z0, k = 0;
    while (k < pts.length) {
      let m = k;
      for (let q = Math.min(pts.length - 1, k + 12); q > k; q--) if (this.reto(ax, az, pts[q][0], pts[q][1])) { m = q; break; }
      out.push(pts[m]); ax = pts[m][0]; az = pts[m][1]; k = m + 1;
    }
    return out;
  }
  reto(x0, z0, x1, z1) {
    const d = dist(x0, z0, x1, z1), n = Math.ceil(d / 4);
    for (let k = 1; k < n; k++) {
      const [i, j] = this.celula(x0 + (x1 - x0) * k / n, z0 + (z1 - z0) * k / n);
      if (this.custoCel(i, j) > 2.2) return false;
    }
    return true;
  }

  // ---------------- exploração ----------------
  // célula global de exploração -> [chave da região, índice]
  explCel(ci, cj) { const ri = Math.floor(ci / N_EXPL), rj = Math.floor(cj / N_EXPL); return [ri + ',' + rj, (cj - rj * N_EXPL) * N_EXPL + (ci - ri * N_EXPL)]; }
  explorada(x, z) { const [k, i] = this.explCel(Math.floor(x / CEL_EXPL), Math.floor(z / CEL_EXPL)); return !!this.e.expl[k]?.[i]; }
  revelar(x, z, raio) {
    const novas = [];
    const i0 = Math.floor((x - raio) / CEL_EXPL), i1 = Math.floor((x + raio) / CEL_EXPL);
    const j0 = Math.floor((z - raio) / CEL_EXPL), j1 = Math.floor((z + raio) / CEL_EXPL);
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
      if (dist((i + 0.5) * CEL_EXPL, (j + 0.5) * CEL_EXPL, x, z) > raio) continue;
      const [k, idx] = this.explCel(i, j);
      const a = this.e.expl[k] || (this.e.expl[k] = new Uint8Array(N_EXPL * N_EXPL));
      if (a[idx]) continue;
      a[idx] = 1; novas.push([i, j]);
    }
    this.nExpl = (this.nExpl ?? this.contarExpl() - novas.length) + novas.length;
    if (novas.length) { this.ouvir('expl', novas); this.crateraVista(x, z, raio); }
    const achados = [];
    for (const d of this.mundo.depositosPerto(x, z, raio)) {
      const st = this.depE(d.id);
      if (st.desc) continue;
      st.desc = 1; this.e.descobertos.push(d.id); achados.push(d);
      this.ouvir('dep', { id: d.id, ...st });
    }
    return achados;
  }
  contarExpl() { let n = 0; for (const a of Object.values(this.e.expl)) for (const v of a) n += v; return n; }
  // área explorada em km²
  explorado() { if (this.nExpl === undefined) this.nExpl = this.contarExpl(); return this.nExpl * CEL_EXPL * CEL_EXPL / 1e6; }

  // ---------------- energia ----------------
  docas() {
    const out = [];
    for (const o of this.prontas()) {
      const v = VAGAS[o.tipo]; if (!v || o.hp < 0.4) continue;
      for (let k = 0; k < v; k++) {
        const off = o.tipo === 'modulo' ? [0, 10.5] : o.tipo === 'doca' ? [k ? 2.6 : -2.6, 0] : [0, 5.5];
        const c = Math.cos(o.ang), s = Math.sin(o.ang);
        out.push({ est: o, k, x: o.x + off[0] * c - off[1] * s, z: o.z + off[0] * s + off[1] * c, chave: o.id + ':' + k });
      }
    }
    return out;
  }
  docaPerto(x, z, robo) {
    const usadas = new Set(this.e.robos.filter((r) => r !== robo && r.vaga).map((r) => r.vaga));
    let melhor = null, bd = Infinity, livre = null, bl = Infinity;
    for (const d of this.docas()) {
      const dd = dist(d.x, d.z, x, z);
      if (dd < bd) { bd = dd; melhor = d; }
      if (!usadas.has(d.chave) && dd < bl) { bl = dd; livre = d; }
    }
    // prefere uma vaga livre se não for muito mais longe
    if (livre && bl < bd + 120) return livre;
    return melhor;
  }
  distDocaMaisPerto(x, z) { let b = Infinity; for (const d of this.docas()) b = Math.min(b, dist(d.x, d.z, x, z)); return b; }

  energiaCap() { return this.prontas().reduce((a, o) => a + ((ENERGIA[o.tipo]?.cap || 0) * (o.hp >= 0.4 ? 1 : 0.3)), 0); }

  tickEnergia(dt) {
    const S = this.sol;
    let prod = 0;
    for (const o of this.prontas()) {
      const en = ENERGIA[o.tipo]; if (!en?.prod) continue;
      const ef = o.hp < 0.4 ? 0.3 : 1;
      if (o.tipo === 'reator') { if ((this.e.estoque.kreep || 0) > 0.01) { prod += en.prod * ef; this.e.estoque.kreep -= 0.0015 * dt; o.ativo = true; } else o.ativo = false; }
      else prod += en.prod * S.luz * ef * (o.tipo === 'painel' ? this.mult('celulas', 0.12) : 1);
    }
    this.e.energia = Math.min(this.energiaCap(), this.e.energia + prod * dt);
    this.prodAgora = prod;
  }
  gastar(qtd) { if (this.e.energia >= qtd) { this.e.energia -= qtd; return true; } return false; }

  // ---------------- construções funcionando ----------------
  tickEstruturas(dt) {
    const E = this.e.estoque;
    const P = this.mult('processo', 0.15);
    let gasto = 0;
    const usa = (o, en) => { if (o.hp < 0.4) return false; const q = (ENERGIA[o.tipo]?.gasto || 0) * dt * en; if (this.gastar(q)) { gasto += q / dt; return true; } return false; };
    for (const o of this.prontas()) {
      let ativo = false;
      switch (o.tipo) {
        case 'fundicao': if ((E.ilmenita || 0) >= 0.3 && (E.metal || 0) < this.cap('metal') && usa(o, 1)) { const q = 0.03 * P * dt; E.ilmenita -= q * 2.2; E.metal = (E.metal || 0) + q; ativo = true; } break;
        case 'refinaria': if ((E.anortosito || 0) >= 0.3 && (E.silicio || 0) < this.cap('silicio') && usa(o, 1)) { const q = 0.025 * P * dt; E.anortosito -= q * 2.4; E.silicio = (E.silicio || 0) + q; ativo = true; } break;
        case 'vidraria': if ((E.regolito || 0) >= 1 && (E.vidro || 0) < this.cap('vidro') && (this.precisa('vidro') || (E.vidro || 0) < 60) && usa(o, 1)) { const q = 0.02 * P * dt; E.regolito -= q * 2; E.vidro = (E.vidro || 0) + q; ativo = true; } break;
        case 'extrator': {
          const d = this.mundo.deposito(o.dados.dep); const st = d && this.depE(d.id);
          if (st && st.rest > 0 && (E.agua || 0) < this.cap('agua') && usa(o, 1)) { const q = 0.02 * P * dt; st.rest -= q; E.agua = (E.agua || 0) + q; ativo = true; if (st.rest <= 0) { st.rest = 0; this.ouvir('dep', { id: d.id, ...st }); this.diario('🧊', 'O gelo desta cratera acabou. O extrator parou.'); } }
          break;
        }
        case 'eletrolise': if ((E.agua || 0) >= 0.5 && (E.combustivel || 0) < this.cap('combustivel') && usa(o, 1)) { const q = 0.015 * P * dt; E.agua -= q * 1.5; E.combustivel = (E.combustivel || 0) + q; ativo = true; } break;
        case 'estufa': if ((E.agua || 0) > 0.2 && usa(o, 1)) { E.agua -= 0.004 * dt; this.e.pesquisa.pontos += 0.01 * dt; o.dados.cresc = Math.min(1, (o.dados.cresc || 0) + dt / 3000); ativo = true; } break;
        case 'laboratorio': ativo = usa(o, 1); if (ativo) this.e.pesquisa.pontos += 0.02 * dt * this.bonusPesquisa(); break;
        case 'antena': ativo = usa(o, 1); break;
        case 'telescopio': ativo = usa(o, 1); if (ativo) this.e.pesquisa.pontos += 0.03 * dt; break;
        case 'fabrica': ativo = this.tickFabrica(o, dt, usa); break;
        case 'plataforma': ativo = this.tickPlataforma(o, dt); break;
        case 'reator': ativo = o.ativo; break;
        case 'painel': ativo = this.sol.luz > 0.05; break;
      }
      if (o.ativo !== ativo) { o.ativo = ativo; this.ouvir('est', o); }
    }
    this.gastoAgora = gasto;
    this.tickLaboratorio(dt);
  }
  bonusPesquisa() { return (this.prontas('antena').some((o) => o.hp >= 0.4) ? 1.3 : 1); }

  tickLaboratorio(dt) {
    const lab = this.prontas('laboratorio').find((o) => o.hp >= 0.4 && o.ativo);
    const e = this.e;
    if (!e.analise && e.amostras.length && lab) {
      const a = e.amostras.shift();
      e.analise = { ...a, prog: 0, lab: lab.id };
      lab.dados.analise = a.mineral; this.ouvir('est', lab);
      this.diario('🔬', `Laboratório começou a analisar a amostra de ${a.desc}.`);
    }
    if (e.analise) {
      const l = e.est.find((o) => o.id === e.analise.lab);
      if (!l || !l.ativo) return;
      e.analise.prog += dt / 90 * this.bonusPesquisa();
      if (e.analise.prog >= 1) {
        const m = e.analise.mineral, a0 = e.analise;
        delete l.dados.analise; this.ouvir('est', l);
        e.analise = null;
        e.stats.amostras++;
        if (!e.minerais[m]) {
          e.minerais[m] = 1;
          e.infoMin[m] = { t: Math.round(e.t), robo: e.analise?.robo || a0.robo || null, d: a0.d ?? null };
          const M = MINERAIS[m];
          e.pesquisa.pontos += M.pontos;
          this.diario('💎', `Descoberta! ${M.nome} (${M.formula}). ${M.texto}`);
          this.ouvir('descoberta', { mineral: m });
        } else { e.pesquisa.pontos += 8; }
      }
    }
  }

  tickFabrica(o, dt, usa) {
    const f = o.dados;
    if (!f.robo) {
      const vivos = this.e.robos.length + this.e.est.filter((x) => x.dados.robo).length;
      if (vivos >= this.maxRobos() || o.hp < 0.4) return false;
      const custo = this.custoRobo();
      if (!this.temMateriais(custo) || this.precisaMaisQueRobo()) return false;
      const tipo = this.tipoRoboNecessario();
      if (!tipo) return false;
      this.tirar(custo);
      f.robo = tipo; f.prog = 0;
      this.diario('🏭', `A fábrica começou a montar um ${ROBOS[tipo].nome}.`);
      this.ouvir('est', o);
    }
    if (!usa(o, 1)) return false;
    f.prog += dt / (TEMPO_ROBO * 1.5 * (1 + 0.5 * this.e.stats.robosFeitos)) * this.mult('processo', 0.15);
    if (f.prog >= 1) {
      const tipo = f.robo; f.robo = null; f.prog = 0;
      const c = Math.cos(o.ang), s = Math.sin(o.ang);
      const r = this.criarRobo(tipo, o.x + s * -11, o.z + c * 11);
      r.ang = o.ang;
      this.e.stats.robosFeitos++;
      this.diario('🤖', `Nasceu ${r.nome}, ${ROBOS[tipo].nome.toLowerCase()} nº ${this.e.robos.filter((x) => x.tipo === tipo).length}! Agora a colônia tem ${this.e.robos.length} robôs.`);
      this.pensar(r, `Olá! Sou ${r.nome}. Calibrando sensores e entrando na fila de tarefas.`);
      this.ouvir('nasceu', { id: r.id });
      this.e.filaBat.push({ tipo: 'robo', alvo: r.id, padrao: r.nome, desc: ROBOS[tipo].nome.toLowerCase() });
    }
    this.ouvir('estp', o);
    return true;
  }
  custoRobo() { const k = 1 + this.e.stats.robosFeitos * 0.35; return Object.fromEntries(Object.entries(CUSTO_ROBO).map(([a, b]) => [a, Math.round(b * k)])); }
  tipoRoboNecessario() {
    const pesos = { minerador: 3, construtor: 3, batedor: 1.4, drone: 1.1 };
    let melhor = null, bv = Infinity;
    for (const [t, p] of Object.entries(pesos)) {
      if (!this.tem([ROBOS[t].req])) continue;
      const n = this.e.robos.filter((r) => r.tipo === t).length;
      const v = (n + 0.5) / p;
      if (v < bv) { bv = v; melhor = t; }
    }
    return melhor;
  }
  // não gasta material em robô se a próxima construção importante está esperando esse material
  precisaMaisQueRobo() {
    const d = this.desejo;
    if (!d || d === 'painel' || d === 'doca') return false;
    const c = ESTRUTURAS[d].custo;
    const cr = this.custoRobo();
    return Object.entries(c).some(([k, v]) => (this.e.estoque[k] || 0) - (cr[k] || 0) < v);
  }

  tickPlataforma(o, dt) {
    const E = this.e.estoque, f = o.dados;
    if (!f.voo) {
      if ((E.combustivel || 0) >= 60 && (E.he3 || 0) >= 40 && o.hp >= 0.6 && !this.e.pedido) {
        E.combustivel -= 60; E.he3 -= 40;
        f.voo = Math.round(this.e.t);
        this.e.stats.foguetes++;
        this.diario('🚀', `Lançamento! Foguete nº ${this.e.stats.foguetes} partiu com 40 de hélio-3 para a Terra.`);
        this.ouvir('fx', { tipo: 'lancamento', est: o.id });
        this.ouvir('est', o);
      }
      return false;
    }
    if (this.e.t - f.voo > 90) {
      f.voo = 0; this.ouvir('est', o);
      this.e.pedido = { chega: Math.round(this.e.t + 600) };
    }
    return true;
  }

  tickPedido() {
    const p = this.e.pedido;
    if (!p || this.e.t < p.chega) return;
    this.e.pedido = null;
    const E = this.e.estoque;
    E.metal = (E.metal || 0) + 80; E.silicio = (E.silicio || 0) + 50;
    this.e.pesquisa.pontos += 150;
    const a = this.r() * Math.PI * 2;
    this.ouvir('fx', { tipo: 'capsula', x: Math.cos(a) * 30, z: Math.sin(a) * 30 });
    this.diario('📦', 'Cápsula de suprimentos da Terra pousou: +80 metal, +50 silício e dados científicos (+150 de pesquisa).');
  }

  // ---------------- pesquisa ----------------
  tickPesquisa() {
    const p = this.e.pesquisa;
    if (!p.atual) p.atual = this.escolherPesquisa();
    if (!p.atual) return;
    const custo = custoPesquisa(p.atual, this.nivel(p.atual));
    if (p.pontos >= custo) {
      p.pontos -= custo;
      const id = p.atual, P = PESQUISAS[id];
      if (P.repete) { p.niveis[id] = (p.niveis[id] || 0) + 1; this.diario('📈', `Pesquisa concluída: ${P.nome} nível ${p.niveis[id]}. ${P.desc}`); }
      else { p.feitas[id] = 1; this.diario('🧪', `Pesquisa concluída: ${P.nome}. ${P.desc}`); }
      if (id === 'autonomia') for (const r of this.e.robos) this.ouvir('robo', r);
      p.atual = this.escolherPesquisa();
    }
  }
  // opções para a próxima pesquisa (quem assiste pode votar nelas)
  opcoesPesquisa() {
    const p = this.e.pesquisa;
    const novas = Object.entries(PESQUISAS).filter(([id, P]) => !P.repete && !p.feitas[id] && id !== p.atual && this.tem(P.req));
    if (novas.length) return novas.sort((a, b) => a[1].custo - b[1].custo).slice(0, 4).map(([id]) => id);
    const rep = Object.keys(PESQUISAS).filter((id) => PESQUISAS[id].repete);
    const nv = (id) => this.nivel(id) + (id === p.atual ? 1 : 0);
    return rep.sort((a, b) => custoPesquisa(a, nv(a)) - custoPesquisa(b, nv(b))).slice(0, 4);
  }
  escolherPesquisa() {
    const ops = this.opcoesPesquisa();
    if (!ops.length) return null;
    const v = this.votoPublico?.(ops);
    if (v && ops.includes(v.id)) {
      this.diario('🗳️', `Quem está assistindo escolheu a próxima pesquisa: ${PESQUISAS[v.id].nome} (${v.n} ${v.n === 1 ? 'voto' : 'votos'}).`);
      return v.id;
    }
    return ops[0];
  }

  // ---------------- planejamento da colônia ----------------
  temMateriais(c) { return Object.entries(c).every(([k, v]) => (this.e.estoque[k] || 0) >= v); }
  tirar(c) { for (const [k, v] of Object.entries(c)) this.e.estoque[k] -= v; }
  precisa(res) { const d = this.desejo; return d && (ESTRUTURAS[d].custo[res] || 0) > (this.e.estoque[res] || 0); }

  // Próxima construção que a colônia quer (em ordem de prioridade)
  desejar() {
    const n = (t) => this.conta(t);
    const ok = (t) => this.tem(ESTRUTURAS[t].req) && this.conta(t) < 60;
    const robos = this.e.robos.length;
    const prodDia = this.prontas('painel').length * 1.5 * this.mult('celulas', 0.12) + 1.2 + this.prontas('reator').length * 6;
    const gastoPrev = this.e.est.reduce((a, o) => a + (ENERGIA[o.tipo]?.gasto || 0), 0) + robos * 0.9;
    const capE = this.e.est.reduce((a, o) => a + (ENERGIA[o.tipo]?.cap || 0), 0);
    const cheio = ['regolito', 'ilmenita', 'anortosito', 'metal', 'silicio'].some((k) => (this.e.estoque[k] || 0) > this.cap(k) * 0.8);
    if (n('painel') < 2) return 'painel';
    if (n('laboratorio') < 1) return 'laboratorio';
    if (ok('fundicao') && n('fundicao') < 1) return 'fundicao';
    if (ok('refinaria') && n('refinaria') < 1) return 'refinaria';
    if (prodDia < gastoPrev * 1.3) return 'painel';
    if (ok('bateria') && n('bateria') < 2) return 'bateria';
    if (cheio && n('silo') < 10) return 'silo';
    if (ok('fabrica') && n('fabrica') < 1) return 'fabrica';
    if (ok('bateria') && capE < gastoPrev * 500 && n('bateria') < 4 + robos) return 'bateria';
    if (robos + 1 > this.vagasTotais() * 2 && robos < MAX_ROBOS) return 'doca';
    if (ok('extrator')) {
      // conta só extratores com gelo ainda; quando uma cratera seca, a IA procura outra
      const vivos = this.e.est.filter((o) => o.tipo === 'extrator' && (!o.dados.dep || (this.depE(o.dados.dep)?.rest || 0) > 0)).length;
      const usados = new Set(this.e.est.filter((o) => o.tipo === 'extrator').map((o) => o.dados.dep));
      const livres = this.achados().filter((d) => d.tipo === 'gelo' && !usados.has(d.id) && this.depE(d.id).rest > 50).length;
      if (livres && vivos < Math.min(2 + Math.floor(robos / 5), 8)) return 'extrator';
    }
    if (ok('antena') && n('antena') < 1) return 'antena';
    if (ok('vidraria') && n('vidraria') < 1) return 'vidraria';
    if (ok('eletrolise') && n('eletrolise') < 1) return 'eletrolise';
    if (ok('reator') && n('reator') < 1 + Math.floor(robos / 7)) return 'reator';
    if (ok('posto') && this.e.t - (this.e.ultPosto || 0) > 4 * 3600 && (n('posto') < 1 || this.e.t - (this.longeDemais || -1e9) < 900 || this.e.t - (this.e.ultPosto || 0) > 10 * 3600) && this.e.est.every((o) => o.tipo !== 'posto' || o.pronta) && this.lugarPosto()) return 'posto';
    if (ok('estufa') && (this.e.estoque.agua || 0) >= 30 && n('estufa') < 1 + Math.floor(robos / 6)) return 'estufa';
    if (ok('telescopio') && n('telescopio') < 1) return 'telescopio';
    if (ok('plataforma') && n('plataforma') < 1) return 'plataforma';
    if (n('fundicao') && n('fundicao') < 1 + Math.floor(robos / 6)) return 'fundicao';
    if (n('refinaria') && n('refinaria') < 1 + Math.floor(robos / 7)) return 'refinaria';
    if (prodDia < gastoPrev * 1.8 && n('painel') < 80) return 'painel';
    if (ok('bateria') && capE < gastoPrev * 900 && n('bateria') < 6 + robos) return 'bateria';
    if (ok('habitat') && n('habitat') < Math.min(40, 1 + Math.floor(robos * 1.5)) && this.e.est.every((o) => o.tipo !== 'habitat' || o.pronta)) return 'habitat';
    if (robos >= 4 && n('silo') < 3) return 'silo';
    return null;
  }

  tickPlano() {
    this.desejo = this.e.est.length < MAX_ESTRUT ? this.desejar() : null;
    const abertas = this.e.est.filter((o) => !o.pronta).length;
    const max = 1 + Math.floor(this.e.robos.length / 3);
    if (this.desejo && abertas < max) {
      const t = this.desejo, c = ESTRUTURAS[t].custo;
      if (this.temMateriais(c)) {
        const lugar = this.escolherLugar(t);
        if (lugar) {
          this.tirar(c);
          const o = this.criarEstrutura(t, lugar.x, lugar.z, lugar.ang);
          o.naBase = { ...c };
          if (lugar.dep) o.dados.dep = lugar.dep;
          if (t === 'posto') this.e.ultPosto = this.e.t;
          if (!somaObj(o.naBase)) o.naBase = {};
          this.diario('📐', `Nova obra: ${ESTRUTURAS[t].nome}. ${ESTRUTURAS[t].desc}`);
          this.ouvir('est', o);
        } else if (t === 'posto') this.semLugarPosto = this.e.t;
      }
    }
    this.tickPesquisa();
  }

  livreAli(x, z, rr, tipo) {
    for (const o of this.e.est) {
      const folga = (tipo === 'painel' && o.tipo === 'painel') ? 1.4 : 4.5;
      if (dist(x, z, o.x, o.z) < rr + ESTRUTURAS[o.tipo].r + folga) return false;
    }
    for (const d of this.mundo.depositosPerto(x, z, rr + 12)) if (d.tipo !== 'gelo') return false;
    const h0 = this.alt(x, z);
    for (let k = 0; k < 8; k++) {
      const a = k * Math.PI / 4;
      if (Math.abs(this.alt(x + Math.cos(a) * rr, z + Math.sin(a) * rr) - h0) > 0.9 + rr * 0.06) return false;
    }
    // não fica no caminho da doca do módulo
    if (dist(x, z, 0, 10.5) < rr + 4) return false;
    return true;
  }

  escolherLugar(tipo) {
    const rr = ESTRUTURAS[tipo].r;
    if (tipo === 'extrator') {
      const usados = new Set(this.e.est.filter((o) => o.tipo === 'extrator').map((o) => o.dados.dep));
      const d = this.achados().filter((d) => d.tipo === 'gelo' && this.depE(d.id).rest > 50 && !usados.has(d.id))
        .sort((a, b) => Math.hypot(a.x, a.z) - Math.hypot(b.x, b.z))[0];
      return d ? { x: d.x, z: d.z + 2, ang: 0, dep: d.id } : null;
    }
    if (tipo === 'posto') return this.lugarPosto();
    const [ax, az] = ANCORAS[SETOR[tipo]] || [0, 0];
    const passo = tipo === 'painel' ? 7.5 : 4;
    let melhor = null, bv = Infinity;
    for (let raio = 0; raio < 260; raio += passo) {
      const nAng = Math.max(1, Math.round(raio * 2 * Math.PI / passo));
      for (let k = 0; k < nAng; k++) {
        const a = k / nAng * Math.PI * 2;
        let x = ax + Math.cos(a) * raio, z = az + Math.sin(a) * raio;
        if (tipo === 'painel') { x = Math.round(x / 7.5) * 7.5; z = Math.round(z / 7.5) * 7.5; }
        const v = dist(x, z, ax, az) + Math.hypot(x, z) * 0.25;
        if (v >= bv) continue;
        if (Math.hypot(x, z) < 9 + rr + 6) continue;
        if (!this.livreAli(x, z, rr, tipo)) continue;
        bv = v; melhor = { x, z, ang: tipo === 'painel' ? 0 : Math.atan2(-x, -z) + Math.PI };
      }
      if (melhor) break;
    }
    return melhor;
  }

  lugarPosto() {
    if (this.semLugarPosto && this.e.t - this.semLugarPosto < 600) return null;
    if (this.cachePosto && this.e.t - this.cachePosto.t < 30) return this.cachePosto.v;
    const docas = this.prontas().filter((o) => VAGAS[o.tipo]).concat(this.e.est.filter((o) => o.tipo === 'posto' && !o.pronta));
    if (!docas.length) return null;
    const rr = rng(Math.floor(this.e.t) + 7);
    const pertoDe = (x, z) => { let b = null, bd = Infinity; for (const q of docas) { const d = dist(q.x, q.z, x, z); if (d < bd) { bd = d; b = q; } } return [b, bd]; };
    // 1) acha o ponto ainda desconhecido mais perto da rede de docas (a fronteira)
    let alvo = null, ad = Infinity;
    for (let k = 0; k < 400; k++) {
      const o = docas[Math.floor(rr() * docas.length)];
      const a = rr() * Math.PI * 2, R = 150 + rr() * 650;
      const x = o.x + Math.cos(a) * R, z = o.z + Math.sin(a) * R;
      if (this.explorada(x, z)) continue;
      const [, d] = pertoDe(x, z);
      if (d < ad) { ad = d; alvo = [x, z]; }
    }
    let v = null;
    if (alvo) {
      // 2) o posto fica entre a doca mais perto e a fronteira
      const [o] = pertoDe(alvo[0], alvo[1]);
      const ang = Math.atan2(alvo[1] - o.z, alvo[0] - o.x);
      for (const R of [380, 330, 290, 250, 220]) {
        const x = o.x + Math.cos(ang) * R, z = o.z + Math.sin(ang) * R;
        if (pertoDe(x, z)[1] < 200) continue;
        for (let t = 0; t < 25 && !v; t++) {
          const px = x + (t % 5 - 2) * 10, pz = z + (Math.floor(t / 5) - 2) * 10;
          if (this.andavel(px, pz) && this.livreAli(px, pz, 4, 'posto')) v = { x: px, z: pz, ang: Math.atan2(-px, -pz) };
        }
        if (v) break;
      }
    }
    this.cachePosto = { t: this.e.t, v };
    return v;
  }

  // demanda de mineração: o que falta para a próxima obra e para manter o armazém abastecido
  demandas() {
    const E = this.e.estoque, out = [];
    const quer = (res, q) => { if ((E[res] || 0) < q) out.push(res); };
    const d = this.desejo;
    const conv = (res) => res === 'metal' ? (this.prontas('fundicao').length ? 'ilmenita' : null) : res === 'silicio' ? (this.prontas('refinaria').length ? 'anortosito' : null) : res === 'vidro' ? 'regolito' : (MINERAVEL[res] ? res : null);
    if (d) for (const [res, q] of Object.entries(ESTRUTURAS[d].custo)) if ((E[res] || 0) < q) { const m = conv(res); if (m) out.push(m); if (res === 'metal' && this.e.minerais.ferro) out.push('ferro'); }
    if ((E.metal || 0) < 70 && this.prontas('fundicao').length) quer('ilmenita', 50);
    if ((E.silicio || 0) < 60 && this.prontas('refinaria').length) quer('anortosito', 50);
    if (this.prontas('fabrica').length) { quer('ilmenita', 70); quer('anortosito', 50); }
    quer('regolito', 60);
    if (this.prontas('reator').length || this.tem(['t:reator'])) quer('kreep', 40);
    if (this.prontas('plataforma').length) quer('he3', 50);
    return [...new Set(out)].filter((m) => m === 'regolito' || m === 'ferro' ? (m === 'regolito' || this.e.minerais.ferro) : this.e.minerais[m]);
  }

  // ---------------- robôs: decisão ----------------
  decidir(r) {
    const T = ROBOS[r.tipo];
    const bat = r.bat / this.batMax(r);
    const S = this.sol;
    const doca = this.docaPerto(r.x, r.z, r);
    const dDoca = doca ? dist(r.x, r.z, doca.x, doca.z) : 0;
    r.alvo = null; r.cargaObra = r.cargaObra && this.e.est.find((o) => o.id === r.cargaObra && !o.pronta) ? r.cargaObra : null;

    // 1. bateria
    const reserva = dDoca * this.gastoMetro(r) * 1.3 + this.batMax(r) * 0.12;
    if (r.bat < reserva || bat < 0.2) return this.planoRecarga(r, doca, `Bateria em ${Math.round(bat * 100)}%. Voltando para a doca (${Math.round(dDoca)} m) antes que acabe.`);
    // noite sem energia guardada: hiberna na doca
    if (!S.dia && this.e.energia < 6 && bat < 0.55 && !T.voa) return this.planoRecarga(r, doca, 'Noite lunar e a rede está sem energia. Vou hibernar na doca, com o aquecedor ligado, até o Sol nascer.', true);

    // 2. carga que precisa ir para algum lugar
    if (r.amostra) return this.planoEntregarAmostra(r);
    if (somaObj(r.carga) > 0.5 && !r.cargaObra) return this.planoDescarregar(r);
    if (r.cargaObra) { const o = this.e.est.find((x) => x.id === r.cargaObra); if (o) return this.planoEntregarObra(r, o); }

    const papel = r.tipo;
    const ordem = papel === 'minerador' ? ['reparo', 'minerar', 'obra', 'amostra', 'explorar', 'estoque']
      : papel === 'construtor' ? ['reparo', 'obra', 'minerar', 'amostra', 'estoque', 'explorar']
      : papel === 'batedor' || papel === 'drone' ? ['amostra', 'explorar', 'reparo', 'obra', 'minerar']
      : ['reparo', 'obra', 'amostra', 'minerar', 'explorar', 'estoque'];
    for (const o of ordem) {
      const p = this['plano_' + o]?.(r);
      if (p) return p;
    }
    // nada para fazer: completa a bateria, faz ronda de inspeção ou estaciona
    if (bat < 0.9 && doca) return this.planoRecarga(r, doca, 'Tudo em dia por aqui. Vou completar a bateria na doca.');
    if (this.r() < 0.6) { const p = this.plano_ronda(r); if (p) return p; }
    const a = r.id * 2.399, R = 24 + (r.id % 4) * 5;
    r.tarefa = 'Estacionado'; this.pensar(r, 'Sem tarefas agora. Estacionado ao lado da base, esperando a próxima missão.');
    return [{ f: 'ir', x: Math.cos(a) * R, z: Math.sin(a) * R }, { f: 'esperar', s: 40 + this.r() * 40 }];
  }

  planoRecarga(r, doca, txt, hibernar = false) {
    this.pensar(r, txt);
    r.tarefa = hibernar ? 'Hibernando' : 'Recarregando';
    if (!doca) return [{ f: 'esperar', s: 10, acao: A.recarregar }];
    r.vaga = doca.chave;
    return [{ f: 'ir', x: doca.x, z: doca.z, perto: 0.6 }, { f: 'recarregar', vaga: doca.chave, est: doca.est.id, hib: hibernar }];
  }

  armazemPerto(x, z) {
    let b = null, bd = Infinity;
    for (const o of this.prontas()) if (ARMAZEM[o.tipo]) { const d = dist(o.x, o.z, x, z); if (d < bd) { bd = d; b = o; } }
    return b;
  }
  pontoJunto(o, x, z, folga = 2.5) {
    const rr = ESTRUTURAS[o.tipo].r + folga;
    const a = Math.atan2(z - o.z, x - o.x);
    return { x: o.x + Math.cos(a) * rr, z: o.z + Math.sin(a) * rr };
  }

  planoDescarregar(r) {
    const a = this.armazemPerto(r.x, r.z); if (!a) return null;
    const p = this.pontoJunto(a, r.x, r.z);
    const o = Object.entries(r.carga).filter(([, v]) => v > 0.5).map(([k, v]) => `${Math.round(v)} de ${RECURSOS[k]?.nome.toLowerCase() || k}`).join(', ');
    this.pensar(r, `Caçamba com ${o}. Levando para o ${ESTRUTURAS[a.tipo].nome.toLowerCase()}.`);
    r.tarefa = 'Levando carga ao armazém';
    return [{ f: 'ir', x: p.x, z: p.z }, { f: 'virar', x: a.x, z: a.z }, { f: 'descarregar', est: a.id }];
  }

  planoEntregarAmostra(r) {
    const lab = this.prontas('laboratorio')[0] || this.prontas('modulo')[0];
    const p = this.pontoJunto(lab, r.x, r.z);
    this.pensar(r, `Levando a amostra de ${r.amostra.desc} para ${lab.tipo === 'laboratorio' ? 'o laboratório analisar' : 'guardar no módulo até o laboratório ficar pronto'}.`);
    r.tarefa = 'Levando amostra';
    return [{ f: 'ir', x: p.x, z: p.z }, { f: 'virar', x: lab.x, z: lab.z }, { f: 'entregarAmostra' }];
  }

  planoEntregarObra(r, o) {
    const p = this.pontoJunto(o, r.x, r.z, 2);
    this.pensar(r, `Levando material para a obra: ${ESTRUTURAS[o.tipo].nome.toLowerCase()}.`);
    r.tarefa = 'Abastecendo obra';
    return [{ f: 'ir', x: p.x, z: p.z }, { f: 'virar', x: o.x, z: o.z }, { f: 'entregarObra', est: o.id }];
  }

  plano_reparo(r) {
    if (ROBOS[r.tipo].obra <= 0) return null;
    const ocup = new Set(this.e.robos.filter((x) => x !== r && x.alvo?.reparo).map((x) => x.alvo.reparo));
    const o = this.e.est.filter((o) => o.pronta && o.hp < 0.999 && !ocup.has(o.id)).sort((a, b) => dist(a.x, a.z, r.x, r.z) - dist(b.x, b.z, r.x, r.z))[0];
    if (!o || !this.alcanca(r, o.x, o.z)) return null;
    r.alvo = { reparo: o.id };
    const p = this.pontoJunto(o, r.x, r.z, 1.8);
    this.pensar(r, `${ESTRUTURAS[o.tipo].nome} danificado (${Math.round(o.hp * 100)}%). Indo soldar as placas.`);
    r.tarefa = 'Consertando';
    return [{ f: 'ir', x: p.x, z: p.z }, { f: 'virar', x: o.x, z: o.z }, { f: 'reparar', est: o.id }];
  }

  plano_obra(r) {
    if (ROBOS[r.tipo].obra <= 0) return null;
    const obras = this.e.est.filter((o) => !o.pronta).sort((a, b) => a.id - b.id);
    for (const o of obras) {
      const naBase = somaObj(o.naBase);
      const nos = this.e.robos.filter((x) => x !== r && x.alvo?.obra === o.id).length;
      if (naBase > 0.01 && nos < 2) {
        const a = this.armazemPerto(o.x, o.z); if (!a) continue;
        r.alvo = { obra: o.id };
        const p = this.pontoJunto(a, r.x, r.z);
        this.pensar(r, `Obra nova: ${ESTRUTURAS[o.tipo].nome.toLowerCase()}. Vou buscar ${Object.entries(o.naBase).filter(([, v]) => v > 0).map(([k, v]) => `${Math.ceil(v)} de ${RECURSOS[k].nome.toLowerCase()}`).join(', ')} no armazém.`);
        r.tarefa = 'Buscando material';
        return [{ f: 'ir', x: p.x, z: p.z }, { f: 'virar', x: a.x, z: a.z }, { f: 'pegarObra', est: o.id }];
      }
      if (naBase <= 0.01 && !o.transito && nos < 3) {
        r.alvo = { obra: o.id };
        const p = this.pontoJunto(o, r.x, r.z, 1.6);
        this.pensar(r, o.prog > 0 ? `Continuando a construção: ${ESTRUTURAS[o.tipo].nome.toLowerCase()} (${Math.round(o.prog * 100)}%).` : `Material entregue. Começando a imprimir ${ESTRUTURAS[o.tipo].nome.toLowerCase()} com regolito sinterizado.`);
        r.tarefa = 'Construindo';
        return [{ f: 'ir', x: p.x, z: p.z }, { f: 'virar', x: o.x, z: o.z }, { f: 'construir', est: o.id }];
      }
    }
    return null;
  }

  alcanca(r, x, z) {
    const ida = dist(r.x, r.z, x, z) * 1.25, volta = this.distDocaMaisPerto(x, z) * 1.25;
    return (ida + volta) * this.gastoMetro(r) + 25 < r.bat;
  }

  plano_amostra(r) {
    if (!ROBOS[r.tipo].carga) return null;
    const conhecidas = new Set([...Object.keys(this.e.minerais), ...this.e.amostras.map((a) => a.mineral), this.e.analise?.mineral, ...this.e.robos.filter((x) => x !== r).map((x) => x.amostra?.mineral || x.alvo?.amostra)]);
    const cand = this.achados().filter((d) => !conhecidas.has(d.tipo) && this.alcanca(r, d.x, d.z))
      .sort((a, b) => dist(a.x, a.z, r.x, r.z) - dist(b.x, b.z, r.x, r.z));
    const d = cand[0]; if (!d) return null;
    r.alvo = { amostra: d.tipo, dep: d.id };
    const a = Math.atan2(r.z - d.z, r.x - d.x);
    this.pensar(r, `Achei ${this.descDep(d)} a ${Math.round(dist(d.x, d.z, r.x, r.z))} m. Vou coletar uma amostra com o braço para o laboratório.`);
    r.tarefa = 'Coletando amostra';
    return [{ f: 'ir', x: d.x + Math.cos(a) * 3.2, z: d.z + Math.sin(a) * 3.2 }, { f: 'virar', x: d.x, z: d.z }, { f: 'amostra', dep: d.id }];
  }
  descDep(d) { const t = { ilmenita: 'rocha escura e metálica', anortosito: 'rocha clara das terras altas', gelo: 'cristais brilhando no fundo da cratera', kreep: 'rocha marrom com leve radioatividade', he3: 'regolito com leitura estranha de gás', ferro: 'pedaços de metal de um meteorito', olivina: 'cristais verde-oliva', vidro: 'contas de vidro alaranjado', armalcolita: 'cristais escuros e raros', troilita: 'grãos dourados de brilho metálico', apatita: 'cristais esverdeados translúcidos', espinelio: 'uma rocha rosada', piroxferroita: 'cristais amarelados', zircao: 'grãos vermelhos minúsculos', tranquilitita: 'agulhas avermelhadas', changesita: 'cristais incolores muito raros', rochaTerra: 'uma rocha que não parece lunar' }; return t[d.tipo] || 'algo diferente'; }

  plano_minerar(r) {
    if (ROBOS[r.tipo].broca <= 0) return null;
    const dem = this.demandas();
    if (!dem.length) return null;
    // uma demanda que ninguém está atendendo, de preferência
    const ocupados = this.e.robos.filter((x) => x !== r && x.alvo?.minerar).map((x) => x.alvo.minerar);
    const ordem = dem.slice().sort((a, b) => ocupados.filter((x) => x === a).length - ocupados.filter((x) => x === b).length);
    for (const res of ordem) {
      if (ocupados.filter((x) => x === res).length >= 2 && r.tipo !== 'minerador') continue;
      if (res === 'regolito') {
        const p = this.lugarRegolito(r);
        r.alvo = { minerar: 'regolito' };
        this.pensar(r, this.desejo && this.precisa('regolito') ? `Preciso de regolito para ${ESTRUTURAS[this.desejo].nome.toLowerCase()}. Vou escavar aqui perto da base.` : 'Escavando regolito para o estoque da base.');
        r.tarefa = 'Escavando regolito';
        return [{ f: 'ir', x: p.x, z: p.z }, { f: 'minerar', res: 'regolito' }];
      }
      const usados = this.e.robos.filter((x) => x !== r && x.alvo?.dep).map((x) => x.alvo.dep);
      const d = this.achados().filter((d) => d.tipo === res && this.depE(d.id).rest > 1 && usados.filter((u) => u === d.id).length < 2 && this.alcanca(r, d.x, d.z))
        .sort((a, b) => dist(a.x, a.z, 0, 0) + dist(a.x, a.z, r.x, r.z) * 0.5 - dist(b.x, b.z, 0, 0) - dist(b.x, b.z, r.x, r.z) * 0.5)[0];
      if (!d) continue;
      r.alvo = { minerar: res, dep: d.id };
      const a = Math.atan2(r.z - d.z, r.x - d.x) + (this.r() - 0.5) * 0.8;
      const pq = this.desejo && Object.keys(ESTRUTURAS[this.desejo].custo).find((k) => this.precisa(k));
      this.pensar(r, pq ? `Falta ${RECURSOS[pq].nome.toLowerCase()} para ${ESTRUTURAS[this.desejo].nome.toLowerCase()}. Vou minerar ${RECURSOS[res].nome.toLowerCase()} a ${Math.round(dist(d.x, d.z, r.x, r.z))} m.` : `Estoque de ${RECURSOS[MINERAVEL[res]].nome.toLowerCase()} baixo. Indo minerar ${RECURSOS[res].nome.toLowerCase()}.`);
      r.tarefa = 'Minerando ' + RECURSOS[res].nome.toLowerCase();
      return [{ f: 'ir', x: d.x + Math.cos(a) * 3.4, z: d.z + Math.sin(a) * 3.4 }, { f: 'virar', x: d.x, z: d.z }, { f: 'minerar', res, dep: d.id }];
    }
    return null;
  }
  plano_ronda(r) {
    const l = this.prontas().filter((o) => o.tipo !== 'painel' && dist(o.x, o.z, r.x, r.z) < 400);
    if (!l.length) return null;
    const o = l[Math.floor(this.r() * l.length)];
    const p = this.pontoJunto(o, r.x + (this.r() - 0.5) * 20, r.z + (this.r() - 0.5) * 20, 3);
    r.tarefa = 'Ronda de inspeção';
    this.pensar(r, `Ronda de inspeção: conferindo ${ESTRUTURAS[o.tipo].nome.toLowerCase()} com o scanner.`);
    return [{ f: 'ir', x: p.x, z: p.z }, { f: 'virar', x: o.x, z: o.z }, { f: 'escanear', inspecao: o.id }];
  }
  plano_estoque(r) {
    if (ROBOS[r.tipo].broca <= 0) return null;
    if ((this.e.estoque.regolito || 0) > this.cap('regolito') * 0.7) return null;
    const p = this.lugarRegolito(r);
    r.alvo = { minerar: 'regolito' };
    this.pensar(r, 'Sem obra agora. Vou juntar regolito para as próximas construções.');
    r.tarefa = 'Escavando regolito';
    return [{ f: 'ir', x: p.x, z: p.z }, { f: 'minerar', res: 'regolito' }];
  }
  lugarRegolito(r) {
    for (let t = 0; t < 40; t++) {
      const a = this.r() * Math.PI * 2, d = 35 + this.r() * 45;
      const x = Math.cos(a) * d, z = Math.sin(a) * d;
      if (this.e.est.every((o) => dist(o.x, o.z, x, z) > ESTRUTURAS[o.tipo].r + 6) && this.mundo.inclinacao(x, z) < 0.2) return { x, z };
    }
    return { x: -30, z: -30 };
  }

  plano_explorar(r) {
    if (r.tipo !== 'batedor' && r.tipo !== 'drone' && r.tipo !== 'selene') {
      const exploradores = this.e.robos.filter((x) => x !== r && x.alvo?.explorar).length;
      if (exploradores >= Math.max(1, Math.floor(this.e.robos.length / 5))) return null;
    }
    const raio = ROBOS[r.tipo].scan;
    const outros = this.e.robos.filter((x) => x !== r && x.alvo?.explorar).map((x) => x.alvo.explorar);
    let melhor = null, bv = Infinity;
    const alcance = Math.max(60, (r.bat - 25) / this.gastoMetro(r) / 2.6);
    for (let q = 0; q < 500; q++) {
      const a = this.r() * Math.PI * 2, d = 30 + Math.sqrt(this.r()) * Math.min(alcance, 900);
      const x = r.x + Math.cos(a) * d, z = r.z + Math.sin(a) * d;
      if (this.explorada(x, z)) continue;
      const dr = dist(x, z, r.x, r.z), dd = this.distDocaMaisPerto(x, z);
      if ((dr * 1.3 + dd * 1.3) * this.gastoMetro(r) + 22 > r.bat) continue;
      if (outros.some(([ox, oz]) => dist(ox, oz, x, z) < raio * 2.2)) continue;
      if (!ROBOS[r.tipo].voa && !this.andavel(x, z)) continue;
      // prefere a fronteira (perto do que já conhece) e perto de uma doca
      const v = dr + dd * 0.7 + this.r() * 25;
      if (v < bv) { bv = v; melhor = [x, z]; }
    }
    if (!melhor) { this.longeDemais = this.e.t; return null; }
    r.alvo = { explorar: melhor };
    const km2 = this.explorado().toFixed(2).replace('.', ',');
    const dirs = ['leste', 'sudeste', 'sul', 'sudoeste', 'oeste', 'noroeste', 'norte', 'nordeste'];
    const dir = dirs[((Math.round(Math.atan2(melhor[1] - r.z, melhor[0] - r.x) / (Math.PI / 4)) % 8) + 8) % 8];
    const falta = this.mineraisFaltando();
    this.pensar(r, falta ? `Já mapeamos ${km2} km². Ainda não achei ${falta}. Vou investigar a região ${dir}.` : `Já mapeamos ${km2} km². Seguindo para ${dir} para escanear terreno novo.`);
    r.tarefa = 'Explorando';
    return [{ f: 'ir', x: melhor[0], z: melhor[1], scan: true }, { f: 'escanear' }];
  }
  mineraisFaltando() {
    const achou = new Set(this.achados().map((d) => d.tipo));
    const quero = ['ilmenita', 'anortosito', 'gelo', 'kreep', 'he3'].filter((t) => !achou.has(t));
    const nomes = { ilmenita: 'minério de metal', anortosito: 'rocha com silício', gelo: 'gelo', kreep: 'tório (KREEP)', he3: 'hélio-3' };
    return quero.length ? nomes[quero[0]] : null;
  }

  // ---------------- robôs: execução ----------------
  tickRobo(r, dt) {
    const T = ROBOS[r.tipo];
    const S = this.sol;
    // painel solar pequeno do próprio robô
    if (!T.voa) r.bat = Math.min(this.batMax(r), r.bat + 0.12 * S.luz * dt);
    if (!T.voa && this.emTempestade()) {
      if (r.tarefaAntes == null) { r.tarefaAntes = r.tarefa || ''; r.tarefa = 'Modo seguro'; r.acao = A.hibernar; this.pensar(r, 'Tempestade solar! Desliguei a eletrônica sensível e virei os painéis. Espero as partículas passarem.'); this.ouvir('robo', r); }
      r.acao = A.hibernar;
      return;
    }
    if (!r.plano || !r.plano.length) { r.plano = this.decidir(r); r.prog = 0; r.caminho = null; this.ouvir('robo', r); }
    const p = r.plano[0];
    if (!p) return;
    const fim = () => { r.plano.shift(); r.prog = 0; r.caminho = null; if (!r.plano.length) { r.acao = A.parado; } };
    const aborta = () => { r.plano = []; r.prog = 0; r.caminho = null; r.acao = A.parado; };
    const drena = (q) => { r.bat = Math.max(0, r.bat - q * dt); };

    switch (p.f) {
      case 'esperar':
        r.acao = p.acao ?? A.parado; drena(0.02);
        p.s -= dt; if (p.s <= 0) fim();
        break;
      case 'ir': {
        const voa = T.voa;
        if (!r.caminho) { r.caminho = voa ? [[p.x, p.z]] : this.caminho(r.x, r.z, p.x, p.z); r.ci = 0; }
        const alvo = r.caminho[r.ci];
        if (!alvo) { fim(); break; }
        let dx = alvo[0] - r.x, dz = alvo[1] - r.z, d = Math.hypot(dx, dz);
        const ultimo = r.ci === r.caminho.length - 1;
        if (d < (ultimo ? (p.perto ?? 1.2) : 3)) { r.ci++; r.bloq = 0; if (r.ci >= r.caminho.length) fim(); break; }
        const fimC = r.caminho[r.caminho.length - 1];
        // destino ocupado por outro robô parado: na doca espera a vez; nos outros lugares encosta ao lado
        if (!voa && ultimo && d < 9) {
          const R0 = this.raioRobo(r);
          const outro = this.e.robos.find((x) => x !== r && !ROBOS[x.tipo].voa && dist(x.x, x.z, alvo[0], alvo[1]) < R0 + this.raioRobo(x) * 0.9 && x.plano?.[0]?.f !== 'ir');
          if (outro) {
            if (p.perto != null) { if (d < R0 * 2.6 + 0.6) { r.acao = A.parado; r.espera = (r.espera || 0) + dt; if (r.espera > 40) { r.espera = 0; r.vaga = null; aborta(); } break; } }
            else if ((p.desv || 0) < 4) {
              p.desv = (p.desv || 0) + 1;
              const k = Math.hypot(dx, dz) || 1, lado = p.desv % 2 ? 1 : -1, off = (R0 + this.raioRobo(outro)) * 1.15 * Math.ceil(p.desv / 2);
              alvo[0] += -dz / k * off * lado; alvo[1] += dx / k * off * lado; p.x = alvo[0]; p.z = alvo[1];
              dx = alvo[0] - r.x; dz = alvo[1] - r.z; d = Math.hypot(dx, dz);
            }
          }
        }
        let angAlvo = Math.atan2(dx, dz);
        let obsInfo = null;
        if (!voa && !(r.fantasma > this.e.t)) {
          obsInfo = this.desviar(r, angAlvo, fimC[0], fimC[1], Math.min(d + 0.3, Math.max(4, this.vel(r) * dt + 2.5)));
          if (obsInfo.bloqueado) {
            // cercado: gira procurando saída; se demorar, passa assim mesmo (não fica preso para sempre)
            r.bloq = (r.bloq || 0) + dt;
            r.ang += (r.lado || 1) * 0.9 * dt; r.acao = A.parado;
            if (r.bloq > 7) { r.bloq = 0; r.fantasma = this.e.t + 4; this.e.stats.fantasmas++; }
            break;
          }
          angAlvo = obsInfo.ang;
        }
        let da = angAlvo - r.ang; while (da > Math.PI) da -= 2 * Math.PI; while (da < -Math.PI) da += 2 * Math.PI;
        const giro = (voa ? 3 : 1.4) * dt;
        r.ang += Math.max(-giro, Math.min(giro, da));
        const incl = voa ? 0 : this.mundo.inclinacao(r.x, r.z);
        const v = this.vel(r) * (Math.abs(da) > 0.9 ? 0.25 : 1) * (1 - Math.min(0.55, incl * 0.8)) * (obsInfo?.desvio ? 0.75 : 1);
        const passo = Math.min(d, v * dt);
        const nx = r.x + Math.sin(r.ang) * passo, nz = r.z + Math.cos(r.ang) * passo;
        if (obsInfo && obsInfo.obs.length && this.bate(r.x, r.z, nx, nz, obsInfo.obs, obsInfo.R0)) { r.acao = A.parado; r.bloq = (r.bloq || 0) + dt; if (r.bloq > 7) { r.bloq = 0; r.fantasma = this.e.t + 4; this.e.stats.fantasmas++; } break; }
        r.bloq = Math.max(0, (r.bloq || 0) - dt * 0.5);
        r.x = nx; r.z = nz;
        r.km += passo / 1000; this.e.stats.km += passo / 1000;
        if (!voa) { this.marcarTrafego(r); this.marcarRastro(r); }
        r.acao = voa ? A.voar : A.andar;
        drena(this.gastoMetro(r) * this.vel(r) * (1 + incl));
        if (p.scan) { r.scanT = (r.scanT || 0) + dt; if (r.scanT > 1.5) { r.scanT = 0; this.achar(r, this.revelar(r.x, r.z, Math.min(22, T.scan * 0.3))); } }
        // conferir bateria no caminho
        if (r.bat < this.batMax(r) * 0.1 && !r.plano.some((q) => q.f === 'recarregar')) aborta();
        break;
      }
      case 'virar': {
        const ang = Math.atan2(p.x - r.x, p.z - r.z);
        let da = ang - r.ang; while (da > Math.PI) da -= 2 * Math.PI; while (da < -Math.PI) da += 2 * Math.PI;
        const g = 1.6 * dt; r.ang += Math.max(-g, Math.min(g, da)); r.acao = A.parado;
        if (Math.abs(da) < 0.05) fim();
        break;
      }
      case 'escanear':
        r.acao = A.escanear; drena(0.1);
        r.prog += dt / 8;
        if (r.prog >= 1) {
          this.achar(r, this.revelar(r.x, r.z, T.scan));
          if (p.inspecao) { const o = this.e.est.find((x) => x.id === p.inspecao); if (o && this.r() < 0.06) { o.hp = Math.max(0.5, o.hp - 0.08); this.pensar(r, `Achei desgaste nas placas de ${ESTRUTURAS[o.tipo].nome.toLowerCase()}. Vou registrar para conserto.`); this.ouvir('est', o); } }
          fim();
        }
        break;
      case 'recarregar': {
        const vagaOk = this.docas().find((d) => d.chave === p.vaga);
        if (!vagaOk) { r.vaga = null; aborta(); break; }
        const ocupada = this.e.robos.some((x) => x !== r && x.vaga === p.vaga && x.acao === A.recarregar || x !== r && x.vaga === p.vaga && x.acao === A.hibernar);
        if (ocupada) { r.acao = A.parado; r.prog += dt; if (r.prog > 20) { r.vaga = null; aborta(); } break; }
        const taxa = 3.2 * dt * (this.impulsoAtivo() ? 1.5 : 1);
        const max = this.batMax(r);
        if (this.gastar(Math.min(taxa, max - r.bat))) r.bat = Math.min(max, r.bat + taxa);
        const hib = !this.sol.dia && this.e.energia < 1;
        r.acao = hib || p.hib ? A.hibernar : A.recarregar;
        if (r.bat >= max * 0.97 || (p.hib && this.sol.dia) || (!hib && p.hib && r.bat > max * 0.6)) {
          if (p.hib && this.sol.dia) this.pensar(r, 'Amanheceu! Painéis recebendo luz de novo. Voltando ao trabalho.');
          r.vaga = null; fim();
        }
        break;
      }
      case 'descarregar': case 'entregarAmostra': case 'entregarObra': case 'pegarObra': {
        r.acao = p.f === 'pegarObra' ? A.pegar : A.descarregar; drena(0.05);
        r.prog += dt / 4;
        if (r.prog < 1) break;
        if (p.f === 'descarregar') {
          for (const [k, v] of Object.entries(r.carga)) { this.e.estoque[k] = Math.min(this.cap(k), (this.e.estoque[k] || 0) + v); }
          r.carga = {};
        } else if (p.f === 'entregarAmostra') {
          this.e.amostras.push(r.amostra);
          r.st.amostras++; r.hoje.amostras++;
          this.diario('🧺', `${r.nome} entregou uma amostra de ${r.amostra.desc}${this.prontas('laboratorio').length ? ' no laboratório' : ' no módulo de pouso'}.`);
          r.amostra = null;
        } else if (p.f === 'pegarObra') {
          const o = this.e.est.find((x) => x.id === p.est);
          if (o && !o.pronta) {
            let cabe = this.cargaMax(r) - somaObj(r.carga);
            for (const [k, v] of Object.entries(o.naBase)) { const q = Math.min(v, cabe); if (q <= 0) continue; o.naBase[k] -= q; r.carga[k] = (r.carga[k] || 0) + q; cabe -= q; if (o.naBase[k] < 0.01) delete o.naBase[k]; }
            o.transito++; r.cargaObra = o.id;
            r.plano.push(...this.planoEntregarObra(r, o));
          }
        } else if (p.f === 'entregarObra') {
          const o = this.e.est.find((x) => x.id === p.est);
          if (o) { for (const [k, v] of Object.entries(r.carga)) o.noLocal[k] = (o.noLocal[k] || 0) + v; o.transito = Math.max(0, o.transito - 1); this.ouvir('est', o); }
          r.carga = {}; r.cargaObra = null;
        }
        this.ouvir('robo', r);
        fim();
        break;
      }
      case 'amostra': {
        r.acao = A.amostra; drena(0.12);
        r.prog += dt / 9;
        if (r.prog >= 1) {
          const d = this.mundo.deposito(p.dep);
          r.amostra = { mineral: d.tipo, dep: d.id, desc: this.descDep(d), robo: r.nome, d: Math.round(Math.hypot(d.x, d.z)) };
          this.pensar(r, `Amostra guardada no compartimento lacrado. Agora é com o laboratório.`);
          fim(); this.ouvir('robo', r);
        }
        break;
      }
      case 'minerar': {
        const cheio = somaObj(r.carga) >= this.cargaMax(r) - 0.01;
        let st = null;
        if (p.dep) { st = this.depE(p.dep); if (!st || st.rest <= 0) { if (st) this.esgotou(p.dep); fim(); break; } }
        if (cheio) { fim(); break; }
        if (r.bat < this.batMax(r) * 0.18) { fim(); break; }
        r.acao = A.minerar; drena(0.22);
        const taxa = 0.28 * ROBOS[r.tipo].broca * this.mult('brocas', 0.15) * dt;
        const q = Math.min(taxa, this.cargaMax(r) - somaObj(r.carga), st ? st.rest : Infinity);
        const res = MINERAVEL[p.res] || p.res;
        r.carga[res] = (r.carga[res] || 0) + q;
        this.e.stats.minerado += q; r.st.minerado += q; r.hoje.minerado += q;
        r.prog = somaObj(r.carga) / this.cargaMax(r);
        if (st) { st.rest -= q; r.depT = (r.depT || 0) + dt; if (r.depT > 3) { r.depT = 0; this.ouvir('dep', { id: p.dep, ...st }); } if (st.rest <= 0) { st.rest = 0; this.esgotou(p.dep); } }
        break;
      }
      case 'construir': {
        const o = this.e.est.find((x) => x.id === p.est);
        if (!o || o.pronta) { fim(); break; }
        if (r.bat < this.batMax(r) * 0.15) { fim(); break; }
        r.acao = A.construir; drena(0.2);
        o.prog = Math.min(1, o.prog + dt / (ESTRUTURAS[o.tipo].trabalho * 5) * ROBOS[r.tipo].obra * this.mult('impressao', 0.15));
        r.prog = o.prog;
        this.ouvir('estp', o);
        if (o.prog >= 1) this.concluir(o, r);
        break;
      }
      case 'reparar': {
        const o = this.e.est.find((x) => x.id === p.est);
        if (!o || o.hp >= 1) { fim(); break; }
        r.acao = A.reparar; drena(0.18);
        o.hp = Math.min(1, o.hp + dt / 40);
        r.prog = o.hp;
        this.ouvir('estp', o);
        if (o.hp >= 1) { r.st.reparos++; r.hoje.reparos++; if (o.avaria) { delete o.avaria; this.diario('🔧', `${r.nome} consertou ${ESTRUTURAS[o.tipo].nome.toLowerCase()} depois do impacto.`); } this.ouvir('est', o); fim(); }
        break;
      }
      default: fim();
    }
    if (r.bat <= 0.01 && r.acao !== A.recarregar && r.acao !== A.hibernar) {
      // bateria zerada: pede socorro e se arrasta com o próprio painel
      r.bat = 0;
      if (!r.semBat) { r.semBat = true; this.diario('🪫', `${r.nome} ficou sem bateria no caminho. Esperando o painel solar recarregar um pouco.`); }
      r.plano = [{ f: 'esperar', s: 60, acao: A.hibernar }];
    } else if (r.bat > 10) r.semBat = false;
  }

  achar(r, achados) {
    for (const d of achados) {
      r.st.achados++; r.hoje.achados++;
      const conhecido = this.e.minerais[d.tipo];
      this.diario('📡', `${r.nome} encontrou ${conhecido ? '' : 'algo novo: '}${this.descDep(d)} a ${Math.round(Math.hypot(d.x, d.z))} m da base.${conhecido ? ' (' + MINERAIS[d.tipo].nome + ')' : ''}`);
      if (!conhecido && r.plano.length && (r.tipo === 'selene' || r.tipo === 'batedor' || r.tipo === 'drone')) {
        // largou o que fazia para ir pegar a amostra
        r.plano = []; r.alvo = null;
      }
    }
  }

  esgotou(depId) {
    const d = this.mundo.deposito(depId);
    const st = this.depE(depId);
    if (st.avisado) return;
    st.avisado = 1;
    this.ouvir('dep', { id: depId, ...st });
    this.diario('⛏️', `O depósito de ${MINERAIS[d.tipo]?.nome.toLowerCase()} a ${Math.round(Math.hypot(d.x, d.z))} m acabou.`);
  }

  concluir(o, r) {
    o.pronta = true; o.prog = 1; o.noLocal = {}; o.feita = Math.round(this.e.t);
    this.e.stats.construidas++;
    r.st.obras++; r.hoje.obras++;
    const nome = ESTRUTURAS[o.tipo].nome;
    const fem = ESTRUTURAS[o.tipo].f;
    this.diario('🏗️', `${nome} ${fem ? 'pronta' : 'pronto'}! ${fem ? 'Construída' : 'Construído'} por ${r.nome}. A colônia agora tem ${this.e.est.filter((x) => x.pronta).length} construções.`);
    this.pensar(r, `${nome} ${fem ? 'concluída e testada' : 'concluído e testado'}. ✔`);
    if (o.tipo === 'posto' || o.tipo === 'doca') this.diario('🔌', `Mais vagas de recarga: a colônia pode ter até ${this.maxRobos()} robôs.`);
    this.ouvir('est', o);
    for (const x of this.e.robos) if (x.alvo?.obra === o.id && x !== r) x.plano = [];
  }

  // ---------------- eventos ----------------
  tickEventos() {
    const e = this.e;
    if (e.t >= e.proxMeteoro) {
      e.proxMeteoro = e.t + 1800 + this.r() * 2400;
      const a = this.r() * Math.PI * 2, d = 20 + this.r() * 300;
      const x = Math.cos(a) * d, z = Math.sin(a) * d;
      this.ouvir('fx', { tipo: 'meteoro', x, z });
      const atingidas = e.est.filter((o) => o.pronta && dist(o.x, o.z, x, z) < 20).sort((a, b) => dist(a.x, a.z, x, z) - dist(b.x, b.z, x, z)).slice(0, 3);
      if (atingidas.length) {
        for (const o of atingidas) { o.avaria = 1; o.hp = Math.max(0.15, o.hp - (0.3 + this.r() * 0.35) * (1 - dist(o.x, o.z, x, z) / 24)); this.ouvir('est', o); }
        this.diario('☄️', `Micrometeorito caiu a ${Math.round(d)} m da base e danificou ${atingidas.map((o) => ESTRUTURAS[o.tipo].nome.toLowerCase()).join(', ')}. Robôs vão consertar.`);
      } else this.diario('☄️', `Um micrometeorito caiu a ${Math.round(d)} m da base. Ninguém foi atingido.`);
    }
    const S = this.sol;
    this.tickTempestade(S);
    this.tickChuva();
    this.tickMissao();
    this.tickRoboDia();
    if (e.impulso && e.t >= e.impulso.fim) { e.impulso = null; this.ouvir('fx', { tipo: 'impulso', fase: 'fim' }); }
    if (e.t >= e.proxTremor) this.tremor();
    if (this.diaAntes === false && S.dia) e.stats.noites++;
    if (this.diaAntes !== undefined && this.diaAntes !== S.dia) {
      this.diario(S.dia ? '🌅' : '🌑', S.dia ? `Amanhecer do dia lunar ${S.diaN}. Os painéis voltam a gerar energia.` : `Anoitecer. Começa a noite lunar: -170 °C. ${this.prontas('bateria').length ? 'As baterias seguram a colônia.' : 'Sem baterias, os robôs vão economizar energia.'}`);
    }
    this.diaAntes = S.dia;
  }

  // tempestade solar: aviso de 2 min, depois os robôs entram em modo seguro até passar
  emTempestade() { const v = this.e.evento; return !!v && v.tipo === 'tempestade' && this.e.t >= v.ini && this.e.t < v.fim; }
  tickTempestade(S) {
    const e = this.e, v = e.evento;
    if (!v && e.t >= e.proxTempestade) {
      if (!S.dia) { e.proxTempestade = e.t + 600; return; }
      const dur = 300 + Math.round(this.r() * 240);
      e.evento = { tipo: 'tempestade', ini: Math.round(e.t + 120), fim: Math.round(e.t + 120 + dur) };
      this.diario('⚡', 'Alerta da Terra: explosão solar! As partículas chegam em 2 minutos. Os robôs vão entrar em modo seguro.');
      this.ouvir('fx', { tipo: 'tempestade', fase: 'aviso', ini: e.evento.ini, fim: e.evento.fim });
    } else if (v && v.tipo === 'tempestade') {
      if (!v.comecou && e.t >= v.ini) { v.comecou = 1; this.ouvir('fx', { tipo: 'tempestade', fase: 'ini', ini: v.ini, fim: v.fim }); }
      if (e.t >= v.fim) {
        e.evento = null; e.stats.tempestades++;
        e.proxTempestade = e.t + 8 * 3600 + this.r() * 8 * 3600;
        this.diario('🌤️', 'A tempestade solar passou. Robôs religando os sistemas e voltando ao trabalho.');
        this.ouvir('fx', { tipo: 'tempestade', fase: 'fim' });
        for (const r of this.e.robos) if (r.tarefaAntes != null) { r.tarefa = r.tarefaAntes; delete r.tarefaAntes; this.pensar(r, 'Sistemas religados depois da tempestade. Continuando de onde parei.'); }
      }
    }
  }
  // terremoto lunar (acontecem de verdade: a Terra puxa a Lua e ela esfria e encolhe)
  tremor() {
    const e = this.e;
    e.proxTremor = e.t + 5 * 3600 + this.r() * 6 * 3600;
    e.stats.tremores++;
    const mag = Math.round((1.8 + this.r() * 2.4) * 10) / 10;
    this.ouvir('fx', { tipo: 'tremor', mag });
    const lista = e.est.filter((o) => o.pronta && o.tipo !== 'modulo');
    const alvo = mag >= 3.2 && lista.length ? lista[Math.floor(this.r() * lista.length)] : null;
    if (alvo) { alvo.avaria = 1; alvo.hp = Math.max(0.3, alvo.hp - 0.15 - this.r() * 0.15); this.ouvir('est', alvo); }
    this.diario('〰️', `Terremoto lunar de magnitude ${String(mag).replace('.', ',')}. ${alvo ? `Rachaduras em ${ESTRUTURAS[alvo.tipo].nome.toLowerCase()}; um robô vai consertar.` : 'Os sismógrafos registraram tudo; nada foi danificado.'}`);
  }

  // ---------------- chuva de meteoros e impactos ----------------
  tickChuva() {
    const e = this.e;
    if (!e.chuva && e.t >= e.proxChuva) {
      e.chuva = { ini: Math.round(e.t), fim: Math.round(e.t + 210), impacto: Math.round(e.t + 95 + this.r() * 60) };
      this.diario('🌠', 'Chuva de meteoros! Riscos de luz cruzando o céu. Os sismógrafos estão atentos a algum fragmento maior.');
      this.ouvir('fx', { tipo: 'chuva', fase: 'ini', ini: e.chuva.ini, fim: e.chuva.fim });
    }
    const c = e.chuva; if (!c) return;
    if (!c.feito && e.t >= c.impacto) { c.feito = 1; this.impacto(); }
    if (e.t >= c.fim) {
      e.chuva = null; e.proxChuva = e.t + 9 * 3600 + this.r() * 9 * 3600;
      this.ouvir('fx', { tipo: 'chuva', fase: 'fim' });
    }
  }
  // um fragmento grande cai longe da base: abre uma cratera nova e às vezes deixa um mineral raro na borda
  impacto(px, pz) {
    const e = this.e;
    let x = px, z = pz;
    for (let t = 0; t < 60 && x == null; t++) {
      const a = this.r() * Math.PI * 2, d = 260 + this.r() * 900;
      const cx = Math.cos(a) * d, cz = Math.sin(a) * d;
      if (this.mundo.inclinacao(cx, cz) > 0.3) continue;
      if (e.est.some((o) => dist(o.x, o.z, cx, cz) < 60) || e.robos.some((r) => dist(r.x, r.z, cx, cz) < 35)) continue;
      x = cx; z = cz;
    }
    if (x == null) return null;
    const raio = Math.round((5 + this.r() * 6) * 10) / 10;
    const ri = Math.floor(x / REG), rj = Math.floor(z / REG);
    let dep = null;
    if (this.r() < 0.85) {
      let soma = 0; for (const [, w] of IMPACTO_MIN) soma += w;
      let q = this.r() * soma, tipo = IMPACTO_MIN[0][0];
      for (const [t, w] of IMPACTO_MIN) { q -= w; if (q <= 0) { tipo = t; break; } }
      const a = this.r() * Math.PI * 2;
      dep = { id: `${ri}.${rj}.i${e.impactos.length + 1}`, tipo, x: r1(x + Math.cos(a) * raio * 1.05), z: r1(z + Math.sin(a) * raio * 1.05), qtd: Math.round(80 + this.r() * 160) };
    }
    const im = { id: 'm' + (e.impactos.length + 1), x: r1(x), z: r1(z), r: raio, dep, t: Math.round(e.t) };
    e.impactos.push(im);
    this.mundo.adicionarImpacto(im);
    this.custoCache.clear(); this.verLimpa++;
    e.stats.impactos++;
    this.ouvir('fx', { tipo: 'impacto', im });
    this.revelar(x, z, raio * 2 + 12);
    const d = Math.round(Math.hypot(x, z));
    this.diario('☄️', `Um fragmento grande caiu a ${d} m da base e abriu uma cratera nova de ${Math.round(raio * 2)} m!${dep ? ` Os sensores indicam ${MINERAIS[dep.tipo].nome.toLowerCase()} na borda.` : ''}`);
    e.filaBat.push({ tipo: 'cratera', alvo: im.id, x: im.x, z: im.z, r: raio, padrao: this.nomeCratera(), desc: `cratera nova de ${Math.round(raio * 2)} m` });
    return im;
  }
  // cratera grande vista pela primeira vez: entra na fila para ganhar nome
  crateraVista(x, z, raio) {
    const e = this.e;
    for (const c of this.mundo.craterasPerto(x, z, raio)) {
      if (c.r < CRAT_NOME || c.nova || dist(c.x, c.z, x, z) > raio) continue;
      const ri = Math.floor(c.x / REG), rj = Math.floor(c.z / REG), i = this.mundo.crateras(ri, rj).indexOf(c);
      const id = `${ri}.${rj}.c${i}`;
      if (i < 0 || e.cratConh[id] || e.nomes[id]) continue;
      e.cratConh[id] = 1;
      e.filaBat.push({ tipo: 'cratera', alvo: id, x: r1(c.x), z: r1(c.z), r: Math.round(c.r), padrao: this.nomeCratera(), desc: `cratera de ${Math.round(c.r * 2)} m` });
      this.diario('🕳️', `Os robôs mapearam uma cratera enorme, de ${Math.round(c.r * 2)} m, a ${Math.round(Math.hypot(c.x, c.z))} m da base. Ela vai ganhar um nome!`);
    }
  }
  nomeCratera() {
    const usados = new Set([...Object.values(this.e.nomes).map((n) => n.nome), ...this.e.filaBat.map((b) => b.padrao)]);
    const livres = NOMES_CRATERAS.filter((n) => !usados.has(n));
    return livres.length ? livres[Math.floor(this.r() * livres.length)] : NOMES_CRATERAS[Math.floor(this.r() * NOMES_CRATERAS.length)] + ' ' + (Object.keys(this.e.nomes).length + 1);
  }
  // resultado de um batismo (por quem assiste ou o nome padrão)
  aplicarNome(b, nome, por) {
    const e = this.e;
    if (b.tipo === 'robo') {
      const r = e.robos.find((x) => x.id === b.alvo); if (!r) return;
      const antes = r.nome; r.nome = nome; r.padrinho = por || null;
      if (por) { e.stats.batismos++; this.diario('🍼', `O robô novo ${antes === nome ? 'ficou com o nome' : 'agora se chama'} ${nome}, escolhido por ${por} e quem estava assistindo.`); }
      this.ouvir('robo', r);
    } else {
      e.nomes[b.alvo] = { nome, por: por || null, x: b.x, z: b.z, r: b.r, t: Math.round(e.t) };
      if (por) e.stats.batismos++;
      this.diario('🏷️', `A ${b.desc} foi batizada de Cratera ${nome}${por ? `, nome escolhido por ${por}` : ''}.`);
      this.ouvir('nome', { id: b.alvo, ...e.nomes[b.alvo] });
    }
  }

  // ---------------- pedidos da Terra ----------------
  tickMissao() {
    const e = this.e, m = e.missao;
    if (!m) {
      if (e.t < e.proxMissao) return;
      const ok = Object.entries(MISSOES).filter(([id, M]) => id !== e.ultMissao && (!M.ok || M.ok(this)) && (['minerar', 'rodar', 'construir', 'explorar'].includes(id) || (e.ritmo[id] || 0) > 0));
      if (!ok.length) { e.proxMissao = e.t + 1800; return; }
      const [id, M] = ok[Math.floor(this.r() * ok.length)];
      const ritmo = e.ritmo[id] || 0;
      const alvo = Math.max(M.min, Math.ceil(ritmo * DUR_MISSAO / 3600 * 1.15 / M.passo) * M.passo);
      e.missao = { id, alvo: Math.round(alvo * 100) / 100, base: M.stat(this), ini: Math.round(e.t), fim: Math.round(e.t + DUR_MISSAO) };
      e.ultMissao = id;
      this.diario('📨', `Pedido da Terra: ${M.txt(e.missao.alvo)} em 4 horas. Recompensa: uma cápsula de suprimentos.`);
      this.ouvir('fx', { tipo: 'missao', fase: 'nova', id });
      return;
    }
    const M = MISSOES[m.id], feito = M.stat(this) - m.base;
    if (feito >= m.alvo) {
      e.missao = null; e.stats.missoes++; e.proxMissao = e.t + 1800 + this.r() * 1800;
      const E = e.estoque;
      E.metal = Math.min(this.cap('metal') + 80, (E.metal || 0) + 60); E.silicio = Math.min(this.cap('silicio') + 50, (E.silicio || 0) + 35);
      e.pesquisa.pontos += 120;
      const a = this.r() * Math.PI * 2;
      this.ouvir('fx', { tipo: 'capsula', x: Math.cos(a) * 34, z: Math.sin(a) * 34 });
      this.ouvir('fx', { tipo: 'missao', fase: 'ok', id: m.id });
      this.diario('🎖️', `Pedido da Terra cumprido: ${M.txt(m.alvo)}! Uma cápsula trouxe +60 metal, +35 silício e +120 de pesquisa.`);
    } else if (e.t >= m.fim) {
      e.missao = null; e.stats.missoesPerdidas++; e.proxMissao = e.t + 1800 + this.r() * 1800;
      const f = M.passo < 1 ? String(Math.round(feito * 10) / 10).replace('.', ',') : Math.floor(feito);
      this.diario('⌛', `O prazo do pedido da Terra acabou (${f} de ${M.passo < 1 ? String(m.alvo).replace('.', ',') : m.alvo}). Fica para o próximo!`);
      this.ouvir('fx', { tipo: 'missao', fase: 'falhou', id: m.id });
    }
  }
  missaoPub() {
    const m = this.e.missao; if (!m) return null;
    const M = MISSOES[m.id];
    return { id: m.id, ic: M.ic, txt: M.txt(m.alvo), alvo: m.alvo, feito: Math.max(0, Math.round((M.stat(this) - m.base) * 100) / 100), ini: m.ini, fim: m.fim, passo: M.passo };
  }

  // ---------------- Sinal da Terra (quem assiste enche a barra tocando na tela) ----------------
  impulso(pessoas) {
    const e = this.e;
    e.impulso = { ini: Math.round(e.t), fim: Math.round(e.t + IMPULSO) };
    e.stats.impulsos++;
    this.diario('📡', `Sinal da Terra! ${pessoas > 1 ? `${pessoas} pessoas mandaram` : 'Chegou'} energia pela antena: robôs 35% mais rápidos e recarga turbinada por 3 minutos.`);
    this.ouvir('fx', { tipo: 'impulso', fase: 'ini', ini: e.impulso.ini, fim: e.impulso.fim });
  }

  // ---------------- robô do dia ----------------
  tickRoboDia() {
    const e = this.e, dia = Math.floor(e.t / 86400);
    if (dia === e.diaN) return;
    e.diaN = dia;
    const nota = (r) => { const h = r.hoje; return h.obras * 10 + h.reparos * 5 + h.achados * 6 + h.amostras * 12 + h.minerado * 0.12 + (r.km - h.km) * 4; };
    const vivos = e.robos.filter((r) => r.hoje);
    const r = vivos.sort((a, b) => nota(b) - nota(a))[0];
    if (r && nota(r) > 0) {
      const h = r.hoje, km = r.km - h.km, partes = [];
      if (h.obras) partes.push(`terminou ${h.obras} ${h.obras > 1 ? 'obras' : 'obra'}`);
      if (h.minerado >= 1) partes.push(`minerou ${Math.round(h.minerado)} kg`);
      if (h.achados) partes.push(`achou ${h.achados} ${h.achados > 1 ? 'depósitos' : 'depósito'}`);
      if (h.amostras) partes.push(`entregou ${h.amostras} ${h.amostras > 1 ? 'amostras' : 'amostra'}`);
      if (h.reparos) partes.push(`fez ${h.reparos} ${h.reparos > 1 ? 'consertos' : 'conserto'}`);
      if (km >= 0.1) partes.push(`rodou ${String(Math.round(km * 10) / 10).replace('.', ',')} km`);
      const txt = partes.length > 1 ? partes.slice(0, -1).join(', ') + ' e ' + partes[partes.length - 1] : partes[0] || 'trabalhou sem parar';
      r.medalhas = (r.medalhas || 0) + 1;
      e.roboDia = { id: r.id, nome: r.nome, txt, t: Math.round(e.t) };
      this.diario('🏅', `Robô do dia: ${r.nome}! Nas últimas 24 h ${txt}.`);
      this.ouvir('fx', { tipo: 'roboDia', id: r.id });
      this.ouvir('robo', r);
    }
    for (const x of e.robos) x.hoje = { obras: 0, reparos: 0, achados: 0, amostras: 0, minerado: 0, km: x.km };
  }

  // ---------------- marcos e histórico ----------------
  marcoValeu(id) {
    const e = this.e, s = e.stats, prontas = (t) => e.est.some((o) => o.pronta && o.tipo === t);
    const n = () => e.est.filter((o) => o.pronta).length;
    switch (id) {
      case 'painel': return prontas('painel');
      case 'lab': return prontas('laboratorio');
      case 'descoberta': return Object.keys(e.minerais).length > 1;
      case 'noite': return s.noites >= 1;
      case 'robo1': return s.robosFeitos >= 1;
      case 'robos5': return e.robos.length >= 5;
      case 'robos10': return e.robos.length >= 10;
      case 'robos20': return e.robos.length >= 20;
      case 'est25': return n() >= 25;
      case 'est50': return n() >= 50;
      case 'est100': return n() >= 100;
      case 'est200': return n() >= 200;
      case 'km1': return this.explorado() >= 1;
      case 'km10': return this.explorado() >= 10;
      case 'km50': return this.explorado() >= 50;
      case 'km200': return this.explorado() >= 200;
      case 'rodados100': return s.km >= 100;
      case 'gelo': return prontas('extrator');
      case 'estufa': return prontas('estufa');
      case 'reator': return prontas('reator');
      case 'posto': return prontas('posto');
      case 'longe': return e.est.some((o) => o.pronta && o.tipo === 'posto' && Math.hypot(o.x, o.z) > 2000);
      case 'foguete1': return s.foguetes >= 1;
      case 'foguete10': return s.foguetes >= 10;
      case 'habitat': return prontas('habitat');
      case 'tempestade': return s.tempestades >= 1;
      case 'minerais': return Object.keys(MINERAIS).every((m) => e.minerais[m]);
      case 'missao1': return s.missoes >= 1;
      case 'missao10': return s.missoes >= 10;
      case 'impacto': return s.impactos >= 1;
      case 'sinal': return s.impulsos >= 1;
      case 'batismo': return s.batismos >= 1;
      case 'estrada': { for (const v of this.traf.values()) if (v >= 120) return true; return false; }
    }
    return false;
  }
  tickMarcos() {
    const e = this.e;
    for (const m of MARCOS) {
      if (e.marcos[m.id] || !this.marcoValeu(m.id)) continue;
      e.marcos[m.id] = Math.round(e.t);
      this.diario('🏆', `Marco alcançado: ${m.nome}! ${m.desc}`);
      this.ouvir('fx', { tipo: 'marco', id: m.id });
    }
  }
  pontoHist() {
    const e = this.e;
    return [Math.round(e.t), e.robos.length, e.est.filter((o) => o.pronta).length, Math.round(this.explorado() * 100) / 100,
      Object.keys(e.minerais).length, Math.round(this.energiaCap()), Math.round(e.stats.km * 10) / 10,
      Object.keys(e.pesquisa.feitas).length + Object.values(e.pesquisa.niveis).reduce((a, b) => a + b, 0)];
  }
  tickHist() {
    const h = this.e.hist, ult = h[h.length - 1];
    if (ult && this.e.t - ult[0] < HIST_PASSO) return;
    const p = this.pontoHist();
    h.push(p);
    // ritmo de cada meta (por hora), para os pedidos da Terra serem possíveis mas puxados
    const agora = {}; for (const [id, M] of Object.entries(MISSOES)) agora[id] = M.stat(this);
    const u = this.e.ritmoUlt;
    if (u && this.e.t > u.t) for (const id of Object.keys(MISSOES)) { const v = (agora[id] - (u.v[id] ?? agora[id])) / ((this.e.t - u.t) / 3600); this.e.ritmo[id] = this.e.ritmo[id] == null ? v : this.e.ritmo[id] * 0.8 + v * 0.2; }
    this.e.ritmoUlt = { t: this.e.t, v: agora };
    // cheio: a metade mais antiga fica com metade dos pontos (o gráfico cobre a missão inteira)
    if (h.length > HIST_MAX) { const met = Math.floor(h.length / 2); const velhos = h.slice(0, met).filter((_, i) => i % 2 === 0); this.e.hist = velhos.concat(h.slice(met)); }
    this.ouvir('hist', p);
  }

  // ---------------- passo da simulação ----------------
  tick(dt) {
    this.e.t += dt;
    this.tickEnergia(dt);
    this.tickEstruturas(dt);
    for (const r of this.e.robos) this.tickRobo(r, dt);
    this.acumPlan += dt;
    if (this.acumPlan >= 3) { this.acumPlan = 0; this.tickPlano(); this.tickEventos(); this.tickPedido(); this.tickMarcos(); this.tickHist(); }
    // robôs parados também enxergam em volta (passivo)
    this.acumScan += dt;
    if (this.acumScan >= 5) { this.acumScan = 0; }
  }

  // ---------------- o que o site precisa ----------------
  roboPub(r) {
    const st = r.st || {};
    return { id: r.id, nome: r.nome, tipo: r.tipo, bat: Math.round(r.bat), batMax: Math.round(this.batMax(r)), carga: Object.fromEntries(Object.entries(r.carga).map(([k, v]) => [k, Math.round(v * 10) / 10])), cargaMax: this.cargaMax(r), amostra: r.amostra?.mineral || null, pensa: r.pensa, tarefa: r.tarefa, nasceu: r.nasceu, km: Math.round(r.km * 100) / 100,
      st: { obras: st.obras || 0, reparos: st.reparos || 0, achados: st.achados || 0, amostras: st.amostras || 0, minerado: Math.round(st.minerado || 0) }, medalhas: r.medalhas || 0, padrinho: r.padrinho || null };
  }
  estPub(o) {
    const d = {};
    if (o.dados.robo) { d.robo = o.dados.robo; d.rp = Math.round(o.dados.prog * 100) / 100; }
    if (o.dados.analise) d.analise = o.dados.analise;
    if (o.dados.voo) d.voo = o.dados.voo;
    if (o.dados.cresc) d.cresc = Math.round(o.dados.cresc * 100) / 100;
    return { id: o.id, tipo: o.tipo, x: o.x, z: o.z, ang: o.ang, prog: Math.round(o.prog * 1000) / 1000, pronta: o.pronta, hp: Math.round(o.hp * 100) / 100, ativo: o.ativo, d, f: o.feita ?? undefined };
  }
  rapido() {
    return this.e.robos.map((r) => [r.id, Math.round(r.x * 100) / 100, Math.round(r.z * 100) / 100, Math.round(r.ang * 1000) / 1000, r.acao, Math.round(r.bat / this.batMax(r) * 100), Math.round(r.prog * 100) / 100, Math.round(somaObj(r.carga) / this.cargaMax(r) * 100) / 100]);
  }
  resumo() {
    const e = this.e;
    const est = {};
    for (const [k, v] of Object.entries(e.estoque)) if (v > 0.05) est[k] = Math.round(v * 10) / 10;
    const p = e.pesquisa;
    return {
      t: Math.round(e.t), estoque: est, caps: { metal: this.cap('metal'), regolito: this.cap('regolito') },
      energia: Math.round(e.energia), energiaCap: Math.round(this.energiaCap()), prod: Math.round((this.prodAgora || 0) * 10) / 10, gasto: Math.round((this.gastoAgora || 0) * 10) / 10,
      pesquisa: { atual: p.atual, nome: p.atual && PESQUISAS[p.atual].nome + (PESQUISAS[p.atual].repete ? ' ' + (this.nivel(p.atual) + 1) : ''), pontos: Math.round(p.pontos), custo: p.atual ? custoPesquisa(p.atual, this.nivel(p.atual)) : 0, feitas: Object.keys(p.feitas), niveis: p.niveis },
      minerais: Object.keys(e.minerais), amostras: e.amostras.map((a) => a.mineral), analise: e.analise ? { mineral: e.analise.mineral, prog: Math.round(e.analise.prog * 100) / 100 } : null,
      desejo: this.desejo || null, explorado: Math.round(this.explorado() * 100) / 100, maxRobos: this.maxRobos(), stats: { ...e.stats, km: Math.round(e.stats.km * 10) / 10, minerado: Math.round(e.stats.minerado) },
      pedido: e.pedido ? e.pedido.chega : 0, criado: e.criado,
      opcoes: this.opcoesPesquisa(), marcos: e.marcos, evento: e.evento ? { tipo: e.evento.tipo, ini: e.evento.ini, fim: e.evento.fim } : null,
      missao: this.missaoPub(), impulso: this.impulsoAtivo() ? e.impulso : null, chuva: e.chuva ? { ini: e.chuva.ini, fim: e.chuva.fim } : null,
      roboDia: e.roboDia, infoMin: e.infoMin,
    };
  }
  inicial() {
    return {
      semente: this.e.semente, t: this.e.t,
      robos: this.e.robos.map((r) => this.roboPub(r)), rapido: this.rapido(),
      est: this.e.est.map((o) => this.estPub(o)),
      dep: Object.entries(this.e.dep).map(([id, v]) => ({ id, rest: Math.round(v.rest), desc: v.desc })),
      expl: this.explBits(),
      diario: this.e.diario.slice(-60), resumo: this.resumo(), hist: this.e.hist,
      impactos: this.e.impactos.map(({ id, x, z, r, dep }) => ({ id, x, z, r, dep })), nomes: this.e.nomes,
    };
  }
}
