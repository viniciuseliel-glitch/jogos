// Monta-Palavras ao Vivo — cliente do navegador
(() => {
  const $ = (s) => document.querySelector(s);
  const params = new URLSearchParams(location.search);
  const SERVIDOR = params.get('srv') || PS_CONFIG.servidor;
  const AVATARES = ['🦊', '🐼', '🐸', '🦁', '🐯', '🐵', '🦄', '🐙', '🐧', '🐨', '🐰', '🦉', '🐢', '🦖', '🐳', '🦜', '🐝', '🦋', '👽', '🤖', '👻', '🎃', '🐶', '🐱'];
  const REACOES = ['😂', '🔥', '👏', '😱', '🤔', '💀', '😍', '🙈'];

  const guardar = (k, v) => { try { localStorage.setItem(k, v); } catch {} };
  const ler = (k) => { try { return localStorage.getItem(k); } catch { return null; } };
  const perfil = params.get('perfil') || ''; // ?perfil=2 permite 2 jogadores no mesmo navegador (testes)
  const CHAVE_TOKEN = 'mp_token' + perfil;
  const CHAVE_AUTO = 'mp_auto' + perfil;
  let token = ler(CHAVE_TOKEN);
  if (!token) { token = (crypto.randomUUID ? crypto.randomUUID() : String(Math.random()).slice(2) + Date.now()); guardar(CHAVE_TOKEN, token); }
  const norm = (s) => String(s).normalize('NFD').replace(/[̀-ͯ]/g, '').toUpperCase().replace(/[^A-Z]/g, '');

  // ---------------- estado ----------------
  const E = {
    eu: null, nome: '', avatar: ler('jv_avatar') || ler('mp_avatar') || ler('cl_avatar') || ler('cp_avatar') || ler('ps_avatar') || AVATARES[(Math.random() * AVATARES.length) | 0],
    jogadores: [], mapa: new Map(), rodada: null, fimTs: 0, ultimoSeg: -1, conectado: false, emJogo: false, rodadasPorPartida: 5,
    letras: [], sel: [], minhas: new Set(), ptsRodada: 0, minimo: 3, encerrada: false,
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
        E.avatar = a; guardar('mp_avatar', a); guardar('jv_avatar', a);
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
      case 'ok': return ok(m);
      case 'nao': return nao(m);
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
        toast(`💤 Você está parado! Monte uma palavra em ${Math.round(m.resta / 1000)}s ou será desconectado`, 'quase');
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
    E.eu = m.voce; E.rodadasPorPartida = m.config.rodadasPorPartida; E.minimo = m.config.minimo;
    $('#ov-recon').classList.remove('on');
    clearTimeout(E.reconAvisoT); E.tentativasRecon = 0;
    const primeira = !E.emJogo;
    E.emJogo = true; E.querEntrar = false;
    guardar(CHAVE_AUTO, '1'); // da próxima vez que abrir a página, volta sozinho
    guardar('mp_avatar', E.avatar);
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
    $('.minhas-wrap').classList.add('esperando');
  }

  function novaRodada(m, retomando) {
    E.rodada = m;
    E.fimTs = Date.now() + m.resta;
    E.ultimoSeg = -1;
    E.encerrada = false;
    E.letras = m.letras.slice();
    E.sel = [];
    E.minhas = new Set(m.minhas || []);
    E.ptsRodada = m.ptsRodada || 0;
    E.ultimaNova = null;
    $('#ov-fim').classList.remove('on'); $('#ov-podio').classList.remove('on'); $('#ov-contagem').classList.remove('on');
    $('.minhas-wrap').classList.remove('esperando');
    $('#lbl-rodada').textContent = `${m.daPartida}/${E.rodadasPorPartida}`;
    aviso('');
    renderLetras(!retomando);
    renderAtual();
    renderMinhas();
    renderOutros();
    if (!retomando) { Som.tocar('rodada'); toast(`🔤 Rodada ${m.daPartida}: ${m.total} palavras escondidas nessas letras!`, 'bom'); }
  }

  function aviso(txt, tipo = '') {
    const a = $('#aviso-linha');
    a.className = 'aviso-linha ' + tipo;
    if (txt) { a.textContent = txt; a.classList.remove('pisca'); void a.offsetWidth; a.classList.add('pisca'); }
    else a.innerHTML = '&nbsp;';
  }

  // ---------------- letras ----------------
  function renderLetras(animar) {
    const box = $('#letras'); box.textContent = '';
    E.letras.forEach((ch, i) => {
      const b = document.createElement('button'); b.type = 'button'; b.className = 'letra'; b.textContent = ch; b.dataset.i = i;
      b.style.setProperty('--i', i);
      if (E.sel.includes(i)) b.classList.add('usada');
      b.addEventListener('pointerdown', (ev) => { ev.preventDefault(); tocarLetra(i); });
      box.appendChild(b);
    });
    if (animar) { box.classList.remove('entra'); void box.offsetWidth; box.classList.add('entra'); }
  }

  const palavraAtual = () => E.sel.map((i) => E.letras[i]).join('');

  function renderAtual() {
    const box = $('#atual'); box.textContent = '';
    const w = palavraAtual();
    if (!w) { const s = document.createElement('span'); s.className = 'dica-atual'; s.textContent = pode() ? 'Toque nas letras abaixo' : ''; box.appendChild(s); return; }
    [...w].forEach((ch, i) => { const t = document.createElement('span'); t.className = 'peca-atual'; t.textContent = ch; if (i === w.length - 1) t.classList.add('nova'); box.appendChild(t); });
  }

  const pode = () => E.rodada && !E.encerrada && E.fimTs;

  function tocarLetra(i) {
    Som.iniciar();
    if (!pode() || E.sel.includes(i) || E.sel.length >= 7) return;
    E.sel.push(i);
    document.querySelector(`.letra[data-i="${i}"]`)?.classList.add('usada');
    Som.tocar('letra', E.sel.length * 2);
    renderAtual();
    avisarAtivo();
  }

  function apagar() {
    if (!E.sel.length) return;
    const i = E.sel.pop();
    document.querySelector(`.letra[data-i="${i}"]`)?.classList.remove('usada');
    Som.tocar('clique');
    renderAtual();
  }

  function limpar() {
    E.sel = [];
    document.querySelectorAll('.letra.usada').forEach((b) => b.classList.remove('usada'));
    renderAtual();
  }

  function embaralharLetras() {
    if (!pode()) return;
    // embaralha mantendo o que já foi montado
    const atual = E.sel.map((i) => E.letras[i]);
    for (let i = E.letras.length - 1; i > 0; i--) { const j = (Math.random() * (i + 1)) | 0; [E.letras[i], E.letras[j]] = [E.letras[j], E.letras[i]]; }
    const livres = E.letras.map((ch, i) => i);
    E.sel = atual.map((ch) => { const k = livres.findIndex((i) => E.letras[i] === ch); return livres.splice(k, 1)[0]; });
    renderLetras(true);
    Som.tocar('pop');
  }

  function enviarPalavra() {
    if (!pode()) return;
    const w = palavraAtual();
    if (w.length < E.minimo) { aviso(`Use pelo menos ${E.minimo} letras`); return tremerAtual(); }
    if (E.minhas.has(w)) { aviso(`Você já achou ${w}`, 'quase'); destacarMinha(w); limpar(); return tremerAtual(); }
    enviar({ t: 'palavra', p: w });
    E.ultimoAtivo = Date.now();
    limpar();
  }

  function tremerAtual() {
    const a = $('#atual'); a.classList.remove('treme'); void a.offsetWidth; a.classList.add('treme');
    Som.tocar('erro');
  }

  function avisarAtivo() {
    const agora = Date.now();
    if (agora - (E.ultimoAtivo || 0) > 20000) { E.ultimoAtivo = agora; enviar({ t: 'ativo' }); }
  }

  function montarControlesJogo() {
    $('#btn-embaralhar').addEventListener('click', () => { Som.iniciar(); embaralharLetras(); });
    $('#btn-apagar').addEventListener('click', () => { Som.iniciar(); apagar(); });
    $('#btn-enviar').addEventListener('click', () => { Som.iniciar(); enviarPalavra(); });
    $('#atual').addEventListener('click', () => { if (E.sel.length) { limpar(); Som.tocar('sair'); } });
    document.addEventListener('keydown', (ev) => {
      if (!$('#tela-jogo').classList.contains('ativa') || ev.ctrlKey || ev.metaKey || ev.altKey) return;
      if (ev.key === 'Backspace') { ev.preventDefault(); apagar(); }
      else if (ev.key === 'Enter') { ev.preventDefault(); enviarPalavra(); }
      else if (ev.key === ' ') { ev.preventDefault(); embaralharLetras(); }
      else if (ev.key === 'Escape') limpar();
      else {
        const k = norm(ev.key);
        if (k.length !== 1 || ev.key.length !== 1) return;
        const i = E.letras.findIndex((ch, idx) => ch === k && !E.sel.includes(idx));
        if (i >= 0) tocarLetra(i); else if (pode()) tremerAtual();
      }
    });
  }

  // ---------------- respostas do servidor ----------------
  const MOTIVOS = { curta: 'Muito curta', letras: 'Essas letras não estão disponíveis', repetida: 'Você já achou essa', naoexiste: 'Não está no dicionário' };
  function nao(m) {
    aviso(`❌ ${m.p}: ${MOTIVOS[m.motivo] || 'Não vale'}`);
    tremerAtual();
  }

  function ok(m) {
    E.minhas.add(m.p);
    E.ptsRodada = m.ptsRodada;
    E.ultimaNova = m.p;
    renderMinhas();
    const r = $('#atual').getBoundingClientRect();
    ptsVoa(r.left + r.width / 2, r.top, `+${m.pts}`);
    if (m.mestra) {
      carimbo('7 LETRAS!', `+${m.pts}`);
      Voz.falar('Sete letras!', { prioridade: true });
      aviso(`🌟 ${m.p}: a palavra de 7 letras!`, 'bom');
    } else {
      Som.tocar(m.p.length >= 5 ? 'achei' : 'outroAcertou', Math.max(0, m.p.length - 4));
      FX.brilhos(r.left + r.width / 2, r.top + r.height / 2, 6 + m.p.length * 3, m.primeiro ? '#ffd23f' : '#3ff28d');
      aviso(`✔ ${m.p} +${m.pts}${m.primeiro ? ' · ⚡ primeiro a achar!' : ''}`, 'bom');
      if (m.p.length === 6) toast(`🔥 ${m.p}: palavra de 6 letras!`, 'bom');
    }
    if (navigator.vibrate) try { navigator.vibrate(m.mestra ? [40, 60, 90] : 25); } catch {}
  }

  function renderMinhas() {
    const box = $('#minhas'); box.textContent = '';
    const porTam = {};
    E.minhas.forEach((w) => (porTam[w.length] ||= []).push(w));
    const tams = Object.keys(porTam).map(Number).sort((a, b) => b - a);
    if (!tams.length) { const p = document.createElement('p'); p.className = 'vazio-minhas'; p.textContent = 'As palavras que você achar aparecem aqui'; box.appendChild(p); }
    tams.forEach((t) => {
      const g = document.createElement('div'); g.className = 'grupo';
      const h = document.createElement('span'); h.className = 'grupo-tam'; h.textContent = t; h.title = `${t} letras`;
      g.appendChild(h);
      porTam[t].sort().forEach((w) => {
        const c = document.createElement('span'); c.className = 'chip-p t' + t; c.textContent = w; c.dataset.p = w;
        if (w === E.ultimaNova) c.classList.add('nova');
        g.appendChild(c);
      });
      box.appendChild(g);
    });
    $('#qtd').textContent = E.minhas.size;
    $('#pts-r').textContent = E.ptsRodada;
    $('#minhas-tot').textContent = E.rodada ? `${E.minhas.size} de ${E.rodada.total}` : '';
    const nova = box.querySelector('.nova'); if (nova) nova.scrollIntoView({ block: 'nearest' });
  }

  function destacarMinha(w) {
    const c = document.querySelector(`.chip-p[data-p="${w}"]`);
    if (!c) return;
    c.scrollIntoView({ block: 'nearest' });
    c.classList.remove('pisca'); void c.offsetWidth; c.classList.add('pisca');
  }

  function carimbo(txt, pts) {
    const ov = $('#ov-acerto');
    $('#acerto-carimbo').textContent = txt; $('#acerto-pts').textContent = pts;
    $('#acerto-detalhe').textContent = '';
    ov.classList.remove('on'); void ov.offsetWidth; ov.classList.add('on');
    FX.flash(); FX.confete(innerWidth / 2, innerHeight * 0.55, 140, 11);
    Som.tocar('acerto');
    setTimeout(() => ov.classList.remove('on'), 1800);
  }

  // ---------------- placar ao vivo dos outros (só a quantidade, nunca as palavras) ----------------
  function renderOutros() {
    const box = $('#outros'); box.textContent = '';
    const outros = E.jogadores.filter((p) => p.id !== E.eu && p.online).sort((a, b) => b.ptsRodada - a.ptsRodada);
    box.classList.toggle('vazio', !outros.length);
    if (!outros.length) { box.innerHTML = '<p class="sozinho">Chame os amigos pelo 🔗 para jogar junto!</p>'; return; }
    outros.forEach((p) => box.appendChild(chipOutro(p)));
  }

  function chipOutro(p) {
    const el = document.createElement('div'); el.className = 'mini'; el.dataset.id = p.id;
    el.style.setProperty('--cor', p.cor);
    const n = document.createElement('span'); n.className = 'mini-nome'; n.textContent = `${p.avatar} ${p.nome}${p.mestra ? ' 🌟' : ''}`;
    const s = document.createElement('span'); s.className = 'mini-st'; s.textContent = `${p.qtd || 0} palavras · ${p.ptsRodada || 0} pts`;
    el.append(n, s);
    return el;
  }

  function progresso(m) {
    const p = E.mapa.get(m.id);
    if (!p) return;
    p.qtd = m.qtd; p.ptsRodada = m.ptsRodada; if (m.mestra) p.mestra = true;
    const velho = document.querySelector(`.mini[data-id="${CSS.escape(m.id)}"]`);
    const novo = chipOutro(p);
    if (velho) velho.replaceWith(novo); else renderOutros();
    novo.classList.add('mexeu');
    if (m.mestra) {
      Som.tocar('outroAcertou');
      toast(`🌟 ${p.avatar} ${p.nome} achou a palavra de 7 letras!`, 'quase');
      const r = novo.getBoundingClientRect(); FX.brilhos(r.left + r.width / 2, r.top + r.height / 2, 16, '#ffd23f');
    }
  }

  function fimRodada(m) {
    E.encerrada = true; E.fimTs = 0;
    limpar();
    $('#tempo').textContent = '0:00';
    $('#barra-tempo').style.width = '0%';
    $('#relogio').classList.remove('urgente');
    aviso('⏰ Tempo esgotado!');
    Som.tocar('fim');
    setTimeout(() => {
      const pf = $('#fim-palavra'); pf.textContent = '';
      [...(m.texto || m.mestra).toUpperCase()].forEach((ch, i) => { const s = document.createElement('span'); s.textContent = ch; s.style.setProperty('--i', i); pf.appendChild(s); });
      $('#fim-rotulo').textContent = `Rodada ${m.daPartida}/${E.rodadasPorPartida} · a palavra de 7 letras era`;
      $('#fim-cat').textContent = `Tema: ${m.categoria}`;
      const ul = $('#fim-lista'); ul.textContent = '';
      if (!m.placar.length) { const li = document.createElement('li'); li.className = 'ninguem'; li.textContent = 'Ninguém montou palavras nesta rodada 😴'; ul.appendChild(li); }
      m.placar.forEach((q, i) => {
        const li = document.createElement('li'); li.style.setProperty('--i', i); li.style.setProperty('--cor', q.cor);
        if (q.id === E.eu) li.classList.add('eu');
        const pos = document.createElement('span'); pos.className = 'pos-f'; pos.textContent = ['🥇', '🥈', '🥉'][i] || `${i + 1}º`;
        const nome = document.createElement('span'); nome.className = 'nm'; nome.textContent = `${q.avatar} ${q.nome}${q.mestra ? ' 🌟' : ''}`;
        const res = document.createElement('span'); res.className = 'tempo'; res.textContent = `${q.qtd} palavra${q.qtd === 1 ? '' : 's'}`;
        const p = document.createElement('span'); p.className = 'p'; p.textContent = `+${q.pts}`;
        li.append(pos, nome, res, p); ul.appendChild(li);
      });
      const maior = m.maior ? ` · Maior: ${m.maior.p}${E.mapa.get(m.maior.id) ? ` (${E.mapa.get(m.maior.id).avatar} ${E.mapa.get(m.maior.id).nome})` : ''}` : '';
      $('#fim-nao').textContent = `A galera achou ${m.achadas} de ${m.total} palavras${maior}`;
      const nin = $('#fim-ninguem'); nin.textContent = '';
      if (m.ninguem.length) {
        const t = document.createElement('p'); t.textContent = 'Ninguém achou:'; nin.appendChild(t);
        m.ninguem.forEach((w) => { const c = document.createElement('span'); c.className = 'chip-p t' + w.length; c.textContent = w; nin.appendChild(c); });
      }
      $('#fim-prox').textContent = m.podio ? '🏆 Pódio da partida a seguir…' : 'Próxima rodada em instantes…';
      $('#ov-fim').classList.add('on');
      barra($('#fim-barra'), m.proxima - 900);
      if (m.placar[0] && m.placar[0].id === E.eu) { FX.confete(innerWidth / 2, innerHeight * 0.3, 90, 10); Som.tocar('outroAcertou'); }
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
        const s = document.createElement('div'); s.className = 's'; s.textContent = `${p.pontos} pts · ${p.palavras} 🔤`;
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
    $('#in-nome').value = ler('jv_nome') || ler('mp_nome') || ler('cl_nome') || ler('cp_nome') || ler('ps_nome') || '';
    $('#form-entrar').addEventListener('submit', (ev) => {
      ev.preventDefault();
      Som.iniciar();
      E.nome = $('#in-nome').value.trim().slice(0, 16);
      if (!E.nome) { $('#in-nome').focus(); return; }
      guardar('mp_nome', E.nome); guardar('jv_nome', E.nome);
      guardar('mp_avatar', E.avatar);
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
      if (navigator.share && matchMedia('(pointer: coarse)').matches) { try { await navigator.share({ title: 'Monta-Palavras ao Vivo', text: 'Bora ver quem monta mais palavras com as mesmas letras!', url }); return; } catch {} }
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
  montarControlesJogo();
  renderMinhas();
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
