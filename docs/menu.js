// Menu dos Jogos ao Vivo: escolhe o jogo e mostra ao vivo quantas pessoas estão em cada um.
(() => {
  const $ = (s) => document.querySelector(s);
  const params = new URLSearchParams(location.search);
  const SERVIDOR = params.get('srv') || PS_CONFIG.servidor;
  const AVATARES = ['🦊', '🐼', '🐸', '🦁', '🐯', '🐵', '🦄', '🐙', '🐧', '🐨', '🐰', '🦉', '🐢', '🦖', '🐳', '🦜', '🐝', '🦋', '👽', '🤖', '👻', '🎃', '🐶', '🐱'];
  const guardar = (k, v) => { try { localStorage.setItem(k, v); } catch {} };
  const ler = (k) => { try { return localStorage.getItem(k); } catch { return null; } };

  const JOGOS = [
    { id: 'lua', nome: 'Lua ao Vivo', desc: 'Robôs com IA colonizam a Lua sozinhos, 24 h por dia. Assista pela câmera deles!', cor: '#9fc4ff', tag: 'Novo!', assistir: true },
    { id: 'rumo-ao-topo', nome: 'Rumo ao Topo', desc: 'Quiz ao vivo: 15 perguntas até 1 milhão. Quem chega mais alto?', cor: '#ffcf4a', tag: 'Quiz' },
    { id: 'palavra-secreta', nome: 'Palavra Secreta', desc: 'As letras vão aparecendo: seja o primeiro a adivinhar a palavra!', cor: '#ff4fa3', tag: 'Adivinhe' },
    { id: 'caca-palavras', nome: 'Caça-Palavras', desc: 'A mesma grade para todos: quem acha mais palavras primeiro?', cor: '#29d8ff', tag: 'Procure' },
    { id: 'cinco-letras', nome: 'Cinco Letras', desc: 'Descubra a palavra de 5 letras em 6 tentativas, junto com a galera.', cor: '#3ff28d', tag: 'Deduza' },
    { id: 'monta-palavras', nome: 'Monta-Palavras', desc: 'As mesmas 7 letras para todos: monte o máximo de palavras em 2 min.', cor: '#ffd23f', tag: 'Monte' },
    { id: 'palavras-cruzadas', nome: 'Palavras Cruzadas', desc: 'Cooperativo: a galera resolve a cruzadinha junta e vai passando de fase.', cor: '#b48cff', tag: 'Coop' },
  ];

  // ---------- perfil compartilhado por todos os jogos ----------
  const prefixos = ['ps', 'cp', 'cl', 'mp', 'pc', 'rt'];
  const nomeSalvo = () => ler('jv_nome') || prefixos.map((p) => ler(p + '_nome')).find(Boolean) || '';
  let avatar = ler('jv_avatar') || prefixos.map((p) => ler(p + '_avatar')).find(Boolean) || AVATARES[(Math.random() * AVATARES.length) | 0];

  function montarPerfil() {
    const inp = $('#in-nome'), bAv = $('#perfil-av'), box = $('#avatares');
    inp.value = nomeSalvo();
    bAv.textContent = avatar;
    const salvarNome = () => { const n = inp.value.trim().slice(0, 16); if (n) guardar('jv_nome', n); atualizarLinks(); };
    inp.addEventListener('input', salvarNome);
    inp.addEventListener('keydown', (ev) => { if (ev.key === 'Enter') inp.blur(); });
    AVATARES.forEach((a) => {
      const b = document.createElement('button');
      b.type = 'button'; b.textContent = a; b.setAttribute('role', 'radio'); b.setAttribute('aria-checked', a === avatar);
      b.onclick = () => {
        avatar = a; guardar('jv_avatar', a); bAv.textContent = a;
        box.querySelectorAll('button').forEach((x) => x.setAttribute('aria-checked', x === b));
        box.hidden = true; bAv.classList.remove('aberto');
      };
      box.appendChild(b);
    });
    bAv.onclick = () => { box.hidden = !box.hidden; bAv.classList.toggle('aberto', !box.hidden); };
    guardar('jv_avatar', avatar);
  }

  // ---------- cartões dos jogos ----------
  function montarJogos() {
    const box = $('#jogos');
    JOGOS.forEach((j, i) => {
      const a = document.createElement('a');
      a.className = 'jogo'; a.id = 'jogo-' + j.id; a.style.setProperty('--cor', j.cor); a.style.setProperty('--i', i);
      a.innerHTML = `
        <img class="jogo-ic" src="${j.id}/icones/icone-192.png" alt="" width="72" height="72" loading="lazy">
        <span class="jogo-info">
          <span class="jogo-tag"></span>
          <b class="jogo-nome"></b>
          <span class="jogo-desc"></span>
          <span class="jogo-on"><i class="ponto"></i><span class="on-txt">…</span><span class="on-avs"></span></span>
        </span>
        <span class="jogo-ir" aria-hidden="true">▶</span>`;
      a.querySelector('.jogo-tag').textContent = j.tag;
      a.querySelector('.jogo-nome').textContent = j.nome;
      a.querySelector('.jogo-desc').textContent = j.desc;
      a.setAttribute('aria-label', `${j.nome}: ${j.desc}`);
      box.appendChild(a);
    });
    atualizarLinks();
  }

  function atualizarLinks() {
    const temNome = !!$('#in-nome').value.trim();
    JOGOS.forEach((j) => {
      const q = new URLSearchParams();
      if (params.get('srv')) q.set('srv', SERVIDOR);
      if (temNome) q.set('entrar', '1'); // o jogo já entra com o apelido escolhido aqui
      const qs = q.toString();
      $('#jogo-' + j.id).href = `${j.id}/${qs ? '?' + qs : ''}`;
    });
  }

  function mostrarContagem(m) {
    let total = 0;
    JOGOS.forEach((j) => {
      const c = m.jogos[j.id] || { online: 0, avatares: [] };
      total += c.online;
      const el = $('#jogo-' + j.id);
      const antes = Number(el.dataset.on || -1);
      el.dataset.on = c.online;
      el.classList.toggle('com-gente', c.online > 0);
      el.querySelector('.on-txt').textContent = j.assistir
        ? (c.online === 0 ? 'Os robôs estão trabalhando: venha ver!' : c.online === 1 ? '1 pessoa assistindo agora' : `${c.online} pessoas assistindo agora`)
        : (c.online === 0 ? 'Ninguém jogando: comece a partida!' : c.online === 1 ? '1 pessoa jogando agora' : `${c.online} pessoas jogando agora`);
      el.querySelector('.on-avs').textContent = c.avatares.join('');
      if (antes >= 0 && c.online !== antes) { const on = el.querySelector('.jogo-on'); on.classList.remove('mudou'); void on.offsetWidth; on.classList.add('mudou'); }
    });
    $('#total').textContent = total;
    $('#pill-total').classList.add('ok');
    // os mais cheios primeiro chamam atenção, mas a ordem fixa ajuda quem já conhece: só destaca
    status('');
  }

  function semContagem(txt) {
    JOGOS.forEach((j) => { const el = $('#jogo-' + j.id); el.classList.remove('com-gente'); el.querySelector('.on-txt').textContent = j.assistir ? 'Toque para assistir' : 'Toque para jogar'; el.querySelector('.on-avs').textContent = ''; });
    $('#total').textContent = '–';
    $('#pill-total').classList.remove('ok');
    status(txt);
  }

  function status(txt) { $('#status').textContent = txt; }

  // ---------- conexão com o servidor (só para contar) ----------
  let peer = null, conn = null, pingT = null, ultimo = 0, tentativa = null;
  function conectar() {
    clearTimeout(tentativa);
    if (document.hidden) return;
    if (conn && conn.open) return;
    if (!peer || peer.destroyed) {
      peer = new Peer({ config: { iceServers: PS_CONFIG.iceServers }, debug: 0 });
      peer.on('open', abrir);
      peer.on('error', (e) => { semContagem(e.type === 'peer-unavailable' ? '😴 Servidor dos jogos offline no momento. Tentando de novo…' : '📡 Sem conexão. Tentando de novo…'); agendar(2500); });
      peer.on('disconnected', () => { if (!peer.destroyed) setTimeout(() => { try { peer.reconnect(); } catch {} }, 200); });
    } else if (peer.open) abrir();
    else agendar(1000);
  }
  function abrir() {
    if (conn && conn.open) return;
    const c = conn = peer.connect(SERVIDOR, { serialization: 'raw', reliable: true });
    const limite = setTimeout(() => { if (!c.open) { try { c.close(); } catch {} semContagem('O servidor não respondeu. Tentando de novo…'); agendar(1500); } }, 8000);
    c.on('open', () => {
      clearTimeout(limite);
      ultimo = Date.now();
      c.send(JSON.stringify({ t: 'assistir' }));
      clearInterval(pingT);
      pingT = setInterval(() => {
        if (Date.now() - ultimo > 15000) { try { c.close(); } catch {} return; }
        try { c.send(JSON.stringify({ t: 'ping', c: Date.now() })); } catch {}
      }, 5000);
    });
    c.on('data', (d) => { let m; try { m = JSON.parse(d); } catch { return; } ultimo = Date.now(); if (m.t === 'contagem') mostrarContagem(m); });
    const caiu = () => { if (c !== conn) return; clearInterval(pingT); conn = null; semContagem('Conexão perdida. Reconectando…'); agendar(300); };
    c.on('close', caiu); c.on('error', caiu);
  }
  function agendar(ms) { clearTimeout(tentativa); tentativa = setTimeout(conectar, ms); }
  // aba escondida: larga a conexão; voltou: reconecta e atualiza na hora
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) { clearInterval(pingT); const c = conn; conn = null; try { c && c.close(); } catch {} }
    else conectar();
  });
  addEventListener('pageshow', (ev) => { if (ev.persisted) conectar(); });
  addEventListener('online', conectar);

  // ---------- instalar como app (PWA) ----------
  function ligarInstalacao() {
    const instalado = () => matchMedia('(display-mode: standalone)').matches || matchMedia('(display-mode: fullscreen)').matches || navigator.standalone === true;
    if ('serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost' || location.hostname === '127.0.0.1')) {
      addEventListener('load', () => navigator.serviceWorker.register('sw.js').catch(() => {}));
    }
    const ua = navigator.userAgent;
    const ios = /iPhone|iPad|iPod/i.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1);
    const celular = ios || /Android/i.test(ua) || matchMedia('(pointer: coarse)').matches;
    const b = $('#btn-instalar');
    let pedido = null;
    if (instalado()) return;
    addEventListener('beforeinstallprompt', (ev) => { ev.preventDefault(); pedido = ev; b.hidden = false; });
    addEventListener('appinstalled', () => { pedido = null; b.hidden = true; });
    if (ios) b.hidden = false;
    else if (celular) setTimeout(() => { if (!instalado()) b.hidden = false; }, 2500);
    const passos = (lista) => { $('#inst-passos').innerHTML = lista.map((t) => `<li><span>${t}</span></li>`).join(''); $('#ov-instalar').classList.add('on'); };
    const icoIos = '<svg class="ico-ios" viewBox="0 0 24 24" width="18" height="18" aria-label="ícone compartilhar"><path d="M12 3v12M7.5 7.5 12 3l4.5 4.5M8 10H6a1 1 0 0 0-1 1v9a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1v-9a1 1 0 0 0-1-1h-2" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>';
    b.onclick = async () => {
      if (pedido) { const ev = pedido; pedido = null; try { ev.prompt(); await ev.userChoice; } catch {} return; }
      if (ios) {
        const safari = !/CriOS|FxiOS|EdgiOS|OPiOS/i.test(ua);
        return passos([
          safari ? `Toque no botão <b>Compartilhar</b> ${icoIos} na barra do Safari` : `Toque no botão <b>Compartilhar</b> ${icoIos} do navegador (ou abra este site no <b>Safari</b>)`,
          'Role e escolha <b>Adicionar à Tela de Início</b> ➕',
          'Toque em <b>Adicionar</b>: o ícone aparece junto dos seus apps',
        ]);
      }
      passos([
        'Abra o <b>menu do navegador</b> (⋮ ou ☰, no canto da tela)',
        'Toque em <b>Instalar app</b> ou <b>Adicionar à tela inicial</b>',
        'Confirme: o ícone aparece junto dos seus apps',
      ]);
    };
    $('#btn-inst-ok').onclick = () => $('#ov-instalar').classList.remove('on');
    $('#ov-instalar').onclick = (ev) => { if (ev.target.id === 'ov-instalar') ev.currentTarget.classList.remove('on'); };
  }

  montarPerfil();
  montarJogos();
  ligarInstalacao();
  conectar();
})();
