// Lua ao Vivo — sala de quem assiste à colônia lunar.
// A simulação (sim.js) roda o tempo todo, com ou sem gente olhando, e é salva em disco a cada minuto.
// Quem entra recebe o estado completo e depois só as mudanças: posição dos robôs 5x por segundo,
// construções/robôs/depósitos que mudaram a cada segundo e o resumo da colônia a cada 2 segundos.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { Colonia } from './sim.js';

const DT = 0.2;
const PASTA = process.env.STATE_DIRECTORY || process.env.LUA_DADOS || new URL('../../dados', import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1');
const ARQ = path.join(PASTA, 'lua.json');
const MAX_RECUPERAR = 3 * 3600; // se o servidor ficou desligado, simula até 3 h que faltaram ao ligar
const limpa = (s, max) => String(s ?? '').replace(/[\u0000-\u001f\u007f<>]/g, '').replace(/\s+/g, ' ').trim().slice(0, max);
const log = (...a) => console.log(new Date().toISOString().slice(11, 19), '[lua]', ...a);

export class Sala {
  constructor() {
    this.jogadores = new Map(); // cliente -> espectador
    this.sujos = { robos: new Set(), est: new Set(), dep: new Map(), expl: [] };
    let salvo = null;
    try { salvo = JSON.parse(fs.readFileSync(ARQ, 'utf8')); } catch {}
    this.votos = new Map(); // id do espectador -> pesquisa escolhida
    this.c = new Colonia(salvo, { ouvir: (t, d) => this.ouvir(t, d) });
    // a próxima pesquisa é a mais votada por quem está assistindo (sem votos, a IA decide)
    this.c.votoPublico = (ops) => {
      const n = this.contarVotos();
      let melhor = null;
      for (const id of ops) if ((n[id] || 0) > 0 && (!melhor || n[id] > melhor.n)) melhor = { id, n: n[id] };
      if (this.votos.size) { this.votos.clear(); this.transmitir({ t: 'lua_votos', v: {}, zerou: 1 }); }
      return melhor;
    };
    if (salvo?.salvoEm) {
      const falta = Math.min(MAX_RECUPERAR, (Date.now() - salvo.salvoEm) / 1000);
      if (falta > 5) {
        const t0 = Date.now();
        this.recuperando = true;
        for (let s = 0; s < falta; s += 1) this.c.tick(1);
        this.recuperando = false;
        log(`colônia carregada; simulei ${Math.round(falta / 60)} min que o servidor ficou fora em ${Date.now() - t0} ms`);
      } else log('colônia carregada');
    } else log('nova colônia criada');
    this.sujos = { robos: new Set(), est: new Set(), dep: new Map(), expl: [] };
    let n = 0;
    this.timer = setInterval(() => {
      try { this.c.tick(DT); } catch (e) { log('erro na simulação:', e); }
      n++;
      if (!this.jogadores.size) return;
      this.transmitir({ t: 'lua_r', tm: Math.round(this.c.e.t * 10) / 10, r: this.c.rapido() });
      if (n % 5 === 0) this.enviarMudancas();
      if (n % 10 === 0) this.transmitir({ t: 'lua_s', s: this.c.resumo() });
    }, DT * 1000);
    this.timerSalvar = setInterval(() => this.salvar(), 60000);
  }

  salvar() {
    try {
      fs.mkdirSync(PASTA, { recursive: true });
      const dados = this.c.salvar();
      dados.salvoEm = Date.now();
      fs.writeFileSync(ARQ + '.tmp', JSON.stringify(dados));
      fs.renameSync(ARQ + '.tmp', ARQ);
    } catch (e) { log('não consegui salvar:', e.message); }
  }

  ouvir(tipo, d) {
    if (this.recuperando) return;
    switch (tipo) {
      case 'robo': this.sujos.robos.add(d.id); break;
      case 'est': case 'estp': this.sujos.est.add(d.id); break;
      case 'dep': this.sujos.dep.set(d.id, d); break;
      case 'expl': for (const c of d) this.sujos.expl.push(c[0], c[1]); break;
      case 'diario': this.transmitir({ t: 'lua_d', d }); break;
      case 'descoberta': case 'nasceu': this.transmitir({ t: 'lua_fx', fx: { tipo, ...d } }); break;
      case 'fx': this.transmitir({ t: 'lua_fx', fx: d }); break;
      case 'hist': this.transmitir({ t: 'lua_h', p: d }); break;
    }
  }

  enviarMudancas() {
    const s = this.sujos, c = this.c;
    const msg = { t: 'lua_u' };
    if (s.robos.size) msg.robos = [...s.robos].map((id) => c.e.robos.find((r) => r.id === id)).filter(Boolean).map((r) => c.roboPub(r));
    if (s.est.size) msg.est = [...s.est].map((id) => c.e.est.find((o) => o.id === id)).filter(Boolean).map((o) => c.estPub(o));
    if (s.dep.size) msg.dep = [...s.dep.values()].map((d) => ({ id: d.id, rest: Math.round(d.rest), desc: d.desc }));
    if (s.expl.length) msg.expl = s.expl;
    this.sujos = { robos: new Set(), est: new Set(), dep: new Map(), expl: [] };
    if (Object.keys(msg).length > 1) this.transmitir(msg);
  }

  contarVotos() { const n = {}; for (const id of this.votos.values()) n[id] = (n[id] || 0) + 1; return n; }

  // ---------- espectadores ----------
  online() { return [...this.jogadores.values()]; }
  lista() { return this.online().map((p) => ({ id: p.id, nome: p.nome, avatar: p.avatar })); }
  transmitir(obj, exceto) { for (const p of this.jogadores.values()) if (p.cliente !== exceto) p.cliente.enviar(obj); }

  entrar(cliente, msg) {
    const p = {
      id: crypto.randomBytes(4).toString('hex'), cliente,
      nome: limpa(msg.nome, 16) || 'Visitante', avatar: limpa(msg.avatar, 8) || '🧑‍🚀',
    };
    cliente.jogador = p;
    this.jogadores.set(cliente, p);
    // o estado completo vai em partes para nenhuma mensagem ficar grande demais
    const ini = this.c.inicial();
    const { est, expl, ...resto } = ini;
    resto.votos = this.contarVotos();
    cliente.enviar({ t: 'bemvindo', voce: p.id, lua: resto, espectadores: this.lista() });
    for (let i = 0; i < est.length; i += 80) cliente.enviar({ t: 'lua_ini_est', est: est.slice(i, i + 80) });
    const ks = Object.entries(expl);
    for (let i = 0; i < ks.length; i += 60) cliente.enviar({ t: 'lua_ini_expl', expl: Object.fromEntries(ks.slice(i, i + 60)) });
    cliente.enviar({ t: 'lua_pronto' });
    this.transmitir({ t: 'lua_v', lista: this.lista(), entrou: p.nome }, cliente);
  }

  sair(cliente) {
    if (!this.jogadores.delete(cliente)) return;
    this.transmitir({ t: 'lua_v', lista: this.lista() });
  }

  receber(cliente, msg) {
    const p = cliente.jogador;
    if (!p) return;
    if (msg.t === 'reacao' && typeof msg.e === 'string' && ['👏', '😮', '❤️', '🚀', '🤖', '🌕'].includes(msg.e)) {
      const agora = Date.now();
      if (agora - (p.ultReacao || 0) < 600) return;
      p.ultReacao = agora;
      this.transmitir({ t: 'reacao', id: p.id, e: msg.e, nome: p.nome });
    } else if (msg.t === 'votar' && typeof msg.p === 'string') {
      const agora = Date.now();
      if (agora - (p.ultVoto || 0) < 1500) return;
      if (!this.c.opcoesPesquisa().includes(msg.p)) return;
      p.ultVoto = agora;
      this.votos.set(p.id, msg.p);
      this.transmitir({ t: 'lua_votos', v: this.contarVotos() });
    }
  }
}
