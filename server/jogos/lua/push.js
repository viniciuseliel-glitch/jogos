// Avisos no celular (Web Push) da Lua ao Vivo: quem pediu recebe uma notificação quando acontece algo grande
// (foguete, marco, robô novo, tempestade solar, meteorito, descoberta) mesmo com a página fechada.
// Chaves VAPID e inscrições ficam em lua-push.json na pasta de dados. Sem o pacote web-push, tudo vira no-op.
import fs from 'node:fs';
import path from 'node:path';

let webpush = null;
try { webpush = (await import('web-push')).default; } catch {}

// só manda para os serviços de push conhecidos (evita usar o servidor para chamar endereços quaisquer)
const HOSTS = [/^fcm\.googleapis\.com$/, /^updates\.push\.services\.mozilla\.com$/, /\.notify\.windows\.com$/, /^web\.push\.apple\.com$/, /\.push\.apple\.com$/, /^android\.googleapis\.com$/];
const MAX_SUBS = 3000;
// intervalo mínimo entre avisos do mesmo tipo (s) e entre quaisquer avisos
const INTERVALO = { lancamento: 3 * 3600, marco: 0, nasceu: 2 * 3600, tempestade: 2 * 3600, impacto: 4 * 3600, descoberta: 3600, missao: 6 * 3600 };
const GLOBAL = 25 * 60;

export function inscricaoValida(sub) {
  try {
    if (!sub || typeof sub.endpoint !== 'string' || sub.endpoint.length > 600) return null;
    const u = new URL(sub.endpoint);
    if (u.protocol !== 'https:' || !HOSTS.some((h) => h.test(u.hostname))) return null;
    const k = sub.keys || {};
    if (typeof k.p256dh !== 'string' || typeof k.auth !== 'string' || k.p256dh.length > 200 || k.auth.length > 60) return null;
    return { endpoint: sub.endpoint, keys: { p256dh: k.p256dh, auth: k.auth } };
  } catch { return null; }
}

export class Avisos {
  constructor(pasta, log) {
    this.log = log; this.arq = path.join(pasta, 'lua-push.json');
    let d = {}; try { d = JSON.parse(fs.readFileSync(this.arq, 'utf8')); } catch {}
    this.subs = new Map((d.subs || []).map((s) => [s.sub.endpoint, s]));
    this.ult = d.ult || {}; this.ultG = d.ultG || 0;
    this.chaves = d.chaves || null;
    if (!webpush) { log('web-push não instalado: avisos no celular desligados'); return; }
    if (!this.chaves) { const k = webpush.generateVAPIDKeys(); this.chaves = { pub: k.publicKey, priv: k.privateKey }; this.salvar(); }
    webpush.setVapidDetails('https://viniciuseliel-glitch.github.io/jogos/', this.chaves.pub, this.chaves.priv);
  }
  get ativo() { return !!webpush && !!this.chaves; }
  get chavePublica() { return this.ativo ? this.chaves.pub : null; }
  salvar() {
    try { fs.mkdirSync(path.dirname(this.arq), { recursive: true }); fs.writeFileSync(this.arq + '.tmp', JSON.stringify({ chaves: this.chaves, subs: [...this.subs.values()], ult: this.ult, ultG: this.ultG })); fs.renameSync(this.arq + '.tmp', this.arq); } catch (e) { this.log('não consegui salvar os avisos:', e.message); }
  }
  inscrever(sub, uid) {
    const s = inscricaoValida(sub); if (!s) return false;
    if (!this.subs.has(s.endpoint) && this.subs.size >= MAX_SUBS) { const velho = [...this.subs.values()].sort((a, b) => a.em - b.em)[0]; this.subs.delete(velho.sub.endpoint); }
    const novo = !this.subs.has(s.endpoint);
    this.subs.set(s.endpoint, { sub: s, uid, em: Date.now() });
    if (novo) this.salvar();
    return true;
  }
  remover(endpoint) { if (this.subs.delete(endpoint)) this.salvar(); }
  // tipo, título, texto; online = uids de quem está com a página aberta agora (esses não precisam do aviso)
  avisar(tipo, title, body, online = new Set(), forcar = false) {
    if (!this.ativo || !this.subs.size) return 0;
    const agora = Date.now() / 1000;
    const hora = new Date(Date.now() - 3 * 3600e3).getUTCHours();
    if (!forcar) {
      if (tipo !== 'marco' && (hora >= 23 || hora < 7)) return 0; // de madrugada, só marcos
      if (agora - (this.ult[tipo] || 0) < (INTERVALO[tipo] ?? 3600)) return 0;
      if (tipo !== 'marco' && agora - this.ultG < GLOBAL) return 0;
    }
    this.ult[tipo] = agora; this.ultG = agora;
    const carga = JSON.stringify({ title, body, tag: 'lua-' + tipo, url: 'lua/' });
    let n = 0;
    for (const s of this.subs.values()) {
      if (online.has(s.uid)) continue;
      n++;
      webpush.sendNotification(s.sub, carga, { TTL: 1800, urgency: 'normal' }).catch((e) => {
        if (e.statusCode === 404 || e.statusCode === 410) this.remover(s.sub.endpoint);
      });
    }
    this.salvar();
    return n;
  }
}
