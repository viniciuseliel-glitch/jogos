// Rumo ao Topo ao Vivo — quiz: todos respondem a mesma pergunta e sobem a escada até 1 milhão
(() => {
  const $ = (s) => document.querySelector(s);
  const params = new URLSearchParams(location.search);
  const SERVIDOR = params.get('srv') || PS_CONFIG.servidor;
  const AVATARES = ['🦊', '🐼', '🐸', '🦁', '🐯', '🐵', '🦄', '🐙', '🐧', '🐨', '🐰', '🦉', '🐢', '🦖', '🐳', '🦜', '🐝', '🦋', '👽', '🤖', '👻', '🎃', '🐶', '🐱'];
  const REACOES = ['😂', '🔥', '👏', '😱', '🤔', '💀', '😍', '🙈'];

  const guardar = (k, v) => { try { localStorage.setItem(k, v); } catch {} };
  const ler = (k) => { try { return localStorage.getItem(k); } catch { return null; } };
  const perfil = params.get('perfil') || ''; // ?perfil=2 permite 2 jogadores no mesmo navegador (testes)
  const CHAVE_TOKEN = 'rt_token' + perfil;
  const CHAVE_AUTO = 'rt_auto' + perfil;
  let token = ler(CHAVE_TOKEN);
  if (!token) { token = (crypto.randomUUID ? crypto.randomUUID() : String(Math.random()).slice(2) + Date.now()); guardar(CHAVE_TOKEN, token); }
  const norm = (s) => String(s).normalize('NFD').replace(/[̀-ͯ]/g, '').toUpperCase().replace(/[^A-Z]/g, '');

  // ---------------- estado ----------------
  const E = {
    eu: null, nome: '', avatar: ler('jv_avatar') || ler('rt_avatar') || ler('pc_avatar') || ler('mp_avatar') || ler('cl_avatar') || ler('cp_avatar') || ler('ps_avatar') || AVATARES[(Math.random() * AVATARES.length) | 0],
    jogadores: [], mapa: new Map(), conectado: false, emJogo: false, escada: [], seguros: [],
    q: null, meu: null, resp: null, cortadas: [], revelado: false, fimTs: 0, totalMs: 1, ultimoSeg: -1, contagem: null,
  };

  // ---------------- tela de entrada ----------------
  function montarLogo() {
    let k = 0;
    document.querySelectorAll('.logo-linha').forEach((el) => {
      [...el.dataset.palavra].forEach((ch) => {
        if (ch === ' ') { const e = document.createElement('span'); e.style.width = '10px'; el.appendChild(e); return; }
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
        E.avatar = a; guardar('rt_avatar', a); guardar('jv_avatar', a);
        box.querySelectorAll('button').forEach((x) => x.setAttribute('aria-checked', x === b));
        Som.iniciar(); Som.tocar('pop');
        const r = b.getBoundingClientRect(); FX.brilhos(r.left + r.width / 2, r.top + r.height / 2, 10);
      };
      box.appendChild(b);
    });
  }

  function letrasFundo() {
    const box = $('#letras-fundo');
    const L = ['?', '!', 'A', 'B', 'C', 'D', '$', '💰', '🪜'];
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
      case 'partida': return novaPartida(m);
      case 'pergunta': return mostrarPergunta(m);
      case 'trocada': toast('🔄 Pergunta trocada! Essa é só sua.', 'bom'); return mostrarPergunta(m.pergunta, false, true);
      case 'travou': return travou(m);
      case 'respondidos': E.contagem = m; return renderSituacao();
      case 'cortadas': return cortadas(m);
      case 'plateia': return plateia(m);
      case 'parou': return parou(m);
      case 'revela': return revela(m);
      case 'fim': return fimPartida(m);
      case 'reacao': return reacaoVoa(m.id, m.e);
      case 'sistema':
        if (m.tipo === 'entrou') { Som.tocar('pop'); toast(m.texto); }
        else if (m.tipo === 'parou') toast(m.texto);
        else Som.tocar('sair');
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
    setTimeout(() => window.VozSala?.conectou(), 0);
    E.eu = m.voce; E.escada = m.config.escada; E.seguros = m.config.seguros;
    $('#ov-recon').classList.remove('on');
    clearTimeout(E.reconAvisoT); E.tentativasRecon = 0;
    const primeira = !E.emJogo;
    E.emJogo = true; E.querEntrar = false;
    guardar(CHAVE_AUTO, '1'); // da próxima vez que abrir a página, volta sozinho
    guardar('rt_avatar', E.avatar);
    if (primeira) {
      $('#tela-entrada').classList.remove('ativa');
      $('#tela-jogo').classList.add('ativa');
      Som.tocar('entrar');
    } else toast('✅ Reconectado!');
    montarEscada();
    atualizarJogadores(m.jogadores);
    const st = m.estado;
    if (st.fase === 'pergunta' && st.pergunta) mostrarPergunta(st.pergunta, true);
    else if (st.fase === 'inicio') { esperar('A partida já vai começar…'); contagem(st.resta); }
    else if (st.fase === 'revela') { if (st.eu) E.meu = st.eu; esperar('Revelando a resposta… a próxima pergunta já vem!'); }
    else if (st.fase === 'fim') esperar('Partida acabando… a próxima já vem!');
    else esperar('Preparando a partida…');
  }

  // ---------------- jogadores ----------------
  const fmt = (v) => (v >= 1000000 ? `${String(v / 1000000).replace('.', ',')} milhão` : v >= 1000 ? `${String(v / 1000).replace('.', ',')} mil` : String(v || 0));
  const STATUS = { jogando: '🪜 subindo', venceu: '🏆 chegou ao topo', parou: '🛑 parou', caiu: '💥 caiu', plateia: '👀 plateia' };

  function atualizarJogadores(lista) {
    E.jogadores = lista;
    E.mapa = new Map(lista.map((p) => [p.id, p]));
    $('#lbl-online').textContent = lista.filter((p) => p.online).length;
    const subindo = lista.filter((p) => p.status === 'jogando' && p.online).length;
    $('#jog-info').textContent = subindo ? `${subindo} subindo` : '';
    const ol = $('#ranking');
    const antes = new Map([...ol.children].map((li) => [li.dataset.id, li.getBoundingClientRect().top]));
    ol.textContent = '';
    lista.filter((p) => p.online).forEach((p) => {
      const li = document.createElement('li');
      li.dataset.id = p.id; li.className = p.status;
      li.style.setProperty('--cor', p.cor);
      if (p.id === E.eu) li.classList.add('eu');
      li.innerHTML = `<span class="av"></span><span class="nome"><b></b><small></small></span><span class="pts"></span>`;
      li.querySelector('.av').textContent = p.avatar;
      li.querySelector('.nome b').textContent = p.nome + (p.id === E.eu ? ' (você)' : '');
      const sm = li.querySelector('.nome small');
      sm.textContent = p.status === 'jogando' ? `🪜 degrau ${p.subiu}` : STATUS[p.status];
      if (p.respondeu) { const ok = document.createElement('span'); ok.className = 'st-ok'; ok.textContent = '✓ respondeu'; sm.appendChild(ok); }
      li.querySelector('.pts').textContent = p.status === 'plateia' ? (p.melhor ? fmt(p.melhor) : '') : fmt(p.premio);
      ol.appendChild(li);
    });
    [...ol.children].forEach((li) => {
      const a = antes.get(li.dataset.id);
      if (a == null) { li.animate([{ opacity: 0, transform: 'translateX(30px)' }, { opacity: 1, transform: 'none' }], { duration: 400, easing: 'cubic-bezier(.2,1.4,.4,1)' }); return; }
      const d = a - li.getBoundingClientRect().top;
      if (Math.abs(d) > 2) li.animate([{ transform: `translateY(${d}px)` }, { transform: 'none' }], { duration: 600, easing: 'cubic-bezier(.2,1.2,.4,1)' });
    });
  }

  // ---------------- escada ----------------
  function montarEscada() {
    const ol = $('#escada'); ol.textContent = '';
    for (let n = E.escada.length; n >= 1; n--) {
      const li = document.createElement('li'); li.dataset.n = n;
      if (E.seguros.includes(n)) li.classList.add('seguro');
      if (n === E.escada.length) li.classList.add('topo');
      li.innerHTML = `<span class="n">${n}</span><span class="v">${fmt(E.escada[n - 1])}</span>`;
      ol.appendChild(li);
    }
    renderEscada();
  }

  function renderEscada() {
    const subiu = E.meu?.subiu || 0;
    const atual = E.q && E.meu?.status === 'jogando' ? E.q.n : 0;
    document.querySelectorAll('#escada li').forEach((li) => {
      const n = Number(li.dataset.n);
      li.classList.toggle('feito', n <= subiu);
      li.classList.toggle('atual', n === atual);
    });
    $('#escada-info').textContent = E.meu?.status === 'jogando' ? `degrau ${subiu}/15` : '';
    $('#lbl-premio').textContent = fmt(E.meu?.premio || 0);
  }

  // ---------------- partida ----------------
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
    E.q = null;
    $('#lbl-num').textContent = 'Aguarde';
    $('#lbl-seguro').textContent = '';
    $('#lbl-propria').hidden = true;
    $('#txt-pergunta').textContent = txt;
    $('#opcoes').textContent = '';
    $('#lbl-valendo').textContent = '—';
    $('#tempo').textContent = '--';
    $('#barra-tempo').style.width = '0%';
    renderAjudas(); renderSituacao(); renderEscada();
  }

  function novaPartida(m) {
    E.meu = { status: 'jogando', subiu: 0, premio: 0, ajudas: { corta: true, plateia: true, troca: true } };
    $('#ov-fim').classList.remove('on');
    toast(`🪜 Partida ${m.n}: rumo ao topo!`, 'bom');
  }

  const souJogador = () => E.meu?.status === 'jogando';
  const LETRAS = ['A', 'B', 'C', 'D'];

  function mostrarPergunta(m, retomando, trocada) {
    E.q = m; E.revelado = false;
    E.fimTs = Date.now() + m.resta; E.totalMs = m.total; E.ultimoSeg = -1;
    E.resp = m.resp ?? null; E.cortadas = m.cortadas || []; E.meu = m.eu || E.meu;
    E.contagem = { responderam: m.responderam, subindo: m.subindo };
    $('#ov-fim').classList.remove('on'); $('#ov-acerto').classList.remove('on'); $('#ov-contagem').classList.remove('on');
    $('#lbl-num').textContent = `Pergunta ${m.n} de 15`;
    $('#lbl-seguro').textContent = souJogador() && m.seguro ? `🛡 garantido ${fmt(m.seguro)}` : '';
    $('#lbl-propria').hidden = !m.propria;
    $('#txt-pergunta').textContent = m.q;
    $('#lbl-valendo').textContent = fmt(m.valor);
    $('#lbl-parar').textContent = fmt(m.parar);
    const c = $('#cartao-q'); c.classList.remove('nova'); void c.offsetWidth; c.classList.add('nova');
    const box = $('#opcoes'); box.textContent = '';
    m.ops.forEach((txt, i) => {
      const b = document.createElement('button'); b.type = 'button'; b.className = 'op'; b.dataset.i = i;
      b.innerHTML = '<i class="bar-pl"></i><b></b><span></span><em class="pct"></em>';
      b.querySelector('b').textContent = LETRAS[i];
      b.querySelector('span').textContent = txt;
      b.addEventListener('click', () => escolher(i));
      box.appendChild(b);
    });
    renderOpcoes(); renderAjudas(); renderSituacao(); renderEscada();
    if (!retomando) {
      Som.tocar(trocada ? 'pop' : 'rodada');
      if (!trocada && Voz.ligada) Voz.falar(`Pergunta ${m.n}, valendo ${fmt(m.valor)}. ${m.q} ${m.ops.map((o, i) => `${LETRAS[i]}: ${o}.`).join(' ')}`, { prioridade: true });
    }
  }

  function renderOpcoes() {
    document.querySelectorAll('.op').forEach((b) => {
      const i = Number(b.dataset.i);
      const cortada = E.cortadas.includes(i);
      b.classList.toggle('cortada', cortada);
      b.classList.toggle('escolhida', E.resp === i);
      b.classList.toggle('trava', E.resp === i && souJogador() && !E.revelado);
      b.disabled = E.revelado || cortada || (souJogador() && E.resp != null);
    });
  }

  function renderAjudas() {
    const pode = E.q && !E.revelado && souJogador() && E.resp == null;
    document.querySelectorAll('.ajuda').forEach((b) => {
      const a = b.dataset.a;
      const usada = a !== 'parar' && E.meu?.ajudas && !E.meu.ajudas[a];
      b.classList.toggle('usada', !!usada && souJogador());
      b.disabled = !pode || usada;
    });
    $('#ajudas').style.visibility = souJogador() || !E.q ? 'visible' : 'hidden';
  }

  function renderSituacao() {
    const s = $('#situacao');
    s.className = 'situacao';
    const c = E.contagem || {};
    const quantos = c.subindo ? ` · ${c.responderam}/${c.subindo} responderam` : '';
    if (!E.q) { s.textContent = ''; return; }
    if (E.revelado) return; // o texto do resultado fica até a próxima pergunta
    if (souJogador()) s.textContent = E.resp != null ? `🔒 Resposta travada!${quantos}` : `Escolha uma alternativa${quantos}`;
    else {
      s.classList.add('plateia');
      const st = E.meu?.status;
      const pre = st === 'parou' ? `🛑 Você parou com ${fmt(E.meu.premio)}. ` : st === 'caiu' ? `💥 Você caiu com ${fmt(E.meu.premio)}. ` : st === 'venceu' ? '🏆 Você chegou ao topo! ' : '👀 ';
      s.textContent = pre + (E.resp != null ? `Seu palpite: ${LETRAS[E.resp]}${quantos}` : `Na plateia: dê seu palpite!${quantos}`);
    }
  }

  function escolher(i) {
    Som.iniciar();
    if (!E.q || E.revelado || E.cortadas.includes(i)) return;
    if (souJogador() && E.resp != null) return;
    E.resp = i;
    enviar({ t: 'resposta', i });
    Som.tocar('clique');
    if (navigator.vibrate) try { navigator.vibrate(20); } catch {}
    renderOpcoes(); renderAjudas(); renderSituacao();
  }

  function travou(m) { E.resp = m.i; renderOpcoes(); renderAjudas(); renderSituacao(); }

  function pedirAjuda(tipo) {
    Som.iniciar();
    if (!E.q || E.revelado || !souJogador() || E.resp != null) return;
    if (tipo === 'parar' && !confirm(`Parar agora e levar ${fmt(E.q.parar)}?`)) return;
    enviar({ t: 'ajuda', tipo });
    if (tipo !== 'parar' && E.meu?.ajudas) E.meu.ajudas[tipo] = false;
    Som.tocar('clique');
    renderAjudas();
  }

  function cortadas(m) {
    E.cortadas = m.idx; E.meu = m.eu;
    Som.tocar('pop');
    m.idx.forEach((i) => { const b = document.querySelector(`.op[data-i="${i}"]`); if (b) { const r = b.getBoundingClientRect(); FX.brilhos(r.left + r.width / 2, r.top + r.height / 2, 8, '#ff4d6d'); } });
    renderOpcoes(); renderAjudas();
  }

  function plateia(m) {
    E.meu = m.eu;
    m.pct.forEach((p, i) => {
      const b = document.querySelector(`.op[data-i="${i}"]`); if (!b) return;
      b.querySelector('.bar-pl').style.width = p + '%';
      b.querySelector('.pct').textContent = p + '%';
    });
    toast(m.reais ? `👥 A plateia votou (${m.reais} ${m.reais === 1 ? 'pessoa' : 'pessoas'} de verdade + palpites da casa)` : '👥 A plateia da casa votou!');
    Som.tocar('outroAcertou');
    renderAjudas();
  }

  function parou(m) {
    E.meu = m.eu;
    carimbo('PAROU!', fmt(m.premio), 'Você leva esse prêmio. Agora é plateia!', false);
    Som.tocar('podio');
    renderOpcoes(); renderAjudas(); renderSituacao(); renderEscada();
  }

  function carimbo(txt, pts, detalhe, erro) {
    const ov = $('#ov-acerto');
    const c = $('#acerto-carimbo'); c.textContent = txt; c.classList.toggle('erro', !!erro);
    $('#acerto-pts').textContent = pts; $('#acerto-detalhe').textContent = detalhe;
    ov.classList.remove('on'); void ov.offsetWidth; ov.classList.add('on');
    clearTimeout(E.carimboT); E.carimboT = setTimeout(() => ov.classList.remove('on'), 2300);
  }

  function revela(m) {
    if (!E.q) return;
    E.revelado = true; E.resp = m.minha ?? E.resp;
    const eraJogador = m.subindo;
    E.meu = m.eu;
    document.querySelectorAll('.op').forEach((b) => {
      const i = Number(b.dataset.i);
      b.classList.remove('trava');
      b.classList.toggle('certa', i === m.certa);
      b.classList.toggle('errada', i === m.minha && i !== m.certa);
      b.classList.toggle('apagada', i !== m.certa && i !== m.minha);
    });
    renderOpcoes(); renderAjudas(); renderEscada();
    const s = $('#situacao');
    s.className = 'situacao';
    const resumo = `✅ ${m.acertaram} subiram · 💥 ${m.cairam} caíram`;
    if (eraJogador) {
      if (m.acertou) {
        const topo = m.eu.subiu === E.escada.length;
        carimbo(topo ? 'TOPO!' : 'CERTA!', fmt(m.eu.premio), topo ? 'Você chegou a 1 milhão! 🏆' : `Subiu para o degrau ${m.eu.subiu}`, false);
        Som.tocar(topo ? 'podio' : 'acerto');
        if (topo) { FX.fogos(8, 300); setTimeout(() => FX.chuva(200), 800); }
        else { const b = document.querySelector(`.op[data-i="${m.certa}"]`)?.getBoundingClientRect(); if (b) FX.confete(b.left + b.width / 2, b.top, 50, 8); }
        s.classList.add('vitoria'); s.textContent = `🎉 Certa! ${resumo}`;
      } else {
        carimbo('ERROU!', fmt(m.eu.premio), m.minha == null ? 'O tempo acabou!' : `Era: ${m.resposta}`, true);
        Som.tocar('erro');
        if (navigator.vibrate) try { navigator.vibrate([60, 40, 60]); } catch {}
        s.classList.add('fora'); s.textContent = `💥 Você caiu com ${fmt(m.eu.premio)} · ${resumo}`;
      }
    } else {
      s.classList.add('plateia');
      s.textContent = (m.minha == null ? `Resposta: ${LETRAS[m.certa]}. ` : m.acertou ? '👀 Seu palpite estava certo! ' : '👀 Seu palpite errou. ') + resumo;
      Som.tocar(m.acertou ? 'outroAcertou' : 'tarde');
    }
  }

  function fimPartida(m) {
    E.q = null;
    Som.tocar('fim');
    setTimeout(() => {
      $('#fim-rotulo').textContent = `Fim da partida ${m.n}`;
      const top = m.ranking[0];
      $('#fim-resumo').textContent = top && top.premio ? `${top.avatar} ${top.nome} chegou mais alto: ${fmt(top.premio)}!` : 'Ninguém levou prêmio desta vez 😅';
      const ul = $('#fim-lista'); ul.textContent = '';
      m.ranking.slice(0, 12).forEach((q, i) => {
        const li = document.createElement('li'); li.style.setProperty('--i', i); li.style.setProperty('--cor', q.cor);
        if (q.id === E.eu) li.classList.add('eu');
        const pos = document.createElement('span'); pos.className = 'pos-f'; pos.textContent = q.premio ? (['🥇', '🥈', '🥉'][i] || `${i + 1}º`) : `${i + 1}º`;
        const nome = document.createElement('span'); nome.className = 'nm'; nome.textContent = `${q.avatar} ${q.nome}`;
        const st = document.createElement('span'); st.className = 'st'; st.textContent = STATUS[q.status] || '';
        const p = document.createElement('span'); p.className = 'p'; p.textContent = fmt(q.premio);
        li.append(pos, nome, st, p); ul.appendChild(li);
      });
      $('#fim-recorde').textContent = m.recorde ? `🏆 Recorde da sala: ${m.recorde.avatar} ${m.recorde.nome} com ${fmt(m.recorde.premio)}` : '';
      $('#fim-prox').textContent = 'Nova partida em instantes…';
      $('#ov-fim').classList.add('on');
      barra($('#fim-barra'), m.proxima - 1200);
      if (top && top.id === E.eu && top.premio) { FX.confete(innerWidth / 2, innerHeight * 0.3, 90, 10); Som.tocar('podio'); }
    }, 1200);
    esperar('Fim da partida! A próxima já vem…');
  }

  // ---------------- gaveta da escada (celular) ----------------
  const celular = () => innerWidth <= 980;
  function abrirFolha(on) { document.body.classList.toggle('folha-aberta', on); }

  function montarControlesJogo() {
    document.querySelectorAll('.ajuda').forEach((b) => b.addEventListener('click', () => pedirAjuda(b.dataset.a)));
    $('#btn-pistas').addEventListener('click', () => { Som.iniciar(); Som.tocar('clique'); abrirFolha(true); });
    $('#btn-fechar-folha').addEventListener('click', () => abrirFolha(false));
    $('#folha-fundo').addEventListener('click', () => abrirFolha(false));
    addEventListener('resize', () => { if (!celular()) abrirFolha(false); });
    document.addEventListener('keydown', (ev) => {
      if (!$('#tela-jogo').classList.contains('ativa') || ev.ctrlKey || ev.metaKey || ev.altKey) return;
      const k = ev.key.toUpperCase();
      const i = LETRAS.indexOf(k) >= 0 ? LETRAS.indexOf(k) : ['1', '2', '3', '4'].indexOf(k);
      if (i >= 0) { ev.preventDefault(); escolher(i); }
    });
  }

  // ---------------- relógio ----------------
  function loopTimer() {
    requestAnimationFrame(loopTimer);
    if (!E.q || E.revelado) return;
    const resta = Math.max(0, E.fimTs - Date.now());
    const seg = Math.ceil(resta / 1000);
    if (seg !== E.ultimoSeg) {
      E.ultimoSeg = seg;
      $('#tempo').textContent = seg;
      $('#relogio').classList.toggle('urgente', seg <= 5);
      if (seg <= 5 && seg > 0 && (souJogador() ? E.resp == null : false)) Som.tocar('tique', seg <= 3);
    }
    $('#barra-tempo').style.width = (100 * resta / (E.totalMs || 1)).toFixed(2) + '%';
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

  function barra(el, ms) {
    el.style.transition = 'none'; el.style.width = '0%'; void el.offsetWidth;
    el.style.transition = `width ${Math.max(0, ms)}ms linear`; el.style.width = '100%';
  }

  // ---------------- controles ----------------
  function ligarControles() {
    $('#in-nome').value = ler('jv_nome') || ler('rt_nome') || ler('pc_nome') || ler('mp_nome') || ler('cl_nome') || ler('cp_nome') || ler('ps_nome') || '';
    $('#form-entrar').addEventListener('submit', (ev) => {
      ev.preventDefault();
      Som.iniciar();
      E.nome = $('#in-nome').value.trim().slice(0, 16);
      if (!E.nome) { $('#in-nome').focus(); return; }
      guardar('rt_nome', E.nome); guardar('jv_nome', E.nome);
      guardar('rt_avatar', E.avatar);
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
      if (navigator.share && matchMedia('(pointer: coarse)').matches) { try { await navigator.share({ title: 'Rumo ao Topo ao Vivo', text: 'Bora ver quem chega mais alto no quiz? 15 perguntas até 1 milhão!', url }); return; } catch {} }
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
      if (!confirm('Sair do jogo para trocar nome ou bichinho? Se estiver subindo a escada, você perde a vez nesta partida.')) return;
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
  montarControlesJogo();
  ligarInstalacao();
  // conversa de voz da sala (microfone e áudio de cada um)
  window.VozSala?.iniciar({ enviar, meuId: () => E.eu, jogador: (id) => E.mapa.get(id) });
  // links de volta ao menu mantêm o ?srv= dos testes
  const voltar = '../' + (params.get('srv') ? '?srv=' + encodeURIComponent(SERVIDOR) : '');
  $('#btn-menu').href = voltar; $('#lnk-menu').href = voltar;
  esperar('Conectando…');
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
