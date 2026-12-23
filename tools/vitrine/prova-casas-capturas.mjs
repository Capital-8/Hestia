// Capturas das 12 casas de prova (C1..C5, S1..S7): sobe o servidor de desenvolvimento do app, abre cada projeto
// gravado por tools/vitrine/prova-casas-imagens.mts e grava plantas de cada pavimento, fachada da frente, vista aérea sudoeste de fora
// (câmera calculada pela caixa envolvente do projeto) e perspectiva de dentro da sala a 1,6 m. Encerra o servidor
// e o navegador ao fim (por PID).
//   node tools/vitrine/prova-casas-capturas.mjs [id ...]
// Variáveis: PROVA_CASAS_DIR (pasta), PROVA_CASAS_SEM_3D=1 (só as plantas), PROVA_CASAS_SEM_PLANTA=1 (só o 3D),
// PROVA_CASAS_SEM_GPU=1 (desenha o 3D por software). As plantas saem em branco no navegador com as opções de GPU:
// rodar primeiro com SEM_3D e depois com SEM_PLANTA.
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const BASE = process.env.PROVA_CASAS_DIR ?? '/home/dennylson/hestia-tools/arquiteto-031/prova-casas';
const PORTA = Number(process.env.PROVA_CASAS_PORTA ?? 5262);
const ESPERA_3D = Number(process.env.PROVA_CASAS_ESPERA ?? 15000);
const filtros = process.argv.slice(2).filter((a) => a !== '--');

const orderna = (a, b) => a.localeCompare(b, 'pt', { numeric: true });
const ids = (filtros.length
  ? filtros
  : readdirSync(BASE, { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => d.name)
).filter((id) => existsSync(path.join(BASE, id, `${id}.hestia.json`))).sort(orderna);

if (!ids.length) {
  console.error(`nenhum projeto encontrado em ${BASE}`);
  process.exit(1);
}

const vite = spawn(process.execPath, [path.join(ROOT, 'node_modules/.bin/vite'), '--port', String(PORTA), '--host', '127.0.0.1', '--strictPort'], { cwd: path.join(ROOT, 'apps/web'), stdio: ['ignore', 'pipe', 'pipe'], detached: true });
console.log(`vite pid ${vite.pid}`);
const pronto = new Promise((ok, falha) => {
  const t = setTimeout(() => falha(new Error('vite não subiu')), 120000);
  vite.stdout.on('data', (d) => { if (String(d).includes('Local')) { clearTimeout(t); ok(); } });
  vite.stderr.on('data', (d) => process.stderr.write(d));
});

function caixaDoProjeto(p, levelId = null) {
  const levels = new Map((p.levels ?? []).map((l) => [l.id, l]));
  let minX = Infinity, minY = Infinity, minZ = Infinity, maxX = -Infinity, maxY = -Infinity, maxZ = -Infinity;
  const add = (x, y, z = 0) => {
    if (!Number.isFinite(x) || !Number.isFinite(y)) return;
    if (x < minX) minX = x;
    if (y < minY) minY = y;
    if (x > maxX) maxX = x;
    if (y > maxY) maxY = y;
    if (Number.isFinite(z)) {
      if (z < minZ) minZ = z;
      if (z > maxZ) maxZ = z;
    }
  };
  const addPts = (pts, z) => { for (const q of pts ?? []) add(q.x, q.y, typeof z === 'function' ? z(q) : z); };
  const nivelDe = (e) => {
    if (typeof e.levelId === 'string') return levels.get(e.levelId);
    if ((e.kind === 'door' || e.kind === 'window') && e.hostId) {
      const host = p.elements?.[e.hostId];
      return host ? levels.get(host.levelId) : undefined;
    }
    return undefined;
  };
  for (const e of Object.values(p.elements ?? {})) {
    if (!e || typeof e !== 'object') continue;
    const lv = nivelDe(e);
    if (levelId && lv?.id !== levelId) continue;
    const elev = lv?.elevation ?? 0;
    switch (e.kind) {
      case 'wall': {
        const z0 = elev + (e.baseOffset ?? 0);
        const z1 = e.topLevelId && levels.has(e.topLevelId) ? levels.get(e.topLevelId).elevation + (e.topOffset ?? 0) : elev + (e.height ?? 2.8);
        addPts([e.a, e.b], z0);
        addPts([e.a, e.b], Math.max(z1, z0));
        break;
      }
      case 'floor':
      case 'slab':
      case 'ceiling':
        addPts(e.boundary, elev + (e.heightOffset ?? 0));
        break;
      case 'roof': {
        const z = elev + (e.heightOffset ?? 0);
        addPts(e.boundary, z);
        const xs = (e.boundary ?? []).map((q) => q.x);
        const ys = (e.boundary ?? []).map((q) => q.y);
        const menor = Math.min((Math.max(...xs) - Math.min(...xs)) || 0, (Math.max(...ys) - Math.min(...ys)) || 0);
        addPts(e.boundary, z + (e.slopePercent ?? 30) / 100 * menor / 2);
        break;
      }
      case 'stair': {
        const ztop = e.topLevelId && levels.has(e.topLevelId) ? levels.get(e.topLevelId).elevation : elev + (e.height ?? 3);
        for (const c of e.components ?? []) {
          for (const lista of [c.boundaryLeft, c.boundaryRight, c.path]) {
            for (const q of lista ?? []) {
              for (const pt of [q.a, q.b, q]) {
                if (pt && Number.isFinite(pt.x) && Number.isFinite(pt.y)) {
                  add(pt.x, pt.y, elev);
                  add(pt.x, pt.y, ztop);
                }
              }
            }
          }
        }
        break;
      }
      case 'railing': {
        const h = e.hospedeiro;
        if (h?.tipo === 'manual') addPts(h.caminho, elev);
        else if (h?.tipo === 'over') addPts(h.caminho, elev);
        break;
      }
      case 'pool':
        addPts(e.boundary ?? e.outline, elev);
        break;
      case 'lot':
        // O lote não entra no enquadramento: as vistas 3D olham para a casa.
        break;
      case 'terrain':
      case 'terrainRegion':
        addPts(e.contorno ?? e.boundary, elev);
        if (Array.isArray(e.pontos)) {
          for (let i = 0; i + 1 < e.pontos.length; i += 3) add(e.pontos[i], e.pontos[i + 1], elev + (e.pontos[i + 2] ?? 0));
        }
        break;
      case 'component': {
        const x = Number(e.x), y = Number(e.y);
        const z = elev + (e.z ?? 0);
        const larg = Number(e.values?.L) / 1000;
        const prof = Number(e.values?.P) / 1000;
        const rx = Number.isFinite(larg) && larg > 0 ? larg / 2 : 0.5;
        const ry = Number.isFinite(prof) && prof > 0 ? prof / 2 : 0.5;
        addPts([{ x: x - rx, y: y - ry }, { x: x + rx, y: y + ry }], z);
        break;
      }
      case 'room':
        if (e.point) add(e.point.x, e.point.y, elev);
        break;
      default:
        if (Array.isArray(e.boundary)) addPts(e.boundary, elev + (e.heightOffset ?? 0));
        if (e.point) add(e.point.x, e.point.y, elev);
    }
  }
  if (!Number.isFinite(minX)) return { minX: 0, minY: 0, minZ: 0, maxX: 1, maxY: 1, maxZ: 2.8, cx: 0.5, cy: 0.5, cz: 1.4, dx: 1, dy: 1, dz: 2.8 };
  if (!Number.isFinite(minZ)) { minZ = 0; maxZ = 2.8; }
  return { minX, minY, minZ, maxX, maxY, maxZ, cx: (minX + maxX) / 2, cy: (minY + maxY) / 2, cz: (minZ + maxZ) / 2, dx: maxX - minX, dy: maxY - minY, dz: maxZ - minZ };
}

function cameraAereaSudoeste(cx, azimute = 45) {
  const fov = 40;
  const dx = Math.max(cx.dx, 1), dy = Math.max(cx.dy, 1), dz = Math.max(cx.dz, 1);
  const raio = 0.5 * Math.hypot(dx, dy, dz);
  const dist = (raio / Math.sin((fov / 2) * Math.PI / 180)) * 1.12;
  const elevacao = (32 * Math.PI) / 180;
  const az = (azimute * Math.PI) / 180; // 45 = sudoeste (-x, -y); 225 = nordeste: fundos e a outra lateral
  const target = { x: cx.cx, y: cx.cy, z: cx.minZ + dz * 0.42 };
  const eye = {
    x: target.x - Math.cos(elevacao) * Math.cos(az) * dist,
    y: target.y - Math.cos(elevacao) * Math.sin(az) * dist,
    z: target.z + Math.sin(elevacao) * dist,
  };
  return { eye, target, fov };
}

/** A fachada da rua (menor y), de frente e um pouco acima, como quem olha da calçada do outro lado. */
function cameraDaFachada(cx) {
  const fov = 40;
  const dist = (Math.max(cx.dx, cx.dz * 1.6, 1) / 2 / Math.tan((fov / 2) * Math.PI / 180) / 1.6) * 1.45 + 1;
  const target = { x: cx.cx, y: cx.minY, z: cx.minZ + Math.max(cx.dz, 1) * 0.45 };
  return { eye: { x: cx.cx, y: cx.minY - dist, z: target.z + 1 }, target, fov };
}

function cameraDaSala(p, groundId, caixaTerreo) {
  const lv = (p.levels ?? []).find((l) => l.id === groundId);
  const elev = lv?.elevation ?? 0;
  const quartos = Object.values(p.elements ?? {}).filter((e) => e && e.kind === 'room' && e.levelId === groundId);
  const norm = (s) => String(s ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
  const achar = (pred) => quartos.find((q) => pred(norm(q.name)));
  const sala = achar((n) => n.includes('sala') && n.includes('estar'))
    ?? achar((n) => n === 'sala')
    ?? achar((n) => n.includes('sala') && n.includes('cozinha'))
    ?? achar((n) => n.includes('estar'))
    ?? achar((n) => n.includes('sala') && !n.includes('jantar'))
    ?? achar((n) => n.includes('sala'))
    ?? quartos[0];
  const dentro = sala?.point ?? sala?.referencePoint;
  if (!dentro) return { eye: { x: caixaTerreo.minX + caixaTerreo.dx * 0.25, y: caixaTerreo.minY + caixaTerreo.dy * 0.25, z: elev + 1.6 }, target: { x: caixaTerreo.cx, y: caixaTerreo.cy, z: elev + 1.2 }, fov: 70 };
  // Retângulo da sala: o primeiro trecho de parede em cada direção a partir do ponto do ambiente.
  const paredes = Object.values(p.elements ?? {}).filter((e) => e && e.kind === 'wall' && e.levelId === groundId);
  const lado = (eixo, sentido) => {
    const outro = eixo === 'x' ? 'y' : 'x';
    let melhor = Infinity;
    for (const w of paredes) {
      if (Math.abs(w.a[eixo] - w.b[eixo]) > 0.01) continue;
      if (dentro[outro] < Math.min(w.a[outro], w.b[outro]) || dentro[outro] > Math.max(w.a[outro], w.b[outro])) continue;
      const d = (w.a[eixo] - dentro[eixo]) * sentido;
      if (d > 0.05 && d < melhor) melhor = d;
    }
    return dentro[eixo] + sentido * (Number.isFinite(melhor) ? melhor : 2);
  };
  const r = { x0: lado('x', -1), x1: lado('x', 1), y0: lado('y', -1), y1: lado('y', 1) };
  const cruza = (a, b, c, d) => {
    const lado2 = (p0, p1, q) => Math.sign((p1.x - p0.x) * (q.y - p0.y) - (p1.y - p0.y) * (q.x - p0.x));
    return lado2(a, b, c) * lado2(a, b, d) < 0 && lado2(c, d, a) * lado2(c, d, b) < 0;
  };
  const distParede = (q) => Math.min(...paredes.map((w) => {
    const dx = w.b.x - w.a.x, dy = w.b.y - w.a.y;
    const t = Math.max(0, Math.min(1, ((q.x - w.a.x) * dx + (q.y - w.a.y) * dy) / (dx * dx + dy * dy || 1)));
    return Math.hypot(q.x - w.a.x - t * dx, q.y - w.a.y - t * dy);
  }));
  // Chão da sala: o que se alcança a partir do ponto do ambiente sem atravessar parede (cobre plantas em L).
  const PASSO = 0.15;
  const chave = (i, j) => `${i},${j}`;
  const ponto = (i, j) => ({ x: dentro.x + i * PASSO + 0.0131, y: dentro.y + j * PASSO + 0.0173 });
  const chao = new Map([[chave(0, 0), ponto(0, 0)]]);
  const fila = [[0, 0]];
  while (fila.length) {
    const [i, j] = fila.pop();
    const de = chao.get(chave(i, j));
    for (const [u, v] of [[i + 1, j], [i - 1, j], [i, j + 1], [i, j - 1]]) {
      if (chao.has(chave(u, v))) continue;
      const q = ponto(u, v);
      if (q.x < caixaTerreo.minX || q.x > caixaTerreo.maxX || q.y < caixaTerreo.minY || q.y > caixaTerreo.maxY) continue;
      if (paredes.some((w) => cruza(de, q, w.a, w.b))) continue;
      chao.set(chave(u, v), q);
      fila.push([u, v]);
    }
  }
  const celulas = [...chao.values()];
  const moveis = Object.values(p.elements ?? {}).filter((e) => e && e.kind === 'component' && e.levelId === groundId
    && Number(e.x) > r.x0 && Number(e.x) < r.x1 && Number(e.y) > r.y0 && Number(e.y) < r.y1
    && celulas.some((q) => Math.hypot(q.x - Number(e.x), q.y - Number(e.y)) < 0.2));
  const alvo = moveis.length
    ? { x: moveis.reduce((t, m) => t + Number(m.x), 0) / moveis.length, y: moveis.reduce((t, m) => t + Number(m.y), 0) / moveis.length }
    : { x: (r.x0 + r.x1) / 2, y: (r.y0 + r.y1) / 2 };
  // A escada tapa a vista como uma parede, e o olho não fica debaixo dela.
  const escadas = Object.values(p.elements ?? {}).filter((e) => e && e.kind === 'stair' && e.levelId === groundId).map((e) => {
    const c = caixaDoProjeto({ levels: p.levels, elements: { e } });
    return { x0: c.minX, x1: c.maxX, y0: c.minY, y1: c.maxY };
  });
  const lados = escadas.flatMap((c) => {
    const q = [{ x: c.x0, y: c.y0 }, { x: c.x1, y: c.y0 }, { x: c.x1, y: c.y1 }, { x: c.x0, y: c.y1 }];
    return q.map((a, i) => ({ a, b: q[(i + 1) % 4] }));
  });
  const sobEscada = (q) => escadas.some((c) => q.x > c.x0 - 0.7 && q.x < c.x1 + 0.7 && q.y > c.y0 - 0.7 && q.y < c.y1 + 0.7);
  // Longe também dos móveis em pé: armário colado na câmera tapa a sala.
  const pecas = Object.values(p.elements ?? {}).filter((e) => e && e.kind === 'component' && e.levelId === groundId && (/pendente/.test(e.familyId) || (Number(e.z ?? 0) < 1.7 && Number(e.values?.A ?? 800) > 100)));
  const livreDeMovel = (q) => !pecas.some((e) => {
    const c = Math.cos(e.rotation ?? 0), s = Math.sin(e.rotation ?? 0);
    const L = Number(e.values?.L ?? 600) / 1000, P = Number(e.values?.P ?? 600) / 1000;
    const cx = Number(e.x) + (c * L - s * P) / 2, cy = Number(e.y) + (s * L + c * P) / 2;
    const w = Math.abs(c) * L + Math.abs(s) * P, h = Math.abs(s) * L + Math.abs(c) * P;
    return Math.abs(q.x - cx) < w / 2 + 0.6 && Math.abs(q.y - cy) < h / 2 + 0.6;
  });
  const naSala = (q) => q.x > r.x0 && q.x < r.x1 && q.y > r.y0 && q.y < r.y1;
  // O olho fica no ponto do chão mais afastado dos móveis, sem nada no caminho, para a vista atravessar a sala.
  // Primeiro com a escada fora do caminho; se não houver ponto assim, só as paredes contam.
  let canto = null;
  // Quina de parede perto do olho e junto da linha de visada vira uma coluna no meio da imagem.
  const pontas = paredes.flatMap((w) => [w.a, w.b]);
  const semQuina = (q) => pontas.every((v) => {
    const dx = alvo.x - q.x, dy = alvo.y - q.y;
    const t = ((v.x - q.x) * dx + (v.y - q.y) * dy) / (dx * dx + dy * dy || 1);
    if (Math.hypot(v.x - q.x, v.y - q.y) < 0.6) return false;
    return t < 0 || t > 0.6 || Math.hypot(v.x - q.x - t * dx, v.y - q.y - t * dy) > 0.6;
  });
  // Ponta solta de parede (boca de vão) perto e dentro do quadro vira um poste em primeiro plano.
  const soltas = pontas.filter((v) => paredes.filter((w) => {
    const dx = w.b.x - w.a.x, dy = w.b.y - w.a.y;
    const t = Math.max(0, Math.min(1, ((v.x - w.a.x) * dx + (v.y - w.a.y) * dy) / (dx * dx + dy * dy || 1)));
    return Math.hypot(v.x - w.a.x - t * dx, v.y - w.a.y - t * dy) < 0.05;
  }).length === 1);
  const semPoste = (q) => soltas.every((v) => {
    const ax = alvo.x - q.x, ay = alvo.y - q.y, bx = v.x - q.x, by = v.y - q.y;
    const d = Math.hypot(bx, by);
    return d > 3 || (ax * bx + ay * by) / (Math.hypot(ax, ay) * d || 1) < 0.7;
  });
  // Do mais exigente (longe da parede e sem quina à frente) ao mínimo.
  for (const [obstaculos, folga, limpo] of [[[...paredes, ...lados], 0.6, true], [[...paredes, ...lados], 0.45, false], [[...paredes, ...lados], 0.3, false], [paredes, 0.3, false]]) {
    if (canto) break;
    let longe = 0;
    let nota = 0;
    for (const q of celulas) {
      const d = Math.hypot(q.x - alvo.x, q.y - alvo.y);
      // Distância conta até 4 m; a folga até a parede pesa, senão o olho vai para o fundo de um corredor.
      const vale = Math.min(d, 4) + Math.min(distParede(q), 1.5) * 2;
      if (vale > nota && naSala(q) && distParede(q) >= folga && (!limpo || (semQuina(q) && semPoste(q))) && !sobEscada(q) && livreDeMovel(q) && !obstaculos.some((w) => cruza(q, alvo, w.a, w.b))) { canto = q; longe = d; nota = vale; }
    }
    if (longe < 2.5 && folga > 0.3) canto = null;
  }
  canto ??= dentro;
  return { eye: { x: canto.x, y: canto.y, z: elev + 1.6 }, target: { ...alvo, z: elev + 0.9 }, fov: 75 };
}

let browser;
try {
  await pronto;
  browser = await chromium.launch({
    executablePath: process.env.CHROME_PATH ?? '/usr/bin/google-chrome',
    headless: true,
    args: process.env.PROVA_CASAS_SEM_3D ? ['--no-sandbox'] : process.env.PROVA_CASAS_SEM_GPU
      ? ['--no-sandbox', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist']
      : ['--no-sandbox', '--ignore-gpu-blocklist', '--enable-gpu', '--use-angle=vulkan', '--enable-features=Vulkan', '--enable-unsafe-webgpu'],
  });
  const page = await browser.newPage({ viewport: { width: 1800, height: 1500 } });
  page.on('pageerror', (e) => console.log('pageerror', e.message.slice(0, 200)));
  await page.goto(`http://127.0.0.1:${PORTA}/?debug=1`);
  await page.waitForFunction(() => window.__hestia, null, { timeout: 180000 });
  console.log('gpu:', JSON.stringify(await page.evaluate(() => window.__hestia.useUi.getState().gpu ?? null)));
  await page.evaluate(() => window.__hestia.useUi.setState({ tela: 'editor' }));
  await page.waitForTimeout(3000);

  for (const id of ids) {
    const pasta = path.join(BASE, id);
    const arquivo = path.join(pasta, `${id}.hestia.json`);
    const texto = readFileSync(arquivo, 'utf8');
    const projeto = JSON.parse(texto);
    const levels = [...(projeto.levels ?? [])].sort((a, b) => a.elevation - b.elevation);
    const ocupados = levels.filter((lv) => Object.values(projeto.elements ?? {}).some((e) => e && e.kind !== 'roof' && e.levelId === lv.id));
    const niveis = (ocupados.length ? ocupados : levels).slice(0, 2);
    const terreo = niveis[0] ?? levels[0];
    const caixaTerreo = caixaDoProjeto(projeto, terreo?.id ?? null);
    const caixa = caixaDoProjeto(projeto);
    const camExterna = cameraAereaSudoeste(caixa);
    const camSala = cameraDaSala(projeto, terreo?.id ?? null, caixaTerreo);
    mkdirSync(pasta, { recursive: true });

    const ok = await page.evaluate(({ t, n }) => {
      const r = window.__hestia.editor.openFromText(t, n);
      window.__hestia.useUi.setState({ tela: 'editor' });
      return r;
    }, { t: texto, n: `${id}.hestia.json` });
    console.log(`[${id}] aberto`, JSON.stringify(ok));
    if (!ok?.ok) throw new Error(`falha ao abrir ${arquivo}: ${ok?.error ?? 'erro desconhecido'}`);
    await page.waitForTimeout(8000);

    const grava = (nome, b64) => {
      const f = path.join(pasta, `${id}-${nome}.png`);
      writeFileSync(f, Buffer.from(b64, 'base64'));
      console.log('PNG', f);
    };

    // Botões de navegação são da tela, não do desenho.
    await page.addStyleTag({ content: '.navbar { display: none !important; }' });
    // Plantas numa janela maior: o lote em volta não pode deixar a casa ilegível.
    await page.setViewportSize({ width: 2600, height: 2600 });
    // Volta para a planta: a casa anterior pode ter ficado na vista 3D.
    for (let i = 0; !process.env.PROVA_CASAS_SEM_PLANTA && i < niveis.length; i++) {
      const lv = niveis[i];
      const sufixo = i === 0 ? 'terreo' : i === 1 ? 'superior' : `nivel-${i + 1}`;
      // A vista de planta leva o nível: sem ele o desenho fica em branco.
      await page.evaluate(async (lid) => {
        window.__hestia.editor.selectLevel(lid);
        (await import('/src/editor/viewTabActions.ts')).activateView({ kind: 'plan', levelId: lid });
      }, lv.id);
      await page.waitForTimeout(2500);
      // Luminária é assunto da planta de forro: na planta baixa vira um quadrado solto em cima do móvel.
      await page.evaluate(async () => {
        const luzes = Object.values(window.__hestia.editor.project.elements).filter((e) => e.kind === 'component' && e.familyId.startsWith('fam_luz')).map((e) => e.id);
        (await import('/src/editor/viewVisibility.ts')).hideInView(luzes);
      });
      await page.evaluate(() => window.__hestia.editor.zoomExtents());
      await page.waitForTimeout(2500);
      const f = path.join(pasta, `${id}-planta-${sufixo}.png`);
      const bytes = (await page.locator('.canvas-wrap').first().screenshot({ path: f })).length;
      console.log('PNG', f);
      // Imagem quase sem conteúdo comprime para poucos kB: a planta não foi desenhada.
      if (bytes < 40000) { console.log('falha planta em branco', f); process.exitCode = 1; }
    }

    if (process.env.PROVA_CASAS_SEM_3D) continue;
    await page.setViewportSize({ width: 1800, height: 1500 });
    await page.evaluate(async () => (await import('/src/editor/viewTabActions.ts')).activateView({ kind: '3d' }));
    // Sem as linhas de nível: nas imagens elas parecem traços soltos no céu.
    await page.evaluate(async () => (await import('/src/editor/graphicsActions.ts')).editView3dAtual(window.__hestia.editor.store, null, { showLevels: false }));
    await page.evaluate(() => window.__hestia3dModel?.fit?.());
    await page.waitForFunction(() => window.__hestia3dModel, null, { timeout: 180000 });
    await page.waitForTimeout(ESPERA_3D);

    for (const [nome, camera] of [['fachada', cameraDaFachada(caixa)], ['3d-externo-sudoeste', camExterna], ['3d-externo-nordeste', cameraAereaSudoeste(caixa, 225)], ['3d-interior-sala', camSala]]) {
      try {
        const r = await page.evaluate(async (q) => (await window.__hestia.actions()).capture.capture(q), { kind: '3d', camera, width: 1600, height: 1000 });
        grava(nome, r.base64);
      } catch (e) {
        console.log('falha 3d', id, nome, String(e).slice(0, 300));
      }
    }
  }
} finally {
  if (browser) await browser.close().catch(() => {});
  try { process.kill(-vite.pid, 'SIGTERM'); } catch { /* já saiu */ }
  try { process.kill(vite.pid, 'SIGTERM'); } catch { /* já saiu */ }
}
