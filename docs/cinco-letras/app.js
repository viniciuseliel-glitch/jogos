// Cinco Letras ao Vivo — cliente do navegador
(() => {
  const $ = (s) => document.querySelector(s);
  const params = new URLSearchParams(location.search);
  const SERVIDOR = params.get('srv') || PS_CONFIG.servidor;
  const AVATARES = ['🦊', '🐼', '🐸', '🦁', '🐯', '🐵', '🦄', '🐙', '🐧', '🐨', '🐰', '🦉', '🐢', '🦖', '🐳', '🦜', '🐝', '🦋', '👽', '🤖', '👻', '🎃', '🐶', '🐱'];
  const REACOES = ['😂', '🔥', '👏', '😱', '🤔', '💀', '😍', '🙈'];

  const guardar = (k, v) => { try { localStorage.setItem(k, v); } catch {} };
  const ler = (k) => { try { return localStorage.getItem(k); } catch { return null; } };
  const perfil = params.get('perfil') || ''; // ?perfil=2 permite 2 jogadores no mesmo navegador (testes)
  const CHAVE_TOKEN = 'cl_token' + perfil;
  const CHAVE_AUTO = 'cl_auto' + perfil;
  let token = ler(CHAVE_TOKEN);
  if (!token) { token = (crypto.randomUUID ? crypto.randomUUID() : String(Math.random()).slice(2) + Date.now()); guardar(CHAVE_TOKEN, token); }
  const norm = (s) => String(s).normalize('NFD').replace(/[̀-ͯ]/g, '').toUpperCase().replace(/[^A-Z]/g, '');

  // ---------------- estado ----------------
  const E = {
    eu: null, nome: '', avatar: ler('jv_avatar') || ler('cl_avatar') || ler('cp_avatar') || ler('ps_avatar') || AVATARES[(Math.random() * AVATARES.length) | 0],
    jogadores: [], mapa: new Map(), rodada: null, fimTs: 0, ultimoSeg: -1, conectado: false, emJogo: false, rodadasPorPartida: 5,
    maxTent: 6, linhas: [], atual: '', acertou: 0, acabou: false,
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
        E.avatar = a; guardar('cl_avatar', a); guardar('jv_avatar', a);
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
      peer.on('disconnected', () => { if (!peer.destroyed) setTimeout(() => { try { peer.reconnect(); } catch {} }, 200); });
    } else if (peer.open) abrirConexao();
    else { abrindo = false; try { peer.reconnect(); } catch {} agendar(1000); }
  }

  function abrirConexao() {
    if (conn && conn.open) { abrindo = false; return; }
    conn = peer.connect(SERVIDOR, { serialization: 'raw', reliable: true });
    const c = conn;
    clearTimeout(timeoutCon);
    timeoutCon = setTimeout(() => { if (!c.open) { try { c.close(); } catch {} abrindo = false; falhou('O servidor não respondeu. Tentando de novo…'); } }, 8000);
    c.on('open', () => {
      clearTimeout(timeoutCon);
      abrindo = false;
      E.conectado = true;
      enviar({ t: 'entrar', jogo: PS_CONFIG.jogo, nome: E.nome, avatar: E.avatar, token });
      clearInterval(pingT);
      E.ultimoPong = Date.now();
      pingT = setInterval(() => {
        // servidor sumiu sem fechar o canal (ex.: reiniciou): derruba e reconecta
        if (Date.now() - E.ultimoPong > 5000) { conn = null; try { c.close(); } catch {} perdeu(); return; }
        enviar({ t: 'ping', c: Date.now() });
      }, 1500);
    });
    c.on('data', (d) => { if (c !== conn) return; let m; try { m = JSON.parse(d); } catch { return; } receber(m); });
    c.on('close', () => { if (c === conn) perdeu(); });
    // a rede do aparelho caiu ou trocou (wi-fi ↔ 4G): reage na hora, sem esperar o ping
    try { c.peerConnection?.addEventListener('iceconnectionstatechange', () => { const st = c.peerConnection.iceConnectionState; if ((st === 'failed' || st === 'closed') && c === conn) { conn = null; try { c.close(); } catch {} perdeu(); } }); } catch {}
    c.on('error', () => { if (c === conn) perdeu(); });
  }

  function erroPeer(err) {
    abrindo = false;
    if (err.type === 'peer-unavailable') falhou('😴 Servidor do jogo está offline. Tentando de novo…');
    else if (['network', 'server-error', 'socket-error', 'socket-closed', 'disconnected'].includes(err.type)) falhou('📡 Sem conexão com o PeerJS. Tentando de novo…');
    else if (err.type === 'browser-incompatible' || err.type === 'webrtc') falhou('Seu navegador não suporta WebRTC 😢', true);
    else falhou('Erro de conexão (' + err.type + '). Tentando de novo…');
  }

  const ESPERAS_RECON = [150, 600, 1200, 2000, 3000, 5000];
  function falhou(txt, definitivo) {
    E.conectado = false;
    if (E.emJogo) {
      $('#recon-txt').textContent = txt;
      // quedas rápidas se resolvem sem cobrir a tela; o aviso só aparece se passar de 1,5 s
      clearTimeout(E.reconAvisoT);
      if (definitivo) $('#ov-recon').classList.add('on');
      else E.reconAvisoT = setTimeout(() => { if (!E.conectado) $('#ov-recon').classList.add('on'); }, 1500);
    } else { status(txt, 'erro'); $('#btn-entrar').disabled = false; }
    if (!definitivo) agendar(ESPERAS_RECON[Math.min(E.tentativasRecon = (E.tentativasRecon || 0) + 1, ESPERAS_RECON.length) - 1]);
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
      case 'vozes': case 'vozCheia': return window.VozSala?.receber(m);
      case 'bemvindo': return bemvindo(m);
      case 'jogadores': return atualizarJogadores(m.jogadores);
      case 'inicio': return contagem(m.em);
      case 'rodada': return novaRodada(m);
      case 'resultado': return resultado(m);
      case 'invalida': return invalida(m);
      case 'progresso': return progresso(m);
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
        toast(`💤 Você está parado! Digite algo em ${Math.round(m.resta / 1000)}s ou será desconectado`, 'quase');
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
    setTimeout(() => window.VozSala?.conectou(), 0);
    E.eu = m.voce; E.rodadasPorPartida = m.config.rodadasPorPartida; E.maxTent = m.config.tentativas;
    $('#ov-recon').classList.remove('on');
    clearTimeout(E.reconAvisoT); E.tentativasRecon = 0;
    const primeira = !E.emJogo;
    E.emJogo = true; E.querEntrar = false;
    guardar(CHAVE_AUTO, '1'); // da próxima vez que abrir a página, volta sozinho
    guardar('cl_avatar', E.avatar);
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
      const ac = document.createElement('span'); ac.textContent = `✔ ${p.acertos} acerto${p.acertos === 1 ? '' : 's'}`; sm.appendChild(ac);
      if (p.acertou) { const f = document.createElement('span'); f.className = 'nesta'; f.textContent = `acertou em ${p.acertou}`; sm.appendChild(f); }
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
    $('.tabuleiro-wrap').classList.add('esperando');
  }

  function montarTabuleiro() {
    const tab = $('#tabuleiro'); tab.textContent = '';
    for (let l = 0; l < E.maxTent; l++) {
      const row = document.createElement('div'); row.className = 'linha';
      for (let i = 0; i < 5; i++) {
        const t = document.createElement('div'); t.className = 'peca'; t.style.setProperty('--i', i);
        t.innerHTML = '<span class="frente"></span><span class="verso"></span>';
        row.appendChild(t);
      }
      tab.appendChild(row);
    }
  }
  const linhaEl = (l) => $('#tabuleiro').children[l];

  function novaRodada(m, retomando) {
    E.rodada = m;
    E.fimTs = Date.now() + m.resta;
    E.ultimoSeg = -1;
    E.encerrada = false;
    E.esperandoResp = false;
    E.linhas = (m.minhas || []).map((x) => ({ palpite: x.palpite, cores: x.cores }));
    E.atual = '';
    E.acertou = m.acertou; E.acabou = m.acabou;
    $('#ov-fim').classList.remove('on'); $('#ov-podio').classList.remove('on'); $('#ov-contagem').classList.remove('on');
    $('.tabuleiro-wrap').classList.remove('esperando');
    $('#lbl-rodada').textContent = `${m.daPartida}/${E.rodadasPorPartida}`;
    $('#chip-dica').hidden = !m.dica;
    if (m.dica) $('#txt-dica').textContent = `Tema: ${m.dica.categoria}`;
    aviso('');
    montarTabuleiro();
    E.linhas.forEach((x, l) => pintarLinha(l, x.palpite, x.cores, false));
    if (!retomando) { const tab = $('#tabuleiro'); tab.classList.remove('entra'); void tab.offsetWidth; tab.classList.add('entra'); }
    renderTeclado();
    desenharAtual();
    atualizarTentativa();
    renderOutros();
    if (E.acertou) aviso(`🎉 Você acertou em ${E.acertou}! Espere os outros…`, 'bom');
    else if (E.acabou) aviso('Suas tentativas acabaram. A palavra aparece no fim da rodada.');
    if (!retomando) { Som.tocar('rodada'); toast(`🔤 Rodada ${m.daPartida}: nova palavra secreta!`, 'bom'); }
  }

  function atualizarTentativa() {
    $('#tent-n').textContent = Math.min(E.linhas.length + (E.acabou ? 0 : 1), E.maxTent);
    $('#tent-max').textContent = E.maxTent;
  }

  function aviso(txt, tipo = '') {
    const a = $('#aviso-linha');
    a.className = 'aviso-linha ' + tipo;
    if (txt) { a.textContent = txt; a.classList.remove('pisca'); void a.offsetWidth; a.classList.add('pisca'); }
    else a.innerHTML = '&nbsp;';
  }

  // letras que a pessoa está digitando na linha atual
  function desenharAtual() {
    const l = E.linhas.length;
    if (!E.rodada || E.acabou || l >= E.maxTent) return;
    const row = linhaEl(l);
    [...row.children].forEach((t, i) => {
      const ch = E.atual[i] || '';
      const f = t.querySelector('.frente');
      if (f.textContent !== ch) { f.textContent = ch; t.classList.toggle('cheia', !!ch); if (ch) { t.classList.remove('pop'); void t.offsetWidth; t.classList.add('pop'); } }
    });
    document.querySelectorAll('.linha.atual').forEach((r) => r.classList.remove('atual'));
    row.classList.add('atual');
  }

  function pintarLinha(l, palpite, cores, animar = true) {
    const row = linhaEl(l);
    row.classList.remove('atual');
    [...row.children].forEach((t, i) => {
      t.querySelector('.frente').textContent = palpite[i];
      const v = t.querySelector('.verso'); v.textContent = palpite[i];
      t.classList.add('cheia');
      t.dataset.cor = cores[i];
      if (animar) { t.classList.remove('vira'); void t.offsetWidth; t.classList.add('vira'); }
      else t.classList.add('virada');
    });
  }

  // ---------------- teclado ----------------
  const TECLAS = ['QWERTYUIOP', 'ASDFGHJKL', '⌫ZXCVBNM↵'];
  function montarTeclado() {
    const box = $('#teclado');
    TECLAS.forEach((linha) => {
      const r = document.createElement('div'); r.className = 'tec-linha';
      [...linha].forEach((k) => {
        const b = document.createElement('button'); b.type = 'button'; b.className = 'tecla'; b.dataset.k = k;
        if (k === '⌫') { b.classList.add('larga'); b.setAttribute('aria-label', 'Apagar'); b.textContent = '⌫'; }
        else if (k === '↵') { b.classList.add('larga', 'enter'); b.setAttribute('aria-label', 'Enviar'); b.textContent = 'ENTER'; }
        else b.textContent = k;
        b.addEventListener('pointerdown', (ev) => { ev.preventDefault(); tecla(k); });
        r.appendChild(b);
      });
      box.appendChild(r);
    });
    document.addEventListener('keydown', (ev) => {
      if (!$('#tela-jogo').classList.contains('ativa') || ev.ctrlKey || ev.metaKey || ev.altKey) return;
      if (ev.key === 'Backspace') { ev.preventDefault(); tecla('⌫'); }
      else if (ev.key === 'Enter') { ev.preventDefault(); tecla('↵'); }
      else { const k = norm(ev.key); if (k.length === 1 && ev.key.length === 1) tecla(k); }
    });
  }

  // cor de cada letra no teclado: verde ganha de amarelo, que ganha de cinza
  function renderTeclado() {
    const melhor = {};
    const peso = { C: 3, L: 2, A: 1 };
    E.linhas.forEach(({ palpite, cores }) => [...palpite].forEach((ch, i) => { if (!melhor[ch] || peso[cores[i]] > peso[melhor[ch]]) melhor[ch] = cores[i]; }));
    document.querySelectorAll('.tecla').forEach((b) => { const c = melhor[b.dataset.k]; if (c) b.dataset.cor = c; else delete b.dataset.cor; });
  }

  function tecla(k) {
    Som.iniciar();
    if (!E.rodada || E.encerrada || E.acabou || E.esperandoResp || !E.fimTs) return;
    if (k === '⌫') { if (E.atual) { E.atual = E.atual.slice(0, -1); desenharAtual(); Som.tocar('clique'); } return; }
    if (k === '↵') return enviarPalpite();
    if (!/^[A-Z]$/.test(k) || E.atual.length >= 5) return;
    E.atual += k; desenharAtual();
    Som.tocar('letra', E.atual.length * 2);
    avisarAtivo();
  }

  function avisarAtivo() {
    const agora = Date.now();
    if (agora - (E.ultimoAtivo || 0) > 20000) { E.ultimoAtivo = agora; enviar({ t: 'ativo' }); }
  }

  function tremerLinha() {
    const row = linhaEl(E.linhas.length);
    if (!row) return;
    row.classList.remove('treme'); void row.offsetWidth; row.classList.add('treme');
    Som.tocar('erro');
    if (navigator.vibrate) try { navigator.vibrate(30); } catch {}
  }

  function enviarPalpite() {
    if (E.atual.length < 5) { aviso('Faltam letras: a palavra tem 5'); return tremerLinha(); }
    if (E.linhas.some((x) => x.palpite === E.atual)) { aviso('Você já tentou essa'); return tremerLinha(); }
    E.esperandoResp = true;
    E.ultimoAtivo = Date.now();
    enviar({ t: 'chute', palavra: E.atual });
    clearTimeout(E.travaT);
    E.travaT = setTimeout(() => { E.esperandoResp = false; }, 4000); // se a resposta não vier, libera de novo
  }

  function invalida(m) {
    E.esperandoResp = false;
    aviso(m.motivo);
    tremerLinha();
  }

  function resultado(m) {
    E.esperandoResp = false; clearTimeout(E.travaT);
    const l = E.linhas.length;
    E.linhas.push({ palpite: m.palpite, cores: m.cores });
    E.atual = '';
    E.acabou = m.acabou;
    pintarLinha(l, m.palpite, m.cores, true);
    // o som de cada peça virando
    [...m.cores].forEach((c, i) => setTimeout(() => Som.tocar(c === 'C' ? 'letra' : 'clique', c === 'C' ? 12 : 0), 250 * i + 150));
    const depois = 250 * 5 + 250;
    setTimeout(() => {
      renderTeclado();
      atualizarTentativa();
      if (m.acertou) {
        E.acertou = m.tentativa;
        const row = linhaEl(l); row.classList.add('vitoria');
        const r = row.getBoundingClientRect();
        FX.explosao(r.left + r.width / 2, r.top + r.height / 2, '#3ff28d', 80);
        carimbo(['GENIAL!', 'INCRÍVEL!', 'ÓTIMO!', 'BOA!', 'UFA!', 'NO LIMITE!'][m.tentativa - 1] || 'ACERTOU!', `+${m.pts}`, m.detalhe);
        Voz.falar(`Acertou em ${m.tentativa}!`, { prioridade: true });
        aviso(`🎉 Você acertou em ${m.tentativa}! Espere os outros…`, 'bom');
        if (m.detalhe && m.detalhe.posicao === 1) setTimeout(() => toast('🥇 Você foi o primeiro a acertar!', 'bom'), 1200);
      } else if (m.acabou) {
        aviso('Suas tentativas acabaram. A palavra aparece no fim da rodada.');
        Som.tocar('fimSemAcerto');
      } else {
        desenharAtual();
        const verdes = [...m.cores].filter((c) => c === 'C').length;
        if (verdes === 4) { aviso('🔥 Quase! Falta só uma letra', 'quase'); Som.tocar('quase'); }
        else aviso('');
      }
      if (m.dica) mostrarDica(m.dica);
    }, depois);
  }

  function mostrarDica(d) {
    $('#txt-dica').textContent = `Tema: ${d.categoria}`;
    const c = $('#chip-dica'); c.hidden = false; c.classList.remove('novo'); void c.offsetWidth; c.classList.add('novo');
    Som.tocar('dica');
    toast(`💡 Dica: a palavra é do tema ${d.categoria}`);
  }

  function carimbo(txt, pts, det) {
    const ov = $('#ov-acerto');
    $('#acerto-carimbo').textContent = txt; $('#acerto-pts').textContent = pts;
    const d = $('#acerto-detalhe'); d.textContent = '';
    if (det) {
      [[`${E.linhas.length}ª tentativa`, det.base], ['ordem', det.ordem], ['rapidez', det.tempo]].forEach(([n, v]) => {
        if (!v) return; const s = document.createElement('span'); s.textContent = `${n} +${v}`; d.appendChild(s);
      });
    }
    ov.classList.remove('on'); void ov.offsetWidth; ov.classList.add('on');
    FX.flash(); FX.confete(innerWidth / 2, innerHeight * 0.55, 140, 11);
    Som.tocar('acerto');
    if (navigator.vibrate) try { navigator.vibrate([40, 60, 80]); } catch {}
    setTimeout(() => ov.classList.remove('on'), 2000);
  }

  // ---------------- progresso dos outros (só as cores, nunca as letras) ----------------
  function renderOutros() {
    const box = $('#outros'); box.textContent = '';
    const outros = E.jogadores.filter((p) => p.id !== E.eu && p.online);
    box.classList.toggle('vazio', !outros.length);
    if (!outros.length) { box.innerHTML = '<p class="sozinho">Chame os amigos pelo 🔗 para jogar junto!</p>'; return; }
    outros.forEach((p) => box.appendChild(miniTabuleiro(p)));
  }

  function miniTabuleiro(p) {
    const el = document.createElement('div'); el.className = 'mini'; el.dataset.id = p.id;
    el.style.setProperty('--cor', p.cor);
    if (p.acertou) el.classList.add('ok'); else if (p.acabou) el.classList.add('falhou');
    const g = document.createElement('div'); g.className = 'mini-grade';
    for (let l = 0; l < E.maxTent; l++) for (let i = 0; i < 5; i++) {
      const q = document.createElement('i'); const c = (p.cores || [])[l]; if (c) q.dataset.cor = c[i]; g.appendChild(q);
    }
    const n = document.createElement('span'); n.className = 'mini-nome'; n.textContent = `${p.avatar} ${p.nome}`;
    const s = document.createElement('span'); s.className = 'mini-st'; s.textContent = p.acertou ? `✓ em ${p.acertou}` : p.acabou ? '✗' : `${(p.cores || []).length}/${E.maxTent}`;
    el.append(g, n, s);
    return el;
  }

  function progresso(m) {
    const p = E.mapa.get(m.id);
    if (!p) return;
    p.cores = [...(p.cores || []), m.cores]; p.acertou = m.acertou; p.acabou = m.acabou;
    const velho = document.querySelector(`.mini[data-id="${CSS.escape(m.id)}"]`);
    const novo = miniTabuleiro(p);
    if (velho) velho.replaceWith(novo); else renderOutros();
    novo.classList.add('mexeu');
    if (m.acertou) {
      Som.tocar('outroAcertou');
      toast(`${p.avatar} ${p.nome} acertou em ${m.acertou}! +${m.pts}`, 'bom');
      const r = novo.getBoundingClientRect(); FX.brilhos(r.left + r.width / 2, r.top + r.height / 2, 14, '#3ff28d');
    } else Som.tocar('chuteOutro');
  }

  function fimRodada(m) {
    E.encerrada = true; E.fimTs = 0;
    $('#tempo').textContent = '0:00';
    $('#barra-tempo').style.width = '0%';
    $('#relogio').classList.remove('urgente');
    const eu = m.placar.find((q) => q.id === E.eu);
    Som.tocar(eu && eu.acertou ? 'fim' : 'fimSemAcerto');
    setTimeout(() => {
      const pf = $('#fim-palavra'); pf.textContent = '';
      [...m.palavra].forEach((ch, i) => { const s = document.createElement('span'); s.textContent = ch; s.style.setProperty('--i', i); pf.appendChild(s); });
      $('#fim-rotulo').textContent = `Rodada ${m.daPartida}/${E.rodadasPorPartida} · a palavra era`;
      $('#fim-cat').textContent = `Tema: ${m.categoria}`;
      const ul = $('#fim-lista'); ul.textContent = '';
      if (!m.placar.length) { const li = document.createElement('li'); li.className = 'ninguem'; li.textContent = 'Ninguém tentou nesta rodada 😴'; ul.appendChild(li); }
      m.placar.forEach((q, i) => {
        const li = document.createElement('li'); li.style.setProperty('--i', i); li.style.setProperty('--cor', q.cor);
        if (q.id === E.eu) li.classList.add('eu');
        const nome = document.createElement('span'); nome.className = 'nm'; nome.textContent = `${q.avatar} ${q.nome}`;
        const cs = document.createElement('span'); cs.className = 'mini-cores';
        q.cores.forEach((c) => { const r = document.createElement('span'); [...c].forEach((x) => { const b = document.createElement('i'); b.dataset.cor = x; r.appendChild(b); }); cs.appendChild(r); });
        const res = document.createElement('span'); res.className = 'tempo'; res.textContent = q.acertou ? `em ${q.acertou}` : '✗';
        const p = document.createElement('span'); p.className = 'p'; p.textContent = q.pts ? `+${q.pts}` : '0';
        li.append(nome, cs, res, p); ul.appendChild(li);
      });
      const acertaram = m.placar.filter((q) => q.acertou).length;
      $('#fim-nao').textContent = !m.placar.length ? '' : acertaram === 0 ? '😱 Ninguém acertou essa!' : `${acertaram} de ${m.placar.length} acertaram`;
      $('#fim-prox').textContent = m.podio ? '🏆 Pódio da partida a seguir…' : 'Próxima rodada em instantes…';
      $('#ov-fim').classList.add('on');
      barra($('#fim-barra'), m.proxima - 900);
      if (m.placar[0] && m.placar[0].id === E.eu && m.placar[0].pts) FX.confete(innerWidth / 2, innerHeight * 0.3, 90, 10);
    }, 900);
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
        const s = document.createElement('div'); s.className = 's'; s.textContent = `${p.pontos} pts · ${p.acertos} ✔`;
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
      $('#relogio').classList.toggle('urgente', seg <= 15);
      if (seg <= 10 && seg > 0 && !E.acabou) Som.tocar('tique', seg <= 5);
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
    $('#in-nome').value = ler('jv_nome') || ler('cl_nome') || ler('cp_nome') || ler('ps_nome') || '';
    $('#form-entrar').addEventListener('submit', (ev) => {
      ev.preventDefault();
      Som.iniciar();
      E.nome = $('#in-nome').value.trim().slice(0, 16);
      if (!E.nome) { $('#in-nome').focus(); return; }
      guardar('cl_nome', E.nome); guardar('jv_nome', E.nome);
      guardar('cl_avatar', E.avatar);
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
      if (navigator.share && matchMedia('(pointer: coarse)').matches) { try { await navigator.share({ title: 'Cinco Letras ao Vivo', text: 'Bora descobrir a palavra de 5 letras comigo!', url }); return; } catch {} }
      try { await navigator.clipboard.writeText(url); toast('🔗 Link do jogo copiado! Mande para os amigos.'); }
      catch { prompt('Copie o link do jogo:', url); }
    };

    // voltou para a aba/app: confere se a conexão ainda vive e reconecta sozinho se não
    const aoVoltar = () => {
      if (document.hidden || !E.emJogo || E.saindo) return;
      if (!E.conectado) { clearTimeout(tentativa); abrindo = false; E.tentativasRecon = 0; conectar(); return; }
      const t = Date.now();
      const derruba = () => { if (conn) { const c = conn; conn = null; try { c.close(); } catch {} } E.tentativasRecon = 0; perdeu(); };
      if (t - E.ultimoPong > 5000) return derruba();
      enviar({ t: 'ping', c: t });
      setTimeout(() => { if (E.ultimoPong < t && E.conectado) derruba(); }, 2000);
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
  montarTabuleiro();
  ligarInstalacao();
  // conversa de voz da sala (microfone e áudio de cada um)
  window.VozSala?.iniciar({ enviar, meuId: () => E.eu, jogador: (id) => E.mapa.get(id) });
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
