// Ponte PeerJS <-> WebRTC (node-datachannel), sem navegador.
// Fala o protocolo de sinalização do servidor público do PeerJS (0.peerjs.com)
// e aceita conexões de dados vindas do peerjs do navegador (serialization 'raw').
import ndc from 'node-datachannel';
import WebSocket from 'ws';
import crypto from 'node:crypto';

const HOST = process.env.PEER_HOST || '0.peerjs.com';
const ICE = [
  'stun:stun.l.google.com:19302',
  'stun:stun1.l.google.com:19302',
  'turn:peerjs:peerjsp@eu-0.turn.peerjs.com:3478',
  'turn:peerjs:peerjsp@us-0.turn.peerjs.com:3478',
];
const log = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a);

export class ServidorPeer {
  constructor(id, { onConexao, maxConexoes = 300 } = {}) {
    this.id = id;
    this.onConexao = onConexao;
    this.max = maxConexoes;
    this.pcs = new Map(); // connectionId -> { pc, dc, src }
    this.ws = null;
    this.espera = 2000;
    this.conectar();
  }

  conectar() {
    const token = crypto.randomBytes(8).toString('hex');
    const url = `wss://${HOST}/peerjs?key=peerjs&id=${encodeURIComponent(this.id)}&token=${token}&version=1.5.4`;
    const ws = (this.ws = new WebSocket(url));
    let hb;
    ws.on('open', () => {
      hb = setInterval(() => this.enviar({ type: 'HEARTBEAT' }), 5000);
    });
    ws.on('message', (raw) => {
      let m;
      try { m = JSON.parse(raw.toString()); } catch { return; }
      this.mensagem(m);
    });
    const fim = (motivo) => {
      clearInterval(hb);
      if (this.ws !== ws) return;
      this.ws = null;
      log(`sinalização caiu (${motivo}); nova tentativa em ${this.espera / 1000}s`);
      setTimeout(() => this.conectar(), this.espera);
      this.espera = Math.min(this.espera * 2, 30000);
    };
    ws.on('close', () => fim('close'));
    ws.on('error', (e) => { fim(e.message); try { ws.terminate(); } catch {} });
  }

  enviar(obj) {
    if (this.ws && this.ws.readyState === WebSocket.OPEN) this.ws.send(JSON.stringify(obj));
  }

  mensagem(m) {
    switch (m.type) {
      case 'OPEN':
        this.espera = 2000;
        log(`no ar como "${this.id}" em ${HOST}`);
        break;
      case 'ID-TAKEN':
        log('ID ainda ocupado no servidor PeerJS; tentando de novo');
        this.espera = 8000;
        try { this.ws.close(); } catch {}
        break;
      case 'ERROR':
        log('erro do servidor PeerJS:', m.payload?.msg);
        break;
      case 'OFFER':
        this.oferta(m);
        break;
      case 'CANDIDATE': {
        const c = this.pcs.get(m.payload?.connectionId);
        const cand = m.payload?.candidate;
        if (c && cand?.candidate) {
          try { c.pc.addRemoteCandidate(cand.candidate, cand.sdpMid ?? '0'); } catch {}
        }
        break;
      }
      case 'LEAVE':
      case 'EXPIRE':
        for (const [cid, c] of this.pcs) if (c.src === m.src) this.fechar(cid);
        break;
    }
  }

  oferta(m) {
    const { connectionId, sdp, type } = m.payload || {};
    const src = m.src;
    if (type !== 'data' || !connectionId || !sdp?.sdp) return;
    if (this.pcs.size >= this.max) return log('limite de conexões atingido');
    const pc = new ndc.PeerConnection('c' + connectionId, { iceServers: ICE });
    const reg = { pc, dc: null, src, criado: Date.now() };
    this.pcs.set(connectionId, reg);

    pc.onLocalDescription((s, t) => {
      this.enviar({ type: 'ANSWER', dst: src, payload: { sdp: { type: String(t).toLowerCase(), sdp: s }, type: 'data', connectionId, browser: 'node' } });
    });
    pc.onLocalCandidate((candidate, mid) => {
      this.enviar({ type: 'CANDIDATE', dst: src, payload: { candidate: { candidate, sdpMid: mid, sdpMLineIndex: 0 }, type: 'data', connectionId } });
    });
    pc.onStateChange((st) => {
      if (st === 'failed' || st === 'closed') this.fechar(connectionId);
    });
    pc.onDataChannel((dc) => {
      reg.dc = dc;
      const cliente = {
        peerId: src,
        aberto: true,
        enviar(obj) {
          if (!cliente.aberto) return;
          try { if (dc.isOpen()) dc.sendMessage(JSON.stringify(obj)); } catch {}
        },
        fechar: () => this.fechar(connectionId),
        onMensagem: null,
        onFechar: null,
      };
      reg.cliente = cliente;
      dc.onMessage((msg) => {
        if (typeof msg !== 'string' || msg.length > 4000) return;
        let obj;
        try { obj = JSON.parse(msg); } catch { return; }
        cliente.onMensagem?.(obj);
      });
      dc.onClosed(() => this.fechar(connectionId));
      const pronto = () => this.onConexao?.(cliente);
      if (dc.isOpen()) pronto(); else dc.onOpen(pronto);
    });
    // Conexão que nunca abre o canal some depois de 30 s
    setTimeout(() => { if (!reg.dc && this.pcs.get(connectionId) === reg) this.fechar(connectionId); }, 30000);
    try {
      pc.setRemoteDescription(sdp.sdp, 'offer');
    } catch (e) {
      log('oferta inválida:', e.message);
      this.fechar(connectionId);
    }
  }

  fechar(connectionId) {
    const reg = this.pcs.get(connectionId);
    if (!reg) return;
    this.pcs.delete(connectionId);
    if (reg.cliente && reg.cliente.aberto) {
      reg.cliente.aberto = false;
      try { reg.cliente.onFechar?.(); } catch (e) { log('erro ao fechar:', e); }
    }
    setTimeout(() => {
      try { reg.dc?.close(); } catch {}
      try { reg.pc.close(); } catch {}
    }, 50);
  }
}
