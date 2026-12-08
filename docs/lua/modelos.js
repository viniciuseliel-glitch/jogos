// Modelos 3D da colônia: robôs com braço articulado e todas as construções.
// Tudo é montado aqui mesmo com materiais PBR (metal, folha dourada de isolamento térmico, regolito impresso,
// células solares), sem baixar arquivos.
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

// ---------------- texturas feitas no canvas ----------------
function tela(w, h, desenha) {
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  desenha(c.getContext('2d'), w, h);
  return c;
}
function texturaDe(c, srgb = true, rep = [1, 1]) {
  const t = new THREE.CanvasTexture(c);
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(rep[0], rep[1]);
  t.anisotropy = 4;
  return t;
}
// mapa de normais a partir de um mapa de altura desenhado
function normaisDe(c, forca = 2) {
  const w = c.width, h = c.height, src = c.getContext('2d').getImageData(0, 0, w, h).data;
  const out = document.createElement('canvas'); out.width = w; out.height = h;
  const ctx = out.getContext('2d'), img = ctx.createImageData(w, h);
  const H = (x, y) => src[(((y + h) % h) * w + ((x + w) % w)) * 4] / 255;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const dx = (H(x + 1, y) - H(x - 1, y)) * forca, dy = (H(x, y + 1) - H(x, y - 1)) * forca;
    const l = Math.hypot(dx, dy, 1), i = (y * w + x) * 4;
    img.data[i] = (-dx / l * 0.5 + 0.5) * 255; img.data[i + 1] = (dy / l * 0.5 + 0.5) * 255; img.data[i + 2] = (1 / l * 0.5 + 0.5) * 255; img.data[i + 3] = 255;
  }
  ctx.putImageData(img, 0, 0);
  return out;
}
const rnd = Math.random;

export const TEX = {};
function criarTexturas() {
  // folha dourada amassada (isolamento térmico MLI)
  TEX.mli = texturaDe(normaisDe(tela(256, 256, (g, w, h) => {
    g.fillStyle = '#808080'; g.fillRect(0, 0, w, h);
    for (let i = 0; i < 700; i++) {
      const v = 90 + rnd() * 80 | 0; g.fillStyle = `rgba(${v},${v},${v},0.35)`;
      g.beginPath(); const x = rnd() * w, y = rnd() * h; g.moveTo(x, y);
      for (let k = 0; k < 3; k++) g.lineTo(x + (rnd() - 0.5) * 60, y + (rnd() - 0.5) * 60);
      g.fill();
    }
  }), 3), false, [2, 2]);
  // células solares
  TEX.solar = texturaDe(tela(256, 256, (g, w, h) => {
    g.fillStyle = '#c9ccd3'; g.fillRect(0, 0, w, h);
    const n = 8, s = w / n;
    for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) {
      const gr = g.createLinearGradient(i * s, j * s, i * s + s, j * s + s);
      gr.addColorStop(0, '#0d1a3a'); gr.addColorStop(0.5, '#132a5c'); gr.addColorStop(1, '#0a1530');
      g.fillStyle = gr; g.fillRect(i * s + 2, j * s + 2, s - 4, s - 4);
      g.strokeStyle = 'rgba(190,200,215,.55)'; g.lineWidth = 1;
      for (let k = 1; k < 4; k++) { g.beginPath(); g.moveTo(i * s + 2, j * s + k * s / 4); g.lineTo(i * s + s - 2, j * s + k * s / 4); g.stroke(); }
    }
  }), true, [1, 1]);
  // regolito impresso em camadas (construções feitas pelos robôs)
  const camadas = tela(128, 128, (g, w, h) => {
    for (let y = 0; y < h; y++) { const v = 120 + Math.sin(y / h * Math.PI * 2 * 16) * 50 + rnd() * 20; g.fillStyle = `rgb(${v},${v},${v})`; g.fillRect(0, y, w, 1); }
    for (let i = 0; i < 300; i++) { const v = rnd() * 255 | 0; g.fillStyle = `rgba(${v},${v},${v},.25)`; g.fillRect(rnd() * w, rnd() * h, 2, 2); }
  });
  TEX.impressoN = texturaDe(normaisDe(camadas, 2.5), false, [3, 2]);
  TEX.impresso = texturaDe(tela(128, 128, (g, w, h) => {
    g.fillStyle = '#8d8880'; g.fillRect(0, 0, w, h);
    for (let i = 0; i < 1600; i++) { const v = 105 + rnd() * 60 | 0; g.fillStyle = `rgba(${v},${v - 3},${v - 8},.5)`; g.fillRect(rnd() * w, rnd() * h, 1 + rnd() * 2, 1 + rnd() * 2); }
  }), true, [3, 2]);
  // janelas acesas
  TEX.janelas = texturaDe(tela(128, 32, (g, w, h) => {
    g.fillStyle = '#000'; g.fillRect(0, 0, w, h);
    for (let i = 0; i < 6; i++) { g.fillStyle = i % 3 === 1 ? '#ffd9a0' : '#bfe4ff'; g.fillRect(i * 21 + 4, 9, 13, 14); }
  }), true, [1, 1]);
  // listras de perigo
  TEX.perigo = texturaDe(tela(64, 64, (g, w, h) => {
    g.fillStyle = '#1b1b1b'; g.fillRect(0, 0, w, h); g.fillStyle = '#f2b21c';
    for (let i = -2; i < 4; i++) { g.beginPath(); g.moveTo(i * 22, 0); g.lineTo(i * 22 + 11, 0); g.lineTo(i * 22 + 11 + h, h); g.lineTo(i * 22 + h, h); g.fill(); }
  }), true, [4, 1]);
  // brilho (sprites)
  TEX.brilho = texturaDe(tela(128, 128, (g, w, h) => {
    const gr = g.createRadialGradient(64, 64, 0, 64, 64, 64);
    gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(0.2, 'rgba(255,255,255,.55)'); gr.addColorStop(0.5, 'rgba(255,255,255,.12)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = gr; g.fillRect(0, 0, w, h);
  }), true);
  // marca de pneu (trilha)
  TEX.trilha = texturaDe(tela(64, 64, (g, w, h) => {
    g.fillStyle = 'rgba(0,0,0,0)'; g.clearRect(0, 0, w, h);
    for (const lado of [6, 42]) for (let y = 0; y < h; y += 8) { g.fillStyle = 'rgba(30,28,26,.55)'; g.fillRect(lado, y, 16, 4); g.fillStyle = 'rgba(30,28,26,.25)'; g.fillRect(lado, y + 4, 16, 4); }
  }), true, [1, 1]);
}

// ---------------- materiais ----------------
export const MAT = {};
function criarMateriais() {
  const S = (o) => new THREE.MeshStandardMaterial(o);
  MAT.branco = S({ color: 0xe6e4de, roughness: 0.48, metalness: 0.05 });
  MAT.cinza = S({ color: 0x8a8e95, roughness: 0.42, metalness: 0.65 });
  MAT.aluminio = S({ color: 0xc8ccd2, roughness: 0.28, metalness: 1 });
  MAT.escuro = S({ color: 0x1d1f23, roughness: 0.55, metalness: 0.4 });
  MAT.preto = S({ color: 0x0b0c0e, roughness: 0.35, metalness: 0.2 });
  MAT.ouro = S({ color: 0xd9a042, roughness: 0.26, metalness: 1, normalMap: TEX.mli, normalScale: new THREE.Vector2(0.7, 0.7) });
  MAT.prata = S({ color: 0xdadde2, roughness: 0.2, metalness: 1, normalMap: TEX.mli, normalScale: new THREE.Vector2(0.6, 0.6) });
  MAT.solar = S({ map: TEX.solar, roughness: 0.22, metalness: 0.55, color: 0xffffff });
  MAT.lente = S({ color: 0x05070a, roughness: 0.04, metalness: 0.9 });
  MAT.impresso = S({ map: TEX.impresso, normalMap: TEX.impressoN, normalScale: new THREE.Vector2(0.9, 0.9), roughness: 0.96, metalness: 0, color: 0xd0ccc4 });
  MAT.vidro = S({ color: 0x9fc4e6, roughness: 0.05, metalness: 0.2, transparent: true, opacity: 0.22, depthWrite: false, side: THREE.DoubleSide });
  MAT.espelho = S({ color: 0xffffff, roughness: 0.04, metalness: 1 });
  MAT.perigo = S({ map: TEX.perigo, roughness: 0.6, metalness: 0.1 });
  MAT.janelas = S({ color: 0x111111, emissive: 0xffffff, emissiveMap: TEX.janelas, emissiveIntensity: 0, roughness: 0.2 });
  MAT.farol = S({ color: 0xffffff, emissive: 0xfff3dc, emissiveIntensity: 2.5 });
  MAT.luzVerde = S({ color: 0x0b2a12, emissive: 0x39ff7a, emissiveIntensity: 2 });
  MAT.luzVermelha = S({ color: 0x2a0b0b, emissive: 0xff2a2a, emissiveIntensity: 2.4 });
  MAT.luzAzul = S({ color: 0x0b1a2a, emissive: 0x47b8ff, emissiveIntensity: 2.2 });
  MAT.luzAmarela = S({ color: 0x2a220b, emissive: 0xffc84a, emissiveIntensity: 2.2 });
  MAT.brasa = S({ color: 0x2a0d02, emissive: 0xff6a1a, emissiveIntensity: 0 });
  MAT.lilas = S({ color: 0x1b0b2a, emissive: 0xd36bff, emissiveIntensity: 0 });
  MAT.planta = S({ color: 0x3f8f3a, roughness: 0.7, metalness: 0 });
  MAT.regolito = S({ color: 0x8b867f, roughness: 1, metalness: 0 });
  MAT.acento = {
    selene: S({ color: 0x2f7dff, roughness: 0.4, metalness: 0.2 }),
    minerador: S({ color: 0xff8a1f, roughness: 0.42, metalness: 0.2 }),
    construtor: S({ color: 0xffcc1f, roughness: 0.42, metalness: 0.2 }),
    batedor: S({ color: 0x1fd6c6, roughness: 0.4, metalness: 0.2 }),
    drone: S({ color: 0xff3a5a, roughness: 0.4, metalness: 0.2 }),
  };
}

export function iniciarModelos() { criarTexturas(); criarMateriais(); }

// ---------------- ajudantes de geometria ----------------
const poe = (pai, o) => (pai.add(o), o);
const caixa = (w, h, d, mat, x = 0, y = 0, z = 0, raio = 0) => { const m = new THREE.Mesh(raio ? new RoundedBoxGeometry(w, h, d, 2, raio) : new THREE.BoxGeometry(w, h, d), mat); m.position.set(x, y, z); return m; };
const cil = (rt, rb, h, mat, seg = 20, x = 0, y = 0, z = 0) => { const m = new THREE.Mesh(new THREE.CylinderGeometry(rt, rb, h, seg), mat); m.position.set(x, y, z); return m; };
const esfera = (r, mat, x = 0, y = 0, z = 0, seg = 20) => { const m = new THREE.Mesh(new THREE.SphereGeometry(r, seg, Math.max(8, seg / 2 | 0)), mat); m.position.set(x, y, z); return m; };
const cupula = (r, mat, seg = 32) => new THREE.Mesh(new THREE.SphereGeometry(r, seg, seg / 2 | 0, 0, Math.PI * 2, 0, Math.PI / 2), mat);
// barra entre dois pontos
function barra(a, b, r, mat) {
  const va = new THREE.Vector3(...a), vb = new THREE.Vector3(...b);
  const m = new THREE.Mesh(new THREE.CylinderGeometry(r, r, va.distanceTo(vb), 8), mat);
  m.position.copy(va).add(vb).multiplyScalar(0.5);
  m.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), vb.clone().sub(va).normalize());
  return m;
}
function sombras(o) { o.traverse((m) => { if (m.isMesh) { m.castShadow = true; m.receiveShadow = true; } }); return o; }

// roda de alumínio com garras (como as dos rovers de Marte)
let geoRoda = null;
function roda(r = 0.34, larg = 0.26) {
  if (!geoRoda) {
    const partes = [new THREE.CylinderGeometry(1, 1, 1, 28, 1, true).rotateZ(Math.PI / 2)];
    for (let k = 0; k < 18; k++) {
      const g = new THREE.BoxGeometry(0.96, 0.07, 0.06);
      const a = k / 18 * Math.PI * 2;
      g.translate(0, 1.0, 0); g.rotateX(a);
      partes.push(g);
    }
    geoRoda = mergeGeometries(partes);
  }
  const g = new THREE.Group();
  const aro = new THREE.Mesh(geoRoda, MAT.aluminio); aro.scale.set(larg, r, r); g.add(aro);
  const tampa = cil(r * 0.85, r * 0.85, larg * 0.9, MAT.cinza, 24); tampa.rotation.z = Math.PI / 2; g.add(tampa);
  const cubo = cil(r * 0.3, r * 0.3, larg + 0.04, MAT.escuro, 12); cubo.rotation.z = Math.PI / 2; g.add(cubo);
  return g;
}

// ---------------- robôs ----------------
const ESCALA = { selene: 1, minerador: 1.12, construtor: 1.05, batedor: 0.88, drone: 1 };

export function criarRobo(tipo) {
  if (tipo === 'drone') return criarDrone();
  const s = ESCALA[tipo] || 1;
  const raiz = new THREE.Group();
  const g = new THREE.Group(); g.scale.setScalar(s); raiz.add(g);
  const acento = MAT.acento[tipo];
  const R = { grupo: raiz, tipo, rodas: [], escala: s };

  // chassi
  const corpo = new THREE.Group(); corpo.position.y = 0.86; g.add(corpo); R.corpo = corpo;
  corpo.add(caixa(1.46, 0.42, 1.95, MAT.branco, 0, 0, 0, 0.07));
  corpo.add(caixa(1.5, 0.22, 1.7, MAT.ouro, 0, -0.17, 0, 0.03));
  corpo.add(caixa(1.5, 0.05, 1.98, acento, 0, 0.13, 0));
  corpo.add(caixa(1.32, 0.04, 1.8, MAT.escuro, 0, 0.23, 0));
  // radiadores laterais
  for (const lx of [-0.76, 0.76]) for (let k = 0; k < 5; k++) corpo.add(caixa(0.02, 0.26, 0.08, MAT.prata, lx, 0.02, -0.5 + k * 0.22));
  // faróis
  R.farois = [];
  for (const fx of [-0.42, 0.42]) { const f = caixa(0.18, 0.07, 0.04, MAT.farol, fx, 0.06, 0.99); corpo.add(f); R.farois.push(f); }
  corpo.add(caixa(0.7, 0.06, 0.03, MAT.preto, 0, 0.06, 0.985));

  // suspensão rocker-bogie e 6 rodas
  for (const lado of [-1, 1]) {
    const x = lado * 0.9;
    corpo.add(barra([lado * 0.74, -0.08, 0.2], [x, -0.28, 0.72], 0.045, MAT.cinza));
    corpo.add(barra([lado * 0.74, -0.08, 0.2], [x, -0.3, -0.25], 0.045, MAT.cinza));
    corpo.add(barra([x, -0.3, -0.25], [x, -0.48, 0.0], 0.04, MAT.cinza));
    corpo.add(barra([x, -0.3, -0.25], [x, -0.48, -0.72], 0.04, MAT.cinza));
    for (const z of [0.72, 0.0, -0.72]) {
      const w = roda(); w.position.set(lado * 0.98, 0.34, z); g.add(w); R.rodas.push(w);
    }
  }

  // caçamba de carga (parte de trás) com o monte de material
  const cac = new THREE.Group(); cac.position.set(0.2, 1.11, -0.42); g.add(cac); R.cacamba = cac;
  const cw = tipo === 'minerador' ? 1.05 : 0.8, cd = tipo === 'minerador' ? 1.0 : 0.75;
  cac.add(caixa(cw, 0.04, cd, MAT.cinza, 0, 0, 0));
  for (const [w, d, x, z] of [[cw, 0.04, 0, cd / 2], [cw, 0.04, 0, -cd / 2], [0.04, cd, cw / 2, 0], [0.04, cd, -cw / 2, 0]]) cac.add(caixa(w, 0.32, d, MAT.aluminio, x, 0.16, z));
  const monte = esfera(0.5, MAT.regolito, 0, 0.02, 0, 14); monte.scale.set(cw * 0.95, 0.001, cd * 0.95); cac.add(monte); R.monte = monte;
  // compartimento de amostras (caixinha lacrada)
  const caixaAm = caixa(0.32, 0.22, 0.3, MAT.prata, -0.52, 1.22, -0.55, 0.03); g.add(caixaAm);
  const tampaAm = caixa(0.33, 0.03, 0.31, acento, -0.52, 1.345, -0.55); g.add(tampaAm); R.tampaAmostra = tampaAm;
  const amostra = esfera(0.07, MAT.regolito, 0, 0, 0, 8); amostra.visible = false; g.add(amostra); R.amostra = amostra;

  // painel solar do robô (asa traseira) — dobra na hibernação
  const asa = new THREE.Group(); asa.position.set(0, 1.12, -0.98); g.add(asa); R.asa = asa;
  const ap = caixa(1.6, 0.035, 0.9, MAT.solar, 0, 0, -0.45); asa.add(ap);
  asa.add(caixa(1.64, 0.05, 0.05, MAT.aluminio, 0, -0.01, -0.9));
  asa.rotation.x = -0.25;

  // mastro com a cabeça de câmeras
  const mastro = new THREE.Group(); mastro.position.set(0.5, 1.12, 0.55); g.add(mastro);
  const altM = tipo === 'batedor' ? 1.35 : 1.0;
  mastro.add(cil(0.055, 0.07, altM, MAT.branco, 12, 0, altM / 2, 0));
  const cabeca = new THREE.Group(); cabeca.position.y = altM + 0.06; mastro.add(cabeca); R.cabeca = cabeca;
  cabeca.add(caixa(0.5, 0.2, 0.22, MAT.branco, 0, 0, 0, 0.04));
  cabeca.add(caixa(0.52, 0.05, 0.24, acento, 0, -0.09, 0));
  for (const lx of [-0.15, 0.15]) { const l = cil(0.055, 0.055, 0.06, MAT.lente, 16, lx, 0.02, 0.12); l.rotation.x = Math.PI / 2; cabeca.add(l); }
  const lidar = cil(0.07, 0.07, 0.1, MAT.preto, 16, 0, 0.15, 0); cabeca.add(lidar); R.lidar = lidar;
  const led = esfera(0.035, MAT.luzVerde.clone(), 0.2, 0.12, -0.05, 8); cabeca.add(led); R.led = led;
  const olho = new THREE.Object3D(); olho.position.set(0, 0.03, 0.16); cabeca.add(olho); R.olho = olho;
  // antena de alto ganho
  const ant = new THREE.Group(); ant.position.set(-0.45, 1.16, -0.05); g.add(ant);
  ant.add(cil(0.03, 0.03, 0.35, MAT.cinza, 8, 0, 0.17, 0));
  const disco = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.05, 0.08, 20, 1, true), MAT.branco); disco.position.y = 0.38; disco.rotation.x = -0.9; disco.material.side = THREE.DoubleSide; ant.add(disco);
  R.antena = ant;

  // braço robótico (3 juntas + ferramenta)
  const braco = { L1: 0.95, L2: 0.85 };
  const giro = new THREE.Group(); giro.position.set(-0.42, 1.12, 0.78); g.add(giro);
  giro.add(cil(0.14, 0.16, 0.14, MAT.cinza, 18, 0, 0.07, 0));
  const ombro = new THREE.Group(); ombro.position.y = 0.2; giro.add(ombro);
  const juntaO = cil(0.1, 0.1, 0.22, MAT.escuro, 16); juntaO.rotation.z = Math.PI / 2; ombro.add(juntaO);
  ombro.add(caixa(0.12, 0.12, braco.L1, MAT.branco, 0, 0, braco.L1 / 2, 0.03));
  ombro.add(caixa(0.13, 0.03, braco.L1 * 0.7, acento, 0, 0.07, braco.L1 / 2));
  const cotovelo = new THREE.Group(); cotovelo.position.z = braco.L1; ombro.add(cotovelo);
  const juntaC = cil(0.085, 0.085, 0.18, MAT.escuro, 16); juntaC.rotation.z = Math.PI / 2; cotovelo.add(juntaC);
  cotovelo.add(caixa(0.09, 0.09, braco.L2, MAT.aluminio, 0, 0, braco.L2 / 2, 0.02));
  const punho = new THREE.Group(); punho.position.z = braco.L2; cotovelo.add(punho);
  const juntaP = esfera(0.07, MAT.escuro, 0, 0, 0, 12); punho.add(juntaP);
  const ponta = new THREE.Object3D(); punho.add(ponta);
  // ferramenta conforme o tipo
  const dedos = [];
  if (tipo === 'minerador') {
    // caçamba escavadeira grande
    const pa = new THREE.Group(); punho.add(pa);
    pa.add(caixa(0.42, 0.04, 0.34, MAT.cinza, 0, -0.12, 0.2));
    pa.add(caixa(0.42, 0.22, 0.04, MAT.cinza, 0, -0.02, 0.03));
    for (const lx of [-0.21, 0.21]) pa.add(caixa(0.03, 0.2, 0.34, MAT.cinza, lx, -0.03, 0.2));
    for (let k = 0; k < 5; k++) pa.add(caixa(0.04, 0.03, 0.08, MAT.aluminio, -0.16 + k * 0.08, -0.13, 0.4));
    ponta.position.set(0, -0.08, 0.32);
    const monteP = esfera(0.16, MAT.regolito, 0, -0.06, 0.2, 10); monteP.scale.set(1.2, 0.5, 1); monteP.visible = false; punho.add(monteP); braco.montePa = monteP;
  } else if (tipo === 'construtor') {
    // cabeçote de impressão/solda
    punho.add(cil(0.07, 0.07, 0.24, MAT.cinza, 14, 0, 0, 0.14).rotateX(Math.PI / 2));
    const bico = cil(0.02, 0.045, 0.16, MAT.ouro, 12, 0, 0, 0.32); bico.rotation.x = Math.PI / 2; punho.add(bico);
    punho.add(caixa(0.16, 0.12, 0.12, MAT.acento.construtor, 0, 0.09, 0.12));
    ponta.position.set(0, 0, 0.42);
  } else {
    // pá pequena + garra de dois dedos (Selene e batedor)
    punho.add(caixa(0.16, 0.1, 0.14, MAT.cinza, 0, 0, 0.08, 0.02));
    const pa = new THREE.Group(); punho.add(pa);
    pa.add(caixa(0.24, 0.025, 0.2, MAT.aluminio, 0, -0.08, 0.22));
    pa.add(caixa(0.24, 0.1, 0.025, MAT.aluminio, 0, -0.04, 0.12));
    for (const lx of [-1, 1]) {
      const d = new THREE.Group(); d.position.set(lx * 0.06, 0.03, 0.15); punho.add(d);
      d.add(caixa(0.025, 0.03, 0.2, MAT.escuro, 0, 0, 0.1));
      d.add(caixa(0.025, 0.03, 0.06, MAT.escuro, -lx * 0.02, 0, 0.21));
      dedos.push(d);
    }
    ponta.position.set(0, -0.02, 0.3);
    const monteP = esfera(0.09, MAT.regolito, 0, -0.05, 0.22, 10); monteP.scale.set(1.2, 0.5, 1); monteP.visible = false; punho.add(monteP); braco.montePa = monteP;
  }
  if (tipo === 'minerador') {
    // broca frontal
    const broca = new THREE.Group(); broca.position.set(0.35, 0.72, 1.02); g.add(broca);
    broca.add(cil(0.09, 0.09, 0.3, MAT.cinza, 14, 0, 0, 0).rotateX(Math.PI / 2));
    const espiral = new THREE.Mesh(new THREE.ConeGeometry(0.09, 0.5, 12, 6), MAT.aluminio); espiral.rotation.x = Math.PI / 2; espiral.position.z = 0.4; broca.add(espiral);
    broca.rotation.x = 0.5; R.broca = broca; R.brocaEsp = espiral;
  }
  Object.assign(braco, { giro, ombro, cotovelo, punho, ponta, dedos, ang: { giro: 0, ombro: 0.6, cotovelo: -2.4, punho: 0.4 } });
  R.braco = braco;
  return sombras(raiz) && R;
}

function criarDrone() {
  const raiz = new THREE.Group();
  const g = new THREE.Group(); raiz.add(g);
  const R = { grupo: raiz, tipo: 'drone', rodas: [], escala: 1, voa: true };
  const corpo = new THREE.Group(); corpo.position.y = 0.95; g.add(corpo); R.corpo = corpo;
  corpo.add(cil(0.72, 0.8, 0.42, MAT.ouro, 8));
  corpo.add(cil(0.75, 0.75, 0.06, MAT.acento.drone, 8, 0, 0.2, 0));
  poe(corpo, cupula(0.5, MAT.branco, 20)).position.y = 0.21;
  // 4 propulsores de gás frio
  R.jatos = [];
  for (let k = 0; k < 4; k++) {
    const a = k / 4 * Math.PI * 2 + Math.PI / 4;
    const b = new THREE.Group(); b.position.set(Math.cos(a) * 0.95, 0, Math.sin(a) * 0.95); corpo.add(b);
    b.add(barra([-Math.cos(a) * 0.3, 0, -Math.sin(a) * 0.3], [0, 0, 0], 0.04, MAT.cinza));
    b.add(cil(0.12, 0.16, 0.22, MAT.cinza, 12));
    const bocal = cil(0.06, 0.12, 0.14, MAT.escuro, 12, 0, -0.17, 0); b.add(bocal);
    const jato = new THREE.Sprite(new THREE.SpriteMaterial({ map: TEX.brilho, color: 0x9fd8ff, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, opacity: 0 }));
    jato.position.y = -0.4; jato.scale.set(0.35, 0.8, 1); b.add(jato); R.jatos.push(jato);
  }
  // pernas
  for (let k = 0; k < 3; k++) { const a = k / 3 * Math.PI * 2; corpo.add(barra([Math.cos(a) * 0.5, -0.15, Math.sin(a) * 0.5], [Math.cos(a) * 0.85, -0.95, Math.sin(a) * 0.85], 0.03, MAT.aluminio)); corpo.add(cil(0.1, 0.1, 0.03, MAT.cinza, 12, Math.cos(a) * 0.85, -0.95, Math.sin(a) * 0.85)); }
  const cabeca = new THREE.Group(); cabeca.position.set(0, -0.05, 0.75); corpo.add(cabeca); R.cabeca = cabeca;
  cabeca.add(esfera(0.16, MAT.preto, 0, 0, 0, 14));
  const olho = new THREE.Object3D(); olho.position.set(0, 0, 0.18); cabeca.add(olho); R.olho = olho;
  const led = esfera(0.04, MAT.luzVerde.clone(), 0, 0.45, 0, 8); corpo.add(led); R.led = led;
  R.farois = [caixa(0.2, 0.05, 0.04, MAT.farol, 0, -0.12, 0.8)]; corpo.add(R.farois[0]);
  R.lidar = cil(0.06, 0.06, 0.08, MAT.preto, 12, 0, 0.55, 0); corpo.add(R.lidar);
  return sombras(raiz) && R;
}

// ---------------- construções ----------------
// cada uma devolve { grupo, altura, anim: {...} } — anim guarda as partes que mexem
const C = {};

C.modulo = () => {
  const g = new THREE.Group(), a = {};
  g.add(cil(2.6, 2.6, 2.2, MAT.ouro, 8, 0, 3.4, 0));
  g.add(cil(2.65, 2.65, 0.12, MAT.cinza, 8, 0, 2.28, 0));
  g.add(cil(2.2, 2.6, 0.6, MAT.branco, 8, 0, 4.8, 0));
  g.add(cil(1.6, 2.2, 0.5, MAT.branco, 8, 0, 5.35, 0));
  const bocal = new THREE.Mesh(new THREE.CylinderGeometry(0.5, 1.15, 1.3, 20, 1, true), MAT.escuro); bocal.material.side = THREE.DoubleSide; bocal.position.y = 1.6; g.add(bocal);
  for (let k = 0; k < 4; k++) {
    const ang = k / 4 * Math.PI * 2 + Math.PI / 4;
    const px = Math.cos(ang) * 4.6, pz = Math.sin(ang) * 4.6;
    g.add(barra([Math.cos(ang) * 2.4, 3.0, Math.sin(ang) * 2.4], [px, 0.25, pz], 0.09, MAT.ouro));
    g.add(barra([Math.cos(ang) * 2.4, 2.3, Math.sin(ang) * 2.4], [px * 0.85, 0.7, pz * 0.85], 0.05, MAT.aluminio));
    g.add(cil(0.55, 0.65, 0.18, MAT.aluminio, 18, px, 0.09, pz));
  }
  // escada
  for (let k = 0; k < 7; k++) g.add(caixa(0.7, 0.04, 0.05, MAT.aluminio, 0, 0.5 + k * 0.38, 2.7 + k * 0.05));
  g.add(barra([-0.35, 0.3, 2.65], [-0.35, 3.0, 3.0], 0.03, MAT.aluminio)); g.add(barra([0.35, 0.3, 2.65], [0.35, 3.0, 3.0], 0.03, MAT.aluminio));
  // asas solares
  for (const lado of [-1, 1]) { const asa = caixa(4.2, 0.05, 1.6, MAT.solar, lado * 4.8, 5.1, 0); asa.rotation.z = lado * 0.12; g.add(asa); g.add(barra([lado * 2.2, 5.0, 0], [lado * 2.8, 5.1, 0], 0.05, MAT.cinza)); }
  // antena apontada para a Terra
  const ant = new THREE.Group(); ant.position.set(0.6, 5.6, -0.6); g.add(ant); a.antena = ant;
  ant.add(cil(0.05, 0.05, 0.8, MAT.cinza, 8, 0, 0.4, 0));
  const disco = new THREE.Mesh(new THREE.SphereGeometry(0.75, 24, 8, 0, Math.PI * 2, 0, 0.7), MAT.branco); disco.material = MAT.branco.clone(); disco.material.side = THREE.DoubleSide; disco.position.y = 0.95; disco.rotation.x = Math.PI; ant.add(disco); a.disco = disco;
  // caixas de carga em volta
  for (const [x, z, s] of [[3.8, -2.6, 1], [4.6, -1.3, 0.8], [-4.2, -2.2, 1.1], [-3.4, 3.4, 0.9]]) poe(g, caixa(1.1 * s, 0.9 * s, 0.9 * s, MAT.branco, x, 0.45 * s, z, 0.05)).rotation.y = rnd();
  // doca de recarga do módulo
  const doca = docaPad(); doca.position.set(0, 0, 10.5); g.add(doca); a.doca = doca;
  const luz = esfera(0.12, MAT.luzVermelha, 0, 6.2, 0, 10); g.add(luz); a.pisca = luz;
  return { grupo: g, altura: 6.3, anim: a };
};

function docaPad(raio = 2.1) {
  const g = new THREE.Group();
  g.add(cil(raio, raio + 0.1, 0.12, MAT.escuro, 32, 0, 0.06, 0));
  const anel = new THREE.Mesh(new THREE.TorusGeometry(raio - 0.15, 0.05, 6, 40), MAT.luzAmarela); anel.rotation.x = Math.PI / 2; anel.position.y = 0.13; g.add(anel);
  const poste = new THREE.Group(); poste.position.set(raio - 0.2, 0, -raio + 0.4); g.add(poste);
  poste.add(caixa(0.35, 1.3, 0.35, MAT.branco, 0, 0.65, 0, 0.04));
  poste.add(caixa(0.36, 0.12, 0.36, MAT.perigo, 0, 1.2, 0));
  poste.add(esfera(0.08, MAT.luzVerde, 0, 1.38, 0, 8));
  return g;
}

C.painel = () => {
  const g = new THREE.Group(), a = {};
  g.add(cil(0.35, 0.45, 0.3, MAT.cinza, 12, 0, 0.15, 0));
  g.add(cil(0.1, 0.12, 2.3, MAT.aluminio, 12, 0, 1.3, 0));
  const giro = new THREE.Group(); giro.position.y = 2.45; g.add(giro); a.giro = giro;
  giro.add(caixa(0.4, 0.25, 0.3, MAT.branco, 0, 0, 0, 0.04));
  const incl = new THREE.Group(); giro.add(incl); a.incl = incl;
  incl.add(caixa(4.6, 0.06, 2.9, MAT.solar, 0, 0.1, 0));
  incl.add(caixa(4.7, 0.08, 0.08, MAT.aluminio, 0, 0.06, 1.47)); incl.add(caixa(4.7, 0.08, 0.08, MAT.aluminio, 0, 0.06, -1.47));
  incl.add(caixa(0.1, 0.1, 2.9, MAT.cinza, 0, 0.02, 0));
  return { grupo: g, altura: 3.6, anim: a };
};

C.laboratorio = () => {
  const g = new THREE.Group(), a = {};
  const d = cupula(4.3, MAT.impresso, 40); g.add(d);
  // módulo cilíndrico com janelas
  const mod = new THREE.Group(); mod.position.set(0, 1.7, 3.6); g.add(mod);
  const tubo = cil(1.55, 1.55, 5.4, MAT.branco, 24); tubo.rotation.z = Math.PI / 2; mod.add(tubo);
  for (const lx of [-2.75, 2.75]) { const tampa = cupula(1.55, MAT.branco, 24); tampa.rotation.z = -Math.sign(lx) * Math.PI / 2; tampa.position.x = lx; mod.add(tampa); }
  const jan = new THREE.Mesh(new THREE.PlaneGeometry(4.2, 0.6), MAT.janelas.clone()); jan.position.set(0, 0.35, 1.56); mod.add(jan); a.janelas = jan;
  mod.add(caixa(5.4, 0.12, 0.12, MAT.acento.selene, 0, -0.5, 1.5));
  // entrada de amostras com esteira
  const ent = new THREE.Group(); ent.position.set(4.2, 0, 2.8); g.add(ent);
  ent.add(caixa(1.3, 1.3, 1.3, MAT.prata, 0, 0.65, 0, 0.06));
  ent.add(caixa(0.9, 0.06, 0.9, MAT.escuro, 0, 1.33, 0));
  const visor = new THREE.Mesh(new THREE.PlaneGeometry(0.8, 0.5), new THREE.MeshStandardMaterial({ color: 0x050505, emissive: 0x33ffd0, emissiveIntensity: 0 })); visor.position.set(0, 0.75, 0.66); ent.add(visor); a.visor = visor;
  // laser do espectrômetro (aparece durante a análise)
  const laser = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.025, 1.4, 6), new THREE.MeshBasicMaterial({ color: 0x5dffe0, transparent: true, opacity: 0.9, blending: THREE.AdditiveBlending })); laser.position.set(0, 2.0, 0); laser.visible = false; ent.add(laser); a.laser = laser;
  const brilhoLaser = new THREE.Sprite(new THREE.SpriteMaterial({ map: TEX.brilho, color: 0x5dffe0, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false })); brilhoLaser.position.set(0, 1.4, 0); brilhoLaser.scale.setScalar(1.6); brilhoLaser.visible = false; ent.add(brilhoLaser); a.brilhoLaser = brilhoLaser;
  ent.add(caixa(0.16, 1.0, 0.16, MAT.cinza, 0, 1.85, -0.45)); ent.add(caixa(0.16, 0.16, 0.6, MAT.cinza, 0, 2.35, -0.2));
  // antena giratória do espectrômetro no topo
  const giro = new THREE.Group(); giro.position.set(0, 4.25, 0); g.add(giro); a.radar = giro;
  giro.add(cil(0.08, 0.08, 0.6, MAT.cinza, 8, 0, 0.3, 0));
  const disco = new THREE.Mesh(new THREE.SphereGeometry(0.7, 20, 6, 0, Math.PI * 2, 0, 0.6), MAT.branco.clone()); disco.material.side = THREE.DoubleSide; disco.position.y = 0.75; disco.rotation.x = 2.2; giro.add(disco);
  // porta
  poe(g, caixa(1.2, 2.0, 0.5, MAT.branco, -2.6, 1.0, -2.9, 0.06)).rotation.y = 0.75;
  return { grupo: g, altura: 5.2, anim: a };
};

C.fundicao = () => {
  const g = new THREE.Group(), a = {};
  g.add(caixa(6.0, 3.4, 4.8, MAT.impresso, 0, 1.7, 0, 0.3));
  const forno = cil(1.4, 1.6, 3.6, MAT.cinza, 20, 1.6, 2.6, 0.3); g.add(forno);
  g.add(cil(1.45, 1.45, 0.3, MAT.perigo, 20, 1.6, 3.4, 0.3));
  const funil = cil(1.2, 0.3, 1.2, MAT.aluminio, 16, -1.4, 4.0, -0.6); g.add(funil);
  const fenda = caixa(2.2, 0.35, 0.05, MAT.brasa.clone(), 1.6, 1.4, 1.75); g.add(fenda); a.brasa = fenda;
  // radiadores
  for (let k = 0; k < 4; k++) poe(g, caixa(0.06, 2.6, 1.6, MAT.branco, -3.1 - k * 0.0, 1.9, -1.8 + k * 1.2)).rotation.y = 0.2;
  // esteira
  const est = caixa(0.8, 0.1, 3.6, MAT.escuro, -1.4, 1.5, 3.4); est.rotation.x = 0.55; g.add(est);
  const glow = new THREE.Sprite(new THREE.SpriteMaterial({ map: TEX.brilho, color: 0xff7a2a, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, opacity: 0 })); glow.position.set(1.6, 1.4, 2.0); glow.scale.set(4, 2, 1); g.add(glow); a.glow = glow;
  return { grupo: g, altura: 4.8, anim: a };
};

C.refinaria = () => {
  const g = new THREE.Group(), a = {};
  g.add(caixa(4.4, 2.4, 3.2, MAT.impresso, -1, 1.2, 1, 0.2));
  for (const [x, z, h] of [[2, -1.5, 5.2], [3.3, 0.6, 4.2], [0.4, -2.6, 4.6]]) {
    g.add(cil(0.85, 0.85, h, MAT.branco, 20, x, h / 2, z));
    g.add(cil(0.87, 0.87, 0.2, MAT.acento.batedor, 20, x, h * 0.7, z));
    poe(g, cupula(0.85, MAT.branco, 20)).position.set(x, h, z);
  }
  g.add(barra([2, 3.5, -1.5], [3.3, 3.2, 0.6], 0.1, MAT.aluminio)); g.add(barra([0.4, 3.0, -2.6], [2, 3.0, -1.5], 0.1, MAT.aluminio)); g.add(barra([-1, 2.4, 1], [0.4, 2.5, -2.6], 0.1, MAT.aluminio));
  const cent = new THREE.Group(); cent.position.set(-1.6, 2.5, 1); g.add(cent); a.rotor = cent;
  cent.add(cil(0.7, 0.7, 0.5, MAT.cinza, 6)); cent.add(caixa(1.8, 0.1, 0.2, MAT.perigo));
  return { grupo: g, altura: 5.7, anim: a };
};

C.silo = () => {
  const g = new THREE.Group(), a = {};
  for (const x of [-1.9, 1.9]) {
    g.add(cil(1.8, 1.9, 3.6, MAT.impresso, 28, x, 1.8, 0));
    poe(g, cupula(1.8, MAT.impresso, 28)).position.set(x, 3.6, 0);
    g.add(cil(1.82, 1.82, 0.15, MAT.acento.minerador, 28, x, 3.0, 0));
  }
  g.add(caixa(1.0, 1.8, 0.4, MAT.branco, 0, 0.9, 1.6, 0.05));
  return { grupo: g, altura: 5.4, anim: a };
};

C.bateria = () => {
  const g = new THREE.Group(), a = { barras: [] };
  for (const [x, z] of [[-1.3, -0.8], [1.3, -0.8], [-1.3, 0.8], [1.3, 0.8]]) {
    g.add(caixa(2.3, 1.9, 1.3, MAT.escuro, x, 0.95, z, 0.06));
    g.add(caixa(2.32, 0.1, 1.32, MAT.acento.batedor, x, 1.7, z));
    const b = caixa(1.6, 0.12, 0.02, MAT.luzVerde.clone(), x, 1.0, z + Math.sign(z) * 0.66); g.add(b); a.barras.push(b);
    for (let k = 0; k < 6; k++) g.add(caixa(0.04, 1.4, 0.08, MAT.cinza, x - 0.9 + k * 0.36, 0.95, z - Math.sign(z) * 0.66));
  }
  return { grupo: g, altura: 2.0, anim: a };
};

C.doca = () => {
  const g = new THREE.Group(), a = {};
  for (const x of [-2.6, 2.6]) { const d = docaPad(1.8); d.position.x = x; g.add(d); }
  g.add(caixa(0.6, 2.4, 0.6, MAT.branco, 0, 1.2, -1.6, 0.06));
  g.add(caixa(0.62, 0.2, 0.62, MAT.perigo, 0, 2.1, -1.6));
  g.add(caixa(1.4, 0.06, 0.9, MAT.solar, 0, 2.5, -1.6));
  return { grupo: g, altura: 2.6, anim: a };
};

C.fabrica = () => {
  const g = new THREE.Group(), a = {};
  const casco = new THREE.Mesh(new THREE.CylinderGeometry(5, 5, 12, 40, 1, true, -Math.PI / 2, Math.PI), MAT.impresso.clone());
  casco.material.side = THREE.DoubleSide; casco.rotation.z = Math.PI / 2; casco.rotation.y = Math.PI / 2; casco.position.y = 0; g.add(casco);
  const fundo = new THREE.Mesh(new THREE.CircleGeometry(5, 40, 0, Math.PI), MAT.impresso); fundo.position.z = -6; g.add(fundo);
  // portas da frente (abrem quando o robô fica pronto)
  const portas = [];
  for (const lado of [-1, 1]) {
    const p = new THREE.Mesh(new THREE.CircleGeometry(5, 20, lado < 0 ? Math.PI / 2 : 0, Math.PI / 2), MAT.branco.clone());
    p.material.side = THREE.DoubleSide; p.position.z = 6; g.add(p); portas.push(p);
  }
  a.portas = portas;
  g.add(caixa(10.4, 0.3, 0.4, MAT.perigo, 0, 0.15, 6.1));
  // ponte rolante interna e brilho de solda
  g.add(caixa(9, 0.3, 0.3, MAT.acento.construtor, 0, 4.2, 0));
  const solda = new THREE.Sprite(new THREE.SpriteMaterial({ map: TEX.brilho, color: 0xbfe6ff, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, opacity: 0 })); solda.position.set(0.6, 1.6, 1); solda.scale.setScalar(2.5); g.add(solda); a.solda = solda;
  const luzInt = new THREE.Mesh(new THREE.PlaneGeometry(8, 0.3), MAT.janelas.clone()); luzInt.position.set(0, 4.6, -5.9); g.add(luzInt); a.janelas = luzInt;
  g.add(caixa(1.4, 0.8, 1.4, MAT.branco, 5.6, 0.4, -4, 0.05));
  return { grupo: g, altura: 5.0, anim: a };
};

C.extrator = () => {
  const g = new THREE.Group(), a = {};
  const H = 9;
  for (const [x, z] of [[-1.4, -1.4], [1.4, -1.4], [-1.4, 1.4], [1.4, 1.4]]) g.add(barra([x, 0, z], [x * 0.35, H, z * 0.35], 0.08, MAT.acento.minerador));
  for (let k = 1; k < 5; k++) { const y = k * H / 5, f = 1 - 0.65 * y / H; for (const [a1, b1] of [[[-1, -1], [1, -1]], [[1, -1], [1, 1]], [[1, 1], [-1, 1]], [[-1, 1], [-1, -1]]]) g.add(barra([a1[0] * 1.4 * f, y, a1[1] * 1.4 * f], [b1[0] * 1.4 * f, y, b1[1] * 1.4 * f], 0.04, MAT.cinza)); }
  const broca = cil(0.18, 0.18, H + 1, MAT.aluminio, 10, 0, (H + 1) / 2 - 1, 0); g.add(broca); a.broca = broca;
  g.add(caixa(1.2, 0.8, 1.2, MAT.branco, 0, H, 0, 0.05));
  const tenda = cupula(2.6, MAT.vidro, 24); g.add(tenda);
  for (const [x, z] of [[3.4, 0.5], [3.4, -1.6]]) { g.add(cil(0.9, 0.9, 2.6, MAT.branco, 18, x, 1.3, z)); poe(g, cupula(0.9, MAT.branco, 18)).position.set(x, 2.6, z); }
  g.add(barra([1.4, 0.8, 0], [3.4, 0.8, 0.5], 0.08, MAT.aluminio));
  return { grupo: g, altura: H + 0.5, anim: a };
};

C.antena = () => {
  const g = new THREE.Group(), a = {};
  g.add(cil(1.2, 1.6, 1.2, MAT.impresso, 16, 0, 0.6, 0));
  g.add(cil(0.35, 0.4, 3.0, MAT.branco, 16, 0, 2.6, 0));
  const az = new THREE.Group(); az.position.y = 4.1; g.add(az); a.az = az;
  const el = new THREE.Group(); az.add(el); a.el = el;
  el.add(caixa(0.8, 0.8, 0.8, MAT.cinza, 0, 0, 0, 0.06));
  const pts = []; for (let k = 0; k <= 16; k++) { const r = k / 16 * 4; pts.push(new THREE.Vector2(r, r * r / 10)); }
  const prato = new THREE.Mesh(new THREE.LatheGeometry(pts, 40), MAT.branco.clone()); prato.material.side = THREE.DoubleSide; prato.rotation.x = Math.PI / 2; prato.position.z = 0.5; el.add(prato);
  for (let k = 0; k < 3; k++) { const an = k / 3 * Math.PI * 2; el.add(barra([Math.cos(an) * 3.6, Math.sin(an) * 3.6, 0.5 + 1.3], [0, 0, 3.6], 0.04, MAT.cinza)); }
  el.add(cil(0.2, 0.25, 0.5, MAT.ouro, 12, 0, 0, 3.6).rotateX(Math.PI / 2));
  return { grupo: g, altura: 8.5, anim: a };
};

C.vidraria = () => {
  const g = new THREE.Group(), a = {};
  g.add(caixa(3.4, 2.4, 3.0, MAT.impresso, -1.2, 1.2, 0, 0.2));
  const boca = caixa(0.9, 0.9, 0.1, MAT.brasa.clone(), -1.2, 1.4, 1.52); g.add(boca); a.brasa = boca;
  // espelho côncavo que concentra o Sol
  const pts = []; for (let k = 0; k <= 12; k++) { const r = k / 12 * 2.6; pts.push(new THREE.Vector2(r, r * r / 6)); }
  const esp = new THREE.Mesh(new THREE.LatheGeometry(pts, 32), MAT.espelho.clone()); esp.material.side = THREE.DoubleSide;
  const suporte = new THREE.Group(); suporte.position.set(2.2, 2.6, 0); g.add(suporte);
  esp.rotation.z = Math.PI / 2 + 0.5; suporte.add(esp);
  g.add(barra([2.2, 0, 0], [2.2, 2.4, 0], 0.12, MAT.cinza));
  const glow = new THREE.Sprite(new THREE.SpriteMaterial({ map: TEX.brilho, color: 0xffa040, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, opacity: 0 })); glow.position.set(-1.2, 1.4, 1.7); glow.scale.set(2.4, 2.4, 1); g.add(glow); a.glow = glow;
  return { grupo: g, altura: 5.2, anim: a };
};

C.estufa = () => {
  const g = new THREE.Group(), a = {};
  g.add(cil(6.6, 6.8, 0.6, MAT.impresso, 40, 0, 0.3, 0));
  const plantas = new THREE.Group(); plantas.position.y = 0.6; g.add(plantas); a.plantas = plantas;
  const geoF = new THREE.IcosahedronGeometry(0.35, 0);
  for (let row = -4; row <= 4; row++) {
    plantas.add(caixa(10.5 - Math.abs(row) * 1.3, 0.3, 0.8, MAT.regolito, 0, 0.15, row * 1.3));
    for (let k = -4; k <= 4; k++) {
      const x = k * 1.1; if (Math.hypot(x, row * 1.3) > 5.6) continue;
      const p = new THREE.Mesh(geoF, MAT.planta); p.position.set(x, 0.55, row * 1.3); p.scale.set(1, 1.4, 1); plantas.add(p);
    }
  }
  const domo = cupula(6.5, MAT.vidro, 40); domo.position.y = 0.6; g.add(domo);
  // estrutura geodésica
  const geo = new THREE.Mesh(new THREE.IcosahedronGeometry(6.52, 2), new THREE.MeshStandardMaterial({ color: 0xdfe3e8, metalness: 0.8, roughness: 0.3, wireframe: true }));
  geo.position.y = 0.6; geo.scale.y = 1; const clip = new THREE.Group(); clip.add(geo); g.add(clip); a.geo = geo;
  const luz = new THREE.Sprite(new THREE.SpriteMaterial({ map: TEX.brilho, color: 0xd36bff, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, opacity: 0 })); luz.position.y = 3; luz.scale.setScalar(13); g.add(luz); a.luz = luz;
  return { grupo: g, altura: 7.2, anim: a, semCorte: [geo] };
};

C.reator = () => {
  const g = new THREE.Group(), a = {};
  g.add(cil(4.0, 5.2, 2.2, MAT.impresso, 32, 0, 1.1, 0));
  g.add(cil(2.0, 2.0, 3.6, MAT.branco, 28, 0, 2.6, 0));
  poe(g, cupula(2.0, MAT.branco, 28)).position.y = 4.4;
  g.add(cil(2.02, 2.02, 0.5, MAT.perigo, 28, 0, 3.4, 0));
  a.rad = [];
  for (let k = 0; k < 4; k++) {
    const ang = k / 4 * Math.PI * 2;
    const r = new THREE.Group(); r.position.set(Math.cos(ang) * 5.4, 2.6, Math.sin(ang) * 5.4); r.rotation.y = -ang; g.add(r);
    const pl = caixa(0.1, 3.4, 2.6, MAT.branco.clone(), 0, 0, 0); r.add(pl); a.rad.push(pl);
    g.add(barra([Math.cos(ang) * 2, 3.0, Math.sin(ang) * 2], [Math.cos(ang) * 5.3, 3.0, Math.sin(ang) * 5.3], 0.12, MAT.aluminio));
  }
  const glow = new THREE.Sprite(new THREE.SpriteMaterial({ map: TEX.brilho, color: 0x66d9ff, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, opacity: 0 })); glow.position.y = 5; glow.scale.setScalar(3); g.add(glow); a.glow = glow;
  return { grupo: g, altura: 6.4, anim: a };
};

C.eletrolise = () => {
  const g = new THREE.Group(), a = {};
  g.add(caixa(3, 2, 2.4, MAT.impresso, -1.6, 1, 0, 0.15));
  g.add(esfera(1.3, MAT.branco, 1.4, 1.6, -1.2, 24)); g.add(esfera(1.0, MAT.acento.selene, 1.6, 1.3, 1.4, 24));
  for (const [x, z] of [[1.4, -1.2], [1.6, 1.4]]) for (let k = 0; k < 3; k++) { const an = k / 3 * Math.PI * 2; g.add(barra([x + Math.cos(an) * 0.9, 0, z + Math.sin(an) * 0.9], [x + Math.cos(an) * 0.6, 0.8, z + Math.sin(an) * 0.6], 0.06, MAT.cinza)); }
  g.add(barra([-0.1, 1.2, 0], [1.4, 1.6, -1.2], 0.08, MAT.aluminio)); g.add(barra([-0.1, 1.0, 0.3], [1.6, 1.3, 1.4], 0.08, MAT.aluminio));
  const luz = esfera(0.1, MAT.luzAzul.clone(), -1.6, 2.1, 1.25, 8); g.add(luz); a.pisca = luz;
  return { grupo: g, altura: 2.9, anim: a };
};

C.posto = () => {
  const g = new THREE.Group(), a = {};
  const d = docaPad(1.8); d.position.z = 5.5 - 4; g.add(d);
  g.add(caixa(1.6, 1.2, 1.2, MAT.branco, -2.4, 0.6, -1.2, 0.06));
  g.add(caixa(1.62, 0.12, 1.22, MAT.acento.batedor, -2.4, 1.0, -1.2));
  g.add(cil(0.07, 0.08, 3.2, MAT.aluminio, 8, 2.2, 1.6, -1.4));
  const p = caixa(2.2, 0.05, 1.4, MAT.solar, 2.2, 3.3, -1.4); p.rotation.x = -0.5; g.add(p); a.solar = p;
  g.add(cil(0.05, 0.05, 4.4, MAT.cinza, 6, -2.4, 3.2, -1.2));
  const luz = esfera(0.14, MAT.luzVermelha.clone(), -2.4, 5.45, -1.2, 10); g.add(luz); a.pisca = luz;
  return { grupo: g, altura: 5.5, anim: a };
};

C.telescopio = () => {
  const g = new THREE.Group(), a = {};
  g.add(cil(3.4, 3.6, 2.6, MAT.impresso, 32, 0, 1.3, 0));
  const domo = new THREE.Group(); domo.position.y = 2.6; g.add(domo); a.domo = domo;
  domo.add(cupula(3.4, MAT.branco, 32));
  poe(domo, caixa(1.2, 3.6, 3.6, MAT.preto, 0, 1.2, 1.2)).rotation.x = -0.5;
  return { grupo: g, altura: 6.0, anim: a };
};

C.plataforma = () => {
  const g = new THREE.Group(), a = {};
  g.add(cil(8.5, 8.8, 0.5, MAT.impresso, 48, 0, 0.25, 0));
  const marca = new THREE.Mesh(new THREE.RingGeometry(3.5, 4.2, 48), new THREE.MeshStandardMaterial({ color: 0xf2b21c, roughness: 0.6 })); marca.rotation.x = -Math.PI / 2; marca.position.y = 0.52; g.add(marca);
  // torre de serviço
  const tx = -5.5;
  for (const [x, z] of [[tx - 0.8, -0.8], [tx + 0.8, -0.8], [tx - 0.8, 0.8], [tx + 0.8, 0.8]]) g.add(barra([x, 0.5, z], [x, 16, z], 0.08, MAT.acento.minerador));
  for (let k = 1; k < 9; k++) g.add(caixa(1.7, 0.08, 1.7, MAT.cinza, tx, 0.5 + k * 1.9, 0));
  g.add(caixa(3.6, 0.2, 0.4, MAT.cinza, tx + 2.3, 12, 0));
  // foguete
  const fog = new THREE.Group(); fog.position.y = 0.5; g.add(fog); a.foguete = fog;
  fog.add(cil(1.3, 1.3, 11, MAT.branco, 28, 0, 6, 0));
  fog.add(cil(1.32, 1.32, 1.2, MAT.ouro, 28, 0, 1.6, 0));
  poe(fog, new THREE.Mesh(new THREE.ConeGeometry(1.3, 3.2, 28), MAT.branco)).position.y = 13.1;
  fog.add(cil(1.32, 1.32, 0.3, MAT.acento.selene, 28, 0, 9, 0));
  for (let k = 0; k < 4; k++) { const an = k / 4 * Math.PI * 2; const f = caixa(0.1, 2.2, 1.4, MAT.cinza, Math.cos(an) * 1.6, 1.3, Math.sin(an) * 1.6); f.rotation.y = -an; fog.add(f); }
  for (let k = 0; k < 4; k++) { const an = k / 4 * Math.PI * 2 + 0.78; fog.add(cil(0.25, 0.4, 0.6, MAT.escuro, 12, Math.cos(an) * 0.6, 0.2, Math.sin(an) * 0.6)); }
  const chama = new THREE.Sprite(new THREE.SpriteMaterial({ map: TEX.brilho, color: 0xffd9a0, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, opacity: 0 })); chama.position.y = -1.5; chama.scale.set(4, 9, 1); fog.add(chama); a.chama = chama;
  return { grupo: g, altura: 16, anim: a };
};

C.habitat = () => {
  const g = new THREE.Group(), a = {};
  const d = cupula(5.2, MAT.impresso, 40); d.scale.y = 0.75; g.add(d);
  const tun = cil(1.3, 1.3, 3.4, MAT.impresso, 20, 0, 1.1, 5.6); tun.rotation.x = Math.PI / 2; g.add(tun);
  g.add(caixa(1.6, 2.2, 0.3, MAT.branco, 0, 1.1, 7.3, 0.06));
  const jan = new THREE.Mesh(new THREE.CylinderGeometry(5.0, 5.05, 0.5, 40, 1, true, -0.9, 1.8), MAT.janelas.clone()); jan.position.y = 2.2; g.add(jan); a.janelas = jan;
  poe(g, cil(0.04, 0.04, 2, MAT.cinza, 6, 1.5, 4.6, -1)).add(esfera(0.08, MAT.luzVermelha, 0, 1.05, 0, 8));
  return { grupo: g, altura: 4.2, anim: a };
};

export function criarEstrutura(tipo) {
  const f = C[tipo] || C.silo;
  const e = f();
  sombras(e.grupo);
  return e;
}

// ---------------- afloramentos de minério ----------------
const geoPedras = [];
export function geoPedra(forma) {
  if (!geoPedras.length) {
    for (let k = 0; k < 4; k++) {
      const g = new THREE.IcosahedronGeometry(1, 2);
      const p = g.attributes.position, v = new THREE.Vector3();
      const s1 = 1 + k * 1.7, s2 = 3 + k;
      for (let i = 0; i < p.count; i++) {
        v.fromBufferAttribute(p, i);
        const n = 1 + 0.22 * Math.sin(v.x * s1 + k) * Math.cos(v.y * s2) + 0.12 * Math.sin(v.z * 5 + v.x * 3 + k * 2) + (rnd() - 0.5) * 0.05;
        v.multiplyScalar(n); if (v.y < -0.3) v.y = -0.3 + (v.y + 0.3) * 0.3;
        p.setXYZ(i, v.x, v.y, v.z);
      }
      g.computeVertexNormals();
      geoPedras.push(g);
    }
  }
  return geoPedras[forma % 4];
}
