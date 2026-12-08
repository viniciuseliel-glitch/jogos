// Conversa de voz nas salas. O áudio vai direto de um celular para o outro (WebRTC); o servidor só guarda
// quem está na conversa de cada sala e avisa todo mundo, para cada um saber com quem se ligar.
export const MAX_VOZ = 8; // com ligação direta entre todos, mais que isso pesa no celular e na internet de quem fala

export class Vozes {
  constructor(max = MAX_VOZ) {
    this.max = max;
    this.salas = new Map(); // sala -> Map(cliente -> { id, pid, mic })
  }

  doCliente(sala) {
    if (!this.salas.has(sala)) this.salas.set(sala, new Map());
    return this.salas.get(sala);
  }

  lista(sala) {
    const m = this.salas.get(sala);
    return { t: 'vozes', max: this.max, lista: m ? [...m.values()] : [] };
  }

  avisar(sala) { sala.transmitir(this.lista(sala)); }

  // mensagem { t:'voz', on, pid, mic } de um jogador
  receber(sala, cliente, msg) {
    const p = cliente.jogador;
    if (!p || p.cliente !== cliente) return;
    const m = this.doCliente(sala);
    if (!msg.on) {
      if (m.delete(cliente)) this.avisar(sala);
      return;
    }
    const pid = String(msg.pid || '');
    if (!/^[a-z0-9-]{8,64}$/i.test(pid)) return;
    const ja = m.get(cliente);
    if (!ja && m.size >= this.max) return cliente.enviar({ t: 'vozCheia', max: this.max });
    // o mesmo jogador numa conexão antiga (reconectou) sai da conversa
    for (const [c, v] of m) if (c !== cliente && v.id === p.id) m.delete(c);
    m.set(cliente, { id: p.id, pid, mic: !!msg.mic });
    this.avisar(sala);
  }

  sair(sala, cliente) {
    const m = this.salas.get(sala);
    if (m?.delete(cliente)) { this.avisar(sala); if (!m.size) this.salas.delete(sala); }
  }
}
