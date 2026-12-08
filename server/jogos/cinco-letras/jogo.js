// Cinco Letras ao vivo: todo mundo tenta descobrir a mesma palavra de 5 letras ao mesmo tempo.
import crypto from 'node:crypto';

export const CONFIG = {
  tentativas: 6,
  rodadaMs: 150000,       // 2min30 por rodada (acaba antes quando todos terminam)
  dicaApos: 3,            // depois de 3 erros, o jogador recebe o tema da palavra como dica
  intervaloMs: 9000,      // pausa mostrando o resultado
  podioMs: 11000,
  rodadasPorPartida: 5,
  inicioMs: 3500,
  inativoMs: 3 * 60 * 1000, // quem não digita nem reage nesse tempo é desconectado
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
const PTS_TENTATIVA = [120, 100, 80, 60, 45, 30];
const PTS_ORDEM = [40, 25, 15];

const rnd = (n) => crypto.randomInt(n);
function embaralhar(arr) {
  const a = arr.slice();
  for (let i = a.length - 1; i > 0; i--) { const j = rnd(i + 1); [a[i], a[j]] = [a[j], a[i]]; }
  return a;
}

// Cores de um palpite: C = letra certa no lugar certo, L = existe em outro lugar, A = não existe.
// Letras repetidas contam só quantas vezes aparecem na palavra secreta.
export function avaliar(palpite, secreta) {
  const res = Array(5).fill('A');
  const sobra = {};
  for (let i = 0; i < 5; i++) {
    if (palpite[i] === secreta[i]) res[i] = 'C';
    else sobra[secreta[i]] = (sobra[secreta[i]] || 0) + 1;
  }
  for (let i = 0; i < 5; i++) {
    if (res[i] === 'C') continue;
    if (sobra[palpite[i]] > 0) { res[i] = 'L'; sobra[palpite[i]]--; }
  }
  return res.join('');
}

export class Sala {
  constructor(banco) {
    this.secretas = banco.secretas;
    this.validas = new Set(banco.validas);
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

  // tentativas do jogador nesta rodada (zera sozinho quando a rodada muda)
  doJogador(p) {
    const r = this.rodada;
    if (!r) return null;
    if (p.rodadaN !== r.n) { p.rodadaN = r.n; p.tent = []; p.acertou = 0; p.acabou = false; p.ptsRodada = 0; }
    return p;
  }

  progresso(p) {
    const r = this.rodada;
    if (!r || p.rodadaN !== r.n) return { cores: [], acertou: 0, acabou: false };
    return { cores: p.tent.map((t) => t.cores), acertou: p.acertou, acabou: p.acabou };
  }

  publico(p) {
    return { id: p.id, nome: p.nome, avatar: p.avatar, cor: p.cor, pontos: p.pontos, acertos: p.acertos, online: !!p.cliente, ...this.progresso(p) };
  }

  lista() {
    return [...this.jogadores.values()].sort((a, b) => b.pontos - a.pontos || b.acertos - a.acertos || a.entrou - b.entrou).map((p) => this.publico(p));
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
      p = { id: crypto.randomBytes(4).toString('hex'), token, nome, avatar, cor: CORES[this.proxCor++ % CORES.length], pontos: 0, acertos: 0, entrou: Date.now(), rodadaN: -1, tent: [], acertou: 0, acabou: false, ptsRodada: 0, ultimoChute: 0, ultimaReacao: 0 };
      this.jogadores.set(token, p);
    }
    p.cliente = cliente;
    cliente.jogador = p;
    p.ultimaAcao = Date.now(); p.avisado = false;
    cliente.enviar({ t: 'bemvindo', voce: p.id, config: { rodadasPorPartida: CONFIG.rodadasPorPartida, tentativas: CONFIG.tentativas, rodadaMs: CONFIG.rodadaMs }, jogadores: this.lista(), estado: this.estadoPara(p) });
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
    else this.verificarTodos();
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
      n: r.n, resta: Math.max(0, r.fim - agora), duracao: CONFIG.rodadaMs,
      partida: Math.ceil(r.n / CONFIG.rodadasPorPartida), daPartida: ((r.n - 1) % CONFIG.rodadasPorPartida) + 1,
      minhas: p.tent.map((t) => ({ palpite: t.palpite, cores: t.cores })), acertou: p.acertou, acabou: p.acabou,
      dica: p.tent.length >= CONFIG.dicaApos && !p.acertou ? { categoria: r.categoria } : null,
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
    if (msg.t === 'chute' || msg.t === 'reacao' || msg.t === 'ativo') { p.ultimaAcao = Date.now(); p.avisado = false; }
    if (msg.t === 'chute') this.chute(p, msg.palavra);
    else if (msg.t === 'reacao') this.reacao(p, msg.e);
  }

  reacao(p, e) {
    const agora = Date.now();
    if (!REACOES.includes(e) || agora - p.ultimaReacao < 600) return;
    p.ultimaReacao = agora;
    this.transmitir({ t: 'reacao', id: p.id, e });
  }

  chute(p, palavra) {
    const agora = Date.now();
    const r = this.rodada;
    if (this.fase !== 'jogando' || !r || agora - p.ultimoChute < 250) return;
    p.ultimoChute = agora;
    this.doJogador(p);
    if (p.acabou) return;
    const g = norm(palavra);
    if (g.length !== 5) return p.cliente.enviar({ t: 'invalida', motivo: 'A palavra precisa ter 5 letras' });
    if (!this.validas.has(g)) return p.cliente.enviar({ t: 'invalida', motivo: 'Essa palavra não está na lista' });
    if (p.tent.some((t) => t.palpite === g)) return p.cliente.enviar({ t: 'invalida', motivo: 'Você já tentou essa' });
    const cores = avaliar(g, r.secreta.n);
    p.tent.push({ palpite: g, cores });
    const acertou = cores === 'CCCCC';
    let pts = 0, detalhe = null;
    if (acertou) {
      const ordem = r.resolvidos++;
      const base = PTS_TENTATIVA[p.tent.length - 1];
      const bonusOrdem = PTS_ORDEM[ordem] || 0;
      const tempo = Math.round(30 * Math.max(0, 1 - (agora - r.inicio) / CONFIG.rodadaMs));
      pts = base + bonusOrdem + tempo;
      detalhe = { base, ordem: bonusOrdem, tempo, posicao: ordem + 1 };
      p.acertou = p.tent.length; p.ptsRodada = pts; p.pontos += pts; p.acertos += 1; p.acabou = true;
    } else if (p.tent.length >= CONFIG.tentativas) p.acabou = true;
    const dica = !acertou && p.tent.length === CONFIG.dicaApos ? { categoria: r.categoria } : null;
    p.cliente.enviar({ t: 'resultado', palpite: g, cores, tentativa: p.tent.length, acertou, acabou: p.acabou, pts, detalhe, dica });
    this.transmitir({ t: 'progresso', id: p.id, cores, tentativa: p.tent.length, acertou: acertou ? p.tent.length : 0, acabou: p.acabou, pts }, p.cliente);
    if (acertou) this.enviarLista();
    this.verificarTodos();
  }

  verificarTodos() {
    const r = this.rodada;
    if (this.fase !== 'jogando' || !r || r.encerrando) return;
    const on = this.online();
    if (on.length && on.every((q) => q.rodadaN === r.n && q.acabou)) {
      r.encerrando = true;
      r.fim = Math.min(r.fim, Date.now() + 1500);
    }
  }

  // ---------- ciclo ----------
  sortear() {
    if (!this.baralho.length) this.baralho = embaralhar(this.secretas);
    return this.baralho.pop();
  }

  novaRodada() {
    const w = this.sortear();
    const agora = Date.now();
    this.n += 1;
    this.rodada = { n: this.n, secreta: w, categoria: w.c, inicio: agora, fim: agora + CONFIG.rodadaMs, resolvidos: 0 };
    this.fase = 'jogando';
    if (process.env.DEBUG) console.log(`rodada ${this.n}: ${w.n}`);
    for (const p of this.jogadores.values()) if (p.cliente) p.cliente.enviar({ t: 'rodada', ...this.rodadaPara(p, agora) });
    this.enviarLista();
  }

  fimRodada() {
    const r = this.rodada;
    const podio = this.n % CONFIG.rodadasPorPartida === 0;
    const jogaram = [...this.jogadores.values()].filter((p) => p.rodadaN === r.n && p.tent.length);
    const placar = jogaram
      .map((p) => ({ id: p.id, nome: p.nome, avatar: p.avatar, cor: p.cor, tentativas: p.tent.length, acertou: p.acertou, pts: p.ptsRodada, cores: p.tent.map((t) => t.cores) }))
      .sort((a, b) => b.pts - a.pts || (a.acertou || 9) - (b.acertou || 9));
    this.ultima = { n: r.n, palavra: r.secreta.texto, normal: r.secreta.n, categoria: r.categoria, daPartida: ((r.n - 1) % CONFIG.rodadasPorPartida) + 1, placar };
    this.fase = 'intervalo';
    this.proximoEm = Date.now() + CONFIG.intervaloMs;
    this.podioPendente = podio;
    this.transmitir({ t: 'fim', ...this.ultima, proxima: CONFIG.intervaloMs, podio });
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
      p.pontos = 0; p.acertos = 0;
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
