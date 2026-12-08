// Caça-Palavras ao Vivo — cliente do navegador
(() => {
  const $ = (s) => document.querySelector(s);
  const params = new URLSearchParams(location.search);
  const SERVIDOR = params.get('srv') || PS_CONFIG.servidor;
  const AVATARES = ['🦊', '🐼', '🐸', '🦁', '🐯', '🐵', '🦄', '🐙', '🐧', '🐨', '🐰', '🦉', '🐢', '🦖', '🐳', '🦜', '🐝', '🦋', '👽', '🤖', '👻', '🎃', '🐶', '🐱'];
  const REACOES = ['😂', '🔥', '👏', '😱', '🤔', '💀', '😍', '🙈'];
  const T = 12; // grade 12x12

  const guardar = (k, v) => { try { localStorage.setItem(k, v); } catch {} };
  const ler = (k) => { try { return localStorage.getItem(k); } catch { return null; } };
  const perfil = params.get('perfil') || ''; // ?perfil=2 permite 2 jogadores no mesmo navegador (testes)
  const CHAVE_TOKEN = 'cp_token' + perfil;
  const CHAVE_AUTO = 'cp_auto' + perfil;
  let token = ler(CHAVE_TOKEN);
  if (!token) { token = (crypto.randomUUID ? crypto.randomUUID() : String(Math.random()).slice(2) + Date.now()); guardar(CHAVE_TOKEN, token); }
  const norm = (s) => String(s).normalize('NFD').replace(/[̀-ͯ]/g, '').toUpperCase().replace(/[^A-Z]/g, '');

  // ---------------- estado ----------------
  const E = {
    eu: null, nome: '', avatar: ler('jv_avatar') || ler('cp_avatar') || ler('ps_avatar') || AVATARES[(Math.random() * AVATARES.length) | 0],
    jogadores: [], mapa: new Map(), rodada: null, fimTs: 0, ultimoSeg: -1, conectado: false, emJogo: false, rodadasPorPartida: 5,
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
        E.avatar = a; guardar('cp_avatar', a); guardar('jv_avatar', a);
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
      case 'achou': return achou(m);
      case 'errou': return errou(m.a, m.b);
      case 'tarde': return tarde(m);
      case 'dica': return dica(m);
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
        toast(`💤 Você está parado! Marque algo em ${Math.round(m.resta / 1000)}s ou será desconectado`, 'quase');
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
    E.eu = m.voce; E.rodadasPorPartida = m.config.rodadasPorPartida;
    $('#ov-recon').classList.remove('on');
    clearTimeout(E.reconAvisoT); E.tentativasRecon = 0;
    const primeira = !E.emJogo;
    E.emJogo = true; E.querEntrar = false;
    guardar(CHAVE_AUTO, '1'); // da próxima vez que abrir a página, volta sozinho
    guardar('cp_avatar', E.avatar);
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
      const ac = document.createElement('span'); ac.textContent = `🔎 ${p.achadas} palavra${p.achadas === 1 ? '' : 's'}`; sm.appendChild(ac);
      if (p.naRodada) { const f = document.createElement('span'); f.className = 'nesta'; f.textContent = `+${p.naRodada} agora`; sm.appendChild(f); }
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

  const corDe = (id) => E.mapa.get(id)?.cor || '#ffffff';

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
    $('#grade-espera p').textContent = txt;
    $('#grade-wrap').classList.add('esperando');
  }

  function novaRodada(m, retomando) {
    E.rodada = m;
    E.fimTs = Date.now() + m.resta;
    E.ultimoSeg = -1;
    E.encerrada = false;
    ancora = null; pendente = null;
    $('#ov-fim').classList.remove('on'); $('#ov-podio').classList.remove('on'); $('#ov-contagem').classList.remove('on');
    $('#grade-wrap').classList.remove('esperando', 'encerrada');
    $('#lbl-rodada').textContent = `${m.daPartida}/${E.rodadasPorPartida}`;
    $('#cat-emoji').textContent = m.emoji; $('#cat-nome').textContent = m.categoria;
    const chip = $('#chip-cat'); chip.classList.remove('novo'); void chip.offsetWidth; chip.classList.add('novo');
    $('#selecao').innerHTML = '&nbsp;';
    $('#contador').classList.remove('quase');

    const g = $('#grade'); g.textContent = '';
    m.grade.forEach((linha, r) => [...linha].forEach((ch, c) => {
      const d = document.createElement('div');
      d.className = 'casa'; d.textContent = ch; d.dataset.r = r; d.dataset.c = c;
      d.style.setProperty('--d', (r + c) * 18 + 'ms');
      g.appendChild(d);
    }));
    if (!retomando) { g.classList.remove('cai'); void g.offsetWidth; g.classList.add('cai'); }

    const svg = $('#tracos'); svg.setAttribute('viewBox', `0 0 ${T} ${T}`); svg.textContent = '';
    const lista = $('#lista-palavras'); lista.textContent = '';
    m.palavras.forEach((w) => {
      const li = document.createElement('li'); li.dataset.i = w.i;
      li.innerHTML = '<span class="txt"></span><span class="quem"></span>';
      li.querySelector('.txt').textContent = w.texto;
      lista.appendChild(li);
      if (w.achada) marcarAchada(w.i, w.achada.id, w.achada.a, w.achada.b, false);
    });
    (m.dicas || []).forEach((d) => { if (!m.palavras[d.i].achada) casa(d.casa).classList.add('dica'); });
    atualizarContador();
    if (!retomando) {
      Som.tocar('rodada');
      toast(`${m.emoji} Tema: ${m.categoria}`, 'bom');
      if (m.daPartida === 1) setTimeout(() => toast('💡 Nesta rodada as palavras estão só → e ↓'), 1400);
      else if (m.daPartida === 2) setTimeout(() => toast('↘️ Agora valem diagonais também!'), 1400);
      else if (m.daPartida === 3) setTimeout(() => toast('🔄 Agora vale de trás pra frente!', 'quase'), 1400);
    }
  }

  const casa = ([r, c]) => $('#grade').children[r * T + c];
  function casasEntre(a, b) {
    const dr = Math.sign(b[0] - a[0]), dc = Math.sign(b[1] - a[1]);
    const n = Math.max(Math.abs(b[0] - a[0]), Math.abs(b[1] - a[1])) + 1;
    return Array.from({ length: n }, (_, i) => [a[0] + dr * i, a[1] + dc * i]);
  }
  const textoEntre = (a, b) => casasEntre(a, b).map(([r, c]) => E.rodada.grade[r][c]).join('');

  function linha(a, b, cor, cls) {
    const ns = 'http://www.w3.org/2000/svg';
    const l = document.createElementNS(ns, 'line');
    l.setAttribute('x1', a[1] + 0.5); l.setAttribute('y1', a[0] + 0.5);
    l.setAttribute('x2', b[1] + 0.5); l.setAttribute('y2', b[0] + 0.5);
    l.setAttribute('class', cls);
    if (cor) l.style.setProperty('--cor', cor);
    const comp = Math.hypot(b[0] - a[0], b[1] - a[1]) + 0.01;
    $('#tracos').appendChild(l);
    if (cls.includes('desenha')) {
      // a linha "se desenha" do começo ao fim da palavra
      l.style.strokeDasharray = comp; l.style.strokeDashoffset = comp;
      l.animate([{ strokeDashoffset: comp }, { strokeDashoffset: 0 }], { duration: 380, easing: 'cubic-bezier(.3,.9,.4,1)', fill: 'forwards' })
        .onfinish = () => { l.style.strokeDasharray = ''; l.style.strokeDashoffset = ''; };
    }
    return l;
  }

  function marcarAchada(i, id, a, b, animar = true, corDada) {
    const w = E.rodada.palavras[i];
    w.achada = { id, a, b };
    const cor = corDada || corDe(id);
    linha(a, b, cor, 'achada' + (animar ? ' desenha' : ''));
    casasEntre(a, b).forEach(([r, c], k) => {
      const el = casa([r, c]);
      el.classList.remove('dica');
      el.classList.add('usada');
      if (animar) { el.style.setProperty('--k', k); el.classList.remove('pula'); void el.offsetWidth; el.classList.add('pula'); }
    });
    const li = $(`#lista-palavras li[data-i="${i}"]`);
    if (li) {
      const p = E.mapa.get(id);
      li.classList.add('achada'); li.style.setProperty('--cor', cor);
      if (id === E.eu) li.classList.add('minha');
      li.querySelector('.quem').textContent = p ? p.avatar : '✔';
      li.title = p ? `Achada por ${p.nome}` : 'Achada';
    }
    atualizarContador();
  }

  function atualizarContador() {
    const ps = E.rodada ? E.rodada.palavras : [];
    $('#achadas').textContent = ps.filter((w) => w.achada).length;
    $('#total').textContent = ps.length || 10;
  }

  // centro da linha na tela (para os efeitos)
  function centroTela(a, b) {
    const r = $('#grade').getBoundingClientRect();
    const k = r.width / T;
    return { x: r.left + ((a[1] + b[1]) / 2 + 0.5) * k, y: r.top + ((a[0] + b[0]) / 2 + 0.5) * k };
  }

  function achou(m) {
    if (!E.rodada) return;
    if (pendente && pendente.i === m.i) { pendente.el.remove(); pendente = null; }
    marcarAchada(m.i, m.id, m.a, m.b, true, m.cor);
    const { x, y } = centroTela(m.a, m.b);
    Voz.falar(m.texto.toLowerCase(), { rapido: true });
    if (m.id === E.eu) {
      Som.tocar('achei', m.combo);
      FX.explosao(x, y, m.cor, 60);
      FX.brilhos(x, y, 16);
      ptsVoa(x, y - 10, `+${m.pts}`);
      if (navigator.vibrate) try { navigator.vibrate(m.combo ? [30, 40, 60] : 40); } catch {}
      if (m.combo >= 1) toast(`🔥 Combo x${m.combo + 1}! +${m.detalhe.combo} de bônus`, 'bom');
      else if (m.detalhe.dificil) toast(`🤸 Palavra difícil! +${m.detalhe.dificil}`);
      if (m.restam === 0) carimbo('FECHOU!', `+${m.pts}`);
    } else {
      Som.tocar('outroAcertou');
      FX.brilhos(x, y, 10, m.cor);
      toast(`${m.avatar} ${m.nome} achou ${m.texto} +${m.pts}`);
    }
    if (m.restam === 0) {
      setTimeout(() => { FX.fogos(5, 220); toast('🎉 Todas as palavras foram achadas!', 'bom'); }, 500);
    } else if (m.restam <= 2) $('#contador').classList.add('quase');
  }

  function carimbo(txt, pts) {
    const ov = $('#ov-acerto');
    $('#acerto-carimbo').textContent = txt; $('#acerto-pts').textContent = pts;
    ov.classList.remove('on'); void ov.offsetWidth; ov.classList.add('on');
    FX.flash(); FX.confete(innerWidth / 2, innerHeight * 0.55, 120, 11);
    Som.tocar('acerto');
    setTimeout(() => ov.classList.remove('on'), 1600);
  }

  function errou(a, b) {
    if (pendente) { pendente.el.remove(); pendente = null; }
    if (a && b && E.rodada) {
      const l = linha(a, b, null, 'erro');
      setTimeout(() => l.remove(), 450);
    }
    Som.tocar('erro');
    const w = $('#grade-wrap'); w.classList.remove('treme'); void w.offsetWidth; w.classList.add('treme');
    if (navigator.vibrate) try { navigator.vibrate(15); } catch {}
  }

  function tarde(m) {
    if (pendente) { pendente.el.remove(); pendente = null; }
    const p = E.mapa.get(m.id);
    Som.tocar('tarde');
    toast(`⚡ ${p ? p.avatar + ' ' + p.nome : 'Alguém'} foi mais rápido!`, 'quase');
  }

  function dica(m) {
    if (!E.rodada) return;
    E.rodada.dicas = [...(E.rodada.dicas || []), m];
    const el = casa(m.casa); el.classList.add('dica');
    const r = el.getBoundingClientRect();
    FX.brilhos(r.left + r.width / 2, r.top + r.height / 2, 12, '#ffd23f');
    Som.tocar('dica');
    toast('💡 Dica: uma palavra começa na letra que está piscando');
  }

  function fimRodada(m) {
    E.encerrada = true;
    E.fimTs = 0;
    cancelarSelecao();
    $('#contador').classList.remove('quase');
    $('#tempo').textContent = '0:00';
    $('#barra-tempo').style.width = '0%';
    $('#relogio').classList.remove('urgente');
    // mostra na grade onde estavam as palavras que ninguém achou
    if (E.rodada && E.rodada.n === m.n) {
      m.palavras.forEach((w) => {
        if (w.achada) return;
        linha(w.a, w.b, null, 'revelada');
        const li = $(`#lista-palavras li[data-i="${w.i}"]`); if (li) li.classList.add('perdida');
      });
      document.querySelectorAll('.casa.dica').forEach((c) => c.classList.remove('dica'));
      $('#grade-wrap').classList.add('encerrada');
    }
    Som.tocar(m.todas ? 'fim' : 'fimSemAcerto');

    setTimeout(() => {
      $('#fim-rotulo').textContent = `Fim da rodada ${m.daPartida}/${E.rodadasPorPartida}`;
      $('#fim-titulo').textContent = `${m.emoji} ${m.categoria}`;
      const ul = $('#fim-lista'); ul.textContent = '';
      if (!m.placar.length) { const li = document.createElement('li'); li.className = 'ninguem'; li.textContent = 'Ninguém achou nenhuma palavra 😮'; ul.appendChild(li); }
      m.placar.forEach((q, i) => {
        const li = document.createElement('li'); li.style.setProperty('--i', i); li.style.setProperty('--cor', q.cor);
        if (q.id === E.eu) li.classList.add('eu');
        const pos = document.createElement('span'); pos.className = 'pos-f'; pos.textContent = ['🥇', '🥈', '🥉'][i] || `${i + 1}º`;
        const nome = document.createElement('span'); nome.className = 'nm'; nome.textContent = `${q.avatar} ${q.nome}`;
        const pal = document.createElement('span'); pal.className = 'tempo'; pal.textContent = `${q.palavras} palavra${q.palavras === 1 ? '' : 's'}`;
        const p = document.createElement('span'); p.className = 'p'; p.textContent = `+${q.pts}`;
        li.append(pos, nome, pal, p); ul.appendChild(li);
      });
      const nao = m.palavras.filter((w) => !w.achada).map((w) => w.texto);
      $('#fim-nao').textContent = nao.length ? `Ninguém achou: ${nao.join(', ')}` : '✨ Todas as palavras foram achadas!';
      $('#fim-prox').textContent = m.podio ? '🏆 Pódio da partida a seguir…' : 'Próxima rodada em instantes…';
      $('#ov-fim').classList.add('on');
      barra($('#fim-barra'), m.proxima - 2200);
      if (m.placar[0] && m.placar[0].id === E.eu) { FX.confete(innerWidth / 2, innerHeight * 0.3, 90, 10); Som.tocar('outroAcertou'); }
    }, 2200);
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
        const s = document.createElement('div'); s.className = 's'; s.textContent = `${p.pontos} pts · ${p.achadas} 🔎`;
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
      const urg = seg <= 15;
      $('#relogio').classList.toggle('urgente', urg);
      if (seg <= 10 && seg > 0) Som.tocar('tique', seg <= 5);
    }
    $('#barra-tempo').style.width = (100 * resta / E.rodada.duracao).toFixed(2) + '%';
  }

  // ---------------- seleção na grade (arrastar ou tocar 1ª e última letra) ----------------
  let sel = null, ancora = null, pendente = null, ultimoAtivo = 0;

  function posGrade(ev) {
    const r = $('#grade').getBoundingClientRect();
    return { fr: (ev.clientY - r.top) / r.height * T, fc: (ev.clientX - r.left) / r.width * T };
  }
  const dentro = ([r, c]) => r >= 0 && r < T && c >= 0 && c < T;
  const alinhado = (a, b) => { const dr = b[0] - a[0], dc = b[1] - a[1]; return dr === 0 || dc === 0 || Math.abs(dr) === Math.abs(dc); };

  // a partir da 1ª casa, gruda a seleção na direção mais próxima (8 direções)
  function alvoDe(a, fr, fc) {
    const dy = fr - (a[0] + 0.5), dx = fc - (a[1] + 0.5);
    if (Math.hypot(dx, dy) < 0.55) return a;
    const oit = Math.round(Math.atan2(dy, dx) / (Math.PI / 4));
    const dirs = { 0: [0, 1], 1: [1, 1], 2: [1, 0], 3: [1, -1], 4: [0, -1], '-4': [0, -1], '-3': [-1, -1], '-2': [-1, 0], '-1': [-1, 1] };
    const [dr, dc] = dirs[oit];
    let n = dr && dc ? Math.round((Math.abs(dx) + Math.abs(dy)) / 2) : Math.round(Math.abs(dr ? dy : dx));
    while (n > 0 && !dentro([a[0] + dr * n, a[1] + dc * n])) n--;
    return [a[0] + dr * n, a[1] + dc * n];
  }

  function desenharSelecao(a, b) {
    let l = $('#tracos .sel');
    if (!l) l = linha(a, b, null, 'sel');
    l.setAttribute('x1', a[1] + 0.5); l.setAttribute('y1', a[0] + 0.5);
    l.setAttribute('x2', b[1] + 0.5); l.setAttribute('y2', b[0] + 0.5);
    document.querySelectorAll('.casa.marcando').forEach((c) => c.classList.remove('marcando'));
    casasEntre(a, b).forEach((p) => casa(p).classList.add('marcando'));
    $('#selecao').textContent = textoEntre(a, b);
  }

  function cancelarSelecao() {
    sel = null;
    $('#tracos .sel')?.remove();
    document.querySelectorAll('.casa.marcando, .casa.ancora').forEach((c) => c.classList.remove('marcando', 'ancora'));
    ancora = null;
  }

  function avisarAtivo() {
    const agora = Date.now();
    if (agora - ultimoAtivo > 20000) { ultimoAtivo = agora; enviar({ t: 'ativo' }); }
  }

  function tentar(a, b) {
    const s = textoEntre(a, b);
    const rev = [...s].reverse().join('');
    const w = s.length >= 4 && E.rodada.palavras.find((x) => { const n = norm(x.texto); return n === s || n === rev; });
    $('#tracos .sel')?.remove();
    document.querySelectorAll('.casa.marcando').forEach((c) => c.classList.remove('marcando'));
    if (!w) { avisarAtivo(); $('#selecao').innerHTML = '&nbsp;'; return errou(a, b); }
    if (w.achada) { $('#selecao').innerHTML = '&nbsp;'; return tarde({ id: w.achada.id }); }
    // parece certo: segura a linha até o servidor confirmar quem chegou primeiro
    if (pendente) pendente.el.remove();
    pendente = { i: w.i, el: linha(a, b, null, 'pendente') };
    const meu = pendente;
    setTimeout(() => { if (pendente === meu) { meu.el.remove(); pendente = null; } }, 2500);
    enviar({ t: 'marcar', a, b });
    $('#selecao').textContent = w.texto + ' ✔';
  }

  function ligarGrade() {
    const g = $('#grade');
    const pode = () => E.rodada && !E.encerrada && E.fimTs;
    g.addEventListener('pointerdown', (ev) => {
      if (!pode() || (ev.pointerType === 'mouse' && ev.button !== 0)) return;
      ev.preventDefault();
      Som.iniciar();
      const { fr, fc } = posGrade(ev);
      const a = [Math.floor(fr), Math.floor(fc)];
      if (!dentro(a)) return;
      try { g.setPointerCapture(ev.pointerId); } catch {}
      sel = { a, b: a, moveu: false, id: ev.pointerId };
      if (!ancora) desenharSelecao(a, a);
      Som.tocar('letra', 0);
    });
    g.addEventListener('pointermove', (ev) => {
      if (!sel || ev.pointerId !== sel.id) return;
      const { fr, fc } = posGrade(ev);
      const b = alvoDe(sel.a, fr, fc);
      if (b[0] === sel.b[0] && b[1] === sel.b[1]) return;
      sel.b = b;
      if (b[0] !== sel.a[0] || b[1] !== sel.a[1]) { sel.moveu = true; if (ancora) { casa(ancora).classList.remove('ancora'); ancora = null; } }
      desenharSelecao(sel.a, b);
      Som.tocar('letra', Math.max(Math.abs(b[0] - sel.a[0]), Math.abs(b[1] - sel.a[1])));
    });
    const soltar = (ev) => {
      if (!sel || ev.pointerId !== sel.id) return;
      const { a, b, moveu } = sel; sel = null;
      if (moveu) return tentar(a, b);
      // toque sem arrastar: 1º toque marca o início, 2º toque marca o fim
      if (ancora && (ancora[0] !== a[0] || ancora[1] !== a[1]) && alinhado(ancora, a)) {
        const ini = ancora; casa(ancora).classList.remove('ancora'); ancora = null;
        return tentar(ini, a);
      }
      if (ancora) casa(ancora).classList.remove('ancora');
      $('#tracos .sel')?.remove();
      document.querySelectorAll('.casa.marcando').forEach((c) => c.classList.remove('marcando'));
      if (ancora && ancora[0] === a[0] && ancora[1] === a[1]) { ancora = null; $('#selecao').innerHTML = '&nbsp;'; return; }
      ancora = a; casa(a).classList.add('ancora');
      $('#selecao').textContent = `${E.rodada.grade[a[0]][a[1]]}… toque na última letra`;
    };
    g.addEventListener('pointerup', soltar);
    g.addEventListener('pointercancel', () => { if (sel) { sel = null; $('#tracos .sel')?.remove(); document.querySelectorAll('.casa.marcando').forEach((c) => c.classList.remove('marcando')); } });
    g.addEventListener('contextmenu', (ev) => ev.preventDefault());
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
    $('#in-nome').value = ler('jv_nome') || ler('cp_nome') || ler('ps_nome') || '';
    $('#form-entrar').addEventListener('submit', (ev) => {
      ev.preventDefault();
      Som.iniciar();
      E.nome = $('#in-nome').value.trim().slice(0, 16);
      if (!E.nome) { $('#in-nome').focus(); return; }
      guardar('cp_nome', E.nome); guardar('jv_nome', E.nome);
      guardar('cp_avatar', E.avatar);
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
    const reflVoz = () => { bv.textContent = Voz.ligada ? '🗣️' : '🤐'; bv.classList.toggle('desligado', !Voz.ligada); bv.title = Voz.ligada ? 'Voz das palavras: ligada' : 'Voz das palavras: desligada'; };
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
      if (navigator.share && matchMedia('(pointer: coarse)').matches) { try { await navigator.share({ title: 'Caça-Palavras ao Vivo', text: 'Bora jogar caça-palavras ao vivo comigo!', url }); return; } catch {} }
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
  ligarGrade();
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
