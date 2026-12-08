# Jogos ao Vivo

Site único com 5 jogos de palavras multiplayer em tempo real, feitos para celular, e **um único servidor** para todos.

| Jogo | Pasta | Como é |
|---|---|---|
| Palavra Secreta | `docs/palavra-secreta` | As letras vão aparecendo; quem adivinhar primeiro ganha |
| Caça-Palavras | `docs/caca-palavras` | Mesma grade para todos, palavras de um tema |
| Cinco Letras | `docs/cinco-letras` | Palavra de 5 letras em 6 tentativas, todos ao mesmo tempo |
| Monta-Palavras | `docs/monta-palavras` | As mesmas 7 letras: monte o máximo de palavras em 2 min |
| Palavras Cruzadas | `docs/palavras-cruzadas` | Mesma cruzadinha para todos; quem acerta primeiro leva os pontos |

- **Menu** (`docs/index.html`): escolhe o jogo, guarda apelido e bichinho para todos os jogos e mostra ao vivo
  quantas pessoas estão em cada um. Instalável como app (PWA) — um ícone só para todos os jogos.
- **Servidor** (`server/`): um processo Node no mini PC (serviço `jogos-ao-vivo`), recebe todos os jogadores via
  PeerJS (WebRTC), sem abrir porta. Cada jogo tem sua sala em `server/jogos/<jogo>/jogo.js`. O cliente diz em qual
  jogo entra (`{ t:'entrar', jogo:'monta-palavras', ... }`); o menu manda `{ t:'assistir' }` e recebe a contagem.

## Rodar o servidor
```
cd server
npm install
npm start            # PEER_ID padrão: jogos-ao-vivo-srv-r7k2mz
npm test             # testes de todos os jogos
```
Teste local: `DEBUG=1 PEER_ID=algum-id-teste RODADAS=2 RODADA_S=90 node server.js` e abra o site com `?srv=algum-id-teste`
(o menu repassa o `?srv=` para os jogos; `&perfil=2` simula outro jogador no mesmo navegador).
Palavras Cruzadas: modo cooperativo por fases, sem letras de dica (o log com `DEBUG=1` mostra as respostas de cada fase).

## Dados dos jogos (`tools/`)
- `tools/palavra-secreta/build-palavras.mjs`: banco temático (`palavras.txt`) → `server/jogos/palavra-secreta/palavras.json`.
- `tools/cinco-letras/montar-palavras.mjs` e `tools/monta-palavras/montar-rodadas.mjs`: usam o banco temático e o
  dicionário `wbrazilian` do Debian (`/usr/share/dict/brazilian`).
- `tools/palavras-cruzadas/pistas.txt` (`palavra|pista`) → `node tools/palavras-cruzadas/montar-pistas.mjs`.
- Ícones: `python tools/icones.py` (menu e cruzadas).

## Publicar mudanças
O Pages guarda cache por 10 min: ao mudar CSS/JS de um jogo, aumente o `?v=N` no `index.html` daquele jogo.
Servidor: copiar `server/` para `/opt/jogos-ao-vivo` no mini PC, `npm install --omit=dev` e `systemctl restart jogos-ao-vivo`.
