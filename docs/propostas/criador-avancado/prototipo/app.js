/* Tela do protótipo: câmera, desenho, gestos e painel. As formas vêm de solido.js e casca.js; as relações, de modelo.js. */
(function () {
  const $ = (i) => document.getElementById(i), V = (x, y, z) => new THREE.Vector3(x, y, z);
  const { PLANO, NOME_EIXO } = MOD, ROT_ = ROT, clamp = (x, a, b) => Math.min(b, Math.max(a, x));
  const AZUL = '#1b66c9', LARANJA = '#d9590f', TINTA = '#17211f';
  const FERR = [
    ['mover', 'Mover e encostar', 'M', 'Arraste uma peça. Ela gruda nas vizinhas e guarda o motivo.'],
    ['desenhar', 'Desenhar', 'D', 'Clique numa face ou no fundo da caixa. A vista vira de frente e você desenha.'],
    ['puxar', 'Puxar', 'P', 'Arraste uma face para mudar o tamanho da peça.'],
    ['cortar', 'Cortar', 'C', 'Desenhe sobre uma peça e empurre para dentro.'],
    ['repetir', 'Repetir', 'R', 'Clique numa peça e escolha no painel: espelhar, dividir ou repetir.'],
    ['girar', 'Girar perfil', 'G', 'Desenhe metade da peça encostada no eixo laranja. Ela gira e fica redonda.'],
    ['estofar', 'Estofar', 'E', 'Clique numa peça e arraste para cima: ela arredonda e estufa.'],
    ['casca', 'Casca', 'K', 'Clique numa peça para esvaziar, ou use o painel para fazer uma carroceria com três linhas.'],
  ];
  const ICO = {
    mover: 'M12 3v18M3 12h18M12 3l-3 3M12 3l3 3M12 21l-3-3M12 21l3-3M3 12l3-3M3 12l3 3M21 12l-3-3M21 12l-3 3', desenhar: 'M4 20l4-1L20 7l-3-3L5 16zM14 7l3 3', puxar: 'M4 15l8 4 8-4-8-4zM12 11V3M12 3L9 6M12 3l3 3',
    cortar: 'M4 8l8-4 8 4v9l-8 4-8-4zM9 9l3-1.500 3 1.500v4l-3 1.500-3-1.500z', repetir: 'M3 7h5v10H3zM10 7h5v10h-5zM17 7h4v10h-4z', girar: 'M12 3v18M12 6c5 0 7 2 7 6s-2 6-7 6M5 9c-1 2-1 4 1 6M6 15l-3-1M6 15l1-3',
    estofar: 'M4 9c0-3 2-4 8-4s8 1 8 4v6c0 3-2 4-8 4s-8-1-8-4zM5 9c2 1.500 12 1.500 14 0', casca: 'M3 16c0-7 4-10 9-10s9 3 9 10M7 16c0-4 2-6 5-6s5 2 5 6M3 16h4M17 16h4',
  };
  const MATS = { pinus: 'Pinus', nogueira: 'Nogueira', percinta: 'Percinta', espuma: 'Espuma', tecido: 'Tecido', branco: 'Plástico branco', cinza: 'Cinza', escuro: 'Escuro', aco: 'Aço', borracha: 'Borracha', pintura: 'Pintura' };
  const COR = { pinus: '#d9b98a', nogueira: '#6d4329', percinta: '#34373d', espuma: '#f0e6c8', branco: '#f3f4f3', cinza: '#aab0b4', escuro: '#22262a', aco: '#c4c9cd', borracha: '#1d1f21', vidro: '#1b2329', friso: '#15181a', farol: '#eaf0f4', lanterna: '#9c1519' };
  const TECIDOS = [['#cfc6b6', 'Areia'], ['#8fa39a', 'Sálvia'], ['#b4603f', 'Terracota'], ['#4a5a73', 'Azul'], ['#4b4e50', 'Grafite']], PINTURAS = [['#b3181d', 'Vermelho'], ['#1f4f86', 'Azul'], ['#e9ebec', 'Branco'], ['#8d9499', 'Prata'], ['#23282c', 'Preto']];

  /* ---------- estado ---------- */
  let doc, hist = [], fut = [], sel = null, tool = 'mover', forma = 'ret', sk = null, arr = null, pass = null, dica = '', fim = false;
  const conta = { t0: Date.now(), gestos: 0, desfez: 0, ajuda: 0, erros: 0 };
  const pecaSel = () => sel && MOD.achar(doc, sel);

  /* ---------- cena ---------- */
  const tela = $('tela'), sobre = $('sobre'), ctx = sobre.getContext('2d');
  let rend, cena, camera, grupo, fundo, sol, W = 10, H = 10, sujo = true, ok3d = true;
  const cam = { alvo: V(0, 0, 0), az: -32, el: 20, dist: 5000, fov: 28 }; let anim = null;
  function iniciar3d() {
    rend = new THREE.WebGLRenderer({ canvas: tela, antialias: true, alpha: true, preserveDrawingBuffer: false });
    rend.shadowMap.enabled = true; rend.shadowMap.type = THREE.PCFSoftShadowMap; rend.toneMapping = THREE.ACESFilmicToneMapping; rend.toneMappingExposure = 1.1;
    cena = new THREE.Scene(); camera = new THREE.PerspectiveCamera(28, 1, 1, 1e5); grupo = new THREE.Group(); cena.add(grupo);
    cena.add(new THREE.HemisphereLight(0xffffff, 0xb9b4aa, .5)); sol = new THREE.DirectionalLight(0xffffff, 1.9); sol.castShadow = true; sol.shadow.mapSize.set(2048, 2048); sol.shadow.bias = -0.0006; sol.shadow.normalBias = 2; cena.add(sol, sol.target);
    fundo = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.ShadowMaterial({ opacity: 0.2 })); fundo.receiveShadow = true; cena.add(fundo);
    try { // reflexo simples de estúdio, para lataria e plástico
      const e = new THREE.Scene(), b = (c, x, y, z, a, h, d) => { const m = new THREE.Mesh(new THREE.BoxGeometry(a, h, d), new THREE.MeshBasicMaterial({ color: c })); m.position.set(x, y, z); e.add(m); };
      e.background = new THREE.Color(0x9a9c9c); b(0xffffff, 0, 0, 9, 9, 9, .2); b(0xf4f6f8, -9, -3, 3, .2, 10, 5); b(0xe8e8e4, 6, -9, 2, 9, .2, 3); b(0x55585a, 0, 0, -6, 30, 30, .2);
      const g = new THREE.PMREMGenerator(rend); cena.environment = g.fromScene(e, 0.03).texture;
    } catch (_) { /* sem reflexo, segue */ }
  }
  function textura(tipo) { // tecido e madeira desenhados aqui mesmo
    const c = document.createElement('canvas'); c.width = c.height = 256; const g = c.getContext('2d'); if (!g || !g.fillRect) return null; let s = 7; const r = () => ((s = (s * 16807) % 2147483647) / 2147483647);
    if (tipo === 'tecido') { g.fillStyle = '#808080'; g.fillRect(0, 0, 256, 256); for (let y = 0; y < 256; y += 4) for (let x = 0; x < 256; x += 4) { const v = ((x + y) / 4) % 2 ? 150 : 96; const k = v + r() * 50 - 25 | 0; g.fillStyle = `rgb(${k},${k},${k})`; g.fillRect(x, y, 3, 3); } }
    else { g.fillStyle = '#ffffff'; g.fillRect(0, 0, 256, 256); for (let i = 0; i < 90; i++) { const y = r() * 256, a = .04 + r() * .13; g.strokeStyle = `rgba(70,35,10,${a})`; g.lineWidth = .6 + r() * 2.2; g.beginPath(); g.moveTo(0, y); g.bezierCurveTo(80, y + r() * 10 - 5, 170, y + r() * 10 - 5, 256, y); g.stroke(); } }
    const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 4; if (tipo !== 'tecido') t.colorSpace = THREE.SRGBColorSpace; return t;
  }
  const texs = {}, tex = (t) => (t in texs ? texs[t] : (texs[t] = textura(t)));
  const mats = {};
  function material(id, estado) { // estado: '', 'sel', 'apaga'
    const base = id.replace('_vivo', ''), cor = base === 'tecido' ? doc.tecido : base === 'pintura' ? doc.pintura || PINTURAS[0][0] : COR[base] || '#999', k = id + cor + estado; if (mats[k]) return mats[k];
    const o = { color: new THREE.Color(cor), roughness: .8, metalness: 0 };
    if (base === 'tecido') { o.roughness = .95; o.bumpMap = tex('tecido'); o.bumpScale = .5; if (id.endsWith('_vivo')) o.color.multiplyScalar(.8); }
    if (base === 'pinus' || base === 'nogueira') { o.map = tex('madeira'); o.roughness = .6; }
    if (base === 'branco') o.roughness = .35; if (base === 'aco') { o.metalness = .85; o.roughness = .3; } if (base === 'vidro' || base === 'farol' || base === 'lanterna') o.roughness = .08;
    let m; if (base === 'pintura') m = new THREE.MeshPhysicalMaterial({ ...o, roughness: .38, clearcoat: 1, clearcoatRoughness: .06 }); else m = new THREE.MeshStandardMaterial(o);
    if (['vidro', 'friso', 'farol', 'lanterna'].includes(base)) { m.polygonOffset = true; m.polygonOffsetFactor = -2; m.polygonOffsetUnits = -2; }
    m.side = THREE.DoubleSide; if (estado === 'sel') { m.emissive = new THREE.Color(AZUL); m.emissiveIntensity = .28; } if (estado === 'apaga') { m.transparent = true; m.opacity = .22; m.depthWrite = false; }
    return (mats[k] = m);
  }
  const geos = new Map();
  function geometria(f) {
    const mad = /pinus|nogueira/.test(f.mat), tec = /tecido/.test(f.mat), ch = f.ch + (mad ? '#m' : tec ? '#t' : ''); let g = geos.get(ch); if (g) { geos.delete(ch); geos.set(ch, g); return g; }
    const b = new THREE.BufferGeometry(), p = f.malha.pos, n = f.malha.nor; b.setAttribute('position', new THREE.BufferAttribute(p, 3)); b.setAttribute('normal', new THREE.BufferAttribute(n, 3));
    if (mad || tec) { // textura projetada pela face; veio no comprimento da peça
      const uv = new Float32Array(p.length / 3 * 2), c = GEO.caixa(f.malha), t = c.max.map((x, i) => x - c.min[i]), lon = t.indexOf(Math.max(...t)), esc = mad ? 1 / 320 : 1 / 240;
      for (let i = 0, j = 0; i < p.length; i += 9) { const a = [0, 1, 2].map((k) => Math.abs(n[i + k] + n[i + 3 + k] + n[i + 6 + k])), e = a.indexOf(Math.max(...a)); let [u, v] = PLANO[e]; if (mad && v === lon) [u, v] = [v, u]; for (let q = 0; q < 9; q += 3) { uv[j++] = p[i + q + u] * esc; uv[j++] = p[i + q + v] * esc; } }
      b.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
    }
    b.computeBoundingSphere(); let ar = null; if (f.malha.arestas && f.malha.arestas.length) { ar = new THREE.BufferGeometry(); ar.setAttribute('position', new THREE.BufferAttribute(f.malha.arestas, 3)); }
    g = { b, ar }; geos.set(ch, g); if (geos.size > 260) { const k = geos.keys().next().value, v = geos.get(k); geos.delete(k); v.b.dispose(); v.ar && v.ar.dispose(); } return g;
  }
  let linhaMat, linhaSel; let res;
  function redesenhar() { // refaz a cena a partir do documento
    res = MOD.resolver(doc); if (!ok3d) return; grupo.clear(); linhaMat = linhaMat || new THREE.LineBasicMaterial({ color: 0x1b2422, transparent: true, opacity: .35 }); linhaSel = linhaSel || new THREE.LineBasicMaterial({ color: 0x1b66c9 });
    for (const f of MOD.formas(doc, res)) {
      const g = geometria(f), ap = sk && !(sk.host === f.id), s = sel === f.id && !sk && f.mat !== 'pintura' && !/^casca/.test(f.ch), m = new THREE.Mesh(g.b, material(f.mat, ap ? 'apaga' : s ? 'sel' : ''));
      m.position.set(...f.o); m.castShadow = !ap; m.receiveShadow = !ap; m.userData.id = f.id; m.userData.ok = !/vidro|friso|farol|lanterna/.test(f.mat); if (ap) m.renderOrder = 2; grupo.add(m);
      if (g.ar && !/pintura|borracha|aco/.test(f.mat)) { const l = new THREE.LineSegments(g.ar, s ? linhaSel : linhaMat); l.position.copy(m.position); l.raycast = () => {}; grupo.add(l); }
    }
    const [L, P, A] = doc.cx, r = Math.hypot(L, P, A), D = ROT[doc.exemplo]; sol.target.position.set(L / 2, P / 2, A / 2); sol.position.set(L / 2 - r * .5, P / 2 - r * .9, A / 2 + r * 1.2); const sc = sol.shadow.camera; sc.left = sc.bottom = -r * .8; sc.right = sc.top = r * .8; sc.near = r * .1; sc.far = r * 4; sc.updateProjectionMatrix();
    fundo.scale.set(r * 6, r * 6, 1); if (D.parede) { fundo.rotation.set(Math.PI / 2, 0, 0); fundo.position.set(L / 2, P + .5, A / 2); } else { fundo.rotation.set(0, 0, 0); fundo.position.set(L / 2, P / 2, -.5); }
    fundo.visible = !sk; sujo = true;
  }

  /* ---------- câmera ---------- */
  const rad = (g) => g * Math.PI / 180;
  const olho = (az, el) => V(Math.sin(rad(az)) * Math.cos(rad(el)), -Math.cos(rad(az)) * Math.cos(rad(el)), Math.sin(rad(el)));
  const acima = (az, el) => V(-Math.sin(rad(az)) * Math.sin(rad(el)), Math.cos(rad(az)) * Math.sin(rad(el)), Math.cos(rad(el)));
  function aplicarCam() {
    const e = olho(cam.az, cam.el); camera.fov = cam.fov; camera.aspect = W / H; camera.position.copy(cam.alvo).addScaledVector(e, cam.dist); camera.up.copy(acima(cam.az, cam.el)); camera.lookAt(cam.alvo);
    const r = Math.hypot(...doc.cx); camera.near = Math.max(1, cam.dist - r * 3); camera.far = cam.dist + r * 6; camera.updateProjectionMatrix(); camera.updateMatrixWorld(true);
  }
  function caber(az, el, fov, folga = 1.12, c3) { // distância para a caixa inteira aparecer
    const c = c3 || doc.cx.map((t) => [0, t]), ce = V(...c.map((e) => (e[0] + e[1]) / 2)), e = olho(az, el), u = acima(az, el), d = V().crossVectors(u, e), tv = Math.tan(rad(fov / 2)), th = tv * W / H; let m = 0;
    for (let i = 0; i < 8; i++) { const p = V(c[0][i & 1], c[1][(i >> 1) & 1], c[2][(i >> 2) & 1]).sub(ce); m = Math.max(m, Math.abs(p.dot(d)) * folga / th + p.dot(e), Math.abs(p.dot(u)) * folga / tv + p.dot(e)); }
    return { alvo: ce, az, el, fov, dist: m };
  }
  const calmo = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
  function irPara(q, ms = 420) {
    let da = ((q.az - cam.az + 540) % 360) - 180; const de = { ...cam, alvo: cam.alvo.clone() }, k0 = de.dist * Math.tan(rad(de.fov / 2)), k1 = q.dist * Math.tan(rad(q.fov / 2)); if (calmo) ms = 0;
    const t0 = performance.now(); anim = (t) => { const x = ms ? clamp((t - t0) / ms, 0, 1) : 1, s = x * x * (3 - 2 * x); cam.az = de.az + da * s; cam.el = de.el + (q.el - de.el) * s; cam.fov = de.fov + (q.fov - de.fov) * s; cam.alvo.lerpVectors(de.alvo, q.alvo, s); cam.dist = (k0 + (k1 - k0) * s) / Math.tan(rad(cam.fov / 2)); if (x >= 1) { cam.az = q.az; cam.dist = q.dist; anim = null; } sujo = true; };
    if (!ms) anim(t0);
  }
  const VISTAS = { '3d': [-32, 20, 28], frente: [0, 0, 5], lado: [-90, 0, 5], cima: [0, 90, 5] };
  const vista = (n, ms) => { const [a, e, f] = VISTAS[n]; irPara(caber(a, e, f, n === '3d' ? 1.18 : 1.25), ms); };
  const proj = (p) => { const q = (p.isVector3 ? p.clone() : V(...p)).project(camera); return [(q.x + 1) / 2 * W, (1 - q.y) / 2 * H, q.z]; };
  const raio = new THREE.Raycaster();
  function mirar(x, y) { raio.setFromCamera(new THREE.Vector2(x / W * 2 - 1, 1 - y / H * 2), camera); return raio; }
  function noPlano(x, y, eixo, pos) { const r = mirar(x, y).ray, k = ['x', 'y', 'z'][eixo], d = r.direction[k]; if (Math.abs(d) < 1e-5) return null; const t = (pos - r.origin[k]) / d; if (t < 0) return null; return r.at(t, V()); }
  function acertar(x, y) { const l = mirar(x, y).intersectObjects(grupo.children, false).filter((i) => i.object.isMesh); const i = l[0]; if (!i) return null; const n = i.face.normal, a = [n.x, n.y, n.z], e = a.map(Math.abs).indexOf(Math.max(...a.map(Math.abs))); return { id: i.object.userData.id, p: i.point, eixo: e, chato: Math.abs(a[e]) > .985 }; }
  const pxPorMm = (p) => { const a = V(...p), d = V().crossVectors(acima(cam.az, cam.el), olho(cam.az, cam.el)); const q = proj(a), r = proj(a.clone().addScaledVector(d, 100)); return Math.hypot(r[0] - q[0], r[1] - q[1]) / 100 || .1; };
  function passoBom(px) { for (const s of [1, 2, 5, 10, 20, 50]) if (s * px >= 2.5) return s; return 100; }

  /* ---------- histórico ---------- */
  const foto = () => JSON.stringify(doc);
  function marcar() { hist.push(foto()); if (hist.length > 120) hist.shift(); fut = []; conta.gestos++; }
  function voltar(s) { doc = JSON.parse(s); if (sel && !MOD.achar(doc, sel)) sel = null; sk = null; fim = false; abrirPasso(); tudo(); }
  function desfazer() { if (sk && sk.pts.length) { if (sk.fechado) { sk.fechado = false; if (sk.forma !== 'linha' && sk.forma !== 'aberta') sk.pts = []; } else sk.pts.pop(); if (!sk.pts.length && !pass) sk.pts = []; redesenhar(); painel(); return; } if (!hist.length) return; conta.desfez++; fut.push(foto()); voltar(hist.pop()); }
  function refazer() { if (!fut.length) return; hist.push(foto()); voltar(fut.pop()); }
  const CHAVE = 'hestia-avancado-v1-';
  function salvar() { try { localStorage.setItem(CHAVE + doc.exemplo, foto()); localStorage.setItem(CHAVE + 'ultimo', doc.exemplo); } catch (_) {} }
  function abrir(ex, zero) {
    let d = null; if (!zero) try { d = JSON.parse(localStorage.getItem(CHAVE + ex)); } catch (_) {}
    doc = d && Array.isArray(d.cx) && Array.isArray(d.pecas) ? d : MOD.novo(ex, ROT[ex].cx); if (!/^#/.test(doc.tecido)) doc.tecido = TECIDOS[0][0];
    hist = []; fut = []; sel = null; sk = null; tool = 'mover'; fim = false; Object.assign(conta, { t0: Date.now(), gestos: 0, desfez: 0, ajuda: 0, erros: 0 }); res = MOD.resolver(doc); if (ok3d) { vista('3d', 0); } abrirPasso(); tudo();
  }
  function tudo() { redesenhar(); painel(); barra(); salvar(); }

  /* ---------- roteiro ---------- */
  const passos = () => ROT[doc.exemplo].passos;
  const FERRPASSO = { puxar: 'desenhar', cortar: 'cortar', girar: 'girar', linha: 'casca', secao: 'casca', caixa: 'cortar', recorte: 'desenhar', repetir: 'repetir', espelhar: 'repetir', rodas: 'repetir', estofar: 'estofar', oco: 'casca', medida: 'mover' };
  function abrirPasso() { // prepara ferramenta, vista e guia do passo atual
    const st = passos()[doc.passo]; pass = st ? { st, g: ROT.guia(doc.exemplo, doc.passo, doc.cx) } : null; sk = null; if (!st) return;
    const g = pass.g; if (FERRPASSO[g.f]) tool = FERRPASSO[g.f]; if (g.forma) forma = g.forma;
    if (g.alvo) { const p = ROT.por(doc, g.alvo); sel = p ? p.id : null; } else sel = null;
    if (g.ctrl) comecarDesenho({ eixo: (g.plano || g).eixo, pos: (g.plano || g).pos, host: g.alvo && sel }); else if (g.f === 'secao') { sel = ROT.casca(doc) && ROT.casca(doc).id; if (ok3d) irPara(caber(0, 0, 5, 1.3)); irSecao(); } else if (ok3d) vista('3d');
  }
  function irSecao() { const c = doc.cx.map((t) => [0, t]); if (ok3d) irPara(caber(90, 0, 5, 1.35, [[doc.cx[0], doc.cx[0]], c[1], c[2]])); }
  function avancar() { doc.passo++; if (doc.passo >= passos().length) { doc.passo = passos().length; fim = true; if (ok3d) vista('3d'); } abrirPasso(); }
  function iou(a, b) { let i = 1, va = 1, vb = 1; for (let k = 0; k < 3; k++) { i *= Math.max(0, Math.min(a[k][1], b[k][1]) - Math.max(a[k][0], b[k][0])); va *= a[k][1] - a[k][0]; vb *= b[k][1] - b[k][0]; } return i / (va + vb - i || 1); }
  function conferir(ev) { // o gesto da pessoa completa o passo?
    if (!pass) return; const { st, g } = pass, a = st.a; let bom = false;
    if (ev.f === 'puxar' && a.f === 'puxar') {
      const p = MOD.achar(doc, ev.id), c = MOD.resolver(doc).caixas[p.id], lim = MOD.limites(GEO.suavizar(g.ctrl, true, 6)), al = MOD.caixaDe(g.eixo, lim, g.pos, g.ate); bom = iou(c, al) > .25;
      if (bom) Object.assign(p, MOD.copia(st.p)); else recado('Essa peça ficou longe do guia, então continuo no mesmo passo. Desfaça, ou siga do seu jeito.');
    } else if (ev.f === a.f && ['cortar', 'estofar', 'oco', 'linha', 'caixa', 'recorte', 'secao'].includes(a.f)) bom = a.f !== 'linha' || ev.qual === a.qual;
    else if (ev.f === 'girar' && a.f === 'girar') { bom = true; Object.assign(MOD.achar(doc, ev.id), MOD.copia(st.p)); }
    else if (ev.f === 'repetir' && a.f === 'repetir') bom = ev.modo === a.rep.modo; 
    else if (ev.f === 'espelhar' && a.f === 'espelhar') { const p = MOD.achar(doc, ev.id); bom = p.esp && [].concat(a.k).every((k) => p.esp[k]); }
    else if (a.f === 'rodas' && (ev.f === 'repetir' || ev.f === 'espelhar')) { const p = MOD.achar(doc, ev.id); bom = p.rep && p.rep.modo === 'caixas' && p.esp && p.esp[1]; }
    else if (ev.f === 'medida' && a.f === 'medida') bom = true;
    if (bom) { for (const e of st.extra || []) if (!ROT.por(doc, e.p.nome)) ROT.fazer(doc, { a: e, p: e.p }); avancar(); }
  }
  function fazerPorMim() {
    if (!pass) return; marcar(); conta.ajuda++; const st = pass.st, cx = doc.cx.slice(), D = ROT[doc.exemplo];
    if (pass.g.ctrl && cx.some((t, k) => t !== D.cx[k])) { ROT.fazer(doc, { ...st, a: { ...st.a, ...pass.g } }); } else ROT.fazer(doc, st);
    avancar(); tudo();
  }

  /* ---------- desenho ---------- */
  function comecarDesenho({ eixo, pos, host }) {
    sk = { eixo, pos, host: host || null, pts: [], forma: forma, fechado: false, mao: null }; if (!ok3d) return;
    const v = eixo === 1 ? 'frente' : eixo === 2 ? 'cima' : 'lado', [a, e, f] = VISTAS[v]; let c3 = null;
    if (pass && pass.g.ctrl) { const l = MOD.limites(pass.g.f === 'girar' ? pass.g.ctrl.concat([[pass.g.centro[PLANO[eixo][0]], pass.g.centro[PLANO[eixo][1]]]]) : pass.g.ctrl), c = doc.cx.map((t) => [0, t]), [u, w] = PLANO[eixo], m = .18, fo = Math.max(l[1] - l[0], l[3] - l[2]); const r = (k, a0, b0) => { const t = Math.max(b0 - a0, fo * .55), q = (a0 + b0) / 2; return [q - t * (.5 + m), q + t * (.5 + m)]; }; c[u] = r(u, l[0], l[1]); c[w] = r(w, l[2], l[3]); c[eixo] = [pos, pos]; c3 = c; }
    irPara(caber(eixo === 0 && pass && pass.g.f === 'girar' ? -90 : a, e, f, 1.16, c3));
  }
  const uv3 = (q, pos) => { const r = [0, 0, 0], [u, v] = PLANO[sk.eixo]; r[sk.eixo] = pos == null ? sk.pos : pos; r[u] = q[0]; r[v] = q[1]; return r; };
  function cursor(x, y) { // ponto no plano, com ímã
    const p = noPlano(x, y, sk.eixo, sk.pos); if (!p) return null; const [u, v] = PLANO[sk.eixo], q = [p.getComponent(u), p.getComponent(v)], px = pxPorMm(uv3(q)), g = pass && pass.g.ctrl ? pass.g : null; let s = forma === 'linha' && $('curva').checked || sk.forma === 'aberta' ? 1 : 0;
    if (g) { let m = null, d0 = 16 / px; for (const c of g.ctrl) { const d = Math.hypot(c[0] - q[0], c[1] - q[1]); if (d < d0) { d0 = d; m = c; } } if (g.forma === 'circ') { const ce = [g.ctrl[1][0], g.ctrl[0][1]]; if (Math.hypot(ce[0] - q[0], ce[1] - q[1]) < 18 / px) m = [...ce, 1]; } if (m) return { q: [m[0], m[1], g.forma === 'circ' ? 1 : m[2] || 0], guia: g.ctrl.indexOf(m), px }; }
    if (sk.pts.length > 2 && sk.forma === 'linha' && Math.hypot(sk.pts[0][0] - q[0], sk.pts[0][1] - q[1]) < 13 / px) return { q: sk.pts[0].slice(), fecha: 1, px };
    const ims = []; [u, v].forEach((k, i) => { let m = null, d0 = 8 / px; for (const c of MOD.planos(doc, res, k)) { const d = Math.abs(c.v - q[i]); if (d < d0) { d0 = d; m = c; } } const ult = sk.pts[sk.pts.length - 1]; if (ult && Math.abs(ult[i] - q[i]) < d0) m = { v: ult[i], ref: null }; if (m) { q[i] = m.v; if (m.ref) ims.push(i); } else { const s2 = passoBom(px); q[i] = Math.round(q[i] / s2) * s2; } });
    return { q: [q[0], q[1], s], ims, px };
  }
  function ponto(c) { // mais um ponto
    if (sk.forma === 'ret' || sk.forma === 'circ') { if (!sk.ini) { sk.ini = c.q; sk.pts = [c.q]; } else fecharForma(c.q); return; }
    if (c.fecha) return fechar(); const u = sk.pts[sk.pts.length - 1]; if (u && Math.hypot(u[0] - c.q[0], u[1] - c.q[1]) < 1) return; const ja = sk.guias || (sk.guias = new Set());
    if (c.guia >= 0 && sk.pts.length > 2 && sk.forma === 'linha' && sk.pts[0][0] === c.q[0] && sk.pts[0][1] === c.q[1]) return fechar();
    sk.pts.push(c.q); conta.gestos++; if (c.guia >= 0) ja.add(c.guia); if (pass && pass.g.ctrl && ja.size === pass.g.ctrl.length && sk.pts.length >= ja.size) fechar();
  }
  const deDois = (f, a, b) => { if (f === 'circ') { const r = Math.hypot(b[0] - a[0], b[1] - a[1]); return ROT.circ(a[0], a[1], r); } return ROT.ret(Math.min(a[0], b[0]), Math.min(a[1], b[1]), Math.max(a[0], b[0]), Math.max(a[1], b[1])); };
  function fecharForma(b) { const a = sk.ini, d = [Math.abs(b[0] - a[0]), Math.abs(b[1] - a[1])]; if (sk.forma === 'ret' ? d[0] < 1 || d[1] < 1 : Math.hypot(...d) < 2) return; sk.pts = deDois(sk.forma, a, b); sk.ini = null; fechar(); }
  function fechar() {
    if (sk.pts.length < (sk.forma === 'aberta' ? 2 : 3)) return recado('Faltam pontos para fechar o desenho.'); sk.fechado = true; sk.mao = null; conta.gestos++; const a = pass ? pass.g.f : null;
    if (sk.forma === 'aberta') { const q = sk.qual || (pass && pass.g.qual); marcar(); ROT.linha(doc, q, sk.pts); const ev = { f: 'linha', qual: q }; sk = null; conferir(ev); if (!pass) { const c = ROT.casca(doc); sel = c.id; vista('3d'); } return tudo(); }
    if (tool === 'girar' || a === 'girar') return girar();
    const casca = ROT.casca(doc); if (a === 'caixa' || a === 'recorte') return naCasca(a === 'caixa' ? 'caixa' : pass.g.tipo); if (!pass && casca && sk.host === casca.id) { redesenhar(); return painel(); }
    const dir = sentido(); sk.dir = dir; redesenhar(); painel(); if (ok3d) { const c = MOD.caixaDe(sk.eixo, MOD.limites(sk.pts), sk.pos, sk.pos + dir * 200); const base = tool === 'cortar' && sk.eixo === 2 ? [-32, 42, 28] : sk.eixo === 0 ? [-38, 18, 28] : [-32, 24, 28]; irPara(caber(...base, 1.25)); void c; }
  }
  function sentido() { if (pass && pass.g.ate != null) return Math.sign(pass.g.ate - pass.g.pos) || 1; const k = sk.eixo, T = doc.cx[k]; if (tool === 'cortar') return sk.lado === 0 ? 1 : -1; if (sk.host) return sk.lado === 0 ? -1 : 1; return sk.pos > T / 2 ? -1 : 1; }
  function naCasca(tipo) { // recorte ou abertura sobre a carroceria
    marcar(); const l = MOD.limites(sk.pts), g = pass && pass.g; let ev;
    if (tipo === 'caixa') { ROT.aberturas(doc, (l[0] + l[1]) / 2, (l[2] + l[3]) / 2, (l[1] - l[0]) / 2, g && g.f === 'caixa' ? g.i : null); ev = { f: 'caixa' }; }
    else { ROT.recorte(doc, { nome: (g && g.nome) || tipo, vista: sk.eixo === 1 ? 'lado' : sk.eixo === 2 ? 'cima' : 'frente', tipo, perfil: sk.pts }); ev = { f: 'recorte' }; }
    sel = null; sk = null; conferir(ev); if (!pass) vista('3d'); tudo();
  }
  function girar() {
    const e = eixoGiro(); if (!e) return; marcar(); const perfil = ROT.perfilGiro({ ctrl: sk.pts, eixo: e.eixo, centro: e.centro, plano: sk }); let p;
    if (Math.max(...perfil.map((q) => q[0])) < 1) { hist.pop(); sk.fechado = false; sk.pts = []; return recado('O perfil ficou em cima do eixo. Desenhe ao lado dele.'); }
    p = MOD.criarGiro(doc, { perfil, eixo: e.eixo, centro: e.centro }); sel = p.id; sk = null; conferir({ f: 'girar', id: p.id }); if (!pass) { vista('3d'); tool = 'mover'; } tudo();
  }
  function eixoGiro() { if (pass && pass.g.f === 'girar') return pass.g; if (!sk || !sk.pts.length) return null; const [u, v] = PLANO[sk.eixo], l = MOD.limites(sk.pts), c = [0, 0, 0]; c[sk.eixo] = sk.pos; c[u] = l[0]; c[v] = 0; return { eixo: v, centro: c }; }
  function alvoCorte(de, ate) { if (pass && pass.g.alvo) { const p = ROT.por(doc, pass.g.alvo); if (p) return p; } if (sk.host) return MOD.achar(doc, sk.host); const c = MOD.caixaDe(sk.eixo, MOD.limites(sk.pts), de, ate); let m = null, v = 0; for (const p of doc.pecas) { if (p.tipo === 'casca') continue; const b = res.caixas[p.id]; let i = 1; for (let k = 0; k < 3; k++) i *= Math.max(0, Math.min(b[k][1], c[k][1]) - Math.max(b[k][0], c[k][0])); if (i > v) { v = i; m = p; } } return m; }
  const corta = () => tool === 'cortar' || (sk.host && !pass && sk.val * (sk.lado === 0 ? -1 : 1) < 0 && (MOD.achar(doc, sk.host) || {}).tipo === 'prisma');
  function concluirPuxar(val) { // val = mm ao longo do eixo, com sinal
    if (!sk || !sk.fechado) return; if (Math.abs(val) < .5) { sk.val = 0; sujo = true; return; } sk.val = val; const ate = sk.pos + val; marcar(); let ev;
    if (corta()) {
      const al = alvoCorte(sk.pos, ate); if (!al) { hist.pop(); sk.val = 0; return recado('Não há peça aqui para cortar.'); } if (al.tipo !== 'prisma') { hist.pop(); sk.val = 0; return recado('No protótipo, o corte só funciona em peça puxada, antes de estofar.'); }
      MOD.cortar(doc, al.id, { ctrl: sk.pts, eixo: sk.eixo, de: sk.pos - Math.sign(val) * 6, ate }); sel = al.id; ev = { f: 'cortar', id: al.id };
    } else { const p = MOD.criar(doc, { ctrl: sk.pts, eixo: sk.eixo, de: sk.pos, ate, mat: 'pinus' }); sel = p.id; ev = { f: 'puxar', id: p.id }; }
    sk = null; conferir(ev); if (!pass) { tool = 'mover'; } tudo();
  }

  const curtinho = () => { if (!pass || pass.g.ate == null || !sk) return false; const a = proj(uv3(sk.pts[0])), b = proj(uv3(sk.pts[0], pass.g.ate)); return Math.hypot(a[0] - b[0], a[1] - b[1]) < 14; }; // puxada pequena demais para arrastar

  /* ---------- arrastos ---------- */
  const DIR = [V(1, 0, 0), V(0, 1, 0), V(0, 0, 1)];
  function noEixo(p, k, x, y) { // ponto da reta (p, eixo k) mais perto do raio do mouse
    const r = mirar(x, y).ray, w = V(...p).sub(r.origin), b = r.direction.getComponent(k), d = w.getComponent(k), e = r.direction.dot(w), n = 1 - b * b; return n < 1e-4 ? null : (b * e - d) / n;
  }
  function mmNoEixo(p, k, tx, ty) { const a = noEixo(p, k, arr.x0, arr.y0), b = noEixo(p, k, arr.x0 + tx, arr.y0 + ty); return a == null || b == null ? 0 : b - a; }
  function ima(v, k, fora, guiaV) { // gruda num plano do eixo k
    const c = [0, 0, 0].map((_, i) => doc.cx[i] / 2), px = Math.max(.02, Math.abs((() => { const a = proj(c), b = proj(V(...c).addScaledVector(DIR[k], 100)); return Math.hypot(b[0] - a[0], b[1] - a[1]) / 100; })())); let m = null, d0 = 9 / px;
    if (guiaV != null && Math.abs(guiaV - v) < 16 / px) return { v: guiaV, guia: 1 }; for (const q of MOD.planos(doc, res, k, fora)) { const d = Math.abs(q.v - v); if (d < d0) { d0 = d; m = q; } } if (m) return { v: m.v, ref: m.ref }; const s = passoBom(px); return { v: Math.round(v / s) * s };
  }
  const centroDe = (c) => c.map((e) => (e[0] + e[1]) / 2);
  const nomeRef = (r) => (!r ? '' : r.p === 'cx' ? 'na borda' : 'encostada em ' + (MOD.achar(doc, r.p) || {}).nome);
  function alcas() { // alças visíveis agora
    const l = []; if (sk) { if (sk.fechado && sk.dir) { const m = MOD.limites(sk.pts), v = sk.val || 0, p = uv3([(m[0] + m[1]) / 2, (m[2] + m[3]) / 2], sk.pos + v), b = V(...p).addScaledVector(DIR[sk.eixo], sk.dir * 26 / pxPorMm(p) * 1.6); l.push({ t: 'sk', p, q: [b.x, b.y, b.z], k: sk.eixo, cor: LARANJA }); } return l; }
    const s = pecaSel(); if (!s) return l;
    if (s.tipo === 'casca') { if (tool === 'casca' && cascaPronta(s)) { const S = s.dados.secao || GEO.CARRO.secao, [L, P, A] = doc.cx; S.forEach((q, i) => l.push({ t: 'sec', i, p: [L, P / 2 - q[1] * P / 2, q[0] * A], cor: LARANJA })); } return l; }
    const c = res.caixas[s.id], ce = centroDe(c);
    if (arr && arr.editar !== s.id) arr = arr.editar ? null : arr; if (edita === s.id) { const k = s.eixo, perto = olho(cam.az, cam.el).getComponent(k) > 0 ? 1 : 0, [u, v] = PLANO[k]; MOD.abrir(s.ctrl, c[u], c[v]).forEach((q, i) => { const p = [0, 0, 0]; p[k] = c[k][perto]; p[u] = q[0]; p[v] = q[1]; l.push({ t: 'pt', i, p, k, cor: AZUL, s: q[2] }); }); return l; }
    if (tool === 'mover') for (const k of [0, 1, 2]) { const o = olho(cam.az, cam.el); if (Math.abs(o.getComponent(k)) > .93) continue; const b = V(...ce).addScaledVector(DIR[k], 58 / pxPorMm(ce)); l.push({ t: 'mv', p: ce, q: [b.x, b.y, b.z], k, cor: ['#c2382e', '#2c8a4b', AZUL][k] }); }
    if (tool === 'puxar') { const o = olho(cam.az, cam.el); for (const k of [0, 1, 2]) for (const f of [0, 1]) { if ((f ? 1 : -1) * o.getComponent(k) < .12) continue; const p = ce.slice(); p[k] = c[k][f]; const b = V(...p).addScaledVector(DIR[k], (f ? 34 : -34) / pxPorMm(p)); l.push({ t: 'fc', p, q: [b.x, b.y, b.z], k, f, cor: LARANJA }); } }
    return l;
  }
  const cascaPronta = (c) => c && c.dados.topo && c.dados.base && c.dados.meia;
  let edita = null, toque = false;
  function pegarAlca(x, y) { let m = null, d0 = toque ? 26 : 15; for (const a of alcas()) { const p = proj(a.q || a.p), d = Math.hypot(p[0] - x, p[1] - y); let e = d; if (a.q) { const o = proj(a.p), L2 = (p[0] - o[0]) ** 2 + (p[1] - o[1]) ** 2, t = clamp(((x - o[0]) * (p[0] - o[0]) + (y - o[1]) * (p[1] - o[1])) / (L2 || 1), .25, 1.15); e = Math.hypot(o[0] + t * (p[0] - o[0]) - x, o[1] + t * (p[1] - o[1]) - y); } if (e < d0) { d0 = e; m = a; } } return m; }

  const ponteiros = new Map(); let gesto = null;
  const onde = (e) => { const r = sobre.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; };
  function baixar(e) {
    if (!ok3d) return; const [x, y] = onde(e); ponteiros.set(e.pointerId, [x, y]); toque = e.pointerType === 'touch'; try { sobre.setPointerCapture(e.pointerId); } catch (_) {} sobre.focus({ preventScroll: true });
    if (ponteiros.size === 2) { if (arr && arr.antes) { doc = JSON.parse(arr.antes); redesenhar(); } arr = null; const [a, b] = [...ponteiros.values()]; gesto = { d: Math.hypot(a[0] - b[0], a[1] - b[1]), m: [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2], dist: cam.dist }; return; }
    if (anim) { while (anim) anim(1e15); aplicarCam(); } const base = { x, y, x0: x, y0: y, mexeu: false };
    if (e.button === 1 || e.button === 2 || e.altKey || e.shiftKey) { arr = { ...base, t: e.button === 2 || e.altKey ? 'orb' : 'pan' }; return; }
    const a = pegarAlca(x, y); if (a) { iniciarAlca(a, base); return; }
    if (sk) { if (sk.fechado) { arr = { ...base, t: 'orb' }; return; } const c = cursor(x, y); if (!c) return; if (sk.forma === 'ret' || sk.forma === 'circ') { const segundo = !!sk.ini; if (!segundo) ponto(c); arr = { ...base, t: 'forma', segundo }; } else arr = { ...base, t: 'ponto', c }; sk.mao = c; sujo = true; return; }
    const h = acertar(x, y); arr = { ...base, t: 'orb', h, clique: 1 }; if (!h) return; const p = MOD.achar(doc, h.id);
    if (['desenhar', 'cortar', 'girar'].includes(tool)) return;
    if (tool === 'puxar' && p.tipo !== 'casca') { const c = res.caixas[p.id], f = olho(cam.az, cam.el).getComponent(h.eixo) > 0 ? 1 : 0; sel = p.id; redesenhar(); painel(); iniciarAlca({ t: 'fc', p: [h.p.x, h.p.y, h.p.z], k: h.eixo, f }, base); void c; return; }
    if (tool === 'estofar' && (p.tipo === 'prisma' || p.tipo === 'estofo')) { sel = p.id; arr = { ...base, t: 'est', id: p.id, antes: foto(), v0: p.volume || 0 }; if (p.tipo === 'prisma' && (p.cortes || []).length) { recado('Peça com corte não estofa no protótipo.'); arr = null; return; } Object.assign(p, { tipo: 'estofo', mat: 'tecido' }, p.raio == null ? raioBom(p) : {}); redesenhar(); return; }
    if (tool === 'mover' && p.tipo !== 'casca') { if (sel !== p.id) { sel = p.id; edita = null; redesenhar(); painel(); } arr = { ...base, t: 'corpo', id: p.id, antes: foto(), c0: res.caixas[p.id].map((q) => q.slice()), h, k: planoDeArrasto() }; }
  }
  const raioBom = (p) => { const c = res.caixas[p.id].map((e) => e[1] - e[0]), m = Math.min(...c); return { raio: Math.round(clamp(m * .28, 4, 50)), volume: Math.round(clamp(m * .12, 2, 22)), vivo: Math.round(clamp(m * .03, 0, 5)) }; };
  const planoDeArrasto = () => { const o = olho(cam.az, cam.el), a = [0, 1, 2].map((k) => Math.abs(o.getComponent(k))); if (a[2] > .25) return 2; return a[1] >= a[0] ? 1 : 0; };
  function iniciarAlca(a, base) {
    const s = pecaSel(); arr = { ...base, t: a.t, a, antes: foto() }; if (a.t === 'sk') { arr.v0 = sk.val || 0; } else if (a.t === 'mv' || a.t === 'fc') { arr.id = s.id; arr.c0 = res.caixas[s.id].map((q) => q.slice()); arr.fora = MOD.depende(doc, s.id); } else if (a.t === 'pt') { arr.id = s.id; arr.c0 = res.caixas[s.id].map((q) => q.slice()); }
  }
  let aviso = null;
  function mexer(e) {
    if (!ok3d) return; const [x, y] = onde(e); if (ponteiros.has(e.pointerId)) ponteiros.set(e.pointerId, [x, y]);
    if (gesto && ponteiros.size >= 2) { const [a, b] = [...ponteiros.values()], d = Math.hypot(a[0] - b[0], a[1] - b[1]), m = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2]; cam.dist = gesto.dist * gesto.d / (d || 1); pan(m[0] - gesto.m[0], m[1] - gesto.m[1]); gesto.m = m; sujo = true; return; }
    if (!arr) { if (sk && !sk.fechado) { sk.mao = cursor(x, y); sujo = true; } else { const a = pegarAlca(x, y); sobre.style.cursor = a ? 'grab' : ''; pairar = a ? null : ['desenhar', 'cortar', 'girar', 'puxar'].includes(tool) && !sk ? faceSob(x, y) : null; sujo = true; } return; }
    const dx = x - arr.x, dy = y - arr.y; if (Math.hypot(x - arr.x0, y - arr.y0) > (toque ? 8 : 4)) arr.mexeu = true; if (!arr.mexeu) return; arr.x = x; arr.y = y; aviso = null; const tx = x - arr.x0, ty = y - arr.y0;
    if (arr.t === 'orb') { cam.az -= dx * .35; cam.el = clamp(cam.el + dy * .3, -20, 90); if (cam.fov < 20) { const k = cam.dist * Math.tan(rad(cam.fov / 2)); cam.fov = 28; cam.dist = k / Math.tan(rad(14)); } sujo = true; return; }
    if (arr.t === 'pan') { pan(dx, dy); sujo = true; return; }
    if (arr.t === 'forma' || arr.t === 'ponto') { sk.mao = cursor(x, y); sujo = true; return; }
    if (arr.t === 'sk') { const k = sk.eixo, v = arr.v0 + mmNoEixo(arr.a.p, k, tx, ty), i = ima(sk.pos + v, k, null, pass && pass.g.ate); sk.val = i.v - sk.pos; aviso = { p: uv3([0, 0], i.v), txt: i.guia ? 'até o guia' : nomeRef(i.ref) }; previa(); return; }
    if (arr.t === 'est') { const p = MOD.achar(doc, arr.id); p.volume = Math.round(clamp(arr.v0 + (arr.y0 - y) * .25, 0, 80)); redesenhar(); return; }
    if (arr.t === 'mv' || arr.t === 'corpo') {
      const p = MOD.achar(doc, arr.id), c = arr.c0.map((q) => q.slice()), fora = arr.fora || (arr.fora = MOD.depende(doc, arr.id)), ks = arr.t === 'mv' ? [arr.a.k] : [0, 1, 2].filter((k) => k !== arr.k); let d = [0, 0, 0];
      if (arr.t === 'mv') d[arr.a.k] = mmNoEixo(arr.a.p, arr.a.k, tx, ty); else { const P = arr.h.p.getComponent(arr.k), a = noPlano(arr.x0, arr.y0, arr.k, P), b = noPlano(x, y, arr.k, P); if (!a || !b) return; d = [b.x - a.x, b.y - a.y, b.z - a.z]; }
      const tx2 = []; for (const k of ks) { const t = c[k][1] - c[k][0], a = ima(c[k][0] + d[k], k, fora), b = ima(c[k][1] + d[k], k, fora), la = a.ref ? Math.abs(a.v - c[k][0] - d[k]) : 1e9, lb = b.ref ? Math.abs(b.v - c[k][1] - d[k]) : 1e9; const lo = lb < la ? b.v - t : a.v; c[k] = [lo, lo + t]; const r = lb < la ? b.ref : a.ref; if (r) tx2.push(nomeRef(r)); }
      arr.ks = ks; p.rel = p.rel.map((r, k) => (ks.includes(k) ? { t: 'fixa', lado: 0, a: { p: 'cx', s: 0, d: c[k][0] }, m: c[k][1] - c[k][0] } : r)); arr.c = c; aviso = { p: centroDe(c), txt: [...new Set(tx2)].join(', ') }; redesenhar(); return;
    }
    if (arr.t === 'fc') { const { k, f } = arr.a, c = arr.c0.map((q) => q.slice()), i = ima(c[k][f] + mmNoEixo(arr.a.p, k, tx, ty), k, arr.fora); c[k][f] = f ? Math.max(c[k][0] + 1, i.v) : Math.min(c[k][1] - 1, i.v); arr.c = c; const p = MOD.achar(doc, arr.id); p.rel[k] = { t: 'fixa', lado: 0, a: { p: 'cx', s: 0, d: c[k][0] }, m: c[k][1] - c[k][0] }; const pa = centroDe(c); pa[k] = c[k][f]; aviso = { p: pa, txt: Math.round(c[k][1] - c[k][0]) + ' mm' + (i.ref ? ', ' + nomeRef(i.ref) : '') }; redesenhar(); return; }
    if (arr.t === 'pt') { const p = MOD.achar(doc, arr.id), k = p.eixo, [u, v] = PLANO[k], q = noPlano(x, y, k, arr.a.p[k]); if (!q) return; const s = passoBom(pxPorMm(arr.a.p)), o = JSON.parse(arr.antes).pecas.find((z) => z.id === p.id), ab = MOD.abrir(o.ctrl, arr.c0[u], arr.c0[v]); ab[arr.a.i] = [Math.round(q.getComponent(u) / s) * s, Math.round(q.getComponent(v) / s) * s, ab[arr.a.i][2]]; const n = MOD.normalizar(ab), c = MOD.caixaDe(k, n.lim, ...arr.c0[k]); p.ctrl = n.n; arr.c = c; arr.ks = [u, v]; for (const j of [u, v]) p.rel[j] = { t: 'fixa', lado: 0, a: { p: 'cx', s: 0, d: c[j][0] }, m: c[j][1] - c[j][0] }; redesenhar(); return; }
    if (arr.t === 'sec') { const c = pecaSel(), S = (c.dados.secao || GEO.CARRO.secao).map((q) => q.slice()), q = noPlano(x, y, 0, doc.cx[0]); if (!q) return; S[arr.a.i][1] = clamp(Math.abs(doc.cx[1] / 2 - q.y) / (doc.cx[1] / 2), .2, 1); c.dados.secao = S; redesenhar(); }
  }
  let pairar = null;
  function faceSob(x, y) { const h = acertar(x, y); if (h) { const p = MOD.achar(doc, h.id), c = res.caixas[h.id], f = olho(cam.az, cam.el).getComponent(h.eixo) > 0 ? 1 : 0; return { eixo: h.eixo, pos: p.tipo === 'casca' ? (f ? doc.cx[h.eixo] : 0) : h.chato ? h.p.getComponent(h.eixo) : c[h.eixo][f], host: h.id, lado: f, c: p.tipo === 'casca' ? doc.cx.map((t) => [0, t]) : c }; } // fundo da caixa
    const o = olho(cam.az, cam.el); let m = null, t0 = 1e18; for (const k of [0, 1, 2]) { const lado = o.getComponent(k) > 0 ? 0 : 1, pos = lado ? doc.cx[k] : 0, p = noPlano(x, y, k, pos); if (!p) continue; const [u, v] = PLANO[k]; if (p.getComponent(u) < -1 || p.getComponent(u) > doc.cx[u] + 1 || p.getComponent(v) < -1 || p.getComponent(v) > doc.cx[v] + 1) continue; const t = p.distanceTo(camera.position); if (t < t0) { t0 = t; m = { eixo: k, pos, host: null, lado, c: doc.cx.map((t2) => [0, t2]) }; } } return m; }
  function soltar(e) {
    const [x, y] = onde(e); ponteiros.delete(e.pointerId); if (gesto) { if (!ponteiros.size) gesto = null; arr = null; return; } const a = arr; arr = null; aviso = null; if (!a) return; sujo = true;
    if (a.t === 'forma') { const c = cursor(x, y); if (!c) return; if (a.mexeu || a.segundo) { fecharForma(c.q); } return; }
    if (a.t === 'ponto') { ponto(a.mexeu ? cursor(x, y) || a.c : a.c); painelDesenho(); barra(); return; }
    if (a.t === 'sk') { if (!sk) return; if (a.mexeu) concluirPuxar(sk.val || 0); else if (curtinho()) concluirPuxar(pass.g.ate - sk.pos); else if (!$('num').hidden) { $('num').focus(); recado('Arraste a seta, ou digite quantos milímetros e tecle Enter.'); } return; }
    if (a.t === 'orb' && a.clique && !a.mexeu) return clicar(x, y, a.h);
    if (a.t === 'est') { hist.push(a.antes); fut = []; conta.gestos++; conferir({ f: 'estofar', id: a.id }); return tudo(); }
    if (a.t === 'corpo' && !a.mexeu) return; if (!a.mexeu || !a.antes) return;
    if ((a.t === 'mv' || a.t === 'corpo') && a.c) { MOD.mudarCaixa(doc, a.id, a.c, a.ks); } if (a.t === 'fc' && a.c) MOD.mudarCaixa(doc, a.id, a.c, [a.a.k]); if (a.t === 'pt' && a.c) MOD.mudarCaixa(doc, a.id, a.c, a.ks);
    hist.push(a.antes); fut = []; conta.gestos++; if (a.t === 'sec') conferir({ f: 'secao' }); tudo();
  }
  function clicar(x, y, h) {
    conta.gestos++; const p = h && MOD.achar(doc, h.id);
    if (['desenhar', 'cortar', 'girar'].includes(tool)) { const f = faceSob(x, y); if (!f) return recado('Clique numa face de peça ou no fundo da caixa tracejada.'); if (tool === 'cortar' && !f.host) return recado('Clique na peça que vai ser cortada.'); if (forma === 'aberta') forma = 'linha'; comecarDesenho(f); sk.lado = f.lado; redesenhar(); painel(); return; }
    if (tool === 'casca' && p && p.tipo === 'prisma') { marcar(); p.parede = p.parede || (Math.min(...res.caixas[p.id].map((e) => e[1] - e[0])) > 150 ? 3 : 2); if (pass && pass.g.f === 'oco') p.parede = pass.g.parede; sel = p.id; conferir({ f: 'oco', id: p.id }); return tudo(); }
    sel = p ? p.id : null; edita = null; redesenhar(); painel();
  }
  function pan(dx, dy) { const u = acima(cam.az, cam.el), d = V().crossVectors(u, olho(cam.az, cam.el)), k = 2 * cam.dist * Math.tan(rad(cam.fov / 2)) / H; cam.alvo.addScaledVector(d, -dx * k).addScaledVector(u, dy * k); }
  function previa() { // mostra a peça nascendo enquanto puxa
    redesenhar(); if (!sk || !sk.val) return; const k = sk.eixo, de = Math.min(0, sk.val), ate = Math.max(0, sk.val), m = GEO.prisma({ perfil: GEO.suavizar(sk.pts, true, 8), eixo: MOD.EIXOS[k], de, ate }); if (!m.pos.length) return; const b = new THREE.BufferGeometry(); b.setAttribute('position', new THREE.BufferAttribute(m.pos, 3)); b.setAttribute('normal', new THREE.BufferAttribute(m.nor, 3));
    const c = tool === 'cortar' ? LARANJA : '#4f93ec'; previaMat[c] = previaMat[c] || new THREE.MeshStandardMaterial({ color: new THREE.Color(c), transparent: true, opacity: .72, roughness: .7, side: THREE.DoubleSide }); const g = new THREE.Mesh(b, previaMat[c]); g.position.setComponent(k, sk.pos); g.raycast = () => {}; g.renderOrder = 3; grupo.add(g);
  }
  const previaMat = {};

  /* ---------- traço por cima do 3D ---------- */
  function linha(ps, cor, larg, tra, fecha) { if (ps.length < 2) return; ctx.beginPath(); ps.forEach((p, i) => (i ? ctx.lineTo(p[0], p[1]) : ctx.moveTo(p[0], p[1]))); if (fecha) ctx.closePath(); ctx.setLineDash(tra || []); ctx.lineWidth = larg; ctx.strokeStyle = cor; ctx.lineJoin = 'round'; ctx.stroke(); ctx.setLineDash([]); }
  function bola(p, r, cor, cheio) { ctx.beginPath(); ctx.arc(p[0], p[1], r, 0, 7); ctx.fillStyle = cheio ? cor : '#fff'; ctx.fill(); ctx.lineWidth = 2.5; ctx.strokeStyle = cor; ctx.stroke(); }
  function seta(a, b, cor, l = 4) { const n = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1, u = [(b[0] - a[0]) / n, (b[1] - a[1]) / n], s = 13; linha([a, [b[0] - u[0] * 8, b[1] - u[1] * 8]], '#fff', l + 3); linha([a, [b[0] - u[0] * 8, b[1] - u[1] * 8]], cor, l); ctx.beginPath(); ctx.moveTo(b[0] + u[0] * 4, b[1] + u[1] * 4); ctx.lineTo(b[0] - u[0] * s - u[1] * s * .6, b[1] - u[1] * s + u[0] * s * .6); ctx.lineTo(b[0] - u[0] * s + u[1] * s * .6, b[1] - u[1] * s - u[0] * s * .6); ctx.closePath(); ctx.fillStyle = cor; ctx.fill(); }
  function rotulo(t, x, y, cor) { if (!t) return; ctx.font = '600 13px Barlow, system-ui, sans-serif'; const w = ctx.measureText(t).width + 16; x = clamp(x, w / 2 + 4, W - w / 2 - 4); y = clamp(y, 16, H - 16); ctx.beginPath(); ctx.rect(x - w / 2, y - 13, w, 26); ctx.fillStyle = '#fff'; ctx.fill(); ctx.lineWidth = 1.5; ctx.strokeStyle = cor || TINTA; ctx.stroke(); ctx.fillStyle = TINTA; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText(t, x, y + .5); }
  function caixaLinhas(c, cor, larg, tra) { const v = []; for (let i = 0; i < 8; i++) v.push(proj([c[0][i & 1], c[1][(i >> 1) & 1], c[2][(i >> 2) & 1]])); for (const [a, b] of [[0, 1], [1, 3], [3, 2], [2, 0], [4, 5], [5, 7], [7, 6], [6, 4], [0, 4], [1, 5], [2, 6], [3, 7]]) linha([v[a], v[b]], cor, larg, tra); }
  const mm = (x) => Math.round(x * 10) / 10 + '';
  function trazer() { // desenha tudo que fica por cima
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0); ctx.clearRect(0, 0, W, H); const [L, P, A] = doc.cx, esc = getComputedStyle(sobre).color || TINTA;
    if (!sk && (doc.pecas.length === 0 || tool === 'desenhar' || tool === 'girar')) { caixaLinhas(doc.cx.map((t) => [0, t]), esc, 1.2, [6, 6]); if (!doc.pecas.length) { const q = (a, b, t) => { const m = proj(a), n = proj(b); rotulo(t, (m[0] + n[0]) / 2, (m[1] + n[1]) / 2); }; q([0, 0, 0], [L, 0, 0], mm(L)); q([0, 0, 0], [0, P, 0], mm(P)); q([0, 0, 0], [0, 0, A], mm(A)); } }
    if (!sk && pairar && !arr) { const c = pairar.c.map((e) => e.slice()), [u, v] = PLANO[pairar.eixo], f = [[0, 0], [1, 0], [1, 1], [0, 1]].map(([a, b]) => { const p = [0, 0, 0]; p[pairar.eixo] = pairar.pos; p[u] = c[u][a]; p[v] = c[v][b]; return proj(p); }); ctx.beginPath(); f.forEach((p, i) => (i ? ctx.lineTo(p[0], p[1]) : ctx.moveTo(p[0], p[1]))); ctx.closePath(); ctx.fillStyle = 'rgba(27,102,201,.16)'; ctx.fill(); linha(f, AZUL, 2, null, true); }
    if (sk) desenhoPorCima();
    const s = pecaSel(); if (s && !sk && s.tipo !== 'casca' && tool === 'mover' && !edita) { const c = res.caixas[s.id], ce = centroDe(c); [0, 1, 2].forEach((k) => { const r = s.rel[k], liga = []; if (r.t === 'estica') liga.push([0, r.a], [1, r.b]); else if (r.t === 'fixa') liga.push([r.lado ? 1 : 0, r.a]); for (const [f, q] of liga) if (q && !q.d) { const p = ce.slice(); p[k] = c[k][f]; bola(proj(p), 4.5, AZUL, true); } }); }
    for (const a of alcas()) { const p = proj(a.p); if (a.q) { const q = proj(a.q); seta(p, q, a.cor, a.t === 'sk' ? 6 : 4); if (a.t === 'sk') rotulo(sk.val ? mm(Math.abs(sk.val)) : curtinho() ? 'clique' : 'puxe', q[0] + 44, q[1], LARANJA); } else bola(p, a.t === 'sec' ? 8 : 6, a.cor); }
    if (s && s.tipo === 'casca' && tool === 'casca' && cascaPronta(s)) { const S = s.dados.secao || GEO.CARRO.secao; for (const d of [-1, 1]) linha(S.map((q) => proj([L, P / 2 + d * q[1] * P / 2, q[0] * A])), LARANJA, 2, d > 0 ? [5, 5] : null); }
    if (aviso && arr && aviso.txt) { const p = proj(aviso.p); rotulo(aviso.txt, p[0], p[1] - 34, AZUL); }
  }
  function desenhoPorCima() {
    const P = (q, pos) => proj(uv3(q, pos)), g = pass && pass.g.ctrl ? pass.g : null, ab = sk.forma === 'aberta';
    if (pass && pass.g.f === 'linha' || (!pass && ab)) { const c = ROT.casca(doc); if (c) for (const q of ['topo', 'base']) if (c.dados[q] && sk.eixo === 1) linha(GEO.suavizar(c.dados[q].map((z) => [z[0] * doc.cx[0], z[1] * doc.cx[2], z[2]]), false, 8).map((z) => P(z)), AZUL, 3); if (sk.eixo === 2) linha([P([0, doc.cx[1] / 2]), P([doc.cx[0], doc.cx[1] / 2])], LARANJA, 1.5, [8, 4, 2, 4]); }
    { const [u, v] = PLANO[sk.eixo]; linha([[0, 0], [doc.cx[u], 0], [doc.cx[u], doc.cx[v]], [0, doc.cx[v]]].map((q) => P(q)), '#7b8784', 1.2, [6, 6], true); }
    if (g && !sk.fechado) { linha(GEO.suavizar(g.ctrl, !ab, 8).map((q) => P(q)), LARANJA, 2, [7, 5], !ab); g.ctrl.forEach((q, i) => { if (!(sk.guias && sk.guias.has(i)) && g.forma !== 'circ') bola(P(q), 5, LARANJA); }); if (g.forma === 'circ') bola(P([g.ctrl[1][0], g.ctrl[0][1]]), 5, LARANJA);
      const n = sk.pts.length, todos = g.ctrl.map((q) => P(q)), meio = [0, 1].map((k) => todos.reduce((t, p) => t + p[k], 0) / todos.length), fora = (p, t) => { const d = [p[0] - meio[0], p[1] - meio[1]], h = Math.hypot(...d) || 1; rotulo(t, p[0] + d[0] / h * 58, p[1] + (d[1] / h * 30 || -24), LARANJA); };
      if (g.ctrl[n] && (g.forma === 'linha' || ab) && !sk.ini) { bola(todos[n], 7, LARANJA, true); fora(todos[n], n ? String(n + 1) : 'comece aqui'); }
      else if (g.forma === 'circ') { const c = P([g.ctrl[1][0], g.ctrl[0][1]]); rotulo(sk.ini ? 'até a borda' : 'arraste daqui', c[0], c[1] - 24, LARANJA); } else if (g.forma === 'ret') { if (!sk.ini) { bola(todos[0], 7, LARANJA, true); fora(todos[0], 'arraste daqui'); } fora(todos[2], 'até aqui'); } }
    if (g && sk.fechado && g.ate != null) { const pf = GEO.suavizar(g.ctrl, true, 6); linha(pf.map((q) => P(q, g.ate)), LARANJA, 2, [7, 5], true); for (const q of g.ctrl.length < 7 ? g.ctrl : g.ctrl.filter((_, i) => i % 3 === 0)) linha([P(q, g.pos), P(q, g.ate)], LARANJA, 1.4, [4, 5]); }
    const e = tool === 'girar' || (pass && pass.g.f === 'girar') ? eixoGiro() : null; if (e) { const a = e.centro.slice(), b = e.centro.slice(), t = doc.cx[e.eixo]; a[e.eixo] = e.centro[e.eixo] - t * .12; b[e.eixo] = Math.min(t * 1.1, e.centro[e.eixo] + t * .5); linha([proj(a), proj(b)], LARANJA, 2.5, [10, 4, 2, 4]); const p = proj(a); rotulo('eixo', p[0], p[1] + 14, LARANJA); }
    let pts = sk.pts, m = sk.mao; if (!sk.fechado && m && pts.length) { if (sk.ini) { pts = deDois(sk.forma, sk.ini, m.q); } else pts = pts.concat([m.q]); }
    if (pts.length > 1) { const cv = pts.length > 2 || ab ? GEO.suavizar(pts, sk.fechado || !!sk.ini, 8) : pts, pr = cv.map((q) => P(q)); if (sk.fechado || sk.ini) { ctx.beginPath(); pr.forEach((p, i) => (i ? ctx.lineTo(p[0], p[1]) : ctx.moveTo(p[0], p[1]))); ctx.closePath(); ctx.fillStyle = 'rgba(27,102,201,.22)'; ctx.fill(); } linha(pr, AZUL, 3, null, sk.fechado || !!sk.ini); }
    if (!sk.ini || sk.forma !== 'circ') pts.forEach((q) => bola(P(q), 4.5, AZUL)); if (m && !sk.fechado) { const p = P(m.q); bola(p, m.fecha || m.guia >= 0 ? 8 : 5, m.fecha || m.guia >= 0 ? LARANJA : AZUL);
      if (sk.ini) { const l = MOD.limites(pts); rotulo(sk.forma === 'circ' ? 'Ø ' + mm(l[1] - l[0]) : mm(l[1] - l[0]) + ' × ' + mm(l[3] - l[2]), p[0], p[1] + 28, AZUL); } else if (sk.pts.length) { const u = sk.pts[sk.pts.length - 1]; if (!g) rotulo(m.fecha ? 'fechar' : mm(Math.hypot(u[0] - m.q[0], u[1] - m.q[1])), p[0], p[1] + 26, AZUL); } }
  }

  /* ---------- medida digitada ---------- */
  function digitado(txt) {
    const n = (String(txt).match(/\d+(?:[.,]\d+)?/g) || []).map((v) => parseFloat(v.replace(',', '.'))); if (!n.length || !sk) return;
    if (sk.fechado) return concluirPuxar(n[0] * (sk.val ? Math.sign(sk.val) : sk.dir));
    if (sk.forma === 'ret' || sk.forma === 'circ') { const a = sk.ini || (sk.mao && sk.mao.q); if (!a) return recado('Clique primeiro no ponto de começo.'); sk.ini = a; const m = sk.mao ? sk.mao.q : a, sx = m[0] < a[0] ? -1 : 1, sy = m[1] < a[1] ? -1 : 1; fecharForma(sk.forma === 'circ' ? [a[0] + n[0] / 2, a[1]] : [a[0] + sx * n[0], a[1] + sy * (n[1] || n[0])]); return; }
    const u = sk.pts[sk.pts.length - 1]; if (!u || !sk.mao) return recado('Clique no primeiro ponto e aponte a direção.'); const d = [sk.mao.q[0] - u[0], sk.mao.q[1] - u[1]], t = Math.hypot(...d) || 1; ponto({ q: [u[0] + d[0] / t * n[0], u[1] + d[1] / t * n[0], sk.mao.q[2]] }); sujo = true;
  }

  /* ---------- painel ---------- */
  const el = (h) => { const d = document.createElement('div'); d.innerHTML = h; return d.firstElementChild; }, esc = (t) => String(t).replace(/[&<>"']/g, (c) => '&#' + c.charCodeAt(0) + ';');
  let recT; function recado(t) { dica = t; $('recado').textContent = t; $('recado').hidden = false; clearTimeout(recT); recT = setTimeout(() => { $('recado').hidden = true; }, 5200); }
  function barra() {
    document.querySelectorAll('#ferramentas button').forEach((b) => b.setAttribute('aria-pressed', b.dataset.f === tool)); document.querySelectorAll('#objetos button').forEach((b) => b.setAttribute('aria-pressed', b.dataset.o === doc.exemplo)); $('desfazer').disabled = !hist.length && !(sk && sk.pts.length); $('refazer').disabled = !fut.length;
  }
  function trocarFerr(f) { tool = f; edita = null; if (sk) { sk = null; if (ok3d) vista('3d'); } if (forma === 'aberta' || forma === 'circ' && f === 'girar') forma = f === 'girar' ? 'linha' : 'ret'; if (f === 'girar') forma = 'linha'; pairar = null; redesenhar(); painel(); barra(); }
  function painelDesenho() {
    const d = $('desenho'); const on = !!sk || ['desenhar', 'cortar', 'girar'].includes(tool); d.hidden = !on; if (!on) return; const livre = !pass || !pass.g.forma; $('formas').hidden = !livre || tool === 'girar' || !!(sk && sk.fechado); document.querySelectorAll('#formas button').forEach((b) => b.setAttribute('aria-pressed', b.dataset.m === forma)); $('rcurva').hidden = !(livre && forma === 'linha' && !(sk && sk.fechado));
    const c = ROT.casca(doc), nc = sk && sk.fechado && !pass && c && sk.host === c.id; $('nacasca').hidden = !nc; $('atefim').hidden = !(sk && sk.fechado && !nc && tool === 'cortar'); $('concluir').hidden = !(sk && !sk.fechado && (sk.forma === 'linha' || sk.forma === 'aberta') && sk.pts.length > 1); $('cancelar').hidden = !(sk && (sk.pts.length || !pass)); $('num').hidden = $('numok').hidden = !sk || nc || sk.forma === 'aberta' || tool === 'girar';
    $('num').placeholder = sk ? (sk.fechado ? 'quanto puxar, mm' : sk.forma === 'ret' ? 'largura × altura' : sk.forma === 'circ' ? 'diâmetro, mm' : 'comprimento, mm') : ''; $('frase').textContent = !sk ? 'Clique numa face' + (tool === 'cortar' ? ' da peça' : ' ou no fundo da caixa') : sk.fechado ? (nc ? 'O que é este desenho?' : tool === 'cortar' ? 'Empurre a seta para dentro' : 'Puxe a seta laranja') : sk.forma === 'ret' ? 'Arraste de canto a canto' : sk.forma === 'circ' ? 'Arraste do centro para fora' : 'Clique nos pontos';
  }
  function painel() {
    painelDesenho(); const R = $('roteiro'), D = ROT[doc.exemplo], n = D.passos.length;
    if (pass) R.innerHTML = `<p class="conta">Passo ${doc.passo + 1} de ${n}</p><div class="trilho"><i style="width:${doc.passo / n * 100}%"></i></div><h2>${esc(pass.st.t)}</h2><p>${esc(pass.st.x)}</p><div class="linha"><button id="pormim">Fazer por mim</button>${['secao', 'medida'].includes(pass.g.f) ? '<button id="pular" class="leve">Seguir sem mexer</button>' : ''}</div>`;
    else if (n) { const t = Math.max(1, Math.round((Date.now() - conta.t0) / 60000)); R.innerHTML = `<p class="conta">Roteiro completo</p><div class="trilho"><i style="width:100%"></i></div><h2>${esc(D.nome)} pronto</h2><p>Continue mexendo: mude medidas, arraste peças, troque cores. Depois comece outro objeto, lá em cima.</p><p class="menor" id="resumo">${esc(resumo(t))}</p><div class="linha"><button id="copiar">Copiar resultado</button></div>`; }
    else R.innerHTML = `<h2>Comece do vazio</h2><p>Escolha <b>Desenhar</b>, clique no fundo da caixa tracejada e desenhe. Depois puxe. Não há guia aqui: é você e as ferramentas.</p><p class="menor">${doc.pecas.length} ${doc.pecas.length === 1 ? 'peça' : 'peças'}, ${conta.gestos} gestos</p>`;
    const b = $('pormim'); if (b) b.onclick = fazerPorMim; const q = $('pular'); if (q) q.onclick = () => { marcar(); avancar(); tudo(); }; const cp = $('copiar'); if (cp) cp.onclick = () => { const t = $('resumo').textContent; (navigator.clipboard ? navigator.clipboard.writeText(t) : Promise.reject()).then(() => { cp.textContent = 'Copiado'; }, () => { cp.textContent = 'Selecione e copie o texto acima'; }); };
    medidas(); painelPeca(); lista(); barra();
  }
  const resumo = (t) => `${ROT[doc.exemplo].nome}: ${conta.gestos} gestos, ${conta.ajuda} passos feitos pelo botão, ${conta.desfez} desfeitos, uns ${t} min.`;
  function medidas() { const N = doc.exemplo === 'carro' ? ['Comprimento', 'Largura', 'Altura'] : NOME_EIXO, er = Object.keys(res.erros || {}); document.querySelectorAll('#medidas .med').forEach((d, k) => { const base = ROT[doc.exemplo].cx[k]; d.querySelector('span').textContent = N[k]; const i = d.querySelector('input[type=number]'), r = d.querySelector('input[type=range]'); if (document.activeElement !== i) i.value = Math.round(doc.cx[k]); r.min = Math.round(base * .6); r.max = Math.round(base * 1.5); if (document.activeElement !== r) r.value = doc.cx[k]; d.classList.toggle('pede', !!(pass && pass.g.f === 'medida' && pass.g.cx[k] !== doc.cx[k])); }); $('naocabe').hidden = !er.length; $('naocabe').textContent = er.length ? 'Não cabe nesta medida: ' + er.map((i) => (MOD.achar(doc, i) || {}).nome).join(', ') + '.' : ''; }
  let medAntes = null; function medir(k, v, fimM) { v = clamp(Math.round(v) || 0, 20, 12000); if (medAntes == null) medAntes = foto(); if (doc.cx[k] !== v) { doc.cx[k] = v; redesenhar(); medidas(); lista(); } if (fimM) { const mudou = medAntes !== foto(); if (mudou) { hist.push(medAntes); fut = []; conta.gestos++; conferir({ f: 'medida' }); if (pass && pass.g.ctrl) abrirPasso(); } medAntes = null; if (mudou) tudo(); } }
  function amostras(l, atual, pega) { return l.map(([c, n]) => `<button class="cor" style="background:${c}" aria-label="${n}" title="${n}" aria-pressed="${c === atual}" data-${pega}="${c}"></button>`).join(''); }
  function painelPeca() {
    const d = $('peca'), p = pecaSel(); d.hidden = !p; if (!p) return; const casca = p.tipo === 'casca'; let h = `<h3><input id="nome" value="${esc(p.nome)}" aria-label="Nome da peça"></h3>`;
    if (casca) { h += `<div class="linha">${cascaPronta(p) ? '<button id="secao" class="leve">Ajustar corte de frente</button>' : ''}</div><p class="menor">Linhas da carroceria</p><div class="linha">${linhasCasca(p)}</div><p class="menor">Pintura</p><div class="linha">${amostras(PINTURAS, doc.pintura || PINTURAS[0][0], 'pintura')}</div>`; }
    else {
      const c = res.caixas[p.id]; h += '<div class="rels">' + [0, 1, 2].map((k) => { const r = MOD.dizRelacao(doc, p, k); return `<div><span>${NOME_EIXO[k]}</span><input type="number" data-tam="${k}" value="${Math.round((c[k][1] - c[k][0]) * 10) / 10}" ${p.rel[k].t === 'estica' || p.rel[k].t === 'caixa' ? 'disabled' : ''} aria-label="${NOME_EIXO[k]} da peça"><button data-rel="${k}" class="selo" title="Trocar relação">${r.curto}</button><small>${esc(r.longo)}</small></div>`; }).join('') + '</div>';
      const ult = p.cortes && p.cortes.length; if (tool === 'repetir' || p.rep || p.esp) { const ct = ult && (pass ? pass.g.corte != null : true), rp = (pass && pass.g.rep) || (ct && p.cortes[ult - 1].rep) || p.rep || { ax: 0, n: 3, folga: 4, margem: 0, acompanha: true }; h += `<div class="rep"><p class="menor">Repetir</p>${ct ? `<label class="marca"><input type="checkbox" id="nocorte" ${pass && pass.g.corte != null ? 'checked' : ''}> no último corte</label>` : ''}<div class="linha"><label>Quantos <input type="number" id="qn" min="1" max="200" value="${rp.n || 3}"></label><label>Folga <input type="number" id="qf" min="0" value="${rp.folga == null ? 4 : rp.folga}"></label><label>Sentido <select id="qe">${NOME_EIXO.map((t, k) => `<option value="${k}" ${k === (rp.ax || 0) ? 'selected' : ''}>${t}</option>`).join('')}</select></label><label>Margem <input type="number" id="qm" min="0" value="${rp.margem || 0}"></label></div><label class="marca"><input type="checkbox" id="qa" checked> A quantidade acompanha a medida</label><div class="linha"><button id="dividir">Dividir</button><button id="novao">Repetir no vão</button>${ROT.casca(doc) ? '<button id="caixas">Uma em cada caixa de roda</button>' : ''}</div><div class="linha"><button id="espx" class="leve" aria-pressed="${!!(p.esp && p.esp[0])}">Espelhar esquerda e direita</button><button id="espy" class="leve" aria-pressed="${!!(p.esp && p.esp[1])}">Espelhar frente e fundo</button></div></div>`; }
      if (p.tipo === 'estofo') h += [['raio', 'Borda macia', 120], ['volume', 'Estufado', 80], ['vivo', 'Cordão', 12]].map(([k, t, m]) => `<label class="desl">${t}<input type="range" data-est="${k}" min="0" max="${m}" value="${p[k] || 0}"></label>`).join('');
      if (p.parede) h += `<label class="desl">Parede, mm<input type="number" id="parede" min="1" max="100" value="${p.parede}"></label>`;
      h += `<p class="menor">${p.mat === 'tecido' ? 'Tecido de todo o estofado' : 'Material'}</p><div class="linha">${p.mat === 'tecido' ? amostras(TECIDOS, doc.tecido, 'tecido') : ''}<select id="mat" aria-label="Material">${Object.entries(MATS).map(([k, t]) => `<option value="${k}" ${k === p.mat ? 'selected' : ''}>${t}</option>`).join('')}</select></div><div class="linha">${p.tipo !== 'giro' ? `<button id="editar" class="leve" aria-pressed="${edita === p.id}">Mexer no desenho</button>` : ''}<button id="apagar" class="leve">Apagar</button></div>`;
    }
    d.innerHTML = h; const on = (i, f) => { const b = $(i); if (b) b.onclick = f; }, mud = (f) => () => { marcar(); f(); tudo(); };
    $('nome').onchange = (e) => { marcar(); p.nome = e.target.value.slice(0, 40) || 'Peça'; tudo(); }; d.querySelectorAll('[data-rel]').forEach((b) => (b.onclick = mud(() => MOD.trocarRelacao(doc, p.id, +b.dataset.rel)))); d.querySelectorAll('[data-tam]').forEach((i) => (i.onchange = () => { const k = +i.dataset.tam, v = Math.max(1, parseFloat(i.value) || 1); marcar(); if (p.rel[k].m != null) p.rel[k].m = v; tudo(); }));
    d.querySelectorAll('[data-est]').forEach((i) => { let a = null; i.oninput = () => { a = a || foto(); p[i.dataset.est] = +i.value; redesenhar(); }; i.onchange = () => { if (a) { hist.push(a); fut = []; a = null; } tudo(); }; }); d.querySelectorAll('[data-tecido]').forEach((b) => (b.onclick = mud(() => { doc.tecido = b.dataset.tecido; }))); d.querySelectorAll('[data-pintura]').forEach((b) => (b.onclick = mud(() => { doc.pintura = b.dataset.pintura; })));
    d.querySelectorAll('[data-linha]').forEach((b) => (b.onclick = () => abrirLinha(b.dataset.linha))); const m = $('mat'); if (m) m.onchange = () => { marcar(); p.mat = m.value; tudo(); }; const pa = $('parede'); if (pa) pa.onchange = () => { marcar(); p.parede = Math.max(0, +pa.value || 0); tudo(); };
    on('secao', () => { tool = 'casca'; barra(); irSecao(); sujo = true; }); on('apagar', () => { marcar(); MOD.apagar(doc, p.id); sel = null; tudo(); }); on('editar', () => { edita = edita === p.id ? null : p.id; tool = 'mover'; if (edita && ok3d) { const [a, e, f] = VISTAS[p.eixo === 1 ? 'frente' : p.eixo === 2 ? 'cima' : 'lado'], c = res.caixas[p.id]; irPara(caber(a, e, f, 1.5, c)); } sujo = true; painel(); });
    const rep = (modo) => () => { const v = (i) => Math.max(0, parseFloat($(i).value) || 0), r = { modo, ax: +$('qe').value, n: Math.max(1, Math.round(v('qn'))) }; if (modo === 'dividir') r.folga = v('qf'); else { r.margem = v('qm'); r.acompanha = $('qa').checked; } marcar(); const nc = $('nocorte') && $('nocorte').checked; if (nc) { if (modo !== 'dividir') { hist.pop(); return recado('No corte, use Dividir.'); } p.cortes[p.cortes.length - 1].rep = r; } else MOD.repetir(doc, p.id, r); conferir({ f: 'repetir', modo, id: p.id }); tudo(); };
    on('dividir', rep('dividir')); on('novao', rep('vao')); on('caixas', () => { marcar(); MOD.repetir(doc, p.id, p.rep && p.rep.modo === 'caixas' ? null : { modo: 'caixas' }); conferir({ f: 'repetir', modo: 'caixas', id: p.id }); tudo(); });
    const esp = (k) => () => { marcar(); p.esp = p.esp || [0, 0]; p.esp[k] = p.esp[k] ? 0 : 1; conferir({ f: 'espelhar', id: p.id }); tudo(); }; on('espx', esp(0)); on('espy', esp(1));
  }
  const linhasCasca = (c) => [['topo', 'Teto'], ['base', 'Linha de baixo'], ['meia', 'Largura']].map(([q, t]) => `<button class="leve" data-linha="${q}">${c && c.dados[q] ? 'Refazer: ' : 'Desenhar: '}${t}</button>`).join('');
  function abrirLinha(q) { tool = 'casca'; forma = 'aberta'; comecarDesenho({ eixo: q === 'meia' ? 2 : 1, pos: q === 'meia' ? doc.cx[2] / 2 : doc.cx[1] / 2 }); sk.qual = q; redesenhar(); painel(); barra(); if (q === 'meia') recado('Desenhe só a metade de baixo, a partir da linha laranja do meio.'); }
  function lista() { const l = MOD.lista(doc), t = $('lista'); t.innerHTML = l.length ? l.map((x) => `<button data-p="${x.id || ''}" aria-pressed="${x.id === sel}"><b>${esc(x.nome)}</b><span>${x.q} ×</span><small>${x.med}</small></button>`).join('') : '<p class="menor">Nada ainda.</p>'; t.querySelectorAll('button').forEach((b) => (b.onclick = () => { const c = ROT.casca(doc); sel = b.dataset.p || (c && c.id); edita = null; if (sk && !pass) sk = null; redesenhar(); painel(); })); const cs = $('carroceria'); cs.hidden = !(tool === 'casca' && !pass && !ROT.casca(doc)); }

  /* ---------- ligar tudo ---------- */
  let dpr = 1;
  function medirTela() { const r = sobre.parentElement.getBoundingClientRect(); W = Math.max(50, r.width || 800); H = Math.max(50, r.height || 500); dpr = Math.min(2, window.devicePixelRatio || 1); sobre.width = W * dpr; sobre.height = H * dpr; if (ok3d) { rend.setPixelRatio(dpr); rend.setSize(W, H, false); } sujo = true; }
  function quadro(t) { if (anim) anim(t); if (sujo && ok3d) { sujo = false; aplicarCam(); rend.render(cena, camera); trazer(); } requestAnimationFrame(quadro); }
  function teclas(e) {
    const c = e.target, campo = c && /INPUT|SELECT|TEXTAREA/.test(c.tagName); if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') { if (campo && c.id !== 'num') return; e.preventDefault(); e.shiftKey ? refazer() : desfazer(); return; } if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'y') { e.preventDefault(); refazer(); return; } if (e.ctrlKey || e.metaKey || e.altKey) return;
    if (e.key === 'Escape') { if (sk) { cancelar(); } else { sel = null; edita = null; redesenhar(); painel(); } c.blur && campo && c.blur(); return; } if (campo) return;
    if (e.key === 'Enter' && sk && !sk.fechado && sk.pts.length > 1) return fechar(); if (e.key === 'Backspace' && sk) { e.preventDefault(); return desfazer(); } if (e.key === 'Delete' && sel) { marcar(); MOD.apagar(doc, sel); sel = null; return tudo(); } if (/^\d$/.test(e.key) && sk && !$('num').hidden) { e.preventDefault(); $('num').value = e.key; $('num').focus(); return; }
    const f = FERR.find((q) => q[2].toLowerCase() === e.key.toLowerCase()); if (f) trocarFerr(f[0]);
  }
  function cancelar() { if (pass && pass.g.ctrl) { comecarDesenho({ eixo: sk.eixo, pos: sk.pos, host: sk.host }); } else { sk = null; if (ok3d) vista('3d'); } redesenhar(); painel(); }
  function ligar() {
    $('ferramentas').innerHTML = FERR.map(([f, n, t, d]) => `<button data-f="${f}" title="${d} (${t})"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="${ICO[f]}"/></svg><span>${n}</span></button>`).join(''); $('objetos').innerHTML = ['sofa', 'split', 'carro', 'livre'].map((o) => `<button data-o="${o}">${ROT[o].nome}</button>`).join('');
    $('ferramentas').onclick = (e) => { const b = e.target.closest('button'); if (b) { trocarFerr(b.dataset.f); recado(FERR.find((q) => q[0] === b.dataset.f)[3]); } }; $('objetos').onclick = (e) => { const b = e.target.closest('button'); if (b) { salvar(); abrir(b.dataset.o); } };
    $('vistas').onclick = (e) => { const b = e.target.closest('button'); if (b && ok3d) vista(b.dataset.v); }; $('formas').onclick = (e) => { const b = e.target.closest('button'); if (b) { forma = b.dataset.m; if (sk && !sk.fechado) { sk.forma = forma; sk.pts = []; sk.ini = null; } painel(); sujo = true; } };
    $('desfazer').onclick = desfazer; $('refazer').onclick = refazer; $('recomecar').onclick = () => { $('certeza').hidden = false; $('simrec').focus(); }; $('simrec').onclick = () => { $('certeza').hidden = true; const x = doc.exemplo; abrir(x, true); }; $('naorec').onclick = () => { $('certeza').hidden = true; };
    $('concluir').onclick = () => sk && fechar(); $('cancelar').onclick = () => sk && cancelar(); $('atefim').onclick = () => { if (!sk) return; const al = alvoCorte(sk.pos, sk.pos + sk.dir * 50), c = al && res.caixas[al.id][sk.eixo]; if (!c) return recado('Não há peça aqui para cortar.'); concluirPuxar(pass && pass.g.f === 'cortar' ? pass.g.ate - sk.pos : sk.dir > 0 ? c[1] + 6 - sk.pos : c[0] - 6 - sk.pos); };
    $('nacasca').onclick = (e) => { const b = e.target.closest('button'); if (b && sk) naCasca(b.dataset.c); }; const nv = () => { digitado($('num').value); $('num').value = ''; }; $('num').onkeydown = (e) => { if (e.key === 'Enter') { e.preventDefault(); nv(); sobre.focus({ preventScroll: true }); } }; $('numok').onclick = nv; $('carroceria').onclick = (e) => { const b = e.target.closest('button'); if (b) abrirLinha(b.dataset.linha); };
    document.querySelectorAll('#medidas .med').forEach((d, k) => { const i = d.querySelector('input[type=number]'), r = d.querySelector('input[type=range]'); i.onchange = () => medir(k, +i.value, true); let fila = 0; r.oninput = () => { if (fila) return; fila = requestAnimationFrame(() => { fila = 0; medir(k, +r.value, false); }); }; r.onchange = () => { if (fila) { cancelAnimationFrame(fila); fila = 0; } medir(k, +r.value, true); }; });
    sobre.addEventListener('pointerdown', baixar); sobre.addEventListener('pointermove', mexer); sobre.addEventListener('pointerup', soltar); sobre.addEventListener('pointercancel', (e) => { ponteiros.delete(e.pointerId); if (arr && arr.antes) { doc = JSON.parse(arr.antes); redesenhar(); } arr = null; gesto = null; }); sobre.addEventListener('contextmenu', (e) => e.preventDefault()); sobre.addEventListener('dblclick', () => { if (sk && !sk.fechado && !pass && sk.forma === 'linha' && sk.pts.length > 2) fechar(); });
    sobre.addEventListener('wheel', (e) => { e.preventDefault(); cam.dist = clamp(cam.dist * Math.exp(clamp(e.deltaY, -120, 120) * .0016), 60, 3e5); sujo = true; }, { passive: false }); window.addEventListener('keydown', teclas); const ro = new ResizeObserver(medirTela); ro.observe(sobre.parentElement);
  }
  function comecar(s) {
    try { iniciar3d(); } catch (e) { ok3d = false; $('sem3d').hidden = false; } ligar(); medirTela(); let ex = 'sofa'; try { ex = localStorage.getItem(CHAVE + 'ultimo') || 'sofa'; } catch (_) {} if (!ROT[ex] || !ROT[ex].passos) ex = 'sofa'; abrir(ex); if (s && s.doc && ROT[s.doc.exemplo]) { doc = s.doc; abrirPasso(); tudo(); }
    $('carregando').hidden = true; requestAnimationFrame(quadro);
  }
  comecar();
  window.PROTO = { get doc() { return doc; }, get sk() { return sk; }, get pass() { return pass; }, get tool() { return tool; }, get conta() { return conta; }, get hist() { return hist.length; }, proj, alcas: () => { aplicarCam(); return alcas(); }, uv3, assentar() { let n = 0; while (anim && n++ < 9) anim(1e15); aplicarCam(); trazer(); }, cena: () => grupo, get camera() { return camera; }, get cam() { return cam; } };
})();
