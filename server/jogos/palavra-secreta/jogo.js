// Lógica das salas: rodadas, dicas de letras, chutes, pontos e ranking da sessão.
import crypto from 'node:crypto';

export const CONFIG = {
  // A rodada não tem tempo limite: as letras vão aparecendo até alguém acertar.
  primeiraDicaMs: 9000, // primeira letra aparece depois disso
  dicaMs: 8000,         // depois, uma letra nova a cada X ms (para quando falta 1 letra)
  corridaMs: 15000,     // depois do 1º acerto, os outros têm esse tempo para acertar também
  bonusTempoMs: 90000,  // bônus de rapidez vai de 50 a 0 nesse tempo
  intervaloMs: 6500,    // pausa mostrando a resposta
  podioMs: 11000,       // pódio a cada N rodadas
  rodadasPorPartida: 10,
  inicioMs: 3500,       // contagem antes da primeira rodada
  salaVaziaMs: 30 * 60 * 1000, // a sessão (ranking) vive 30 min sem ninguém
};
CONFIG.inativoMs = 3 * 60 * 1000; // quem não chuta nem reage nesse tempo é desconectado
CONFIG.avisoInativoMs = 30000;     // aviso antes de desconectar
if (process.env.RODADAS) CONFIG.rodadasPorPartida = Number(process.env.RODADAS); // só para testes
if (process.env.INATIVO_S) CONFIG.inativoMs = Number(process.env.INATIVO_S) * 1000; // só para testes

export const norm = (s) => String(s).normalize('NFD').replace(/[̀-ͯ]/g, '').toUpperCase().replace(/[^A-Z]/g, '');
const limpaTexto = (s, max) => String(s ?? '').replace(/[\u0000-\u001f\u007f<>]/g, '').replace(/\s+/g, ' ').trim().slice(0, max);
const AVATARES = ['🦊', '🐼', '🐸', '🦁', '🐯', '🐵', '🦄', '🐙', '🐧', '🐨', '🐰', '🦉', '🐢', '🦖', '🐳', '🦜', '🐝', '🦋', '👽', '🤖', '👻', '🎃', '🐶', '🐱'];
const REACOES = ['😂', '🔥', '👏', '😱', '🤔', '💀', '😍', '🙈'];

function levenshtein(a, b) {
  if (Math.abs(a.length - b.length) > 2) return 3;
  const d = Array.from({ length: a.length + 1 }, (_, i) => [i]);
  for (let j = 1; j <= b.length; j++) d[0][j] = j;
  for (let i = 1; i <= a.length; i++)
    for (let j = 1; j <= b.length; j++)
      d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
  return d[a.length][b.length];
}

function embaralhar(arr) {
  const a = arr.slice();
  for (let i = a.length - 1; i > 0; i--) {
    const j = crypto.randomInt(i + 1);
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

export class Sala {
  constructor(nome, banco, aoEsvaziar) {
    this.nome = nome;
    this.banco = banco;
    this.aoEsvaziar = aoEsvaziar;
    this.jogadores = new Map(); // token -> jogador
    this.baralho = [];
    this.n = 0;
    this.fase = 'parada'; // parada | inicio | jogando | intervalo | podio
    this.proximoEm = 0;
    this.rodada = null;
    this.ultima = null; // resultado da última rodada
    this.vaziaDesde = Date.now();
    this.timer = setInterval(() => this.tick(), 200);
  }

  destruir() { clearInterval(this.timer); }

  // ---------- jogadores ----------
  online() { return [...this.jogadores.values()].filter((p) => p.cliente); }

  publico(p) {
    return { id: p.id, nome: p.nome, avatar: p.avatar, pontos: p.pontos, acertos: p.acertos, sequencia: p.sequencia, melhor: p.melhor, online: !!p.cliente, acertou: !!(this.rodada && p.acertouRodada === this.rodada.n) };
  }

  lista() {
    return [...this.jogadores.values()].sort((a, b) => b.pontos - a.pontos || b.acertos - a.acertos || a.entrou - b.entrou).map((p) => this.publico(p));
  }

  entrar(cliente, msg) {
    const token = limpaTexto(msg.token, 40) || crypto.randomUUID();
    const nome = limpaTexto(msg.nome, 16) || 'Anônimo';
    const avatar = AVATARES.includes(msg.avatar) ? msg.avatar : AVATARES[crypto.randomInt(AVATARES.length)];
    let p = this.jogadores.get(token);
    const voltou = !!p;
    if (p) {
      if (p.cliente && p.cliente !== cliente) { const velho = p.cliente; p.cliente = null; velho.enviar({ t: 'expulso', motivo: 'Você entrou em outra aba.' }); setTimeout(() => velho.fechar(), 300); }
      p.nome = nome; p.avatar = avatar;
    } else {
      p = { id: crypto.randomBytes(4).toString('hex'), token, nome, avatar, pontos: 0, acertos: 0, sequencia: 0, melhor: null, entrou: Date.now(), acertouRodada: -1, ultimoChute: 0, ultimaReacao: 0 };
      this.jogadores.set(token, p);
    }
    p.cliente = cliente;
    cliente.jogador = p;
    p.ultimaAcao = Date.now(); p.avisado = false;
    this.vaziaDesde = 0;

    cliente.enviar({ t: 'bemvindo', voce: p.id, sala: this.nome, config: { rodadasPorPartida: CONFIG.rodadasPorPartida, dicaMs: CONFIG.dicaMs, corridaMs: CONFIG.corridaMs }, jogadores: this.lista(), estado: this.estadoPara(p) });
    this.transmitir({ t: 'sistema', texto: `${p.avatar} ${p.nome} ${voltou ? 'voltou' : 'entrou'} na sala`, tipo: 'entrou' }, cliente);
    this.enviarLista();
    if (this.fase === 'parada') { this.fase = 'inicio'; this.proximoEm = Date.now() + CONFIG.inicioMs; this.transmitir({ t: 'inicio', em: CONFIG.inicioMs }); }
  }

  sair(cliente) {
    const p = cliente.jogador;
    if (!p || p.cliente !== cliente) return;
    p.cliente = null;
    this.transmitir({ t: 'sistema', texto: `${p.avatar} ${p.nome} saiu`, tipo: 'saiu' });
    this.enviarLista();
    if (!this.online().length) { this.vaziaDesde = Date.now(); this.fase = 'parada'; this.rodada = null; }
    else this.verificarTodosAcertaram();
  }

  // ---------- comunicação ----------
  transmitir(obj, exceto, filtro) {
    for (const p of this.jogadores.values()) if (p.cliente && p.cliente !== exceto && (!filtro || filtro(p))) p.cliente.enviar(obj);
  }
  enviarLista() { this.transmitir({ t: 'jogadores', jogadores: this.lista() }); }

  mascara() {
    const r = this.rodada;
    return [...r.palavra].map((ch, i) => (!/[a-zà-ÿç]/i.test(ch) || r.reveladas.has(i) ? ch.toUpperCase() : null));
  }

  estadoPara(p) {
    const agora = Date.now();
    const base = { fase: this.fase, n: this.n, resta: Math.max(0, this.proximoEm - agora) };
    if (this.fase === 'jogando' && this.rodada) {
      const r = this.rodada;
      const acertou = p.acertouRodada === r.n;
      return { ...base, rodada: { n: r.n, categoria: r.categoria, emoji: r.emoji, mascara: this.mascara(), tamanho: r.letras, ...this.relogio(agora), acertou, palavra: acertou ? r.palavra : null } };
    }
    if ((this.fase === 'intervalo' || this.fase === 'podio') && this.ultima) return { ...base, ultima: this.ultima };
    return base;
  }

  // tempo até a próxima letra (ou até o fim da corrida, depois do 1º acerto)
  relogio(agora = Date.now()) {
    const r = this.rodada;
    if (r.fim) return { modo: 'corrida', resta: Math.max(0, r.fim - agora), janela: CONFIG.corridaMs };
    if (this.escondidas() <= 1) return { modo: 'espera', resta: 0, janela: 0 };
    return { modo: 'dica', resta: Math.max(0, r.proximaDica - agora), janela: r.n && r.reveladas.size ? CONFIG.dicaMs : CONFIG.primeiraDicaMs };
  }

  escondidas() {
    const r = this.rodada;
    return r.letras - [...r.reveladas].filter((i) => /[a-zà-ÿç]/i.test(r.palavra[i])).length;
  }

  // ---------- mensagens do cliente ----------
  receber(cliente, msg) {
    const p = cliente.jogador;
    if (!p || p.cliente !== cliente) return;
    if (msg.t === 'chute' || msg.t === 'reacao') { p.ultimaAcao = Date.now(); p.avisado = false; }
    if (msg.t === 'chute') this.chute(p, msg.texto);
    else if (msg.t === 'reacao') this.reacao(p, msg.e);
  }

  reacao(p, e) {
    const agora = Date.now();
    if (!REACOES.includes(e) || agora - p.ultimaReacao < 600) return;
    p.ultimaReacao = agora;
    this.transmitir({ t: 'reacao', id: p.id, e });
  }

  chute(p, texto) {
    const agora = Date.now();
    texto = limpaTexto(texto, 32);
    if (!texto || agora - p.ultimoChute < 350) return;
    p.ultimoChute = agora;
    const g = norm(texto);
    const r = this.rodada;
    if (this.fase !== 'jogando' || !r) {
      this.transmitir({ t: 'chat', id: p.id, texto });
      return;
    }
    if (p.acertouRodada === r.n) {
      // Quem já acertou conversa só com quem também acertou
      if (g.includes(r.normal)) return p.cliente.enviar({ t: 'aviso', texto: 'Psiu! Não entregue a palavra 🤐' });
      this.transmitir({ t: 'chat', id: p.id, texto, secreto: true }, null, (q) => q.acertouRodada === r.n);
      return;
    }
    if (g === r.normal) return this.acerto(p, agora);
    this.transmitir({ t: 'chute', id: p.id, texto });
    if (g.length >= 3) {
      const dist = levenshtein(g, r.normal);
      const lim = r.normal.length >= 7 ? 2 : 1;
      if (dist <= lim) p.cliente.enviar({ t: 'quase' });
    }
  }

  acerto(p, agora) {
    const r = this.rodada;
    const base = Math.round(40 + 160 * (this.escondidas() / r.letras));
    const tempo = Math.round(50 * Math.max(0, 1 - (agora - r.inicio) / CONFIG.bonusTempoMs));
    const ordem = r.acertos.length;
    const bonusOrdem = [60, 30, 15][ordem] || 0;
    const bonusSeq = Math.min(p.sequencia, 5) * 10;
    const pts = base + tempo + bonusOrdem + bonusSeq;
    const ms = agora - r.inicio;
    p.pontos += pts;
    p.acertos += 1;
    p.sequencia += 1;
    p.melhor = p.melhor == null ? ms : Math.min(p.melhor, ms);
    p.acertouRodada = r.n;
    r.acertos.push({ id: p.id, nome: p.nome, avatar: p.avatar, pts, ms, ordem });
    p.cliente.enviar({ t: 'acertei', palavra: r.palavra, pts, detalhe: { base, tempo, ordem: bonusOrdem, sequencia: bonusSeq }, ordem, sequencia: p.sequencia, ms });
    this.transmitir({ t: 'acerto', id: p.id, nome: p.nome, avatar: p.avatar, pts, ordem, sequencia: p.sequencia, ms }, p.cliente);
    if (ordem === 0) {
      // 1º acerto: param as dicas e começa a corrida final para os outros
      r.fim = agora + CONFIG.corridaMs;
      this.transmitir({ t: 'corrida', id: p.id, nome: p.nome, avatar: p.avatar, ...this.relogio(agora) });
    }
    this.enviarLista();
    this.verificarTodosAcertaram();
  }

  verificarTodosAcertaram() {
    const r = this.rodada;
    if (this.fase !== 'jogando' || !r || r.encerrando) return;
    const on = this.online();
    if (on.length && r.fim && on.every((q) => q.acertouRodada === r.n)) {
      r.encerrando = true;
      r.fim = Math.min(r.fim, Date.now() + 1800);
    }
  }

  // ---------- ciclo ----------
  sortear() {
    if (!this.baralho.length) this.baralho = embaralhar(this.banco.palavras);
    return this.baralho.pop();
  }

  novaRodada() {
    const w = this.sortear();
    const agora = Date.now();
    this.n += 1;
    const letrasIdx = [...w.p].map((ch, i) => (/[a-zà-ÿç]/i.test(ch) ? i : -1)).filter((i) => i >= 0);
    this.rodada = { n: this.n, palavra: w.p, normal: norm(w.p), categoria: w.c, emoji: this.banco.categorias[w.c] || '❓', letras: letrasIdx.length, reveladas: new Set(), ordemDicas: embaralhar(letrasIdx), proximaDica: agora + CONFIG.primeiraDicaMs, inicio: agora, fim: null, acertos: [] };
    this.fase = 'jogando';
    if (process.env.DEBUG) console.log(`[${this.nome}] rodada ${this.n}: ${w.p}`);
    this.enviarLista(); // limpa os ✓ de "acertou" da rodada anterior
    for (const p of this.jogadores.values()) if (p.cliente) p.cliente.enviar({ t: 'rodada', ...this.estadoPara(p).rodada, partida: Math.ceil(this.n / CONFIG.rodadasPorPartida), daPartida: ((this.n - 1) % CONFIG.rodadasPorPartida) + 1 });
  }

  revelar() {
    const r = this.rodada;
    const i = r.ordemDicas.find((k) => !r.reveladas.has(k));
    if (i == null) return;
    r.reveladas.add(i);
    r.proximaDica = Date.now() + CONFIG.dicaMs;
    this.transmitir({ t: 'dica', i, letra: r.palavra[i].toUpperCase(), mascara: this.mascara(), ...this.relogio() });
  }

  fimRodada() {
    const r = this.rodada;
    for (const p of this.jogadores.values()) if (p.acertouRodada !== r.n && p.cliente) p.sequencia = 0;
    const podio = this.n % CONFIG.rodadasPorPartida === 0;
    this.ultima = { n: r.n, palavra: r.palavra, categoria: r.categoria, emoji: r.emoji, acertos: r.acertos };
    this.fase = 'intervalo';
    this.proximoEm = Date.now() + CONFIG.intervaloMs;
    this.podioPendente = podio;
    this.transmitir({ t: 'fim', ...this.ultima, proxima: CONFIG.intervaloMs, podio });
    this.enviarLista();
  }

  podio() {
    this.fase = 'podio';
    this.proximoEm = Date.now() + CONFIG.podioMs;
    const lista = this.lista();
    this.transmitir({ t: 'podio', top: lista.slice(0, 3), partida: this.n / CONFIG.rodadasPorPartida, proxima: CONFIG.podioMs });
  }

  // Depois do pódio: pontos zeram para a nova partida; quem está offline sai da lista
  novaPartida() {
    for (const [token, p] of this.jogadores) {
      if (!p.cliente) { this.jogadores.delete(token); continue; }
      p.pontos = 0; p.acertos = 0; p.sequencia = 0; p.melhor = null;
    }
    this.transmitir({ t: 'sistema', texto: '🆕 Nova partida! Os pontos foram zerados.', tipo: 'partida' });
    this.enviarLista();
  }

  // desconecta quem está parado (não chuta nem reage)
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
    if (this.fase !== 'parada' && agora - (this.ultimaVerificacao || 0) > 1000) { this.ultimaVerificacao = agora; this.verificarInativos(agora); }
    if (this.fase === 'parada') {
      if (this.vaziaDesde && agora - this.vaziaDesde > CONFIG.salaVaziaMs) { this.destruir(); this.aoEsvaziar(this); }
      return;
    }
    if (this.fase === 'inicio' && agora >= this.proximoEm) return this.novaRodada();
    if (this.fase === 'jogando') {
      const r = this.rodada;
      if (!r.fim && agora >= r.proximaDica && this.escondidas() > 1) this.revelar();
      if (r.fim && agora >= r.fim) this.fimRodada();
      return;
    }
    if (this.fase === 'intervalo' && agora >= this.proximoEm) {
      if (this.podioPendente) { this.podioPendente = false; return this.podio(); }
      return this.novaRodada();
    }
    if (this.fase === 'podio' && agora >= this.proximoEm) { this.novaPartida(); this.novaRodada(); }
  }
}
