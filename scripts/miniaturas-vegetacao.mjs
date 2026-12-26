#!/usr/bin/env node
/**
 * Gera as miniaturas da biblioteca de vegetação (`apps/web/public/miniaturas-vegetacao/<especie>.webp`) a partir do
 * modelo completo e das texturas de cada espécie: a imagem da lista é a própria planta, não um desenho.
 *
 * Uso: com `npm run dev` no ar, `node scripts/miniaturas-vegetacao.mjs [url] [especie...]`. Rode de novo quando o modelo, a textura ou
 * o catálogo de uma espécie mudar (`miniaturasVegetacao.test.ts` cobra que toda espécie tenha imagem).
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';

const raiz = join(dirname(fileURLToPath(import.meta.url)), '..');
const destino = join(raiz, 'apps/web/public/miniaturas-vegetacao');
const url = process.argv[2] ?? 'http://localhost:5173/';
const so = process.argv.slice(3);
mkdirSync(destino, { recursive: true });

const navegador = await chromium.launch({ channel: 'chrome', args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const pagina = await navegador.newPage();
// Uma imagem do próprio servidor: mesma origem dos módulos, sem carregar o programa.
await pagina.goto(new URL('/casa-exemplo.jpg', url).href);
await pagina.addScriptTag({ type: 'module', content: `
  import * as THREE from '/@id/three';
  import { CATALOGO_VEGETACAO } from '/@fs${raiz}/packages/render/src/vegetacao/catalogo.ts';
  import { gerarMalhaVegetacao } from '/@fs${raiz}/packages/render/src/vegetacao/gerador.ts';
  import { corDoSlot, texturaDoSlot } from '/@fs${raiz}/packages/render/src/vegetacao/coresTexturas.ts';
  const LADO = 256, SOBRA = 3;
  const r = new THREE.WebGLRenderer({ alpha: true, antialias: true, preserveDrawingBuffer: true });
  r.setSize(LADO * SOBRA, LADO * SOBRA);
  r.shadowMap.enabled = true;
  r.shadowMap.type = THREE.PCFSoftShadowMap;
  const carregador = new THREE.TextureLoader();
  window.especies = CATALOGO_VEGETACAO.map((e) => e.id);
  window.miniatura = async (id) => {
    const sp = CATALOGO_VEGETACAO.find((e) => e.id === id);
    const m = gerarMalhaVegetacao({ especieId: id, variacao: 0, idade: 'adulta' });
    const g = m.lod0;
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(g.positions, 3));
    geo.setAttribute('normal', new THREE.BufferAttribute(g.normals, 3));
    geo.setAttribute('uv', new THREE.BufferAttribute(g.uvs, 2));
    geo.setIndex(new THREE.BufferAttribute(g.indices, 1));
    const mats = [];
    for (const [i, grupo] of g.groups.entries()) {
      geo.addGroup(grupo.start, grupo.count, i);
      const uri = texturaDoSlot(sp, grupo.slot);
      const map = uri ? await carregador.loadAsync('/' + uri) : null;
      if (map) { map.colorSpace = THREE.SRGBColorSpace; map.wrapS = map.wrapT = THREE.RepeatWrapping; map.anisotropy = 8; }
      const recorte = grupo.slot === 'folha' || grupo.slot === 'flor';
      mats.push(new THREE.MeshLambertMaterial({ color: map ? '#fff' : corDoSlot(sp, grupo.slot), map, side: recorte ? THREE.DoubleSide : THREE.FrontSide, alphaTest: recorte ? sp.alphaCutoff : 0 }));
    }
    const planta = new THREE.Mesh(geo, mats);
    planta.castShadow = planta.receiveShadow = true;
    const cena = new THREE.Scene();
    cena.add(planta, new THREE.HemisphereLight('#ffffff', '#a3a890', 3));
    const caixa = new THREE.Box3().setFromObject(planta);
    const esfera = caixa.getBoundingSphere(new THREE.Sphere());
    const sol = new THREE.DirectionalLight('#fff4e0', 3.4);
    sol.position.copy(esfera.center).add(new THREE.Vector3(-0.5, -0.8, 1.1).multiplyScalar(esfera.radius * 2));
    sol.target.position.copy(esfera.center);
    sol.castShadow = true;
    sol.shadow.mapSize.set(2048, 2048);
    sol.shadow.bias = -0.0008;
    sol.shadow.normalBias = esfera.radius * 0.004;
    Object.assign(sol.shadow.camera, { left: -esfera.radius, right: esfera.radius, top: esfera.radius, bottom: -esfera.radius, near: 0.01, far: esfera.radius * 6 });
    cena.add(sol, sol.target);
    // Enquadramento justo: a caixa projetada nos eixos da tela, vista levemente de cima.
    const cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.01, esfera.radius * 10);
    cam.up.set(0, 0, 1);
    cam.position.copy(esfera.center).add(new THREE.Vector3(0.6, -1, 0.28).normalize().multiplyScalar(esfera.radius * 4));
    cam.lookAt(esfera.center);
    cam.updateMatrixWorld();
    const tela = new THREE.Box3(), v = new THREE.Vector3();
    for (let i = 0; i < g.positions.length; i += 3) tela.expandByPoint(v.fromArray(g.positions, i).applyMatrix4(cam.matrixWorldInverse));
    const c = tela.getCenter(new THREE.Vector3()), t = tela.getSize(new THREE.Vector3());
    const meia = Math.max(t.x, t.y) * 0.52;
    Object.assign(cam, { left: c.x - meia, right: c.x + meia, top: c.y + meia, bottom: c.y - meia });
    cam.updateProjectionMatrix();
    r.setClearColor(0, 0);
    r.render(cena, cam);
    const saida = document.createElement('canvas');
    saida.width = saida.height = LADO;
    const ctx = saida.getContext('2d');
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(r.domElement, 0, 0, LADO, LADO);
    geo.dispose();
    mats.forEach((x) => { x.map?.dispose(); x.dispose(); });
    sol.shadow.map?.dispose();
    return saida.toDataURL('image/webp', 0.86).split(',')[1];
  };
  window.pronto = true;
` });
pagina.on('pageerror', (e) => console.error(e.message));
await pagina.waitForFunction(() => window.pronto, null, { timeout: 60000 });
const ids = (await pagina.evaluate(() => window.especies)).filter((id) => so.length === 0 || so.includes(id));
let bytes = 0;
for (const id of ids) {
  const img = Buffer.from(await pagina.evaluate((x) => window.miniatura(x), id), 'base64');
  bytes += img.length;
  writeFileSync(join(destino, `${id}.webp`), img);
}
await navegador.close();
console.log(`${ids.length} miniaturas, ${Math.round(bytes / 1024)} KB, em ${destino}`);
