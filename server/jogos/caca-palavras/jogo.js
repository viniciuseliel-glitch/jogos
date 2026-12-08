// Caça-palavras em tempo real: todos jogam na mesma grade, quem marca a palavra primeiro leva.
import crypto from 'node:crypto';

export const CONFIG = {
  tamanho: 12,            // grade 12x12
  palavrasPorRodada: 10,
  rodadaMs: 150000,       // 2min30 por rodada (acaba antes se acharem todas)
  primeiraDicaMs: 40000,  // primeira dica (1ª letra de uma palavra) depois disso
  dicaMs: 25000,          // depois, uma dica nova a cada X ms
  comboMs: 10000,         // achar outra palavra nesse tempo = combo
  intervaloMs: 8000,      // pausa mostrando o resultado
  podioMs: 11000,
  rodadasPorPartida: 5,
  inicioMs: 3500,
  inativoMs: 3 * 60 * 1000, // quem não mexe na grade nem reage nesse tempo é desconectado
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
// direções [dLinha, dColuna]: as 3 primeiras são as "fáceis" (direita, baixo, diagonal descendo)
const DIRECOES = [[0, 1], [1, 0], [1, 1], [-1, 1], [0, -1], [-1, 0], [-1, -1], [1, -1]];
// letras de preenchimento com a frequência do português
const FREQ = 'AAAAAAAAAAAAAAEEEEEEEEEEEEOOOOOOOOOOSSSSSSSSRRRRRRIIIIIINNNNNDDDDDMMMMMUUUUUTTTTCCCCLLLPPPVVGHQBFZJX';

const rnd = (n) => crypto.randomInt(n);
function embaralhar(arr) {
  const a = arr.slice();
  for (let i = a.length - 1; i > 0; i--) { const j = rnd(i + 1); [a[i], a[j]] = [a[j], a[i]]; }
  return a;
}

// Separa o banco em temas com palavras que cabem na grade (só letras, 4 a 10, sem repetir)
export function montarTemas(banco, max = CONFIG.tamanho) {
  const porCat = new Map();
  for (const w of banco.palavras) {
    if (/[\s-]/.test(w.p)) continue;
    const n = norm(w.p);
    if (n.length < 4 || n.length > Math.min(10, max)) continue;
    if (!porCat.has(w.c)) porCat.set(w.c, new Map());
    const m = porCat.get(w.c);
    if (!m.has(n)) m.set(n, { texto: w.p.toUpperCase(), n });
  }
  return [...porCat].filter(([, m]) => m.size >= 16).map(([c, m]) => ({ categoria: c, emoji: banco.categorias[c] || '🔎', palavras: [...m.values()] }));
}

// Monta a grade: coloca as palavras (cruzando quando a letra bate) e preenche o resto
export function gerarGrade(tema, { tamanho = CONFIG.tamanho, quantas = CONFIG.palavrasPorRodada, dificuldade = 2 } = {}) {
  const dirs = dificuldade <= 0 ? DIRECOES.slice(0, 2) : dificuldade === 1 ? DIRECOES.slice(0, 4) : DIRECOES;
  for (let tentativa = 0; tentativa < 30; tentativa++) {
    const g = Array.from({ length: tamanho }, () => Array(tamanho).fill(''));
    const escolhidas = [];
    for (const w of embaralhar(tema.palavras)) {
      if (escolhidas.length >= quantas) break;
      // não usa palavra que está dentro de outra (ex.: GATO e GATOS)
      if (escolhidas.some((e) => e.n.includes(w.n) || w.n.includes(e.n))) continue;
      const pos = colocar(g, w.n, dirs, tamanho);
      if (pos) escolhidas.push({ ...w, ...pos });
    }
    if (escolhidas.length < quantas) continue;
    for (let r = 0; r < tamanho; r++) for (let c = 0; c < tamanho; c++) if (!g[r][c]) g[r][c] = FREQ[rnd(FREQ.length)];
    // cada palavra tem que aparecer uma vez só na grade (senão o preenchimento criou outra)
    if (escolhidas.some((w) => ocorrencias(g, w.n) !== 1)) continue;
    escolhidas.sort((a, b) => a.n.localeCompare(b.n));
    return { grade: g.map((l) => l.join('')), palavras: escolhidas };
  }
  return null;
}

function colocar(g, n, dirs, T) {
  // prefere as direções "fáceis" em ~60% das vezes para não ficar tudo de trás para frente
  const ordem = rnd(10) < 6 ? [...embaralhar(dirs.slice(0, 3)), ...embaralhar(dirs.slice(3))] : embaralhar(dirs);
  for (const [dr, dc] of ordem) {
    const vagas = [];
    for (let r = 0; r < T; r++) for (let c = 0; c < T; c++) {
      const rf = r + dr * (n.length - 1), cf = c + dc * (n.length - 1);
      if (rf < 0 || rf >= T || cf < 0 || cf >= T) continue;
      let ok = true, cruza = 0;
      for (let i = 0; i < n.length && ok; i++) {
        const ch = g[r + dr * i][c + dc * i];
        if (ch && ch !== n[i]) ok = false; else if (ch) cruza++;
      }
      if (ok && cruza < n.length) vagas.push([r, c, cruza]);
    }
    if (!vagas.length) continue;
    // às vezes escolhe uma vaga que cruza outra palavra (fica mais bonito e mais difícil)
    const cruzam = vagas.filter((v) => v[2] > 0);
    const [r, c] = cruzam.length && rnd(3) === 0 ? cruzam[rnd(cruzam.length)] : vagas[rnd(vagas.length)];
    for (let i = 0; i < n.length; i++) g[r + dr * i][c + dc * i] = n[i];
    return { a: [r, c], b: [r + dr * (n.length - 1), c + dc * (n.length - 1)], dir: [dr, dc] };
  }
  return null;
}

function ocorrencias(g, n) {
  const T = g.length; let k = 0;
  const rev = [...n].reverse().join('');
  for (let r = 0; r < T; r++) for (let c = 0; c < T; c++) for (const [dr, dc] of DIRECOES.slice(0, 4)) {
    const rf = r + dr * (n.length - 1), cf = c + dc * (n.length - 1);
    if (rf < 0 || rf >= T || cf < 0 || cf >= T) continue;
    let s = '';
    for (let i = 0; i < n.length; i++) s += g[r + dr * i][c + dc * i];
    if (s === n) k++;
    if (s === rev && rev !== n) k++;
  }
  return k;
}

// Lê as letras entre duas casas (só linha reta: horizontal, vertical ou diagonal)
export function lerTrecho(grade, a, b) {
  const T = grade.length;
  const ok = (p) => Array.isArray(p) && p.length === 2 && p.every((x) => Number.isInteger(x) && x >= 0 && x < T);
  if (!ok(a) || !ok(b)) return null;
  const dr = Math.sign(b[0] - a[0]), dc = Math.sign(b[1] - a[1]);
  const lr = Math.abs(b[0] - a[0]), lc = Math.abs(b[1] - a[1]);
  if (lr && lc && lr !== lc) return null;
  const len = Math.max(lr, lc) + 1;
  let s = '';
  for (let i = 0; i < len; i++) s += grade[a[0] + dr * i][a[1] + dc * i];
  return s;
}

export class Sala {
  constructor(banco) {
    this.temas = montarTemas(banco);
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

  publico(p) {
    return { id: p.id, nome: p.nome, avatar: p.avatar, cor: p.cor, pontos: p.pontos, achadas: p.achadas, online: !!p.cliente, naRodada: this.rodada && p.rodadaN === this.rodada.n ? p.naRodada : 0 };
  }

  lista() {
    return [...this.jogadores.values()].sort((a, b) => b.pontos - a.pontos || b.achadas - a.achadas || a.entrou - b.entrou).map((p) => this.publico(p));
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
      p = { id: crypto.randomBytes(4).toString('hex'), token, nome, avatar, cor: CORES[this.proxCor++ % CORES.length], pontos: 0, achadas: 0, naRodada: 0, rodadaN: -1, entrou: Date.now(), ultimaMarca: 0, ultimaReacao: 0, ultimoAchado: 0, combo: 0 };
      this.jogadores.set(token, p);
    }
    p.cliente = cliente;
    cliente.jogador = p;
    p.ultimaAcao = Date.now(); p.avisado = false;
    cliente.enviar({ t: 'bemvindo', voce: p.id, config: { rodadasPorPartida: CONFIG.rodadasPorPartida, rodadaMs: CONFIG.rodadaMs }, jogadores: this.lista(), estado: this.estado() });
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

  // O que o jogador recebe da rodada: a grade e a lista de palavras, mas não onde elas estão
  // (a posição só vai junto quando alguém acha a palavra ou a rodada acaba).
  rodadaPublica(agora = Date.now()) {
    const r = this.rodada;
    return {
      n: r.n, categoria: r.categoria, emoji: r.emoji, grade: r.grade,
      palavras: r.palavras.map((w, i) => ({ i, texto: w.texto, tam: w.n.length, achada: w.achada ? { id: w.achada.id, a: w.a, b: w.b } : null })),
      dicas: r.dicas.map((i) => ({ i, casa: r.palavras[i].a })),
      resta: Math.max(0, r.fim - agora), duracao: CONFIG.rodadaMs,
      partida: Math.ceil(r.n / CONFIG.rodadasPorPartida), daPartida: ((r.n - 1) % CONFIG.rodadasPorPartida) + 1,
    };
  }

  estado() {
    const agora = Date.now();
    const base = { fase: this.fase, n: this.n, resta: Math.max(0, this.proximoEm - agora) };
    if (this.fase === 'jogando' && this.rodada) return { ...base, rodada: this.rodadaPublica(agora) };
    if ((this.fase === 'intervalo' || this.fase === 'podio') && this.ultima) return { ...base, ultima: this.ultima };
    return base;
  }

  // ---------- mensagens do cliente ----------
  receber(cliente, msg) {
    const p = cliente.jogador;
    if (!p || p.cliente !== cliente) return;
    if (msg.t === 'marcar' || msg.t === 'reacao' || msg.t === 'ativo') { p.ultimaAcao = Date.now(); p.avisado = false; }
    if (msg.t === 'marcar') this.marcar(p, msg.a, msg.b);
    else if (msg.t === 'reacao') this.reacao(p, msg.e);
  }

  reacao(p, e) {
    const agora = Date.now();
    if (!REACOES.includes(e) || agora - p.ultimaReacao < 600) return;
    p.ultimaReacao = agora;
    this.transmitir({ t: 'reacao', id: p.id, e });
  }

  marcar(p, a, b) {
    const agora = Date.now();
    const r = this.rodada;
    if (this.fase !== 'jogando' || !r || agora - p.ultimaMarca < 150) return;
    p.ultimaMarca = agora;
    const s = lerTrecho(r.grade, a, b);
    if (!s || s.length < 4) return p.cliente.enviar({ t: 'errou', a, b });
    const rev = [...s].reverse().join('');
    const i = r.palavras.findIndex((w) => w.n === s || w.n === rev);
    if (i < 0) return p.cliente.enviar({ t: 'errou', a, b });
    const w = r.palavras[i];
    if (w.achada) return p.cliente.enviar({ t: 'tarde', i, id: w.achada.id });
    this.achou(p, i, agora);
  }

  achou(p, i, agora) {
    const r = this.rodada;
    const w = r.palavras[i];
    if (p.rodadaN !== r.n) { p.rodadaN = r.n; p.naRodada = 0; p.combo = 0; }
    const base = w.n.length * 10;
    const dificil = (w.dir[0] < 0 || w.dir[1] < 0 || (w.dir[0] && w.dir[1])) ? 15 : 0; // de trás pra frente ou diagonal
    p.combo = agora - p.ultimoAchado < CONFIG.comboMs ? p.combo + 1 : 0;
    const combo = Math.min(p.combo, 3) * 15;
    const comDica = r.dicas.includes(i);
    const restam = r.palavras.filter((x) => !x.achada).length - 1;
    const ultima = restam === 0 ? 25 : 0;
    const pts = Math.max(10, base + dificil + combo + ultima - (comDica ? 15 : 0));
    w.achada = { id: p.id, nome: p.nome, avatar: p.avatar, cor: p.cor, pts, ms: agora - r.inicio };
    p.ultimoAchado = agora;
    p.pontos += pts; p.achadas += 1; p.naRodada += 1;
    this.transmitir({ t: 'achou', i, texto: w.texto, a: w.a, b: w.b, id: p.id, nome: p.nome, avatar: p.avatar, cor: p.cor, pts, combo: p.combo, restam, detalhe: { base, dificil, combo, ultima, dica: comDica ? -15 : 0 } });
    this.enviarLista();
    if (restam === 0) r.fim = Math.min(r.fim, agora + 1800);
  }

  // ---------- ciclo ----------
  sortearTema() {
    if (!this.baralho.length) this.baralho = embaralhar(this.temas);
    return this.baralho.pop();
  }

  novaRodada() {
    const daPartida = (this.n % CONFIG.rodadasPorPartida) + 1;
    // rodada 1: só direita/baixo; rodada 2: + diagonais; depois: todas as direções
    const dificuldade = daPartida === 1 ? 0 : daPartida === 2 ? 1 : 2;
    let ger = null, tema = null;
    for (let k = 0; k < 10 && !ger; k++) { tema = this.sortearTema(); ger = gerarGrade(tema, { dificuldade }); }
    const agora = Date.now();
    this.n += 1;
    this.rodada = { n: this.n, categoria: tema.categoria, emoji: tema.emoji, grade: ger.grade, palavras: ger.palavras, dicas: [], inicio: agora, fim: agora + CONFIG.rodadaMs, proximaDica: agora + CONFIG.primeiraDicaMs };
    this.fase = 'jogando';
    if (process.env.DEBUG) console.log(`rodada ${this.n} (${tema.categoria}): ${ger.palavras.map((w) => `${w.n}@${w.a}`).join(' ')}`);
    this.transmitir({ t: 'rodada', ...this.rodadaPublica(agora) });
    this.enviarLista();
  }

  dica() {
    const r = this.rodada;
    r.proximaDica = Date.now() + CONFIG.dicaMs;
    const livres = r.palavras.map((w, i) => i).filter((i) => !r.palavras[i].achada && !r.dicas.includes(i));
    if (!livres.length) return;
    const i = livres[rnd(livres.length)];
    r.dicas.push(i);
    this.transmitir({ t: 'dica', i, casa: r.palavras[i].a });
  }

  fimRodada() {
    const r = this.rodada;
    const podio = this.n % CONFIG.rodadasPorPartida === 0;
    const placar = new Map();
    for (const w of r.palavras) if (w.achada) {
      const q = placar.get(w.achada.id) || { id: w.achada.id, nome: w.achada.nome, avatar: w.achada.avatar, cor: w.achada.cor, palavras: 0, pts: 0 };
      q.palavras++; q.pts += w.achada.pts; placar.set(q.id, q);
    }
    this.ultima = {
      n: r.n, categoria: r.categoria, emoji: r.emoji,
      daPartida: ((r.n - 1) % CONFIG.rodadasPorPartida) + 1,
      placar: [...placar.values()].sort((a, b) => b.pts - a.pts),
      palavras: r.palavras.map((w, i) => ({ i, texto: w.texto, a: w.a, b: w.b, achada: w.achada ? { id: w.achada.id } : null })),
      todas: r.palavras.every((w) => w.achada),
    };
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
      p.pontos = 0; p.achadas = 0; p.naRodada = 0; p.combo = 0;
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
      // ninguém online há muito tempo: esquece a lista antiga
      if (this.jogadores.size && !this.online().length && agora - (this.vaziaDesde ||= agora) > 30 * 60 * 1000) { this.jogadores.clear(); this.vaziaDesde = 0; }
      return;
    }
    this.vaziaDesde = 0;
    if (agora - (this.ultimaVerificacao || 0) > 1000) { this.ultimaVerificacao = agora; this.verificarInativos(agora); }
    if (this.fase === 'inicio' && agora >= this.proximoEm) return this.novaRodada();
    if (this.fase === 'jogando') {
      const r = this.rodada;
      if (agora >= r.fim) return this.fimRodada();
      if (agora >= r.proximaDica) this.dica();
      return;
    }
    if (this.fase === 'intervalo' && agora >= this.proximoEm) {
      if (this.podioPendente) { this.podioPendente = false; return this.podio(); }
      return this.novaRodada();
    }
    if (this.fase === 'podio' && agora >= this.proximoEm) { this.novaPartida(); this.novaRodada(); }
  }
}
