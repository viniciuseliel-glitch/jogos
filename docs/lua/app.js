// Lua ao Vivo — conexão com o servidor, interface e "diretor" de câmera.
import { Cena } from './cena.js?v=4';
import { sol, proximaVirada, DEPOSITOS } from './mundo.js?v=4';
import { ROBOS, ESTRUTURAS, MINERAIS, PESQUISAS, RECURSOS, A, ACOES } from './dados.js?v=4';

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

const E = {
  robos: new Map(), est: new Map(), resumo: null, diario: [], esp: [],
  seguido: Number(ler('lua_seguido')) || 0, auto: ler('lua_auto') !== '0', modo: 'seguir',
  tm: 0, tmEm: 0, conectado: false, pronto: false, emJogo: true,
};

// ---------------- qualidade gráfica ----------------
function qualidade() {
  const q = params.get('q'); if (q) return q;
  const cel = matchMedia('(pointer: coarse)').matches;
  if ((navigator.deviceMemory && navigator.deviceMemory <= 3) || (navigator.hardwareConcurrency || 8) <= 4) return 'baixa';
  return cel ? 'media' : 'alta';
}

let cena = null;
function criarCena(semente) {
  if (cena) return;
  cena = new Cena($('#tela3d'), semente, { qualidade: qualidade(), aoTocarRobo: (id) => { escolher(id, true); } });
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
    enviar({ t: 'entrar', jogo: 'lua', nome: ler('jv_nome') || 'Visitante', avatar: ler('jv_avatar') || '🧑‍🚀' });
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
    case 'lua_s': E.resumo = m.s; tempo(m.s.t); hudResumo(); return;
    case 'lua_d': return novoDiario(m.d);
    case 'lua_fx': return efeito(m.fx);
    case 'lua_v': E.esp = m.lista; $('#n-esp').textContent = m.lista.length; if (m.entrou) aviso('👋', `<b>${esc(m.entrou)}</b> chegou para assistir`, '', 3000); return;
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
  $('#n-esp').textContent = E.esp.length;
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
}

function tempo(tm) { E.tm = tm; E.tmEm = performance.now(); }
const tmAgora = () => E.tm + (performance.now() - E.tmEm) / 1000;

// ---------------- eventos ----------------
function efeito(fx) {
  cena.fx(fx);
  if (fx.tipo === 'nasceu') { if (E.auto) setTimeout(() => escolher(fx.id, false), 1500); }
  if (fx.tipo === 'descoberta') { const M = MINERAIS[fx.mineral]; aviso('💎', `<b>Descoberta: ${esc(M.nome)}</b> <code>${esc(M.formula)}</code><br>${esc(M.texto)}`, 'ouro', 9000); }
  if (fx.tipo === 'meteoro') aviso('☄️', 'Impacto de micrometeorito!', '', 3500);
  if (fx.tipo === 'lancamento') aviso('🚀', '<b>Lançamento!</b> Foguete partindo para a Terra.', 'ouro', 6000);
}
const IMPORTANTE = new Set(['🤖', '🏗️', '🚀', '📦', '🧪', '🔬', '🌅', '🌑', '🪫']);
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
    b.innerHTML = `<span class="av">${ICONE[r.tipo]}<i></i></span><span><b>${esc(r.nome)}</b><small>—</small></span>`;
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
  if ($('#gaveta').classList.contains('on')) renderGaveta();
}

// faixa de robôs: bateria e ação de cada um
function hudFaixa() {
  for (const c of document.querySelectorAll('.faixa-robos .chip')) {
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
      <h3>Materiais descobertos (${R.minerais.length} de ${Object.keys(MINERAIS).length})</h3>
      <div class="minerais">
        ${R.minerais.map((m) => { const M = MINERAIS[m]; const cor = DEPOSITOS[m]?.cor || '#8b867f'; return `<div class="mineral" style="--cor:${cor}"><span class="pedra"></span><div><b>${esc(M.nome)}</b><code>${esc(M.formula)}</code><p>${esc(M.texto)}</p></div></div>`; }).join('')}
        ${faltam.map(() => `<div class="mineral oculto"><span class="pedra"></span><div><b>???</b><p>Ainda não encontrado. Os robôs seguem explorando.</p></div></div>`).join('')}
      </div>`;
  } else if (aba === 'pesq') {
    const P = R.pesquisa;
    const feitas = P.feitas.map((id) => PESQUISAS[id]).filter(Boolean);
    const niveis = Object.entries(P.niveis || {});
    const proximas = Object.entries(PESQUISAS).filter(([id, p]) => !p.repete && !P.feitas.includes(id) && id !== P.atual);
    $('#pag-pesq').innerHTML = `
      ${P.atual ? `<div class="pesq-atual"><b>🧠 ${esc(P.nome)}</b><small style="display:block;color:var(--fraco);margin-top:2px">${esc(PESQUISAS[P.atual].desc)}</small><div class="barra ouro"><i style="width:${Math.min(100, P.pontos / P.custo * 100)}%"></i></div><small class="mono" style="display:block;margin-top:6px;color:var(--fraco)">${P.pontos} / ${P.custo} pontos</small></div>` : ''}
      <h3>Concluídas (${feitas.length})</h3>
      <div class="pesq-lista">${feitas.map((p) => `<span>✔ ${esc(p.nome)}</span>`).join('') || '<p class="vazio">Nenhuma ainda.</p>'}</div>
      ${niveis.length ? `<h3>Melhorias</h3><div class="pesq-lista">${niveis.map(([id, n]) => `<span>${esc(PESQUISAS[id].nome)} · nível ${n}</span>`).join('')}</div>` : ''}
      ${proximas.length ? `<h3>Ainda por descobrir</h3><div class="pesq-lista">${proximas.map(([, p]) => `<span class="prox">🔒 ${esc(p.nome)}</span>`).join('')}</div>` : ''}`;
  } else if (aba === 'diario') renderDiario();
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

// ---------------- avisos ----------------
function aviso(ic, html, cls = '', ms = 5000) {
  const box = $('#avisos');
  while (box.children.length >= 3) box.firstChild.remove();
  const d = document.createElement('div'); d.className = 'aviso ' + cls;
  d.innerHTML = `<span class="ic">${ic}</span><span>${html}</span>`;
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
      if (!st.desc) continue;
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
  for (const [k, el] of rotulos) if (!el.dataset.uso) { el.remove(); rotulos.delete(k); }
}

// ---------------- diretor automático ----------------
const INTERESSE = { construir: 6, amostra: 7, minerar: 5, reparar: 5, escanear: 3, descarregar: 3, pegar: 3, voar: 4, andar: 2, recarregar: 0, parado: 0, hibernar: -2 };
function diretor() {
  if (!E.auto || !cena) return;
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
    const quer = close && E.modo === 'seguir' && Math.random() < 0.55 ? 'robo' : 'seguir';
    if (quer !== E.modo) setModo(quer, false);
  }
}

// ---------------- controles ----------------
function setModo(m, peloUsuario = true) {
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
document.addEventListener('pointerdown', (ev) => { if (innerWidth < 820 && camAberta() && !camNav.contains(ev.target)) abrirCameras(false); });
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
$('#btn-fechar').onclick = () => { $('#gaveta').classList.remove('on'); $('#gaveta').setAttribute('aria-hidden', 'true'); };
document.querySelectorAll('.abas button').forEach((b) => b.onclick = () => {
  aba = b.dataset.aba;
  document.querySelectorAll('.abas button').forEach((x) => x.classList.toggle('on', x === b));
  document.querySelectorAll('.pag').forEach((p) => p.classList.toggle('on', p.dataset.pag === aba));
  renderGaveta();
});
$('#btn-esp').onclick = () => aviso('👁', E.esp.length > 1 ? `Assistindo agora: ${E.esp.map((p) => `${esc(p.avatar)} ${esc(p.nome)}`).join(', ')}` : 'Só você assistindo agora. Chame alguém! 🌕', '', 5000);
if (params.get('srv')) $('#lnk-menu').href = '../?srv=' + encodeURIComponent(SERVIDOR);
$('#btn-auto').setAttribute('aria-pressed', E.auto); camNav.classList.toggle('auto', E.auto);

// ---------------- laço de desenho ----------------
let ultHud = 0;
function laco() {
  requestAnimationFrame(laco);
  if (!cena) return;
  cena.tm = tmAgora();
  const foco = cena.quadro(E.resumo);
  atualizarRotulos(foco);
  const agora = performance.now();
  if (agora - ultHud > 250) { ultHud = agora; hudRobo(); hudFaixa(); diretor(); }
}

document.addEventListener('visibilitychange', () => { if (!document.hidden && !E.conectado) { tentativas = 0; abrindo = false; conectar(); } });
window.VozSala?.iniciar({ enviar, meuId: () => E.eu, jogador: (id) => { const p = E.esp.find((x) => x.id === id); return p ? { nome: p.nome, avatar: p.avatar, cor: '#5fd4ff' } : null; } });
setModo(E.modo, false);
conectar();
