// Rumo ao Topo — quiz ao vivo: todos respondem a mesma pergunta ao mesmo tempo e sobem uma escada de 15 degraus
// até 1 milhão de pontos. Errou, cai para o último degrau seguro; pode parar antes e levar o que tem.
// Quem cai, para ou chega no meio da partida vira plateia: continua palpitando, e esses palpites alimentam
// a ajuda "Plateia" de quem ainda está subindo.
import crypto from 'node:crypto';

export const ESCADA = [1000, 2000, 3000, 5000, 10000, 20000, 30000, 50000, 75000, 100000, 150000, 250000, 400000, 600000, 1000000];
export const SEGUROS = [5, 10]; // degraus garantidos (contando de 1)
export const CONFIG = {
  tempos: { 1: 20000, 2: 25000, 3: 30000, 4: 30000 }, // tempo para responder, por dificuldade
  revelaMs: 5000,
  inicioMs: 5000,
  intervaloMs: 14000,      // ranking da partida antes da próxima
  inativoMs: 4 * 60 * 1000,
  avisoInativoMs: 30000,
};
if (process.env.PERGUNTA_S) for (const k in CONFIG.tempos) CONFIG.tempos[k] = Number(process.env.PERGUNTA_S) * 1000; // só para testes
if (process.env.INATIVO_S) CONFIG.inativoMs = Number(process.env.INATIVO_S) * 1000; // só para testes

const limpaTexto = (s, max) => String(s ?? '').replace(/[\u0000-\u001f\u007f<>]/g, '').replace(/\s+/g, ' ').trim().slice(0, max);
const AVATARES = ['🦊', '🐼', '🐸', '🦁', '🐯', '🐵', '🦄', '🐙', '🐧', '🐨', '🐰', '🦉', '🐢', '🦖', '🐳', '🦜', '🐝', '🦋', '👽', '🤖', '👻', '🎃', '🐶', '🐱'];
const REACOES = ['😂', '🔥', '👏', '😱', '🤔', '💀', '😍', '🙈'];
const CORES = ['#ff4fa3', '#29d8ff', '#ffd23f', '#3ff28d', '#ff8a3d', '#b48cff', '#ff6b6b', '#4dffdf', '#c6ff4d', '#ff9ff3', '#7aa2ff', '#ffb36b'];
const ACERTO_PLATEIA = { 1: 0.82, 2: 0.66, 3: 0.52, 4: 0.4 }; // plateia "virtual" quando há pouca gente real

const rnd = (n) => crypto.randomInt(n);
function embaralhar(arr) {
  const a = arr.slice();
  for (let i = a.length - 1; i > 0; i--) { const j = rnd(i + 1); [a[i], a[j]] = [a[j], a[i]]; }
  return a;
}
export const dificuldade = (n) => (n <= 4 ? 1 : n <= 8 ? 2 : n <= 12 ? 3 : 4); // n = degrau (1..15)
export const premioSeguro = (subiu) => { let v = 0; for (const s of SEGUROS) if (subiu >= s) v = ESCADA[s - 1]; return v; };
export const premioAte = (subiu) => (subiu > 0 ? ESCADA[subiu - 1] : 0);

// Lê o arquivo de perguntas: dificuldade|pergunta|certa|errada|errada|errada
export function lerPerguntas(texto) {
  return texto.split(/\r?\n/).filter((l) => l.trim() && !l.startsWith('#')).map((l, id) => {
    const [d, q, certa, ...erradas] = l.split('|').map((x) => x.trim());
    return { id, d: Number(d), q, certa, erradas };
  });
}

export class Sala {
  constructor(perguntas) {
    this.banco = perguntas;
    this.usadas = new Set();      // não repete pergunta até gastar as da dificuldade
    this.jogadores = new Map();   // token -> jogador
    this.estado = 'parada';       // parada | inicio | pergunta | revela | fim
    this.proximoEm = 0;
    this.partida = null;
    this.nPartida = 0;
    this.ultima = null;
    this.recorde = null;          // maior prêmio desde que o servidor ligou
    this.proxCor = 0;
    this.timer = setInterval(() => this.tick(), 150);
  }

  // ---------- perguntas ----------
  sortear(d, evitar = new Set()) {
    let pool = this.banco.filter((p) => p.d === d && !this.usadas.has(p.id) && !evitar.has(p.id));
    if (!pool.length) { for (const p of this.banco) if (p.d === d) this.usadas.delete(p.id); pool = this.banco.filter((p) => p.d === d && !evitar.has(p.id)); }
    const p = pool[rnd(pool.length)];
    this.usadas.add(p.id);
    const ops = embaralhar([p.certa, ...p.erradas]);
    return { id: p.id, d, q: p.q, ops, certa: ops.indexOf(p.certa) };
  }

  // ---------- jogadores ----------
  online() { return [...this.jogadores.values()].filter((p) => p.cliente); }
  naPartida(p) { return this.partida && p.partidaN === this.partida.n; }
  subindo() { return [...this.jogadores.values()].filter((p) => this.naPartida(p) && p.status === 'jogando'); }

  publico(p) {
    const na = this.naPartida(p);
    return {
      id: p.id, nome: p.nome, avatar: p.avatar, cor: p.cor, online: !!p.cliente, melhor: p.melhor,
      status: na ? p.status : 'plateia', subiu: na ? p.subiu : 0, premio: na ? p.premio : 0,
      respondeu: this.estado === 'pergunta' && na && p.status === 'jogando' && p.resp != null,
    };
  }

  lista() {
    const ordem = { jogando: 0, venceu: 1, parou: 2, caiu: 3, plateia: 4 };
    return [...this.jogadores.values()].map((p) => this.publico(p))
      .sort((a, b) => (b.online ? 1 : 0) - (a.online ? 1 : 0) || ordem[a.status] - ordem[b.status] || b.subiu - a.subiu || b.premio - a.premio)
      .slice(0, 60);
  }

  entrar(cliente, msg) {
    const token = limpaTexto(msg.token, 40) || crypto.randomUUID();
    const nome = limpaTexto(msg.nome, 16) || 'Anônimo';
    const avatar = AVATARES.includes(msg.avatar) ? msg.avatar : AVATARES[rnd(AVATARES.length)];
    let p = this.jogadores.get(token);
    const voltou = !!p;
    if (p) {
      if (p.cliente && p.cliente !== cliente) { const velho = p.cliente; p.cliente = null; velho.enviar({ t: 'expulso', motivo: 'Você entrou em outra aba.' }); setTimeout(() => velho.fechar(), 300); }
      p.nome = nome; p.avatar = avatar;
    } else {
      p = { id: crypto.randomBytes(4).toString('hex'), token, nome, avatar, cor: CORES[this.proxCor++ % CORES.length], melhor: 0, entrou: Date.now(), partidaN: -1, status: 'plateia', subiu: 0, premio: 0, ultimaReacao: 0 };
      this.jogadores.set(token, p);
    }
    p.cliente = cliente;
    cliente.jogador = p;
    p.ultimaAcao = Date.now(); p.avisado = false;
    if (this.estado === 'parada') { this.estado = 'inicio'; this.proximoEm = Date.now() + CONFIG.inicioMs; }
    cliente.enviar({ t: 'bemvindo', voce: p.id, config: { escada: ESCADA, seguros: SEGUROS }, jogadores: this.lista(), estado: this.estadoPara(p) });
    this.transmitir({ t: 'sistema', texto: `${p.avatar} ${p.nome} ${voltou ? 'voltou' : 'entrou'}`, tipo: 'entrou' }, cliente);
    this.enviarLista();
  }

  sair(cliente) {
    const p = cliente.jogador;
    if (!p || p.cliente !== cliente) return;
    p.cliente = null;
    this.transmitir({ t: 'sistema', texto: `${p.avatar} ${p.nome} saiu`, tipo: 'saiu' });
    this.enviarLista();
    if (!this.online().length) { this.estado = 'parada'; this.partida = null; this.vaziaDesde = Date.now(); }
  }

  // ---------- comunicação ----------
  transmitir(obj, exceto) { for (const p of this.jogadores.values()) if (p.cliente && p.cliente !== exceto) p.cliente.enviar(obj); }
  enviarLista() { this.transmitir({ t: 'jogadores', jogadores: this.lista() }); }
  listaEmBreve() {
    if (this.listaPendente) return;
    this.listaPendente = true;
    setTimeout(() => { this.listaPendente = false; this.enviarLista(); }, 400);
  }

  // situação do próprio jogador na partida
  eu(p) {
    const na = this.naPartida(p);
    return { status: na ? p.status : 'plateia', subiu: na ? p.subiu : 0, premio: na ? p.premio : 0, ajudas: na ? { ...p.ajudas } : null };
  }

  perguntaPara(p, agora = Date.now()) {
    const r = this.partida;
    const q = (this.naPartida(p) && p.propria) || r.q;
    return {
      n: r.idx + 1, valor: ESCADA[r.idx], seguro: premioSeguro(r.idx), parar: premioAte(r.idx), d: q.d, q: q.q, ops: q.ops,
      resta: Math.max(0, r.fimEm - agora), total: r.tempo, propria: !!(this.naPartida(p) && p.propria),
      resp: this.naPartida(p) && p.status === 'jogando' ? p.resp : p.palpite, cortadas: this.naPartida(p) ? p.cortadas || [] : [],
      partida: r.n, eu: this.eu(p), ...this.contagemRespostas(),
    };
  }

  estadoPara(p) {
    const agora = Date.now();
    const base = { fase: this.estado, resta: Math.max(0, this.proximoEm - agora), recorde: this.recorde };
    if (this.estado === 'pergunta') return { ...base, pergunta: this.perguntaPara(p, agora) };
    if (this.estado === 'revela' && this.partida) return { ...base, revela: this.partida.ultimaRevela?.[p.id] || this.partida.revelaGeral, eu: this.eu(p) };
    if (this.estado === 'fim' && this.ultima) return { ...base, ultima: this.ultima };
    return base;
  }

  contagemRespostas() {
    const s = this.subindo();
    return { responderam: s.filter((p) => p.resp != null).length, subindo: s.length };
  }

  // ---------- mensagens ----------
  receber(cliente, msg) {
    const p = cliente.jogador;
    if (!p || p.cliente !== cliente) return;
    if (['resposta', 'reacao', 'ativo', 'ajuda'].includes(msg.t)) { p.ultimaAcao = Date.now(); p.avisado = false; }
    if (msg.t === 'resposta') this.resposta(p, msg.i);
    else if (msg.t === 'ajuda') this.ajuda(p, msg.tipo);
    else if (msg.t === 'reacao') this.reacao(p, msg.e);
  }

  reacao(p, e) {
    const agora = Date.now();
    if (!REACOES.includes(e) || agora - p.ultimaReacao < 600) return;
    p.ultimaReacao = agora;
    this.transmitir({ t: 'reacao', id: p.id, e });
  }

  resposta(p, i) {
    if (this.estado !== 'pergunta' || !Number.isInteger(i) || i < 0 || i > 3) return;
    if (this.naPartida(p) && p.status === 'jogando') {
      if (p.resp != null || (p.cortadas || []).includes(i)) return;
      p.resp = i; p.respEm = Date.now();
      p.cliente?.enviar({ t: 'travou', i });
      this.transmitir({ t: 'respondidos', ...this.contagemRespostas() });
      this.listaEmBreve();
      // todo mundo que está subindo já respondeu: não precisa esperar o tempo acabar
      if (this.subindo().every((x) => x.resp != null)) this.partida.fimEm = Math.min(this.partida.fimEm, Date.now() + 900);
    } else {
      // plateia: palpite livre, pode mudar até o tempo acabar
      p.palpite = i;
      p.cliente?.enviar({ t: 'travou', i, plateia: true });
    }
  }

  ajuda(p, tipo) {
    const r = this.partida;
    if (this.estado !== 'pergunta' || !this.naPartida(p) || p.status !== 'jogando' || p.resp != null) return;
    if (tipo === 'parar') {
      p.status = 'parou'; p.premio = premioAte(r.idx);
      p.cliente?.enviar({ t: 'parou', premio: p.premio, eu: this.eu(p) });
      this.transmitir({ t: 'sistema', texto: `${p.avatar} ${p.nome} parou com ${fmt(p.premio)}`, tipo: 'parou' }, p.cliente);
      this.transmitir({ t: 'respondidos', ...this.contagemRespostas() });
      this.enviarLista();
      if (this.subindo().every((x) => x.resp != null)) r.fimEm = Math.min(r.fimEm, Date.now() + 900);
      return;
    }
    if (!p.ajudas[tipo]) return;
    p.ajudas[tipo] = false;
    const q = p.propria || r.q;
    if (tipo === 'corta') {
      p.cortadas = embaralhar([0, 1, 2, 3].filter((k) => k !== q.certa)).slice(0, 2);
      p.cliente?.enviar({ t: 'cortadas', idx: p.cortadas, eu: this.eu(p) });
    } else if (tipo === 'plateia') {
      p.cliente?.enviar({ t: 'plateia', ...this.votosPlateia(p, q), eu: this.eu(p) });
    } else if (tipo === 'troca') {
      p.propria = this.sortear(q.d, new Set([r.q.id, q.id]));
      p.cortadas = [];
      p.cliente?.enviar({ t: 'trocada', pergunta: this.perguntaPara(p) });
    }
  }

  // o que a plateia acha: palpites reais de quem está assistindo (e de quem já travou a resposta),
  // completados com uma plateia "virtual" quando há pouca gente
  votosPlateia(p, q) {
    const votos = [0, 0, 0, 0];
    let reais = 0;
    if (!p.propria) {
      for (const o of this.jogadores.values()) {
        if (o === p || !o.cliente) continue;
        const v = this.naPartida(o) && o.status === 'jogando' ? o.resp : o.palpite;
        if (v != null && !(p.cortadas || []).includes(v)) { votos[v]++; reais++; }
      }
    }
    if (reais < 6) {
      const acerto = ACERTO_PLATEIA[q.d];
      const livres = [0, 1, 2, 3].filter((k) => !(p.cortadas || []).includes(k));
      for (let k = 0; k < 24; k++) {
        if (Math.random() < acerto) votos[q.certa]++;
        else votos[livres[rnd(livres.length)]]++;
      }
    }
    const total = votos.reduce((a, b) => a + b, 0) || 1;
    return { pct: votos.map((v) => Math.round((100 * v) / total)), reais };
  }

  // ---------- ciclo ----------
  novaPartida() {
    this.nPartida += 1;
    const perguntas = [];
    this.partida = { n: this.nPartida, idx: -1, q: null, fimEm: 0, tempo: 0, inicio: Date.now(), perguntas };
    for (const p of this.jogadores.values()) {
      if (!p.cliente) continue;
      Object.assign(p, { partidaN: this.nPartida, status: 'jogando', subiu: 0, premio: 0, ajudas: { corta: true, plateia: true, troca: true }, resp: null, palpite: null, propria: null, cortadas: [] });
    }
    if (process.env.DEBUG) console.log(`[topo] partida ${this.nPartida} com ${this.subindo().length} jogadores`);
    this.transmitir({ t: 'partida', n: this.nPartida });
    this.abrirPergunta();
  }

  abrirPergunta() {
    const r = this.partida;
    r.idx += 1;
    const d = dificuldade(r.idx + 1);
    r.q = this.sortear(d);
    r.tempo = CONFIG.tempos[d];
    r.fimEm = Date.now() + r.tempo;
    this.estado = 'pergunta';
    for (const p of this.jogadores.values()) { p.resp = null; p.palpite = null; p.propria = null; p.cortadas = []; }
    if (process.env.DEBUG) console.log(`[topo] ${r.idx + 1}: ${r.q.q} -> ${r.q.ops[r.q.certa]}`);
    for (const p of this.jogadores.values()) if (p.cliente) p.cliente.enviar({ t: 'pergunta', ...this.perguntaPara(p) });
    this.enviarLista();
  }

  revelar() {
    const r = this.partida;
    const subindo = this.subindo();
    const dist = [0, 0, 0, 0];
    let acertaram = 0, cairam = 0;
    for (const p of subindo) {
      const q = p.propria || r.q;
      if (!p.propria && p.resp != null) dist[p.resp]++;
      if (p.resp === q.certa) {
        p.subiu = r.idx + 1; p.premio = ESCADA[r.idx]; acertaram++;
        if (p.subiu === ESCADA.length) p.status = 'venceu';
      } else { p.status = 'caiu'; p.premio = premioSeguro(p.subiu); cairam++; }
    }
    let palpitesCertos = 0, palpites = 0;
    for (const p of this.jogadores.values()) if (!subindo.includes(p) && p.palpite != null) { palpites++; if (p.palpite === r.q.certa) palpitesCertos++; }
    r.revelaGeral = { n: r.idx + 1, certa: r.q.certa, resposta: r.q.ops[r.q.certa], dist, acertaram, cairam, palpites, palpitesCertos };
    r.ultimaRevela = {};
    this.estado = 'revela';
    this.proximoEm = Date.now() + CONFIG.revelaMs;
    for (const p of this.jogadores.values()) {
      const minha = p.propria ? { certa: p.propria.certa, resposta: p.propria.ops[p.propria.certa] } : {};
      const msg = { ...r.revelaGeral, ...minha, minha: subindo.includes(p) ? p.resp : p.palpite, subindo: subindo.includes(p), acertou: subindo.includes(p) ? p.status !== 'caiu' : p.palpite === r.q.certa, eu: this.eu(p) };
      r.ultimaRevela[p.id] = msg;
      if (p.cliente) p.cliente.enviar({ t: 'revela', ...msg });
    }
    this.enviarLista();
  }

  fimPartida() {
    const r = this.partida;
    const ranking = [...this.jogadores.values()].filter((p) => this.naPartida(p))
      .sort((a, b) => b.premio - a.premio || b.subiu - a.subiu)
      .map((p) => ({ id: p.id, nome: p.nome, avatar: p.avatar, cor: p.cor, premio: p.premio, subiu: p.subiu, status: p.status }));
    for (const p of this.jogadores.values()) if (this.naPartida(p)) p.melhor = Math.max(p.melhor, p.premio);
    const top = ranking[0];
    if (top && top.premio > 0 && (!this.recorde || top.premio > this.recorde.premio)) this.recorde = { nome: top.nome, avatar: top.avatar, premio: top.premio };
    this.ultima = { n: r.n, ranking, recorde: this.recorde, proxima: CONFIG.intervaloMs };
    this.estado = 'fim';
    this.proximoEm = Date.now() + CONFIG.intervaloMs;
    this.transmitir({ t: 'fim', ...this.ultima });
    this.partida = null;
    this.enviarLista();
  }

  verificarInativos(agora) {
    for (const p of this.jogadores.values()) {
      if (!p.cliente) continue;
      const parado = agora - p.ultimaAcao;
      if (parado >= CONFIG.inativoMs) {
        const c = p.cliente;
        c.enviar({ t: 'inativo' });
        setTimeout(() => c.fechar(), 300);
        this.sair(c);
      } else if (!p.avisado && parado >= CONFIG.inativoMs - CONFIG.avisoInativoMs) {
        p.avisado = true;
        p.cliente.enviar({ t: 'avisoInativo', resta: CONFIG.inativoMs - parado });
      }
    }
  }

  tick() {
    const agora = Date.now();
    if (this.estado === 'parada') {
      // vazia há muito tempo: esquece quem passou por aqui
      if (this.jogadores.size && !this.online().length && agora - (this.vaziaDesde || agora) > 30 * 60 * 1000) this.jogadores.clear();
      return;
    }
    if (agora - (this.ultimaVerificacao || 0) > 1000) { this.ultimaVerificacao = agora; this.verificarInativos(agora); if (this.estado === 'parada') return; }
    if (this.estado === 'inicio' && agora >= this.proximoEm) return this.novaPartida();
    if (this.estado === 'pergunta' && agora >= this.partida.fimEm) return this.revelar();
    if (this.estado === 'revela' && agora >= this.proximoEm) {
      const r = this.partida;
      if (!this.subindo().length || r.idx + 1 >= ESCADA.length) return this.fimPartida();
      return this.abrirPergunta();
    }
    if (this.estado === 'fim' && agora >= this.proximoEm) return this.novaPartida();
  }
}

export const fmt = (v) => (v >= 1000000 ? `${v / 1000000} milhão` : v >= 1000 ? `${v / 1000} mil` : `${v}`);
