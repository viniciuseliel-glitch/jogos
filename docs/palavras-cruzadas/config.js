// ID PeerJS do servidor único dos Jogos ao Vivo (mini PC) e qual jogo esta página joga.
// Para testar com outro servidor: abra a página com ?srv=outro-id
window.PS_CONFIG = {
  servidor: 'jogos-ao-vivo-srv-r7k2mz',
  jogo: 'palavras-cruzadas',
  iceServers: [
    { urls: 'stun:stun.l.google.com:19302' },
    { urls: 'stun:stun1.l.google.com:19302' },
    { urls: 'turn:eu-0.turn.peerjs.com:3478', username: 'peerjs', credential: 'peerjsp' },
    { urls: 'turn:us-0.turn.peerjs.com:3478', username: 'peerjs', credential: 'peerjsp' },
  ],
};
