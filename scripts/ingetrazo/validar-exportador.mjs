#!/usr/bin/env node
/* global process, Buffer, console */
// Gera um cenário mock realista (casa térrea com paredes, laje, telhado, porta, janela, componente e
// um tubo genérico IFC) e chama o harness do IngeTrazo 0.6.6 headless para validar o `.igz` gerado.
//
// Uso: node scripts/ingetrazo/validar-exportador.mjs [saida.igz] [--sem-textura]
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { exportarIgz } from '../../plugins-exemplo/exportar-ingetrazo/main.js';

const AQUI = path.dirname(fileURLToPath(import.meta.url));
const RAIZ = path.resolve(AQUI, '..', '..');
const HARNESS = path.join(RAIZ, 'scripts', 'ingetrazo', 'harness.mjs');

const args = process.argv.slice(2);
const semTextura = args.includes('--sem-textura');
const saida = path.resolve(args.find((a) => !a.startsWith('--')) || '/tmp/opencode/ingetrazo/casa-hestia.igz');

// PNG 1x1 válido (quadrado cinza-azulado) para exercitar o formato 2 (ZIP + textures/).
const PNG_1X1 = Uint8Array.from(Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADUlEQVR4nGP4z8DwHwAFAAH/iZk9HQAAAABJRU5ErkJggg==',
  'base64',
));

function boxMesh(materialId, x0, y0, z0, x1, y1, z1) {
  const positions = [
    x0, y0, z0, x1, y0, z0, x1, y1, z0, x0, y1, z0,
    x0, y0, z1, x1, y0, z1, x1, y1, z1, x0, y1, z1,
  ];
  const quads = [
    [0, 3, 2, 1], [4, 5, 6, 7], [0, 1, 5, 4],
    [3, 7, 6, 2], [0, 4, 7, 3], [1, 2, 6, 5],
  ];
  const indices = [];
  for (const [a, b, c, d] of quads) indices.push(a, b, c, a, c, d);
  return {
    vertexCount: 8,
    indexCount: indices.length,
    positions,
    indices,
    groups: [{ start: 0, count: indices.length, materialId }],
    hash: `box-${x0}-${y0}-${z0}-${x1}-${y1}-${z1}`,
  };
}

const ID = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];

function el(id, kind, levelId, mesh, materialId, name, extra = {}) {
  return {
    id, kind, name, levelId,
    materialIds: materialId ? [materialId] : [],
    transform: [...ID],
    mesh,
    visible: true,
    ...extra,
  };
}

function buildMock() {
  const levels = [
    { id: 'lv_terreo', name: 'Térreo', elevation: 0 },
    { id: 'lv_cobertura', name: 'Cobertura', elevation: 3 },
  ];
  const elements = {
    w1: { id: 'w1', kind: 'wall', levelId: 'lv_terreo', name: 'Parede frontal' },
    w2: { id: 'w2', kind: 'wall', levelId: 'lv_terreo', name: 'Parede lateral' },
    s1: { id: 's1', kind: 'slab', levelId: 'lv_terreo', name: 'Laje de piso' },
    r1: { id: 'r1', kind: 'roof', levelId: 'lv_cobertura', name: 'Telhado' },
    d1: { id: 'd1', kind: 'door', levelId: 'lv_terreo', name: 'Porta de entrada' },
    j1: { id: 'j1', kind: 'window', levelId: 'lv_terreo', name: 'Janela frontal' },
    c1: { id: 'c1', kind: 'component', levelId: 'lv_terreo', name: 'Sofá' },
    g1: { id: 'g1', kind: 'generic', levelId: 'lv_terreo', name: 'Tubo hidráulico', sourceClass: 'IfcPipeSegment' },
  };
  const project = {
    schemaVersion: 30,
    name: 'Casa Exemplo Hestia',
    levels,
    elements,
    openingTypes: {
      ot_porta: { id: 'ot_porta', kind: 'door' },
      ot_janela: { id: 'ot_janela', kind: 'window' },
    },
    materials: {},
    wallTypes: {},
  };
  const materialList = [
    { id: 'mat_tijolo', name: 'Tijolo Aparente', color: '#b5654a', gloss: 0.15, opacity: 1 },
    { id: 'mat_concreto', name: 'Concreto', color: '#c8c4bc', gloss: 0.1, opacity: 1 },
    { id: 'mat_telha', name: 'Telha Cerâmica', color: '#9a4b32', gloss: 0.2, opacity: 1 },
    { id: 'mat_madeira', name: 'Madeira', color: '#8a5a2b', gloss: 0.25, opacity: 1 },
    { id: 'mat_vidro', name: 'Vidro', color: '#88c8e8', gloss: 0.9, opacity: 0.35 },
    { id: 'mat_metal', name: 'Aço Galvanizado', color: '#8d949c', gloss: 0.7, opacity: 1 },
    { id: 'mat_tecido', name: 'Tecido', color: '#4a6fa5', gloss: 0.05, opacity: 1 },
  ];
  const textures = [];
  if (!semTextura) {
    materialList[0].textures = [{ slot: 'color', textureId: 'tex_tijolo' }];
    materialList[0].textureMapping = { scaleMeters: 0.5, rotationDeg: 0, offsetMeters: [0, 0], repeat: true };
    textures.push({ id: 'tex_tijolo', mime: 'image/png', hash: 'mock-png', uri: 'https://exemplo.invalid/tijolo.png' });
  }
  const scene = {
    projectId: 'proj-casa-exemplo',
    projectName: project.name,
    entities: [
      el('w1', 'wall', 'lv_terreo', boxMesh('mat_tijolo', 0, 0, 0, 6, 0.2, 2.8), 'mat_tijolo', 'Parede frontal'),
      el('w2', 'wall', 'lv_terreo', boxMesh('mat_concreto', 0, 0.2, 0, 0.2, 4, 2.8), 'mat_concreto', 'Parede lateral'),
      el('s1', 'slab', 'lv_terreo', boxMesh('mat_concreto', 0, 0, -0.2, 6, 4, 0), 'mat_concreto', 'Laje de piso'),
      el('r1', 'roof', 'lv_cobertura', boxMesh('mat_telha', 0, 0, 3, 6, 4, 3.25), 'mat_telha', 'Telhado'),
      el('d1', 'door', 'lv_terreo', boxMesh('mat_madeira', 2, 0.2, 0, 2.9, 0.26, 2.1), 'mat_madeira', 'Porta de entrada'),
      el('j1', 'window', 'lv_terreo', boxMesh('mat_vidro', 4, 0.2, 1, 5, 0.24, 2), 'mat_vidro', 'Janela frontal'),
      el('c1', 'component', 'lv_terreo', boxMesh('mat_tecido', 1, 1, 0, 3, 2, 0.8), 'mat_tecido', 'Sofá'),
      el('g1', 'generic', 'lv_terreo', boxMesh('mat_metal', 0.5, 3.5, 0.4, 4, 3.56, 0.46), 'mat_metal', 'Tubo hidráulico'),
    ],
    materials: materialList,
    textures,
  };
  const ctx = {
    pluginId: 'dev.hestia.exportar-ingetrazo',
    scene: {
      read: async () => scene,
      texture: async (id) => (id === 'tex_tijolo' && !semTextura ? { mime: 'image/png', bytes: PNG_1X1 } : null),
    },
  };
  return { project, scene, ctx };
}

const { project, scene, ctx } = buildMock();
const bytes = await exportarIgz(ctx, { project, scene, fileName: 'casa-hestia.igz' });
fs.mkdirSync(path.dirname(saida), { recursive: true });
fs.writeFileSync(saida, bytes);
const isZip = bytes[0] === 0x50 && bytes[1] === 0x4b;
console.log(`gerado ${saida} (${bytes.length} bytes, ${isZip ? 'ZIP formato 2' : 'JSON formato 1'})`);

try {
  const out = execFileSync(process.execPath, [HARNESS, saida, '--json'], {
    cwd: RAIZ,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
    timeout: 180000,
  });
  const report = JSON.parse(out.trim().split('\n').pop());
  if (!report.ok) {
    console.error('harness retornou ok=false:', JSON.stringify(report.errors || report, null, 2));
    process.exitCode = 1;
  } else {
    console.log(JSON.stringify({
      ok: report.ok,
      file: report.file,
      durationMs: report.durationMs,
      summary: report.summary,
      takeoffElements: Array.isArray(report.takeoff?.elements)
        ? report.takeoff.elements.map((e) => ({ class: e.class ?? e.ifc_class, name: e.name, area: e.area, volume: e.volume }))
        : null,
      warnings: report.warnings,
    }, null, 2));
  }
} catch (err) {
  const stdout = err.stdout ? String(err.stdout).trim() : '';
  const stderr = err.stderr ? String(err.stderr).trim() : '';
  console.error('harness falhou:', err.message);
  if (stdout) console.error(stdout);
  if (stderr) console.error(stderr);
  process.exitCode = 1;
}
