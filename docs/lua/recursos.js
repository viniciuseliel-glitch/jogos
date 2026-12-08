// Lua ao Vivo — recursos de quem assiste: batismo, pedidos da Terra, Sinal da Terra, tripulação, álbum de minerais,
// ficha do robô, crateras com nome, replay acelerado (com vídeo) e avisos no celular.
import * as THREE from 'three';
import { DEPOSITOS } from './mundo.js?v=6';
import { ROBOS, MINERAIS, ESTRUTURAS } from './dados.js?v=6';
import { geoPedra } from './modelos.js?v=4';

let X = null; // contexto vindo do app.js
const $ = (s) => document.querySelector(s);
const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const nf = (v, c = 0) => (+v || 0).toFixed(c).replace('.', ',');
const mmss = (s) => { s = Math.max(0, Math.round(s)); const h = Math.floor(s / 3600), m = Math.floor(s / 60) % 60, ss = s % 60; return h ? `${h}h${String(m).padStart(2, '0')}` : `${m}:${String(ss).padStart(2, '0')}`; };
const idade = (s) => s < 3600 ? `${Math.max(1, Math.round(s / 60))} min` : s < 86400 ? `${Math.round(s / 3600)} h` : `${Math.floor(s / 86400)} ${Math.floor(s / 86400) === 1 ? 'dia' : 'dias'}`;

export const R = { bat: null, batAte: 0, meuBat: '', sinal: null, sinalAte: 0, trip: null, nomes: {}, replay: null };

export function iniciarRecursos(ctx) {
  X = ctx;
  montarBatismo();
  montarSinal();
  montarFolhas();
}

// ---------------- mensagens do servidor ----------------
export function receberRecurso(m) {
  switch (m.t) {
    case 'lua_ini_traf': X.cena()?.carregarTrafego(m.b); return true;
    case 'lua_ini_rastro': X.cena()?.carregarRastros(m.b); return true;
    case 'lua_bat': return receberBat(m), true;
    case 'lua_bat_erro': erroBat(m.txt); return true;
    case 'lua_sinal': R.sinal = m.s; R.sinalEm = performance.now(); hudSinal(); return true;
    case 'lua_trip': R.trip = m; if (X.aba() === 'trip') renderTripulacao(); return true;
    case 'lua_nome': R.nomes[m.n.id] = m.n; return true;
    case 'lua_push': if (!m.ok) { R.push = false; guardarPush(false); X.aviso('🔕', 'Não deu para ligar os avisos neste aparelho.', '', 4000); } atualizarAvisos(); return true;
  }
  return false;
}
export function bemvindoRecursos(L) {
  const c = X.cena();
  for (const im of L.impactos || []) c.adicionarImpacto(im, false);
  R.nomes = L.nomes || {};
  R.sinal = L.sinal || null; R.sinalEm = performance.now();
  R.vapid = L.vapid || null;
  if (R.vapid && lerPush()) inscreverPush(false); // renova a inscrição a cada visita
  receberBat({ b: L.bat || null, inicio: 1 });
  hudSinal(); hudMissao();
}
export function mudancasRecursos(m) {
  if (m.tr) { const c = X.cena(); for (let k = 0; k < m.tr.length; k += 3) c.setTrafego(m.tr[k], m.tr[k + 1], m.tr[k + 2]); }
}
export function efeitoRecurso(fx) {
  const c = X.cena(), Rs = X.E.resumo;
  switch (fx.tipo) {
    case 'impacto': c.adicionarImpacto(fx.im, true); X.vibrar([60, 40, 220]); return true;
    case 'chuva':
      if (Rs) Rs.chuva = fx.fase === 'fim' ? null : { ini: fx.ini, fim: fx.fim };
      if (fx.fase === 'ini') X.aviso('🌠', '<b>Chuva de meteoros!</b> Olhe para o céu: estrelas cadentes riscando a Lua.', 'ouro', 7000);
      return true;
    case 'impulso':
      if (Rs) Rs.impulso = fx.fase === 'fim' ? null : { ini: fx.ini, fim: fx.fim };
      if (fx.fase === 'ini') { c.fx(fx); X.aviso('📡', '<b>Sinal da Terra recebido!</b> Robôs 35% mais rápidos por 3 minutos. Valeu, galera!', 'ouro', 7000); X.confete(); }
      hudSinal(); return true;
    case 'missao': {
      if (fx.fase === 'nova') setTimeout(() => { const M = X.E.resumo?.missao; if (M) X.aviso('📨', `<b>Pedido da Terra:</b> ${esc(M.txt)} em 4 horas.`, 'ouro', 8000); }, 2500);
      else if (fx.fase === 'ok') { X.aviso('🎖️', '<b>Pedido da Terra cumprido!</b> Uma cápsula de suprimentos está descendo.', 'ouro', 8000); X.confete(); }
      return true;
    }
    case 'roboDia': return true;
  }
  return false;
}
// chamado a cada 250 ms
export function hudRecursos() {
  hudMissao(); hudSinal(); hudBatTempo();
  const Rs = X.E.resumo, c = X.cena(), t = X.tmAgora();
  if (c && Rs) { c.chuvaAte = Rs.chuva ? Rs.chuva.fim : 0; c.impulsoAte = Rs.impulso ? Rs.impulso.fim : 0; }
  if (Rs?.impulso && t < Rs.impulso.fim) document.body.classList.add('impulso'); else document.body.classList.remove('impulso');
}

// ---------------- pedido da Terra ----------------
function hudMissao() {
  const el = $('#p-missao'); if (!el) return;
  const M = X.E.resumo?.missao;
  if (!M) { el.hidden = true; return; }
  const f = Math.min(1, M.feito / M.alvo), falta = M.fim - X.tmAgora();
  el.hidden = false;
  const html = `${M.ic} <span class="mis-txt">${esc(M.txt)} · </span><b>${Math.round(f * 100)}%</b><span class="mis-t"> · ${mmss(falta)}</span><i style="width:${f * 100}%"></i>`;
  if (el.dataset.html !== html) { el.innerHTML = html; el.dataset.html = html; el.title = `Pedido da Terra: ${M.txt}`; }
}
export function htmlMissao() {
  const M = X.E.resumo?.missao; if (!M) return '';
  const f = Math.min(1, M.feito / M.alvo);
  const fmt = (v) => M.passo < 1 ? nf(v, 1) : Math.floor(v);
  return `<h3>Pedido da Terra</h3><div class="missao-cx"><span class="mis-ic">${M.ic}</span><div><b>${esc(M.txt)}</b><small>${fmt(M.feito)} de ${fmt(M.alvo)} · prazo em ${mmss(M.fim - X.tmAgora())} · recompensa: cápsula de suprimentos</small><div class="barra ouro"><i style="width:${f * 100}%"></i></div></div></div>`;
}

// ---------------- batismo ----------------
function montarBatismo() {
  $('#bat-pill').onclick = () => abrirBat(true);
  $('#bat-folha').addEventListener('click', (ev) => {
    if (ev.target.id === 'bat-folha' || ev.target.closest('[data-fechar]')) return abrirBat(false);
    const v = ev.target.closest('[data-voto]');
    if (v) { R.meuBat = v.dataset.voto; X.enviar({ t: 'batVoto', nome: v.dataset.voto }); renderBat(); }
  });
  $('#bat-folha').addEventListener('submit', (ev) => {
    ev.preventDefault();
    const inp = $('#bat-nome'), n = inp.value.trim();
    if (n.length < 2) return erroBat('Escreva um nome com pelo menos 2 letras.');
    R.meuBat = n; X.enviar({ t: 'batizar', nome: n }); inp.value = ''; inp.blur();
  });
}
function receberBat(m) {
  const antes = R.bat;
  R.bat = m.b;
  if (m.b) R.batAte = performance.now() + m.b.resta * 1000;
  if (m.b && (m.novo || (!antes && !m.inicio))) {
    R.meuBat = '';
    const tit = m.b.tipo === 'robo' ? `Nasceu um ${esc(m.b.desc)}! Ajude a escolher o nome dele.` : `Os robôs acharam uma ${esc(m.b.desc)}. Que nome ela vai ter?`;
    X.aviso(m.b.tipo === 'robo' ? '🍼' : '🏷️', `<b>Batismo!</b> ${tit} <u>Toque aqui</u>`, 'ouro toque', 9000, () => abrirBat(true));
    X.som?.('batismo');
  }
  if (m.res) {
    X.aviso(m.res.tipo === 'robo' ? '🍼' : '🏷️', m.res.por ? `<b>${m.res.tipo === 'robo' ? 'O robô novo' : 'A cratera'} agora se chama ${esc(m.res.tipo === 'robo' ? m.res.nome : 'Cratera ' + m.res.nome)}</b>, sugestão de ${esc(m.res.por)}.` : `Ninguém sugeriu nome: ficou <b>${esc(m.res.tipo === 'robo' ? m.res.nome : 'Cratera ' + m.res.nome)}</b>.`, 'ouro', 7000);
    if (m.res.por && m.res.nome === R.meuBat) X.confete();
    abrirBat(false);
  }
  const pill = $('#bat-pill');
  pill.hidden = !R.bat;
  if (R.bat) pill.innerHTML = `${R.bat.tipo === 'robo' ? '🍼' : '🏷️'} <span>Batismo</span> <b class="mono" id="bat-t">${mmss(R.bat.resta)}</b>`;
  renderBat();
}
function hudBatTempo() {
  if (!R.bat) return;
  const s = (R.batAte - performance.now()) / 1000, t = $('#bat-t'), t2 = $('#bat-t2');
  if (t) t.textContent = mmss(s); if (t2) t2.textContent = mmss(s);
}
function abrirBat(v) {
  const f = $('#bat-folha');
  if (v && !R.bat) return;
  f.classList.toggle('on', v); f.setAttribute('aria-hidden', !v);
  if (v) renderBat();
}
function renderBat() {
  const box = $('#bat-corpo'); if (!box) return;
  const B = R.bat;
  if (!B) { box.innerHTML = ''; return; }
  const tot = B.sug.reduce((a, s) => a + s.v, 0) || 1;
  const lista = B.sug.slice().sort((a, b) => b.v - a.v);
  const html = `
    <div class="bat-topo"><span class="bat-ic">${B.tipo === 'robo' ? '🍼' : '🏷️'}</span><div><b>${B.tipo === 'robo' ? `Batize o novo ${esc(B.desc)}` : `Dê um nome à ${esc(B.desc)}`}</b><small>Termina em <b class="mono" id="bat-t2">${mmss((R.batAte - performance.now()) / 1000)}</b> · sem sugestões fica <b>${esc(B.tipo === 'robo' ? B.padrao : 'Cratera ' + B.padrao)}</b></small></div><button type="button" class="fe-fechar" data-fechar aria-label="Fechar">✕</button></div>
    ${lista.length ? `<div class="bat-lista">${lista.map((s) => `<button type="button" class="bat-op${s.nome === R.meuBat ? ' on' : ''}" data-voto="${esc(s.nome)}"><span class="bat-n">${esc(s.nome)}<small>de ${esc(s.por)}</small></span><span class="bat-v mono">${s.v}</span><i style="width:${s.v / tot * 100}%"></i></button>`).join('')}</div>` : '<p class="vazio">Nenhuma sugestão ainda. Seja o primeiro!</p>'}
    <form class="bat-form" autocomplete="off"><input id="bat-nome" maxlength="18" placeholder="${B.tipo === 'robo' ? 'Nome do robô' : 'Nome da cratera'}" aria-label="Sugerir um nome"><button type="submit">Sugerir</button></form>
    <p class="bat-dica">Toque num nome para votar. Cada pessoa sugere um nome; nomes ofensivos são bloqueados.</p>`;
  // não apaga o que a pessoa está digitando
  const inp = $('#bat-nome'), val = inp?.value, foco = document.activeElement === inp;
  if (box.dataset.html === html) return;
  box.innerHTML = html; box.dataset.html = html;
  if (val) $('#bat-nome').value = val;
  if (foco) $('#bat-nome').focus({ preventScroll: true });
}
function erroBat(txt) { R.meuBat = ''; X.aviso('🚫', esc(txt), '', 4000); }

// ---------------- Sinal da Terra ----------------
let toques = 0, envT = null;
function montarSinal() {
  const b = $('#btn-sinal'), pop = $('#sinal-pop');
  b.onclick = (ev) => { ev.stopPropagation(); const v = !pop.classList.contains('on'); pop.classList.toggle('on', v); b.setAttribute('aria-expanded', v); hudSinal(); };
  document.addEventListener('pointerdown', (ev) => { if (pop.classList.contains('on') && !pop.contains(ev.target) && !b.contains(ev.target)) { pop.classList.remove('on'); b.setAttribute('aria-expanded', 'false'); } });
  $('#sinal-toque').addEventListener('pointerdown', (ev) => {
    ev.preventDefault();
    const S = R.sinal; if (!S || S.cd > 0 || S.on) return;
    toques++; S.c = Math.min(S.m, S.c + 1); hudSinal();
    const bt = ev.currentTarget; bt.classList.remove('bate'); void bt.offsetWidth; bt.classList.add('bate');
    if (navigator.vibrate) try { navigator.vibrate(8); } catch {}
    if (!envT) envT = setTimeout(() => { X.enviar({ t: 'sinal', n: Math.min(12, toques) }); toques = 0; envT = null; }, 350);
  });
}
function hudSinal() {
  const S = R.sinal, b = $('#btn-sinal'); if (!b) return;
  const Rs = X.E.resumo, t = X.tmAgora();
  const on = Rs?.impulso && t < Rs.impulso.fim;
  const cd = S ? Math.max(0, S.cd - (performance.now() - R.sinalEm) / 1000) : 0;
  const f = S && S.m ? Math.min(1, S.c / S.m) : 0;
  b.style.setProperty('--p', on ? 1 : cd > 0 ? 0 : f);
  b.classList.toggle('ativo', !!on); b.classList.toggle('espera', !on && cd > 0);
  const pop = $('#sinal-pop'); if (!pop.classList.contains('on')) return;
  const html = on ? `<b>⚡ Impulso ativo!</b><small>Os robôs estão 35% mais rápidos por mais <b class="mono">${mmss(Rs.impulso.fim - t)}</b>.</small>`
    : cd > 0 ? `<b>📡 Antena recarregando</b><small>O próximo Sinal da Terra pode ser enviado em <b class="mono">${mmss(cd)}</b>.</small>`
      : `<b>📡 Sinal da Terra</b><small>Todo mundo tocando junto enche a barra. Cheia, os robôs ganham energia extra por 3 minutos!</small>`;
  const tx = $('#sinal-txt'); if (tx.dataset.html !== html) { tx.innerHTML = html; tx.dataset.html = html; }
  $('#sinal-barra').style.width = (on ? 100 : f * 100) + '%';
  $('#sinal-num').textContent = S ? `${Math.floor(S.c)} / ${S.m}` : '';
  $('#sinal-toque').disabled = !!on || cd > 0;
}

// ---------------- tripulação ----------------
const SELOS = [
  ['🧑‍🚀', 'Cadete', 'Entrou na colônia', () => true],
  ['🕐', 'Vigia', '1 hora assistindo', (t) => t.seg >= 3600],
  ['🌗', 'Veterano', '10 horas assistindo', (t) => t.seg >= 36000],
  ['🌕', 'Lenda lunar', '50 horas assistindo', (t) => t.seg >= 180000],
  ['📅', 'Fiel', 'Voltou em 7 dias diferentes', (t) => t.dias >= 7],
  ['🏡', 'Morador', 'Voltou em 30 dias diferentes', (t) => t.dias >= 30],
  ['🗳️', 'Eleitor', 'Votou em 5 pesquisas', (t) => t.v >= 5],
  ['🎯', 'Visionário', '3 votos na pesquisa vencedora', (t) => t.vv >= 3],
  ['🍼', 'Padrinho', 'Deu nome a um robô ou cratera', (t) => t.b >= 1],
  ['📡', 'Antena humana', '500 toques no Sinal da Terra', (t) => t.s >= 500],
  ['🚀', 'Testemunha', 'Viu um foguete decolar ao vivo', (t) => t.f >= 1],
  ['🏆', 'Sortudo', 'Estava assistindo quando saiu um marco', (t) => t.m >= 1],
  ['😀', 'Animado', '100 reações', (t) => t.r >= 100],
];
const horas = (s) => s < 3600 ? `${Math.round(s / 60)} min` : `${nf(s / 3600, s < 36000 ? 1 : 0)} h`;
export function pedirTripulacao() { X.enviar({ t: 'trip' }); }
export function renderTripulacao() {
  const el = $('#pag-trip'); if (!el) return;
  const T = R.trip;
  if (!T) { el.innerHTML = '<p class="vazio">Carregando a tripulação…</p>'; return; }
  const eu = T.eu;
  const selosDe = (t) => SELOS.filter((s) => s[3](t));
  el.innerHTML = `
    ${eu ? `<div class="trip-eu"><span class="trip-av">${esc(eu.a)}</span><div><b>${esc(eu.n)}</b><small>${eu.pos}º de ${T.total} na tripulação · ${horas(eu.seg)} assistindo · ${eu.dias} ${eu.dias === 1 ? 'dia' : 'dias'}</small></div></div>
    <h3>Seus selos (${selosDe(eu).length} de ${SELOS.length})</h3>
    <div class="selos">${SELOS.map((s) => { const ok = s[3](eu); return `<div class="selo${ok ? '' : ' falta'}" title="${esc(s[2])}"><span>${ok ? s[0] : '🔒'}</span><b>${esc(s[1])}</b><small>${esc(s[2])}</small></div>`; }).join('')}</div>` : ''}
    <h3>Quem mais acompanha a colônia</h3>
    <ol class="trip-lista">${T.top.map((t, i) => `<li class="${t.eu ? 'eu' : ''}"><span class="trip-pos mono">${i + 1}</span><span class="trip-av p">${esc(t.a)}</span><span class="trip-n"><b>${esc(t.n)}</b><small>${selosDe(t).map((s) => s[0]).join(' ')}</small></span><span class="trip-h mono">${horas(t.seg)}</span></li>`).join('')}</ol>
    <p class="bat-dica">O tempo conta enquanto a página está aberta. O nome é o mesmo que você usa nos outros jogos.</p>`;
}

// ---------------- álbum de minerais ----------------
export function htmlAlbum(Rs) {
  const todos = Object.keys(MINERAIS);
  return `<h3>Álbum de minerais (${Rs.minerais.length} de ${todos.length})</h3>
    <div class="album">${todos.map((m) => { const ok = Rs.minerais.includes(m), M = MINERAIS[m]; const cor = DEPOSITOS[m]?.cor || '#8b867f';
      return ok ? `<button type="button" class="carta" data-min="${m}" style="--cor:${cor}"><span class="pedra"></span><b>${esc(M.nome)}</b><code>${esc(M.formula)}</code></button>`
        : `<div class="carta oculta"><span class="pedra"></span><b>???</b><small>não encontrado</small></div>`; }).join('')}</div>`;
}
let mini = null;
function abrirMineral(m) {
  const M = MINERAIS[m], info = X.E.resumo?.infoMin?.[m], f = $('#min-folha');
  const t = X.tmAgora();
  f.querySelector('.min-txt').innerHTML = `<b>${esc(M.nome)}</b><code>${esc(M.formula)}</code><p>${esc(M.texto)}</p>
    <div class="fe-grade">${info ? `<div class="cx"><small>Descoberto</small><b class="txt">há ${idade(t - info.t)}</b></div>${info.robo ? `<div class="cx"><small>Amostra coletada por</small><b class="txt">${esc(info.robo)}</b></div>` : ''}${info.d != null ? `<div class="cx"><small>Achado a</small><b class="txt">${nf(info.d)} m da base</b></div>` : ''}` : `<div class="cx"><small>Descoberta</small><b class="txt">${m === 'regolito' ? 'No pouso' : 'Antes do álbum existir'}</b></div>`}${M.pontos ? `<div class="cx"><small>Vale em pesquisa</small><b class="txt">${M.pontos} pontos</b></div>` : ''}</div>`;
  f.classList.add('on'); f.setAttribute('aria-hidden', 'false');
  // amostra 3D girando
  const cv = f.querySelector('canvas');
  if (!mini) {
    const r = new THREE.WebGLRenderer({ canvas: cv, antialias: true, alpha: true });
    r.setPixelRatio(Math.min(2, devicePixelRatio)); r.outputColorSpace = THREE.SRGBColorSpace; r.toneMapping = THREE.ACESFilmicToneMapping;
    const sc = new THREE.Scene(), cam = new THREE.PerspectiveCamera(32, 1, 0.1, 50); cam.position.set(0, 0.6, 4.2); cam.lookAt(0, 0, 0);
    const l1 = new THREE.DirectionalLight(0xfff4e6, 3); l1.position.set(3, 4, 2); sc.add(l1);
    const l2 = new THREE.DirectionalLight(0x6f8cff, 0.8); l2.position.set(-3, -1, -2); sc.add(l2);
    sc.add(new THREE.HemisphereLight(0xffffff, 0x222222, 0.6));
    mini = { r, sc, cam, malha: null };
  }
  const D = DEPOSITOS[m] || { cor: '#8b867f', brilho: 0.1 };
  if (mini.malha) mini.sc.remove(mini.malha);
  const mat = new THREE.MeshStandardMaterial({ color: D.cor, roughness: 1 - D.brilho * 0.7, metalness: D.brilho * 0.75, emissive: m === 'gelo' ? 0x2a4766 : 0, emissiveIntensity: 0.3 });
  mini.malha = new THREE.Mesh(m === 'gelo' ? new THREE.OctahedronGeometry(1, 1) : geoPedra([...m].reduce((a, c) => a + c.charCodeAt(0), 0)), mat);
  mini.malha.scale.set(1.15, m === 'gelo' ? 1.3 : 0.85, 1);
  mini.sc.add(mini.malha);
  const w = cv.clientWidth || 200; mini.r.setSize(w, w, false);
  const gira = () => { if (!f.classList.contains('on')) return; mini.malha.rotation.y += 0.012; mini.malha.rotation.x = Math.sin(performance.now() / 2400) * 0.3; mini.r.render(mini.sc, mini.cam); requestAnimationFrame(gira); };
  gira();
}

// ---------------- ficha completa do robô ----------------
export function abrirFichaRobo(id) {
  const r = X.E.robos.get(id); if (!r) return;
  R.fichaRobo = id;
  renderFichaRobo();
  const f = $('#robo-folha'); f.classList.add('on'); f.setAttribute('aria-hidden', 'false');
}
export function renderFichaRobo() {
  const id = R.fichaRobo, r = X.E.robos.get(id), f = $('#robo-folha');
  if (!r || !f.classList.contains('on')) return;
  const T = ROBOS[r.tipo], st = r.st || {}, t = X.tmAgora(), dia = X.E.resumo?.roboDia?.id === r.id;
  const html = `<div class="fe-topo"><span class="fe-ic" style="background:color-mix(in srgb, ${X.COR[r.tipo]} 22%, transparent);box-shadow:inset 0 0 0 1px ${X.COR[r.tipo]}">${X.ICONE[r.tipo]}</span><div class="fe-nome"><b>${esc(r.nome)}${dia ? ' 🏅' : ''}</b><div class="fe-linha"><small>${esc(T.nome)} · ${esc(T.papel)}</small></div></div><button type="button" class="fe-fechar" data-fechar aria-label="Fechar">✕</button></div>
    ${r.padrinho ? `<p class="fe-nota">🍼 Nome escolhido por <b>${esc(r.padrinho)}</b> e quem estava assistindo.</p>` : ''}
    ${dia ? `<p class="fe-nota">🏅 <b>Robô do dia!</b> ${esc(X.E.resumo.roboDia.txt)}.</p>` : ''}
    <div class="fe-grade">
      <div class="cx"><small>Idade</small><b>${idade(Math.max(60, t - (r.nasceu || 0)))}</b></div>
      <div class="cx"><small>Distância rodada</small><b>${nf(r.km, 1)}<em> km</em></b></div>
      <div class="cx"><small>Construções</small><b>${st.obras || 0}</b></div>
      <div class="cx"><small>Consertos</small><b>${st.reparos || 0}</b></div>
      <div class="cx"><small>Depósitos achados</small><b>${st.achados || 0}</b></div>
      <div class="cx"><small>Amostras entregues</small><b>${st.amostras || 0}</b></div>
      <div class="cx"><small>Minerado</small><b>${nf(st.minerado || 0)}<em> kg</em></b></div>
      <div class="cx"><small>Robô do dia</small><b>${r.medalhas ? '🏅'.repeat(Math.min(5, r.medalhas)) + (r.medalhas > 5 ? ` ×${r.medalhas}` : '') : '—'}</b></div>
    </div>
    <div class="fe-grade"><div class="cx"><small>Velocidade</small><b>${nf(T.vel, 1)}<em> m/s</em></b></div><div class="cx"><small>Caçamba</small><b>${T.carga}<em> kg</em></b></div></div>`;
  const box = f.querySelector('.folha-corpo');
  if (box.dataset.html !== html) { box.innerHTML = html; box.dataset.html = html; }
}

function montarFolhas() {
  for (const id of ['#min-folha', '#robo-folha']) {
    const f = $(id);
    f.addEventListener('click', (ev) => { if (ev.target === f || ev.target.closest('[data-fechar]')) { f.classList.remove('on'); f.setAttribute('aria-hidden', 'true'); } });
  }
  $('#pag-geral').addEventListener('click', (ev) => { if (ev.target.closest('[data-avisos]')) alternarAvisos(); });
  $('#pag-lab').addEventListener('click', (ev) => { const c = ev.target.closest('[data-min]'); if (c) abrirMineral(c.dataset.min); });
  $('#pag-evol').addEventListener('click', (ev) => { const b = ev.target.closest('[data-replay]'); if (b) iniciarReplay(b.dataset.replay, $('#rep-video')?.checked); });
  addEventListener('keydown', (ev) => { if (ev.key === 'Escape') { for (const f of document.querySelectorAll('.folha.on')) f.classList.remove('on'); abrirBat(false); } });
}

// ---------------- crateras com nome (rótulos) ----------------
export function rotulosCrateras(rotulo, foco, mapa) {
  const c = X.cena(), lim = mapa ? 2500 : 500;
  const lista = Object.entries(R.nomes).map(([id, n]) => [id, n]);
  if (R.bat && R.bat.tipo === 'cratera') lista.push(['bat', { nome: null, x: R.bat.x, z: R.bat.z, r: 10 }]);
  for (const [id, n] of lista) {
    const dx = n.x - foco.x, dz = n.z - foco.z; if (dx * dx + dz * dz > lim * lim) continue;
    const p = c.naTela(n.x, c.mundo.alt(n.x, n.z) + 4, n.z); if (!p) continue;
    const el = rotulo('c' + id, 'crat' + (n.nome ? '' : ' nova'));
    const html = n.nome ? `🕳️ Cratera ${esc(n.nome)}` : '🏷️ Sem nome ainda · vote!';
    if (el.dataset.html !== html) { el.innerHTML = html; el.dataset.html = html; }
    el.style.transform = `translate(${p[0]}px, ${p[1]}px) translate(-50%, -50%)`;
  }
}

// ---------------- replay: a colônia crescendo em 30 segundos ----------------
export function htmlReplay() {
  const podeVideo = typeof MediaRecorder !== 'undefined' && !!HTMLCanvasElement.prototype.captureStream;
  return `<div class="replay-cx"><div><b>▶ Ver a colônia crescer</b><small>A base sendo construída peça por peça, acelerada em poucos segundos.</small></div>
    <div class="replay-bt"><button type="button" data-replay="dia">Últimas 24 h</button><button type="button" data-replay="tudo">Desde o pouso</button></div>
    ${podeVideo ? '<label class="replay-vid"><input type="checkbox" id="rep-video"> Gravar vídeo para compartilhar</label>' : ''}</div>`;
}
function tempoDasEstruturas() {
  // construções antigas não têm a hora em que ficaram prontas: estima pelo gráfico de evolução
  const E = X.E, prontas = [...E.est.values()].filter((e) => e.pronta).sort((a, b) => a.id - b.id);
  const hist = E.hist || [];
  const quando = (k) => { for (const p of hist) if (p[2] >= k) return p[0]; return X.tmAgora(); };
  const out = new Map();
  prontas.forEach((e, i) => out.set(e.id, e.f ?? quando(i + 1)));
  return out;
}
function iniciarReplay(tipo, video) {
  const c = X.cena(); if (!c || R.replay) return;
  X.fecharGaveta();
  const agora = X.tmAgora(), tEst = tempoDasEstruturas();
  const t0 = tipo === 'dia' ? Math.max(60, agora - 86400) : 60, dur = tipo === 'dia' ? 30 : 40;
  const modoAntes = X.E.modo;
  R.replay = { t0, t1: agora, dur, ini: performance.now(), tEst, modoAntes };
  const rampa = (agora - t0) / dur * 0.7;
  c.setReplay((e) => { const tf = tEst.get(e.id); if (tf == null) return 0; return Math.max(0, Math.min(1, (R.replay.t - tf) / rampa + 1)); });
  c.setModo('aereo');
  c.cam.aereo = { x: 0, z: 0, dist: 120, pitch: 0.85, giro: 0.1, rapido: true };
  document.body.classList.add('replay-on');
  const ov = $('#replay'); ov.classList.add('on');
  ov.querySelector('[data-parar]').onclick = () => pararReplay(true);
  if (video) gravar(c);
}
// chamado logo depois de cada quadro desenhado
export function quadroReplay() {
  const P = R.replay; if (!P) return;
  const c = X.cena(), k = Math.min(1, (performance.now() - P.ini) / 1000 / P.dur);
  const ease = k < 0.5 ? 2 * k * k : 1 - Math.pow(-2 * k + 2, 2) / 2;
  P.t = P.t0 + (P.t1 - P.t0) * ease;
  // a câmera abre conforme a base cresce
  let sx = 0, sz = 0, n = 0, ext = 30;
  for (const [id, tf] of P.tEst) if (tf <= P.t) { const e = X.E.est.get(id); if (!e) continue; sx += e.x; sz += e.z; n++; }
  const cx = n ? sx / n : 0, cz = n ? sz / n : 0;
  for (const [id, tf] of P.tEst) if (tf <= P.t) { const e = X.E.est.get(id); if (e) ext = Math.max(ext, Math.hypot(e.x - cx, e.z - cz)); }
  Object.assign(c.cam.aereo, { x: cx, z: cz, dist: Math.min(1400, 40 + ext * 2.1), pitch: 0.9 });
  c.estr.u.uEstrForca.value = ease;
  const robos = [...X.E.robos.values()].filter((r) => (r.nasceu || 0) <= P.t).length;
  const quando = new Date((X.E.resumo?.criado || Date.now()) + (P.t - 60) * 1000);
  const txt = `<b>${quando.toLocaleDateString('pt-BR', { day: 'numeric', month: 'short' })} · ${quando.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}</b><span>🏗️ ${n} construções · 🤖 ${robos} robôs</span>`;
  const el = $('#replay .rep-info'); if (el.dataset.html !== txt) { el.innerHTML = txt; el.dataset.html = txt; }
  $('#replay .rep-barra i').style.width = k * 100 + '%';
  if (P.grav) desenharVideo(P, quando, n, robos);
  if (k >= 1) { if (!P.fimEm) P.fimEm = performance.now(); if (performance.now() - P.fimEm > 2500) pararReplay(false); }
}
function pararReplay() {
  const P = R.replay; if (!P) return;
  R.replay = null;
  const c = X.cena();
  c.setReplay(null);
  c.setModo(P.modoAntes === 'aereo' ? 'aereo' : P.modoAntes);
  X.setModo(P.modoAntes, false);
  document.body.classList.remove('replay-on');
  $('#replay').classList.remove('on');
  if (P.grav) { try { P.grav.rec.stop(); } catch {} }
}
function gravar(c) {
  const src = c.canvas, esc_ = Math.min(1, 1280 / Math.max(src.width, src.height));
  const cv = document.createElement('canvas'); cv.width = Math.round(src.width * esc_ / 2) * 2; cv.height = Math.round(src.height * esc_ / 2) * 2;
  const tipos = ['video/mp4;codecs=avc1', 'video/mp4', 'video/webm;codecs=vp9', 'video/webm;codecs=vp8', 'video/webm'];
  const mime = tipos.find((t) => MediaRecorder.isTypeSupported?.(t)) || '';
  let rec;
  try { rec = new MediaRecorder(cv.captureStream(30), mime ? { mimeType: mime, videoBitsPerSecond: 6e6 } : undefined); } catch { X.aviso('🎬', 'Este aparelho não consegue gravar vídeo.', '', 3500); return; }
  const partes = [];
  rec.ondataavailable = (e) => { if (e.data.size) partes.push(e.data); };
  rec.onstop = async () => {
    const ext = (rec.mimeType || mime).includes('mp4') ? 'mp4' : 'webm';
    const blob = new Blob(partes, { type: rec.mimeType || mime || 'video/webm' });
    const arq = new File([blob], `lua-ao-vivo-replay.${ext}`, { type: blob.type });
    if (navigator.canShare?.({ files: [arq] }) && matchMedia('(pointer: coarse)').matches) { try { await navigator.share({ files: [arq], title: 'Lua ao Vivo', text: 'A colônia na Lua crescendo!' }); return; } catch (e) { if (e?.name === 'AbortError') return; } }
    const url = URL.createObjectURL(blob), a = document.createElement('a'); a.href = url; a.download = arq.name; document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 5000);
    X.aviso('🎬', 'Vídeo do replay salvo!', '', 3000);
  };
  rec.start(500);
  R.replay.grav = { rec, cv, g: cv.getContext('2d') };
}
function desenharVideo(P, quando, n, robos) {
  const { cv, g } = P.grav, src = X.cena().canvas, w = cv.width, h = cv.height, k = w / 1280;
  g.drawImage(src, 0, 0, w, h);
  const grad = g.createLinearGradient(0, h - 120 * k, 0, h); grad.addColorStop(0, 'rgba(0,0,0,0)'); grad.addColorStop(1, 'rgba(0,0,0,.65)');
  g.fillStyle = grad; g.fillRect(0, h - 120 * k, w, 120 * k);
  g.fillStyle = '#fff'; g.font = `700 ${30 * k}px "Space Grotesk", sans-serif`;
  g.fillText(`${quando.toLocaleDateString('pt-BR', { day: 'numeric', month: 'short' })} · ${quando.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}`, 28 * k, h - 56 * k);
  g.fillStyle = 'rgba(255,255,255,.85)'; g.font = `600 ${20 * k}px Inter, sans-serif`;
  g.fillText(`🏗️ ${n} construções · 🤖 ${robos} robôs`, 28 * k, h - 24 * k);
  g.textAlign = 'right'; g.font = `700 ${22 * k}px "Space Grotesk", sans-serif`; g.fillStyle = '#fff';
  g.fillText('🌕 Lua ao Vivo', w - 28 * k, h - 24 * k); g.textAlign = 'left';
}

// ---------------- avisos no celular (Web Push) ----------------
const lerPush = () => { try { return localStorage.getItem('lua_push') === '1'; } catch { return false; } };
const guardarPush = (v) => { try { localStorage.setItem('lua_push', v ? '1' : '0'); } catch {} };
const pushSuportado = () => 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window && isSecureContext;
const ios = () => /iPhone|iPad|iPod/.test(navigator.userAgent) && !matchMedia('(display-mode: standalone)').matches && !navigator.standalone;
function chaveBytes(b64) { const p = '='.repeat((4 - b64.length % 4) % 4), raw = atob((b64 + p).replace(/-/g, '+').replace(/_/g, '/')); return Uint8Array.from(raw, (c) => c.charCodeAt(0)); }
async function registro() { const reg = await navigator.serviceWorker.register('../sw.js'); await navigator.serviceWorker.ready; return reg; }
async function inscreverPush(pedir) {
  try {
    if (!R.vapid || !pushSuportado()) return false;
    if (Notification.permission !== 'granted') { if (!pedir) return false; if (await Notification.requestPermission() !== 'granted') return false; }
    const reg = await registro();
    let sub = await reg.pushManager.getSubscription();
    if (!sub) sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: chaveBytes(R.vapid) });
    X.enviar({ t: 'push', on: 1, sub: sub.toJSON() });
    R.push = true; guardarPush(true);
    return true;
  } catch (e) { console.warn('push', e); return false; }
}
async function alternarAvisos() {
  if (R.pushOcupado) return;
  R.pushOcupado = true; atualizarAvisos();
  try {
    if (lerPush()) {
      try { const reg = await registro(), sub = await reg.pushManager.getSubscription(); if (sub) { X.enviar({ t: 'push', on: 0, endpoint: sub.endpoint }); await sub.unsubscribe(); } } catch {}
      R.push = false; guardarPush(false); X.aviso('🔕', 'Avisos no celular desligados.', '', 3000);
    } else if (await inscreverPush(true)) X.aviso('🔔', '<b>Avisos ligados!</b> Você vai saber quando sair foguete, nascer robô ou cair meteorito, mesmo com a página fechada.', 'verde', 6000);
    else X.aviso('🔕', window.Notification?.permission === 'denied' ? 'As notificações estão bloqueadas para este site. Libere nas configurações do navegador.' : 'Não deu para ligar os avisos.', '', 5000);
  } finally { R.pushOcupado = false; atualizarAvisos(); }
}
function atualizarAvisos() { const el = document.querySelector('.avisos-cx'); if (el) el.outerHTML = htmlAvisos(); }
export function htmlAvisos() {
  if (!R.vapid) return '';
  const on = lerPush();
  if (!pushSuportado()) return ios() ? `<div class="avisos-cx"><span class="av-ic">🔔</span><div><b>Avisos no celular</b><small>No iPhone, primeiro toque em Compartilhar → <b>Adicionar à Tela de Início</b> e abra a Lua por lá. Aí dá para ligar os avisos.</small></div></div>` : '';
  return `<div class="avisos-cx${on ? ' on' : ''}"><span class="av-ic">${on ? '🔔' : '🔕'}</span><div><b>Avisos no celular</b><small>${on ? 'Ligados: foguetes, robôs novos, meteoritos, tempestades e marcos. No máximo alguns por dia, nada de madrugada.' : 'Receba um aviso quando algo grande acontecer na Lua, mesmo com a página fechada.'}</small></div><button type="button" data-avisos ${R.pushOcupado ? 'disabled' : ''}>${on ? 'Desligar' : 'Ligar'}</button></div>`;
}
