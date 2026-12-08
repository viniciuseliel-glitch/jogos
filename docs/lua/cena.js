// Cena 3D da Lua: terreno infinito em pedaços, céu com Terra e estrelas, Sol que gira com o dia lunar,
// robôs animados (rodas, braço, câmera), construções sendo impressas, partículas e as câmeras.
import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { Lensflare, LensflareElement } from 'three/addons/objects/Lensflare.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { criarMundo, sol, TERRA_DIR, DEPOSITOS, smoothstep, PEDACO, pedraCoberta, TRAF, ESTRADA_LIMPA } from './mundo.js?v=6';
import { iniciarModelos, criarRobo, criarEstrutura, MAT, TEX, geoPedra } from './modelos.js?v=4';
import { ESTRUTURAS, A, MINERAIS } from './dados.js?v=6';

const CH = PEDACO;               // lado de um pedaço de terreno (160 m)
const EST_N = 1024;              // textura das estradas: 1024 células de 4 m = 4 km em volta da câmera
const chaveT = (i, j) => (i + 32768) * 65536 + (j + 32768);
// vinheta e grão de filme (cara de câmera de verdade)
const SHADER_VINHETA = {
  uniforms: { tDiffuse: { value: null }, uT: { value: 0 }, uForca: { value: 0.9 }, uGrao: { value: 0.03 } },
  vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix*modelViewMatrix*vec4(position,1.); }',
  fragmentShader: `uniform sampler2D tDiffuse; uniform float uT, uForca, uGrao; varying vec2 vUv;
    void main(){ vec4 c = texture2D(tDiffuse, vUv); vec2 d = vUv - .5; c.rgb *= 1. - dot(d, d) * uForca;
      float n = fract(sin(dot(vUv * vec2(1234.5, 987.6) + uT, vec2(12.9898, 78.233))) * 43758.5453);
      c.rgb += (n - .5) * uGrao; gl_FragColor = c; }`,
};
const V3 = THREE.Vector3;
const tmpV = new V3(), tmpV2 = new V3(), tmpQ = new THREE.Quaternion(), tmpM = new THREE.Matrix4();
const lerp = THREE.MathUtils.lerp;
const angLerp = (a, b, t) => { let d = b - a; while (d > Math.PI) d -= 2 * Math.PI; while (d < -Math.PI) d += 2 * Math.PI; return a + d * t; };

// ---------- shader do terreno: crateras pequenas e textura fina calculadas na placa de vídeo ----------
const GLSL_RUIDO = /* glsl */`
float h21(vec2 p){ p = fract(p*vec2(123.34, 456.21)); p += dot(p, p+45.32); return fract(p.x*p.y); }
float vnoise(vec2 p){ vec2 i=floor(p), f=fract(p); vec2 u=f*f*(3.-2.*f);
  return mix(mix(h21(i),h21(i+vec2(1.,0.)),u.x), mix(h21(i+vec2(0.,1.)),h21(i+vec2(1.,1.)),u.x),u.y); }
float fbm(vec2 p){ float a=.5,s=0.; for(int i=0;i<4;i++){ s+=a*vnoise(p); p=p*2.03+17.1; a*=.5;} return s; }
float craterinhas(vec2 p, float esc, float dens){
  vec2 q = p/esc; vec2 i=floor(q), f=fract(q); float h=0.;
  for(int y=-1;y<=1;y++) for(int x=-1;x<=1;x++){
    vec2 g=vec2(float(x),float(y));
    vec2 o = vec2(h21(i+g), h21(i+g+31.7));
    float k = h21(i+g+7.3);
    float r = .1 + .42*k*k;                       // muitas pequenas, poucas grandes
    float tem = step(1.-dens, h21(i+g+13.1));
    float velha = .25 + .75*h21(i+g+5.9);          // crateras antigas ficam rasas e com borda gasta
    float t = length(g+o-f)/r;
    // bacia sem quina na borda + borda arredondada (gaussiana): nada de contorno desenhado
    float b = max(0., 1. - t*t);
    h += tem * velha * r * (-.6*b*b + .13*velha*exp(-(t-1.)*(t-1.)*14.));
  }
  return h*esc;
}
float relevoFino(vec2 p){ return craterinhas(p, 15.0, .5)*0.3 + craterinhas(p+vec2(41.,9.), 5.5, .5)*0.32 + craterinhas(p+vec2(91.,17.), 1.8, .55)*0.28 + fbm(p*0.8)*0.22 + fbm(p*3.7)*0.05; }
`;

export class Cena {
  constructor(canvas, semente, { qualidade = 'media', aoTocarRobo, aoTocarEst, aoTocarVazio } = {}) {
    this.canvas = canvas;
    this.mundo = criarMundo(semente);
    this.qualidade = qualidade;
    this.aoTocarRobo = aoTocarRobo; this.aoTocarEst = aoTocarEst; this.aoTocarVazio = aoTocarVazio;
    this.tm = 0;
    this.robos = new Map();
    this.est = new Map();
    this.deps = new Map();       // id -> { rest, desc }
    this.chunks = new Map();
    this.fila = [];
    this.modo = 'seguir';
    this.alvo = null;            // id do robô seguido
    this.cam = { yaw: 0, pitch: 0.3, dist: 9, mexeu: 0, olharX: 0, olharY: 0, mapa: new V3(0, 0, 0), mapaDist: 260, mapaYaw: 0.6 };
    iniciarModelos();
    this.iniciarRender();
    this.iniciarCeu();
    this.iniciarTerreno();
    this.iniciarParticulas();
    this.iniciarTrilhas();
    this.iniciarEntrada();
    this.pedrasSujas = new Set();
    this.iniciarCascalho();
    this.estrelasCadentes = [];
    this.relogio = new THREE.Clock();
    this.fps = { soma: 0, n: 0, ruim: 0 };
  }

  // ---------------- render e luzes ----------------
  iniciarRender() {
    const q = this.qualidade;
    const r = this.renderer = new THREE.WebGLRenderer({ canvas: this.canvas, antialias: q !== 'baixa', powerPreference: 'high-performance', logarithmicDepthBuffer: false });
    r.setPixelRatio(Math.min(devicePixelRatio, q === 'alta' ? 2 : q === 'media' ? 1.5 : 1));
    r.outputColorSpace = THREE.SRGBColorSpace;
    r.toneMapping = THREE.ACESFilmicToneMapping;
    r.toneMappingExposure = 1.0;
    r.shadowMap.enabled = true;
    r.shadowMap.type = THREE.PCFSoftShadowMap;
    r.localClippingEnabled = true;
    const s = this.scene = new THREE.Scene();
    s.background = new THREE.Color(0x000000);
    this.camera = new THREE.PerspectiveCamera(55, 1, 0.08, 9000);
    // Sol
    const luz = this.luzSol = new THREE.DirectionalLight(0xfff4e6, 3.4);
    luz.castShadow = true;
    const tam = q === 'baixa' ? 1024 : 2048;
    luz.shadow.mapSize.set(tam, tam);
    const sc = luz.shadow.camera; sc.left = -55; sc.right = 55; sc.top = 55; sc.bottom = -55; sc.near = 1; sc.far = 700;
    luz.shadow.bias = -0.0004; luz.shadow.normalBias = 0.04;
    s.add(luz, luz.target);
    // luz da Terra (a Terra cheia ilumina bem a noite lunar) + um pouquinho de luz ambiente
    this.luzTerra = new THREE.HemisphereLight(0x5a76b0, 0x14120f, 0.12);
    s.add(this.luzTerra);
    // ambiente para os metais refletirem (chão claro, céu preto)
    const pm = new THREE.PMREMGenerator(r);
    const env = new THREE.Scene();
    const esf = new THREE.Mesh(new THREE.SphereGeometry(50, 32, 16), new THREE.ShaderMaterial({
      side: THREE.BackSide,
      vertexShader: 'varying vec3 vP; void main(){ vP = position; gl_Position = projectionMatrix*modelViewMatrix*vec4(position,1.); }',
      fragmentShader: 'varying vec3 vP; void main(){ float y = normalize(vP).y; vec3 c = mix(vec3(0.42,0.40,0.38), vec3(0.0), smoothstep(-0.05,0.25,y)); c += vec3(0.25,0.35,0.6)*0.08*smoothstep(0.,1.,y); gl_FragColor = vec4(c,1.); }',
    }));
    env.add(esf);
    s.environment = pm.fromScene(env, 0.02).texture;
    s.environmentIntensity = 0.8;
    // luz de farol (só do robô seguido, à noite)
    this.farol = new THREE.SpotLight(0xfff0d8, 0, 45, 0.55, 0.5, 1.4);
    s.add(this.farol, this.farol.target);
    // pós-processamento: brilho (bloom) nas luzes
    if (q !== 'baixa') {
      this.composer = new EffectComposer(r);
      this.composer.addPass(new RenderPass(s, this.camera));
      this.bloom = new UnrealBloomPass(new THREE.Vector2(256, 256), 0.55, 0.4, 0.92);
      this.composer.addPass(this.bloom);
      this.composer.addPass(new OutputPass());
      this.vinheta = new ShaderPass(SHADER_VINHETA);
      this.composer.addPass(this.vinheta);
    }
    this.redimensionar();
    addEventListener('resize', () => this.redimensionar());
  }
  redimensionar() {
    const w = this.canvas.clientWidth || innerWidth, h = this.canvas.clientHeight || innerHeight;
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h; this.camera.updateProjectionMatrix();
    if (this.composer) { this.composer.setSize(w, h); this.bloom.resolution.set(w / 2, h / 2); }
  }

  // ---------------- céu: estrelas, Sol e Terra ----------------
  iniciarCeu() {
    const n = 5000, pos = new Float32Array(n * 3), cor = new Float32Array(n * 3), tam = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      const v = new V3(Math.random() * 2 - 1, Math.random() * 2 - 1, Math.random() * 2 - 1).normalize();
      // faixa da Via Láctea mais densa
      if (i < n * 0.45) { v.y = v.y * 0.18; v.applyAxisAngle(new V3(1, 0, 0.3).normalize(), 1.1); v.normalize(); }
      pos.set([v.x * 6000, v.y * 6000, v.z * 6000], i * 3);
      const t = Math.random(); const c = t < 0.15 ? [0.75, 0.82, 1] : t < 0.3 ? [1, 0.88, 0.72] : [1, 1, 1];
      const b = 0.35 + Math.pow(Math.random(), 3) * 1.3;
      cor.set([c[0] * b, c[1] * b, c[2] * b], i * 3);
      tam[i] = 1 + Math.pow(Math.random(), 6) * 3.5;
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3)); geo.setAttribute('cor', new THREE.BufferAttribute(cor, 3)); geo.setAttribute('tam', new THREE.BufferAttribute(tam, 1));
    this.estrelas = new THREE.Points(geo, new THREE.ShaderMaterial({
      uniforms: { uBrilho: { value: 1 }, uDpr: { value: this.renderer.getPixelRatio() } },
      vertexShader: 'attribute vec3 cor; attribute float tam; varying vec3 vC; uniform float uDpr; void main(){ vC = cor; vec4 p = modelViewMatrix*vec4(position,1.); gl_Position = projectionMatrix*p; gl_PointSize = tam*uDpr; }',
      fragmentShader: 'varying vec3 vC; uniform float uBrilho; void main(){ float d = length(gl_PointCoord-.5); float a = smoothstep(.5,.1,d); gl_FragColor = vec4(vC*uBrilho*a, 1.); }',
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    }));
    this.estrelas.frustumCulled = false;
    this.scene.add(this.estrelas);
    // Sol
    const sm = new THREE.SpriteMaterial({ map: TEX.brilho, color: 0xfff8ee, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, fog: false });
    this.solDisco = new THREE.Sprite(sm); this.solDisco.scale.setScalar(260);
    this.solHalo = new THREE.Sprite(sm.clone()); this.solHalo.material.opacity = 0.35; this.solHalo.scale.setScalar(1200);
    this.scene.add(this.solDisco, this.solHalo);
    // Terra
    // reflexo de lente quando a câmera olha para o Sol (como nas fotos da Apollo)
    try {
      const lf = this.flare = new Lensflare();
      lf.addElement(new LensflareElement(TEX.brilho, 300, 0, new THREE.Color(0xfff4e0)));
      lf.addElement(new LensflareElement(TEX.brilho, 50, 0.45, new THREE.Color(0x6f8cff)));
      lf.addElement(new LensflareElement(TEX.brilho, 90, 0.62, new THREE.Color(0x9fd0ff)));
      lf.addElement(new LensflareElement(TEX.brilho, 34, 0.8, new THREE.Color(0xffc68a)));
      lf.addElement(new LensflareElement(TEX.brilho, 140, 1.0, new THREE.Color(0x587aff)));
      this.solDisco.add(lf);
    } catch {}
    this.terra = new THREE.Mesh(new THREE.SphereGeometry(95, 96, 48), new THREE.ShaderMaterial({
      uniforms: { uSol: { value: new V3(1, 0, 0) }, uT: { value: 0 } },
      vertexShader: 'varying vec3 vN; varying vec3 vV; void main(){ vN = normalize(mat3(modelMatrix)*normal); vec4 w = modelMatrix*vec4(position,1.); vV = normalize(cameraPosition - w.xyz); gl_Position = projectionMatrix*viewMatrix*w; }',
      fragmentShader: `uniform vec3 uSol; uniform float uT; varying vec3 vN; varying vec3 vV;
        float h3(vec3 p){ p = fract(p*0.3183099+.1); p*=17.; return fract(p.x*p.y*p.z*(p.x+p.y+p.z)); }
        float n3(vec3 x){ vec3 i=floor(x), f=fract(x); f=f*f*(3.-2.*f);
          return mix(mix(mix(h3(i),h3(i+vec3(1,0,0)),f.x),mix(h3(i+vec3(0,1,0)),h3(i+vec3(1,1,0)),f.x),f.y),
                     mix(mix(h3(i+vec3(0,0,1)),h3(i+vec3(1,0,1)),f.x),mix(h3(i+vec3(0,1,1)),h3(i+vec3(1,1,1)),f.x),f.y),f.z); }
        float fb(vec3 p){ float a=.5,s=0.; for(int i=0;i<5;i++){ s+=a*n3(p); p*=2.1; a*=.5; } return s; }
        void main(){
          vec3 n = normalize(vN), s = normalize(uSol);
          float terra = smoothstep(.5,.54, fb(n*2.2+3.1));
          float deserto = smoothstep(.45,.7, fb(n*4.+7.)) * (1.-smoothstep(.25,.55,abs(n.y)));
          vec3 oceano = mix(vec3(.01,.05,.18), vec3(.02,.12,.3), fb(n*9.));
          vec3 solo = mix(mix(vec3(.1,.26,.08), vec3(.24,.32,.12), fb(n*12.)), vec3(.62,.5,.32), deserto);
          vec3 c = mix(oceano, solo, terra);
          c = mix(c, vec3(.95), smoothstep(.8,.88,abs(n.y)));
          vec3 pn = n + vec3(uT*.0015,0.,0.);
          float nuv = smoothstep(.5,.78, fb(pn*3.3)) * (.75 + .25*fb(pn*11.));
          float sombraNuv = smoothstep(.5,.78, fb(pn*3.3 + s*.02));
          c *= 1. - sombraNuv*.35*(1.-nuv);
          c = mix(c, vec3(1.), nuv*.9);
          float dl = dot(n, s);
          float luz = smoothstep(-.08, .25, dl);
          // brilho do Sol no oceano
          vec3 h = normalize(s + vV);
          float spec = pow(max(dot(n, h), 0.), 70.) * (1.-terra) * (1.-nuv) * 1.4;
          float aro = pow(1.-max(dot(n, vV),0.), 2.6);
          vec3 cor = c*luz*1.3 + vec3(1.,.95,.85)*spec*luz + vec3(.3,.55,1.)*aro*(.12+luz*1.1);
          // luzes das cidades no lado noturno
          float cidades = terra*(1.-deserto*.6)*(1.-nuv)*step(fb(n*55.),.36)*smoothstep(.12,-.05,dl);
          cor += vec3(1.,.72,.38)*cidades*.55;
          gl_FragColor = vec4(cor,1.);
        }`,
    }));
    this.scene.add(this.terra);
  }

  // ---------------- terreno ----------------
  iniciarTerreno() {
    const m = this.matTerreno = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.97, metalness: 0 });
    // estradas: textura com o tráfego dos robôs (cada texel = 4 m)
    const dados = new Uint8Array(EST_N * EST_N);
    const tex = new THREE.DataTexture(dados, EST_N, EST_N, THREE.RedFormat, THREE.UnsignedByteType);
    tex.magFilter = THREE.LinearFilter; tex.minFilter = THREE.LinearFilter; tex.needsUpdate = true;
    this.estr = { dados, tex, oi: 0, oj: 0, sujo: false, env: 0, mapa: new Map(), u: { uEstr: { value: tex }, uEstrO: { value: new THREE.Vector2(-EST_N * TRAF / 2, -EST_N * TRAF / 2) }, uEstrTam: { value: EST_N * TRAF }, uEstrForca: { value: 1 } } };
    this.estr.oi = -EST_N / 2; this.estr.oj = -EST_N / 2;
    m.onBeforeCompile = (sh) => {
      Object.assign(sh.uniforms, this.estr.u);
      sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vMundo; varying vec3 vNM;')
        .replace('#include <worldpos_vertex>', '#include <worldpos_vertex>\nvMundo = (modelMatrix*vec4(transformed,1.)).xyz; vNM = normalize(mat3(modelMatrix)*objectNormal);');
      sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vMundo; varying vec3 vNM;\nuniform sampler2D uEstr, uMarcas; uniform vec2 uEstrO, uMarcasO; uniform float uEstrTam, uEstrForca, uMarcasTam, uMarcasTx;\n' + GLSL_RUIDO)
        .replace('#include <color_fragment>', `#include <color_fragment>
          float distC = length(vMundo - cameraPosition);
          float var = fbm(vMundo.xz*0.045)*0.35 + fbm(vMundo.xz*0.6)*0.18;
          diffuseColor.rgb *= 0.78 + var;
          // de perto: grão do regolito e manchinhas de material mais claro/escuro
          float perto = 1. - smoothstep(6., 60., distC);
          if (perto > 0.) diffuseColor.rgb *= 1. + ((vnoise(vMundo.xz*7.3) - .5)*.16 + (vnoise(vMundo.xz*31.) - .5)*.12 + (smoothstep(.72, .9, vnoise(vMundo.xz*2.3 + 7.)) - .3)*.08) * perto;
          vec2 uvE = (vMundo.xz - uEstrO) / uEstrTam;
          float gEstr = (uvE.x > 0. && uvE.y > 0. && uvE.x < 1. && uvE.y < 1.) ? smoothstep(0.02, 0.5, texture2D(uEstr, uvE).r) * uEstrForca : 0.;
          // regolito pisado: mais escuro e liso (como as trilhas da Apollo)
          diffuseColor.rgb *= 1. - gEstr * (0.2 + 0.05 * vnoise(vMundo.xz * 3.1));
          // marcas de pneu: regolito revirado fica mais escuro
          vec2 uvM = (vMundo.xz - uMarcasO) / uMarcasTam;
          float bordaM = smoothstep(0., .05, min(min(uvM.x, uvM.y), min(1. - uvM.x, 1. - uvM.y)));
          vec4 marca = bordaM > 0. ? texture2D(uMarcas, uvM) * bordaM : vec4(0.);
          diffuseColor.rgb *= 1. - marca.g * .16 - marca.r * .08;`)
        .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
          {
            float fade = (1. - smoothstep(25., 160., distC)) * (1. - 0.8 * gEstr) * (1. - 0.7 * marca.g);
            vec3 nW = normalize(vNM);
            if (fade > 0.01) {
              float e = 0.12;
              float h0 = relevoFino(vMundo.xz);
              float hx = relevoFino(vMundo.xz + vec2(e, 0.));
              float hz = relevoFino(vMundo.xz + vec2(0., e));
              nW = normalize(nW + vec3(-(hx-h0)/e, 0., -(hz-h0)/e) * 0.9 * fade);
              // pedregulhos de poucos centímetros (só bem de perto)
              float pp = (1. - smoothstep(4., 30., distC)) * (1. - 0.8 * marca.g);
              if (pp > 0.01) {
                float e2 = 0.03, q0 = fbm(vMundo.xz*6.5), qx = fbm((vMundo.xz + vec2(e2, 0.))*6.5), qz = fbm((vMundo.xz + vec2(0., e2))*6.5);
                nW = normalize(nW + vec3(-(qx-q0)/e2, 0., -(qz-q0)/e2) * 0.035 * pp);
              }
            } else {
              float e = 2.;
              float h0 = fbm(vMundo.xz*0.12);
              nW = normalize(nW + vec3(-(fbm((vMundo.xz+vec2(e,0.))*0.12)-h0), 0., -(fbm((vMundo.xz+vec2(0.,e))*0.12)-h0)) * 1.2);
            }
            // sulco das rodas: o relevo vem da própria textura das marcas (luz rasante mostra as garras)
            float fm = bordaM * (1. - smoothstep(35., 110., distC));
            if (fm > 0.01 && marca.g > 0.) {
              float tx = uMarcasTx;
              float mL = texture2D(uMarcas, uvM - vec2(tx, 0.)).r, mR = texture2D(uMarcas, uvM + vec2(tx, 0.)).r;
              float mD = texture2D(uMarcas, uvM - vec2(0., tx)).r, mU = texture2D(uMarcas, uvM + vec2(0., tx)).r;
              vec2 gr = vec2(mR - mL, mU - mD) / (2. * tx * uMarcasTam);
              nW = normalize(nW + vec3(gr.x, 0., gr.y) * 0.05 * fm);
            }
            normal = normalize((viewMatrix*vec4(nW,0.)).xyz);
          }`);
    };
    this.matPedra = new THREE.MeshStandardMaterial({ color: 0x7a756e, roughness: 0.94, metalness: 0 });
    this.matDep = {};
    for (const [k, d] of Object.entries(DEPOSITOS)) {
      this.matDep[k] = new THREE.MeshStandardMaterial({ color: d.cor, roughness: 1 - d.brilho * 0.7, metalness: d.brilho * 0.75, emissive: k === 'gelo' ? 0x2a4766 : 0x000000, emissiveIntensity: 0.25 });
    }
    // horizonte distante (malha grossa, embaixo dos pedaços detalhados)
    this.horizonte = null;
    this.centroHorizonte = null;
  }

  lodDe(d) { const l0 = this.qualidade === 'baixa' ? 1 : 2; return d <= l0 ? 0 : d <= 4 ? 1 : 2; }

  atualizarTerreno(foco) {
    const ci = Math.floor(foco.x / CH), cj = Math.floor(foco.z / CH);
    const RAIO = this.modo === 'mapa' ? 7 : 6;
    const quer = new Map();
    for (let di = -RAIO; di <= RAIO; di++) for (let dj = -RAIO; dj <= RAIO; dj++) {
      const d = Math.max(Math.abs(di), Math.abs(dj));
      quer.set((ci + di) + ',' + (cj + dj), { i: ci + di, j: cj + dj, lod: this.lodDe(d), d });
    }
    for (const [k, c] of this.chunks) {
      const q = quer.get(k);
      if (!q) { this.removerChunk(k); continue; }
      if (q.lod !== c.lod && !c.trocando) { c.trocando = true; this.fila.push(q); }
    }
    for (const [k, q] of quer) if (!this.chunks.has(k) && !this.fila.some((f) => f.i === q.i && f.j === q.j)) this.fila.push(q);
    this.fila.sort((a, b) => a.d - b.d);
    const t0 = performance.now();
    while (this.fila.length && performance.now() - t0 < (this.primeiroQuadro ? 400 : 7)) {
      const q = this.fila.shift();
      const k = q.i + ',' + q.j;
      const atual = quer.get(k); if (!atual) continue;
      const velho = this.chunks.get(k);
      if (velho && velho.lod === atual.lod) { velho.trocando = false; continue; }
      const novo = this.construirChunk(q.i, q.j, atual.lod);
      if (velho) this.removerChunk(k);
      this.chunks.set(k, novo);
    }
    this.primeiroQuadro = false;
    // horizonte
    const hx = Math.round(foco.x / 600) * 600, hz = Math.round(foco.z / 600) * 600;
    if (!this.centroHorizonte || this.centroHorizonte[0] !== hx || this.centroHorizonte[1] !== hz) { this.centroHorizonte = [hx, hz]; this.construirHorizonte(hx, hz); }
  }

  construirChunk(i, j, lod) {
    const n = [48, 16, 4][lod];
    const s = CH / n, x0 = i * CH, z0 = j * CH;
    const M = this.mundo;
    const W = n + 3;
    const H = new Float32Array(W * W);
    for (let b = 0; b < W; b++) for (let a = 0; a < W; a++) H[b * W + a] = M.alt(x0 + (a - 1) * s, z0 + (b - 1) * s);
    const nv = (n + 1) * (n + 1), nb = 4 * n;
    const pos = new Float32Array((nv + nb) * 3), nor = new Float32Array((nv + nb) * 3), col = new Float32Array((nv + nb) * 3);
    const idx = [];
    const v = (a, b) => b * (n + 1) + a;
    // crateras jovens têm borda clara e raios de material fresco espalhados em volta
    const jovens = M.craterasPerto(x0 + CH / 2, z0 + CH / 2, CH * 0.75).filter((c) => (c.nova || c.idade > 0.9) && Math.hypot(c.x - x0 - CH / 2, c.z - z0 - CH / 2) < CH * 0.75 + c.r * 4.5);
    for (let b = 0; b <= n; b++) for (let a = 0; a <= n; a++) {
      const k = v(a, b), x = x0 + a * s, z = z0 + b * s, h = H[(b + 1) * W + (a + 1)];
      pos[k * 3] = x; pos[k * 3 + 1] = h; pos[k * 3 + 2] = z;
      const dx = H[(b + 1) * W + (a + 2)] - H[(b + 1) * W + a], dz = H[(b + 2) * W + (a + 1)] - H[b * W + (a + 1)];
      const nx = -dx, ny = 2 * s, nz = -dz, l = Math.hypot(nx, ny, nz);
      nor[k * 3] = nx / l; nor[k * 3 + 1] = ny / l; nor[k * 3 + 2] = nz / l;
      // cor do chão: mares escuros, terras altas claras, encostas íngremes mais claras (material fresco)
      const mare = smoothstep(-0.1, 0.45, M.mare(x, z));
      const incl = 1 - ny / l;
      let c = lerp(0.6, 0.36, mare) + Math.min(0.18, incl * 0.9);
      c *= 0.92 + 0.08 * Math.sin(x * 0.013 + z * 0.021) * Math.cos(z * 0.017 - x * 0.007);
      for (const cr of jovens) {
        const dx = x - cr.x, dz = z - cr.z, t = Math.hypot(dx, dz) / cr.r;
        if (t > 4.5) continue;
        const peso = cr.nova ? 1.3 : (cr.idade - 0.9) * 10, ang = Math.atan2(dz, dx);
        if (t < 1.15) c += 0.07 * peso * (0.5 + 0.5 * t);
        else { const raio = Math.pow(Math.abs(Math.sin(ang * 5 + cr.x * 0.1)) * Math.abs(Math.cos(ang * 8 + cr.z * 0.07)), 3); c += (raio * 0.2 + 0.05) * peso * (1 - (t - 1.15) / 3.35); }
      }
      col[k * 3] = c * 1.0; col[k * 3 + 1] = c * 0.975; col[k * 3 + 2] = c * 0.94;
    }
    for (let b = 0; b < n; b++) for (let a = 0; a < n; a++) idx.push(v(a, b), v(a, b + 1), v(a + 1, b), v(a, b + 1), v(a + 1, b + 1), v(a + 1, b));
    // saias nas bordas (escondem frestas entre pedaços de detalhe diferente)
    let q = nv;
    const borda = [];
    for (let a = 0; a < n; a++) borda.push(v(a, 0)); for (let b = 0; b < n; b++) borda.push(v(n, b));
    for (let a = n; a > 0; a--) borda.push(v(a, n)); for (let b = n; b > 0; b--) borda.push(v(0, b));
    const saia = [];
    for (const k of borda) { pos.set([pos[k * 3], pos[k * 3 + 1] - 3 - s * 0.2, pos[k * 3 + 2]], q * 3); nor.set(nor.subarray(k * 3, k * 3 + 3), q * 3); col.set(col.subarray(k * 3, k * 3 + 3), q * 3); saia.push(q++); }
    for (let e = 0; e < borda.length; e++) { const a = borda[e], b = borda[(e + 1) % borda.length], a2 = saia[e], b2 = saia[(e + 1) % borda.length]; idx.push(a, a2, b, b, a2, b2, a, b, a2, b, b2, a2); }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3)); geo.setAttribute('normal', new THREE.BufferAttribute(nor, 3)); geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
    geo.setIndex(idx);
    geo.computeBoundingSphere();
    const mesh = new THREE.Mesh(geo, this.matTerreno);
    mesh.receiveShadow = true; mesh.castShadow = lod === 0;
    this.scene.add(mesh);
    const c = { mesh, lod, i, j, extras: [] };
    if (lod === 0) this.enfeitarChunk(c, x0, z0);
    return c;
  }

  enfeitarChunk(c, x0, z0) {
    const M = this.mundo;
    this.colocarPedras(c);
    // afloramentos dos depósitos deste pedaço
    for (const d of M.depositosPerto(x0 + CH / 2, z0 + CH / 2, CH * 0.75)) {
      if (d.x < x0 || d.z < z0 || d.x >= x0 + CH || d.z >= z0 + CH) continue;
      const g = this.afloramento(d);
      this.scene.add(g); c.extras.push(g);
    }
  }

  afloramento(d) {
    const M = this.mundo, g = new THREE.Group();
    g.userData.dep = d;
    const st = this.deps.get(d.id);
    const frac = st ? Math.max(0.15, Math.sqrt(Math.max(0, st.rest) / d.qtd)) : 1;
    const r = (k) => { const x = Math.sin(k * 127.1 + d.x * 0.37) * 43758.5453; return x - Math.floor(x); };
    const n = d.tipo === 'gelo' ? 22 : 12;
    for (let k = 0; k < n; k++) {
      const a = r(k) * 6.283, dd = Math.pow(r(k + 50), 0.7) * (d.tipo === 'gelo' ? 7 : 3.2);
      const x = d.x + Math.cos(a) * dd, z = d.z + Math.sin(a) * dd;
      const tam = (0.25 + r(k + 90) * 0.7) * frac * (d.tipo === 'gelo' ? 0.8 : 1);
      const geo = d.tipo === 'gelo' ? new THREE.OctahedronGeometry(1, 0) : geoPedra(k % 4);
      const m = new THREE.Mesh(geo, this.matDep[d.tipo]);
      m.position.set(x, M.alt(x, z) + (d.tipo === 'gelo' ? tam * 0.3 : -tam * 0.1), z);
      m.rotation.set(r(k + 3) * 0.6, r(k + 4) * 6, r(k + 5) * 0.6);
      m.scale.set(tam, tam * (d.tipo === 'gelo' ? 1.6 : 0.7), tam);
      m.castShadow = true; m.receiveShadow = true;
      g.add(m);
    }
    // mancha de cor no chão
    const mancha = new THREE.Mesh(new THREE.CircleGeometry(d.tipo === 'gelo' ? 9 : 4.5, 24), new THREE.MeshStandardMaterial({ color: DEPOSITOS[d.tipo].cor, roughness: 1, transparent: true, opacity: 0.35 * frac, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2 }));
    mancha.rotation.x = -Math.PI / 2; mancha.position.set(d.x, M.alt(d.x, d.z) + 0.08, d.z);
    g.add(mancha);
    return g;
  }

  // quando um depósito diminui, redesenha o afloramento
  atualizarDeposito(id, st) {
    const ant = this.deps.get(id);
    this.deps.set(id, st);
    if (ant && Math.abs((ant.rest || 0) - st.rest) < 25 && ant.desc === st.desc) return;
    for (const c of this.chunks.values()) {
      const k = c.extras.findIndex((e) => e.userData?.dep?.id === id);
      if (k < 0) continue;
      const velho = c.extras[k];
      this.scene.remove(velho); velho.traverse((m) => { if (m.isMesh && m.geometry.type === 'CircleGeometry') { m.geometry.dispose(); m.material.dispose(); } });
      const novo = this.afloramento(velho.userData.dep);
      this.scene.add(novo); c.extras[k] = novo;
    }
  }

  // ---------------- estradas (tráfego dos robôs) ----------------
  carregarTrafego(b64) {
    const bin = atob(b64), b = new DataView(Uint8Array.from(bin, (c) => c.charCodeAt(0)).buffer);
    for (let o = 0; o + 5 <= b.byteLength; o += 5) this.setTrafego(b.getInt16(o, true), b.getInt16(o + 2, true), b.getUint8(o + 4), true);
    this.estr.sujo = true;
    for (const k of this.chunks.keys()) this.pedrasSujas.add(k);
  }
  setTrafego(i, j, v, carga = false) {
    const E_ = this.estr;
    E_.mapa.set(chaveT(i, j), v);
    const a = i - E_.oi, b = j - E_.oj;
    if (a >= 0 && b >= 0 && a < EST_N && b < EST_N) { E_.dados[b * EST_N + a] = Math.min(255, v * 4); E_.sujo = true; }
    if (!carga && v === ESTRADA_LIMPA) this.pedrasSujas.add(Math.floor(i * TRAF / CH) + ',' + Math.floor(j * TRAF / CH));
  }
  trafego(i, j) { return this.estr.mapa.get(chaveT(i, j)) || 0; }
  // a janela de 4 km da textura acompanha a câmera
  atualizarEstradas(foco) {
    const E_ = this.estr;
    const ci = Math.floor(foco.x / TRAF) - EST_N / 2, cj = Math.floor(foco.z / TRAF) - EST_N / 2;
    if (Math.abs(ci - E_.oi) > EST_N / 4 || Math.abs(cj - E_.oj) > EST_N / 4) {
      E_.oi = ci; E_.oj = cj; E_.dados.fill(0);
      for (const [k, v] of E_.mapa) { const a = Math.floor(k / 65536) - 32768 - ci, b = (k % 65536) - 32768 - cj; if (a >= 0 && b >= 0 && a < EST_N && b < EST_N) E_.dados[b * EST_N + a] = Math.min(255, v * 4); }
      E_.u.uEstrO.value.set(ci * TRAF, cj * TRAF);
      E_.sujo = true; E_.env = 0;
    }
    const agora = performance.now();
    if (E_.sujo && agora - E_.env > 1500) { E_.sujo = false; E_.env = agora; E_.tex.needsUpdate = true; }
  }
  // pedras embaixo das construções e no meio das estradas somem (os robôs limparam)
  pedraEscondida(p) {
    const perto = [];
    for (const o of this.est.values()) { const e = o.dados; if (Math.abs(e.x - p.x) < 22 && Math.abs(e.z - p.z) < 22) perto.push(e); }
    return pedraCoberta(p, perto, (e) => ESTRUTURAS[e.tipo]?.r || 4, (i, j) => this.trafego(i, j));
  }
  colocarPedras(c) {
    for (const im of c.pedrasIM || []) { this.scene.remove(im); im.dispose(); c.extras.splice(c.extras.indexOf(im), 1); }
    c.pedrasIM = [];
    const M = this.mundo, x0 = c.i * CH, z0 = c.j * CH;
    const porForma = [[], [], [], []];
    for (const p of M.pedrasDoPedaco(c.i, c.j)) if (!this.pedraEscondida(p)) porForma[p.forma].push(p);
    const cor = new THREE.Color();
    porForma.forEach((l, f) => {
      if (!l.length) return;
      const im = new THREE.InstancedMesh(geoPedra(f), this.matPedra, l.length);
      l.forEach((p, k) => {
        const y = M.alt(p.x, p.z);
        tmpM.compose(tmpV.set(p.x, y - p.tam * 0.18, p.z), tmpQ.setFromEuler(new THREE.Euler(0, p.rot, 0)), tmpV2.set(p.tam, p.tam * p.achat, p.tam * (0.8 + (k % 5) * 0.08)));
        im.setMatrixAt(k, tmpM);
        // cor de cada pedra: mais escura nos mares, mais clara nas terras altas, com variação
        const mare = smoothstep(-0.1, 0.45, M.mare(p.x, p.z)), v = (1.08 - mare * 0.28) * (0.84 + ((p.rot * 97.3) % 1) * 0.3);
        im.setColorAt(k, cor.setRGB(v, v * (0.97 + ((p.tam * 53.1) % 1) * 0.04), v * 0.94));
      });
      im.castShadow = true; im.receiveShadow = true;
      im.computeBoundingSphere();
      this.scene.add(im); c.extras.push(im); c.pedrasIM.push(im);
    });
  }
  // cascalho: pedrinhas de 4 a 30 cm espalhadas só perto da câmera (enfeite, os robôs passam por cima)
  iniciarCascalho() {
    if (this.qualidade === 'baixa') return;
    const g = new THREE.IcosahedronGeometry(1, 0), p = g.attributes.position, v = new V3();
    for (let i = 0; i < p.count; i++) { v.fromBufferAttribute(p, i); v.multiplyScalar(0.8 + 0.4 * Math.abs(Math.sin(v.x * 7.1 + v.y * 3.3 + v.z * 5.7))); if (v.y < -0.2) v.y = -0.2; p.setXYZ(i, v.x, v.y, v.z); }
    g.computeVertexNormals();
    const N = this.qualidade === 'alta' ? 4200 : 2800;
    const im = new THREE.InstancedMesh(g, this.matPedra, N);
    im.castShadow = true; im.receiveShadow = true; im.frustumCulled = false; im.count = 0;
    im.setColorAt(0, new THREE.Color());
    this.scene.add(im);
    this.cascalho = { im, N, ci: null, cj: null, sujo: false };
  }
  atualizarCascalho(foco) {
    const C = this.cascalho; if (!C) return;
    const longe = this.modo === 'mapa' || this.modo === 'aereo';
    C.im.visible = !longe; if (longe) return;
    const ci = Math.round(foco.x / 6), cj = Math.round(foco.z / 6);
    if (ci === C.ci && cj === C.cj && !C.sujo) return;
    C.ci = ci; C.cj = cj; C.sujo = false;
    const M = this.mundo, R = 42, CEL = 4, h = (a) => { const x = Math.sin(a) * 43758.5453; return x - Math.floor(x); };
    const cor = new THREE.Color(), eul = new THREE.Euler(), dens = C.N / (Math.PI * R * R / (CEL * CEL));
    let n = 0;
    const i0 = Math.floor((foco.x - R) / CEL), i1 = Math.floor((foco.x + R) / CEL), j0 = Math.floor((foco.z - R) / CEL), j1 = Math.floor((foco.z + R) / CEL);
    for (let i = i0; i <= i1 && n < C.N; i++) for (let j = j0; j <= j1 && n < C.N; j++) {
      const cx = (i + 0.5) * CEL - foco.x, cz = (j + 0.5) * CEL - foco.z;
      if (cx * cx + cz * cz > R * R) continue;
      const s = i * 127.1 + j * 311.7, q = Math.floor(h(s) * dens * 2 * (0.4 + 1.2 * h(s + 9.1)));
      for (let k = 0; k < q && n < C.N; k++) {
        const x = (i + h(s + k * 3.1 + 1)) * CEL, z = (j + h(s + k * 5.7 + 2)) * CEL;
        const tam = 0.04 + Math.pow(h(s + k * 7.3 + 3), 4) * 0.28;
        if (this.trafego(Math.floor(x / TRAF), Math.floor(z / TRAF)) >= 10 || this.pedraEscondida({ x, z, tam })) continue;
        tmpM.compose(tmpV.set(x, M.alt(x, z) - tam * 0.15, z), tmpQ.setFromEuler(eul.set(h(s + k) * 0.5, h(s + k * 1.3) * 6.3, 0)), tmpV2.set(tam, tam * (0.45 + 0.4 * h(s + k * 2.9)), tam * (0.7 + 0.5 * h(s + k * 4.1))));
        C.im.setMatrixAt(n, tmpM);
        const mare = smoothstep(-0.1, 0.45, M.mare(x, z)), b = (1.05 - mare * 0.28) * (0.78 + h(s + k * 6.7) * 0.36);
        C.im.setColorAt(n, cor.setRGB(b, b * 0.975, b * 0.94));
        n++;
      }
    }
    C.im.count = n;
    C.im.instanceMatrix.needsUpdate = true; C.im.instanceColor.needsUpdate = true;
  }
  // impacto de meteorito: o relevo muda, então os pedaços em volta são refeitos
  adicionarImpacto(im, animar) {
    const reg = this.mundo.adicionarImpacto(im);
    if (!reg) return;
    const refazer = () => { for (const [i, j] of this.mundo.pedacosDoImpacto(im.x, im.z, im.r)) this.removerChunk(i + ',' + j); this.centroHorizonte = null; };
    if (animar) { this.fx({ tipo: 'impacto', x: im.x, z: im.z, r: im.r }); setTimeout(refazer, 650); } else refazer();
  }

  removerChunk(k) {
    const c = this.chunks.get(k); if (!c) return;
    this.scene.remove(c.mesh); c.mesh.geometry.dispose();
    for (const e of c.extras) { this.scene.remove(e); if (e.isInstancedMesh) e.dispose(); else e.traverse((m) => { if (m.isMesh && m.geometry.type === 'CircleGeometry') { m.geometry.dispose(); m.material.dispose(); } }); }
    this.chunks.delete(k);
  }

  construirHorizonte(cx, cz) {
    const n = 90, lado = 9000, s = lado / n, M = this.mundo;
    const geo = new THREE.PlaneGeometry(lado, lado, n, n); geo.rotateX(-Math.PI / 2);
    const p = geo.attributes.position, col = new Float32Array(p.count * 3);
    for (let i = 0; i < p.count; i++) {
      const x = p.getX(i) + cx, z = p.getZ(i) + cz;
      const d = Math.hypot(x - cx, z - cz);
      // a Lua é pequena: o chão vai caindo com a curvatura (horizonte a ~2,5 km)
      const curva = d * d / (2 * 1737400);
      p.setXYZ(i, x, M.alt(x, z) - 6 - curva * 25, z);
      const c = lerp(0.56, 0.36, smoothstep(-0.1, 0.45, M.mare(x, z)));
      col.set([c, c * 0.975, c * 0.94], i * 3);
    }
    geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
    geo.computeVertexNormals();
    if (this.horizonte) { this.scene.remove(this.horizonte); this.horizonte.geometry.dispose(); }
    this.horizonte = new THREE.Mesh(geo, this.matTerreno);
    this.horizonte.receiveShadow = false;
    this.scene.add(this.horizonte);
  }

  // ---------------- partículas (poeira e faíscas, com gravidade lunar) ----------------
  iniciarParticulas() {
    const criar = (n, aditivo) => {
      const geo = new THREE.BufferGeometry();
      const pos = new Float32Array(n * 3), cor = new Float32Array(n * 4), tam = new Float32Array(n);
      geo.setAttribute('position', new THREE.BufferAttribute(pos, 3).setUsage(THREE.DynamicDrawUsage));
      geo.setAttribute('cor', new THREE.BufferAttribute(cor, 4).setUsage(THREE.DynamicDrawUsage));
      geo.setAttribute('tam', new THREE.BufferAttribute(tam, 1).setUsage(THREE.DynamicDrawUsage));
      const mat = new THREE.ShaderMaterial({
        uniforms: { uMapa: { value: TEX.brilho }, uEsc: { value: 400 } },
        vertexShader: 'attribute vec4 cor; attribute float tam; varying vec4 vC; uniform float uEsc; void main(){ vC = cor; vec4 p = modelViewMatrix*vec4(position,1.); gl_Position = projectionMatrix*p; gl_PointSize = tam*uEsc/max(.1,-p.z); }',
        fragmentShader: aditivo
          ? 'uniform sampler2D uMapa; varying vec4 vC; void main(){ vec4 t = texture2D(uMapa, gl_PointCoord); gl_FragColor = vec4(vC.rgb*t.a*vC.a*2., 1.); }'
          : 'varying vec4 vC; void main(){ float d = length(gl_PointCoord-.5); if (d>.5) discard; gl_FragColor = vec4(vC.rgb, vC.a*smoothstep(.5,.2,d)); }',
        transparent: true, depthWrite: false, blending: aditivo ? THREE.AdditiveBlending : THREE.NormalBlending,
      });
      const pts = new THREE.Points(geo, mat); pts.frustumCulled = false;
      this.scene.add(pts);
      return { pts, n, vel: new Float32Array(n * 3), vida: new Float32Array(n), vidaMax: new Float32Array(n), base: new Float32Array(n * 4), tam0: new Float32Array(n), prox: 0, chao: new Uint8Array(n) };
    };
    this.poeira = criar(2500, false);
    this.faiscas = criar(1500, true);
  }
  emitir(sis, x, y, z, vx, vy, vz, vida, cor, tam, bateNoChao = true) {
    if (!Number.isFinite(x + y + z + vx + vy + vz)) { if (!this.avisouNaN) { this.avisouNaN = 1; console.warn('partícula inválida', new Error().stack); } return; }
    const i = sis.prox; sis.prox = (sis.prox + 1) % sis.n;
    const p = sis.pts.geometry.attributes.position.array;
    p[i * 3] = x; p[i * 3 + 1] = y; p[i * 3 + 2] = z;
    sis.vel[i * 3] = vx; sis.vel[i * 3 + 1] = vy; sis.vel[i * 3 + 2] = vz;
    sis.vida[i] = vida; sis.vidaMax[i] = vida; sis.base.set(cor, i * 4); sis.tam0[i] = tam; sis.chao[i] = bateNoChao ? 1 : 0;
  }
  poeiraEm(x, y, z, n, forca = 1.2, cor = [0.55, 0.53, 0.5, 0.9]) {
    for (let k = 0; k < n; k++) {
      const a = Math.random() * 6.283, v = forca * (0.3 + Math.random());
      this.emitir(this.poeira, x, y, z, Math.cos(a) * v * 0.7, v * (0.6 + Math.random()), Math.sin(a) * v * 0.7, 1.5 + Math.random() * 1.5, cor, 0.05 + Math.random() * 0.08);
    }
  }
  faiscasEm(x, y, z, n, cor = [0.7, 0.85, 1, 1], forca = 2) {
    for (let k = 0; k < n; k++) {
      const a = Math.random() * 6.283, b = Math.random() * 3, v = forca * (0.3 + Math.random());
      this.emitir(this.faiscas, x, y, z, Math.cos(a) * v, v * (b - 0.8), Math.sin(a) * v, 0.3 + Math.random() * 0.6, cor, 0.04 + Math.random() * 0.05);
    }
  }
  atualizarParticulas(dt) {
    for (const sis of [this.poeira, this.faiscas]) {
      const g = sis.pts.geometry, p = g.attributes.position.array, cor = g.attributes.cor.array, tam = g.attributes.tam.array;
      for (let i = 0; i < sis.n; i++) {
        if (sis.vida[i] <= 0) { if (cor[i * 4 + 3] !== 0) { cor[i * 4 + 3] = 0; tam[i] = 0; } continue; }
        sis.vida[i] -= dt;
        sis.vel[i * 3 + 1] -= 1.62 * dt; // gravidade da Lua: a poeira faz parábolas perfeitas, sem ar para frear
        p[i * 3] += sis.vel[i * 3] * dt; p[i * 3 + 1] += sis.vel[i * 3 + 1] * dt; p[i * 3 + 2] += sis.vel[i * 3 + 2] * dt;
        if (sis.chao[i] && sis.vel[i * 3 + 1] < 0) {
          const h = this.mundo.alt(p[i * 3], p[i * 3 + 2]);
          if (p[i * 3 + 1] < h) { p[i * 3 + 1] = h; sis.vel[i * 3] = sis.vel[i * 3 + 1] = sis.vel[i * 3 + 2] = 0; sis.vida[i] = Math.min(sis.vida[i], 0.4); }
        }
        const f = sis.vida[i] / sis.vidaMax[i];
        cor[i * 4] = sis.base[i * 4]; cor[i * 4 + 1] = sis.base[i * 4 + 1]; cor[i * 4 + 2] = sis.base[i * 4 + 2]; cor[i * 4 + 3] = sis.base[i * 4 + 3] * Math.min(1, f * 3);
        tam[i] = sis.tam0[i];
      }
      g.attributes.position.needsUpdate = g.attributes.cor.needsUpdate = g.attributes.tam.needsUpdate = true;
      sis.pts.material.uniforms.uEsc.value = this.renderer.domElement.height * 0.9;
    }
  }

  // ---------------- marcas de pneu ----------------
  // Pintadas numa textura (janela que acompanha a câmera) que o próprio chão lê: sulco com garras do pneu
  // (vira relevo na luz rasante) e regolito revirado mais escuro. Na Lua nada apaga: o servidor guarda o
  // caminho recente de cada robô e o site repinta tudo quando a janela anda.
  iniciarTrilhas() {
    const baixa = this.qualidade === 'baixa';
    const N = baixa ? 1024 : 2048, TX = baixa ? 0.2 : 0.1;          // 205 m (ou 205 m em baixa, com menos detalhe)
    const rt = new THREE.WebGLRenderTarget(N, N, { depthBuffer: false, stencilBuffer: false, generateMipmaps: false, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter });
    const MAXB = 6000;
    const geo = new THREE.BufferGeometry();
    const idx = new Uint32Array(MAXB * 6);
    for (let i = 0; i < MAXB; i++) idx.set([i * 4, i * 4 + 1, i * 4 + 2, i * 4 + 1, i * 4 + 3, i * 4 + 2], i * 6);
    geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(MAXB * 4 * 3), 3).setUsage(THREE.DynamicDrawUsage));
    geo.setAttribute('aT', new THREE.BufferAttribute(new Float32Array(MAXB * 4 * 4), 4).setUsage(THREE.DynamicDrawUsage));
    geo.setIndex(new THREE.BufferAttribute(idx, 1));
    const uO = new THREE.Vector2();
    const mat = new THREE.ShaderMaterial({
      uniforms: { uO: { value: uO }, uTam: { value: N * TX } },
      vertexShader: /* glsl */`attribute vec4 aT; uniform vec2 uO; uniform float uTam; varying vec4 vT;
        void main(){ vT = aT; vec2 p = (position.xz - uO) / uTam; gl_Position = vec4(p * 2. - 1., 0., 1.); }`,
      // vT.x: metros de lado a lado (0 = meio do robô) · vT.y: metros andados · vT.z: meia bitola · vT.w: largura da roda
      fragmentShader: /* glsl */`varying vec4 vT;
        void main(){
          float d = abs(abs(vT.x) - vT.z), w = d / (vT.w * .5);
          if (w > 1.7) discard;
          float sulco = w < 1. ? pow(1. - w * w, .35) : 0.;
          float g = fract(vT.y / .3 + d * 1.6);                              // garras em chevron a cada 30 cm
          sulco *= .55 + .45 * smoothstep(.3, .42, g) * (1. - smoothstep(.78, .9, g));
          float rev = 1. - smoothstep(.9, 1.7, w);                            // regolito revirado, um pouco mais largo que a roda
          gl_FragColor = vec4(sulco, rev, 0., 1.);
        }`,
      depthTest: false, depthWrite: false, blending: THREE.CustomBlending, blendEquation: THREE.MaxEquation, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor,
    });
    const mesh = new THREE.Mesh(geo, mat); mesh.frustumCulled = false;
    const cena = new THREE.Scene(); cena.add(mesh);
    const SEG = 80000;
    this.trilhas = { rt, N, TX, MAXB, geo, cena, cam: new THREE.Camera(), uO, ci: null, cj: null, segs: new Float32Array(SEG * 6), SEG, ns: 0, prox: 0, fila: [], refazer: false };
    Object.assign(this.estr.u, { uMarcas: { value: rt.texture }, uMarcasO: { value: uO }, uMarcasTam: { value: N * TX }, uMarcasTx: { value: 1 / N } });
  }
  // guarda o trecho (x0,z0)→(x1,z1) de um robô de escala sc que já tinha andado odo metros
  marcarTrilha(x0, z0, x1, z1, sc = 1, odo = 0) {
    const T = this.trilhas, i = T.prox;
    T.prox = (T.prox + 1) % T.SEG; T.ns = Math.min(T.SEG, T.ns + 1);
    T.segs.set([x0, z0, x1, z1, odo, sc], i * 6);
    if (!T.refazer) T.fila.push(i);
  }
  // caminhos recentes vindos do servidor: [Int32 id, Uint16 n, n × (Int16 x·4, Int16 z·4)]
  carregarRastros(b64) {
    const bin = atob(b64), b = new DataView(Uint8Array.from(bin, (c) => c.charCodeAt(0)).buffer);
    for (let o = 0; o + 6 <= b.byteLength;) {
      const id = b.getInt32(o, true), n = b.getUint16(o + 4, true); o += 6;
      const sc = this.robos.get(id)?.m?.escala || 1;
      let px = null, pz = null, odo = 0;
      for (let k = 0; k < n && o + 4 <= b.byteLength; k++, o += 4) {
        const x = b.getInt16(o, true) / 4, z = b.getInt16(o + 2, true) / 4;
        if (px != null) { const l = Math.hypot(x - px, z - pz); if (l < 6) this.marcarTrilha(px, pz, x, z, sc, odo); odo += l; }
        px = x; pz = z;
      }
    }
  }
  atualizarTrilhas(foco) {
    const T = this.trilhas, tam = T.N * T.TX;
    const ci = Math.round(foco.x / (tam / 8)), cj = Math.round(foco.z / (tam / 8));
    if (T.ci == null || Math.abs(ci - T.ci) > 1 || Math.abs(cj - T.cj) > 1) {   // a janela anda de 1/8 em 1/8 e repinta tudo
      T.ci = ci; T.cj = cj; T.uO.set(ci * tam / 8 - tam / 2, cj * tam / 8 - tam / 2);
      T.refazer = true; T.fila.length = 0;
    }
    if (!T.refazer && !T.fila.length) return;
    const R = this.renderer, cor = R.getClearColor(new THREE.Color()), alfa = R.getClearAlpha(), autoClear = R.autoClear;
    R.setRenderTarget(T.rt); R.autoClear = false;
    if (T.refazer) {
      R.setClearColor(0x000000, 0); R.clear(true, false, false);
      T.fila.length = 0;
      for (let k = 0; k < T.ns; k++) T.fila.push(k);
      T.refazer = false;
    }
    const x0 = T.uO.x - 3, z0 = T.uO.y - 3, x1 = T.uO.x + tam + 3, z1 = T.uO.y + tam + 3;
    const P = T.geo.attributes.position, A_ = T.geo.attributes.aT, p = P.array, a = A_.array, s = T.segs;
    let n = 0;
    const desenhar = () => { if (!n) return; T.geo.setDrawRange(0, n * 6); P.needsUpdate = A_.needsUpdate = true; P.clearUpdateRanges(); A_.clearUpdateRanges(); P.addUpdateRange(0, n * 12); A_.addUpdateRange(0, n * 16); R.render(T.cena, T.cam); n = 0; };
    for (const k of T.fila) {
      const o = k * 6, ax = s[o], az = s[o + 1], bx = s[o + 2], bz = s[o + 3], odo = s[o + 4], sc = s[o + 5];
      if (Math.max(ax, bx) < x0 || Math.min(ax, bx) > x1 || Math.max(az, bz) < z0 || Math.min(az, bz) > z1) continue;
      const dx = bx - ax, dz = bz - az, l = Math.hypot(dx, dz) || 1e-3, ux = dx / l, uz = dz / l;
      const H = 1.3 * sc, ext = 0.12, nx = -uz * H, nz = ux * H;
      const sx = ax - ux * ext, sz = az - uz * ext, ex = bx + ux * ext, ez = bz + uz * ext;
      p.set([sx + nx, 0, sz + nz, sx - nx, 0, sz - nz, ex + nx, 0, ez + nz, ex - nx, 0, ez - nz], n * 12);
      const bit = 0.98 * sc, rl = 0.3 * sc, o0 = odo - ext, o1 = odo + l + ext;
      a.set([H, o0, bit, rl, -H, o0, bit, rl, H, o1, bit, rl, -H, o1, bit, rl], n * 16);
      if (++n >= T.MAXB) desenhar();
    }
    desenhar();
    T.fila.length = 0;
    R.setRenderTarget(null); R.autoClear = autoClear; R.setClearColor(cor, alfa);
  }

  // ---------------- construções ----------------
  setEstrutura(e) {
    let o = this.est.get(e.id);
    const mudouFase = o && (o.dados.pronta !== e.pronta || (o.dados.prog === 0) !== (e.prog === 0));
    if (!o) { const rr = (ESTRUTURAS[e.tipo]?.r || 4) + 3; for (let i = Math.floor((e.x - rr) / CH); i <= Math.floor((e.x + rr) / CH); i++) for (let j = Math.floor((e.z - rr) / CH); j <= Math.floor((e.z + rr) / CH); j++) this.pedrasSujas.add(i + ',' + j); }
    if (!o || mudouFase) {
      if (o) this.removerEstrutura(o);
      o = { dados: e };
      this.est.set(e.id, o);
      this.montarEstrutura(o);
    }
    o.dados = e;
    if (!e.pronta) this.atualizarCorte(o);
  }
  removerEstrutura(o) { this.scene.remove(o.raiz); if (o.cabo) { this.scene.remove(o.cabo); o.cabo.geometry.dispose(); } if (o.robo) o.robo = null; }

  montarEstrutura(o) {
    const e = o.dados, M = this.mundo, info = ESTRUTURAS[e.tipo] || { r: 4 };
    const raiz = new THREE.Group();
    const y = M.alt(e.x, e.z);
    // altura mínima em volta (para a base não ficar flutuando)
    let ymin = y; for (let k = 0; k < 8; k++) { const a = k * Math.PI / 4; ymin = Math.min(ymin, M.alt(e.x + Math.cos(a) * info.r * 0.9, e.z + Math.sin(a) * info.r * 0.9)); }
    raiz.position.set(e.x, y, e.z);
    const modelo = criarEstrutura(e.tipo);
    modelo.grupo.rotation.y = e.ang;
    raiz.add(modelo.grupo);
    if (e.tipo !== 'painel' && e.tipo !== 'modulo') {
      const fund = new THREE.Mesh(new THREE.CylinderGeometry(info.r * 0.92, info.r * 0.98, (y - ymin) + 0.35, 28), MAT.impresso);
      fund.position.y = -((y - ymin) + 0.35) / 2 + 0.12; fund.receiveShadow = true; fund.castShadow = true;
      raiz.add(fund);
    }
    o.raiz = raiz; o.modelo = modelo; o.y = y;
    if (!e.pronta) {
      // obra: o modelo é "impresso" de baixo para cima; em cima fica o holograma do que vai ser construído
      o.plano = new THREE.Plane(new V3(0, -1, 0), y);
      o.planoH = new THREE.Plane(new V3(0, 1, 0), -y);
      modelo.grupo.traverse((m) => { if (m.isMesh || m.isSprite) { m.material = m.material.clone(); m.material.clippingPlanes = [o.plano]; m.material.clipShadows = true; } });
      if (e.prog <= 0) modelo.grupo.visible = false;
      const holo = criarEstrutura(e.tipo).grupo; holo.rotation.y = e.ang;
      const mh = new THREE.MeshBasicMaterial({ color: 0x58d6ff, wireframe: true, transparent: true, opacity: 0.14, depthWrite: false, clippingPlanes: [o.planoH] });
      holo.traverse((m) => { if (m.isMesh) { m.material = mh; m.castShadow = false; m.receiveShadow = false; } if (m.isSprite) m.visible = false; });
      raiz.add(holo); o.holo = holo;
      const anel = new THREE.Mesh(new THREE.RingGeometry(info.r * 0.95, info.r * 1.02, 48), new THREE.MeshBasicMaterial({ color: 0x7fe6ff, transparent: true, opacity: 0.8, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, depthWrite: false }));
      anel.rotation.x = -Math.PI / 2; raiz.add(anel); o.anel = anel;
      // estacas de sinalização nos cantos
      for (let k = 0; k < 4; k++) {
        const a = k * Math.PI / 2 + 0.785;
        const poste = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.04, 1.2, 6), MAT.perigo); poste.position.set(Math.cos(a) * (info.r + 0.8), 0.6, Math.sin(a) * (info.r + 0.8)); raiz.add(poste);
        const l = new THREE.Mesh(new THREE.SphereGeometry(0.07, 8, 6), MAT.luzAmarela); l.position.set(Math.cos(a) * (info.r + 0.8), 1.25, Math.sin(a) * (info.r + 0.8)); raiz.add(l);
      }
    } else {
      otimizar(modelo.grupo, modelo.anim);
      this.ligarCabo(o);
    }
    this.scene.add(raiz);
  }

  atualizarCorte(o) {
    const e = o.dados;
    const h = o.y + o.modelo.altura * e.prog + 0.02;
    o.plano.constant = h; o.planoH.constant = -h;
    o.modelo.grupo.visible = e.prog > 0.001;
    if (o.anel) o.anel.position.y = h - o.y;
  }

  // cabo de energia até a construção mais próxima
  ligarCabo(o) {
    const e = o.dados;
    if (e.tipo === 'modulo') return;
    let alvo = null, bd = 140;
    for (const x of this.est.values()) {
      if (x === o || !x.dados.pronta || x.dados.id > e.id) continue;
      const d = Math.hypot(x.dados.x - e.x, x.dados.z - e.z);
      if (d < bd) { bd = d; alvo = x; }
    }
    if (!alvo) return;
    const pts = [], n = Math.max(2, Math.ceil(bd / 2));
    const ri = (ESTRUTURAS[e.tipo]?.r || 3) * 0.8, rj = (ESTRUTURAS[alvo.dados.tipo]?.r || 3) * 0.8;
    const dx = (alvo.dados.x - e.x) / bd, dz = (alvo.dados.z - e.z) / bd;
    const ax = e.x + dx * ri, az = e.z + dz * ri, bx = alvo.dados.x - dx * rj, bz = alvo.dados.z - dz * rj;
    const L = Math.hypot(bx - ax, bz - az); if (L < 1) return;
    for (let k = 0; k <= n; k++) { const t = k / n, x = ax + (bx - ax) * t + Math.sin(t * 9 + e.id) * 0.25, z = az + (bz - az) * t + Math.cos(t * 7 + e.id) * 0.25; pts.push(new V3(x, this.mundo.alt(x, z) + 0.06, z)); }
    const geo = new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), n * 2, 0.045, 5, false);
    o.cabo = new THREE.Mesh(geo, MAT.escuro); o.cabo.receiveShadow = true;
    this.scene.add(o.cabo);
  }

  // ---------------- robôs ----------------
  setRobo(pub) {
    let r = this.robos.get(pub.id);
    if (!r) {
      const m = criarRobo(pub.tipo);
      otimizarRobo(m);
      r = { id: pub.id, pub, m, snaps: [], x: 0, z: 0, ang: 0, y: 0, rodaGiro: 0, trilha: null, t0: performance.now(), fase: Math.random() * 10, voo: 0, cabecaYaw: 0, cabecaPitch: 0 };
      if (m.monte) { m.monte.material = m.monte.material.clone(); }
      this.scene.add(m.grupo);
      this.robos.set(pub.id, r);
    }
    r.pub = pub;
    // cor do monte na caçamba = o que está carregando
    const ks = Object.entries(pub.carga || {}).sort((a, b) => b[1] - a[1]);
    if (r.m.monte && ks.length) {
      const k = ks[0][0];
      const cor = { regolito: 0x8b867f, ilmenita: 0x2b2a2c, anortosito: 0xd9d6cf, kreep: 0x7b5238, he3: 0x9a958e, metal: 0xb9bcc2, silicio: 0x4b5f8a, agua: 0x9fc4e6, vidro: 0x9fc4e6 }[k] || 0x8b867f;
      r.m.monte.material.color.setHex(cor);
      r.m.monte.material.metalness = k === 'metal' || k === 'ilmenita' ? 0.7 : 0;
      r.m.monte.material.roughness = k === 'metal' ? 0.35 : 0.95;
    }
  }
  // posição rápida (5x por segundo)
  pos(lista) {
    const agora = performance.now();
    for (const [id, x, z, ang, acao, bat, prog, carga] of lista) {
      const r = this.robos.get(id); if (!r) continue;
      if (!r.snaps.length) { r.x = x; r.z = z; r.ang = ang; r.ultX = x; r.ultZ = z; }
      r.snaps.push({ t: agora, x, z, ang, acao, bat, prog, carga });
      if (r.snaps.length > 12) r.snaps.shift();
    }
  }
  amostrar(r, tr) {
    const s = r.snaps;
    if (!s.length) return null;
    if (tr <= s[0].t) return s[0];
    for (let i = s.length - 1; i >= 0; i--) {
      if (s[i].t <= tr) {
        const a = s[i], b = s[i + 1];
        if (!b) return a;
        const f = (tr - a.t) / (b.t - a.t);
        return { ...b, x: lerp(a.x, b.x, f), z: lerp(a.z, b.z, f), ang: angLerp(a.ang, b.ang, f), prog: lerp(a.prog, b.prog, f), carga: lerp(a.carga, b.carga, f) };
      }
    }
    return s[s.length - 1];
  }

  atualizarRobos(dt, agora, S) {
    const M = this.mundo, noite = S.luz < 0.15;
    for (const r of this.robos.values()) {
      const s = this.amostrar(r, agora - 260);
      if (!s) { r.m.grupo.visible = false; continue; }
      r.m.grupo.visible = true;
      const mov = Math.hypot(s.x - r.x, s.z - r.z);
      r.vel = lerp(r.vel || 0, dt > 0 ? Math.min(8, mov / dt) : 0, Math.min(1, dt * 3));
      r.x = s.x; r.z = s.z; r.ang = s.ang; r.acao = s.acao; r.prog = s.prog; r.carga = s.carga; r.bat = s.bat;
      const m = r.m, sc = m.escala || 1;
      // altura e inclinação conforme o chão
      const y = M.alt(r.x, r.z);
      const n = M.normal(r.x, r.z, 1.1 * sc);
      let alvoY = y;
      if (m.voa) {
        const voando = r.acao === A.voar;
        r.voo = lerp(r.voo, voando ? 1 : 0, Math.min(1, dt * 1.5));
        alvoY = y + r.voo * (6 + Math.sin(agora * 0.0013 + r.id) * 1.2);
        // passa por cima das construções, nunca por dentro
        if (r.voo > 0.05) for (const o of this.est.values()) { const e = o.dados, rr = (ESTRUTURAS[e.tipo]?.r || 4) + 3; if (o.modelo && Math.abs(e.x - r.x) < rr && Math.abs(e.z - r.z) < rr && Math.hypot(e.x - r.x, e.z - r.z) < rr) alvoY = Math.max(alvoY, o.y + o.modelo.altura + 2.5 * r.voo); }
        r.vooY = r.vooY == null ? alvoY : lerp(r.vooY, alvoY, Math.min(1, dt * 2)); alvoY = r.vooY;
        for (const j of m.jatos) { j.material.opacity = r.voo > 0.05 ? 0.5 + Math.random() * 0.5 : 0; j.scale.y = 0.6 + Math.random() * 0.6; }
        if (r.voo > 0.3 && Math.random() < 0.3) this.poeiraEm(r.x + (Math.random() - 0.5), y + 0.1, r.z + (Math.random() - 0.5), 1, 0.8 * (1.2 - r.voo));
      }
      r.y = alvoY;
      const up = m.voa ? tmpV.set(0, 1, 0) : tmpV.set(n[0], n[1], n[2]);
      const fw = tmpV2.set(Math.sin(r.ang), 0, Math.cos(r.ang));
      fw.sub(up.clone().multiplyScalar(fw.dot(up))).normalize();
      const right = new V3().crossVectors(up, fw);
      tmpM.makeBasis(right, up, fw);
      const q = new THREE.Quaternion().setFromRotationMatrix(tmpM);
      if (!r.q) r.q = q.clone(); else r.q.slerp(q, Math.min(1, dt * 6));
      m.grupo.position.set(r.x, alvoY, r.z);
      m.grupo.quaternion.copy(r.q);
      // rodas e trilha
      if (!m.voa) {
        r.rodaGiro += mov / 0.34 / sc;
        for (const w of m.rodas) w.rotation.x = r.rodaGiro;
        const andou = Math.hypot(r.x - r.ultX, r.z - r.ultZ);
        if (andou > 0.5) {
          if (andou < 6) { this.marcarTrilha(r.ultX, r.ultZ, r.x, r.z, sc, r.odo || 0); r.odo = (r.odo || 0) + andou; }
          r.ultX = r.x; r.ultZ = r.z;
        }
        if (mov > 0.004 && Math.random() < 0.25) {
          const tras = tmpV.set(Math.sin(r.ang), 0, Math.cos(r.ang)).multiplyScalar(-0.9 * sc);
          this.poeiraEm(r.x + tras.x + (Math.random() - 0.5) * 1.6 * sc, y + 0.1, r.z + tras.z, 1, 0.5);
        }
      }
      // monte na caçamba
      if (m.monte) m.monte.scale.y = 0.002 + 0.34 * (r.carga || 0);
      // farol e LED
      const hib = r.acao === A.hibernar;
      for (const f of m.farois) f.material.emissiveIntensity = hib ? 0 : noite ? 4 : 0.6;
      if (m.led) {
        const bat = r.bat / 100;
        m.led.material.emissive.setHex(r.acao === A.recarregar ? 0x39ff7a : bat < 0.25 ? 0xff3030 : r.acao === A.escanear ? 0x47b8ff : 0x39ff7a);
        m.led.material.emissiveIntensity = r.acao === A.recarregar ? 1 + Math.sin(agora * 0.006) * 1 : hib ? 0.3 : 2;
      }
      this.animarBraco(r, dt, agora);
    }
  }

  // ---------------- braço robótico (cinemática inversa de 2 juntas) ----------------
  ik(r, alvo, dt, punhoAlvo = 0, vel = 4) {
    const b = r.m.braco; if (!b) return;
    const base = b.giro.position; // no espaço do robô (sem escala)
    const dx = alvo.x - base.x, dz = alvo.z - base.z, dy = alvo.y - (base.y + 0.2);
    const giro = Math.atan2(dx, dz);
    const d = Math.hypot(dx, dz);
    const L1 = b.L1, L2 = b.L2;
    const D = Math.min(L1 + L2 - 0.02, Math.max(0.15, Math.hypot(d, dy)));
    const a1 = Math.atan2(dy, d) + Math.acos(Math.min(1, (L1 * L1 + D * D - L2 * L2) / (2 * L1 * D)));
    const a2 = -(Math.PI - Math.acos(Math.min(1, Math.max(-1, (L1 * L1 + L2 * L2 - D * D) / (2 * L1 * L2)))));
    const k = Math.min(1, dt * vel);
    const A_ = b.ang;
    A_.giro = angLerp(A_.giro, giro, k); A_.ombro = lerp(A_.ombro, a1, k); A_.cotovelo = lerp(A_.cotovelo, a2, k);
    A_.punho = lerp(A_.punho, punhoAlvo - (a1 + a2), k);
    b.giro.rotation.y = A_.giro; b.ombro.rotation.x = -A_.ombro; b.cotovelo.rotation.x = -A_.cotovelo; b.punho.rotation.x = -A_.punho;
  }
  pontaMundo(r) { const p = new V3(); r.m.braco.ponta.getWorldPosition(p); return p; }

  animarBraco(r, dt, agora) {
    const m = r.m, b = m.braco, t = agora / 1000 + r.fase;
    const P = (x, y, z) => new V3(x, y, z);
    let cabYaw = 0, cabPitch = 0;
    if (m.broca) m.broca.rotation.x = lerp(m.broca.rotation.x, r.acao === A.minerar ? 1.0 : 0.5, dt * 2);
    if (m.brocaEsp && r.acao === A.minerar) m.brocaEsp.rotation.y += dt * 18;
    if (m.asa) m.asa.rotation.x = lerp(m.asa.rotation.x, r.acao === A.hibernar ? -1.45 : r.acao === A.recarregar ? -0.05 : -0.25, dt * 1.5);
    if (m.lidar) m.lidar.rotation.y += dt * (r.acao === A.escanear ? 12 : 1.5);
    if (m.amostra) m.amostra.visible = false;
    if (m.tampaAmostra) m.tampaAmostra.rotation.x = lerp(m.tampaAmostra.rotation.x, 0, dt * 3);
    if (m.cacamba) m.cacamba.rotation.x = lerp(m.cacamba.rotation.x, 0, dt * 2);
    if (!b) { r.cabYaw = cabYaw; return; }
    if (b.montePa) b.montePa.visible = false;
    const dedos = (ab) => { b.dedos.forEach((d, i) => { d.rotation.y = lerp(d.rotation.y, (i ? -1 : 1) * ab * 0.5, dt * 6); }); };
    const ponta = () => this.pontaMundo(r);
    switch (r.acao) {
      case A.minerar: {
        const c = (t % 4.2) / 4.2;
        if (c < 0.3) { this.ik(r, P(-0.25 + Math.sin(c * 20) * 0.08, 0.05 - c * 0.3, 1.95), dt, -0.6, 5); if (c > 0.12 && Math.random() < 0.5) { const p = ponta(); this.poeiraEm(p.x, p.y, p.z, 2, 0.9); } }
        else if (c < 0.5) { this.ik(r, P(-0.2, 1.0, 1.55), dt, 0.1, 4); if (b.montePa) b.montePa.visible = true; }
        else if (c < 0.78) { this.ik(r, P(0.15, 1.75, -0.35), dt, 0.1, 3.5); if (b.montePa) b.montePa.visible = true; }
        else { this.ik(r, P(0.15, 1.7, -0.35), dt, -1.6, 6); if (c < 0.9 && Math.random() < 0.6) { const p = ponta(); this.poeiraEm(p.x, p.y, p.z, 2, 0.25); } }
        cabPitch = -0.45; cabYaw = -0.25;
        dedos(0.2);
        break;
      }
      case A.amostra: {
        const c = r.prog || 0;
        if (c < 0.3) { this.ik(r, P(-0.1, 0.1, 1.75), dt, -1.2, 2); dedos(1); cabPitch = -0.6; }
        else if (c < 0.45) { this.ik(r, P(-0.1, 0.06, 1.75), dt, -1.2, 2); dedos(0.1); cabPitch = -0.6; if (Math.random() < 0.2) { const p = ponta(); this.poeiraEm(p.x, p.y, p.z, 1, 0.3); } }
        else if (c < 0.72) { this.ik(r, P(0.35, 1.95, 1.35), dt, 0.2, 2); dedos(0.1); cabPitch = -0.15; cabYaw = -0.35; mostrarAmostra(); }
        else if (c < 0.92) { this.ik(r, P(-0.52, 1.6, -0.5), dt, -1.0, 2.5); dedos(0.1); m.tampaAmostra.rotation.x = lerp(m.tampaAmostra.rotation.x, -1.2, dt * 4); cabYaw = 0.6; mostrarAmostra(); }
        else { this.ik(r, P(-0.52, 1.6, -0.5), dt, -1.0, 2.5); dedos(1); m.tampaAmostra.rotation.x = lerp(m.tampaAmostra.rotation.x, -1.2, dt * 4); cabYaw = 0.6; }
        function mostrarAmostra() { if (m.amostra) { m.amostra.visible = true; b.ponta.getWorldPosition(m.amostra.position); m.grupo.children[0].worldToLocal(m.amostra.position); } }
        break;
      }
      case A.construir: case A.reparar: {
        const varre = Math.sin(t * 0.9) * 0.7, sobe = 1.0 + Math.sin(t * 0.37) * 0.6;
        this.ik(r, P(varre, sobe, 2.6), dt, 0, 3);
        cabPitch = 0.05; cabYaw = varre * 0.3;
        dedos(0.3);
        const p = ponta();
        const cor = r.acao === A.reparar ? [1, 0.65, 0.25, 1] : [0.7, 0.9, 1, 1];
        if (Math.random() < 0.7) this.faiscasEm(p.x, p.y, p.z, 3, cor, 2.2);
        r.solda = p;
        break;
      }
      case A.pegar: case A.descarregar: {
        const c = r.prog || 0;
        if (r.acao === A.descarregar && !r.pub.amostra) {
          this.ik(r, P(-0.42, 1.45, 0.25), dt, 0, 3);
          if (m.cacamba) m.cacamba.rotation.x = lerp(m.cacamba.rotation.x, c > 0.15 && c < 0.85 ? 0.75 : 0, dt * 2);
          if (c > 0.2 && c < 0.85 && (r.carga || 0) > 0.01 || (c > 0.2 && c < 0.6)) { const p = new V3(0.2, 1.0, -1.05).applyMatrix4(m.grupo.matrixWorld); if (Math.random() < 0.7) this.poeiraEm(p.x, p.y, p.z, 2, 0.35); }
        } else {
          const c2 = (c * 2) % 1;
          this.ik(r, c2 < 0.5 ? P(0, 1.3, 2.3) : P(0.15, 1.6, -0.3), dt, c2 < 0.5 ? 0 : -1, 2.5);
          dedos(c2 < 0.5 ? 1 : 0.2);
        }
        break;
      }
      case A.recarregar: this.ik(r, P(-0.42, 1.4, 0.15), dt, 0, 2); cabPitch = -0.2; break;
      case A.escanear: this.ik(r, P(-0.42, 1.45, 0.2), dt, 0, 2); cabYaw = (t * 0.8) % (Math.PI * 2); cabPitch = Math.sin(t * 1.3) * 0.15; if (Math.random() < 0.05) this.pulsoScan(r); break;
      case A.hibernar: this.ik(r, P(-0.42, 1.38, 0.1), dt, 0, 1.5); cabPitch = -0.7; break;
      default: this.ik(r, P(-0.42, 1.45, 0.15), dt, 0, 2.5); dedos(0.2);
        if (r.acao === A.andar) cabYaw = Math.sin(t * 0.21) * 0.35;
    }
    r.cabecaYaw = angLerp(r.cabecaYaw, cabYaw, dt * 2);
    r.cabecaPitch = lerp(r.cabecaPitch, cabPitch, dt * 2);
    if (m.cabeca) { m.cabeca.rotation.y = r.cabecaYaw; m.cabeca.rotation.x = -r.cabecaPitch; }
  }

  pulsoScan(r) {
    const g = new THREE.Mesh(new THREE.RingGeometry(0.9, 1, 64), new THREE.MeshBasicMaterial({ color: 0x47b8ff, transparent: true, opacity: 0.8, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, depthWrite: false }));
    g.rotation.x = -Math.PI / 2; g.position.set(r.x, this.mundo.alt(r.x, r.z) + 0.15, r.z);
    this.scene.add(g);
    this.efeitos.push({ obj: g, vida: 2.2, max: 2.2, tipo: 'pulso' });
  }

  // ---------------- efeitos de eventos ----------------
  efeitos = [];
  fx(e) {
    const M = this.mundo;
    if (e.tipo === 'meteoro') {
      const y = M.alt(e.x, e.z);
      const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: TEX.brilho, color: 0xfff0d0, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false }));
      s.position.set(e.x, y + 2, e.z); s.scale.setScalar(40); this.scene.add(s);
      this.efeitos.push({ obj: s, vida: 1.4, max: 1.4, tipo: 'flash' });
      this.poeiraEm(e.x, y + 0.5, e.z, 260, 7, [0.5, 0.48, 0.45, 0.95]);
      this.faiscasEm(e.x, y + 0.5, e.z, 80, [1, 0.8, 0.5, 1], 9);
      const d = this.camera.position.distanceTo(s.position);
      if (d < 500) this.tremor = Math.max(this.tremor || 0, (1 - d / 500) * 0.6);
    } else if (e.tipo === 'impacto') {
      const y = M.alt(e.x, e.z), k = Math.max(1, e.r / 6);
      const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: TEX.brilho, color: 0xfff6e8, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false }));
      s.position.set(e.x, y + 4, e.z); s.scale.setScalar(160 * k); this.scene.add(s);
      this.efeitos.push({ obj: s, vida: 2.2, max: 2.2, tipo: 'flash', esc: 160 * k });
      const bola = new THREE.Sprite(new THREE.SpriteMaterial({ map: TEX.brilho, color: 0xff8a3a, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false }));
      bola.position.set(e.x, y + 3, e.z); bola.scale.setScalar(50 * k); this.scene.add(bola);
      this.efeitos.push({ obj: bola, vida: 3.5, max: 3.5, tipo: 'bola', esc: 50 * k });
      const onda = new THREE.Mesh(new THREE.RingGeometry(0.92, 1, 96), new THREE.MeshBasicMaterial({ color: 0xffc89a, transparent: true, opacity: 0.9, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, depthWrite: false }));
      onda.rotation.x = -Math.PI / 2; onda.position.set(e.x, y + 0.6, e.z); this.scene.add(onda);
      this.efeitos.push({ obj: onda, vida: 2.6, max: 2.6, tipo: 'onda', esc: e.r * 14 });
      this.poeiraEm(e.x, y + 1, e.z, 700, 16 * Math.sqrt(k), [0.52, 0.5, 0.47, 0.95]);
      this.faiscasEm(e.x, y + 1, e.z, 260, [1, 0.7, 0.35, 1], 22);
      const d = this.camera.position.distanceTo(s.position);
      if (d < 2500) this.tremor = Math.max(this.tremor || 0, (1 - d / 2500) * 1.6);
      // o meteoro descendo antes do clarão
      this.estrelaCadente(new V3(e.x, y, e.z), true);
    } else if (e.tipo === 'impulso') {
      // feixe de energia vindo do céu até a base
      const g = new THREE.Mesh(new THREE.CylinderGeometry(2.2, 2.2, 900, 24, 1, true), new THREE.MeshBasicMaterial({ color: 0x5fd4ff, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide }));
      g.position.set(0, M.alt(0, 0) + 450, 0); this.scene.add(g);
      this.efeitos.push({ obj: g, vida: 6, max: 6, tipo: 'feixe' });
      this.pulsoEm(0, 0, 0x5fd4ff);
    } else if (e.tipo === 'capsula') {
      const g = new THREE.Group();
      const corpo = new THREE.Mesh(new THREE.ConeGeometry(1.6, 2.6, 24), MAT.branco); corpo.position.y = 2.1; g.add(corpo);
      const escudo = new THREE.Mesh(new THREE.CylinderGeometry(1.7, 1.7, 0.4, 24), MAT.ouro); escudo.position.y = 0.6; g.add(escudo);
      for (let k = 0; k < 4; k++) { const a = k * Math.PI / 2; const p = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 1.2, 6), MAT.aluminio); p.position.set(Math.cos(a) * 1.3, 0.3, Math.sin(a) * 1.3); p.rotation.z = Math.cos(a) * 0.4; p.rotation.x = -Math.sin(a) * 0.4; g.add(p); }
      const chama = new THREE.Sprite(new THREE.SpriteMaterial({ map: TEX.brilho, color: 0xffd0a0, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false })); chama.position.y = -1; chama.scale.set(3, 6, 1); g.add(chama);
      g.traverse((m) => { if (m.isMesh) m.castShadow = true; });
      this.scene.add(g);
      this.efeitos.push({ obj: g, vida: 160, max: 160, tipo: 'capsula', x: e.x, z: e.z, chama });
    }
  }
  sacudir(f) { this.tremor = Math.max(this.tremor || 0, f); }
  pulsoEm(x, z, cor) {
    const g = new THREE.Mesh(new THREE.RingGeometry(0.9, 1, 96), new THREE.MeshBasicMaterial({ color: cor, transparent: true, opacity: 0.9, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, depthWrite: false }));
    g.rotation.x = -Math.PI / 2; g.position.set(x, this.mundo.alt(x, z) + 0.3, z);
    this.scene.add(g);
    this.efeitos.push({ obj: g, vida: 3, max: 3, tipo: 'onda', esc: 220 });
  }
  // estrela cadente riscando o céu (chuva de meteoros) ou caindo num ponto (impacto)
  estrelaCadente(alvo, rapida = false) {
    const cp = this.camera.position;
    let ini, fim;
    if (alvo) { ini = alvo.clone().add(new V3(-600, 900, -300)); fim = alvo.clone(); }
    else {
      const a = Math.random() * Math.PI * 2, el = 0.35 + Math.random() * 0.8, R = 2400;
      ini = new V3(cp.x + Math.cos(a) * Math.cos(el) * R, cp.y + Math.sin(el) * R, cp.z + Math.sin(a) * Math.cos(el) * R);
      const b = a + (Math.random() - 0.5) * 1.2 + Math.PI * 0.15;
      fim = new V3(cp.x + Math.cos(b) * Math.cos(el - 0.35) * R, cp.y + Math.sin(el - 0.35) * R, cp.z + Math.sin(b) * Math.cos(el - 0.35) * R);
    }
    const geo = new THREE.BufferGeometry().setFromPoints([ini, ini.clone()]);
    geo.setAttribute('color', new THREE.Float32BufferAttribute([1, 0.95, 0.85, 0, 0, 0], 3));
    const l = new THREE.Line(geo, new THREE.LineBasicMaterial({ vertexColors: true, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false }));
    l.frustumCulled = false; this.scene.add(l);
    this.efeitos.push({ obj: l, vida: rapida ? 0.6 : 0.5 + Math.random() * 0.6, max: rapida ? 0.6 : 0.8, tipo: 'cadente', ini, fim });
  }
  atualizarEfeitos(dt) {
    for (let i = this.efeitos.length - 1; i >= 0; i--) {
      const f = this.efeitos[i];
      f.vida -= dt;
      const k = 1 - f.vida / f.max;
      if (f.tipo === 'flash') { f.obj.material.opacity = Math.max(0, 1 - k * 1.3); f.obj.scale.setScalar((f.esc || 40) * (1 + k)); }
      else if (f.tipo === 'bola') { f.obj.material.opacity = Math.max(0, 1 - k) * 0.9; f.obj.scale.setScalar(f.esc * (1 + k * 1.5)); f.obj.position.y += dt * 6; f.obj.material.color.setRGB(1, 0.55 * (1 - k) + 0.3, 0.25 * (1 - k) + 0.2); }
      else if (f.tipo === 'onda') { const s = 1 + k * f.esc; f.obj.scale.set(s, s, s); f.obj.material.opacity = 0.9 * (1 - k) * (1 - k); }
      else if (f.tipo === 'feixe') { f.obj.material.opacity = Math.sin(Math.min(1, k * 1.2) * Math.PI) * 0.45; f.obj.scale.x = f.obj.scale.z = 1 + Math.sin(k * 30) * 0.08; }
      else if (f.tipo === 'cadente') {
        const t = Math.min(1, k * 1.15), p = f.obj.geometry.attributes.position;
        const cab = f.ini.clone().lerp(f.fim, t), cau = f.ini.clone().lerp(f.fim, Math.max(0, t - 0.35));
        p.setXYZ(0, cab.x, cab.y, cab.z); p.setXYZ(1, cau.x, cau.y, cau.z); p.needsUpdate = true;
        f.obj.material.opacity = k > 0.85 ? (1 - k) / 0.15 : 1;
      }
      else if (f.tipo === 'pulso') { const s = 1 + k * 70; f.obj.scale.set(s, s, s); f.obj.material.opacity = 0.8 * (1 - k); }
      else if (f.tipo === 'capsula') {
        const y0 = this.mundo.alt(f.x, f.z), desce = Math.max(0, 1 - (f.max - f.vida) / 16);
        f.obj.position.set(f.x, y0 + desce * desce * 380, f.z);
        f.chama.material.opacity = desce > 0 ? 0.6 + Math.random() * 0.4 : 0;
        if (desce > 0 && desce < 0.15) this.poeiraEm(f.x + (Math.random() - 0.5) * 3, y0 + 0.2, f.z + (Math.random() - 0.5) * 3, 6, 4);
        if (f.vida < 3) f.obj.visible = Math.random() < f.vida / 3;
      }
      if (f.vida <= 0) { this.scene.remove(f.obj); f.obj.traverse?.((m) => { m.geometry?.dispose?.(); }); this.efeitos.splice(i, 1); }
    }
  }

  // anima construções (painéis seguem o Sol, antenas apontam para a Terra, fornos brilham…)
  atualizarEstruturas(dt, agora, S, info) {
    const t = agora / 1000;
    const noite = 1 - S.luz;
    const sd = S.dir, td = TERRA_DIR;
    const yawSol = Math.atan2(sd[0], sd[2]), elevSol = Math.max(0.1, S.elev);
    const yawT = Math.atan2(td[0], td[2]), elevT = Math.asin(td[1]);
    const cargaE = info.energiaCap ? info.energia / info.energiaCap : 0.5;
    this.atualizarMarca(t);
    for (const o of this.est.values()) {
      if (!o.modelo) continue;
      const e = o.dados, a = o.modelo.anim;
      if (o.anel) o.anel.material.opacity = 0.5 + Math.sin(t * 6) * 0.3;
      if (!e.pronta) continue;
      const ang = e.ang;
      switch (e.tipo) {
        case 'painel': a.giro.rotation.y = angLerp(a.giro.rotation.y, yawSol - ang, dt * 0.5); a.incl.rotation.x = lerp(a.incl.rotation.x, S.luz > 0 ? Math.PI / 2 - elevSol : 0.05, dt * 0.5); break;
        case 'modulo': a.antena.rotation.y = yawT - ang; a.pisca.visible = (t % 2) < 0.15; break;
        case 'antena': a.az.rotation.y = angLerp(a.az.rotation.y, yawT - ang, dt * 0.3); a.el.rotation.x = -elevT; break;
        case 'laboratorio': {
          if (e.ativo) a.radar.rotation.y += dt * 0.6;
          const an = !!e.d?.analise;
          a.laser.visible = an && Math.sin(t * 9) > -0.3; a.brilhoLaser.visible = an;
          if (an) { a.brilhoLaser.material.opacity = 0.5 + Math.random() * 0.5; a.visor.material.emissiveIntensity = 1 + Math.sin(t * 5); }
          else a.visor.material.emissiveIntensity = e.ativo ? 0.4 : 0;
          a.janelas.material.emissiveIntensity = e.ativo ? 0.3 + noite * 1.5 : 0;
          break;
        }
        case 'fundicao': case 'vidraria': { const b = e.ativo ? 2.5 + Math.sin(t * 3 + e.id) * 0.6 : 0; a.brasa.material.emissiveIntensity = lerp(a.brasa.material.emissiveIntensity, b, dt * 2); a.glow.material.opacity = lerp(a.glow.material.opacity, e.ativo ? 0.55 : 0, dt * 2); break; }
        case 'refinaria': if (e.ativo) a.rotor.rotation.y += dt * 4; break;
        case 'bateria': for (const b of a.barras) { b.scale.x = Math.max(0.02, cargaE); b.material.emissive.setHex(cargaE < 0.2 ? 0xff3a2a : cargaE < 0.5 ? 0xffc84a : 0x39ff7a); } break;
        case 'fabrica': {
          const rp = e.d?.robo ? e.d.rp : 0;
          const abre = rp > 0.94 ? (rp - 0.94) / 0.06 : 0;
          a.portas[0].position.x = lerp(a.portas[0].position.x, -abre * 5, dt * 2); a.portas[1].position.x = lerp(a.portas[1].position.x, abre * 5, dt * 2);
          a.solda.material.opacity = e.d?.robo && Math.random() < 0.6 ? 0.4 + Math.random() * 0.6 : 0;
          a.janelas.material.emissiveIntensity = e.ativo ? 0.8 + noite : 0;
          // robô sendo montado lá dentro
          if (e.d?.robo && (!o.robo || o.robo.tipo !== e.d.robo)) {
            if (o.robo) o.modelo.grupo.remove(o.robo.grupo);
            o.robo = criarRobo(e.d.robo); o.robo.grupo.position.set(0, 0, 0.5); o.modelo.grupo.add(o.robo.grupo);
          }
          if (o.robo) { if (!e.d?.robo) { o.modelo.grupo.remove(o.robo.grupo); o.robo = null; } else { o.robo.grupo.scale.setScalar(0.6 + 0.4 * rp); o.robo.grupo.rotation.y = t * 0.15; } }
          if (e.d?.robo && Math.random() < 0.4) { const p = new V3(0.6, 1.6, 1).applyMatrix4(o.modelo.grupo.matrixWorld); this.faiscasEm(p.x, p.y, p.z, 2, [0.8, 0.9, 1, 1], 1.5); }
          break;
        }
        case 'extrator': if (e.ativo) { a.broca.rotation.y += dt * 3; if (Math.random() < 0.3) { const p = new V3(0, 0.5, 0).applyMatrix4(o.modelo.grupo.matrixWorld); this.emitir(this.poeira, p.x + (Math.random() - 0.5) * 2, p.y + 1, p.z + (Math.random() - 0.5) * 2, (Math.random() - 0.5) * 0.4, 1.5 + Math.random(), (Math.random() - 0.5) * 0.4, 3, [0.85, 0.92, 1, 0.5], 0.18, false); } } break;
        case 'estufa': a.plantas.scale.y = 0.15 + 0.85 * (e.d?.cresc || 0); a.luz.material.opacity = e.ativo ? 0.12 + noite * 0.25 : 0; break;
        case 'reator': for (const p of a.rad) p.material.emissive.setHex(0xff5a1a), p.material.emissiveIntensity = e.ativo ? 0.06 + noite * 0.12 : 0; a.glow.material.opacity = e.ativo ? 0.4 + Math.sin(t * 2) * 0.15 : 0; break;
        case 'eletrolise': a.pisca.visible = e.ativo && (t % 1.4) < 0.7; break;
        case 'posto': a.pisca.visible = (t + e.id) % 2 < 0.2; break;
        case 'telescopio': a.domo.rotation.y += dt * 0.05; break;
        case 'habitat': a.janelas.material.emissiveIntensity = 0.2 + noite * 1.6; break;
        case 'plataforma': {
          const voo = e.d?.voo || 0;
          const dtv = voo ? this.tm - voo : -1;
          if (dtv >= 0 && dtv < 95) {
            const sobe = dtv < 4 ? 0 : 0.5 * 2.5 * (dtv - 4) * (dtv - 4);
            a.foguete.position.y = 0.5 + sobe;
            a.chama.material.opacity = dtv < 4 ? dtv / 4 : 1; a.chama.scale.set(4 + Math.random(), 9 + Math.random() * 3, 1);
            a.foguete.visible = sobe < 5000;
            if (dtv < 12) { const p = o.raiz.position; this.poeiraEm(p.x + (Math.random() - 0.5) * 6, p.y + 0.6, p.z + (Math.random() - 0.5) * 6, 8, 9); }
          } else { a.foguete.position.y = 0.5; a.foguete.visible = true; a.chama.material.opacity = 0; }
          break;
        }
      }
      // danificada: faíscas de vez em quando
      if (e.hp < 0.7 && Math.random() < 0.02) { const p = o.raiz.position; this.faiscasEm(p.x + (Math.random() - 0.5) * 3, p.y + 1 + Math.random() * 2, p.z + (Math.random() - 0.5) * 3, 6, [1, 0.6, 0.2, 1], 2.5); }
    }
  }

  // ---------------- controle de câmera por toque e mouse ----------------
  iniciarEntrada() {
    const c = this.canvas, toques = new Map();
    let ultimaDist = 0, inicio = null;
    const mexeu = () => { this.cam.mexeu = performance.now(); };
    c.addEventListener('pointerdown', (e) => { c.setPointerCapture(e.pointerId); toques.set(e.pointerId, { x: e.clientX, y: e.clientY }); inicio = { x: e.clientX, y: e.clientY, t: performance.now() }; if (toques.size === 2) { const [a, b] = [...toques.values()]; ultimaDist = Math.hypot(a.x - b.x, a.y - b.y); } });
    c.addEventListener('pointermove', (e) => {
      const p = toques.get(e.pointerId); if (!p) return;
      const dx = e.clientX - p.x, dy = e.clientY - p.y;
      p.x = e.clientX; p.y = e.clientY;
      if (toques.size === 2) {
        const [a, b] = [...toques.values()]; const d = Math.hypot(a.x - b.x, a.y - b.y);
        if (ultimaDist) this.zoom(ultimaDist / d);
        ultimaDist = d; mexeu(); return;
      }
      const C_ = this.cam;
      if (this.modo === 'mapa') {
        const s = C_.mapaDist / 500;
        const cy = Math.cos(C_.mapaYaw), sy = Math.sin(C_.mapaYaw);
        C_.mapa.x -= (dx * cy + dy * sy) * s; C_.mapa.z -= (-dx * sy + dy * cy) * s;
        C_.mapaSolto = true;
      } else if (this.modo === 'robo') { C_.olharX = Math.max(-1.4, Math.min(1.4, C_.olharX - dx * 0.006)); C_.olharY = Math.max(-0.8, Math.min(0.6, C_.olharY + dy * 0.005)); }
      else { C_.yaw -= dx * 0.008; C_.pitch = Math.max(-0.05, Math.min(1.35, C_.pitch + dy * 0.006)); }
      mexeu();
    });
    const solta = (e) => {
      toques.delete(e.pointerId); ultimaDist = 0;
      if (inicio && performance.now() - inicio.t < 300 && Math.hypot(e.clientX - inicio.x, e.clientY - inicio.y) < 8) this.tocar(e.clientX, e.clientY);
      inicio = null;
    };
    c.addEventListener('pointerup', solta); c.addEventListener('pointercancel', solta);
    c.addEventListener('wheel', (e) => { e.preventDefault(); this.zoom(Math.exp(e.deltaY * 0.0012)); mexeu(); }, { passive: false });
  }
  zoom(f) {
    if (this.modo === 'mapa') this.cam.mapaDist = Math.max(40, Math.min(2400, this.cam.mapaDist * f));
    else if (this.modo === 'robo') this.camera.fov = Math.max(25, Math.min(80, this.camera.fov * f));
    else this.cam.dist = Math.max(3, Math.min(90, this.cam.dist * f));
  }
  // toque rápido: escolhe o robô mais perto do ponto tocado; no mapa também as construções
  tocar(x, y) {
    let melhor = null, bd = 1;
    const w = this.canvas.clientWidth, h = this.canvas.clientHeight;
    const mapa = this.modo === 'mapa';
    const RAIO_R = mapa ? 26 : 40;
    for (const r of this.robos.values()) {
      for (const alt of mapa ? [1, 2.7 * (r.m.escala || 1)] : [1]) {
        const p = new V3(r.x, r.y + alt, r.z).project(this.camera);
        if (p.z > 1) continue;
        const d = Math.hypot((p.x + 1) / 2 * w - x, (1 - p.y) / 2 * h - y) / RAIO_R;
        if (d < bd) { bd = d; melhor = { robo: r.id }; }
      }
    }
    if (mapa) {
      // tamanho da construção na tela: raio no chão convertido em pixels pela distância da câmera
      const k = h / (2 * Math.tan(this.camera.fov * Math.PI / 360));
      for (const o of this.est.values()) {
        if (!o.raiz) continue;
        const e = o.dados, rr = ESTRUTURAS[e.tipo]?.r || 4;
        const c = tmpV.set(e.x, o.y + 1, e.z), dist = this.camera.position.distanceTo(c);
        const p = c.clone().project(this.camera); if (p.z > 1) continue;
        const lim = Math.max(22, rr * k / dist + 10);
        const d = Math.hypot((p.x + 1) / 2 * w - x, (1 - p.y) / 2 * h - y) / lim * 1.15;
        if (d < bd) { bd = d; melhor = { est: e.id }; }
      }
    }
    if (melhor?.robo != null) this.aoTocarRobo?.(melhor.robo);
    else if (melhor?.est != null) this.aoTocarEst?.(melhor.est);
    else this.aoTocarVazio?.();
  }

  // anel dourado em volta da construção escolhida no mapa
  marcarEstrutura(id) {
    if (!this.marca) {
      const m = new THREE.Mesh(new THREE.RingGeometry(1, 1.16, 72), new THREE.MeshBasicMaterial({ color: 0xffcf6b, transparent: true, opacity: 0.9, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, depthWrite: false, depthTest: false }));
      m.rotation.x = -Math.PI / 2; m.renderOrder = 10; m.visible = false;
      this.scene.add(m); this.marca = m;
    }
    this.marcaId = id;
    this.marca.visible = id != null && this.est.has(id);
  }
  atualizarMarca(t) {
    const m = this.marca; if (!m || !m.visible) return;
    const o = this.est.get(this.marcaId); if (!o) { m.visible = false; return; }
    const rr = ESTRUTURAS[o.dados.tipo]?.r || 4;
    const esc = rr * 1.25 + (this.modo === 'mapa' ? this.cam.mapaDist * 0.012 : 0.6);
    m.position.set(o.dados.x, o.y + 0.4, o.dados.z);
    m.scale.setScalar(esc * (1 + Math.sin(t * 4) * 0.04));
    m.material.opacity = 0.7 + Math.sin(t * 4) * 0.25;
  }
  // centraliza o mapa numa construção (sem seguir o robô)
  focarEstrutura(id) {
    const o = this.est.get(id); if (!o) return;
    this.cam.mapa.set(o.dados.x, 0, o.dados.z); this.cam.mapaSolto = true;
  }

  setModo(m) {
    if (m === 'cinema' && this.modo !== 'cinema') { this.cam.cine = 0; this.cam.cineYaw0 = Math.random() * Math.PI * 2; this.cam.cineNovo = true; }
    if (m === 'aereo' && this.modo !== 'aereo') { const p = this.camera.position, f = this.robos.get(this.alvo); this.cam.aer = { x: f ? f.x : 0, z: f ? f.z : 0, dist: Math.max(30, Math.hypot(p.x - (f?.x || 0), p.z - (f?.z || 0)) || 60), pitch: 0.5, yaw: Math.atan2(p.x - (f?.x || 0), p.z - (f?.z || 0)) }; }
    this.modo = m;
    this.camera.fov = m === 'robo' ? 68 : 55; this.camera.updateProjectionMatrix();
    this.cam.olharX = this.cam.olharY = 0;
    if (m === 'mapa' && !this.cam.mapaSolto) this.centralizarMapa();
    this.camera.near = m === 'robo' ? 0.05 : 0.1; this.camera.updateProjectionMatrix();
  }
  centralizarMapa() {
    const r = this.robos.get(this.alvo);
    if (r) this.cam.mapa.set(r.x, 0, r.z);
    this.cam.mapaSolto = false;
  }
  seguir(id) { this.alvo = id; this.cam.mexeu = 0; if (this.modo === 'mapa') this.centralizarMapa(); if (this.modo === 'cinema') { this.cam.cine = 0; this.cam.cineNovo = true; } }

  atualizarCamera(dt) {
    const C_ = this.cam, cam = this.camera, M = this.mundo;
    const r = this.robos.get(this.alvo);
    let foco;
    if (this.modo === 'mapa') {
      if (!C_.mapaSolto && r) C_.mapa.lerp(new V3(r.x, 0, r.z), Math.min(1, dt * 2));
      const alvo = new V3(C_.mapa.x, M.alt(C_.mapa.x, C_.mapa.z), C_.mapa.z);
      const pitch = 1.05;
      const pos = new V3(alvo.x + Math.sin(C_.mapaYaw) * Math.cos(pitch) * C_.mapaDist, alvo.y + Math.sin(pitch) * C_.mapaDist, alvo.z + Math.cos(C_.mapaYaw) * Math.cos(pitch) * C_.mapaDist);
      cam.position.lerp(pos, Math.min(1, dt * 4)); cam.lookAt(alvo);
      foco = alvo;
    } else if (!r) {
      cam.position.set(30, 25, 30); cam.lookAt(0, 0, 0); foco = new V3();
    } else if (this.modo === 'robo') {
      const olho = new V3(); r.m.olho.getWorldPosition(olho);
      const q = new THREE.Quaternion(); r.m.cabeca.getWorldQuaternion(q);
      const dir = new V3(0, 0, 1).applyQuaternion(q);
      dir.applyAxisAngle(new V3(0, 1, 0), C_.olharX);
      dir.y += C_.olharY; dir.normalize();
      if (performance.now() - C_.mexeu > 4000) { C_.olharX *= 1 - dt; C_.olharY *= 1 - dt; }
      cam.position.copy(olho);
      // tremidinha de câmera de verdade quando anda
      const bal = r.acao === A.andar ? Math.sin(performance.now() * 0.02) * 0.004 : 0;
      cam.lookAt(olho.x + dir.x, olho.y + dir.y + bal, olho.z + dir.z);
      foco = olho;
    } else if (this.modo === 'aereo') {
      // câmera aérea ampla (TV e replay): voa alto e devagar em volta do alvo
      const T = C_.aereo || (C_.aereo = { x: 0, z: 0, dist: 160, pitch: 0.75, giro: 0.02 });
      const Au = C_.aer || (C_.aer = { x: T.x, z: T.z, dist: T.dist, pitch: T.pitch, yaw: 0.6 });
      const seg = T.seguir != null ? this.robos.get(T.seguir) : null;
      const tx = seg ? seg.x : T.x, tz = seg ? seg.z : T.z;
      const k = Math.min(1, dt * (T.rapido ? 2.5 : 0.45));
      Au.x = lerp(Au.x, tx, k); Au.z = lerp(Au.z, tz, k);
      const kd = Math.min(1, dt * (T.rapido ? 1.6 : 0.35)); Au.dist = lerp(Au.dist, T.dist, kd); Au.pitch = lerp(Au.pitch, T.pitch, kd);
      Au.yaw += (T.giro ?? 0.02) * dt;
      if (T.yaw != null) { Au.yaw = angLerp(Au.yaw, T.yaw, Math.min(1, dt * 0.5)); }
      const alvo = new V3(Au.x, M.alt(Au.x, Au.z) + (seg ? 1.5 : 0), Au.z);
      const pos = new V3(alvo.x + Math.sin(Au.yaw) * Math.cos(Au.pitch) * Au.dist, alvo.y + Math.sin(Au.pitch) * Au.dist, alvo.z + Math.cos(Au.yaw) * Math.cos(Au.pitch) * Au.dist);
      pos.y = Math.max(pos.y, M.alt(pos.x, pos.z) + 4);
      if (!this.camIniciada || T.pular) { cam.position.copy(pos); this.camIniciada = true; T.pular = false; }
      cam.position.lerp(pos, Math.min(1, dt * 3)); cam.lookAt(alvo);
      foco = alvo;
    } else if (this.modo === 'cinema') {
      // câmera de cinema: voa devagar em volta do robô, subindo e descendo, sempre olhando para ele
      C_.cine = (C_.cine || 0) + dt;
      const t = C_.cine, k = (r.m.escala || 1) * (C_.dist / 9);
      const raio = (16 + Math.sin(t * 0.05) * 7) * k;
      const yaw = (C_.cineYaw0 || 0) + t * 0.07;
      const alvo = new V3(r.x, r.y + 1.1 * (r.m.escala || 1), r.z);
      const pos = new V3(alvo.x + Math.sin(yaw) * raio, 0, alvo.z + Math.cos(yaw) * raio);
      pos.y = Math.max(M.alt(pos.x, pos.z) + 0.9, alvo.y + (0.6 + (Math.sin(t * 0.031) + 1) * 3.2) * k);
      if (!this.camIniciada || C_.cineNovo) { cam.position.copy(pos); this.camIniciada = true; C_.cineNovo = false; }
      cam.position.lerp(pos, Math.min(1, dt * 1.2)); cam.lookAt(alvo);
      foco = alvo;
    } else {
      const solto = performance.now() - C_.mexeu < 6000;
      const atras = r.ang + Math.PI;
      if (!solto) { C_.yaw = angLerp(C_.yaw, atras + 0.35, Math.min(1, dt * 0.8)); C_.pitch = lerp(C_.pitch, 0.32, dt * 0.5); }
      const alvo = new V3(r.x, r.y + 1.3 * (r.m.escala || 1), r.z);
      const d = C_.dist * (r.m.escala || 1) * (this.camera.aspect < 0.8 ? 1.5 : 1);
      const pos = new V3(alvo.x + Math.sin(C_.yaw) * Math.cos(C_.pitch) * d, alvo.y + Math.sin(C_.pitch) * d, alvo.z + Math.cos(C_.yaw) * Math.cos(C_.pitch) * d);
      const chao = M.alt(pos.x, pos.z) + 0.7; if (pos.y < chao) pos.y = chao;
      if (!this.camIniciada) { cam.position.copy(pos); this.camIniciada = true; }
      cam.position.lerp(pos, Math.min(1, dt * 5)); cam.lookAt(alvo);
      foco = alvo;
    }
    // a câmera nunca entra dentro de uma construção
    if (this.modo === 'seguir' || this.modo === 'cinema') {
      for (const o of this.est.values()) {
        const e = o.dados; if (!o.modelo) continue;
        const rr = (ESTRUTURAS[e.tipo]?.r || 4) + 1.2, dx = cam.position.x - e.x, dz = cam.position.z - e.z;
        if (dx * dx + dz * dz < rr * rr) { const topo = o.y + o.modelo.altura * (e.pronta ? 1 : e.prog) + 1.5; if (cam.position.y < topo) { cam.position.y = lerp(cam.position.y, topo, Math.min(1, dt * 6)); cam.lookAt(foco); } }
      }
    }
    if (this.tremor > 0) { cam.position.x += (Math.random() - 0.5) * this.tremor; cam.position.y += (Math.random() - 0.5) * this.tremor; this.tremor -= dt * 0.8; }
    return foco;
  }

  // ---------------- quadro ----------------
  quadro(info) {
    const dt = Math.min(0.1, this.relogio.getDelta());
    const agora = performance.now();
    const S = sol(this.tm);
    const foco = this.atualizarCamera(dt);
    this.atualizarTerreno(foco);
    this.atualizarEstradas(foco);
    this.atualizarTrilhas(foco);
    this.atualizarCascalho(foco);
    // pedras a esconder/mostrar (construção nova, estrada nova): poucos pedaços por quadro
    let nP = 0;
    const tinhaSujas = this.pedrasSujas.size;
    for (const k of this.pedrasSujas) { this.pedrasSujas.delete(k); const c = this.chunks.get(k); if (c && c.lod === 0) { this.colocarPedras(c); if (++nP >= 2) break; } }
    if (tinhaSujas && !this.pedrasSujas.size && this.cascalho) this.cascalho.sujo = true;
    // chuva de meteoros: estrelas cadentes
    if (this.chuvaAte > this.tm && Math.random() < dt * 5) this.estrelaCadente();
    // impulso do Sinal da Terra: faíscas azuis nos robôs
    if (this.impulsoAte > this.tm) for (const r of this.robos.values()) if (Math.random() < dt * 3) this.faiscasEm(r.x + (Math.random() - 0.5) * 1.5, r.y + 0.8 + Math.random(), r.z + (Math.random() - 0.5) * 1.5, 2, [0.4, 0.85, 1, 1], 1.2);
    // sombras: em vista de cima a área com sombra acompanha o zoom
    const largo = this.modo === 'mapa' ? this.cam.mapaDist * 0.9 : this.modo === 'aereo' ? (this.cam.aer?.dist || 160) * 0.9 : 55;
    const ext = Math.min(420, Math.max(55, Math.round(largo / 25) * 25));
    if (ext !== this.extSombra) { this.extSombra = ext; const sc = this.luzSol.shadow.camera; sc.left = -ext; sc.right = ext; sc.top = ext; sc.bottom = -ext; sc.far = 700 + ext * 2; sc.updateProjectionMatrix(); }
    // Sol, Terra e luzes
    const sd = new V3(...S.dir);
    const lpos = foco.clone();
    const texel = (this.extSombra || 55) * 2 / this.luzSol.shadow.mapSize.x;
    lpos.x = Math.round(lpos.x / texel) * texel; lpos.z = Math.round(lpos.z / texel) * texel;
    this.luzSol.target.position.copy(lpos);
    this.luzSol.position.copy(lpos).addScaledVector(sd, 300 + (this.extSombra || 55));
    this.luzSol.intensity = 3.6 * smoothstep(-0.02, 0.06, S.elev);
    const noite = 1 - smoothstep(-0.05, 0.1, S.elev);
    this.luzTerra.intensity = 0.1 + noite * 0.38;
    this.scene.environmentIntensity = 0.25 + 0.75 * S.luz;
    this.renderer.toneMappingExposure = 1.0 + noite * 0.9;
    const cp = this.camera.position;
    this.solDisco.position.copy(cp).addScaledVector(sd, 5000); this.solHalo.position.copy(this.solDisco.position);
    this.solDisco.visible = this.solHalo.visible = S.elev > -0.06;
    this.terra.position.copy(cp).addScaledVector(new V3(...TERRA_DIR), 3800);
    this.terra.material.uniforms.uSol.value.copy(sd);
    this.terra.material.uniforms.uT.value = this.tm;
    this.estrelas.position.copy(cp);
    // a câmera ofusca as estrelas quando o Sol está no céu (como nas fotos da Apollo)
    this.estrelas.material.uniforms.uBrilho.value = this.modo === 'mapa' ? 0.6 : 0.25 + noite * 0.9;
    if (this.replay) this.atualizarReplay(dt);
    else this.atualizarRobos(dt, agora, S);
    this.atualizarEstruturas(dt, agora, S, info || {});
    this.atualizarParticulas(dt);
    this.atualizarEfeitos(dt);
    // farol de verdade só no robô seguido, à noite
    const r = this.robos.get(this.alvo);
    if (r && noite > 0.3 && r.acao !== A.hibernar) {
      const p = new V3(); r.m.olho.getWorldPosition(p);
      const fwd = new V3(Math.sin(r.ang), -0.25, Math.cos(r.ang));
      this.farol.position.copy(p); this.farol.target.position.copy(p).addScaledVector(fwd, 10);
      this.farol.intensity = 60 * noite;
    } else this.farol.intensity = 0;
    if (this.vinheta) { this.vinheta.uniforms.uT.value = (agora % 10000) / 1000; this.vinheta.uniforms.uForca.value = this.modo === 'robo' ? 1.3 : 0.85; }
    if (this.composer) this.composer.render(); else this.renderer.render(this.scene, this.camera);
    // qualidade automática: se ficar lento, baixa a resolução e tira o brilho
    this.fps.soma += dt; this.fps.n++;
    if (this.fps.n >= 90) {
      const media = this.fps.soma / this.fps.n; this.fps.soma = 0; this.fps.n = 0;
      if (media > 0.045) {
        const pr = this.renderer.getPixelRatio();
        if (pr > 1.01) { this.renderer.setPixelRatio(Math.max(1, pr - 0.25)); this.redimensionar(); }
        else if (this.composer) { this.composer = null; }
      }
    }
    return foco;
  }

  // ---------------- replay: a colônia crescendo em segundos ----------------
  // vis(e) -> 0 (ainda não existe) … 1 (pronta); robôs ficam escondidos
  setReplay(vis) {
    this.replay = vis ? { vis } : null;
    for (const r of this.robos.values()) r.m.grupo.visible = !vis;
    for (const o of this.est.values()) { if (o.raiz) { o.raiz.visible = true; o.raiz.scale.set(1, 1, 1); } if (o.cabo) o.cabo.visible = true; }
    this.estr.u.uEstrForca.value = 1;
  }
  atualizarReplay() {
    for (const r of this.robos.values()) r.m.grupo.visible = false;
    for (const o of this.est.values()) {
      if (!o.raiz) continue;
      const v = this.replay.vis(o.dados);
      o.raiz.visible = v > 0.001; if (o.cabo) o.cabo.visible = v >= 1;
      const s = v >= 1 ? 1 : 0.05 + 0.95 * v;
      o.raiz.scale.set(1, s, 1);
    }
  }

  // posição na tela (para os rótulos)
  naTela(x, y, z) {
    const p = new V3(x, y, z).project(this.camera);
    if (p.z > 1 || p.z < -1) return null;
    return [(p.x + 1) / 2 * this.canvas.clientWidth, (1 - p.y) / 2 * this.canvas.clientHeight, this.camera.position.distanceTo(tmpV.set(x, y, z))];
  }
}

// junta as peças que não se mexem (mesmo material) numa malha só — muito menos chamadas de desenho
function otimizar(raiz, anim) {
  const fixas = new Set();
  const marca = (v) => { if (!v) return; if (Array.isArray(v)) v.forEach(marca); else if (v.isObject3D) v.traverse((o) => fixas.add(o)); };
  Object.values(anim || {}).forEach(marca);
  const grupos = [];
  raiz.traverse((o) => { if ((o.isGroup || o === raiz) && !fixas.has(o)) grupos.push(o); });
  for (const g of grupos) {
    const porMat = new Map();
    for (const m of g.children) {
      if (!m.isMesh || fixas.has(m) || m.children.length || m.material.transparent || m.isInstancedMesh) continue;
      const k = m.material.uuid;
      if (!porMat.has(k)) porMat.set(k, []);
      porMat.get(k).push(m);
    }
    for (const lista of porMat.values()) {
      if (lista.length < 2) continue;
      const geos = lista.map((m) => { m.updateMatrix(); const gg = m.geometry.index ? m.geometry.toNonIndexed() : m.geometry.clone(); gg.applyMatrix4(m.matrix); for (const a of Object.keys(gg.attributes)) if (!['position', 'normal', 'uv'].includes(a)) gg.deleteAttribute(a); if (!gg.attributes.uv) gg.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(gg.attributes.position.count * 2), 2)); return gg; });
      let geo;
      try { geo = mergeGeometries(geos); } catch { geo = null; }
      if (!geo) continue;
      const nova = new THREE.Mesh(geo, lista[0].material);
      nova.castShadow = true; nova.receiveShadow = true;
      for (const m of lista) g.remove(m);
      g.add(nova);
    }
  }
}
function otimizarRobo(m) {
  const anim = { rodas: m.rodas, monte: m.monte, cabeca: m.cabeca, led: m.led, farois: m.farois, asa: m.asa, cacamba: m.cacamba, amostra: m.amostra, tampa: m.tampaAmostra, broca: m.broca, lidar: m.lidar, jatos: m.jatos };
  if (m.braco) anim.braco = [m.braco.giro];
  otimizar(m.grupo, anim);
  // o braço tem várias juntas: junta cada parte por dentro, sem misturar as juntas
  if (m.braco) for (const g of [m.braco.ombro, m.braco.cotovelo]) otimizarFilhos(g);
}
function otimizarFilhos(g) {
  const porMat = new Map();
  for (const m of g.children) { if (!m.isMesh || m.children.length) continue; const k = m.material.uuid; if (!porMat.has(k)) porMat.set(k, []); porMat.get(k).push(m); }
  for (const lista of porMat.values()) {
    if (lista.length < 2) continue;
    const geos = lista.map((m) => { m.updateMatrix(); const gg = m.geometry.index ? m.geometry.toNonIndexed() : m.geometry.clone(); gg.applyMatrix4(m.matrix); return gg; });
    try { const geo = mergeGeometries(geos); if (!geo) continue; const nova = new THREE.Mesh(geo, lista[0].material); nova.castShadow = nova.receiveShadow = true; lista.forEach((m) => g.remove(m)); g.add(nova); } catch {}
  }
}
