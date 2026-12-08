// Modo TV da Lua ao Vivo (tv.html ou ?tv=1): tela grande tipo protetor de tela.
// Câmera aérea ampla e lenta, um diretor que alterna entre a visão geral da colônia e robôs trabalhando
// vistos do alto, e um painel grande para ler do sofá. Não precisa de mouse nem teclado.
import { sol, proximaVirada } from './mundo.js?v=6';
import { ESTRUTURAS, MINERAIS, ACOES } from './dados.js?v=6';

export const TV = new URLSearchParams(location.search).has('tv') || /\/tv(\.html)?$/.test(location.pathname);

let X = null, D = null, el = {};
const $ = (s) => document.querySelector(s);
const INTERESSE = { construir: 6, amostra: 7, minerar: 5, reparar: 5, escanear: 3, descarregar: 3, pegar: 3, voar: 4, andar: 2, recarregar: 0, parado: 0, hibernar: -2 };

export function iniciarTV(ctx) {
  X = ctx;
  document.body.classList.add('tv');
  document.title = 'Lua ao Vivo · TV';
  const box = document.createElement('div');
  box.id = 'tv'; box.className = 'tv-hud'; box.setAttribute('aria-hidden', 'true');
  box.innerHTML = `
    <div class="tv-topo">
      <div class="tv-marca"><span class="tv-lua"></span><div><h1>Lua <b>ao Vivo</b></h1><span class="tv-vivo"><i></i>AO VIVO · colônia de robôs com IA</span></div></div>
      <div class="tv-relogio"><b id="tv-hora">--:--</b><small id="tv-sol">—</small></div>
    </div>
    <div class="tv-stats" id="tv-stats"></div>
    <div class="tv-evento" id="tv-evento"></div>
    <div class="tv-baixo">
      <div class="tv-cam" id="tv-cam"></div>
      <div class="tv-dir">
        <div class="tv-card tv-missao" id="tv-missao" hidden></div>
        <div class="tv-card tv-bat" id="tv-bat" hidden></div>
        <div class="tv-card tv-qr"><img src="icones/qr-lua.svg" alt=""><div><b>Assista no celular</b><small>Vote nas pesquisas, batize robôs e mande o Sinal da Terra</small><code>viniciuseliel-glitch.github.io/jogos/lua</code></div></div>
      </div>
    </div>
    <ol class="tv-diario" id="tv-diario"></ol>
    <div class="tv-dica" id="tv-dica">Clique ou aperte <b>Enter</b> para tela cheia · <b>S</b> liga o som</div>`;
  document.body.appendChild(box);
  for (const id of ['tv-hora', 'tv-sol', 'tv-stats', 'tv-evento', 'tv-cam', 'tv-missao', 'tv-bat', 'tv-diario', 'tv-dica']) el[id] = $('#' + id);
  D = { plano: null, ate: 0, n: 0, alvo: null };
  // tela cheia, som e cursor
  const cheia = () => { if (!document.fullscreenElement) document.documentElement.requestFullscreen?.().catch(() => {}); };
  addEventListener('click', cheia);
  addEventListener('keydown', (ev) => {
    if (ev.key === 'Enter' || ev.key === 'f' || ev.key === 'F') cheia();
    if (ev.key === 's' || ev.key === 'S') { if (X.Som.ligado) X.Som.desligar(); else X.Som.ligar(); }
    if (ev.key === 'ArrowRight' || ev.key === ' ') D.ate = 0; // próxima cena
  });
  let cursorT = null;
  const mexeu = () => { document.body.classList.remove('tv-sem-cursor'); clearTimeout(cursorT); cursorT = setTimeout(() => document.body.classList.add('tv-sem-cursor'), 3000); };
  addEventListener('pointermove', mexeu); mexeu();
  setTimeout(() => el['tv-dica'].classList.add('some'), 12000);
  // não deixa a TV apagar
  let trava = null;
  const travar = async () => { try { if (!trava && navigator.wakeLock && !document.hidden) { trava = await navigator.wakeLock.request('screen'); trava.addEventListener('release', () => { trava = null; }); } } catch {} };
  travar(); document.addEventListener('visibilitychange', travar); setInterval(travar, 60000);
  X.setModo('aereo', false);
  setInterval(hud, 1000); hud();
  // de hora em hora recarrega a página (limpa memória em TVs com pouco recurso)
  setTimeout(() => { if (!X.R.replay) location.reload(); }, 6 * 3600e3);
}

// ---------------- diretor de câmera ----------------
function colonia() {
  let sx = 0, sz = 0, n = 0;
  for (const e of X.E.est.values()) if (e.pronta) { sx += e.x; sz += e.z; n++; }
  const cx = n ? sx / n : 0, cz = n ? sz / n : 0;
  const ds = [];
  for (const e of X.E.est.values()) if (e.pronta) ds.push(Math.hypot(e.x - cx, e.z - cz));
  ds.sort((a, b) => a - b);
  // ignora os postos bem distantes para não ficar longe demais
  const ext = ds.length ? ds[Math.floor(ds.length * 0.85)] : 30;
  return { cx, cz, ext: Math.max(30, ext) };
}
function roboInteressante(evitar) {
  const c = X.cena(); let melhor = null, bv = -Infinity;
  for (const v of c.robos.values()) {
    const s = (INTERESSE[ACOES[v.acao ?? 0]] ?? 0) + Math.random() * 3 - (v.id === evitar ? 4 : 0);
    if (s > bv) { bv = s; melhor = v; }
  }
  return melhor;
}
function plano(tipo, dados = {}) {
  const c = X.cena(); if (!c) return;
  const agora = performance.now();
  D.plano = tipo; D.n++;
  if (c.modo !== 'aereo' && tipo !== 'cinema') X.setModo('aereo', false);
  if (tipo === 'panorama') {
    const C = colonia();
    c.cam.aereo = { x: C.cx, z: C.cz, dist: Math.min(1100, Math.max(140, C.ext * 2.4)), pitch: 0.78 + Math.random() * 0.22, giro: (Math.random() < 0.5 ? -1 : 1) * 0.035 };
    D.alvo = null; D.ate = agora + 70000 + Math.random() * 30000;
  } else if (tipo === 'robo') {
    const v = dados.id != null ? c.robos.get(dados.id) : roboInteressante(D.alvo);
    if (!v) return plano('panorama');
    D.alvo = v.id; X.E.seguido = v.id; c.seguir(v.id);
    c.cam.aereo = { seguir: v.id, dist: dados.dist || 42 + Math.random() * 45, pitch: 0.55 + Math.random() * 0.3, giro: (Math.random() < 0.5 ? -1 : 1) * 0.06 };
    D.ate = agora + (dados.ms || 40000 + Math.random() * 15000);
  } else if (tipo === 'cinema') {
    const v = roboInteressante(D.alvo); if (!v) return plano('panorama');
    D.alvo = v.id; X.E.seguido = v.id; c.seguir(v.id);
    X.setModo('cinema', false);
    D.ate = agora + 26000;
  } else if (tipo === 'ponto') {
    c.cam.aereo = { x: dados.x, z: dados.z, dist: dados.dist || 120, pitch: dados.pitch || 0.7, giro: 0.05 };
    D.alvo = null; D.titulo = dados.titulo; D.ate = agora + (dados.ms || 25000);
  }
}
// chamado antes de cada quadro
export function quadroTV() {
  const c = X.cena(); if (!c || !X.E.pronto || X.R.replay) return;
  if (!D.plano) { plano('panorama'); return; }
  const agora = performance.now();
  if (D.plano === 'robo' && !c.robos.has(D.alvo)) D.ate = 0;
  if (agora < D.ate) return;
  // ciclo: panorama → robô → robô → (às vezes cinema) → panorama…
  const seq = D.plano === 'panorama' ? 'robo' : D.plano === 'robo' && Math.random() < 0.45 ? 'robo' : D.plano === 'robo' && Math.random() < 0.25 ? 'cinema' : 'panorama';
  plano(seq);
}
// grandes eventos puxam a câmera
export function eventoTV(fx) {
  if (!TV || !X || X.R.replay) return;
  const E = X.E;
  if (fx.tipo === 'impacto' && fx.im) setTimeout(() => plano('ponto', { x: fx.im.x, z: fx.im.z, dist: Math.max(90, fx.im.r * 9), ms: 28000, titulo: ['☄️', 'Meteorito caiu aqui!', `Cratera nova de ${Math.round(fx.im.r * 2)} m · ${fx.im.dep ? 'trouxe minerais para os robôs' : 'os batedores vão investigar'}`] }), 600);
  else if (fx.tipo === 'lancamento') { const e = E.est.get(fx.est); if (e) plano('ponto', { x: e.x, z: e.z, dist: 70, pitch: 0.35, ms: 30000, titulo: ['🚀', 'Lançamento!', 'Foguete partindo para a Terra com hélio-3'] }); }
  else if (fx.tipo === 'nasceu') setTimeout(() => plano('robo', { id: fx.id, dist: 26, ms: 35000 }), 1500);
  else if (fx.tipo === 'impulso' && fx.fase === 'ini') plano('panorama');
}

// ---------------- painel ----------------
const nf = (v, c = 0) => (+v || 0).toFixed(c).replace('.', ',');
const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const mmss = (s) => { s = Math.max(0, Math.round(s)); const h = Math.floor(s / 3600), m = Math.floor(s / 60) % 60, ss = s % 60; return h ? `${h}h${String(m).padStart(2, '0')}` : `${m}:${String(ss).padStart(2, '0')}`; };
const minutos = (s) => { const m = Math.round(s / 60); return m < 60 ? `${Math.max(1, m)} min` : `${Math.floor(m / 60)} h ${m % 60 ? (m % 60) + ' min' : ''}`; };
function troca(e, html) { if (e && e.dataset.html !== html) { e.innerHTML = html; e.dataset.html = html; } }
function hud() {
  const E = X.E, R = E.resumo, t = X.tmAgora();
  el['tv-hora'].textContent = new Date().toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
  if (!R) return;
  const S = sol(t), falta = proximaVirada(t);
  troca(el['tv-sol'], S.dia ? `☀️ Dia lunar ${S.diaN} · anoitece em ${minutos(falta)}` : `🌑 Noite lunar · amanhece em ${minutos(falta)}`);
  const prontas = [...E.est.values()].filter((e) => e.pronta).length;
  const dias = Math.max(0, Math.floor((Date.now() - R.criado) / 86400000));
  troca(el['tv-stats'], [
    ['🤖', E.robos.size, 'robôs'], ['🏗️', prontas, 'construções'], ['🗺', nf(R.explorado, 1), 'km² mapeados'],
    ['⚡', (R.energiaCap ? Math.round(R.energia / R.energiaCap * 100) : 0) + '%', 'energia'], ['💎', `${R.minerais.length}/${Object.keys(MINERAIS).length}`, 'minerais'],
    ['📅', dias ? dias : '1º', dias ? (dias === 1 ? 'dia de missão' : 'dias de missão') : 'dia de missão'],
  ].map(([ic, v, l]) => `<div><span>${ic}</span><b>${v}</b><small>${l}</small></div>`).join(''));
  // evento acontecendo
  const ev = R.evento?.tipo === 'tempestade' ? (t < R.evento.ini ? `☀️ <b>Tempestade solar chegando</b> em ${mmss(R.evento.ini - t)}: robôs indo para abrigo` : `☀️ <b>Tempestade solar!</b> Robôs protegidos · termina em ${mmss(R.evento.fim - t)}`)
    : R.impulso && t < R.impulso.fim ? `📡 <b>Sinal da Terra!</b> Robôs 35% mais rápidos · ${mmss(R.impulso.fim - t)}`
      : R.chuva && t < R.chuva.fim ? `🌠 <b>Chuva de meteoros</b> no céu da colônia` : '';
  troca(el['tv-evento'], ev); el['tv-evento'].classList.toggle('on', !!ev);
  // câmera: o que estamos vendo
  const c = X.cena(), r = D.alvo != null && E.robos.get(D.alvo);
  if (r && (D.plano === 'robo' || D.plano === 'cinema')) {
    const v = c?.robos.get(r.id), acao = ACOES[v?.acao ?? 0];
    const dia = R.roboDia?.id === r.id;
    troca(el['tv-cam'], `<div class="tv-cam-topo"><span class="tv-av" style="--cor:${X.COR[r.tipo]}">${X.ICONE[r.tipo]}</span><div><b>${esc(r.nome)}${dia ? ' 🏅' : ''}</b><small>${X.ICONE_ACAO[acao] || '•'} ${esc(r.tarefa || '—')} · 🔋 ${v?.bat ?? '—'}%</small></div></div>${r.pensa ? `<p>💭 ${esc(r.pensa)}</p>` : ''}`);
  } else if (D.plano === 'ponto' && D.titulo) {
    troca(el['tv-cam'], `<div class="tv-cam-topo"><span class="tv-av" style="--cor:#ffcf6b">${D.titulo[0]}</span><div><b>${esc(D.titulo[1])}</b><small>${esc(D.titulo[2])}</small></div></div>`);
  } else {
    const obra = [...E.est.values()].find((e) => !e.pronta);
    troca(el['tv-cam'], `<div class="tv-cam-topo"><span class="tv-av" style="--cor:#5fd4ff">🛰️</span><div><b>Visão geral da colônia</b><small>${R.desejo ? `Próximo plano da IA: ${esc(ESTRUTURAS[R.desejo]?.nome || '')}` : 'Robôs trabalhando sozinhos, 24 horas por dia'}</small></div></div>${obra ? `<p>🏗️ Construindo ${esc(ESTRUTURAS[obra.tipo]?.nome || '')} · ${Math.round(obra.prog * 100)}%</p>` : ''}`);
  }
  // pedido da Terra
  const M = R.missao;
  el['tv-missao'].hidden = !M;
  if (M) { const f = Math.min(1, M.feito / M.alvo); troca(el['tv-missao'], `<small>📨 Pedido da Terra · ${mmss(M.fim - t)}</small><b>${M.ic} ${esc(M.txt)}</b><div class="tv-barra"><i style="width:${f * 100}%"></i></div>`); }
  // batismo acontecendo
  const B = X.R.bat;
  el['tv-bat'].hidden = !B;
  if (B) { const top = B.sug.slice().sort((a, b) => b.v - a.v).slice(0, 3); troca(el['tv-bat'], `<small>${B.tipo === 'robo' ? '🍼' : '🏷️'} Batismo ao vivo · vote pelo celular</small><b>${B.tipo === 'robo' ? `Nome do novo ${esc(B.desc)}` : `Nome da ${esc(B.desc)}`}</b>${top.length ? `<div class="tv-bat-lista">${top.map((s) => `<span>${esc(s.nome)} <em>${s.v}</em></span>`).join('')}</div>` : '<div class="tv-bat-lista"><span class="vazio">Nenhuma sugestão ainda</span></div>'}`); }
  // diário
  const ult = E.diario.slice(-4).reverse();
  troca(el['tv-diario'], ult.map((d, i) => { const s = t - d.t; return `<li style="--i:${i}"><span>${d.ic}</span>${esc(d.txt)}<small>${s < 60 ? 'agora' : s < 3600 ? `há ${Math.round(s / 60)} min` : `há ${Math.round(s / 3600)} h`}</small></li>`; }).join(''));
}
