// Conversa de voz dentro das salas dos Jogos ao Vivo.
// O áudio vai direto entre os aparelhos (WebRTC, codec Opus com cancelamento de eco e redução de ruído).
// O servidor do jogo só diz quem está na conversa; cada um escolhe se liga o microfone e se ouve os outros.
// Uso no jogo: VozSala.iniciar({ enviar, meuId: () => id, jogador: (id) => ({ nome, avatar, cor }) }),
// repassar as mensagens 'vozes' e 'vozCheia' para VozSala.receber(m) e chamar VozSala.conectou() no 'bemvindo'.
window.VozSala = (() => {
  const ICE = (window.PS_CONFIG && PS_CONFIG.iceServers) || [{ urls: 'stun:stun.l.google.com:19302' }];
  const BITRATE = 40000; // voz bem nítida em Opus sem pesar na internet do celular
  let api = null;
  let peer = null, pid = null, abrindoPeer = null;
  let micStream = null, silencio = null, ctx = null;
  let micOn = false, ouvirOn = false;
  let lista = [], max = 8;
  const chamadas = new Map(); // id do jogador -> { call, audio, nivel, pid }
  const mudos = new Set();    // pessoas que eu silenciei
  const falando = new Set();
  let medidorMic = null;
  const $ = (s) => document.querySelector(s);
  const emVoz = () => micOn || ouvirOn;
  const meuId = () => api?.meuId();

  // ---------- interface ----------
  function montarUI() {
    const css = document.createElement('style');
    css.textContent = `
      .btn-voip { position: relative; }
      .btn-voip.ativo { border-color: rgba(63,242,141,.7); background: rgba(63,242,141,.16); }
      .btn-voip.mudo { border-color: rgba(255,210,63,.6); background: rgba(255,210,63,.12); }
      .btn-voip.falando { box-shadow: 0 0 0 3px rgba(63,242,141,.55), 0 0 16px rgba(63,242,141,.6); }
      .btn-voip .voip-n { position: absolute; top: -5px; right: -5px; min-width: 17px; height: 17px; padding: 0 4px; border-radius: 9px; background: var(--verde, #3ff28d); color: #053d22; font: 900 11px/17px var(--fonte, sans-serif); text-align: center; }
      .btn-voip .voip-n:empty { display: none; }
      .voip-painel { position: fixed; z-index: 80; top: 60px; right: 10px; width: min(320px, calc(100vw - 20px)); padding: 14px; border-radius: 20px; background: linear-gradient(180deg, #2f1866, #1b0d40); border: 1px solid var(--borda, rgba(255,255,255,.13)); box-shadow: 0 18px 50px rgba(5,0,25,.6); color: var(--texto, #fff); font-family: var(--fonte, sans-serif); }
      .voip-painel[hidden] { display: none; }
      .voip-painel h3 { margin: 0 0 10px; font-family: var(--fonte-titulo, sans-serif); font-size: 17px; font-weight: 600; display: flex; align-items: center; gap: 8px; }
      .voip-painel h3 small { margin-left: auto; font-family: var(--fonte, sans-serif); font-size: 12px; color: var(--fraco, #aaa); font-weight: 800; }
      .voip-chave { display: flex; align-items: center; gap: 10px; width: 100%; min-height: 48px; margin-bottom: 8px; padding: 8px 12px; border-radius: 14px; border: 1px solid var(--borda, rgba(255,255,255,.13)); background: rgba(255,255,255,.06); text-align: left; font-weight: 800; font-size: 15px; }
      .voip-chave i { font-style: normal; font-size: 20px; }
      .voip-chave span { flex: 1; }
      .voip-chave small { display: block; font-size: 12px; font-weight: 700; color: var(--fraco, #aaa); }
      .voip-chave b { width: 42px; height: 24px; border-radius: 12px; background: rgba(255,255,255,.18); position: relative; transition: background .2s; flex: none; }
      .voip-chave b::after { content: ''; position: absolute; top: 3px; left: 3px; width: 18px; height: 18px; border-radius: 50%; background: #fff; transition: transform .2s; }
      .voip-chave.on b { background: var(--verde, #3ff28d); }
      .voip-chave.on b::after { transform: translateX(18px); }
      .voip-lista { list-style: none; margin: 6px 0 0; padding: 0; display: flex; flex-direction: column; gap: 5px; max-height: 40vh; overflow-y: auto; }
      .voip-lista li { display: flex; align-items: center; gap: 9px; padding: 6px 8px; border-radius: 12px; background: rgba(255,255,255,.05); font-weight: 800; font-size: 14px; border-left: 3px solid var(--cor, transparent); }
      .voip-lista .av { display: grid; place-items: center; width: 32px; height: 32px; border-radius: 10px; background: rgba(255,255,255,.1); font-size: 18px; transition: box-shadow .15s; }
      .voip-lista li.falando .av { box-shadow: 0 0 0 3px var(--verde, #3ff28d), 0 0 12px rgba(63,242,141,.7); }
      .voip-lista .nm { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
      .voip-lista .est { font-size: 12px; color: var(--fraco, #aaa); }
      .voip-lista button { width: 34px; height: 34px; border-radius: 10px; border: 1px solid var(--borda, rgba(255,255,255,.13)); background: rgba(255,255,255,.06); padding: 0; font-size: 16px; }
      .voip-lista button.calado { background: rgba(255,77,109,.25); }
      .voip-vazio { margin: 6px 0 0; color: var(--fraco, #aaa); font-size: 13px; font-weight: 700; text-align: center; }
      .voip-nota { margin: 10px 0 0; color: var(--fraco, #aaa); font-size: 12px; font-weight: 700; line-height: 1.35; }
      .voip-erro { margin: 0 0 8px; padding: 8px 10px; border-radius: 10px; background: rgba(255,77,109,.2); color: #ffd0d8; font-size: 13px; font-weight: 800; }
      .voip-erro:empty { display: none; }
      @media (max-width: 560px) { #btn-tela { display: none !important; } }
    `;
    document.head.appendChild(css);

    const b = document.createElement('button');
    b.type = 'button'; b.className = 'btn-icone btn-voip'; b.id = 'btn-voip';
    b.title = 'Conversa de voz'; b.setAttribute('aria-label', 'Conversa de voz');
    b.innerHTML = '<span class="ic">🎙️</span><span class="voip-n"></span>';
    const acoes = document.querySelector('.topo .acoes');
    acoes?.insertBefore(b, acoes.querySelector('#btn-convidar') || acoes.firstChild);

    const p = document.createElement('div');
    p.className = 'voip-painel'; p.id = 'voip-painel'; p.hidden = true;
    p.setAttribute('role', 'dialog'); p.setAttribute('aria-label', 'Conversa de voz');
    p.innerHTML = `
      <h3>🎙️ Conversa de voz <small id="voip-qtd"></small></h3>
      <p class="voip-erro" id="voip-erro"></p>
      <button type="button" class="voip-chave" id="voip-mic"><i>🎙️</i><span>Meu microfone<small>Os outros ouvem você</small></span><b></b></button>
      <button type="button" class="voip-chave" id="voip-ouvir"><i>🎧</i><span>Ouvir a sala<small>Você ouve quem está falando</small></span><b></b></button>
      <ul class="voip-lista" id="voip-lista"></ul>
      <p class="voip-vazio" id="voip-vazio">Ninguém na conversa ainda. Ligue o microfone para começar!</p>
      <p class="voip-nota">Até ${max} pessoas por sala. Use fone de ouvido para não dar eco. A voz vai direto entre os aparelhos e não é gravada.</p>`;
    document.body.appendChild(p);

    b.addEventListener('click', (ev) => { ev.stopPropagation(); p.hidden = !p.hidden; if (!p.hidden) render(); });
    document.addEventListener('pointerdown', (ev) => { if (!p.hidden && !p.contains(ev.target) && ev.target !== b && !b.contains(ev.target)) p.hidden = true; });
    $('#voip-mic').addEventListener('click', () => ligarMic(!micOn));
    $('#voip-ouvir').addEventListener('click', () => ligarOuvir(!ouvirOn));
  }

  function erro(txt) { const e = $('#voip-erro'); if (e) e.textContent = txt || ''; }

  function render() {
    const b = $('#btn-voip'); if (!b) return;
    const outros = lista.filter((v) => v.id !== meuId());
    b.classList.toggle('ativo', micOn);
    b.classList.toggle('mudo', !micOn && ouvirOn);
    b.classList.toggle('falando', micOn && falando.has('eu'));
    b.querySelector('.ic').textContent = micOn ? '🎙️' : ouvirOn ? '🎧' : '🎙️';
    b.querySelector('.voip-n').textContent = lista.length ? String(lista.length) : '';
    b.title = micOn ? 'Microfone ligado' : ouvirOn ? 'Ouvindo a sala (microfone desligado)' : `Conversa de voz${lista.length ? ` (${lista.length} na conversa)` : ''}`;
    const p = $('#voip-painel'); if (!p || p.hidden) return;
    $('#voip-mic').classList.toggle('on', micOn);
    $('#voip-ouvir').classList.toggle('on', ouvirOn);
    $('#voip-qtd').textContent = `${lista.length}/${max}`;
    const ul = $('#voip-lista'); ul.textContent = '';
    $('#voip-vazio').hidden = lista.length > 0;
    lista.forEach((v) => {
      const eu = v.id === meuId();
      const j = (api && api.jogador(v.id)) || {};
      const li = document.createElement('li');
      li.style.setProperty('--cor', j.cor || 'transparent');
      li.classList.toggle('falando', falando.has(eu ? 'eu' : v.id));
      const av = document.createElement('span'); av.className = 'av'; av.textContent = j.avatar || '🙂';
      const nm = document.createElement('span'); nm.className = 'nm'; nm.textContent = (j.nome || 'Alguém') + (eu ? ' (você)' : '');
      const est = document.createElement('span'); est.className = 'est';
      const c = chamadas.get(v.id);
      est.textContent = !v.mic ? '🎧 só ouvindo' : eu ? '🎙️' : (emVoz() && !c?.audio ? '⏳' : '🎙️');
      li.append(av, nm, est);
      if (!eu && v.mic) {
        const bt = document.createElement('button'); bt.type = 'button';
        const calado = mudos.has(v.id);
        bt.textContent = calado ? '🔇' : '🔈'; bt.className = calado ? 'calado' : '';
        bt.title = calado ? 'Voltar a ouvir esta pessoa' : 'Silenciar esta pessoa só para você';
        bt.onclick = () => { if (mudos.has(v.id)) mudos.delete(v.id); else mudos.add(v.id); aplicarVolume(); render(); };
        li.appendChild(bt);
      }
      ul.appendChild(li);
    });
    if (!emVoz() && outros.length) $('#voip-vazio').hidden = true;
  }

  // ---------- áudio local ----------
  function contexto() {
    if (!ctx) { const C = window.AudioContext || window.webkitAudioContext; ctx = new C(); }
    if (ctx.state === 'suspended') ctx.resume().catch(() => {});
    return ctx;
  }
  function streamSilencio() {
    if (!silencio) silencio = contexto().createMediaStreamDestination().stream;
    return silencio;
  }
  const streamLocal = () => (micOn && micStream ? micStream : streamSilencio());

  async function abrirMic() {
    if (!navigator.mediaDevices?.getUserMedia) throw new Error('sem-suporte');
    micStream = await navigator.mediaDevices.getUserMedia({
      audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true, channelCount: 1, sampleRate: 48000 },
      video: false,
    });
    medidorMic = medidor(micStream, 'eu');
  }
  function fecharMic() {
    medidorMic?.parar(); medidorMic = null; falando.delete('eu');
    micStream?.getTracks().forEach((t) => t.stop());
    micStream = null;
  }

  // mede o volume para mostrar quem está falando
  function medidor(stream, chave) {
    let fonte, an, t;
    try {
      const c = contexto();
      fonte = c.createMediaStreamSource(stream); an = c.createAnalyser(); an.fftSize = 512;
      fonte.connect(an);
    } catch { return { parar() {} }; }
    const buf = new Uint8Array(an.fftSize);
    let ultimo = 0;
    t = setInterval(() => {
      an.getByteTimeDomainData(buf);
      let s = 0; for (const v of buf) s += (v - 128) * (v - 128);
      const rms = Math.sqrt(s / buf.length);
      const agora = Date.now();
      if (rms > 6) ultimo = agora;
      const fala = agora - ultimo < 350;
      if (fala !== falando.has(chave)) { if (fala) falando.add(chave); else falando.delete(chave); render(); }
    }, 120);
    return { parar() { clearInterval(t); try { fonte.disconnect(); } catch {} } };
  }

  // ---------- conexões ----------
  function tentarPeer() {
    return new Promise((ok, falha) => {
      try { peer?.destroy(); } catch {}
      const p = new Peer({ config: { iceServers: ICE }, debug: 0 });
      peer = p;
      const limite = setTimeout(() => { try { p.destroy(); } catch {} falha(new Error('tempo')); }, 12000);
      p.on('open', (id) => { clearTimeout(limite); pid = id; ok(); });
      p.on('call', atender);
      p.on('disconnected', () => { if (!p.destroyed && peer === p) setTimeout(() => { try { p.reconnect(); } catch {} }, 300); });
      p.on('error', (e) => { if (e.type === 'peer-unavailable') return; if (!p.open) { clearTimeout(limite); try { p.destroy(); } catch {} falha(e); } });
    });
  }

  // abre a ligação de voz com o servidor de sinalização (tenta algumas vezes: às vezes ele demora a aceitar)
  function abrirPeer() {
    if (peer && !peer.destroyed && peer.open) return Promise.resolve();
    if (abrindoPeer) return abrindoPeer;
    abrindoPeer = (async () => {
      let ultimo;
      for (const espera of [0, 800, 2000]) {
        if (espera) await new Promise((r) => setTimeout(r, espera));
        try { await tentarPeer(); return; } catch (e) { ultimo = e; }
      }
      throw ultimo;
    })().finally(() => { abrindoPeer = null; });
    return abrindoPeer;
  }

  function avisarServidor() {
    if (!api) return;
    if (emVoz() && peer?.open) api.enviar({ t: 'voz', on: true, pid, mic: micOn });
    else if (!emVoz()) api.enviar({ t: 'voz', on: false });
  }

  function sincronizar() {
    if (!emVoz() || !peer?.open) return;
    const eu = meuId();
    const ids = new Set();
    for (const v of lista) {
      if (v.id === eu) continue;
      ids.add(v.id);
      const c = chamadas.get(v.id);
      if (c && c.pid !== v.pid) { fecharChamada(v.id); }
      // quem tem o id menor liga; o outro atende (evita ligarem os dois ao mesmo tempo)
      // ninguém dos dois fala: não precisa de ligação
      const euFalo = micOn;
      if (!chamadas.has(v.id) && eu < v.id && (euFalo || v.mic)) ligar(v);
    }
    for (const id of [...chamadas.keys()]) if (!ids.has(id)) fecharChamada(id);
    render();
  }

  function ligar(v) {
    try {
      const call = peer.call(v.pid, streamLocal(), { metadata: { id: meuId() } });
      if (call) registrar(v.id, v.pid, call);
    } catch {}
  }

  function atender(call) {
    const id = call.metadata?.id;
    const v = lista.find((x) => x.id === id && x.pid === call.peer);
    if (!emVoz() || !v) { try { call.close(); } catch {} return; }
    if (chamadas.has(id)) fecharChamada(id);
    call.answer(streamLocal());
    registrar(id, v.pid, call);
  }

  function registrar(id, pidOutro, call) {
    const c = { call, audio: null, nivel: null, pid: pidOutro, desde: Date.now() };
    chamadas.set(id, c);
    call.on('stream', (s) => {
      if (chamadas.get(id) !== c) return;
      if (!c.audio) {
        const a = document.createElement('audio');
        a.autoplay = true; a.setAttribute('playsinline', ''); a.style.display = 'none';
        document.body.appendChild(a);
        c.audio = a;
      }
      c.audio.srcObject = s;
      c.audio.play().catch(() => {});
      c.nivel?.parar(); c.nivel = medidor(s, id);
      ajustarQualidade(call);
      aplicarVolume(); render();
    });
    const fim = () => {
      if (chamadas.get(id) !== c) return;
      fecharChamada(id);
      // caiu: quem liga tenta de novo daqui a pouco, se a pessoa ainda estiver na conversa
      if (emVoz() && meuId() < id) setTimeout(sincronizar, 2500);
    };
    call.on('close', fim);
    call.on('error', fim);
    try {
      call.peerConnection?.addEventListener('iceconnectionstatechange', () => {
        const st = call.peerConnection.iceConnectionState;
        if (st === 'failed') { try { call.close(); } catch {} fim(); }
      });
    } catch {}
    // não conectou em 20 s: desiste e tenta de novo
    setTimeout(() => { if (chamadas.get(id) === c && !c.audio) { try { call.close(); } catch {} fim(); } }, 20000);
  }

  function ajustarQualidade(call) {
    try {
      for (const s of call.peerConnection.getSenders()) {
        if (s.track && s.track.kind !== 'audio') continue;
        const p = s.getParameters();
        if (!p.encodings || !p.encodings.length) p.encodings = [{}];
        p.encodings[0].maxBitrate = BITRATE;
        s.setParameters(p).catch(() => {});
      }
    } catch {}
  }

  function fecharChamada(id) {
    const c = chamadas.get(id); if (!c) return;
    chamadas.delete(id);
    try { c.call.close(); } catch {}
    c.nivel?.parar(); falando.delete(id);
    if (c.audio) { c.audio.srcObject = null; c.audio.remove(); }
  }

  // troca o que está sendo enviado (microfone ou silêncio) sem refazer as ligações
  function trocarFaixa() {
    const faixa = streamLocal().getAudioTracks()[0] || null;
    for (const c of chamadas.values()) {
      try {
        const s = c.call.peerConnection?.getSenders().find((x) => !x.track || x.track.kind === 'audio');
        s?.replaceTrack(faixa);
      } catch {}
    }
  }

  function aplicarVolume() {
    for (const [id, c] of chamadas) if (c.audio) c.audio.muted = !ouvirOn || mudos.has(id);
  }

  async function ligarMic(on) {
    erro('');
    contexto();
    if (on) {
      try { await abrirMic(); }
      catch (e) {
        erro(e.message === 'sem-suporte' ? 'Este navegador não deixa usar o microfone.' : 'Não deu para usar o microfone. Permita o acesso ao microfone para este site e tente de novo.');
        return render();
      }
      const entrando = !emVoz();
      micOn = true;
      if (entrando) ouvirOn = true; // quem entra falando também ouve
    } else { micOn = false; fecharMic(); }
    await mudouEstado();
  }

  async function ligarOuvir(on) {
    erro('');
    contexto();
    ouvirOn = on;
    // destrava o áudio dos elementos no celular (precisa de um toque)
    for (const c of chamadas.values()) c.audio?.play().catch(() => {});
    await mudouEstado();
  }

  async function mudouEstado() {
    if (emVoz()) {
      try { await abrirPeer(); }
      catch { erro('Não deu para conectar a voz. Verifique a internet e tente de novo.'); micOn = false; ouvirOn = false; fecharMic(); return render(); }
      trocarFaixa();
      aplicarVolume();
      avisarServidor();
      sincronizar();
    } else {
      avisarServidor();
      for (const id of [...chamadas.keys()]) fecharChamada(id);
      try { peer?.destroy(); } catch {}
      peer = null;
    }
    render();
  }

  // ---------- integração com o jogo ----------
  return {
    iniciar(opcoes) {
      api = opcoes;
      if (!window.RTCPeerConnection || !window.Peer) return;
      montarUI();
      addEventListener('pagehide', () => { if (emVoz()) { try { api.enviar({ t: 'voz', on: false }); } catch {} } });
    },
    receber(m) {
      if (m.t === 'vozCheia') {
        erro(`A conversa de voz desta sala está cheia (máximo de ${m.max}).`);
        micOn = false; ouvirOn = false; fecharMic();
        for (const id of [...chamadas.keys()]) fecharChamada(id);
        $('#voip-painel') && ($('#voip-painel').hidden = false);
        return render();
      }
      if (m.t !== 'vozes') return;
      lista = m.lista || []; max = m.max || max;
      sincronizar();
      render();
    },
    // reconectou ao servidor do jogo: volta para a conversa se estava nela
    conectou() { if (emVoz()) avisarServidor(); render(); },
    atualizar: render,
  };
})();
