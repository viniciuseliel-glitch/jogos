// Lua ao Vivo — conexão com o servidor, interface e "diretor" de câmera.
import { Cena } from './cena.js?v=9';
import { sol, proximaVirada, DEPOSITOS } from './mundo.js?v=6';
import { ROBOS, ESTRUTURAS, ENERGIA, MINERAIS, PESQUISAS, RECURSOS, A, ACOES, MARCOS, custoPesquisa } from './dados.js?v=6';
import { R as RX, iniciarRecursos, receberRecurso, bemvindoRecursos, mudancasRecursos, efeitoRecurso, hudRecursos, htmlMissao, htmlAvisos, htmlAlbum, htmlReplay, renderTripulacao, pedirTripulacao, abrirFichaRobo, renderFichaRobo, rotulosCrateras, quadroReplay } from './recursos.js?v=3';
import { Som } from './som.js?v=2';
import { iniciarTV, TV, quadroTV, eventoTV } from './tv.js?v=2';

const $ = (s) => document.querySelector(s);
const params = new URLSearchParams(location.search);
const SERVIDOR = params.get('srv') || PS_CONFIG.servidor;
const ler = (k) => { try { return localStorage.getItem(k); } catch { return null; } };
const guardar = (k, v) => { try { localStorage.setItem(k, v); } catch {} };
const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

const COR = { selene: '#4f8dff', minerador: '#ff8a1f', construtor: '#ffcc1f', batedor: '#1fd6c6', drone: '#ff3a5a' };
const ICONE = { selene: '🤖', minerador: '⛏️', construtor: '🏗️', batedor: '🧭', drone: '🚁' };
const ICONE_ACAO = { parado: '⏸️', andar: '🛞', minerar: '⛏️', construir: '🏗️', recarregar: '🔌', descarregar: '📦', pegar: '🦾', amostra: '🧪', escanear: '📡', hibernar: '💤', reparar: '🔧', voar: '🚀' };
const ICONE_EST = { modulo: '🛬', painel: '☀️', laboratorio: '🔬', fundicao: '🔥', refinaria: '⚗️', silo: '🏚️', bateria: '🔋', doca: '🔌', fabrica: '🏭', extrator: '🧊', antena: '📡', vidraria: '🔷', estufa: '🌱', reator: '☢️', eletrolise: '💧', posto: '🚩', telescopio: '🔭', plataforma: '🚀', habitat: '🏠' };

// identidade de quem assiste (a mesma em todas as visitas) para votos, batismos e tripulação
let UID = ler('lua_uid');
if (!/^[a-z0-9]{8,24}$/.test(UID || '')) { UID = (Date.now().toString(36) + Math.random().toString(36).slice(2, 10)).slice(0, 16); guardar('lua_uid', UID); }
const E = {
  robos: new Map(), est: new Map(), resumo: null, diario: [], esp: [],
  seguido: Number(ler('lua_seguido')) || 0, auto: ler('lua_auto') !== '0', modo: 'seguir',
  tm: 0, tmEm: 0, conectado: false, pronto: false, emJogo: true,
  hist: [], votos: {}, meuVoto: ler('lua_voto') || '',
};

// ---------------- qualidade gráfica ----------------
function qualidade() {
  const q = params.get('q'); if (q) return q;
  if (TV) return 'media';
  const cel = matchMedia('(pointer: coarse)').matches;
  if ((navigator.deviceMemory && navigator.deviceMemory <= 3) || (navigator.hardwareConcurrency || 8) <= 4) return 'baixa';
  return cel ? 'media' : 'alta';
}

let cena = null;
function criarCena(semente) {
  if (cena) return;
  cena = new Cena($('#tela3d'), semente, { qualidade: qualidade(), aoTocarRobo: (id) => { fecharFicha(); escolher(id, true); }, aoTocarEst: (id) => abrirFicha(id), aoTocarVazio: () => fecharFicha() });
  cena.primeiroQuadro = true;
  cena.setModo(E.modo);
  requestAnimationFrame(laco);
}

// ---------------- conexão ----------------
let peer = null, conn = null, tentativa = null, pingT = null, abrindo = false, timeoutCon = null, tentativas = 0;
function carregando(txt, pct) { $('#carr-txt').textContent = txt; if (pct != null) $('#carr-barra').style.width = pct + '%'; }
function conectar() {
  clearTimeout(tentativa);
  if (abrindo) return;
  abrindo = true;
  if (!peer || peer.destroyed) {
    peer = new Peer({ config: { iceServers: PS_CONFIG.iceServers }, debug: 1 });
    peer.on('open', abrirConexao);
    peer.on('error', (err) => { abrindo = false; falhou(err.type === 'peer-unavailable' ? '😴 A base lunar está fora do ar. Tentando de novo…' : '📡 Sem sinal. Tentando de novo…'); });
    peer.on('disconnected', () => { if (!peer.destroyed) setTimeout(() => { try { peer.reconnect(); } catch {} }, 200); });
  } else if (peer.open) abrirConexao();
  else { abrindo = false; try { peer.reconnect(); } catch {} agendar(1000); }
}
function abrirConexao() {
  if (conn && conn.open) { abrindo = false; return; }
  carregando('Abrindo canal com a base lunar…', 30);
  conn = peer.connect(SERVIDOR, { serialization: 'raw', reliable: true });
  const c = conn;
  clearTimeout(timeoutCon);
  timeoutCon = setTimeout(() => { if (!c.open) { try { c.close(); } catch {} abrindo = false; falhou('A base não respondeu. Tentando de novo…'); } }, 9000);
  c.on('open', () => {
    clearTimeout(timeoutCon);
    abrindo = false; E.conectado = true; tentativas = 0;
    carregando('Recebendo telemetria…', 55);
    enviar(TV ? { t: 'entrar', jogo: 'lua', nome: 'TV', avatar: '📺', uid: UID, tv: 1 } : { t: 'entrar', jogo: 'lua', nome: ler('jv_nome') || 'Visitante', avatar: ler('jv_avatar') || '🧑‍🚀', uid: UID });
    clearInterval(pingT); E.ultimoPong = Date.now();
    pingT = setInterval(() => {
      if (Date.now() - E.ultimoPong > 6000) { conn = null; try { c.close(); } catch {} perdeu(); return; }
      enviar({ t: 'ping', c: Date.now() });
    }, 1500);
  });
  c.on('data', (d) => { if (c !== conn) return; let m; try { m = JSON.parse(d); } catch { return; } receber(m); });
  c.on('close', () => { if (c === conn) perdeu(); });
  try { c.peerConnection?.addEventListener('iceconnectionstatechange', () => { const st = c.peerConnection.iceConnectionState; if ((st === 'failed' || st === 'closed') && c === conn) { conn = null; try { c.close(); } catch {} perdeu(); } }); } catch {}
}
const ESPERAS = [150, 600, 1200, 2000, 3000, 5000];
function falhou(txt) {
  E.conectado = false;
  if (!E.pronto) carregando(txt);
  else aviso('📡', txt, '', 2500);
  agendar(ESPERAS[Math.min(tentativas++, ESPERAS.length - 1)]);
}
function perdeu() { clearInterval(pingT); E.conectado = false; abrindo = false; falhou('Sinal perdido. Reconectando…'); }
function agendar(ms) { clearTimeout(tentativa); tentativa = setTimeout(conectar, ms); }
function enviar(o) { if (conn && conn.open) try { conn.send(JSON.stringify(o)); } catch {} }

// ---------------- mensagens ----------------
function receber(m) {
  E.ultimoPong = Date.now();
  if (m.t?.startsWith('lua_') && receberRecurso(m)) return;
  switch (m.t) {
    case 'pong': return;
    case 'vozes': case 'vozCheia': return window.VozSala?.receber(m);
    case 'bemvindo': return bemvindo(m);
    case 'lua_ini_est': for (const e of m.est) { E.est.set(e.id, e); cena.setEstrutura(e); } carregando('Montando a base…', 80); return;
    case 'lua_ini_expl': return;
    case 'lua_pronto':
      E.pronto = true; carregando('Pronto!', 100);
      setTimeout(() => $('#carregando').classList.add('some'), 300);
      return;
    case 'lua_r': tempo(m.tm); cena?.pos(m.r); return;
    case 'lua_u': return mudancas(m);
    case 'lua_s': E.resumo = m.s; tempo(m.s.t); hudResumo(); if (E.marcosVistos && Object.keys(m.s.marcos || {}).length !== E.marcosVistos) E.marcosVistos = Object.keys(m.s.marcos || {}).length; return;
    case 'lua_d': return novoDiario(m.d);
    case 'lua_fx': return efeito(m.fx);
    case 'lua_v': E.esp = m.lista; $('#n-esp').textContent = m.lista.length; if (m.entrou) aviso('👋', `<b>${esc(m.entrou)}</b> chegou para assistir`, '', 3000); return;
    case 'reacao': return reacaoNaTela(m.e, m.nome, m.id === E.eu);
    case 'lua_votos': E.votos = m.v || {}; if (m.zerou) { E.meuVoto = ''; guardar('lua_voto', ''); } if (aba === 'pesq' && $('#gaveta').classList.contains('on')) renderGaveta(); return;
    case 'lua_h': E.hist.push(m.p); if (aba === 'evol' && $('#gaveta').classList.contains('on')) renderGaveta(); return;
    case 'erro': return falhou(m.texto);
  }
}

function bemvindo(m) {
  setTimeout(() => window.VozSala?.conectou(), 0);
  E.eu = m.voce;
  const L = m.lua;
  carregando('Gerando o terreno lunar…', 65);
  criarCena(L.semente);
  tempo(L.t);
  for (const d of L.dep) cena.deps.set(d.id, { rest: d.rest, desc: d.desc });
  for (const r of L.robos) { E.robos.set(r.id, r); cena.setRobo(r); }
  cena.pos(L.rapido);
  E.diario = L.diario; E.resumo = L.resumo; E.esp = m.espectadores;
  E.hist = L.hist || []; E.votos = L.votos || {};
  if (E.meuVoto && !(L.resumo.opcoes || []).includes(E.meuVoto)) { E.meuVoto = ''; guardar('lua_voto', ''); }
  const visto = Number(ler('lua_visto')) || 0; E.ultVisto = performance.now();
  if (!TV) setTimeout(() => resumoAusencia(L, visto), 1200);
  $('#n-esp').textContent = E.esp.length;
  bemvindoRecursos(L);
  if (!E.robos.has(E.seguido)) E.seguido = L.robos[0]?.id;
  escolher(E.seguido, false);
  montarFaixa(); hudResumo(); renderDiario();
}

function mudancas(m) {
  if (m.robos) for (const r of m.robos) {
    const novo = !E.robos.has(r.id);
    const ant = E.robos.get(r.id);
    E.robos.set(r.id, r); cena.setRobo(r);
    if (novo) montarFaixa();
    if (r.id === E.seguido && ant?.pensa !== r.pensa) digitar(r.pensa);
  }
  if (m.est) for (const e of m.est) { E.est.set(e.id, e); cena.setEstrutura(e); }
  if (m.dep) for (const d of m.dep) cena.atualizarDeposito(d.id, { rest: d.rest, desc: d.desc });
  mudancasRecursos(m);
  if (m.robos) renderFichaRobo();
}

function tempo(tm) { E.tm = tm; E.tmEm = performance.now(); }
const tmAgora = () => E.tm + (performance.now() - E.tmEm) / 1000;

// ---------------- eventos ----------------
function efeito(fx) {
  Som.evento(fx.tipo === 'descoberta' ? 'descoberta' : fx.tipo === 'tempestade' && fx.fase !== 'aviso' ? '' : fx.tipo);
  eventoTV(fx);
  if (efeitoRecurso(fx)) return;
  cena.fx(fx);
  if (fx.tipo === 'nasceu') { if (E.auto) setTimeout(() => escolher(fx.id, false), 1500); }
  if (fx.tipo === 'descoberta') { const M = MINERAIS[fx.mineral]; aviso('💎', `<b>Descoberta: ${esc(M.nome)}</b> <code>${esc(M.formula)}</code><br>${esc(M.texto)}`, 'ouro', 9000); }
  if (fx.tipo === 'meteoro') aviso('☄️', 'Impacto de micrometeorito!', '', 3500);
  if (fx.tipo === 'lancamento') aviso('🚀', '<b>Lançamento!</b> Foguete partindo para a Terra.', 'ouro', 6000);
  if (fx.tipo === 'tremor') { cena.sacudir(Math.min(1.4, fx.mag * 0.3)); if (!TV && navigator.vibrate) try { navigator.vibrate([90, 60, 140]); } catch {} }
  if (fx.tipo === 'marco') { const M = MARCOS.find((x) => x.id === fx.id); if (M) { aviso('🏆', `<b>Marco alcançado: ${esc(M.nome)}</b><br>${esc(M.desc)}`, 'ouro', 9000); confete(); } }
  if (fx.tipo === 'tempestade') { if (E.resumo) E.resumo.evento = fx.fase === 'fim' ? null : { tipo: 'tempestade', ini: fx.ini, fim: fx.fim }; hudEvento(); }
}
const IMPORTANTE = new Set(['🤖', '🏗️', '🚀', '📦', '🧪', '🔬', '🌅', '🌑', '🪫', '⚡', '〰️', '🌤️', '🗳️']);
function novoDiario(d) {
  E.diario.push(d); if (E.diario.length > 120) E.diario.shift();
  if (IMPORTANTE.has(d.ic)) aviso(d.ic, esc(d.txt), d.ic === '🤖' || d.ic === '🏗️' ? 'verde' : '', 6000);
  if ($('#gaveta').classList.contains('on')) renderGaveta();
}

// ---------------- robô seguido ----------------
function escolher(id, peloUsuario) {
  if (!E.robos.has(id)) return;
  E.seguido = id; guardar('lua_seguido', id);
  if (peloUsuario && E.auto) { E.autoPausa = performance.now(); }
  cena?.seguir(id);
  document.querySelectorAll('.faixa-robos .chip').forEach((c) => c.classList.toggle('on', +c.dataset.id === id));
  const ch = document.querySelector(`.faixa-robos .chip[data-id="${id}"]`); ch?.scrollIntoView({ behavior: 'smooth', inline: 'center', block: 'nearest' });
  E.ultimaTroca = performance.now();
  const r = E.robos.get(id);
  digitar(r?.pensa || '');
  hudRobo();
}

let digitando = null;
function digitar(txt) {
  clearInterval(digitando);
  const el = $('#cr-pensa'); let i = 0;
  el.innerHTML = '';
  digitando = setInterval(() => {
    i += 2;
    el.innerHTML = esc(txt.slice(0, i)) + (i < txt.length ? '<span class="cursor"></span>' : '');
    if (i >= txt.length) clearInterval(digitando);
  }, 22);
}

function montarFaixa() {
  const box = $('#faixa-robos');
  box.innerHTML = '';
  for (const r of E.robos.values()) {
    const b = document.createElement('button');
    b.type = 'button'; b.className = 'chip' + (r.id === E.seguido ? ' on' : ''); b.dataset.id = r.id;
    b.style.setProperty('--cor', COR[r.tipo]);
    b.innerHTML = `<span class="av">${ICONE[r.tipo]}<i></i></span><span><b>${esc(r.nome)}<em class="medalha" hidden>🏅</em></b><small>—</small></span>`;
    b.onclick = () => escolher(r.id, true);
    box.appendChild(b);
  }
}

// ---------------- HUD ----------------
function hudRobo() {
  const r = E.robos.get(E.seguido); if (!r || !cena) return;
  const v = cena.robos.get(r.id);
  const T = ROBOS[r.tipo];
  const cartao = $('#cartao-robo'); cartao.style.setProperty('--cor', COR[r.tipo]);
  $('#cr-av').textContent = ICONE[r.tipo];
  $('#cr-nome').textContent = r.nome;
  $('#cr-papel').textContent = `${T.nome} · ${T.papel}${r.km ? ` · ${r.km.toFixed(1).replace('.', ',')} km rodados` : ''}`;
  const bat = v?.bat ?? Math.round(r.bat / r.batMax * 100);
  $('#cr-bat').textContent = bat + '%';
  const barra = $('#cr-bat-barra'); barra.style.width = Math.max(3, bat) + '%';
  barra.style.background = bat < 20 ? 'var(--vermelho)' : bat < 45 ? 'var(--ouro)' : 'var(--verde)';
  const acao = ACOES[v?.acao ?? 0];
  $('#cr-ic').textContent = ICONE_ACAO[acao] || '•';
  $('#cr-tarefa').textContent = r.tarefa || '—';
  $('#cr-mini').textContent = `${ICONE_ACAO[acao] || '•'} ${r.tarefa || '—'}`;
  const p = v?.prog || 0;
  $('#cr-prog').textContent = ['minerar', 'construir', 'amostra', 'reparar', 'escanear'].includes(acao) ? Math.round(p * 100) + '%' : '';
  const carga = Object.entries(r.carga || {}).filter(([, q]) => q >= 0.5);
  $('#cr-carga').innerHTML = (r.amostra ? `<span>🧪 Amostra lacrada</span>` : '') + carga.map(([k, q]) => `<span>${RECURSOS[k]?.ic || '•'} ${Math.round(q)} ${esc(RECURSOS[k]?.nome.toLowerCase() || k)}</span>`).join('');
  // visor da câmera do robô
  if (E.modo === 'robo') {
    $('#visor-nome').textContent = `${r.nome.toUpperCase()} · NAVCAM`;
    const rumo = v ? ((Math.round(v.ang * 180 / Math.PI) % 360) + 360) % 360 : 0;
    $('#visor-dados').innerHTML = `BAT ${bat}%  ·  RUMO ${String(rumo).padStart(3, '0')}°<br>POS ${v ? v.x.toFixed(1) : '—'} / ${v ? v.z.toFixed(1) : '—'}  ·  T+${formatarT(tmAgora())}`;
  }
}

function formatarT(s) { const h = Math.floor(s / 3600), m = Math.floor(s / 60) % 60, ss = Math.floor(s) % 60; return `${h}:${String(m).padStart(2, '0')}:${String(ss).padStart(2, '0')}`; }
function minutos(s) { const m = Math.round(s / 60); return m < 1 ? 'menos de 1 min' : m === 1 ? '1 min' : m + ' min'; }

function hudResumo() {
  const R = E.resumo; if (!R) return;
  const t = tmAgora(), S = sol(t), falta = proximaVirada(t);
  $('#p-sol').innerHTML = S.dia ? `☀️ Dia ${S.diaN} · anoitece em <b>${minutos(falta)}</b>` : `🌑 Noite lunar · amanhece em <b>${minutos(falta)}</b>`;
  $('#p-robos').innerHTML = `🤖 <b>${E.robos.size}</b> robôs`;
  $('#p-energia').innerHTML = `⚡ <b>${R.energiaCap ? Math.round(R.energia / R.energiaCap * 100) : 0}%</b>`;
  $('#p-mapa').innerHTML = `🗺 <b>${String(R.explorado.toFixed(2)).replace('.', ',')}</b> km²`;
  hudEvento();
  if ($('#gaveta').classList.contains('on')) renderGaveta();
}

// faixa de robôs: bateria e ação de cada um
function hudFaixa() {
  const dia = E.resumo?.roboDia?.id;
  for (const c of document.querySelectorAll('.faixa-robos .chip')) {
    const md = c.querySelector('.medalha'); if (md) md.hidden = +c.dataset.id !== dia;
    const v = cena.robos.get(+c.dataset.id); if (!v) continue;
    c.querySelector('small').textContent = `${v.bat ?? 0}%`;
    c.querySelector('.av i').textContent = ICONE_ACAO[ACOES[v.acao ?? 0]] || '';
  }
}

// ---------------- gaveta da colônia ----------------
let aba = 'geral';
function renderGaveta() {
  const R = E.resumo; if (!R) return;
  if (aba === 'geral') {
    const cont = {};
    for (const e of E.est.values()) if (e.pronta) cont[e.tipo] = (cont[e.tipo] || 0) + 1;
    const obras = [...E.est.values()].filter((e) => !e.pronta);
    const est = Object.entries(R.estoque).filter(([, v]) => v >= 0.5).sort((a, b) => b[1] - a[1]);
    const dias = Math.max(0, Math.floor((Date.now() - R.criado) / 86400000));
    $('#pag-geral').innerHTML = `
      ${htmlMissao()}
      ${htmlAvisos()}
      <h3>Energia</h3>
      <div class="grade">
        <div class="cx"><small>Guardada</small><b>${R.energia}<em> / ${R.energiaCap} kWh</em></b><div class="barra ouro"><i style="width:${R.energiaCap ? R.energia / R.energiaCap * 100 : 0}%"></i></div></div>
        <div class="cx"><small>Gerando agora</small><b>${R.prod.toFixed(1).replace('.', ',')}<em> kW</em></b></div>
        <div class="cx"><small>Consumo das fábricas</small><b>${R.gasto.toFixed(1).replace('.', ',')}<em> kW</em></b></div>
      </div>
      <h3>Armazém</h3>
      <div class="estoque">${est.map(([k, v]) => `<div>${RECURSOS[k]?.ic || '•'} <span>${esc(RECURSOS[k]?.nome || k)}</span><b>${Math.floor(v)}</b></div>`).join('') || '<p class="vazio">Vazio por enquanto.</p>'}</div>
      ${obras.length ? `<h3>Em construção</h3><div class="lista-est">${obras.map((o) => `<span>${ICONE_EST[o.tipo] || '🏗️'} ${esc(ESTRUTURAS[o.tipo].nome)}<b>${Math.round(o.prog * 100)}%</b></span>`).join('')}</div>` : ''}
      ${R.desejo ? `<h3>Próximo plano da IA</h3><div class="lista-est"><span>${ICONE_EST[R.desejo] || '📐'} ${esc(ESTRUTURAS[R.desejo].nome)} — ${esc(ESTRUTURAS[R.desejo].desc)}</span></div>` : ''}
      <h3>Construções (${Object.values(cont).reduce((a, b) => a + b, 0)})</h3>
      <div class="lista-est">${Object.entries(cont).sort((a, b) => b[1] - a[1]).map(([k, n]) => `<span>${ICONE_EST[k] || '•'} ${esc(ESTRUTURAS[k].nome)}<b>${n}</b></span>`).join('')}</div>
      <h3>Missão</h3>
      <div class="grade">
        <div class="cx"><small>Tempo de missão</small><b>${dias ? dias + '<em> dias</em>' : formatarT(tmAgora())}</b></div>
        <div class="cx"><small>Robôs</small><b>${E.robos.size}<em> / ${R.maxRobos} vagas</em></b></div>
        <div class="cx"><small>Área mapeada</small><b>${R.explorado.toFixed(2).replace('.', ',')}<em> km²</em></b></div>
        <div class="cx"><small>Distância rodada</small><b>${String(R.stats.km).replace('.', ',')}<em> km</em></b></div>
        <div class="cx"><small>Material minerado</small><b>${R.stats.minerado}</b></div>
        <div class="cx"><small>Amostras analisadas</small><b>${R.stats.amostras}</b></div>
        ${R.stats.foguetes ? `<div class="cx"><small>Foguetes lançados</small><b>${R.stats.foguetes}</b></div>` : ''}
      </div>`;
  } else if (aba === 'lab') {
    const an = R.analise;
    const faltam = Object.keys(MINERAIS).filter((m) => !R.minerais.includes(m));
    $('#pag-lab').innerHTML = `
      ${an ? `<div class="analise"><b>🔬 Analisando amostra…</b><small>Espectrômetro de raios X, microscópio eletrônico e forno de gases em ação.</small><div class="barra"><i style="width:${an.prog * 100}%"></i></div></div>` : `<div class="analise"><b>🔬 Laboratório ${E.est.size && [...E.est.values()].some((e) => e.tipo === 'laboratorio' && e.pronta) ? 'aguardando amostras' : 'ainda não construído'}</b><small>Os robôs coletam pedras diferentes com o braço e trazem aqui para descobrir do que são feitas.</small></div>`}
      ${R.amostras.length ? `<h3>Na fila (${R.amostras.length})</h3><div class="lista-est">${R.amostras.map(() => '<span>🧪 Amostra lacrada</span>').join('')}</div>` : ''}
      ${htmlAlbum(R)}
      <p class="bat-dica">Toque num mineral para ver a amostra em 3D. ${faltam.length ? `Faltam ${faltam.length}: os mais raros só aparecem longe da base ou trazidos por meteoritos.` : 'Coleção completa!'}</p>`;
  } else if (aba === 'pesq') {
    const P = R.pesquisa;
    const feitas = P.feitas.map((id) => PESQUISAS[id]).filter(Boolean);
    const niveis = Object.entries(P.niveis || {});
    const proximas = Object.entries(PESQUISAS).filter(([id, p]) => !p.repete && !P.feitas.includes(id) && id !== P.atual);
    trocarHtml($('#pesq-voto'), htmlVotacao(R));
    trocarHtml($('#pesq-resto'), `
      ${P.atual ? `<div class="pesq-atual"><b>🧠 ${esc(P.nome)}</b><small style="display:block;color:var(--fraco);margin-top:2px">${esc(PESQUISAS[P.atual].desc)}</small><div class="barra ouro"><i style="width:${Math.min(100, P.pontos / P.custo * 100)}%"></i></div><small class="mono" style="display:block;margin-top:6px;color:var(--fraco)">${P.pontos} / ${P.custo} pontos</small></div>` : ''}
      <h3>Concluídas (${feitas.length})</h3>
      <div class="pesq-lista">${feitas.map((p) => `<span>✔ ${esc(p.nome)}</span>`).join('') || '<p class="vazio">Nenhuma ainda.</p>'}</div>
      ${niveis.length ? `<h3>Melhorias</h3><div class="pesq-lista">${niveis.map(([id, n]) => `<span>${esc(PESQUISAS[id].nome)} · nível ${n}</span>`).join('')}</div>` : ''}
      ${proximas.length ? `<h3>Ainda por descobrir</h3><div class="pesq-lista">${proximas.map(([, p]) => `<span class="prox">🔒 ${esc(p.nome)}</span>`).join('')}</div>` : ''}`);
  } else if (aba === 'evol') renderEvolucao();
  else if (aba === 'trip') renderTripulacao();
  else if (aba === 'diario') renderDiario();
}
function renderDiario() {
  if (aba !== 'diario') return;
  const t = tmAgora();
  $('#diario').innerHTML = E.diario.slice().reverse().map((d) => {
    const s = t - d.t;
    const quando = s < 60 ? 'agora' : s < 3600 ? `há ${Math.round(s / 60)} min` : s < 86400 ? `há ${Math.round(s / 3600)} h` : `há ${Math.round(s / 86400)} dias`;
    return `<li><span class="ic">${d.ic}</span><span><small>${quando}</small>${esc(d.txt)}</span></li>`;
  }).join('');
}

// ---------------- ficha da construção (toque no mapa) ----------------
const PASSIVA = new Set(['modulo', 'silo', 'bateria', 'doca', 'posto', 'habitat']);
const VAGAS_RECARGA = { modulo: 1, doca: 2, posto: 1 };
const PROCESSO = { fundicao: ['ilmenita', 'metal', 0.3], refinaria: ['anortosito', 'silicio', 0.3], vidraria: ['regolito', 'vidro', 1], eletrolise: ['agua', 'combustivel', 0.5] };
const nf = (v, c = 0) => (+v || 0).toFixed(c).replace('.', ',');
const pctTxt = (f) => Math.round(Math.max(0, Math.min(1, f)) * 100) + '<em>%</em>';
let fichaId = null, fichaHtml = '';
function abrirFicha(id) {
  if (!E.est.has(id)) return;
  fichaId = id; fichaHtml = '';
  cena?.marcarEstrutura(id);
  if (E.modo === 'mapa') cena?.focarEstrutura(id);
  E.autoPausa = performance.now();
  document.body.classList.add('com-ficha');
  $('#ficha-est').classList.add('on'); $('#ficha-est').setAttribute('aria-hidden', 'false');
  renderFicha();
}
function fecharFicha() {
  if (fichaId == null) return;
  fichaId = null; cena?.marcarEstrutura(null);
  document.body.classList.remove('com-ficha');
  $('#ficha-est').classList.remove('on'); $('#ficha-est').setAttribute('aria-hidden', 'true');
}
// gelo da cratera onde o extrator está
function geloDoExtrator(e) {
  let melhor = null, bd = Infinity;
  for (const d of cena.mundo.depositosPerto(e.x, e.z, 45)) { if (d.tipo !== 'gelo') continue; const k = Math.hypot(d.x - e.x, d.z - e.z); if (k < bd) { bd = k; melhor = d; } }
  if (!melhor) return null;
  const st = cena.deps.get(melhor.id);
  return Math.max(0, st ? st.rest : melhor.qtd) / melhor.qtd;
}
// por que a construção está parada (o que dá para saber daqui)
function motivoParada(e, R, S) {
  const est = R.estoque || {}, semEnergia = (R.energia || 0) < 3;
  const pr = PROCESSO[e.tipo];
  if (pr) {
    if ((est[pr[0]] || 0) < pr[2]) return `Falta ${RECURSOS[pr[0]].nome.toLowerCase()} no armazém: esperando os robôs trazerem mais.`;
    if (semEnergia) return 'Sem energia: a rede da colônia está vazia.';
    return `${RECURSOS[pr[1]].nome} suficiente no armazém por enquanto. Volta a funcionar quando a colônia precisar.`;
  }
  switch (e.tipo) {
    case 'painel': return S.luz <= 0.05 ? 'Noite lunar: o painel espera o Sol voltar.' : '';
    case 'reator': return 'Sem KREEP para o reator: os mineradores precisam trazer mais.';
    case 'extrator': return (geloDoExtrator(e) ?? 1) <= 0 ? 'O gelo desta cratera acabou.' : semEnergia ? 'Sem energia: a rede da colônia está vazia.' : 'Tanque de água cheio por enquanto.';
    case 'estufa': return (est.agua || 0) <= 0.2 ? 'Sem água para as plantas: esperando o extrator de gelo.' : 'Sem energia: a rede da colônia está vazia.';
    case 'fabrica': return E.robos.size >= (R.maxRobos || 99) ? `Todas as vagas ocupadas (${E.robos.size} de ${R.maxRobos} robôs). Mais docas e postos abrem vagas.` : semEnergia ? 'Sem energia: a rede da colônia está vazia.' : 'Juntando metal e silício para o próximo robô.';
    case 'plataforma': return R.pedido && R.pedido > tmAgora() ? '' : 'Esperando 60 de combustível e 40 de hélio-3 para o próximo foguete.';
  }
  return semEnergia ? 'Sem energia: a rede da colônia está vazia.' : '';
}
function renderFicha() {
  if (fichaId == null || !cena) return;
  const e = E.est.get(fichaId); if (!e) return fecharFicha();
  const R = E.resumo || {}, est = R.estoque || {}, T = ESTRUTURAS[e.tipo] || { nome: e.tipo, desc: '', custo: {} }, EN = ENERGIA[e.tipo] || {};
  const t = tmAgora(), S = sol(t);
  const cx = []; // caixinhas: [rótulo, valor, barra (0..1), classe da barra]
  let estado, cls, nota = '';
  if (!e.pronta) {
    estado = e.prog > 0 ? 'Em obra' : 'Esperando material'; cls = 'obra';
    cx.push(['Construção', pctTxt(e.prog), e.prog, '']);
    cx.push(['Materiais necessários', Object.entries(T.custo).map(([k, v]) => `<span class="fe-mat">${RECURSOS[k]?.ic || '•'} ${v}</span>`).join('') || '—']);
    nota = e.prog > 0 ? 'Os robôs construtores imprimem a estrutura com regolito, camada por camada.' : 'Os robôs estão levando os materiais do armazém até a obra.';
  } else {
    const passiva = PASSIVA.has(e.tipo);
    if (e.hp < 0.4) { estado = 'Avariada'; cls = 'ruim'; nota = 'Danificada demais para funcionar. Um robô vem soldar as placas.'; }
    else if (passiva || e.ativo) { estado = passiva ? 'Operando' : 'Funcionando'; cls = 'ok'; }
    else { estado = 'Parada'; cls = 'parada'; nota = motivoParada(e, R, S); }
    if (e.hp >= 0.4 && e.hp < 0.999 && !nota) nota = 'Desgaste nas placas: está na fila de conserto.';
    cx.push(['Integridade', pctTxt(e.hp), e.hp, e.hp < 0.4 ? 'ruim' : e.hp < 0.8 ? 'ouro' : 'verde']);
    const ef = e.hp < 0.4 ? 0.3 : 1;
    if (EN.prod) {
      const g = e.tipo === 'reator' ? (e.ativo ? EN.prod * ef : 0) : EN.prod * S.luz * ef * (e.tipo === 'painel' ? 1 + (R.pesquisa?.niveis?.celulas || 0) * 0.12 : 1);
      cx.push(['Gerando agora', `${nf(g, 1)}<em> kW</em>`]);
    }
    if (EN.gasto && !passiva) cx.push(['Consumo', e.ativo ? `${nf(EN.gasto, 1)}<em> kW</em>` : '0<em> kW</em>']);
    const pr = PROCESSO[e.tipo];
    switch (e.tipo) {
      case 'fabrica':
        if (e.d?.robo) { cx.push(['Montando', `${ICONE[e.d.robo]} ${esc(ROBOS[e.d.robo].nome)}`, null, '', 'txt']); cx.push(['Progresso', pctTxt(e.d.rp || 0), e.d.rp || 0, 'ouro']); if (!e.ativo && !nota) nota = 'Pausada: sem energia na rede.'; }
        cx.push(['Robôs fabricados', `${R.stats?.robosFeitos ?? 0}`]);
        cx.push(['Vagas', `${E.robos.size}<em> / ${R.maxRobos ?? '—'}</em>`]);
        break;
      case 'laboratorio':
        if (e.d?.analise && R.analise) cx.push(['Analisando amostra', pctTxt(R.analise.prog), R.analise.prog, '']);
        cx.push(['Amostras na fila', `${R.amostras?.length || 0}`]);
        cx.push(['Materiais descobertos', `${R.minerais?.length || 0}<em> de ${Object.keys(MINERAIS).length}</em>`]);
        break;
      case 'estufa': cx.push(['Plantas', pctTxt(e.d?.cresc || 0), e.d?.cresc || 0, 'verde']); cx.push(['Água no armazém', `${Math.floor(est.agua || 0)}`]); break;
      case 'extrator': { const g = geloDoExtrator(e); if (g != null) cx.push(['Gelo na cratera', pctTxt(g), g, '']); cx.push(['Água no armazém', `${Math.floor(est.agua || 0)}`]); break; }
      case 'reator': cx.push(['KREEP no armazém', nf(est.kreep || 0, 1)]); break;
      case 'bateria': case 'modulo': case 'posto':
        if (EN.cap) cx.push(['Guarda até', `${EN.cap}<em> kWh</em>`]);
        cx.push(['Carga da colônia', pctTxt(R.energiaCap ? R.energia / R.energiaCap : 0), R.energiaCap ? R.energia / R.energiaCap : 0, 'ouro']);
        break;
      case 'silo': cx.push(['Metal guardado', `${Math.floor(est.metal || 0)}`]); cx.push(['Regolito guardado', `${Math.floor(est.regolito || 0)}`]); cx.push(['Silício guardado', `${Math.floor(est.silicio || 0)}`]); cx.push(['Água guardada', `${Math.floor(est.agua || 0)}`]); break;
      case 'antena': case 'telescopio':
        cx.push(['Ajuda na pesquisa', e.tipo === 'antena' ? '+30<em>%</em>' : '+0,03<em> pt/s</em>']);
        if (R.pesquisa?.atual) cx.push([esc(R.pesquisa.nome), pctTxt(R.pesquisa.pontos / R.pesquisa.custo), R.pesquisa.pontos / R.pesquisa.custo, 'ouro']);
        break;
      case 'plataforma':
        cx.push(['Foguetes lançados', `${R.stats?.foguetes || 0}`]);
        if (e.d?.voo) { nota = '🚀 Foguete em voo para a Terra, levando hélio-3!'; }
        else if (R.pedido && R.pedido > t) cx.push(['Suprimentos da Terra em', `${minutos(R.pedido - t)}`, null, '', 'txt']);
        else { cx.push(['Combustível', `${Math.floor(est.combustivel || 0)}<em> / 60</em>`, Math.min(1, (est.combustivel || 0) / 60), '']); cx.push(['Hélio-3', `${Math.floor(est.he3 || 0)}<em> / 40</em>`, Math.min(1, (est.he3 || 0) / 40), '']); }
        break;
      case 'habitat': if (!nota) nota = 'Casa enterrada em regolito, pronta para os primeiros humanos.'; break;
      case 'painel': if (!nota && S.luz > 0.05) nota = 'Girando para acompanhar o Sol.'; break;
    }
    if (pr) { cx.push([`${RECURSOS[pr[0]].nome} (entra)`, `${Math.floor(est[pr[0]] || 0)}`]); cx.push([`${RECURSOS[pr[1]].nome} (sai)`, `${Math.floor(est[pr[1]] || 0)}`]); }
  }
  // robôs trabalhando em volta
  const perto = [];
  const rr = (T.r || 4) + 9;
  for (const v of cena.robos.values()) { const r = E.robos.get(v.id); if (r && Math.hypot(v.x - e.x, v.z - e.z) < rr) perto.push([v, r]); }
  if (VAGAS_RECARGA[e.tipo] && e.pronta) {
    const carregando = perto.filter(([v]) => ACOES[v.acao ?? 0] === 'recarregar').length;
    cx.push(['Recarregando', `${carregando}<em> / ${VAGAS_RECARGA[e.tipo]} vagas</em>`]);
  }
  const base = [...E.est.values()].find((x) => x.tipo === 'modulo');
  const dist = base ? Math.hypot(e.x - base.x, e.z - base.z) : 0;
  const onde = e.tipo === 'modulo' ? 'centro da base' : dist < 1000 ? `${Math.round(dist)} m da base` : `${nf(dist / 1000, 1)} km da base`;
  const html = `
    <div class="fe-topo">
      <span class="fe-ic">${ICONE_EST[e.tipo] || '🏗️'}</span>
      <div class="fe-nome"><b>${esc(T.nome)}</b><div class="fe-linha"><span class="fe-estado ${cls}"><i></i>${estado}</span><small>${onde}</small></div></div>
      <button type="button" class="fe-fechar" data-acao="fechar" aria-label="Fechar a ficha" title="Fechar">✕</button>
    </div>
    <p class="fe-desc">${esc(T.desc)}</p>
    <div class="fe-grade">${cx.map(([r, v, b, bc, bcls]) => `<div class="cx"><small>${r}</small><b class="${bcls || ''}">${v}</b>${b != null ? `<div class="barra ${bc || ''}"><i style="width:${Math.round(Math.max(0, Math.min(1, b)) * 100)}%"></i></div>` : ''}</div>`).join('')}</div>
    ${nota ? `<p class="fe-nota">${esc(nota)}</p>` : ''}
    ${perto.length ? `<div class="fe-robos"><small>Robôs aqui</small>${perto.slice(0, 6).map(([v, r]) => `<button type="button" data-robo="${r.id}" style="--cor:${COR[r.tipo]}"><span>${ICONE[r.tipo]}</span>${esc(r.nome)}<i>${ICONE_ACAO[ACOES[v.acao ?? 0]] || ''}</i></button>`).join('')}</div>` : ''}`;
  if (html !== fichaHtml) { fichaHtml = html; $('#ficha-est').innerHTML = html; }
}
$('#ficha-est').addEventListener('click', (ev) => {
  const b = ev.target.closest('button'); if (!b) return;
  if (b.dataset.acao === 'fechar') return fecharFicha();
  if (b.dataset.robo) { const id = +b.dataset.robo; fecharFicha(); escolher(id, true); }
});

// só troca o HTML quando mudou (não perde toque/rolagem de botões)
function trocarHtml(el, html) { if (el && el.dataset.html !== html) { el.innerHTML = html; el.dataset.html = html; } }
const quando = (dt) => dt < 90 ? 'agora há pouco' : dt < 3600 ? `há ${Math.round(dt / 60)} min` : dt < 86400 ? `há ${Math.round(dt / 3600)} h` : `há ${Math.round(dt / 86400)} ${Math.round(dt / 86400) === 1 ? 'dia' : 'dias'}`;
const duracao = (dt) => dt < 3600 ? `${Math.max(1, Math.round(dt / 60))} min` : dt < 86400 ? `${Math.floor(dt / 3600)} h${Math.round(dt % 3600 / 60) ? ` ${Math.round(dt % 3600 / 60)} min` : ''}` : `${Math.floor(dt / 86400)} d ${Math.floor(dt % 86400 / 3600)} h`;

// ---------------- votação da próxima pesquisa ----------------
function htmlVotacao(R) {
  const ops = R.opcoes || [];
  if (ops.length < 2) return '';
  const total = Object.values(E.votos).reduce((a, b) => a + b, 0);
  const nivel = (id) => (R.pesquisa.niveis?.[id] || 0) + (id === R.pesquisa.atual ? 1 : 0);
  return `<div class="votacao">
    <div class="voto-cab"><b>🗳️ Você escolhe a próxima pesquisa</b><small>Quando a pesquisa atual terminar, a IA começa a mais votada por quem está assistindo agora.${total ? ` ${total} ${total === 1 ? 'voto' : 'votos'} até agora.` : ''}</small></div>
    <div class="voto-ops">${ops.map((id) => {
      const P = PESQUISAS[id], n = E.votos[id] || 0, pct = total ? n / total : 0, meu = E.meuVoto === id;
      return `<button type="button" class="voto${meu ? ' meu' : ''}" data-voto="${id}" aria-pressed="${meu}">
        <span class="voto-txt"><b>${esc(P.nome)}${P.repete ? ` ${nivel(id) + 1}` : ''}</b><small>${esc(P.desc)}</small></span>
        <span class="voto-n mono">${n}</span>
        <i class="voto-barra" style="width:${Math.round(pct * 100)}%"></i>
      </button>`;
    }).join('')}</div>
  </div>`;
}
$('#pag-pesq').addEventListener('click', (ev) => {
  const b = ev.target.closest('[data-voto]'); if (!b) return;
  const id = b.dataset.voto;
  if (E.meuVoto === id) return;
  E.meuVoto = id; guardar('lua_voto', id);
  enviar({ t: 'votar', p: id });
  renderGaveta();
  aviso('🗳️', `Seu voto: <b>${esc(PESQUISAS[id].nome)}</b>. Dá para mudar até a pesquisa atual acabar.`, '', 3500);
});

// ---------------- evolução: gráficos e marcos ----------------
const SERIES = [
  { k: 1, nome: 'Robôs', un: '', fmt: (v) => String(Math.round(v)) },
  { k: 2, nome: 'Construções prontas', un: '', fmt: (v) => String(Math.round(v)) },
  { k: 3, nome: 'Área mapeada', un: ' km²', fmt: (v) => nf(v, v < 10 ? 2 : 1) },
  { k: 5, nome: 'Energia que dá para guardar', un: ' kWh', fmt: (v) => Math.round(v).toLocaleString('pt-BR') },
  { k: 7, nome: 'Pesquisas concluídas', un: '', fmt: (v) => String(Math.round(v)) },
  { k: 4, nome: 'Materiais descobertos', un: '', fmt: (v) => String(Math.round(v)) },
];
const W_G = 320, H_G = 96, PAD_G = { e: 30, d: 8, c: 8, b: 18 };
let pontosEvol = [];
function pontoAgora() {
  const R = E.resumo || {};
  const P = R.pesquisa || {};
  return [Math.round(tmAgora()), E.robos.size, [...E.est.values()].filter((e) => e.pronta).length, R.explorado || 0, R.minerais?.length || 0, R.energiaCap || 0, R.stats?.km || 0, (P.feitas?.length || 0) + Object.values(P.niveis || {}).reduce((a, b) => a + b, 0)];
}
function escalaY(max) { const passos = [1, 2, 2.5, 5, 10]; const bruto = max / 3; const pot = Math.pow(10, Math.floor(Math.log10(bruto || 1))); const p = passos.find((x) => x * pot >= bruto) * pot; return { passo: p, topo: Math.max(p, Math.ceil(max / p) * p) }; }
function grafico(S, pts) {
  const t0 = pts[0][0], t1 = pts[pts.length - 1][0] || t0 + 1;
  const max = Math.max(...pts.map((p) => p[S.k]));
  const { passo, topo } = escalaY(max || 1);
  const X = (t) => PAD_G.e + (t - t0) / Math.max(1, t1 - t0) * (W_G - PAD_G.e - PAD_G.d);
  const Y = (v) => PAD_G.c + (1 - v / topo) * (H_G - PAD_G.c - PAD_G.b);
  const linha = pts.map((p, i) => `${i ? 'L' : 'M'}${X(p[0]).toFixed(1)} ${Y(p[S.k]).toFixed(1)}`).join('');
  const area = `${linha}L${X(t1).toFixed(1)} ${Y(0)}L${X(t0).toFixed(1)} ${Y(0)}Z`;
  let grade = '';
  for (let v = 0; v <= topo + 1e-9; v += passo) grade += `<line x1="${PAD_G.e}" x2="${W_G - PAD_G.d}" y1="${Y(v).toFixed(1)}" y2="${Y(v).toFixed(1)}"/><text x="${PAD_G.e - 6}" y="${(Y(v) + 3.5).toFixed(1)}" text-anchor="end">${passo >= 1 ? Math.round(v).toLocaleString('pt-BR') : nf(v, passo >= 0.1 ? 1 : 2)}</text>`;
  const ult = pts[pts.length - 1];
  return `<figure class="graf" data-k="${S.k}">
    <figcaption><span>${S.nome}</span><b class="mono">${S.fmt(ult[S.k])}<em>${S.un}</em></b></figcaption>
    <svg viewBox="0 0 ${W_G} ${H_G}" role="img" aria-label="${S.nome}: de ${S.fmt(pts[0][S.k])} para ${S.fmt(ult[S.k])}${S.un}">
      <g class="g-grade">${grade}</g>
      <text class="g-x" x="${PAD_G.e}" y="${H_G - 4}">início</text><text class="g-x" x="${W_G - PAD_G.d}" y="${H_G - 4}" text-anchor="end">agora</text>
      <path class="g-area" d="${area}"/><path class="g-linha" d="${linha}"/>
      <circle class="g-ult" cx="${X(ult[0]).toFixed(1)}" cy="${Y(ult[S.k]).toFixed(1)}" r="4"/>
      <g class="g-mira" style="display:none"><line y1="${PAD_G.c}" y2="${H_G - PAD_G.b}"/><circle r="4"/></g>
    </svg>
    <div class="g-dica" hidden></div>
  </figure>`;
}
let chaveEvol = '';
function renderEvolucao() {
  const R = E.resumo; if (!R) return;
  const chave = E.hist.length + ':' + Object.keys(R.marcos || {}).length;
  if (chave === chaveEvol && $('#pag-evol').childElementCount) return;
  chaveEvol = chave;
  pontosEvol = [...E.hist, pontoAgora()];
  const t = tmAgora(), M = R.marcos || {};
  const feitos = MARCOS.filter((m) => M[m.id]).sort((a, b) => M[b.id] - M[a.id]);
  const faltam = MARCOS.filter((m) => !M[m.id]);
  $('#pag-evol').innerHTML = `
    ${htmlReplay()}
    <h3>Como a colônia cresceu</h3>
    ${pontosEvol.length >= 2 ? `<div class="grafs">${SERIES.map((S) => grafico(S, pontosEvol)).join('')}</div>
    <details class="tabela-evol"><summary>Ver em tabela</summary><table><thead><tr><th>Quando</th>${SERIES.map((S) => `<th>${S.nome}</th>`).join('')}</tr></thead><tbody>${pontosEvol.filter((_, i, a) => a.length <= 12 || i % Math.ceil(a.length / 12) === 0 || i === a.length - 1).reverse().map((p) => `<tr><td>${quando(t - p[0])}</td>${SERIES.map((S) => `<td>${S.fmt(p[S.k])}</td>`).join('')}</tr>`).join('')}</tbody></table></details>` : '<p class="vazio">O primeiro ponto do gráfico aparece em alguns minutos.</p>'}
    <h3>Marcos (${feitos.length} de ${MARCOS.length})</h3>
    <div class="marcos">${feitos.map((m) => `<div class="marco"><span class="m-ic">${m.ic}</span><div><b>${esc(m.nome)}</b><small>${esc(m.desc)}</small><em>${quando(t - M[m.id])}</em></div></div>`).join('')}${faltam.map((m) => `<div class="marco trancado"><span class="m-ic">🔒</span><div><b>${esc(m.nome)}</b><small>${esc(m.desc)}</small></div></div>`).join('')}</div>`;
}
// passar o dedo/mouse no gráfico mostra o valor naquele momento
$('#pag-evol').addEventListener('pointermove', (ev) => {
  const f = ev.target.closest('.graf'); if (!f || pontosEvol.length < 2) return;
  const svg = f.querySelector('svg'), box = svg.getBoundingClientRect();
  const S = SERIES.find((x) => x.k === +f.dataset.k);
  const x = (ev.clientX - box.left) / box.width * W_G;
  const t0 = pontosEvol[0][0], t1 = pontosEvol[pontosEvol.length - 1][0];
  const tAlvo = t0 + Math.max(0, Math.min(1, (x - PAD_G.e) / (W_G - PAD_G.e - PAD_G.d))) * (t1 - t0);
  let p = pontosEvol[0]; for (const q of pontosEvol) if (Math.abs(q[0] - tAlvo) < Math.abs(p[0] - tAlvo)) p = q;
  const max = Math.max(...pontosEvol.map((q) => q[S.k])), { topo } = escalaY(max || 1);
  const px = PAD_G.e + (p[0] - t0) / Math.max(1, t1 - t0) * (W_G - PAD_G.e - PAD_G.d), py = PAD_G.c + (1 - p[S.k] / topo) * (H_G - PAD_G.c - PAD_G.b);
  const mira = f.querySelector('.g-mira'); mira.style.display = '';
  mira.querySelector('line').setAttribute('x1', px); mira.querySelector('line').setAttribute('x2', px);
  mira.querySelector('circle').setAttribute('cx', px); mira.querySelector('circle').setAttribute('cy', py);
  const d = f.querySelector('.g-dica'); d.hidden = false;
  d.innerHTML = `<b>${S.fmt(p[S.k])}${S.un}</b> ${quando(tmAgora() - p[0])}`;
  d.style.left = Math.max(0, Math.min(box.width - 120, px / W_G * box.width - 60)) + 'px';
});
$('#pag-evol').addEventListener('pointerout', (ev) => {
  const f = ev.target.closest('.graf'); if (!f || f.contains(ev.relatedTarget)) return;
  f.querySelector('.g-mira').style.display = 'none'; f.querySelector('.g-dica').hidden = true;
});

// ---------------- tempestade solar e outros eventos ----------------
function hudEvento() {
  const v = E.resumo?.evento, el = $('#evento');
  document.body.classList.toggle('tempestade', !!v && tmAgora() >= v.ini);
  if (!v) { el.classList.remove('on'); return; }
  const t = tmAgora();
  const txt = t < v.ini ? `⚠️ <b>Explosão solar!</b> As partículas chegam em <b class="mono">${formatarT(v.ini - t).replace(/^0:/, '')}</b>` : `⚡ <b>Tempestade solar</b> · robôs em modo seguro · <b class="mono">${formatarT(Math.max(0, v.fim - t)).replace(/^0:/, '')}</b>`;
  el.innerHTML = txt; el.classList.add('on');
}
function confete() {
  const box = document.createElement('div'); box.className = 'confete';
  const cores = ['#ffcf6b', '#5fd4ff', '#3ff28d', '#ff8a5c', '#c59bff', '#ffffff'];
  for (let i = 0; i < 70; i++) {
    const p = document.createElement('i');
    p.style.cssText = `left:${Math.random() * 100}%;background:${cores[i % cores.length]};animation-delay:${Math.random() * 0.6}s;animation-duration:${2.2 + Math.random() * 1.8}s;--gx:${(Math.random() - 0.5) * 160}px;--gr:${Math.random() * 900 - 450}deg;width:${5 + Math.random() * 5}px;height:${8 + Math.random() * 8}px`;
    box.appendChild(p);
  }
  document.body.appendChild(box); setTimeout(() => box.remove(), 4800);
}

// ---------------- reações de quem assiste ----------------
const REACOES = ['👏', '😮', '❤️', '🚀', '🤖', '🌕'];
const painelReacao = $('#reacoes');
painelReacao.innerHTML = REACOES.map((e) => `<button type="button" data-r="${e}" aria-label="Reagir com ${e}">${e}</button>`).join('');
$('#btn-reagir').onclick = (ev) => { ev.stopPropagation(); const v = !painelReacao.classList.contains('on'); painelReacao.classList.toggle('on', v); $('#btn-reagir').setAttribute('aria-expanded', v); };
painelReacao.addEventListener('click', (ev) => {
  const b = ev.target.closest('[data-r]'); if (!b) return;
  const agora = performance.now(); if (agora - (E.ultReacao || 0) < 650) return; E.ultReacao = agora;
  enviar({ t: 'reacao', e: b.dataset.r });
  if (!E.conectado) reacaoNaTela(b.dataset.r, '', true);
});
document.addEventListener('pointerdown', (ev) => { if (painelReacao.classList.contains('on') && !painelReacao.contains(ev.target) && ev.target !== $('#btn-reagir') && !$('#btn-reagir').contains(ev.target)) { painelReacao.classList.remove('on'); $('#btn-reagir').setAttribute('aria-expanded', 'false'); } });
function reacaoNaTela(e, nome, minha) {
  const box = $('#voando');
  if (box.childElementCount > 24) box.firstChild.remove();
  const d = document.createElement('div'); d.className = 'voa' + (minha ? ' minha' : '');
  d.style.setProperty('--x', `${Math.round((Math.random() - 0.5) * 70)}px`);
  d.style.setProperty('--d', `${3.2 + Math.random() * 1.4}s`);
  d.innerHTML = `<span>${esc(e)}</span>${nome && !minha ? `<small>${esc(nome)}</small>` : ''}`;
  box.appendChild(d); setTimeout(() => d.remove(), 5000);
}

// ---------------- foto da câmera ----------------
async function tirarFoto() {
  if (!cena) return;
  const flash = $('#flash'); flash.classList.remove('on'); void flash.offsetWidth; flash.classList.add('on');
  cena.quadro(E.resumo); // desenha agora e copia antes do navegador limpar a tela
  const src = cena.canvas;
  const w = src.width, h = src.height;
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  const g = c.getContext('2d'); g.drawImage(src, 0, 0);
  const k = w / src.clientWidth, S = sol(tmAgora()), r = E.robos.get(E.seguido);
  const grad = g.createLinearGradient(0, h - 90 * k, 0, h); grad.addColorStop(0, 'rgba(0,0,0,0)'); grad.addColorStop(1, 'rgba(0,0,0,.6)');
  g.fillStyle = grad; g.fillRect(0, h - 90 * k, w, 90 * k);
  g.fillStyle = '#fff'; g.font = `700 ${18 * k}px "Space Grotesk", sans-serif`; g.textBaseline = 'alphabetic';
  g.fillText('🌕 Lua ao Vivo', 16 * k, h - 38 * k);
  g.fillStyle = 'rgba(255,255,255,.8)'; g.font = `600 ${12.5 * k}px Inter, sans-serif`;
  g.fillText(`${S.dia ? `Dia lunar ${S.diaN}` : 'Noite lunar'} · ${E.modo === 'robo' && r ? `câmera de ${r.nome}` : r ? `seguindo ${r.nome}` : 'colônia'} · ${E.robos.size} robôs`, 16 * k, h - 18 * k);
  const blob = await new Promise((ok) => c.toBlob(ok, 'image/jpeg', 0.92));
  if (!blob) return aviso('📸', 'Não consegui salvar a foto neste aparelho.', '', 3000);
  const arq = new File([blob], `lua-ao-vivo-${Date.now()}.jpg`, { type: 'image/jpeg' });
  if (navigator.canShare?.({ files: [arq] }) && matchMedia('(pointer: coarse)').matches) {
    try { await navigator.share({ files: [arq], title: 'Lua ao Vivo', text: 'Olha a colônia na Lua agora!' }); return; } catch (e) { if (e?.name === 'AbortError') return; }
  }
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a'); a.href = url; a.download = arq.name; document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
  aviso('📸', 'Foto salva!', '', 2500);
}
$('#btn-foto').onclick = tirarFoto;

// ---------------- enquanto você esteve fora ----------------
function resumoAusencia(L, visto) {
  const agora = L.t;
  if (!visto || visto > agora || agora - visto < 900) return;
  const ev = E.diario.filter((d) => d.t > visto);
  if (!ev.length) return;
  const conta = (ics) => ev.filter((d) => ics.includes(d.ic)).length;
  const h0 = [...E.hist].reverse().find((p) => p[0] <= visto && visto - p[0] < 1800); // só serve um ponto bem perto de quando a pessoa saiu
  const ag = pontoAgora();
  const itens = [
    ['🤖', 'robôs novos', h0 ? Math.max(0, ag[1] - h0[1]) : conta(['🤖'])],
    ['🏗️', 'construções prontas', h0 ? Math.max(0, ag[2] - h0[2]) : conta(['🏗️'])],
    ['💎', 'descobertas', conta(['💎'])],
    ['🧪', 'pesquisas', conta(['🧪', '📈'])],
    ['🚀', 'foguetes', conta(['🚀'])],
    ['🗺️', 'km² mapeados', h0 ? nf(Math.max(0, ag[3] - h0[3]), 2) : 0],
  ].filter((x) => x[2] && x[2] !== '0,00');
  // destaques: no máximo 2 de cada tipo, para não virar uma lista só de foguetes
  const porIc = {}, destaques = [];
  for (const d of ev.slice().reverse()) {
    if (!['🏆', '💎', '🤖', '🚀', '⚡', '〰️', '🧪', '📦'].includes(d.ic) || (porIc[d.ic] = (porIc[d.ic] || 0) + 1) > 2) continue;
    destaques.push(d); if (destaques.length >= 5) break;
  }
  if (!itens.length && !destaques.length) return;
  const m = $('#ausencia');
  m.innerHTML = `<div class="aus-cartao" role="dialog" aria-modal="true" aria-labelledby="aus-tit">
    <small class="aus-pre">Bem-vindo de volta 👋</small>
    <h2 id="aus-tit">Enquanto você esteve fora <span>(${duracao(agora - visto)})</span></h2>
    ${itens.length ? `<div class="aus-num">${itens.map(([ic, txt, n]) => `<div><span>${ic}</span><b class="mono">+${n}</b><small>${txt}</small></div>`).join('')}</div>` : ''}
    ${destaques.length ? `<ol class="aus-lista">${destaques.map((d) => `<li><span>${d.ic}</span><p>${esc(d.txt)}<small>${quando(agora - d.t)}</small></p></li>`).join('')}</ol>` : ''}
    <button type="button" class="aus-ok" id="aus-ok">Continuar assistindo</button>
  </div>`;
  m.classList.add('on');
  const fechar = () => m.classList.remove('on');
  $('#aus-ok').onclick = fechar;
  m.onclick = (ev) => { if (ev.target === m) fechar(); };
  $('#aus-ok').focus({ preventScroll: true });
}

// ---------------- avisos ----------------
function aviso(ic, html, cls = '', ms = 5000, aoTocar) {
  const box = $('#avisos');
  while (box.children.length >= 3) box.firstChild.remove();
  const d = document.createElement('div'); d.className = 'aviso ' + cls;
  d.innerHTML = `<span class="ic">${ic}</span><span>${html}</span>`;
  if (aoTocar) { d.classList.add('toque'); d.onclick = () => { aoTocar(); d.remove(); }; }
  box.appendChild(d);
  setTimeout(() => { d.classList.add('sai'); setTimeout(() => d.remove(), 400); }, ms);
}

// ---------------- rótulos 3D ----------------
const rotulos = new Map();
function rotulo(chave, cls) {
  let el = rotulos.get(chave);
  if (!el) { el = document.createElement('div'); el.className = 'rot ' + cls; $('#rotulos').appendChild(el); rotulos.set(chave, el); el.dataset.html = ''; }
  el.dataset.uso = '1';
  return el;
}
function atualizarRotulos(foco) {
  for (const el of rotulos.values()) el.dataset.uso = '';
  const mapa = E.modo === 'mapa';
  if (E.modo !== 'robo') {
    for (const v of cena.robos.values()) {
      if (v.id === E.seguido && !mapa) continue;
      const r = E.robos.get(v.id); if (!r) continue;
      const p = cena.naTela(v.x, v.y + 2.7 * (v.m.escala || 1), v.z); if (!p || (!mapa && p[2] > 220)) continue;
      const el = rotulo('r' + v.id, 'rob');
      const html = `<i>${ICONE[r.tipo]}</i>${esc(r.nome)}<span class="mb"><u style="width:${v.bat ?? 0}%;background:${(v.bat ?? 0) < 25 ? 'var(--vermelho)' : 'var(--verde)'}"></u></span>`;
      if (el.dataset.html !== html) { el.innerHTML = html; el.dataset.html = html; }
      el.style.transform = `translate(${p[0]}px, ${p[1]}px) translate(-50%, -100%)`;
      el.style.opacity = mapa ? 1 : Math.max(0.35, 1 - p[2] / 240);
    }
    const lim = mapa ? 1400 : 230;
    for (const [id, st] of cena.deps) {
      if (!st.desc || st.rest <= 0) continue;
      const d = cena.mundo.deposito(id); if (!d) continue;
      const dx = d.x - foco.x, dz = d.z - foco.z; if (dx * dx + dz * dz > lim * lim) continue;
      const p = cena.naTela(d.x, cena.mundo.alt(d.x, d.z) + 3, d.z); if (!p) continue;
      const conhecido = E.resumo?.minerais.includes(d.tipo);
      const pct = Math.round(Math.max(0, st.rest) / d.qtd * 100);
      const el = rotulo('d' + id, 'dep');
      const html = `<span class="bolinha" style="--cor:${DEPOSITOS[d.tipo].cor}"></span>${conhecido ? esc(MINERAIS[d.tipo].nome) : '❓ Desconhecido'}${pct < 100 ? ` · ${pct}%` : ''}`;
      if (el.dataset.html !== html) { el.innerHTML = html; el.dataset.html = html; }
      el.style.transform = `translate(${p[0]}px, ${p[1]}px) translate(-50%, -100%)`;
    }
    for (const e of E.est.values()) {
      if (e.pronta) continue;
      const p = cena.naTela(e.x, cena.mundo.alt(e.x, e.z) + 5, e.z); if (!p || p[2] > (mapa ? 2000 : 300)) continue;
      const el = rotulo('e' + e.id, 'obra');
      const html = `🏗️ ${esc(ESTRUTURAS[e.tipo].nome)} · ${Math.round(e.prog * 100)}%`;
      if (el.dataset.html !== html) { el.innerHTML = html; el.dataset.html = html; }
      el.style.transform = `translate(${p[0]}px, ${p[1]}px) translate(-50%, -100%)`;
    }
  }
  if (E.modo !== 'robo') rotulosCrateras(rotulo, foco, mapa);
  if (fichaId != null && E.modo !== 'robo') {
    const e = E.est.get(fichaId);
    const p = e && e.pronta && cena.naTela(e.x, cena.mundo.alt(e.x, e.z) + (ESTRUTURAS[e.tipo]?.r || 4) + 2, e.z);
    if (p) {
      const el = rotulo('sel', 'sel');
      const html = `${ICONE_EST[e.tipo] || '🏗️'} ${esc(ESTRUTURAS[e.tipo].nome)}`;
      if (el.dataset.html !== html) { el.innerHTML = html; el.dataset.html = html; }
      el.style.transform = `translate(${p[0]}px, ${p[1]}px) translate(-50%, -100%)`;
    }
  }
  for (const [k, el] of rotulos) if (!el.dataset.uso) { el.remove(); rotulos.delete(k); }
}

// ---------------- diretor automático ----------------
const INTERESSE = { construir: 6, amostra: 7, minerar: 5, reparar: 5, escanear: 3, descarregar: 3, pegar: 3, voar: 4, andar: 2, recarregar: 0, parado: 0, hibernar: -2 };
function diretor() {
  if (!E.auto || !cena || fichaId != null || RX.replay) return;
  if (E.modo === 'mapa' && cena.cam.mapaSolto) return; // a pessoa está explorando o mapa
  const agora = performance.now();
  if (E.autoPausa && agora - E.autoPausa < 60000) return;
  const atual = cena.robos.get(E.seguido);
  const aI = atual ? INTERESSE[ACOES[atual.acao ?? 0]] : -9;
  const passou = agora - (E.ultimaTroca || 0);
  if (passou > 50000 || (aI <= 0 && passou > 12000)) {
    let melhor = null, bv = -Infinity;
    for (const v of cena.robos.values()) {
      const s = INTERESSE[ACOES[v.acao ?? 0]] + Math.random() * 2.5 - (v.id === E.seguido ? 2 : 0);
      if (s > bv) { bv = s; melhor = v; }
    }
    if (melhor) escolher(melhor.id, false);
  }
  // nos momentos de braço trabalhando, alterna para a câmera do robô de vez em quando
  if (E.modo !== 'mapa' && atual && agora - (E.ultimoModo || 0) > 22000) {
    const ac = ACOES[atual.acao ?? 0];
    const close = ['minerar', 'amostra', 'construir', 'reparar'].includes(ac);
    E.ultimoModo = agora;
    const quer = close && E.modo === 'seguir' && Math.random() < 0.55 ? 'robo' : E.modo === 'seguir' && !close && Math.random() < 0.3 ? 'cinema' : 'seguir';
    if (quer !== E.modo) setModo(quer, false);
  }
}

// ---------------- controles ----------------
function setModo(m, peloUsuario = true) {
  if (m !== 'mapa') fecharFicha();
  else if (peloUsuario && E.modo !== 'mapa') {
    const n = Number(ler('lua_dica_mapa')) || 0;
    if (n < 3) { guardar('lua_dica_mapa', n + 1); setTimeout(() => aviso('👆', 'Toque numa construção do mapa para ver o status dela.', 'fixo', 4500), 400); }
  }
  E.modo = m;
  if (peloUsuario) E.ultimoModo = performance.now() + 40000;
  document.body.classList.toggle('modo-robo', m === 'robo');
  document.querySelectorAll('.seg button').forEach((b) => { const on = b.dataset.modo === m; b.classList.toggle('on', on); b.setAttribute('aria-checked', on); });
  cena?.setModo(m);
  hudRobo();
}
// menu de câmeras: no celular fica recolhido mostrando só o modo atual; toca para abrir
const camNav = $('#cameras');
const camAberta = () => !camNav.classList.contains('fechada');
function abrirCameras(v) { camNav.classList.toggle('fechada', !v); if (innerWidth >= 820) guardar('lua_cam', v ? '1' : '0'); }
abrirCameras(innerWidth >= 820 && ler('lua_cam') !== '0');
document.querySelectorAll('.seg button').forEach((b) => b.onclick = () => {
  if (!camAberta()) return abrirCameras(true);
  setModo(b.dataset.modo);
  if (innerWidth < 820) setTimeout(() => abrirCameras(false), 350);
});
// toque fora do menu aberto (no celular) fecha
document.addEventListener('pointerdown', (ev) => { if (innerWidth < 820 && camAberta() && !ev.target.closest?.('.seg, .btn-auto')) abrirCameras(false); });
// cartão do robô: minimizar / expandir
const cartao = $('#cartao-robo');
function minimizarCartao(v) {
  cartao.classList.toggle('mini', v); guardar('lua_cartao_mini', v ? '1' : '0');
  const b = $('#btn-cr-min'); b.setAttribute('aria-expanded', !v); b.setAttribute('aria-label', v ? 'Expandir o cartão do robô' : 'Minimizar o cartão do robô'); b.title = v ? 'Expandir' : 'Minimizar';
}
minimizarCartao(ler('lua_cartao_mini') === '1');
$('#btn-cr-min').onclick = (ev) => { ev.stopPropagation(); minimizarCartao(!cartao.classList.contains('mini')); };
cartao.onclick = () => { if (cartao.classList.contains('mini')) minimizarCartao(false); };
// tela limpa: esconde todos os painéis, fica só a imagem
function telaLimpa(v) {
  document.body.classList.toggle('tela-limpa', v);
  $('#btn-limpa').setAttribute('aria-pressed', v);
  $('#btn-limpa').setAttribute('aria-label', v ? 'Mostrar os painéis' : 'Tela limpa: esconder os painéis');
}
$('#btn-limpa').onclick = () => { const v = !document.body.classList.contains('tela-limpa'); telaLimpa(v); if (v) aviso('🎬', 'Tela limpa. Toque no botão de cantinhos lá em cima para ver os painéis de novo.', 'fixo', 3000); };
function setAuto(v) {
  E.auto = v; guardar('lua_auto', v ? '1' : '0'); camNav.classList.toggle('auto', v);
  $('#btn-auto').setAttribute('aria-pressed', v);
  if (v) { E.autoPausa = 0; E.ultimaTroca = 0; aviso('🎬', 'Diretor automático ligado: a câmera vai atrás das cenas mais interessantes.', '', 3500); }
}
$('#btn-auto').onclick = () => setAuto(!E.auto);
$('#btn-colonia').onclick = () => { $('#gaveta').classList.add('on'); $('#gaveta').setAttribute('aria-hidden', 'false'); renderGaveta(); };
$('#btn-fechar').onclick = () => fecharGaveta();
document.querySelectorAll('.abas button').forEach((b) => b.onclick = () => {
  aba = b.dataset.aba;
  if (aba === 'trip') pedirTripulacao();
  document.querySelectorAll('.abas button').forEach((x) => x.classList.toggle('on', x === b));
  b.scrollIntoView({ behavior: 'smooth', inline: 'nearest', block: 'nearest' });
  document.querySelectorAll('.pag').forEach((p) => p.classList.toggle('on', p.dataset.pag === aba));
  renderGaveta();
});
$('#btn-esp').onclick = () => aviso('👁', E.esp.length > 1 ? `Assistindo agora: ${E.esp.map((p) => `${esc(p.avatar)} ${esc(p.nome)}`).join(', ')}` : 'Só você assistindo agora. Chame alguém! 🌕', '', 5000);
if (params.get('srv')) window.__luaTeste = { E, abrirFicha, fecharFicha, receber, cena: () => cena, RX, Som }; // só no servidor de teste
if (params.get('srv')) $('#lnk-menu').href = '../?srv=' + encodeURIComponent(SERVIDOR);
$('#btn-auto').setAttribute('aria-pressed', E.auto); camNav.classList.toggle('auto', E.auto);

// ---------------- laço de desenho ----------------
let ultHud = 0;
function laco() {
  requestAnimationFrame(laco);
  if (!cena) return;
  cena.tm = tmAgora();
  if (TV) quadroTV();
  const foco = cena.quadro(E.resumo);
  quadroReplay();
  atualizarRotulos(foco);
  const agora = performance.now();
  if (agora - ultHud > 250) {
    ultHud = agora; hudRecursos();
    if (!TV) { hudRobo(); hudFaixa(); diretor(); renderFicha(); renderFichaRobo(); }
    if (E.resumo?.evento) hudEvento();
    if (Som.ligado) { const v = cena.robos.get(E.seguido); Som.motor(v?.vel || 0, E.modo === 'robo' ? 1 : E.modo === 'seguir' ? 0.6 : E.modo === 'cinema' ? 0.4 : 0); }
  }
  if (E.pronto && agora - (E.ultVisto || 0) > 15000 && !document.hidden) { E.ultVisto = agora; guardar('lua_visto', Math.round(tmAgora())); }
}

document.addEventListener('visibilitychange', () => { if (!document.hidden && !E.conectado) { tentativas = 0; abrindo = false; conectar(); } });
window.VozSala?.iniciar({ enviar, meuId: () => E.eu, jogador: (id) => { const p = E.esp.find((x) => x.id === id); return p ? { nome: p.nome, avatar: p.avatar, cor: '#5fd4ff' } : null; } });
// ---------------- recursos extras (batismo, sinal, tripulação, álbum, replay) ----------------
function vibrar(a) { if (!TV && navigator.userActivation?.hasBeenActive !== false && navigator.vibrate) try { navigator.vibrate(a); } catch {} }
function fecharGaveta() { $('#gaveta').classList.remove('on'); $('#gaveta').setAttribute('aria-hidden', 'true'); }
iniciarRecursos({ E, enviar, aviso, tmAgora, cena: () => cena, confete, vibrar, som: (t) => Som.evento(t), aba: () => aba, fecharGaveta, setModo, COR, ICONE });
// tocar no robô do cartão abre a ficha completa
$('#cr-av').onclick = $('#cr-nome').onclick = (ev) => { if (cartao.classList.contains('mini')) return; ev.stopPropagation(); abrirFichaRobo(E.seguido); };
// som ambiente (desligado por padrão)
function hudSom() { const b = $('#btn-som'); b.querySelector('span').textContent = Som.ligado ? '🔊' : '🔈'; b.setAttribute('aria-pressed', Som.ligado); b.title = Som.ligado ? 'Desligar o som' : 'Ligar o som ambiente'; }
$('#btn-som').onclick = () => { if (Som.ligado) { Som.desligar(); guardar('lua_som', '0'); } else { Som.ligar(); guardar('lua_som', '1'); } hudSom(); };
if (ler('lua_som') === '1') { const liga = () => { if (!Som.ligado) { Som.ligar(); hudSom(); } removeEventListener('pointerdown', liga); }; addEventListener('pointerdown', liga); }
hudSom();
if (TV) iniciarTV({ E, cena: () => cena, setModo, tmAgora, esc, COR, ICONE, ICONE_ACAO, ICONE_EST, Som, R: RX });
else setModo(E.modo, false);
conectar();
