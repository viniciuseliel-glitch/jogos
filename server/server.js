// Servidor único dos Jogos ao Vivo: roda no mini PC e recebe os jogadores de todos os jogos via PeerJS.
// Cada conexão diz em qual jogo quer entrar ({ t:'entrar', jogo:'monta-palavras', ... }); o menu do site
// pode só "assistir" para saber quantas pessoas estão em cada jogo.
import fs from 'node:fs';
import { ServidorPeer } from './rede.js';
import { Vozes } from './voz.js';
import { Sala as SalaSecreta } from './jogos/palavra-secreta/jogo.js';
import { Sala as SalaCaca } from './jogos/caca-palavras/jogo.js';
import { Sala as SalaCinco } from './jogos/cinco-letras/jogo.js';
import { Sala as SalaMonta } from './jogos/monta-palavras/jogo.js';
import { Sala as SalaCruzadas } from './jogos/palavras-cruzadas/jogo.js';
import { Sala as SalaTopo, lerPerguntas } from './jogos/rumo-ao-topo/jogo.js';
import { Sala as SalaLua } from './jogos/lua/jogo.js';

const PEER_ID = process.env.PEER_ID || 'jogos-ao-vivo-srv-r7k2mz';
const LIMITE_POR_JOGO = 80;
const log = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a);
const ler = (arq) => JSON.parse(fs.readFileSync(new URL(arq, import.meta.url), 'utf8'));

// Cada jogo tem uma única sala para todo mundo. A do Palavra Secreta se desfaz quando fica vazia muito tempo,
// por isso é criada sob demanda.
function salaFixa(criar) { const s = criar(); return () => s; }
function salaSobDemanda(criar) {
  let s = null;
  return (sóSeExistir) => { if (!s && !sóSeExistir) s = criar(() => { s = null; }); return s; };
}

const bancoSecreta = ler('./jogos/palavra-secreta/palavras.json');
const JOGOS = new Map([
  ['palavra-secreta', { nome: 'Palavra Secreta', sala: salaSobDemanda((aoEsvaziar) => new SalaSecreta('geral', bancoSecreta, aoEsvaziar)) }],
  ['caca-palavras', { nome: 'Caça-Palavras', sala: salaFixa(() => new SalaCaca(ler('./jogos/caca-palavras/palavras.json'))) }],
  ['cinco-letras', { nome: 'Cinco Letras', sala: salaFixa(() => new SalaCinco(ler('./jogos/cinco-letras/palavras5.json'))) }],
  ['monta-palavras', { nome: 'Monta-Palavras', sala: salaFixa(() => new SalaMonta(ler('./jogos/monta-palavras/rodadas.json'))) }],
  ['palavras-cruzadas', { nome: 'Palavras Cruzadas', sala: salaFixa(() => new SalaCruzadas(ler('./jogos/palavras-cruzadas/pistas.json'))) }],
  ['lua', { nome: 'Lua ao Vivo', sala: salaFixa(() => new SalaLua()) }],
  ['rumo-ao-topo', { nome: 'Rumo ao Topo', sala: salaFixa(() => new SalaTopo(lerPerguntas(fs.readFileSync(new URL('./jogos/rumo-ao-topo/perguntas.txt', import.meta.url), 'utf8')))) }],
]);
log(`${JOGOS.size} jogos prontos: ${[...JOGOS.values()].map((j) => j.nome).join(', ')}`);

// ---------- contagem para o menu ----------
function contagem() {
  const jogos = {};
  let total = 0;
  for (const [id, j] of JOGOS) {
    const on = j.sala(true)?.online() || [];
    total += on.length;
    jogos[id] = { online: on.length, avatares: on.slice(0, 6).map((p) => p.avatar) };
  }
  return { t: 'contagem', jogos, total };
}
const plateia = new Set(); // conexões do menu que querem a contagem ao vivo
const vozes = new Vozes(); // conversa de voz de cada sala
let ultimaContagem = '';
setInterval(() => {
  if (!plateia.size) return;
  const c = contagem();
  const txt = JSON.stringify(c);
  if (txt === ultimaContagem) return;
  ultimaContagem = txt;
  for (const cl of plateia) cl.enviar(c);
}, 2000);

new ServidorPeer(PEER_ID, {
  onConexao(cliente) {
    let jogo = null, sala = null;
    let visto = Date.now();
    const vigia = setInterval(() => { if (Date.now() - visto > 20000) cliente.fechar(); }, 5000);
    cliente.onMensagem = (msg) => {
      visto = Date.now();
      if (!msg || typeof msg.t !== 'string') return;
      if (msg.t === 'ping') return cliente.enviar({ t: 'pong', c: msg.c });
      if (msg.t === 'assistir') { if (!sala) { plateia.add(cliente); cliente.enviar(contagem()); } return; }
      if (msg.t === 'entrar') {
        if (sala) return;
        const j = JOGOS.get(msg.jogo);
        if (!j) { cliente.enviar({ t: 'erro', texto: 'Jogo desconhecido. Atualize a página.' }); return cliente.fechar(); }
        const s = j.sala();
        if (s.online().length >= LIMITE_POR_JOGO) { cliente.enviar({ t: 'erro', texto: 'Jogo lotado, tente daqui a pouco.' }); return cliente.fechar(); }
        plateia.delete(cliente);
        jogo = j; sala = s;
        sala.entrar(cliente, msg);
        cliente.enviar(vozes.lista(sala));
        log(`+ ${cliente.jogador.nome} em ${jogo.nome} (${sala.online().length} online)`);
        return;
      }
      if (msg.t === 'voz') { if (sala) vozes.receber(sala, cliente, msg); return; }
      sala?.receber(cliente, msg);
    };
    cliente.onFechar = () => {
      clearInterval(vigia);
      plateia.delete(cliente);
      if (sala) { vozes.sair(sala, cliente); sala.sair(cliente); log(`- ${cliente.jogador?.nome} saiu de ${jogo.nome}`); }
    };
  },
});

process.on('uncaughtException', (e) => log('erro não tratado:', e));
// salva o que precisa (colônia lunar) antes de desligar
function aoDesligar() { for (const j of JOGOS.values()) j.sala(true)?.salvar?.(); process.exit(0); }
process.on('SIGTERM', aoDesligar);
process.on('SIGINT', aoDesligar);
