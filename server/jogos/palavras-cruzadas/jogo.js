// Palavras Cruzadas ao vivo — COOPERATIVO: todo mundo resolve a mesma cruzadinha junto. Quando a grade fica
// completa, a equipe passa de fase; cada fase tem mais palavras e menos dicas. Não há pontos nem disputa:
// o jogo só mostra quantas palavras cada um ajudou a resolver.
import crypto from 'node:crypto';
import { gerarCruzada } from './cruzada.js';

export const CONFIG = {
  intervaloMs: 9000,        // comemoração entre uma fase e outra
  inicioMs: 3500,
  esperaErroMs: 1000,       // depois de um erro, espera um pouco antes de tentar de novo
  inativoMs: 4 * 60 * 1000,
  avisoInativoMs: 30000,
  resetVazioMs: 30 * 60 * 1000, // sala vazia por 30 min: a equipe volta para a fase 1
};
if (process.env.INATIVO_S) CONFIG.inativoMs = Number(process.env.INATIVO_S) * 1000; // só para testes
const DICA_TESTE = process.env.DICA_S ? Number(process.env.DICA_S) * 1000 : 0; // só para testes

// Dificuldade de cada fase: quantas palavras, até quantas letras e de quanto em quanto tempo vem uma letra de dica
export function nivel(fase) {
  const f = Math.max(1, fase);
  return {
    palavras: Math.min(5 + f, 14),
    maxLetras: f === 1 ? 6 : f === 2 ? 7 : f <= 4 ? 8 : 10,
    dicaAposMs: DICA_TESTE || Math.min(30000 + 10000 * f, 120000),
    dicaCadaMs: DICA_TESTE || Math.min(15000 + 4000 * f, 50000),
  };
}

export const norm = (s) => String(s).normalize('NFD').replace(/[̀-ͯ]/g, '').toUpperCase().replace(/[^A-Z]/g, '');
const limpaTexto = (s, max) => String(s ?? '').replace(/[\u0000-\u001f\u007f<>]/g, '').replace(/\s+/g, ' ').trim().slice(0, max);
const AVATARES = ['🦊', '🐼', '🐸', '🦁', '🐯', '🐵', '🦄', '🐙', '🐧', '🐨', '🐰', '🦉', '🐢', '🦖', '🐳', '🦜', '🐝', '🦋', '👽', '🤖', '👻', '🎃', '🐶', '🐱'];
const REACOES = ['😂', '🔥', '👏', '😱', '🤔', '💀', '😍', '🙈'];
const CORES = ['#ff4fa3', '#29d8ff', '#ffd23f', '#3ff28d', '#ff8a3d', '#b48cff', '#ff6b6b', '#4dffdf', '#c6ff4d', '#ff9ff3', '#7aa2ff', '#ffb36b'];

const rnd = (n) => crypto.randomInt(n);
const chave = (w, i) => (w.dir === 'H' ? `${w.x + i},${w.y}` : `${w.x},${w.y + i}`);

export class Sala {
  constructor(pistas) {
    this.pistas = pistas;
    this.jogadores = new Map(); // token -> jogador
    this.fase = 0;              // número da fase atual
    this.estado = 'parada';     // parada | inicio | jogando | festa
    this.proximoEm = 0;
    this.rodada = null;
    this.ultima = null;
    this.recorde = 0;           // maior fase completada desde que o servidor ligou
    this.proxCor = 0;
    this.recentes = [];         // palavras das últimas fases, para não repetir logo
    this.timer = setInterval(() => this.tick(), 200);
  }

  // ---------- jogadores ----------
  online() { return [...this.jogadores.values()].filter((p) => p.cliente); }

  doJogador(p) {
    const r = this.rodada;
    if (r && p.faseN !== r.n) { p.faseN = r.n; p.qtd = 0; }
    return p;
  }

  publico(p) {
    const naFase = this.rodada && p.faseN === this.rodada.n;
    return { id: p.id, nome: p.nome, avatar: p.avatar, cor: p.cor, palavras: p.palavras, online: !!p.cliente, qtd: naFase ? p.qtd : 0 };
  }

  lista() {
    return [...this.jogadores.values()].sort((a, b) => (b.cliente ? 1 : 0) - (a.cliente ? 1 : 0) || a.entrou - b.entrou).map((p) => this.publico(p));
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
      p = { id: crypto.randomBytes(4).toString('hex'), token, nome, avatar, cor: CORES[this.proxCor++ % CORES.length], palavras: 0, entrou: Date.now(), faseN: -1, qtd: 0, esperaAte: 0, ultimaReacao: 0 };
      this.jogadores.set(token, p);
    }
    p.cliente = cliente;
    cliente.jogador = p;
    p.ultimaAcao = Date.now(); p.avisado = false;
    // a sala estava vazia: retoma a fase de onde parou ou começa a primeira
    if (this.estado === 'parada') {
      if (this.rodada && !this.rodada.completa) { this.estado = 'jogando'; this.rodada.proxDica = Date.now() + nivel(this.rodada.n).dicaAposMs; }
      else { this.estado = 'inicio'; this.proximoEm = Date.now() + CONFIG.inicioMs; }
    }
    cliente.enviar({ t: 'bemvindo', voce: p.id, config: { coop: true }, jogadores: this.lista(), estado: this.estadoPara(p) });
    this.transmitir({ t: 'sistema', texto: `${p.avatar} ${p.nome} ${voltou ? 'voltou' : 'entrou'} na equipe`, tipo: 'entrou' }, cliente);
    this.enviarLista();
    if (this.estado === 'inicio') this.transmitir({ t: 'inicio', em: Math.max(0, this.proximoEm - Date.now()) }, cliente);
  }

  sair(cliente) {
    const p = cliente.jogador;
    if (!p || p.cliente !== cliente) return;
    p.cliente = null;
    this.transmitir({ t: 'sistema', texto: `${p.avatar} ${p.nome} saiu`, tipo: 'saiu' });
    this.enviarLista();
    // ninguém online: congela a fase (quem voltar continua dela)
    if (!this.online().length) { this.estado = 'parada'; if (this.rodada?.completa) this.rodada = null; }
  }

  // ---------- comunicação ----------
  transmitir(obj, exceto) {
    for (const p of this.jogadores.values()) if (p.cliente && p.cliente !== exceto) p.cliente.enviar(obj);
  }
  enviarLista() { this.transmitir({ t: 'jogadores', jogadores: this.lista() }); }
  listaEmBreve() {
    const agora = Date.now();
    if (this.ultimaLista == null || agora - this.ultimaLista > 1500) { this.ultimaLista = agora; this.enviarLista(); }
    else if (!this.listaPendente) { this.listaPendente = true; setTimeout(() => { this.listaPendente = false; this.ultimaLista = Date.now(); this.enviarLista(); }, 1500); }
  }

  // o que o jogador pode ver: posições, pistas e só as letras já reveladas
  rodadaPara(p, agora = Date.now()) {
    const r = this.rodada;
    this.doJogador(p);
    return {
      n: r.n, fase: r.n, larg: r.larg, alt: r.alt, decorrido: agora - r.inicio, recorde: this.recorde,
      palavras: r.palavras.map((w, i) => ({ i, n: w.n, dir: w.dir, x: w.x, y: w.y, len: w.p.length, d: w.d, por: w.por })),
      letras: Object.fromEntries(r.reveladas), qtd: p.qtd,
    };
  }

  estadoPara(p) {
    const agora = Date.now();
    const base = { fase: this.estado, n: this.fase, resta: Math.max(0, this.proximoEm - agora) };
    if (this.estado === 'jogando' && this.rodada) return { ...base, rodada: this.rodadaPara(p, agora) };
    if (this.estado === 'festa' && this.ultima) return { ...base, ultima: this.ultima };
    return base;
  }

  // ---------- mensagens do cliente ----------
  receber(cliente, msg) {
    const p = cliente.jogador;
    if (!p || p.cliente !== cliente) return;
    if (msg.t === 'resposta' || msg.t === 'reacao' || msg.t === 'ativo') { p.ultimaAcao = Date.now(); p.avisado = false; }
    if (msg.t === 'resposta') this.resposta(p, msg.i, msg.r);
    else if (msg.t === 'reacao') this.reacao(p, msg.e);
  }

  reacao(p, e) {
    const agora = Date.now();
    if (!REACOES.includes(e) || agora - p.ultimaReacao < 600) return;
    p.ultimaReacao = agora;
    this.transmitir({ t: 'reacao', id: p.id, e });
  }

  resposta(p, i, texto) {
    const agora = Date.now();
    const r = this.rodada;
    if (this.estado !== 'jogando' || !r || !Number.isInteger(i) || !r.palavras[i]) return;
    this.doJogador(p);
    const w = r.palavras[i];
    if (w.por) return p.cliente.enviar({ t: 'jaFoi', i });
    if (agora < p.esperaAte) return p.cliente.enviar({ t: 'espera', i, ms: p.esperaAte - agora });
    if (norm(texto).slice(0, 12) !== w.p) {
      p.esperaAte = agora + CONFIG.esperaErroMs;
      return p.cliente.enviar({ t: 'errada', i, ms: CONFIG.esperaErroMs });
    }
    p.palavras += 1; p.qtd += 1;
    this.resolver(i, p.id);
    this.listaEmBreve();
  }

  // revela a palavra para todos; palavras que ficarem completas pelos cruzamentos se resolvem sozinhas
  resolver(i, id) {
    const r = this.rodada;
    const w = r.palavras[i];
    w.por = id;
    const letras = {};
    for (let k = 0; k < w.p.length; k++) { const c = chave(w, k); r.reveladas.set(c, w.p[k]); letras[c] = w.p[k]; }
    this.transmitir({ t: 'resolvida', i, id, p: w.p, letras });
    this.completarSozinhas();
  }

  completarSozinhas() {
    const r = this.rodada;
    for (let i = 0; i < r.palavras.length; i++) {
      const w = r.palavras[i];
      if (w.por) continue;
      let todas = true;
      for (let k = 0; k < w.p.length; k++) if (!r.reveladas.has(chave(w, k))) { todas = false; break; }
      if (todas) { w.por = '-'; this.transmitir({ t: 'resolvida', i, id: null, p: w.p, letras: {} }); }
    }
    if (r.palavras.every((w) => w.por) && !r.completa) { r.completa = true; r.acabouEm = Date.now(); }
  }

  darDica() {
    const r = this.rodada;
    const abertas = r.palavras.filter((w) => !w.por);
    if (!abertas.length) return;
    const w = abertas[rnd(abertas.length)];
    const escondidas = [...w.p].map((_, k) => k).filter((k) => !r.reveladas.has(chave(w, k)));
    if (escondidas.length <= 1) return this.completarSozinhas();
    const k = escondidas[rnd(escondidas.length)];
    const c = chave(w, k);
    r.reveladas.set(c, w.p[k]);
    this.transmitir({ t: 'letra', k: c, l: w.p[k] });
    this.completarSozinhas();
  }

  // ---------- ciclo ----------
  novaFase() {
    const agora = Date.now();
    const nv = nivel(this.fase + 1);
    const evitar = new Set(this.recentes.flat());
    const cabe = (e) => e.p.length <= nv.maxLetras;
    let pool = this.pistas.filter((e) => cabe(e) && !evitar.has(e.p));
    if (pool.length < 80) pool = this.pistas.filter(cabe);
    const g = gerarCruzada(pool, { max: nv.palavras, minimo: Math.max(4, nv.palavras - 2) }) || gerarCruzada(this.pistas.filter(cabe), { max: nv.palavras, minimo: 3 });
    this.recentes.push(g.palavras.map((w) => w.p));
    if (this.recentes.length > 4) this.recentes.shift();
    this.fase += 1;
    this.rodada = {
      n: this.fase, larg: g.larg, alt: g.alt,
      palavras: g.palavras.map((w) => ({ n: w.n, dir: w.dir, x: w.x, y: w.y, p: w.p, t: w.t, d: w.d, por: null })),
      reveladas: new Map(), inicio: agora, proxDica: agora + nv.dicaAposMs, completa: false,
    };
    this.estado = 'jogando';
    if (process.env.DEBUG) console.log(`[cruzadas] fase ${this.fase}: ${g.palavras.map((w) => w.n + w.dir + ' ' + w.p).join(', ')}`);
    for (const p of this.jogadores.values()) if (p.cliente) p.cliente.enviar({ t: 'rodada', ...this.rodadaPara(p, agora) });
    this.enviarLista();
  }

  fimFase() {
    const r = this.rodada;
    this.recorde = Math.max(this.recorde, r.n);
    const equipe = [...this.jogadores.values()]
      .filter((p) => p.faseN === r.n && (p.qtd || p.cliente))
      .map((p) => ({ id: p.id, nome: p.nome, avatar: p.avatar, cor: p.cor, qtd: p.qtd }))
      .sort((a, b) => b.qtd - a.qtd);
    this.ultima = {
      n: r.n, fase: r.n, tempoMs: (r.acabouEm || Date.now()) - r.inicio, equipe, recorde: this.recorde,
      palavras: r.palavras.map((w, i) => ({ i, n: w.n, dir: w.dir, x: w.x, y: w.y, p: w.p, t: w.t, d: w.d, por: w.por })),
      proximaFase: { fase: r.n + 1, palavras: nivel(r.n + 1).palavras },
    };
    this.estado = 'festa';
    this.proximoEm = Date.now() + CONFIG.intervaloMs;
    this.transmitir({ t: 'fim', ...this.ultima, proxima: CONFIG.intervaloMs });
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
      // vazia há muito tempo: esquece a equipe e volta para a fase 1
      if ((this.jogadores.size || this.fase) && !this.online().length && agora - (this.vaziaDesde ||= agora) > CONFIG.resetVazioMs) {
        this.jogadores.clear(); this.fase = 0; this.rodada = null; this.ultima = null; this.vaziaDesde = 0;
      }
      return;
    }
    this.vaziaDesde = 0;
    if (agora - (this.ultimaVerificacao || 0) > 1000) { this.ultimaVerificacao = agora; this.verificarInativos(agora); }
    if (this.estado === 'inicio' && agora >= this.proximoEm) return this.novaFase();
    if (this.estado === 'jogando') {
      const r = this.rodada;
      if (r.completa) { if (agora - r.acabouEm >= 1500) this.fimFase(); return; }
      if (agora >= r.proxDica) { r.proxDica = agora + nivel(r.n).dicaCadaMs; this.darDica(); }
      return;
    }
    if (this.estado === 'festa' && agora >= this.proximoEm) this.novaFase();
  }
}
