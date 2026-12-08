// Catálogo da colônia lunar: construções, tipos de robô, pesquisas e minerais que o laboratório descobre.

// Recursos guardados no armazém da colônia
export const RECURSOS = {
  regolito: { nome: 'Regolito', ic: '🟫' },
  ilmenita: { nome: 'Ilmenita', ic: '⚫' },
  anortosito: { nome: 'Anortosito', ic: '⚪' },
  kreep: { nome: 'KREEP', ic: '🟤' },
  he3: { nome: 'Hélio-3', ic: '🟣' },
  ferro: { nome: 'Ferro meteorítico', ic: '🔩' },
  metal: { nome: 'Metal', ic: '🔧' },
  silicio: { nome: 'Silício', ic: '💠' },
  agua: { nome: 'Água', ic: '💧' },
  vidro: { nome: 'Vidro lunar', ic: '🔷' },
  combustivel: { nome: 'Combustível', ic: '🔥' },
};

// Minerais que o laboratório pode identificar. `dep` = tipo de depósito de onde vem a amostra.
// Ao descobrir: pontos de pesquisa, e o recurso passa a poder ser usado.
export const MINERAIS = {
  regolito:    { nome: 'Regolito lunar', formula: 'poeira de silicatos', pontos: 0, texto: 'Poeira fina e cortante que cobre toda a Lua. Compactada vira tijolo para impressão 3D.' },
  ilmenita:    { nome: 'Ilmenita', formula: 'FeTiO₃', pontos: 60, texto: 'Óxido de ferro e titânio. Na fundição dá metal — e oxigênio de sobra.' },
  anortosito:  { nome: 'Anortosito', formula: 'CaAl₂Si₂O₈', pontos: 60, texto: 'Rocha das terras altas, rica em plagioclásio. Refinada, dá silício para painéis e circuitos.' },
  gelo:        { nome: 'Gelo de água', formula: 'H₂O', pontos: 120, texto: 'Gelo preso há bilhões de anos no fundo escuro das crateras. Água, oxigênio e combustível!' },
  kreep:       { nome: 'KREEP', formula: 'K + terras raras + P', pontos: 140, texto: 'Potássio, terras raras e fósforo — e tório, que pode alimentar um reator.' },
  he3:         { nome: 'Hélio-3', formula: '³He', pontos: 220, texto: 'Isótopo trazido pelo vento solar. Raríssimo na Terra, valioso como combustível de fusão.' },
  ferro:       { nome: 'Ferro meteorítico', formula: 'Fe-Ni', pontos: 70, texto: 'Liga de ferro e níquel de um meteorito. Metal pronto, sem precisar fundir.' },
  olivina:     { nome: 'Olivina', formula: '(Mg,Fe)₂SiO₄', pontos: 80, texto: 'Mineral verde vindo do manto lunar. Conta a história de como a Lua se formou.' },
  vidro:       { nome: 'Vidro vulcânico laranja', formula: 'contas de vidro', pontos: 90, texto: 'Gotinhas de lava de fontes vulcânicas antigas. Derretidas, viram vidro para domos.' },
  armalcolita: { nome: 'Armalcolita', formula: '(Mg,Fe)Ti₂O₅', pontos: 160, texto: 'Mineral descoberto primeiro na Lua. Rico em titânio.' },
  troilita:    { nome: 'Troilita', formula: 'FeS', pontos: 140, texto: 'Sulfeto de ferro quase inexistente na Terra, comum em meteoritos e rochas lunares.' },
  apatita:     { nome: 'Apatita lunar', formula: 'Ca₅(PO₄)₃(F,Cl,OH)', pontos: 170, texto: 'Cristal que guarda água presa dentro dele: pista de como a Lua se formou.' },
  espinelio:   { nome: 'Espinélio rosa', formula: 'MgAl₂O₄', pontos: 190, texto: 'Rocha rosada vinda do manto lunar, vista primeiro por satélite.' },
  piroxferroita:{ nome: 'Piroxferroíta', formula: 'CaFe₆(SiO₃)₇', pontos: 200, texto: 'Silicato de ferro descoberto nas amostras da Apollo 11.' },
  zircao:      { nome: 'Zircão lunar', formula: 'ZrSiO₄', pontos: 220, texto: 'Cristal resistentíssimo: serve de relógio para medir a idade da Lua (4,46 bilhões de anos).' },
  tranquilitita:{ nome: 'Tranquilitita', formula: 'Fe₈(Zr,Y)₂Ti₃Si₃O₂₄', pontos: 240, texto: 'Batizada com o Mar da Tranquilidade. Por 40 anos achavam que só existia na Lua.' },
  changesita:  { nome: 'Changesita-(Y)', formula: 'Ca₈Y□Fe(PO₄)₇', pontos: 260, texto: 'Fosfato raro identificado em 2022 nas amostras da missão chinesa Chang’e-5.' },
  rochaTerra:  { nome: 'Rocha da Terra', formula: 'granito (SiO₂ + feldspato)', pontos: 320, texto: 'Pedaço da Terra arremessado à Lua por um impacto gigante há bilhões de anos!' },
};

// Construções. custo = materiais; trabalho = segundos-robô de impressão/montagem; r = raio que ocupa.
// energia: + produz / - consome por segundo enquanto funciona.
export const ESTRUTURAS = {
  modulo:     { nome: 'Módulo de pouso', r: 7, custo: {}, trabalho: 0, desc: 'A nave que trouxe a Selene. Armazém, doca de recarga e rádio para a Terra.' },
  painel:     { nome: 'Painel solar', r: 3.2, custo: { metal: 5, silicio: 6 }, trabalho: 45, desc: 'Gira para seguir o Sol e alimenta a rede.' },
  laboratorio:{ nome: 'Laboratório', r: 6.5, custo: { metal: 14, silicio: 6, regolito: 24 }, trabalho: 150, desc: 'Analisa amostras com espectrômetro e microscópio e descobre novos materiais.' },
  fundicao:   { nome: 'Fundição', f: true, r: 5.5, custo: { metal: 10, regolito: 30 }, trabalho: 130, req: ['m:ilmenita'], desc: 'Derrete ilmenita a 1000 °C e tira metal (e oxigênio).' },
  refinaria:  { nome: 'Refinaria de silício', f: true, r: 5.5, custo: { metal: 12, regolito: 24 }, trabalho: 130, req: ['m:anortosito'], desc: 'Separa silício do anortosito.' },
  silo:       { nome: 'Armazém', r: 4.5, custo: { metal: 8, regolito: 40 }, trabalho: 100, desc: 'Guarda mais minério e materiais, protegido por regolito.' },
  bateria:    { nome: 'Banco de baterias', r: 4, custo: { metal: 16, silicio: 8 }, trabalho: 110, req: ['t:baterias'], desc: 'Guarda energia para trabalhar durante a noite lunar.' },
  doca:       { nome: 'Doca de recarga', f: true, r: 4, custo: { metal: 12, silicio: 6 }, trabalho: 90, desc: 'Recarrega dois robôs ao mesmo tempo.' },
  fabrica:    { nome: 'Fábrica de robôs', f: true, r: 8, custo: { metal: 40, silicio: 20, regolito: 40 }, trabalho: 300, req: ['t:fabricacao'], desc: 'Monta novos robôs para ajudar a colônia.' },
  extrator:   { nome: 'Extrator de gelo', r: 5, custo: { metal: 24, silicio: 8 }, trabalho: 200, req: ['t:gelo'], desc: 'Perfura o gelo no fundo da cratera e derrete em água.' },
  antena:     { nome: 'Antena de espaço profundo', f: true, r: 5, custo: { metal: 22, silicio: 10 }, trabalho: 180, req: ['t:antena'], desc: 'Fala com a Terra: cientistas ajudam na pesquisa.' },
  vidraria:   { nome: 'Forno de vidro', r: 5, custo: { metal: 14, regolito: 30 }, trabalho: 140, req: ['m:vidro'], desc: 'Derrete regolito e vidro vulcânico em vidro para domos.' },
  estufa:     { nome: 'Estufa', f: true, r: 7, custo: { metal: 20, vidro: 24, agua: 30 }, trabalho: 260, req: ['t:estufa'], desc: 'Domo de vidro com plantas crescendo em regolito tratado.' },
  reator:     { nome: 'Reator a tório', r: 6, custo: { metal: 50, silicio: 20, kreep: 30 }, trabalho: 360, req: ['t:reator'], desc: 'Energia dia e noite, com tório do KREEP.' },
  eletrolise: { nome: 'Usina de combustível', f: true, r: 5, custo: { metal: 26, silicio: 10 }, trabalho: 180, req: ['t:combustivel'], desc: 'Quebra a água em hidrogênio e oxigênio para foguetes e drones.' },
  posto:      { nome: 'Posto avançado', r: 4, custo: { metal: 18, silicio: 10 }, trabalho: 140, req: ['t:posto'], desc: 'Doca e painel longe da base, para explorar mais longe.' },
  telescopio: { nome: 'Observatório', r: 6, custo: { metal: 30, vidro: 16, silicio: 12 }, trabalho: 280, req: ['t:telescopio'], desc: 'Telescópio no lado sem ar: céu perfeito, mais pesquisa.' },
  habitat:    { nome: 'Módulo habitacional', r: 6, custo: { metal: 45, vidro: 20, regolito: 70, agua: 20 }, trabalho: 500, req: ['t:habitat'], desc: 'Casa enterrada em regolito: a cidade lunar cresce esperando os primeiros humanos.' },
  plataforma: { nome: 'Plataforma de lançamento', f: true, r: 9, custo: { metal: 70, silicio: 24, regolito: 80 }, trabalho: 420, req: ['t:foguete'], desc: 'Lança foguetes com hélio-3 para a Terra; a Terra manda suprimentos.' },
};

// Energia de cada construção (por segundo). Produção dos painéis depende do Sol.
export const ENERGIA = {
  modulo: { prod: 1.2, cap: 80 }, painel: { prod: 1.5 }, bateria: { cap: 600 }, reator: { prod: 6 },
  laboratorio: { gasto: 0.5 }, fundicao: { gasto: 1.2 }, refinaria: { gasto: 1.2 }, fabrica: { gasto: 2 },
  extrator: { gasto: 0.8 }, antena: { gasto: 0.3 }, vidraria: { gasto: 1 }, estufa: { gasto: 0.6 },
  eletrolise: { gasto: 1.4 }, habitat: { gasto: 0.2 }, telescopio: { gasto: 0.4 }, posto: { prod: 0.9, cap: 40 }, plataforma: { gasto: 0.2 },
};

// Tipos de robô
export const ROBOS = {
  selene:    { nome: 'Selene', papel: 'Multifunção', vel: 2.2, bat: 120, carga: 40, broca: 1, obra: 1, scan: 55, desc: 'O primeiro robô, que veio no módulo de pouso.' },
  minerador: { nome: 'Minerador', papel: 'Mineração', vel: 1.8, bat: 140, carga: 80, broca: 1.7, obra: 0.6, scan: 30, req: 't:minerador' },
  construtor:{ nome: 'Construtor', papel: 'Construção', vel: 2.0, bat: 130, carga: 60, broca: 0.6, obra: 1.8, scan: 30, req: 't:construtor' },
  batedor:   { nome: 'Batedor', papel: 'Exploração', vel: 3.4, bat: 170, carga: 20, broca: 0.6, obra: 0.5, scan: 80, req: 't:batedor' },
  drone:     { nome: 'Drone saltador', papel: 'Exploração aérea', vel: 6.5, bat: 150, carga: 10, broca: 0, obra: 0, scan: 110, voa: true, req: 't:drone' },
};
export const CUSTO_ROBO = { metal: 28, silicio: 14 };
export const TEMPO_ROBO = 3600;
export const NOMES_ROBOS = ['Tycho', 'Kepler', 'Galileu', 'Hubble', 'Sagan', 'Vega', 'Copérnico', 'Halley', 'Cassini', 'Orion', 'Lyra', 'Hipátia',
  'Ptolomeu', 'Aristarco', 'Newton', 'Huygens', 'Herschel', 'Nova', 'Polaris', 'Rigel', 'Altair', 'Sirius', 'Antares', 'Kopal', 'Carina', 'Draco'];

// Pesquisas. req: t:<pesquisa> ou m:<mineral descoberto>. repete: nível infinito (custo cresce).
export const PESQUISAS = {
  baterias:   { nome: 'Baterias de íon-sódio', custo: 70, desc: 'Libera o banco de baterias: a colônia trabalha à noite.' },
  fabricacao: { nome: 'Fabricação robótica', custo: 150, req: ['m:ilmenita', 'm:anortosito'], desc: 'Libera a fábrica de robôs.' },
  construtor: { nome: 'Projeto Construtor', custo: 90, req: ['t:fabricacao'], desc: 'Robô com braço de solda e impressora de regolito.' },
  minerador:  { nome: 'Projeto Minerador', custo: 90, req: ['t:fabricacao'], desc: 'Robô com caçamba grande e broca reforçada.' },
  batedor:    { nome: 'Projeto Batedor', custo: 120, req: ['t:fabricacao'], desc: 'Robô leve e rápido, com radar de longo alcance.' },
  gelo:       { nome: 'Mineração de gelo', custo: 140, req: ['m:gelo'], desc: 'Libera o extrator de gelo.' },
  antena:     { nome: 'Rádio de espaço profundo', custo: 110, desc: 'Libera a antena: +30% de pesquisa.' },
  posto:      { nome: 'Postos avançados', custo: 160, req: ['t:baterias'], desc: 'Docas longe da base para explorar mais longe.' },
  combustivel:{ nome: 'Eletrólise da água', custo: 170, req: ['t:gelo'], desc: 'Libera a usina de combustível.' },
  estufa:     { nome: 'Agricultura lunar', custo: 200, req: ['t:gelo', 'm:vidro'], desc: 'Libera a estufa.' },
  reator:     { nome: 'Reator a tório', custo: 320, req: ['m:kreep'], desc: 'Energia constante, mesmo na noite lunar.' },
  drone:      { nome: 'Drones saltadores', custo: 300, req: ['t:combustivel'], desc: 'Drones que saltam com jatos de gás pela superfície.' },
  telescopio: { nome: 'Astronomia lunar', custo: 260, req: ['m:vidro', 't:antena'], desc: 'Libera o observatório.' },
  habitat:    { nome: 'Cidade lunar', custo: 420, req: ['t:estufa', 't:reator'], desc: 'Libera os módulos habitacionais: a colônia vira cidade.' },
  foguete:    { nome: 'Foguetes de carga', custo: 480, req: ['m:he3', 't:combustivel'], desc: 'Libera a plataforma de lançamento.' },
  // melhorias sem fim
  motores:    { nome: 'Motores', custo: 80, repete: true, desc: '+8% de velocidade dos robôs.' },
  brocas:     { nome: 'Brocas', custo: 80, repete: true, desc: '+15% de velocidade de mineração.' },
  celulas:    { nome: 'Células solares', custo: 90, repete: true, desc: '+12% de energia dos painéis.' },
  impressao:  { nome: 'Impressão 3D', custo: 90, repete: true, desc: '+15% de velocidade de construção.' },
  autonomia:  { nome: 'Autonomia', custo: 90, repete: true, desc: '+15% de bateria dos robôs.' },
  processo:   { nome: 'Processamento', custo: 100, repete: true, desc: '+15% de produção das fábricas.' },
};
export const custoPesquisa = (id, nivel) => Math.round(PESQUISAS[id].custo * (PESQUISAS[id].repete ? Math.pow(1.55, nivel) : 1));

// Ações (o site anima o robô conforme a ação)
export const ACOES = ['parado', 'andar', 'minerar', 'construir', 'recarregar', 'descarregar', 'pegar', 'amostra', 'escanear', 'hibernar', 'reparar', 'voar'];
export const A = Object.fromEntries(ACOES.map((a, i) => [a, i]));

// Marcos da colônia (conquistas). A simulação marca a hora em que cada um aconteceu.
export const MARCOS = [
  { id: 'painel', ic: '☀️', nome: 'Primeira luz', desc: 'O primeiro painel solar feito na Lua começou a gerar energia.' },
  { id: 'lab', ic: '🔬', nome: 'Ciência lunar', desc: 'O laboratório ficou pronto para analisar amostras.' },
  { id: 'descoberta', ic: '💎', nome: 'Primeira descoberta', desc: 'Um mineral novo foi identificado no laboratório.' },
  { id: 'noite', ic: '🌑', nome: 'Sobreviveu à noite', desc: 'A colônia atravessou a primeira noite lunar a -170 °C.' },
  { id: 'robo1', ic: '🤖', nome: 'Família robô', desc: 'A fábrica montou o primeiro robô feito na Lua.' },
  { id: 'robos5', ic: '👥', nome: 'Equipe', desc: '5 robôs trabalhando juntos.' },
  { id: 'robos10', ic: '🛠️', nome: 'Esquadrão', desc: '10 robôs na colônia.' },
  { id: 'robos20', ic: '🏙️', nome: 'Multidão de metal', desc: '20 robôs na colônia.' },
  { id: 'est25', ic: '🏗️', nome: 'Vila', desc: '25 construções prontas.' },
  { id: 'est50', ic: '🏘️', nome: 'Base de verdade', desc: '50 construções prontas.' },
  { id: 'est100', ic: '🌆', nome: 'Cidade', desc: '100 construções prontas.' },
  { id: 'est200', ic: '🌃', nome: 'Metrópole lunar', desc: '200 construções prontas.' },
  { id: 'km1', ic: '🗺️', nome: 'Cartógrafo', desc: '1 km² da Lua mapeado.' },
  { id: 'km10', ic: '🧭', nome: 'Desbravador', desc: '10 km² mapeados.' },
  { id: 'km50', ic: '🌍', nome: 'Mapa enorme', desc: '50 km² mapeados.' },
  { id: 'km200', ic: '🛰️', nome: 'Atlas lunar', desc: '200 km² mapeados.' },
  { id: 'rodados100', ic: '🛞', nome: '100 km rodados', desc: 'Os robôs somaram 100 km andando pela Lua.' },
  { id: 'gelo', ic: '🧊', nome: 'Água na Lua', desc: 'O primeiro extrator começou a derreter gelo.' },
  { id: 'estufa', ic: '🌱', nome: 'Jardim lunar', desc: 'Plantas crescendo dentro da primeira estufa.' },
  { id: 'reator', ic: '☢️', nome: 'Energia sem fim', desc: 'O reator a tório gera energia dia e noite.' },
  { id: 'posto', ic: '🚩', nome: 'Além do horizonte', desc: 'Primeiro posto avançado longe da base.' },
  { id: 'longe', ic: '🔭', nome: 'Muito longe de casa', desc: 'Um posto avançado a mais de 2 km da base.' },
  { id: 'foguete1', ic: '🚀', nome: 'Rumo à Terra', desc: 'O primeiro foguete com hélio-3 partiu para a Terra.' },
  { id: 'foguete10', ic: '🌠', nome: 'Rota comercial', desc: '10 foguetes lançados.' },
  { id: 'habitat', ic: '🏠', nome: 'Casa para humanos', desc: 'O primeiro módulo habitacional está pronto.' },
  { id: 'tempestade', ic: '⚡', nome: 'Resistiu à tempestade', desc: 'A colônia passou por uma tempestade solar.' },
  { id: 'minerais', ic: '🏅', nome: 'Geólogo completo', desc: 'Todos os minerais conhecidos foram descobertos.' },
  { id: 'missao1', ic: '📨', nome: 'Missão cumprida', desc: 'A colônia cumpriu o primeiro pedido da Terra no prazo.' },
  { id: 'missao10', ic: '🎖️', nome: 'Parceira da Terra', desc: '10 pedidos da Terra cumpridos.' },
  { id: 'impacto', ic: '☄️', nome: 'Cratera fresquinha', desc: 'Um meteorito abriu uma cratera nova perto da colônia.' },
  { id: 'sinal', ic: '📡', nome: 'Alô, Terra!', desc: 'Quem assiste encheu o Sinal da Terra pela primeira vez.' },
  { id: 'batismo', ic: '🍼', nome: 'Padrinhos', desc: 'Quem assiste deu nome a um robô ou a uma cratera.' },
  { id: 'estrada', ic: '🛣️', nome: 'Estrada lunar', desc: 'Os robôs passaram tantas vezes no mesmo lugar que abriram uma estrada.' },
];

// Nomes que a colônia dá às crateras quando ninguém sugere outro (cientistas, artistas e pioneiros)
export const NOMES_CRATERAS = ['Santos-Dumont', 'Bertha Lutz', 'César Lattes', 'Carlos Chagas', 'Oswaldo Cruz', 'Nise da Silveira', 'Mário Schenberg',
  'Johanna Döbereiner', 'Graziela Barroso', 'Vital Brazil', 'Duília de Mello', 'Sônia Guimarães', 'Enedina Marques', 'Milton Santos', 'Carolina de Jesus',
  'Villa-Lobos', 'Machado de Assis', 'Tarsila', 'Cora Coralina', 'Chiquinha Gonzaga', 'Aleijadinho', 'Rondon', 'Pixinguinha', 'Clarice Lispector',
  'Niemeyer', 'Burle Marx', 'Marie Curie', 'Hipátia', 'Ada Lovelace', 'Katherine Johnson', 'Valentina Tereshkova', 'Gagarin', 'Armstrong', 'Aldrin',
  'Collins', 'Mae Jemison', 'Sally Ride', 'Tsiolkovsky', 'Goddard', 'Von Kármán', 'Darwin', 'Einstein', 'Tesla', 'Rosalind Franklin', 'Lise Meitner',
  'Emmy Noether', 'Chandrasekhar', 'Vera Rubin', 'Henrietta Leavitt', 'Annie Cannon', 'Cecilia Payne', 'Jocelyn Bell', 'Margaret Hamilton', 'Grace Hopper'];
