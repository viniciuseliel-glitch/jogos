// Palavras Cruzadas ao Vivo — cliente do navegador
(() => {
  const $ = (s) => document.querySelector(s);
  const params = new URLSearchParams(location.search);
  const SERVIDOR = params.get('srv') || PS_CONFIG.servidor;
  const AVATARES = ['🦊', '🐼', '🐸', '🦁', '🐯', '🐵', '🦄', '🐙', '🐧', '🐨', '🐰', '🦉', '🐢', '🦖', '🐳', '🦜', '🐝', '🦋', '👽', '🤖', '👻', '🎃', '🐶', '🐱'];
  const REACOES = ['😂', '🔥', '👏', '😱', '🤔', '💀', '😍', '🙈'];

  const guardar = (k, v) => { try { localStorage.setItem(k, v); } catch {} };
  const ler = (k) => { try { return localStorage.getItem(k); } catch { return null; } };
  const perfil = params.get('perfil') || ''; // ?perfil=2 permite 2 jogadores no mesmo navegador (testes)
  const CHAVE_TOKEN = 'pc_token' + perfil;
  const CHAVE_AUTO = 'pc_auto' + perfil;
  let token = ler(CHAVE_TOKEN);
  if (!token) { token = (crypto.randomUUID ? crypto.randomUUID() : String(Math.random()).slice(2) + Date.now()); guardar(CHAVE_TOKEN, token); }
  const norm = (s) => String(s).normalize('NFD').replace(/[̀-ͯ]/g, '').toUpperCase().replace(/[^A-Z]/g, '');

  // ---------------- estado ----------------
  const E = {
    eu: null, nome: '', avatar: ler('jv_avatar') || ler('pc_avatar') || ler('mp_avatar') || ler('cl_avatar') || ler('cp_avatar') || ler('ps_avatar') || AVATARES[(Math.random() * AVATARES.length) | 0],
    jogadores: [], mapa: new Map(), rodada: null, fimTs: 0, ultimoSeg: -1, conectado: false, emJogo: false, rodadasPorPartida: 5,
    palavras: null, letras: new Map(), rascunho: new Map(), dicas: new Set(), porCel: new Map(), sel: -1, cursor: -1, ptsRodada: 0, qtd: 0, encerrada: false,
  };

  // ---------------- tela de entrada ----------------
  function montarLogo() {
    let k = 0;
    document.querySelectorAll('.logo-linha').forEach((el) => {
      [...el.dataset.palavra].forEach((ch) => {
        const t = document.createElement('i');
        t.textContent = ch; t.style.setProperty('--i', k++);
        el.appendChild(t);
      });
    });
    // um "marca-texto" passa pelas letras como se alguém estivesse achando a palavra
    const todas = [...document.querySelectorAll('.logo-linha i')];
    let pos = 0;
    setInterval(() => {
      todas.forEach((t, i) => t.classList.toggle('marcada', i <= pos && i > pos - 4));
      pos = (pos + 1) % (todas.length + 4);
    }, 260);
  }

  function montarAvatares() {
    const box = $('#avatares');
    AVATARES.forEach((a) => {
      const b = document.createElement('button');
      b.type = 'button'; b.textContent = a; b.setAttribute('role', 'radio');
      b.setAttribute('aria-checked', a === E.avatar);
      b.onclick = () => {
        E.avatar = a; guardar('pc_avatar', a); guardar('jv_avatar', a);
        box.querySelectorAll('button').forEach((x) => x.setAttribute('aria-checked', x === b));
        Som.iniciar(); Som.tocar('pop');
        const r = b.getBoundingClientRect(); FX.brilhos(r.left + r.width / 2, r.top + r.height / 2, 10);
      };
      box.appendChild(b);
    });
  }

  function letrasFundo() {
    const box = $('#letras-fundo');
    const L = 'ABCDEFGHIJLMNOPQRSTUVXZ';
    for (let i = 0; i < 22; i++) {
      const s = document.createElement('span');
      s.textContent = L[(Math.random() * L.length) | 0];
      s.style.left = Math.random() * 100 + 'vw';
      s.style.fontSize = 24 + Math.random() * 60 + 'px';
      s.style.animationDuration = 18 + Math.random() * 26 + 's';
      s.style.animationDelay = -Math.random() * 40 + 's';
      s.style.setProperty('--r', (Math.random() * 360 - 180) + 'deg');
      box.appendChild(s);
    }
  }

  function status(txt, tipo = '') { const s = $('#status-con'); s.textContent = txt; s.className = 'status-con ' + tipo; }

  // ---------------- conexão PeerJS ----------------
  let peer = null, conn = null, tentativa = null, pingT = null, abrindo = false, timeoutCon = null;

  function conectar() {
    clearTimeout(tentativa);
    if (abrindo) return;
    abrindo = true;
    if (!E.emJogo) status('🔌 Conectando ao servidor…');
    if (!peer || peer.destroyed) {
      peer = new Peer({ config: { iceServers: PS_CONFIG.iceServers }, debug: 1 });
      peer.on('open', abrirConexao);
      peer.on('error', erroPeer);
      peer.on('disconnected', () => { if (!peer.destroyed) setTimeout(() => { try { peer.reconnect(); } catch {} }, 1500); });
    } else if (peer.open) abrirConexao();
    else { abrindo = false; try { peer.reconnect(); } catch {} agendar(3000); }
  }

  function abrirConexao() {
    if (conn && conn.open) { abrindo = false; return; }
    conn = peer.connect(SERVIDOR, { serialization: 'raw', reliable: true });
    const c = conn;
    clearTimeout(timeoutCon);
    timeoutCon = setTimeout(() => { if (!c.open) { try { c.close(); } catch {} abrindo = false; falhou('O servidor não respondeu. Tentando de novo…'); } }, 15000);
    c.on('open', () => {
      clearTimeout(timeoutCon);
      abrindo = false;
      E.conectado = true;
      enviar({ t: 'entrar', jogo: PS_CONFIG.jogo, nome: E.nome, avatar: E.avatar, token });
      clearInterval(pingT);
      E.ultimoPong = Date.now();
      pingT = setInterval(() => {
        // servidor sumiu sem fechar o canal (ex.: reiniciou): derruba e reconecta
        if (Date.now() - E.ultimoPong > 11000) { conn = null; try { c.close(); } catch {} perdeu(); return; }
        enviar({ t: 'ping', c: Date.now() });
      }, 3000);
    });
    c.on('data', (d) => { let m; try { m = JSON.parse(d); } catch { return; } receber(m); });
    c.on('close', () => { if (c === conn) perdeu(); });
    c.on('error', () => { if (c === conn) perdeu(); });
  }

  function erroPeer(err) {
    abrindo = false;
    if (err.type === 'peer-unavailable') falhou('😴 Servidor do jogo está offline. Tentando de novo…');
    else if (['network', 'server-error', 'socket-error', 'socket-closed', 'disconnected'].includes(err.type)) falhou('📡 Sem conexão com o PeerJS. Tentando de novo…');
    else if (err.type === 'browser-incompatible' || err.type === 'webrtc') falhou('Seu navegador não suporta WebRTC 😢', true);
    else falhou('Erro de conexão (' + err.type + '). Tentando de novo…');
  }

  function falhou(txt, definitivo) {
    E.conectado = false;
    if (E.emJogo) { $('#recon-txt').textContent = txt; $('#ov-recon').classList.add('on'); }
    else { status(txt, 'erro'); $('#btn-entrar').disabled = false; }
    if (!definitivo) agendar(4000);
  }

  function perdeu() {
    clearInterval(pingT);
    E.conectado = false; abrindo = false;
    if (E.saindo) return;
    falhou('Conexão perdida. Reconectando…');
  }

  function agendar(ms) { clearTimeout(tentativa); if (E.emJogo || E.querEntrar) tentativa = setTimeout(conectar, ms); }
  function enviar(o) { if (conn && conn.open) try { conn.send(JSON.stringify(o)); } catch {} }

  // ---------------- mensagens do servidor ----------------
  function receber(m) {
    E.ultimoPong = Date.now();
    switch (m.t) {
      case 'pong': return;
      case 'bemvindo': return bemvindo(m);
      case 'jogadores': return atualizarJogadores(m.jogadores);
      case 'inicio': return contagem(m.em);
      case 'rodada': return novaRodada(m);
      case 'resolvida': return resolvida(m);
      case 'errada': return errada(m);
      case 'espera': E.enviando = -1; return aviso('⏳ Espere um instante…');
      case 'jaFoi': E.enviando = -1; return;
      case 'letra': return letraDica(m);
      case 'fim': return fimRodada(m);
      case 'podio': return podio(m);
      case 'reacao': return reacaoVoa(m.id, m.e);
      case 'sistema':
        if (m.tipo === 'partida') { toast('🆕 Nova partida! Pontos zerados', 'bom'); Som.tocar('rodada'); }
        else if (m.tipo === 'entrou') { Som.tocar('pop'); toast(m.texto); } else Som.tocar('sair');
        return;
      case 'expulso': E.saindo = true; $('#recon-txt').textContent = m.motivo; $('#ov-recon').classList.add('on'); return;
      case 'erro': return falhou(m.texto, true);
      case 'avisoInativo':
        toast(`💤 Você está parado! Jogue em ${Math.round(m.resta / 1000)}s ou será desconectado`, 'quase');
        Som.tocar('quase');
        return;
      case 'inativo':
        E.saindo = true;
        $('#recon-txt').textContent = '💤 Você foi desconectado por ficar parado.';
        $('#ov-recon').classList.add('on', 'parado');
        return;
    }
  }

  function bemvindo(m) {
    E.eu = m.voce; E.rodadasPorPartida = m.config.rodadasPorPartida;
    $('#ov-recon').classList.remove('on');
    const primeira = !E.emJogo;
    E.emJogo = true; E.querEntrar = false;
    guardar(CHAVE_AUTO, '1'); // da próxima vez que abrir a página, volta sozinho
    guardar('pc_avatar', E.avatar);
    if (primeira) {
      $('#tela-entrada').classList.remove('ativa');
      $('#tela-jogo').classList.add('ativa');
      Som.tocar('entrar');
    } else toast('✅ Reconectado!');
    atualizarJogadores(m.jogadores);
    const st = m.estado;
    if (st.fase === 'jogando' && st.rodada) novaRodada(st.rodada, true);
    else if (st.fase === 'inicio') contagem(st.resta);
    else if (st.ultima) { if (!E.rodada) esperar('Rodada acabando… a próxima já vem!'); }
    else esperar('Aguardando a rodada…');
  }

  // ---------------- jogadores / ranking ----------------
  function atualizarJogadores(lista) {
    E.jogadores = lista;
    E.mapa = new Map(lista.map((p) => [p.id, p]));
    $('#lbl-online').textContent = lista.filter((p) => p.online).length;
    renderRanking();
    if (E.rodada && !E.encerrada) renderOutros();
  }

  function renderRanking() {
    const ol = $('#ranking');
    const antes = new Map([...ol.children].map((li) => [li.dataset.id, li.getBoundingClientRect().top]));
    const pontosAntes = new Map([...ol.children].map((li) => [li.dataset.id, Number(li.dataset.pts)]));
    ol.textContent = '';
    E.jogadores.forEach((p, i) => {
      const li = document.createElement('li');
      li.dataset.id = p.id; li.dataset.pts = p.pontos;
      li.style.setProperty('--cor', p.cor);
      if (p.id === E.eu) li.classList.add('eu');
      if (!p.online) li.classList.add('offline');
      const medalha = ['🥇', '🥈', '🥉'][i] || String(i + 1);
      li.innerHTML = `<span class="pos"></span><span class="av"></span><span class="nome"><b></b><small></small></span><span class="pts"></span>`;
      li.querySelector('.pos').textContent = p.pontos > 0 ? medalha : String(i + 1);
      li.querySelector('.av').textContent = p.avatar;
      li.querySelector('.nome b').textContent = p.nome + (p.id === E.eu ? ' (você)' : '');
      const sm = li.querySelector('.nome small');
      const ac = document.createElement('span'); ac.textContent = `🔤 ${p.palavras} palavra${p.palavras === 1 ? '' : 's'}`; sm.appendChild(ac);
      if (p.qtd) { const f = document.createElement('span'); f.className = 'nesta'; f.textContent = `${p.qtd} na rodada${p.mestra ? ' 🌟' : ''}`; sm.appendChild(f); }
      const pts = li.querySelector('.pts'); pts.textContent = p.pontos; const s = document.createElement('small'); s.textContent = 'pts'; pts.appendChild(s);
      ol.appendChild(li);
      const pa = pontosAntes.get(p.id);
      if (pa != null && p.pontos > pa) li.classList.add('brilha');
    });
    // animação FLIP de reordenação
    [...ol.children].forEach((li) => {
      const a = antes.get(li.dataset.id);
      if (a == null) { li.animate([{ opacity: 0, transform: 'translateX(30px)' }, { opacity: 1, transform: 'none' }], { duration: 400, easing: 'cubic-bezier(.2,1.4,.4,1)' }); return; }
      const d = a - li.getBoundingClientRect().top;
      if (Math.abs(d) > 2) li.animate([{ transform: `translateY(${d}px)` }, { transform: 'none' }], { duration: 650, easing: 'cubic-bezier(.2,1.2,.4,1)' });
    });
  }

  // ---------------- rodada ----------------
  function contagem(ms) {
    const ov = $('#ov-contagem'); const num = $('#contagem-num');
    let n = Math.max(1, Math.ceil(ms / 1000));
    ov.classList.add('on');
    const passo = () => {
      num.textContent = n > 0 ? n : 'JÁ!';
      num.classList.remove('anima'); void num.offsetWidth; num.classList.add('anima');
      Som.tocar('contagem', n);
      if (n <= 0) { setTimeout(() => ov.classList.remove('on'), 450); return; }
      n--; setTimeout(passo, 1000);
    };
    passo();
  }

  function esperar(txt) {
    $('#tab-espera p').textContent = txt;
    $('#grade-wrap').classList.add('esperando');
  }

  const kk = (w, i) => (w.dir === 'H' ? `${w.x + i},${w.y}` : `${w.x},${w.y + i}`);
  const celulasDe = (w) => Array.from({ length: w.len }, (_, i) => kk(w, i));

  function novaRodada(m, retomando) {
    E.rodada = m;
    E.fimTs = Date.now() + m.resta;
    E.ultimoSeg = -1;
    E.encerrada = false;
    E.palavras = m.palavras;
    E.letras = new Map(Object.entries(m.letras || {}));
    E.dicas = new Set();
    E.rascunho = new Map();
    E.ptsRodada = m.ptsRodada || 0;
    E.qtd = m.qtd || 0;
    E.enviando = -1;
    // de cada casa, quais palavras passam por ela (H e V)
    E.porCel = new Map();
    E.palavras.forEach((w) => celulasDe(w).forEach((k) => { const o = E.porCel.get(k) || {}; o[w.dir] = w.i; E.porCel.set(k, o); }));
    $('#ov-fim').classList.remove('on'); $('#ov-podio').classList.remove('on'); $('#ov-contagem').classList.remove('on');
    $('#grade-wrap').classList.remove('esperando');
    $('#lbl-rodada').textContent = `${m.daPartida}/${E.rodadasPorPartida}`;
    aviso('');
    montarGrade(!retomando);
    renderPistas();
    renderContador();
    renderOutros();
    const primeira = E.palavras.find((w) => !w.por);
    selecionar(primeira ? primeira.i : -1);
    if (!retomando) { Som.tocar('rodada'); toast(`✚ Cruzadinha ${m.daPartida}: ${E.palavras.length} palavras para descobrir!`, 'bom'); }
  }

  function aviso(txt, tipo = '') {
    const a = $('#aviso-linha');
    a.className = 'aviso-linha ' + tipo;
    if (txt) { a.textContent = txt; a.classList.remove('pisca'); void a.offsetWidth; a.classList.add('pisca'); }
    else a.innerHTML = '&nbsp;';
  }

  // ---------------- grade ----------------
  function montarGrade(animar) {
    const g = $('#grade'); g.textContent = '';
    const r = E.rodada;
    g.style.setProperty('--cols', r.larg); g.style.setProperty('--rows', r.alt);
    const numeros = new Map();
    E.palavras.forEach((w) => numeros.set(kk(w, 0), w.n));
    let ordem = 0;
    for (const k of E.porCel.keys()) {
      const [x, y] = k.split(',').map(Number);
      const c = document.createElement('div'); c.className = 'cel'; c.dataset.k = k;
      c.style.gridColumn = x + 1; c.style.gridRow = y + 1;
      c.style.setProperty('--i', x + y);
      if (numeros.has(k)) { const n = document.createElement('small'); n.textContent = numeros.get(k); c.appendChild(n); }
      const l = document.createElement('b'); c.appendChild(l);
      c.addEventListener('pointerdown', (ev) => { ev.preventDefault(); tocarCel(k); });
      g.appendChild(c);
      ordem++;
    }
    if (animar) { g.classList.remove('entra'); void g.offsetWidth; g.classList.add('entra'); }
    ajustarGrade();
    E.palavras.forEach((w) => { if (w.por) pintarResolvida(w); });
    renderLetras();
  }

  // tamanho dos quadrinhos: o maior que couber na área
  function ajustarGrade() {
    if (!E.rodada) return;
    const wrap = $('#grade-wrap');
    const larg = wrap.clientWidth - 8;
    const alto = innerWidth > 980 ? wrap.clientHeight - 8 : Math.max(220, innerHeight - 395);
    const c = Math.floor(Math.max(18, Math.min(46, larg / E.rodada.larg, alto / E.rodada.alt)));
    $('#grade').style.setProperty('--c', c + 'px');
  }

  function renderLetras() {
    document.querySelectorAll('.cel').forEach((c) => {
      const k = c.dataset.k;
      const rev = E.letras.get(k);
      const ras = E.rascunho.get(k);
      c.querySelector('b').textContent = rev || ras || '';
      c.classList.toggle('revelada', !!rev);
      c.classList.toggle('dica', !!rev && E.dicas.has(k) && !resolvidaEm(k));
      c.classList.toggle('rascunho', !rev && !!ras);
    });
    renderSelecao();
  }

  const resolvidaEm = (k) => { const o = E.porCel.get(k) || {}; return ['H', 'V'].some((d) => o[d] != null && E.palavras[o[d]].por); };

  function pintarResolvida(w) {
    const p = w.por && w.por !== '-' ? E.mapa.get(w.por) : null;
    celulasDe(w).forEach((k) => {
      const c = document.querySelector(`.cel[data-k="${k}"]`);
      if (!c) return;
      c.classList.add('certa');
      if (p) c.style.setProperty('--cor', p.cor);
    });
  }

  function renderSelecao() {
    const w = E.palavras?.[E.sel];
    document.querySelectorAll('.cel.sel, .cel.cursor').forEach((c) => c.classList.remove('sel', 'cursor'));
    if (w) {
      celulasDe(w).forEach((k, i) => {
        const c = document.querySelector(`.cel[data-k="${k}"]`);
        c?.classList.add('sel');
        if (i === E.cursor) c?.classList.add('cursor');
      });
      $('#pista-num').textContent = `${w.n} ${w.dir === 'H' ? '→' : '↓'}`;
      $('#pista-def').textContent = `${w.d} (${w.len})`;
      $('#pista-atual').classList.toggle('feita', !!w.por);
    } else {
      $('#pista-num').textContent = '';
      $('#pista-def').textContent = E.rodada && !E.encerrada ? 'Toque num quadrinho para começar' : '';
    }
    document.querySelectorAll('.pista.sel').forEach((li) => li.classList.remove('sel'));
    document.querySelector(`.pista[data-i="${E.sel}"]`)?.classList.add('sel');
  }

  // casa vazia seguinte dentro da palavra (pulando as já reveladas)
  function proximaLivre(w, de) {
    for (let i = de; i < w.len; i++) if (!E.letras.has(kk(w, i))) return i;
    return -1;
  }

  function selecionar(i, cel) {
    E.sel = i;
    const w = E.palavras?.[i];
    if (!w) { E.cursor = -1; return renderSelecao(); }
    if (cel != null) E.cursor = cel;
    else { const vazia = celulasDe(w).findIndex((k) => !E.letras.has(k) && !E.rascunho.has(k)); E.cursor = vazia >= 0 ? vazia : Math.max(0, proximaLivre(w, 0)); }
    renderSelecao();
    const li = document.querySelector(`.pista[data-i="${i}"]`);
    if (li && innerWidth > 980) li.scrollIntoView({ block: 'nearest' });
  }

  function tocarCel(k) {
    Som.iniciar();
    if (!pode()) return;
    const o = E.porCel.get(k); if (!o) return;
    const atual = E.palavras[E.sel];
    let dir = atual && o[atual.dir] === E.sel ? atual.dir : (o.H != null ? 'H' : 'V');
    // tocar de novo na mesma casa troca entre horizontal e vertical
    if (atual && o[atual.dir] === E.sel && kk(atual, E.cursor) === k && o.H != null && o.V != null) dir = atual.dir === 'H' ? 'V' : 'H';
    if (o[dir] == null) dir = dir === 'H' ? 'V' : 'H';
    const w = E.palavras[o[dir]];
    const pos = w.dir === 'H' ? Number(k.split(',')[0]) - w.x : Number(k.split(',')[1]) - w.y;
    selecionar(w.i, pos);
    Som.tocar('clique');
  }

  function trocarDirecao() {
    const w = E.palavras?.[E.sel]; if (!w) return;
    const k = kk(w, Math.max(0, E.cursor));
    const o = E.porCel.get(k);
    const outra = o[w.dir === 'H' ? 'V' : 'H'];
    if (outra == null) return;
    const w2 = E.palavras[outra];
    selecionar(outra, w2.dir === 'H' ? Number(k.split(',')[0]) - w2.x : Number(k.split(',')[1]) - w2.y);
  }

  function pularPista(passo) {
    if (!E.palavras) return;
    const n = E.palavras.length;
    for (let s = 1; s <= n; s++) {
      const i = ((E.sel < 0 ? 0 : E.sel) + passo * s + n * 2) % n;
      if (!E.palavras[i].por) return selecionar(i);
    }
  }

  const pode = () => E.rodada && !E.encerrada && E.fimTs;

  function tecla(k) {
    Som.iniciar();
    if (!pode()) return;
    const w = E.palavras[E.sel];
    if (k === '⌫') return apagar();
    if (k === '↵') return enviarResposta(true);
    if (!w || w.por || !/^[A-Z]$/.test(k)) return;
    let pos = E.cursor;
    if (pos < 0 || pos >= w.len) pos = proximaLivre(w, 0);
    if (pos < 0) return;
    const naCasa = E.letras.get(kk(w, pos));
    if (naCasa) {
      // casa já revelada: quem digita a palavra inteira só "passa por cima" dela
      if (naCasa === k) { E.cursor = Math.min(pos + 1, w.len - 1); Som.tocar('letra', pos * 2); renderSelecao(); return enviarResposta(false); }
      pos = proximaLivre(w, pos);
      if (pos < 0) pos = proximaLivre(w, 0);
      if (pos < 0) return;
    }
    E.rascunho.set(kk(w, pos), k);
    const c = document.querySelector(`.cel[data-k="${kk(w, pos)}"]`);
    c?.classList.remove('pop'); void c?.offsetWidth; c?.classList.add('pop');
    E.cursor = Math.min(pos + 1, w.len - 1);
    Som.tocar('letra', pos * 2);
    renderLetras();
    avisarAtivo();
    enviarResposta(false);
  }

  function apagar() {
    const w = E.palavras?.[E.sel]; if (!w || w.por) return;
    let pos = E.cursor;
    if (pos >= 0 && pos < w.len && E.rascunho.has(kk(w, pos)) && !E.letras.has(kk(w, pos))) E.rascunho.delete(kk(w, pos));
    else {
      for (pos = Math.min(E.cursor, w.len) - 1; pos >= 0; pos--) if (!E.letras.has(kk(w, pos))) break;
      if (pos < 0) return;
      E.rascunho.delete(kk(w, pos));
      E.cursor = pos;
    }
    Som.tocar('clique');
    renderLetras();
  }

  // quando todas as casas da palavra estão preenchidas, manda sozinho
  function enviarResposta(manual) {
    const w = E.palavras[E.sel];
    if (!w || w.por || E.enviando === w.i) return;
    const letras = celulasDe(w).map((k) => E.letras.get(k) || E.rascunho.get(k) || '');
    if (letras.some((l) => !l)) { if (manual) { aviso('Complete a palavra primeiro'); tremer(w); } return; }
    if (Date.now() < (E.esperaAte || 0)) { aviso('⏳ Espere um instante…'); return; }
    E.enviando = w.i;
    enviar({ t: 'resposta', i: w.i, r: letras.join('') });
    E.ultimoAtivo = Date.now();
    setTimeout(() => { if (E.enviando === w.i) E.enviando = -1; }, 2500);
  }

  function tremer(w) {
    celulasDe(w).forEach((k) => { const c = document.querySelector(`.cel[data-k="${k}"]`); if (c) { c.classList.remove('treme'); void c.offsetWidth; c.classList.add('treme'); } });
    Som.tocar('erro');
  }

  function avisarAtivo() {
    const agora = Date.now();
    if (agora - (E.ultimoAtivo || 0) > 20000) { E.ultimoAtivo = agora; enviar({ t: 'ativo' }); }
  }

  const TECLAS = ['QWERTYUIOP', 'ASDFGHJKL', '⌫ZXCVBNM↵'];
  function montarTeclado() {
    const box = $('#teclado');
    TECLAS.forEach((linha) => {
      const r = document.createElement('div'); r.className = 'tec-linha';
      [...linha].forEach((k) => {
        const b = document.createElement('button'); b.type = 'button'; b.className = 'tecla'; b.dataset.k = k;
        if (k === '⌫') { b.classList.add('larga'); b.setAttribute('aria-label', 'Apagar'); b.textContent = '⌫'; }
        else if (k === '↵') { b.classList.add('larga', 'enter'); b.setAttribute('aria-label', 'Enviar'); b.textContent = 'OK'; }
        else b.textContent = k;
        b.addEventListener('pointerdown', (ev) => { ev.preventDefault(); tecla(k); });
        r.appendChild(b);
      });
      box.appendChild(r);
    });
  }

  function montarControlesJogo() {
    $('#pista-ant').addEventListener('click', () => { Som.iniciar(); pularPista(-1); Som.tocar('clique'); });
    $('#pista-prox').addEventListener('click', () => { Som.iniciar(); pularPista(1); Som.tocar('clique'); });
    $('#pista-txt').addEventListener('click', () => { Som.iniciar(); trocarDirecao(); });
    document.addEventListener('keydown', (ev) => {
      if (!$('#tela-jogo').classList.contains('ativa') || ev.ctrlKey || ev.metaKey || ev.altKey) return;
      if (ev.key === 'Backspace') { ev.preventDefault(); tecla('⌫'); }
      else if (ev.key === 'Enter') { ev.preventDefault(); tecla('↵'); }
      else if (ev.key === 'Tab') { ev.preventDefault(); pularPista(ev.shiftKey ? -1 : 1); }
      else if (ev.key === ' ') { ev.preventDefault(); trocarDirecao(); }
      else if (ev.key.startsWith('Arrow')) {
        ev.preventDefault();
        const w = E.palavras?.[E.sel]; if (!w) return;
        const [x, y] = kk(w, Math.max(0, E.cursor)).split(',').map(Number);
        const d = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[ev.key];
        const alvo = `${x + d[0]},${y + d[1]}`;
        if (E.porCel.has(alvo)) {
          const dir = d[0] ? 'H' : 'V';
          const o = E.porCel.get(alvo);
          const i = o[dir] != null ? o[dir] : o.H ?? o.V;
          const w2 = E.palavras[i];
          selecionar(i, w2.dir === 'H' ? x + d[0] - w2.x : y + d[1] - w2.y);
        }
      } else { const k = norm(ev.key); if (k.length === 1 && ev.key.length === 1) tecla(k); }
    });
    addEventListener('resize', ajustarGrade);
  }

  // ---------------- pistas ----------------
  function renderPistas() {
    ['H', 'V'].forEach((dir) => {
      const ol = $(dir === 'H' ? '#pistas-h' : '#pistas-v'); ol.textContent = '';
      E.palavras.filter((w) => w.dir === dir).forEach((w) => {
        const li = document.createElement('li'); li.className = 'pista'; li.dataset.i = w.i;
        const n = document.createElement('b'); n.textContent = w.n;
        const t = document.createElement('span'); t.textContent = `${w.d} (${w.len})`;
        const quem = document.createElement('i');
        li.append(n, t, quem);
        li.addEventListener('click', () => { Som.iniciar(); if (pode()) { selecionar(w.i); Som.tocar('clique'); } });
        ol.appendChild(li);
        if (w.por) marcarPista(w);
      });
    });
    $('#pistas-tot').textContent = `${E.palavras.filter((w) => w.por).length}/${E.palavras.length}`;
  }

  function marcarPista(w) {
    const li = document.querySelector(`.pista[data-i="${w.i}"]`); if (!li) return;
    li.classList.add('feita');
    const p = w.por && w.por !== '-' ? E.mapa.get(w.por) : null;
    li.querySelector('i').textContent = p ? p.avatar : '✓';
    if (p) li.style.setProperty('--cor', p.cor);
  }

  function renderContador() {
    $('#qtd').textContent = E.qtd;
    $('#pts-r').textContent = E.ptsRodada;
  }

  // ---------------- respostas do servidor ----------------
  function errada(m) {
    E.enviando = -1;
    E.esperaAte = Date.now() + (m.ms || 1200);
    const w = E.palavras[m.i];
    celulasDe(w).forEach((k) => E.rascunho.delete(k));
    tremer(w);
    aviso('❌ Não é essa. Tente de novo!');
    if (E.sel === m.i) E.cursor = Math.max(0, proximaLivre(w, 0));
    setTimeout(renderLetras, 350);
    if (navigator.vibrate) try { navigator.vibrate(60); } catch {}
  }

  function resolvida(m) {
    const w = E.palavras[m.i];
    if (!w || w.por) return;
    if (E.enviando === m.i) E.enviando = -1;
    w.por = m.id || '-';
    Object.entries(m.letras || {}).forEach(([k, l]) => { E.letras.set(k, l); E.rascunho.delete(k); });
    // rascunhos que não batem com o que foi revelado somem
    E.rascunho.forEach((l, k) => { if (E.letras.has(k)) E.rascunho.delete(k); });
    pintarResolvida(w);
    celulasDe(w).forEach((k, i) => { const c = document.querySelector(`.cel[data-k="${k}"]`); if (c) { c.style.setProperty('--d', i); c.classList.remove('vira'); void c.offsetWidth; c.classList.add('vira'); } });
    marcarPista(w);
    $('#pistas-tot').textContent = `${E.palavras.filter((x) => x.por).length}/${E.palavras.length}`;
    const r = document.querySelector(`.cel[data-k="${kk(w, Math.floor(w.len / 2))}"]`)?.getBoundingClientRect();
    if (m.id === E.eu) {
      E.qtd += 1; E.ptsRodada += m.pts; renderContador();
      if (r) { ptsVoa(r.left + r.width / 2, r.top, `+${m.pts}`); FX.brilhos(r.left + r.width / 2, r.top + r.height / 2, 10 + w.len * 3, '#3ff28d'); }
      Som.tocar('achei', Math.min(3, Math.max(0, w.len - 4)));
      aviso(`✔ ${m.p} +${m.pts}`, 'bom');
      if (navigator.vibrate) try { navigator.vibrate(30); } catch {}
    } else if (m.id) {
      const p = E.mapa.get(m.id);
      Som.tocar('outroAcertou');
      if (p) toast(`${p.avatar} ${p.nome} acertou ${m.p} (+${m.pts})`);
      if (r) FX.brilhos(r.left + r.width / 2, r.top + r.height / 2, 8, p ? p.cor : '#fff');
    }
    if (E.sel === m.i) { const prox = E.palavras.find((x) => !x.por && x.i > m.i) || E.palavras.find((x) => !x.por); selecionar(prox ? prox.i : -1); }
    renderLetras();
    const faltam = E.palavras.filter((x) => !x.por).length;
    if (!faltam) { aviso('🎉 Cruzadinha completa!', 'bom'); FX.confete(innerWidth / 2, innerHeight * 0.4, 120, 11); }
  }

  function letraDica(m) {
    E.letras.set(m.k, m.l);
    E.dicas.add(m.k);
    E.rascunho.delete(m.k);
    renderLetras();
    const c = document.querySelector(`.cel[data-k="${m.k}"]`);
    if (c) { c.classList.remove('vira'); void c.offsetWidth; c.style.setProperty('--d', 0); c.classList.add('vira'); const r = c.getBoundingClientRect(); FX.brilhos(r.left + r.width / 2, r.top + r.height / 2, 8, '#ffd23f'); }
    Som.tocar('pop');
    aviso('💡 Uma letra de dica apareceu', 'quase');
  }

  // ---------------- outros jogadores ----------------
  function renderOutros() {
    document.querySelectorAll('.pista.feita').forEach((li) => { const w = E.palavras?.[li.dataset.i]; if (w) marcarPista(w); });
  }

  function fimRodada(m) {
    E.encerrada = true; E.fimTs = 0;
    $('#tempo').textContent = '0:00';
    $('#barra-tempo').style.width = '0%';
    $('#relogio').classList.remove('urgente');
    // mostra todas as respostas na grade
    m.palavras.forEach((w) => {
      celulasDe({ ...w, len: w.p.length }).forEach((k, i) => {
        if (!E.letras.has(k)) { E.letras.set(k, w.p[i]); document.querySelector(`.cel[data-k="${k}"]`)?.classList.add('faltou'); }
      });
    });
    E.rascunho.clear();
    selecionar(-1);
    renderLetras();
    aviso(m.resolvidas === m.total ? '🎉 Cruzadinha completa!' : '⏰ Tempo esgotado!');
    Som.tocar('fim');
    setTimeout(() => {
      $('#fim-rotulo').textContent = `Cruzadinha ${m.daPartida}/${E.rodadasPorPartida}`;
      $('#fim-resumo').textContent = m.resolvidas === m.total ? `A galera resolveu as ${m.total} palavras! 🎉` : `A galera resolveu ${m.resolvidas} de ${m.total} palavras`;
      const ul = $('#fim-lista'); ul.textContent = '';
      if (!m.placar.length) { const li = document.createElement('li'); li.className = 'ninguem'; li.textContent = 'Ninguém acertou nesta rodada 😴'; ul.appendChild(li); }
      m.placar.forEach((q, i) => {
        const li = document.createElement('li'); li.style.setProperty('--i', i); li.style.setProperty('--cor', q.cor);
        if (q.id === E.eu) li.classList.add('eu');
        const pos = document.createElement('span'); pos.className = 'pos-f'; pos.textContent = ['🥇', '🥈', '🥉'][i] || `${i + 1}º`;
        const nome = document.createElement('span'); nome.className = 'nm'; nome.textContent = `${q.avatar} ${q.nome}`;
        const res = document.createElement('span'); res.className = 'tempo'; res.textContent = `${q.qtd} palavra${q.qtd === 1 ? '' : 's'}`;
        const p = document.createElement('span'); p.className = 'p'; p.textContent = `+${q.pts}`;
        li.append(pos, nome, res, p); ul.appendChild(li);
      });
      const faltaram = m.palavras.filter((w) => !w.por || w.por === '-');
      $('#fim-nao').textContent = '';
      const nin = $('#fim-ninguem'); nin.textContent = '';
      if (faltaram.length) {
        const t = document.createElement('p'); t.textContent = 'Ninguém acertou:'; nin.appendChild(t);
        faltaram.slice(0, 10).forEach((w) => { const c = document.createElement('span'); c.className = 'chip-p'; c.textContent = w.p; c.title = w.d; nin.appendChild(c); });
      }
      $('#fim-prox').textContent = m.podio ? '🏆 Pódio da partida a seguir…' : 'Próxima cruzadinha em instantes…';
      $('#ov-fim').classList.add('on');
      barra($('#fim-barra'), m.proxima - 1400);
      if (m.placar[0] && m.placar[0].id === E.eu) { FX.confete(innerWidth / 2, innerHeight * 0.3, 90, 10); Som.tocar('outroAcertou'); }
    }, 1400);
  }

  function podio(m) {
    $('#ov-fim').classList.remove('on');
    const base = $('#podio-base'); base.textContent = '';
    const ordem = [1, 0, 2];
    const alturas = [150, 105, 75];
    ordem.forEach((idx) => {
      const p = m.top[idx];
      const d = document.createElement('div'); d.className = 'degrau p' + (idx + 1);
      if (p) {
        const av = document.createElement('div'); av.className = 'av-p'; av.textContent = p.avatar;
        const n = document.createElement('div'); n.className = 'n'; n.textContent = p.nome;
        const s = document.createElement('div'); s.className = 's'; s.textContent = `${p.pontos} pts · ${p.palavras} ✚`;
        d.append(av, n, s);
      }
      const b = document.createElement('div'); b.className = 'bloco'; b.textContent = idx + 1;
      d.appendChild(b); base.appendChild(d);
      setTimeout(() => { b.style.height = (p ? alturas[idx] : 48) + 'px'; if (!p) d.style.opacity = '.45'; }, 200 + (2 - idx) * 300);
    });
    $('#ov-podio').classList.add('on');
    barra($('#podio-barra'), m.proxima);
    Som.tocar('podio');
    FX.fogos(8, 300);
    setTimeout(() => FX.chuva(200), 900);
    if (m.top[0] && m.top[0].id === E.eu) setTimeout(() => toast('👑 Você é o campeão da partida!', 'bom'), 1000);
  }

  // ---------------- relógio ----------------
  function loopTimer() {
    requestAnimationFrame(loopTimer);
    if (!E.rodada || !E.fimTs || E.encerrada) return;
    const resta = Math.max(0, E.fimTs - Date.now());
    const seg = Math.ceil(resta / 1000);
    if (seg !== E.ultimoSeg) {
      E.ultimoSeg = seg;
      $('#tempo').textContent = `${Math.floor(seg / 60)}:${String(seg % 60).padStart(2, '0')}`;
      $('#relogio').classList.toggle('urgente', seg <= 20);
      if (seg <= 10 && seg > 0) Som.tocar('tique', seg <= 5);
    }
    $('#barra-tempo').style.width = (100 * resta / E.rodada.duracao).toFixed(2) + '%';
  }

  // ---------------- efeitos de interface ----------------
  function toast(txt, tipo = '') {
    const box = $('#toasts');
    const t = document.createElement('div'); t.className = 'toast ' + tipo; t.textContent = txt;
    box.appendChild(t);
    while (box.children.length > 3) box.firstChild.remove();
    setTimeout(() => { t.classList.add('sai'); setTimeout(() => t.remove(), 400); }, 2600);
  }

  function reacaoVoa(id, e) {
    const p = E.mapa.get(id);
    const el = document.createElement('div'); el.className = 'reacao-voa';
    el.style.left = 8 + Math.random() * 84 + 'vw';
    const b = document.createElement('b'); b.textContent = e;
    const s = document.createElement('small'); s.textContent = p ? p.nome : '';
    el.append(b, s);
    $('#camada-reacoes').appendChild(el);
    setTimeout(() => el.remove(), 3300);
    Som.tocar('reacao');
  }

  function ptsVoa(x, y, txt) {
    const el = document.createElement('div'); el.className = 'pts-voa'; el.textContent = txt;
    el.style.left = x + 'px'; el.style.top = y + 'px';
    document.body.appendChild(el); setTimeout(() => el.remove(), 1400);
  }

  function barra(el, ms) {
    el.style.transition = 'none'; el.style.width = '0%'; void el.offsetWidth;
    el.style.transition = `width ${Math.max(0, ms)}ms linear`; el.style.width = '100%';
  }

  // ---------------- controles ----------------
  function ligarControles() {
    $('#in-nome').value = ler('jv_nome') || ler('pc_nome') || ler('mp_nome') || ler('cl_nome') || ler('cp_nome') || ler('ps_nome') || '';
    $('#form-entrar').addEventListener('submit', (ev) => {
      ev.preventDefault();
      Som.iniciar();
      E.nome = $('#in-nome').value.trim().slice(0, 16);
      if (!E.nome) { $('#in-nome').focus(); return; }
      guardar('pc_nome', E.nome); guardar('jv_nome', E.nome);
      guardar('pc_avatar', E.avatar);
      E.querEntrar = true;
      Voz.destravar();
      $('#btn-entrar').disabled = true;
      Som.tocar('clique');
      conectar();
    });

    const rbox = $('#reacoes');
    REACOES.forEach((e) => {
      const b = document.createElement('button'); b.type = 'button'; b.textContent = e; b.title = 'Reagir';
      b.onclick = () => {
        const agora = Date.now(); if (agora - (E.ultReacao || 0) < 600) return; E.ultReacao = agora;
        enviar({ t: 'reacao', e });
        const r = b.getBoundingClientRect(); FX.brilhos(r.left + r.width / 2, r.top, 8, '#29d8ff');
      };
      rbox.appendChild(b);
    });

    const bs = $('#btn-som'), bm = $('#btn-musica');
    const refl = () => { bs.textContent = Som.efeitos ? '🔊' : '🔇'; bs.classList.toggle('desligado', !Som.efeitos); bm.classList.toggle('desligado', !Som.musica); };
    bs.onclick = () => { Som.iniciar(); Som.alternarEfeitos(); refl(); Som.tocar('clique'); };
    bm.onclick = () => { Som.iniciar(); Som.alternarMusica(); refl(); };
    refl();

    const bv = $('#btn-voz');
    if (!Voz.disponivel) bv.style.display = 'none';
    const reflVoz = () => { bv.textContent = Voz.ligada ? '🗣️' : '🤐'; bv.classList.toggle('desligado', !Voz.ligada); bv.title = Voz.ligada ? 'Voz: ligada' : 'Voz: desligada'; };
    bv.onclick = () => { const on = Voz.alternar(); reflVoz(); if (on) Voz.falar('Voz ligada', { prioridade: true }); };
    reflVoz();

    const bt = $('#btn-tela');
    const podeTela = document.fullscreenEnabled || document.webkitFullscreenEnabled;
    if (!podeTela) bt.style.display = 'none';
    bt.onclick = () => {
      const el = document.documentElement;
      if (document.fullscreenElement || document.webkitFullscreenElement) (document.exitFullscreen || document.webkitExitFullscreen).call(document);
      else (el.requestFullscreen || el.webkitRequestFullscreen).call(el).catch?.(() => {});
    };
    document.addEventListener('fullscreenchange', () => { bt.textContent = document.fullscreenElement ? '🗗' : '⛶'; });

    $('#btn-convidar').onclick = async () => {
      const url = location.origin + location.pathname + (params.get('srv') ? '?srv=' + encodeURIComponent(SERVIDOR) : '');
      if (navigator.share && matchMedia('(pointer: coarse)').matches) { try { await navigator.share({ title: 'Palavras Cruzadas ao Vivo', text: 'Bora resolver uma cruzadinha juntos? Quem acertar primeiro leva!', url }); return; } catch {} }
      try { await navigator.clipboard.writeText(url); toast('🔗 Link do jogo copiado! Mande para os amigos.'); }
      catch { prompt('Copie o link do jogo:', url); }
    };

    // voltou para a aba/app: confere se a conexão ainda vive e reconecta sozinho se não
    const aoVoltar = () => {
      if (document.hidden || !E.emJogo || E.saindo) return;
      if (!E.conectado) { conectar(); return; }
      const t = Date.now();
      enviar({ t: 'ping', c: t });
      setTimeout(() => {
        if (E.ultimoPong < t && conn) { const c = conn; conn = null; try { c.close(); } catch {} perdeu(); }
      }, 3000);
    };
    document.addEventListener('visibilitychange', aoVoltar);
    addEventListener('pageshow', (ev) => { if (ev.persisted) aoVoltar(); });
    addEventListener('online', aoVoltar);

    // som e voz só funcionam depois de um toque (regra dos navegadores de celular)
    const destravar = () => { Som.iniciar(); Voz.destravar(); };
    document.addEventListener('pointerdown', destravar, { once: true });
    document.addEventListener('keydown', destravar, { once: true });

    $('#btn-voltar').onclick = () => {
      Som.iniciar(); Voz.destravar();
      E.saindo = false;
      $('#ov-recon').classList.remove('parado');
      $('#recon-txt').textContent = 'Reconectando ao servidor…';
      conn = null; abrindo = false;
      conectar();
    };

    // tocar na lupa do topo: sair para trocar nome ou bichinho
    $('#btn-sair').onclick = () => {
      if (!confirm('Sair do jogo para trocar nome ou bichinho? Seus pontos continuam guardados enquanto a partida durar.')) return;
      E.saindo = true;
      guardar(CHAVE_AUTO, '0');
      try { conn && conn.close(); } catch {}
      location.reload();
    };
  }

  // ---------- instalar como app (PWA) ----------
  function ligarInstalacao() {
    const instalado = () => matchMedia('(display-mode: standalone)').matches || matchMedia('(display-mode: fullscreen)').matches || navigator.standalone === true;
    if ('serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost' || location.hostname === '127.0.0.1')) {
      addEventListener('load', () => navigator.serviceWorker.register('../sw.js').catch(() => {}));
    }
    const ua = navigator.userAgent;
    const ios = /iPhone|iPad|iPod/i.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1);
    const celular = ios || /Android/i.test(ua) || matchMedia('(pointer: coarse)').matches;
    const bLobby = $('#btn-instalar'), bTopo = $('#btn-instalar-topo');
    let pedido = null;
    const mostrar = (on) => { bLobby.hidden = !on; bTopo.hidden = !on; };
    if (instalado()) { mostrar(false); return; }

    addEventListener('beforeinstallprompt', (ev) => { ev.preventDefault(); pedido = ev; mostrar(true); });
    addEventListener('appinstalled', () => { pedido = null; mostrar(false); toast('📲 App instalado! Procure o ícone na tela inicial.', 'bom'); Som.tocar('entrar'); });
    // iPhone/iPad nunca avisam que dá para instalar: mostra o botão com o passo a passo.
    // Outros celulares: se o navegador não avisar em alguns segundos, mostra com as instruções do menu.
    if (ios) mostrar(true);
    else if (celular) setTimeout(() => { if (!instalado()) mostrar(true); }, 2500);

    const passos = (lista) => {
      $('#inst-passos').innerHTML = lista.map((t) => `<li><span>${t}</span></li>`).join('');
      $('#ov-instalar').classList.add('on');
    };
    const icoIos = '<svg class="ico-ios" viewBox="0 0 24 24" width="18" height="18" aria-label="ícone compartilhar"><path d="M12 3v12M7.5 7.5 12 3l4.5 4.5M8 10H6a1 1 0 0 0-1 1v9a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1v-9a1 1 0 0 0-1-1h-2" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>';
    const instalar = async () => {
      Som.iniciar(); Som.tocar('clique');
      if (pedido) {
        const ev = pedido; pedido = null;
        try { ev.prompt(); await ev.userChoice; } catch {}
        return;
      }
      if (ios) {
        const safari = !/CriOS|FxiOS|EdgiOS|OPiOS/i.test(ua);
        passos([
          safari ? `Toque no botão <b>Compartilhar</b> ${icoIos} na barra do Safari` : `Toque no botão <b>Compartilhar</b> ${icoIos} do navegador (ou abra este site no <b>Safari</b>)`,
          'Role e escolha <b>Adicionar à Tela de Início</b> ➕',
          'Toque em <b>Adicionar</b>: o ícone aparece junto dos seus apps',
        ]);
        return;
      }
      passos([
        'Abra o <b>menu do navegador</b> (⋮ ou ☰, no canto da tela)',
        'Toque em <b>Instalar app</b> ou <b>Adicionar à tela inicial</b>',
        'Confirme: o ícone aparece junto dos seus apps',
      ]);
    };
    bLobby.onclick = instalar;
    bTopo.onclick = instalar;
    $('#btn-inst-ok').onclick = () => $('#ov-instalar').classList.remove('on');
    $('#ov-instalar').onclick = (ev) => { if (ev.target.id === 'ov-instalar') ev.currentTarget.classList.remove('on'); };
  }

  montarLogo();
  montarAvatares();
  letrasFundo();
  ligarControles();
  montarTeclado();
  montarControlesJogo();
  ligarInstalacao();
  // links de volta ao menu mantêm o ?srv= dos testes
  const voltar = '../' + (params.get('srv') ? '?srv=' + encodeURIComponent(SERVIDOR) : '');
  $('#btn-menu').href = voltar; $('#lnk-menu').href = voltar;
  esperar('Aguardando a rodada…');
  requestAnimationFrame(loopTimer);
  // Já jogou antes neste aparelho: entra direto, sem passar pela tela inicial
  if ($('#in-nome').value && (ler(CHAVE_AUTO) === '1' || params.get('entrar') === '1')) {
    E.nome = $('#in-nome').value.trim().slice(0, 16);
    E.querEntrar = true;
    $('#btn-entrar').disabled = true;
    conectar();
    status(`🔄 Voltando ao jogo como ${E.nome}…`, 'ok');
  } else if (!$('#in-nome').value) $('#in-nome').focus();
})();
