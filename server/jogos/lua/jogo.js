// Lua ao Vivo — sala de quem assiste à colônia lunar.
// A simulação (sim.js) roda o tempo todo, com ou sem gente olhando, e é salva em disco a cada minuto.
// Quem entra recebe o estado completo e depois só as mudanças: posição dos robôs 5x por segundo,
// construções/robôs/depósitos que mudaram a cada segundo e o resumo da colônia a cada 2 segundos.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { Colonia } from './sim.js';
import { Avisos } from './push.js';
import { MINERAIS, MARCOS } from './dados.js';

const DT = 0.2;
const PASTA = process.env.STATE_DIRECTORY || process.env.LUA_DADOS || new URL('../../dados', import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1');
const ARQ = path.join(PASTA, 'lua.json');
const MAX_RECUPERAR = 3 * 3600; // se o servidor ficou desligado, simula até 3 h que faltaram ao ligar
const limpa = (s, max) => String(s ?? '').replace(/[\u0000-\u001f\u007f<>]/g, '').replace(/\s+/g, ' ').trim().slice(0, max);
const BAT_S = 150;          // duração de um batismo (s)
const TRIP_MAX = 800;       // quantas pessoas a tripulação guarda
// nomes que não entram no batismo (palavrões, ofensas, política)
const BLOQ_PAL = new Set(['cu', 'cus', 'pau', 'rola', 'pinto', 'puta', 'puto', 'putas', 'viado', 'bosta', 'foda', 'merda', 'cacete', 'xota', 'xoxota', 'corno', 'bct', 'pqp', 'vsf', 'fdp', 'tnc', 'krl', 'crl', 'prr', 'otario', 'otaria', 'idiota', 'burro', 'burra', 'macaco', 'macaca', 'sexo', 'sex', 'anus', 'penis', 'vagina', 'peido', 'cocô', 'coco', 'mijo', 'lula', 'bolsonaro', 'hitler', 'nazi', 'nazista', 'diabo', 'satanas', 'gay', 'lesbica', 'trans', 'gorda', 'gordo', 'feio', 'feia', 'nojento', 'kkk', 'porno']);
const BLOQ_SUB = ['porra', 'caralh', 'buceta', 'boceta', 'fuder', 'foder', 'fodid', 'piroca', 'arrombad', 'vagabund', 'desgraç', 'desgrac', 'retardad', 'estupr', 'pedofil', 'fuck', 'shit', 'bitch', 'dick', 'cock', 'pussy', 'nigg', 'putaria', 'fodao', 'fodona', 'punhet', 'siririca', 'xvideo', 'pornhub', 'bolsonar', 'cuzao', 'cuzão', 'viadinh', 'safad', 'prostitu', 'drog', 'maconh', 'cocain', 'crack'];
export function nomeValido(bruto) {
  const n = limpa(bruto, 18).replace(/[^\p{L}\p{N} '\-]/gu, '').replace(/\s+/g, ' ').trim();
  if (n.length < 2 || !/\p{L}/u.test(n)) return null;
  const norm = n.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/0/g, 'o').replace(/1/g, 'i').replace(/3/g, 'e').replace(/4/g, 'a').replace(/5/g, 's').replace(/7/g, 't');
  if (norm.split(/[ '\-]+/).some((w) => BLOQ_PAL.has(w))) return null;
  const junto = norm.replace(/[^a-z]/g, '');
  if (BLOQ_SUB.some((b) => junto.includes(b.normalize('NFD').replace(/[\u0300-\u036f]/g, '')))) return null;
  return n.split(' ').map((w, i) => !w || (i && ['da', 'de', 'do', 'das', 'dos', 'e'].includes(w.toLowerCase())) ? w.toLowerCase() : w[0].toLocaleUpperCase('pt-BR') + w.slice(1)).join(' ');
}
const diaBR = () => new Date(Date.now() - 3 * 3600e3).toISOString().slice(0, 10);
const log = (...a) => console.log(new Date().toISOString().slice(11, 19), '[lua]', ...a);

export class Sala {
  constructor() {
    this.jogadores = new Map(); // cliente -> espectador
    this.sujos = { robos: new Set(), est: new Set(), dep: new Map(), expl: [] };
    let salvo = null;
    try { salvo = JSON.parse(fs.readFileSync(ARQ, 'utf8')); } catch {}
    this.votos = new Map(); // uid do espectador -> pesquisa escolhida
    this.bat = null;        // batismo acontecendo agora
    this.sinal = { carga: 0, ult: 0, quem: new Map(), env: 0, mudou: false };
    this.avisos = new Avisos(PASTA, log);
    this.c = new Colonia(salvo, { ouvir: (t, d) => this.ouvir(t, d) });
    // a próxima pesquisa é a mais votada por quem está assistindo (sem votos, a IA decide)
    this.c.votoPublico = (ops) => {
      const n = this.contarVotos();
      let melhor = null;
      for (const id of ops) if ((n[id] || 0) > 0 && (!melhor || n[id] > melhor.n)) melhor = { id, n: n[id] };
      if (melhor) for (const [uid, id] of this.votos) if (id === melhor.id) { const t = this.trip(uid); if (t) t.vv = (t.vv || 0) + 1; }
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
    this.sujos = { robos: new Set(), est: new Set(), dep: new Map(), expl: [], tr: [] };
    let n = 0;
    this.timer = setInterval(() => {
      try { this.c.tick(DT); } catch (e) { log('erro na simulação:', e); }
      n++;
      if (n % 5 === 0) { try { this.tickBatismo(); this.tickSinal(); } catch (e) { log('erro no batismo/sinal:', e); } }
      if (n % 50 === 0) this.tickTripulacao();
      if (!this.jogadores.size) return;
      if (this.sinal.mudou && Date.now() - this.sinal.env > 400) this.enviarSinal();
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
      case 'traf': this.sujos.tr.push(d[0], d[1], d[2]); break;
      case 'nome': this.transmitir({ t: 'lua_nome', n: d }); break;
    }
    // quem estava assistindo na hora ganha a lembrança na tripulação
    if (tipo === 'fx' && (d.tipo === 'lancamento' || d.tipo === 'marco')) for (const p of this.jogadores.values()) { if (p.tv) continue; const t = this.trip(p.uid); if (t) { if (d.tipo === 'lancamento') t.f = (t.f || 0) + 1; else t.m = (t.m || 0) + 1; } }
    try { this.avisoCelular(tipo, d); } catch (e) { log('erro no aviso:', e.message); }
  }
  // avisos no celular para quem não está com a página aberta
  avisoCelular(tipo, d) {
    const A = this.avisos; if (!A.ativo || !A.subs.size) return;
    const on = new Set(this.online().map((p) => p.uid));
    const av = (k, t, b) => A.avisar(k, t, b, on);
    if (tipo === 'nasceu') { const r = this.c.e.robos.find((x) => x.id === d.id); return av('nasceu', '🤖 Nasceu um robô na Lua!', `${r ? r.nome : 'Um robô novo'} acabou de sair da fábrica. Venha ver os primeiros passos.`); }
    if (tipo === 'descoberta') return av('descoberta', '💎 Mineral novo descoberto!', `O laboratório identificou ${MINERAIS[d.mineral]?.nome || 'um material novo'}.`);
    if (tipo !== 'fx') return;
    if (d.tipo === 'lancamento') av('lancamento', '🚀 Foguete decolando!', 'A colônia está lançando um foguete para a Terra agora.');
    else if (d.tipo === 'marco') { const M = MARCOS.find((x) => x.id === d.id); if (M) av('marco', `🏆 Marco: ${M.nome}`, M.desc); }
    else if (d.tipo === 'tempestade' && d.fase === 'aviso') av('tempestade', '☀️ Tempestade solar chegando', 'Os robôs vão correr para se proteger. Venha acompanhar.');
    else if (d.tipo === 'impacto') av('impacto', '☄️ Meteorito caiu perto da base!', 'Uma cratera nova se formou. Ajude a dar o nome dela.');
    else if (d.tipo === 'missao' && d.fase === 'nova') { const M = this.c.e.missao; if (M) av('missao', '📨 Pedido da Terra', `${M.txt} em 4 horas. Será que os robôs conseguem?`); }
  }

  enviarMudancas() {
    const s = this.sujos, c = this.c;
    const msg = { t: 'lua_u' };
    if (s.robos.size) msg.robos = [...s.robos].map((id) => c.e.robos.find((r) => r.id === id)).filter(Boolean).map((r) => c.roboPub(r));
    if (s.est.size) msg.est = [...s.est].map((id) => c.e.est.find((o) => o.id === id)).filter(Boolean).map((o) => c.estPub(o));
    if (s.dep.size) msg.dep = [...s.dep.values()].map((d) => ({ id: d.id, rest: Math.round(d.rest), desc: d.desc }));
    if (s.expl.length) msg.expl = s.expl;
    if (s.tr.length) msg.tr = s.tr;
    this.sujos = { robos: new Set(), est: new Set(), dep: new Map(), expl: [], tr: [] };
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
    p.uid = /^[a-z0-9]{8,24}$/.test(msg.uid || '') ? msg.uid : 'x' + p.id;
    p.tv = !!msg.tv;
    if (!p.tv) { const t = this.trip(p.uid, true); t.n = p.nome; t.a = p.avatar; }
    cliente.jogador = p;
    this.jogadores.set(cliente, p);
    // o estado completo vai em partes para nenhuma mensagem ficar grande demais
    const ini = this.c.inicial();
    const { est, expl, ...resto } = ini;
    resto.votos = this.contarVotos();
    resto.bat = this.batPub();
    resto.sinal = this.sinalPub();
    resto.vapid = this.avisos.chavePublica;
    cliente.enviar({ t: 'bemvindo', voce: p.id, lua: resto, espectadores: this.lista() });
    const tb = this.c.trafegoBuf(3, true);
    for (let i = 0; i < tb.length; i += 50000) cliente.enviar({ t: 'lua_ini_traf', b: tb.subarray(i, i + 50000).toString('base64') });
    // marcas de pneu em partes inteiras por robô (cada parte < ~50 kB)
    const rb = this.c.rastrosBuf();
    for (let o = 0, ini = 0; o <= rb.length; ) {
      const fim = o >= rb.length;
      const prox = fim ? o : o + 6 + rb.readUInt16LE(o + 4) * 4;
      if (fim || (prox - ini > 50000 && o > ini)) { if (o > ini) cliente.enviar({ t: 'lua_ini_rastro', b: rb.subarray(ini, o).toString('base64') }); ini = o; }
      if (fim) break;
      o = prox;
    }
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
      const tr = this.trip(p.uid); if (tr) tr.r = (tr.r || 0) + 1;
      this.transmitir({ t: 'reacao', id: p.id, e: msg.e, nome: p.nome });
    } else if (msg.t === 'votar' && typeof msg.p === 'string') {
      const agora = Date.now();
      if (agora - (p.ultVoto || 0) < 1500) return;
      if (!this.c.opcoesPesquisa().includes(msg.p)) return;
      p.ultVoto = agora;
      if (this.votos.get(p.uid) !== msg.p) { const tr = this.trip(p.uid); if (tr) tr.v = (tr.v || 0) + 1; }
      this.votos.set(p.uid, msg.p);
      this.transmitir({ t: 'lua_votos', v: this.contarVotos() });
    } else if (msg.t === 'batizar' || msg.t === 'batVoto') {
      this.receberBatismo(p, msg);
    } else if (msg.t === 'sinal') {
      this.receberSinal(p, msg);
    } else if (msg.t === 'trip') {
      const agora = Date.now();
      if (agora - (p.ultTrip || 0) < 3000) return;
      p.ultTrip = agora;
      cliente.enviar({ t: 'lua_trip', ...this.tripPub(p.uid) });
    } else if (msg.t === 'push') {
      const agora = Date.now();
      if (agora - (p.ultPush || 0) < 2000) return;
      p.ultPush = agora;
      if (msg.on) { const ok = this.avisos.inscrever(msg.sub, p.uid); cliente.enviar({ t: 'lua_push', ok }); }
      else if (typeof msg.endpoint === 'string') this.avisos.remover(msg.endpoint);
    }
  }

  // ---------- batismo: quem assiste sugere e vota o nome de um robô novo ou de uma cratera ----------
  batPub() {
    const B = this.bat; if (!B) return null;
    const { b } = B;
    return { tipo: b.tipo, alvo: b.alvo, desc: b.desc, padrao: b.padrao, x: b.x, z: b.z, resta: Math.max(0, Math.round((B.fim - Date.now()) / 1000)), sug: B.sug.map((s) => ({ nome: s.nome, por: s.por, v: s.votos.size })) };
  }
  tickBatismo() {
    const fila = this.c.e.filaBat;
    if (!this.bat) {
      const b = fila[0]; if (!b) return;
      fila.shift();
      if (b.tipo === 'robo' && !this.c.e.robos.some((r) => r.id === b.alvo)) return;
      // ninguém assistindo: fica o nome padrão
      if (!this.jogadores.size) { this.c.aplicarNome(b, b.padrao, null); return; }
      this.bat = { b, fim: Date.now() + BAT_S * 1000, sug: [] };
      this.transmitir({ t: 'lua_bat', b: this.batPub(), novo: 1 });
      return;
    }
    if (Date.now() < this.bat.fim) return;
    const { b, sug } = this.bat;
    this.bat = null;
    let v = null; for (const s of sug) if (s.votos.size && (!v || s.votos.size > v.votos.size)) v = s;
    if (v) { const t = this.trip(v.uid); if (t) t.b = (t.b || 0) + 1; }
    this.c.aplicarNome(b, v ? v.nome : b.padrao, v ? v.por : null);
    this.transmitir({ t: 'lua_bat', b: null, res: { tipo: b.tipo, nome: v ? v.nome : b.padrao, por: v ? v.por : null, desc: b.desc } });
  }
  receberBatismo(p, msg) {
    const B = this.bat; if (!B) return;
    const agora = Date.now();
    if (agora - (p.ultBat || 0) < 700) return;
    p.ultBat = agora;
    const votar = (s) => { for (const x of B.sug) x.votos.delete(p.uid); s.votos.add(p.uid); };
    if (msg.t === 'batVoto') {
      const s = B.sug.find((x) => x.nome === msg.nome); if (!s) return;
      votar(s);
    } else {
      const nome = nomeValido(msg.nome);
      if (!nome) return p.cliente.enviar({ t: 'lua_bat_erro', txt: 'Esse nome não pode. Use só letras e números, sem palavrões.' });
      const igual = B.sug.find((x) => x.nome.toLowerCase() === nome.toLowerCase());
      if (igual) votar(igual);
      else {
        if (B.sug.some((x) => x.uid === p.uid)) return p.cliente.enviar({ t: 'lua_bat_erro', txt: 'Você já sugeriu um nome. Agora é votar!' });
        if (B.sug.length >= 8) return p.cliente.enviar({ t: 'lua_bat_erro', txt: 'Já tem 8 sugestões. Vote numa delas!' });
        const s = { nome, por: p.nome, uid: p.uid, votos: new Set() };
        B.sug.push(s); votar(s);
      }
    }
    this.transmitir({ t: 'lua_bat', b: this.batPub() });
  }

  // ---------- Sinal da Terra: todo mundo tocando junto enche a barra; cheia, os robôs ganham impulso ----------
  metaSinal() { let n = 0; for (const p of this.jogadores.values()) if (!p.tv) n++; return Math.min(900, 120 + 50 * Math.max(0, n - 1)); }
  sinalPub() {
    const c = this.c, cd = Math.max(0, Math.round((c.e.proxSinal || 0) - c.e.t));
    return { c: Math.round(this.sinal.carga), m: this.metaSinal(), cd, on: c.impulsoAtivo() ? c.e.impulso.fim : 0 };
  }
  enviarSinal() { this.sinal.mudou = false; this.sinal.env = Date.now(); this.transmitir({ t: 'lua_sinal', s: this.sinalPub() }); }
  receberSinal(p, msg) {
    const S = this.sinal, c = this.c;
    if (c.impulsoAtivo() || c.e.t < (c.e.proxSinal || 0)) return;
    const agora = Date.now();
    if (agora - (p.sinalJ || 0) > 1000) { p.sinalJ = agora; p.sinalN = 0; }
    const n = Math.max(0, Math.min(12 - (p.sinalN || 0), Math.floor(+msg.n || 0), 12));
    if (!n) return;
    p.sinalN = (p.sinalN || 0) + n;
    S.carga += n; S.ult = agora; S.mudou = true;
    S.quem.set(p.uid, (S.quem.get(p.uid) || 0) + n);
    const t = this.trip(p.uid); if (t) t.s = (t.s || 0) + n;
    if (S.carga >= this.metaSinal()) {
      c.impulso(S.quem.size);
      c.e.proxSinal = c.e.t + 180 + 15 * 60;
      S.carga = 0; S.quem.clear();
      this.enviarSinal();
    }
  }
  tickSinal() {
    const S = this.sinal;
    if (S.carga > 0 && Date.now() - S.ult > 8000) { S.carga = Math.max(0, S.carga - this.metaSinal() * 0.03); S.mudou = true; }
  }

  // ---------- tripulação: quem acompanha a colônia ----------
  trip(uid, criar = false) {
    const T = this.c.e.trip;
    if (!uid) return null;
    if (!T[uid] && criar) {
      T[uid] = { n: 'Visitante', a: '🧑‍🚀', seg: 0, dias: 0, ud: '', pr: Date.now() };
      const ks = Object.keys(T);
      if (ks.length > TRIP_MAX) { ks.sort((a, b) => (T[a].seg || 0) - (T[b].seg || 0)); for (const k of ks.slice(0, ks.length - TRIP_MAX)) if (k !== uid) delete T[k]; }
    }
    return T[uid] || null;
  }
  tickTripulacao() {
    const hoje = diaBR();
    for (const p of this.jogadores.values()) {
      if (p.tv) continue;
      const t = this.trip(p.uid, true);
      t.seg = (t.seg || 0) + 10;
      if (t.ud !== hoje) { t.ud = hoje; t.dias = (t.dias || 0) + 1; }
    }
  }
  tripPub(uid) {
    const T = this.c.e.trip;
    const pub = (k) => { const t = T[k]; return { n: t.n, a: t.a, seg: t.seg || 0, dias: t.dias || 0, v: t.v || 0, vv: t.vv || 0, r: t.r || 0, s: t.s || 0, b: t.b || 0, f: t.f || 0, m: t.m || 0, eu: k === uid }; };
    const ks = Object.keys(T).sort((a, b) => (T[b].seg || 0) - (T[a].seg || 0));
    const pos = ks.indexOf(uid);
    return { top: ks.slice(0, 10).map(pub), eu: pos >= 0 ? { ...pub(uid), pos: pos + 1 } : null, total: ks.length };
  }
}
