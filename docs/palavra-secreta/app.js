// Palavra Secreta — cliente do navegador
(() => {
  const $ = (s) => document.querySelector(s);
  const params = new URLSearchParams(location.search);
  const SERVIDOR = params.get('srv') || PS_CONFIG.servidor;
  const AVATARES = ['🦊', '🐼', '🐸', '🦁', '🐯', '🐵', '🦄', '🐙', '🐧', '🐨', '🐰', '🦉', '🐢', '🦖', '🐳', '🦜', '🐝', '🦋', '👽', '🤖', '👻', '🎃', '🐶', '🐱'];
  const REACOES = ['😂', '🔥', '👏', '😱', '🤔', '💀', '😍', '🙈'];

  const guardar = (k, v) => { try { localStorage.setItem(k, v); } catch {} };
  const ler = (k) => { try { return localStorage.getItem(k); } catch { return null; } };
  const CHAVE_TOKEN = 'ps_token' + (params.get('perfil') || '');
  const CHAVE_AUTO = 'ps_auto' + (params.get('perfil') || ''); // ?perfil=2 permite 2 jogadores no mesmo navegador
  let token = ler(CHAVE_TOKEN);
  if (!token) { token = (crypto.randomUUID ? crypto.randomUUID() : String(Math.random()).slice(2) + Date.now()); guardar(CHAVE_TOKEN, token); }

  // ---------------- estado ----------------
  const E = {
    eu: null, nome: '', avatar: ler('jv_avatar') || ler('ps_avatar') || AVATARES[(Math.random() * AVATARES.length) | 0],
    jogadores: [], mapa: new Map(), rodada: null, alvo: 0, janela: 0, modo: 'dica', acertei: false,
    ultimoSeg: -1, conectado: false, emJogo: false, rodadasPorPartida: 10, abaAtiva: 'ranking', naoLidas: 0,
  };

  // ---------------- tela de entrada ----------------
  function montarLogo() {
    document.querySelectorAll('.logo-linha').forEach((el) => {
      [...el.dataset.palavra].forEach((ch, i) => {
        const t = document.createElement('i');
        t.textContent = ch; t.style.setProperty('--i', i + (el.classList.contains('secreta') ? 7 : 0));
        el.appendChild(t);
      });
    });
    // um "?" no lugar de uma letra da SECRETA, trocando de posição
    const sec = [...document.querySelectorAll('.logo-linha.secreta i')];
    let k = 2;
    setInterval(() => {
      sec.forEach((t, i) => { t.classList.toggle('q', i === k); t.textContent = i === k ? '?' : 'SECRETA'[i]; });
      k = (k + 3) % sec.length;
    }, 1600);
  }

  function montarAvatares() {
    const box = $('#avatares');
    AVATARES.forEach((a) => {
      const b = document.createElement('button');
      b.type = 'button'; b.textContent = a; b.setAttribute('role', 'radio');
      b.setAttribute('aria-checked', a === E.avatar);
      b.onclick = () => {
        E.avatar = a; guardar('ps_avatar', a); guardar('jv_avatar', a);
        box.querySelectorAll('button').forEach((x) => x.setAttribute('aria-checked', x === b));
        Som.iniciar(); Som.tocar('pop');
        const r = b.getBoundingClientRect(); FX.brilhos(r.left + r.width / 2, r.top + r.height / 2, 10);
      };
      box.appendChild(b);
    });
  }

  function letrasFundo() {
    const box = $('#letras-fundo');
    const L = 'ABCDEFGHIJLMNOPQRSTUVXZ?';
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
      case 'dica': return dica(m);
      case 'chute': return chuteRecebido(m);
      case 'quase': return quase();
      case 'acertei': return acertei(m);
      case 'acerto': return outroAcertou(m);
      case 'corrida': return corrida(m);
      case 'chat': return addFeed(m.secreto ? 'secreto' : 'chat', m.id, m.texto);
      case 'aviso': return toast(m.texto);
      case 'sistema':
        addFeed('sistema', null, m.texto);
        if (m.tipo === 'partida') { toast('🆕 Nova partida! Pontos zerados', 'bom'); Som.tocar('rodada'); }
        else if (m.tipo === 'entrou') Som.tocar('pop'); else Som.tocar('sair');
        return;
      case 'reacao': return reacaoVoa(m.id, m.e);
      case 'fim': return fimRodada(m);
      case 'podio': return podio(m);
      case 'expulso': E.saindo = true; $('#recon-txt').textContent = m.motivo; $('#ov-recon').classList.add('on'); return;
      case 'erro': return falhou(m.texto, true);
      case 'avisoInativo':
        toast(`💤 Você está parado! Chute algo em ${Math.round(m.resta / 1000)}s ou será desconectado`, 'quase');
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
    guardar('ps_avatar', E.avatar);
    if (primeira) {
      $('#tela-entrada').classList.remove('ativa');
      $('#tela-jogo').classList.add('ativa');
      Som.tocar('entrar');
      addFeed('sistema', null, 'Você entrou no jogo. Boa sorte! 🍀');
    } else toast('✅ Reconectado!');
    atualizarJogadores(m.jogadores);
    const st = m.estado;
    if (st.fase === 'jogando' && st.rodada) novaRodada({ ...st.rodada, daPartida: ((st.n - 1) % E.rodadasPorPartida) + 1 }, true);
    else if (st.fase === 'inicio') contagem(st.resta);
    else if (st.ultima) { mostrarPalavraFinal(st.ultima.palavra); }
    if (primeira) setTimeout(() => $('#in-chute').focus(), 300);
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
      if (p.id === E.eu) li.classList.add('eu');
      if (p.acertou) li.classList.add('acertou');
      if (!p.online) li.classList.add('offline');
      const medalha = ['🥇', '🥈', '🥉'][i] || String(i + 1);
      li.innerHTML = `<span class="pos"></span><span class="av"></span><span class="nome"><b></b><small></small></span><span class="pts"></span>`;
      li.querySelector('.pos').textContent = p.pontos > 0 ? medalha : String(i + 1);
      li.querySelector('.av').textContent = p.avatar;
      li.querySelector('.nome b').textContent = p.nome + (p.id === E.eu ? ' (você)' : '');
      const sm = li.querySelector('.nome small');
      const ac = document.createElement('span'); ac.textContent = `✔ ${p.acertos} acerto${p.acertos === 1 ? '' : 's'}`; sm.appendChild(ac);
      if (p.sequencia >= 2) { const f = document.createElement('span'); f.className = 'fogo'; f.textContent = `🔥${p.sequencia}`; sm.appendChild(f); }
      const pts = li.querySelector('.pts'); pts.textContent = p.pontos; const s = document.createElement('small'); s.textContent = 'pts'; pts.appendChild(s);
      if (p.acertou) { const ck = document.createElement('span'); ck.className = 'check'; ck.textContent = '✓'; li.appendChild(ck); }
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

  function linhaRanking(id) { return document.querySelector(`#ranking li[data-id="${CSS.escape(id)}"]`); }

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

  function tamanhoTiles(n) {
    const box = $('.palavra-wrap');
    const w = Math.min(box.clientWidth || innerWidth - 40, 900);
    let t = Math.floor((w) / (n * 1.14));
    t = Math.max(30, Math.min(64, t));
    $('#palavra').style.setProperty('--t', t + 'px');
  }

  function montarPalavra(mascara) {
    const box = $('#palavra');
    box.textContent = '';
    mascara.forEach((ch, i) => {
      const tile = document.createElement('div');
      tile.style.setProperty('--i', i);
      if (ch === '-') { tile.className = 'tile sep'; tile.textContent = '-'; box.appendChild(tile); return; }
      tile.className = 'tile' + (ch ? ' aberta dica' : ' pisca');
      tile.innerHTML = '<div class="face"><div class="frente">?</div><div class="verso"></div></div>';
      tile.querySelector('.verso').textContent = ch || '';
      box.appendChild(tile);
    });
    tamanhoTiles(mascara.length);
  }

  function novaRodada(r, silencioso) {
    $('#ov-fim').classList.remove('on');
    $('#ov-podio').classList.remove('on');
    $('#ov-contagem').classList.remove('on');
    Som.abafarMusica(false);
    E.rodada = r; E.acertei = !!r.acertou; E.ultimoSeg = -1;
    setRelogio(r);
    E.totalDicas = r.mascara.filter((x) => x && x !== '-').length;
    $('#lbl-rodada').textContent = `${r.daPartida || 1}/${E.rodadasPorPartida}`;
    $('#bolhas').textContent = '';
    $('#cat-nome').textContent = r.categoria;
    $('#cat-emoji').textContent = r.emoji;
    const chip = $('#chip-cat'); chip.classList.remove('novo'); void chip.offsetWidth; chip.classList.add('novo');
    montarPalavra(r.mascara);
    if (r.acertou && r.palavra) marcarAcertoTiles(r.palavra, false);
    modoInput();
    if (!silencioso) {
      Som.tocar('rodada');
      addFeed('rodada', null, `${r.emoji} Rodada ${r.n} — ${r.categoria} (${r.tamanho} letras)`);
      if (matchMedia('(min-width: 981px)').matches || document.activeElement === $('#in-chute')) $('#in-chute').focus();
    }
    atualizarJogadoresAcertou(false);
  }

  function atualizarJogadoresAcertou() { /* o servidor manda a lista atualizada */ }

  function dica(m) {
    const tile = $('#palavra').children[m.i];
    if (!tile || tile.classList.contains('aberta')) return;
    tile.classList.remove('pisca');
    tile.classList.add('aberta', 'dica');
    tile.querySelector('.verso').textContent = m.letra;
    Som.tocar('dica');
    const r = tile.getBoundingClientRect();
    setTimeout(() => FX.brilhos(r.left + r.width / 2, r.top + r.height / 2, 18), 250);
    E.totalDicas = (E.totalDicas || 0) + 1;
    setRelogio(m);
    if (!E.acertei) addFeed('dica', null, `💡 Dica: apareceu a letra “${m.letra}”`);
  }

  function modoInput() {
    const f = $('#form-chute'); const i = $('#in-chute');
    f.classList.toggle('secreto', E.acertei);
    i.placeholder = E.acertei ? '🤫 Converse com quem já acertou…' : 'Digite seu chute…';
    $('.btn-chutar').textContent = E.acertei ? 'Enviar' : 'Chutar';
  }

  function chuteRecebido(m) {
    addFeed('chute', m.id, m.texto);
    Voz.falar(m.texto, { rapido: true }); // só a palavra, sem o nome
    if (m.id === E.eu) {
      Som.tocar('erro');
      const p = $('#palco'); p.classList.remove('treme'); void p.offsetWidth; p.classList.add('treme');
    } else Som.tocar('chuteOutro');
  }

  function quase() {
    Som.tocar('quase');
    toast('🔥 Quase! Você está muito perto!', 'quase');
    const f = $('#form-chute'); f.classList.add('quase'); setTimeout(() => f.classList.remove('quase'), 1400);
  }

  function marcarAcertoTiles(palavra, anima = true) {
    const letras = [...palavra.toUpperCase()];
    [...$('#palavra').children].forEach((t, i) => {
      if (t.classList.contains('sep')) return;
      t.classList.remove('pisca', 'dica');
      t.querySelector('.verso').textContent = letras[i];
      setTimeout(() => {
        t.classList.add('aberta', 'certo');
        if (anima) { t.classList.remove('onda'); void t.offsetWidth; t.classList.add('onda'); }
      }, anima ? i * 60 : 0);
    });
  }

  function acertei(m) {
    E.acertei = true;
    marcarAcertoTiles(m.palavra);
    modoInput();
    Som.tocar('acerto');
    Som.abafarMusica(true); setTimeout(() => Som.abafarMusica(false), 2500);
    FX.flash();
    const pr = $('#palavra').getBoundingClientRect();
    FX.confete(pr.left + pr.width / 2, pr.top + pr.height / 2, 160, 14, -Math.PI / 2, Math.PI * 1.6);
    FX.confete(0, innerHeight * 0.8, 70, 16, -Math.PI / 3, 0.6);
    FX.confete(innerWidth, innerHeight * 0.8, 70, 16, -Math.PI * 2 / 3, 0.6);
    setTimeout(() => FX.fogos(m.ordem === 0 ? 6 : 3, 220), 400);
    if (m.ordem === 0) setTimeout(() => FX.chuva(120), 700);
    // overlay ACERTOU
    const ov = $('#ov-acerto');
    $('#acerto-pts').textContent = '+0';
    const det = $('#acerto-detalhe'); det.textContent = '';
    const partes = [['⭐ base', m.detalhe.base], ['⏱️ tempo', m.detalhe.tempo]];
    if (m.detalhe.ordem) partes.push([['🥇 1º', '🥈 2º', '🥉 3º'][m.ordem] || 'ordem', m.detalhe.ordem]);
    if (m.detalhe.sequencia) partes.push([`🔥 sequência x${m.sequencia}`, m.detalhe.sequencia]);
    partes.forEach(([nome, v], i) => { const s = document.createElement('span'); s.textContent = `${nome} +${v}`; s.style.animationDelay = 0.6 + i * 0.12 + 's'; det.appendChild(s); });
    ov.classList.remove('on'); void ov.offsetWidth; ov.classList.add('on');
    contarAte($('#acerto-pts'), m.pts, 900, 350, '+');
    clearTimeout(E.tAcerto); E.tAcerto = setTimeout(() => ov.classList.remove('on'), 2600);
    const texto = m.ordem === 0 ? 'Você foi o PRIMEIRO! 🥇' : `Você acertou em ${(m.ms / 1000).toFixed(1)}s`;
    addFeed('acerto', E.eu, `${texto} +${m.pts}`);
    if (m.sequencia >= 3) setTimeout(() => toast(`🔥 ${m.sequencia} acertos seguidos! Tá pegando fogo!`, 'bom'), 1200);
  }

  function outroAcertou(m) {
    Som.tocar('outroAcertou');
    Voz.falar('Acertou!', { prioridade: true });
    addFeed('acerto', m.id, `acertou${m.ordem === 0 ? ' primeiro! 🥇' : '!'} +${m.pts}`);
    toast(`🎉 ${m.avatar} ${m.nome} acertou! +${m.pts}`, 'bom');
    setTimeout(() => {
      const li = linhaRanking(m.id);
      if (li) { const r = li.getBoundingClientRect(); if (r.width) { FX.confete(r.left + 20, r.top + r.height / 2, 40, 8); ptsVoa(r.left + r.width - 30, r.top, '+' + m.pts); } }
    }, 80);
  }

  function mostrarPalavraFinal(palavra) {
    const letras = [...palavra.toUpperCase()];
    const box = $('#palavra');
    if (box.children.length !== letras.length) montarPalavra(letras.map(() => null));
    [...box.children].forEach((t, i) => {
      if (t.classList.contains('sep') || t.classList.contains('certo')) return;
      const jaAberta = t.classList.contains('aberta');
      t.classList.remove('pisca');
      t.querySelector('.verso').textContent = letras[i];
      setTimeout(() => { t.classList.add('aberta'); if (!jaAberta) t.classList.add('perdeu'); }, i * 70);
    });
  }

  function fimRodada(m) {
    E.rodada = null;
    E.modo = 'fim';
    $('#timer-num').textContent = '0';
    $('#txt-tamanho').textContent = 'Fim da rodada!';
    $('#timer').classList.remove('urgente');
    mostrarPalavraFinal(m.palavra);
    const ninguem = !m.acertos.length;
    Som.tocar(ninguem ? 'fimSemAcerto' : 'fim');
    setTimeout(() => {
      $('#fim-palavra').textContent = m.palavra.toUpperCase();
      $('#fim-cat').textContent = `${m.emoji} ${m.categoria}`;
      const ul = $('#fim-lista'); ul.textContent = '';
      if (ninguem) { const li = document.createElement('li'); li.className = 'ninguem'; li.textContent = 'Ninguém acertou dessa vez 😅'; ul.appendChild(li); }
      m.acertos.forEach((a, i) => {
        const li = document.createElement('li'); li.style.setProperty('--i', i);
        const med = document.createElement('span'); med.textContent = ['🥇', '🥈', '🥉'][i] || '✔';
        const nm = document.createElement('span'); nm.textContent = `${a.avatar} ${a.nome}`;
        const tp = document.createElement('span'); tp.className = 'tempo'; tp.textContent = (a.ms / 1000).toFixed(1) + 's';
        const p = document.createElement('span'); p.className = 'p'; p.textContent = '+' + a.pts;
        li.append(med, nm, tp, p); ul.appendChild(li);
      });
      $('#fim-prox').textContent = m.podio ? '🏆 Pódio da partida a seguir…' : 'Próxima rodada em instantes…';
      barra($('#fim-barra'), m.proxima - 1200);
      $('#ov-fim').classList.add('on');
    }, 1200);
    addFeed('sistema', null, `A palavra era “${m.palavra.toUpperCase()}”`);
  }

  function podio(m) {
    $('#ov-fim').classList.remove('on');
    const base = $('#podio-base'); base.textContent = '';
    $('#podio-titulo').textContent = `🏆 Fim da partida ${m.partida}!`;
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
  const CIRC = 2 * Math.PI * 28;
  function setRelogio(m) {
    E.modo = m.modo || 'dica';
    E.alvo = performance.now() + (m.resta || 0);
    E.janela = m.janela || 0;
    E.ultimoSeg = -1;
  }

  function corrida(m) {
    setRelogio(m);
    E.quemAcertou = m.id === E.eu ? 'Você' : m.nome;
    if (m.id !== E.eu && !E.acertei) {
      toast(`⚡ ${m.avatar} ${m.nome} acertou! Corra, ${Math.round(m.resta / 1000)}s para chutar!`, 'quase');
      Som.tocar('quase');
    }
  }

  function loopTimer() {
    requestAnimationFrame(loopTimer);
    const tm = $('#timer'), arco = $('#timer-arco');
    if (!E.rodada) { arco.style.strokeDashoffset = CIRC; tm.classList.remove('urgente'); return; }
    const tot = E.rodada.tamanho || 1;
    $('#barra-dica').style.width = Math.min(100, (E.totalDicas / tot) * 100) + '%';
    const resta = Math.max(0, E.alvo - performance.now());
    const frac = E.janela ? Math.min(1, resta / E.janela) : 0;
    const seg = Math.ceil(resta / 1000);
    const letras = `${E.rodada.tamanho} letras`;
    if (E.modo === 'espera') {
      arco.style.strokeDashoffset = 0;
      tm.style.setProperty('--cor', 'var(--roxo)');
      if (E.ultimoSeg !== 'espera') {
        E.ultimoSeg = 'espera'; $('#timer-num').textContent = '?'; tm.classList.remove('urgente');
        $('#txt-tamanho').textContent = E.acertei ? '✅ Você acertou! Esperando os outros…' : `${letras} · 🧩 Só falta uma letra! Chuta!`;
      }
      return;
    }
    if (E.modo === 'dica') {
      // o anel vai enchendo até a próxima letra aparecer
      arco.style.strokeDashoffset = CIRC * frac;
      tm.style.setProperty('--cor', 'var(--ciano)');
    } else {
      // corrida final depois do 1º acerto: o anel esvazia
      arco.style.strokeDashoffset = CIRC * (1 - frac);
      tm.style.setProperty('--cor', frac > 0.5 ? 'var(--amarelo)' : 'var(--vermelho)');
    }
    if (seg !== E.ultimoSeg) {
      E.ultimoSeg = seg;
      $('#timer-num').textContent = seg;
      const urgente = E.modo === 'corrida' && seg <= 10 && seg > 0;
      tm.classList.toggle('urgente', urgente);
      if (urgente && !E.acertei) Som.tocar('tique', seg <= 5);
      $('#txt-tamanho').textContent = E.modo === 'dica'
        ? `${letras} · 💡 nova letra em ${seg}s`
        : E.acertei ? `✅ Você acertou! Fim da rodada em ${seg}s` : `⚡ ${E.quemAcertou || 'Alguém'} acertou! Corra: ${seg}s`;
    }
  }

  // ---------------- feed / toasts / reações ----------------
  function addFeed(tipo, id, texto) {
    const feed = $('#feed');
    const d = document.createElement('div');
    d.className = 'msg ' + tipo + (id && id === E.eu ? ' meu' : '');
    if (id) {
      const p = E.mapa.get(id);
      const q = document.createElement('span'); q.className = 'quem';
      q.textContent = (p ? `${p.avatar} ${p.nome}` : '???') + (tipo === 'secreto' ? ' 🤫' : '') + ':';
      d.appendChild(q);
    }
    const t = document.createElement('span'); t.className = 'txt'; t.textContent = texto;
    d.appendChild(t);
    if (['chute', 'acerto', 'secreto', 'chat'].includes(tipo) && id) bolha(tipo, id, texto);
    const noFim = feed.scrollHeight - feed.scrollTop - feed.clientHeight < 60;
    feed.appendChild(d);
    while (feed.children.length > 120) feed.firstChild.remove();
    if (noFim) feed.scrollTop = feed.scrollHeight;
    if (E.abaAtiva !== 'feed' && matchMedia('(max-width: 980px)').matches && tipo !== 'sistema') {
      E.naoLidas++; const b = $('#badge-feed'); b.textContent = E.naoLidas > 99 ? '99+' : E.naoLidas; b.classList.add('on');
    }
  }

  // balões rápidos dentro do palco com os chutes de todo mundo
  function bolha(tipo, id, texto) {
    const box = $('#bolhas');
    const p = E.mapa.get(id);
    const b = document.createElement('span');
    b.className = 'bolha ' + tipo + (id === E.eu ? ' meu' : '');
    const nome = id === E.eu ? 'Você' : (p ? p.nome : '???');
    const q = document.createElement('b'); q.textContent = `${p ? p.avatar : '❔'} ${nome}${tipo === 'acerto' ? '' : ':'}`;
    const t = document.createElement('span'); t.textContent = tipo === 'acerto' ? ' acertou! 🎉' : ' ' + texto;
    b.append(q, t);
    box.appendChild(b);
    while (box.children.length > 4) box.firstChild.remove();
    setTimeout(() => { b.classList.add('sai'); setTimeout(() => b.remove(), 400); }, 3600);
  }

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

  function contarAte(el, alvo, dur, atraso = 0, pref = '') {
    setTimeout(() => {
      const t0 = performance.now();
      const f = (t) => {
        const k = Math.min(1, (t - t0) / dur);
        el.textContent = pref + Math.round(alvo * (1 - Math.pow(1 - k, 3)));
        if (k < 1) requestAnimationFrame(f);
      };
      requestAnimationFrame(f);
    }, atraso);
  }

  function barra(el, ms) {
    el.style.transition = 'none'; el.style.width = '0%'; void el.offsetWidth;
    el.style.transition = `width ${Math.max(0, ms)}ms linear`; el.style.width = '100%';
  }

  // ---------------- controles ----------------
  function ligarControles() {
    $('#in-nome').value = ler('jv_nome') || ler('ps_nome') || '';
    $('#form-entrar').addEventListener('submit', (ev) => {
      ev.preventDefault();
      Som.iniciar();
      E.nome = $('#in-nome').value.trim().slice(0, 16);
      if (!E.nome) { $('#in-nome').focus(); return; }
      guardar('ps_nome', E.nome); guardar('jv_nome', E.nome);
      guardar('ps_avatar', E.avatar);
      E.querEntrar = true;
      Voz.destravar();
      $('#btn-entrar').disabled = true;
      Som.tocar('clique');
      conectar();
    });

    $('#form-chute').addEventListener('submit', (ev) => {
      ev.preventDefault();
      const i = $('#in-chute'); const v = i.value.trim();
      if (!v) return;
      Som.iniciar();
      enviar({ t: 'chute', texto: v });
      i.value = '';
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
    const reflVoz = () => { bv.textContent = Voz.ligada ? '🗣️' : '🤐'; bv.classList.toggle('desligado', !Voz.ligada); bv.title = Voz.ligada ? 'Voz dos chutes: ligada' : 'Voz dos chutes: desligada'; };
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
    document.addEventListener('fullscreenchange', () => { bt.textContent = document.fullscreenElement ? '🗗' : '⛶'; setTimeout(() => E.rodada && tamanhoTiles($('#palavra').children.length), 200); });

    $('#btn-convidar').onclick = async () => {
      const url = location.origin + location.pathname + (params.get('srv') ? '?srv=' + encodeURIComponent(SERVIDOR) : '');
      if (navigator.share && matchMedia('(pointer: coarse)').matches) { try { await navigator.share({ title: 'Palavra Secreta', text: 'Bora jogar Palavra Secreta comigo!', url }); return; } catch {} }
      try { await navigator.clipboard.writeText(url); toast('🔗 Link do jogo copiado! Mande para os amigos.'); }
      catch { prompt('Copie o link do jogo:', url); }
    };

    document.querySelectorAll('.aba').forEach((b) => b.onclick = () => {
      E.abaAtiva = b.dataset.aba;
      document.querySelectorAll('.aba').forEach((x) => x.classList.toggle('ativa', x === b));
      document.querySelectorAll('.painel').forEach((p) => p.classList.toggle('ativo', p.dataset.painel === E.abaAtiva));
      if (E.abaAtiva === 'feed') { E.naoLidas = 0; $('#badge-feed').classList.remove('on'); const f = $('#feed'); f.scrollTop = f.scrollHeight; }
    });

    addEventListener('resize', () => { if ($('#palavra').children.length) tamanhoTiles($('#palavra').children.length); });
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

    // tocar no "?" do topo: sair para trocar nome ou bichinho
    $('#btn-voltar').onclick = () => {
      Som.iniciar(); Voz.destravar();
      E.saindo = false;
      $('#ov-recon').classList.remove('parado');
      $('#recon-txt').textContent = 'Reconectando ao servidor…';
      conn = null; abrindo = false;
      conectar();
    };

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
          safari ? 'Toque no botão <b>Compartilhar</b> <svg class="ico-ios" viewBox="0 0 24 24" width="18" height="18" aria-label="ícone compartilhar"><path d="M12 3v12M7.5 7.5 12 3l4.5 4.5M8 10H6a1 1 0 0 0-1 1v9a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1v-9a1 1 0 0 0-1-1h-2" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg> na barra do Safari' : 'Toque no botão <b>Compartilhar</b> <svg class="ico-ios" viewBox="0 0 24 24" width="18" height="18" aria-label="ícone compartilhar"><path d="M12 3v12M7.5 7.5 12 3l4.5 4.5M8 10H6a1 1 0 0 0-1 1v9a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1v-9a1 1 0 0 0-1-1h-2" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg> do navegador (ou abra este site no <b>Safari</b>)',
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
  ligarInstalacao();
  // conversa de voz da sala (microfone e áudio de cada um)
  window.VozSala?.iniciar({ enviar, meuId: () => E.eu, jogador: (id) => E.mapa.get(id) });
  // links de volta ao menu mantêm o ?srv= dos testes
  const voltar = '../' + (params.get('srv') ? '?srv=' + encodeURIComponent(SERVIDOR) : '');
  $('#btn-menu').href = voltar; $('#lnk-menu').href = voltar;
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
