// Monta-Palavras ao vivo: todo mundo recebe as mesmas 7 letras e forma o máximo de palavras que conseguir.
import crypto from 'node:crypto';

export const CONFIG = {
  rodadaMs: 120000,       // 2 minutos por rodada
  minimo: 3,              // palavras de pelo menos 3 letras
  intervaloMs: 10000,     // pausa mostrando o resultado
  podioMs: 11000,
  rodadasPorPartida: 5,
  inicioMs: 3500,
  inativoMs: 3 * 60 * 1000, // quem não manda palavra nem reage nesse tempo é desconectado
  avisoInativoMs: 30000,
};
if (process.env.RODADAS) CONFIG.rodadasPorPartida = Number(process.env.RODADAS); // só para testes
if (process.env.INATIVO_S) CONFIG.inativoMs = Number(process.env.INATIVO_S) * 1000; // só para testes
if (process.env.RODADA_S) CONFIG.rodadaMs = Number(process.env.RODADA_S) * 1000; // só para testes

export const norm = (s) => String(s).normalize('NFD').replace(/[̀-ͯ]/g, '').toUpperCase().replace(/[^A-Z]/g, '');
const limpaTexto = (s, max) => String(s ?? '').replace(/[\u0000-\u001f\u007f<>]/g, '').replace(/\s+/g, ' ').trim().slice(0, max);
const AVATARES = ['🦊', '🐼', '🐸', '🦁', '🐯', '🐵', '🦄', '🐙', '🐧', '🐨', '🐰', '🦉', '🐢', '🦖', '🐳', '🦜', '🐝', '🦋', '👽', '🤖', '👻', '🎃', '🐶', '🐱'];
const REACOES = ['😂', '🔥', '👏', '😱', '🤔', '💀', '😍', '🙈'];
const CORES = ['#ff4fa3', '#29d8ff', '#ffd23f', '#3ff28d', '#ff8a3d', '#b48cff', '#ff6b6b', '#4dffdf', '#c6ff4d', '#ff9ff3', '#7aa2ff', '#ffb36b'];
export const PTS = { 3: 10, 4: 20, 5: 35, 6: 55, 7: 100 };
const BONUS_PRIMEIRO = 5;

const rnd = (n) => crypto.randomInt(n);
function embaralhar(arr) {
  const a = arr.slice();
  for (let i = a.length - 1; i > 0; i--) { const j = rnd(i + 1); [a[i], a[j]] = [a[j], a[i]]; }
  return a;
}
const conta = (w) => { const c = {}; for (const ch of w) c[ch] = (c[ch] || 0) + 1; return c; };
export const cabeNas = (w, letras) => { const cl = conta(letras); return Object.entries(conta(w)).every(([k, v]) => (cl[k] || 0) >= v); };

export class Sala {
  constructor(rodadas) {
    this.banco = rodadas;
    this.baralho = [];
    this.jogadores = new Map(); // token -> jogador
    this.n = 0;
    this.fase = 'parada'; // parada | inicio | jogando | intervalo | podio
    this.proximoEm = 0;
    this.rodada = null;
    this.ultima = null;
    this.proxCor = 0;
    this.timer = setInterval(() => this.tick(), 200);
  }

  // ---------- jogadores ----------
  online() { return [...this.jogadores.values()].filter((p) => p.cliente); }

  doJogador(p) {
    const r = this.rodada;
    if (r && p.rodadaN !== r.n) { p.rodadaN = r.n; p.achou = new Set(); p.ptsRodada = 0; p.mestra = false; }
    return p;
  }

  publico(p) {
    const naRodada = this.rodada && p.rodadaN === this.rodada.n;
    return { id: p.id, nome: p.nome, avatar: p.avatar, cor: p.cor, pontos: p.pontos, palavras: p.palavras, online: !!p.cliente, qtd: naRodada ? p.achou.size : 0, ptsRodada: naRodada ? p.ptsRodada : 0, mestra: naRodada && p.mestra };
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
      p = { id: crypto.randomBytes(4).toString('hex'), token, nome, avatar, cor: CORES[this.proxCor++ % CORES.length], pontos: 0, palavras: 0, entrou: Date.now(), rodadaN: -1, achou: new Set(), ptsRodada: 0, mestra: false, ultimaPalavra: 0, ultimaReacao: 0 };
      this.jogadores.set(token, p);
    }
    p.cliente = cliente;
    cliente.jogador = p;
    p.ultimaAcao = Date.now(); p.avisado = false;
    cliente.enviar({ t: 'bemvindo', voce: p.id, config: { rodadasPorPartida: CONFIG.rodadasPorPartida, rodadaMs: CONFIG.rodadaMs, minimo: CONFIG.minimo, pts: PTS }, jogadores: this.lista(), estado: this.estadoPara(p) });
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

  rodadaPara(p, agora = Date.now()) {
    const r = this.rodada;
    this.doJogador(p);
    return {
      n: r.n, letras: r.letras, total: r.palavras.size, resta: Math.max(0, r.fim - agora), duracao: CONFIG.rodadaMs,
      partida: Math.ceil(r.n / CONFIG.rodadasPorPartida), daPartida: ((r.n - 1) % CONFIG.rodadasPorPartida) + 1,
      minhas: [...p.achou], ptsRodada: p.ptsRodada,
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
    if (msg.t === 'palavra' || msg.t === 'reacao' || msg.t === 'ativo') { p.ultimaAcao = Date.now(); p.avisado = false; }
    if (msg.t === 'palavra') this.palavra(p, msg.p);
    else if (msg.t === 'reacao') this.reacao(p, msg.e);
  }

  reacao(p, e) {
    const agora = Date.now();
    if (!REACOES.includes(e) || agora - p.ultimaReacao < 600) return;
    p.ultimaReacao = agora;
    this.transmitir({ t: 'reacao', id: p.id, e });
  }

  palavra(p, texto) {
    const agora = Date.now();
    const r = this.rodada;
    if (this.fase !== 'jogando' || !r || agora - p.ultimaPalavra < 150) return;
    p.ultimaPalavra = agora;
    this.doJogador(p);
    const w = norm(texto).slice(0, 7);
    const nao = (motivo) => p.cliente.enviar({ t: 'nao', p: w, motivo });
    if (w.length < CONFIG.minimo) return nao('curta');
    if (!cabeNas(w, r.mestra)) return nao('letras');
    if (p.achou.has(w)) return nao('repetida');
    if (!r.palavras.has(w)) return nao('naoexiste');
    p.achou.add(w);
    const primeiro = !r.primeiro.has(w);
    if (primeiro) r.primeiro.set(w, p.id);
    const mestra = w.length === 7;
    const pts = PTS[w.length] + (primeiro ? BONUS_PRIMEIRO : 0);
    p.ptsRodada += pts; p.pontos += pts; p.palavras += 1;
    if (mestra) p.mestra = true;
    p.cliente.enviar({ t: 'ok', p: w, pts, primeiro, mestra, qtd: p.achou.size, ptsRodada: p.ptsRodada });
    // os outros só ficam sabendo quantas palavras a pessoa tem, nunca quais
    this.transmitir({ t: 'progresso', id: p.id, qtd: p.achou.size, ptsRodada: p.ptsRodada, tam: w.length, mestra }, p.cliente);
    if (this.ultimaLista == null || agora - this.ultimaLista > 1500) { this.ultimaLista = agora; this.enviarLista(); }
    else if (!this.listaPendente) { this.listaPendente = true; setTimeout(() => { this.listaPendente = false; this.ultimaLista = Date.now(); this.enviarLista(); }, 1500); }
  }

  // ---------- ciclo ----------
  sortear() {
    if (!this.baralho.length) this.baralho = embaralhar(this.banco);
    return this.baralho.pop();
  }

  novaRodada() {
    const w = this.sortear();
    const agora = Date.now();
    this.n += 1;
    // embaralha as letras até não começar pela própria palavra-mestra
    let letras;
    do letras = embaralhar([...w.mestra]); while (letras.join('') === w.mestra);
    this.rodada = { n: this.n, mestra: w.mestra, texto: w.texto, categoria: w.c, letras, palavras: new Set(w.palavras), lista: w.palavras, primeiro: new Map(), inicio: agora, fim: agora + CONFIG.rodadaMs };
    this.fase = 'jogando';
    if (process.env.DEBUG) console.log(`rodada ${this.n}: ${w.mestra} (${w.palavras.length} palavras)`);
    for (const p of this.jogadores.values()) if (p.cliente) p.cliente.enviar({ t: 'rodada', ...this.rodadaPara(p, agora) });
    this.enviarLista();
  }

  fimRodada() {
    const r = this.rodada;
    const podio = this.n % CONFIG.rodadasPorPartida === 0;
    const jogaram = [...this.jogadores.values()].filter((p) => p.rodadaN === r.n && p.achou.size);
    const placar = jogaram
      .map((p) => ({ id: p.id, nome: p.nome, avatar: p.avatar, cor: p.cor, qtd: p.achou.size, pts: p.ptsRodada, mestra: p.mestra }))
      .sort((a, b) => b.pts - a.pts || b.qtd - a.qtd);
    const achadas = r.primeiro.size;
    // as mais longas que ninguém achou (a lista já vem da maior para a menor)
    const ninguem = r.lista.filter((w) => !r.primeiro.has(w)).slice(0, 14);
    // de quem foi a palavra mais longa da rodada
    let maior = null;
    for (const [w, id] of r.primeiro) if (!maior || w.length > maior.p.length) maior = { p: w, id };
    this.ultima = { n: r.n, mestra: r.mestra, texto: r.texto, categoria: r.categoria, daPartida: ((r.n - 1) % CONFIG.rodadasPorPartida) + 1, placar, achadas, total: r.palavras.size, ninguem, maior };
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

  // Depois do pódio: pontos zeram para a nova partida; quem está offline sai da lista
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
    if (this.fase === 'jogando' && agora >= this.rodada.fim) return this.fimRodada();
    if (this.fase === 'intervalo' && agora >= this.proximoEm) {
      if (this.podioPendente) { this.podioPendente = false; return this.podio(); }
      return this.novaRodada();
    }
    if (this.fase === 'podio' && agora >= this.proximoEm) { this.novaPartida(); this.novaRodada(); }
  }
}
