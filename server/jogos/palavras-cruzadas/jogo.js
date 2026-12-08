// Palavras Cruzadas ao vivo: todo mundo resolve a mesma cruzadinha; quem acerta uma palavra primeiro leva os pontos
// e a palavra aparece para todos (ajudando nos cruzamentos).
import crypto from 'node:crypto';
import { gerarCruzada } from './cruzada.js';

export const CONFIG = {
  rodadaMs: 5 * 60 * 1000,  // até 5 minutos por cruzadinha (acaba antes se resolverem tudo)
  intervaloMs: 12000,
  podioMs: 11000,
  rodadasPorPartida: 3,
  inicioMs: 3500,
  dicaAposMs: 60000,        // depois de 1 min começam a aparecer letras de graça
  dicaCadaMs: 25000,
  esperaErroMs: 1200,       // depois de um erro, espera um pouco antes de tentar de novo
  inativoMs: 3 * 60 * 1000,
  avisoInativoMs: 30000,
};
if (process.env.RODADAS) CONFIG.rodadasPorPartida = Number(process.env.RODADAS); // só para testes
if (process.env.INATIVO_S) CONFIG.inativoMs = Number(process.env.INATIVO_S) * 1000; // só para testes
if (process.env.RODADA_S) CONFIG.rodadaMs = Number(process.env.RODADA_S) * 1000; // só para testes
if (process.env.DICA_S) { CONFIG.dicaAposMs = Number(process.env.DICA_S) * 1000; CONFIG.dicaCadaMs = Number(process.env.DICA_S) * 1000; } // só para testes

export const norm = (s) => String(s).normalize('NFD').replace(/[̀-ͯ]/g, '').toUpperCase().replace(/[^A-Z]/g, '');
const limpaTexto = (s, max) => String(s ?? '').replace(/[\u0000-\u001f\u007f<>]/g, '').replace(/\s+/g, ' ').trim().slice(0, max);
const AVATARES = ['🦊', '🐼', '🐸', '🦁', '🐯', '🐵', '🦄', '🐙', '🐧', '🐨', '🐰', '🦉', '🐢', '🦖', '🐳', '🦜', '🐝', '🦋', '👽', '🤖', '👻', '🎃', '🐶', '🐱'];
const REACOES = ['😂', '🔥', '👏', '😱', '🤔', '💀', '😍', '🙈'];
const CORES = ['#ff4fa3', '#29d8ff', '#ffd23f', '#3ff28d', '#ff8a3d', '#b48cff', '#ff6b6b', '#4dffdf', '#c6ff4d', '#ff9ff3', '#7aa2ff', '#ffb36b'];
export const pontosDe = (escondidas) => 10 + 10 * escondidas; // 10 por acertar + 10 por letra que ainda estava escondida

const rnd = (n) => crypto.randomInt(n);
const chave = (w, i) => (w.dir === 'H' ? `${w.x + i},${w.y}` : `${w.x},${w.y + i}`);

export class Sala {
  constructor(pistas) {
    this.pistas = pistas;
    this.jogadores = new Map(); // token -> jogador
    this.n = 0;
    this.fase = 'parada'; // parada | inicio | jogando | intervalo | podio
    this.proximoEm = 0;
    this.rodada = null;
    this.ultima = null;
    this.proxCor = 0;
    this.recentes = []; // palavras das últimas cruzadinhas, para não repetir logo
    this.timer = setInterval(() => this.tick(), 200);
  }

  // ---------- jogadores ----------
  online() { return [...this.jogadores.values()].filter((p) => p.cliente); }

  doJogador(p) {
    const r = this.rodada;
    if (r && p.rodadaN !== r.n) { p.rodadaN = r.n; p.qtd = 0; p.ptsRodada = 0; }
    return p;
  }

  publico(p) {
    const naRodada = this.rodada && p.rodadaN === this.rodada.n;
    return { id: p.id, nome: p.nome, avatar: p.avatar, cor: p.cor, pontos: p.pontos, palavras: p.palavras, online: !!p.cliente, qtd: naRodada ? p.qtd : 0, ptsRodada: naRodada ? p.ptsRodada : 0 };
  }

  lista() {
    return [...this.jogadores.values()].sort((a, b) => b.pontos - a.pontos || b.palavras - a.palavras || a.entrou - b.entrou).map((p) => this.publico(p));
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
      p = { id: crypto.randomBytes(4).toString('hex'), token, nome, avatar, cor: CORES[this.proxCor++ % CORES.length], pontos: 0, palavras: 0, entrou: Date.now(), rodadaN: -1, qtd: 0, ptsRodada: 0, esperaAte: 0, ultimaReacao: 0 };
      this.jogadores.set(token, p);
    }
    p.cliente = cliente;
    cliente.jogador = p;
    p.ultimaAcao = Date.now(); p.avisado = false;
    cliente.enviar({ t: 'bemvindo', voce: p.id, config: { rodadasPorPartida: CONFIG.rodadasPorPartida, rodadaMs: CONFIG.rodadaMs }, jogadores: this.lista(), estado: this.estadoPara(p) });
    this.transmitir({ t: 'sistema', texto: `${p.avatar} ${p.nome} ${voltou ? 'voltou' : 'entrou'} no jogo`, tipo: 'entrou' }, cliente);
    this.enviarLista();
    if (this.fase === 'parada') { this.fase = 'inicio'; this.proximoEm = Date.now() + CONFIG.inicioMs; this.transmitir({ t: 'inicio', em: CONFIG.inicioMs }); }
  }

  sair(cliente) {
    const p = cliente.jogador;
    if (!p || p.cliente !== cliente) return;
    p.cliente = null;
    this.transmitir({ t: 'sistema', texto: `${p.avatar} ${p.nome} saiu`, tipo: 'saiu' });
    this.enviarLista();
    if (!this.online().length) { this.fase = 'parada'; this.rodada = null; }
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
      n: r.n, larg: r.larg, alt: r.alt, resta: Math.max(0, r.fim - agora), duracao: CONFIG.rodadaMs,
      daPartida: ((r.n - 1) % CONFIG.rodadasPorPartida) + 1,
      palavras: r.palavras.map((w, i) => ({ i, n: w.n, dir: w.dir, x: w.x, y: w.y, len: w.p.length, d: w.d, por: w.por })),
      letras: Object.fromEntries(r.reveladas), ptsRodada: p.ptsRodada, qtd: p.qtd,
    };
  }

  estadoPara(p) {
    const agora = Date.now();
    const base = { fase: this.fase, n: this.n, resta: Math.max(0, this.proximoEm - agora) };
    if (this.fase === 'jogando' && this.rodada) return { ...base, rodada: this.rodadaPara(p, agora) };
    if ((this.fase === 'intervalo' || this.fase === 'podio') && this.ultima) return { ...base, ultima: this.ultima };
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
    if (this.fase !== 'jogando' || !r || !Number.isInteger(i) || !r.palavras[i]) return;
    this.doJogador(p);
    const w = r.palavras[i];
    if (w.por) return p.cliente.enviar({ t: 'jaFoi', i });
    if (agora < p.esperaAte) return p.cliente.enviar({ t: 'espera', i, ms: p.esperaAte - agora });
    const tentativa = norm(texto).slice(0, 12);
    if (tentativa !== w.p) {
      p.esperaAte = agora + CONFIG.esperaErroMs;
      return p.cliente.enviar({ t: 'errada', i, ms: CONFIG.esperaErroMs });
    }
    let escondidas = 0;
    for (let k = 0; k < w.p.length; k++) if (!r.reveladas.has(chave(w, k))) escondidas++;
    const pts = pontosDe(escondidas);
    p.ptsRodada += pts; p.pontos += pts; p.palavras += 1; p.qtd += 1;
    this.resolver(i, p.id, pts);
    this.listaEmBreve();
  }

  // revela a palavra para todos; palavras que ficarem completas pelos cruzamentos se resolvem sozinhas (sem pontos)
  resolver(i, id, pts) {
    const r = this.rodada;
    const w = r.palavras[i];
    w.por = id;
    const letras = {};
    for (let k = 0; k < w.p.length; k++) { const c = chave(w, k); r.reveladas.set(c, w.p[k]); letras[c] = w.p[k]; }
    this.transmitir({ t: 'resolvida', i, id, pts, p: w.p, letras });
    this.completarSozinhas();
  }

  completarSozinhas() {
    const r = this.rodada;
    for (let i = 0; i < r.palavras.length; i++) {
      const w = r.palavras[i];
      if (w.por) continue;
      let todas = true;
      for (let k = 0; k < w.p.length; k++) if (!r.reveladas.has(chave(w, k))) { todas = false; break; }
      if (todas) { w.por = '-'; this.transmitir({ t: 'resolvida', i, id: null, pts: 0, p: w.p, letras: {} }); }
    }
    if (r.palavras.every((w) => w.por) && r.fim > Date.now() + 1500) r.fim = Date.now() + 1500;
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
  novaRodada() {
    const agora = Date.now();
    const evitar = new Set(this.recentes.flat());
    const pool = this.pistas.filter((e) => !evitar.has(e.p));
    const g = gerarCruzada(pool.length > 120 ? pool : this.pistas);
    this.recentes.push(g.palavras.map((w) => w.p));
    if (this.recentes.length > 4) this.recentes.shift();
    this.n += 1;
    this.rodada = {
      n: this.n, larg: g.larg, alt: g.alt,
      palavras: g.palavras.map((w) => ({ n: w.n, dir: w.dir, x: w.x, y: w.y, p: w.p, t: w.t, d: w.d, por: null })),
      reveladas: new Map(), inicio: agora, fim: agora + CONFIG.rodadaMs, proxDica: agora + CONFIG.dicaAposMs,
    };
    this.fase = 'jogando';
    if (process.env.DEBUG) console.log(`[cruzadas] rodada ${this.n}: ${g.palavras.map((w) => w.n + w.dir + ' ' + w.p).join(', ')}`);
    for (const p of this.jogadores.values()) if (p.cliente) p.cliente.enviar({ t: 'rodada', ...this.rodadaPara(p, agora) });
    this.enviarLista();
  }

  fimRodada() {
    const r = this.rodada;
    const podio = this.n % CONFIG.rodadasPorPartida === 0;
    const placar = [...this.jogadores.values()]
      .filter((p) => p.rodadaN === r.n && p.qtd)
      .map((p) => ({ id: p.id, nome: p.nome, avatar: p.avatar, cor: p.cor, qtd: p.qtd, pts: p.ptsRodada }))
      .sort((a, b) => b.pts - a.pts || b.qtd - a.qtd);
    this.ultima = {
      n: r.n, daPartida: ((r.n - 1) % CONFIG.rodadasPorPartida) + 1, larg: r.larg, alt: r.alt, placar,
      palavras: r.palavras.map((w, i) => ({ i, n: w.n, dir: w.dir, x: w.x, y: w.y, p: w.p, t: w.t, d: w.d, por: w.por })),
      resolvidas: r.palavras.filter((w) => w.por && w.por !== '-').length, total: r.palavras.length,
    };
    this.fase = 'intervalo';
    this.proximoEm = Date.now() + CONFIG.intervaloMs;
    this.podioPendente = podio;
    this.transmitir({ t: 'fim', ...this.ultima, proxima: CONFIG.intervaloMs, podio });
    this.enviarLista();
  }

  podio() {
    this.fase = 'podio';
    this.proximoEm = Date.now() + CONFIG.podioMs;
    this.transmitir({ t: 'podio', top: this.lista().slice(0, 3), proxima: CONFIG.podioMs });
  }

  novaPartida() {
    for (const [token, p] of this.jogadores) {
      if (!p.cliente) { this.jogadores.delete(token); continue; }
      p.pontos = 0; p.palavras = 0;
    }
    this.transmitir({ t: 'sistema', texto: '🆕 Nova partida! Os pontos foram zerados.', tipo: 'partida' });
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
    if (this.fase === 'parada') {
      if (this.jogadores.size && !this.online().length && agora - (this.vaziaDesde ||= agora) > 30 * 60 * 1000) { this.jogadores.clear(); this.vaziaDesde = 0; }
      return;
    }
    this.vaziaDesde = 0;
    if (agora - (this.ultimaVerificacao || 0) > 1000) { this.ultimaVerificacao = agora; this.verificarInativos(agora); }
    if (this.fase === 'inicio' && agora >= this.proximoEm) return this.novaRodada();
    if (this.fase === 'jogando') {
      if (agora >= this.rodada.fim) return this.fimRodada();
      if (agora >= this.rodada.proxDica) { this.rodada.proxDica = agora + CONFIG.dicaCadaMs; this.darDica(); }
      return;
    }
    if (this.fase === 'intervalo' && agora >= this.proximoEm) {
      if (this.podioPendente) { this.podioPendente = false; return this.podio(); }
      return this.novaRodada();
    }
    if (this.fase === 'podio' && agora >= this.proximoEm) { this.novaPartida(); this.novaRodada(); }
  }
}
