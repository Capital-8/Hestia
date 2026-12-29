// eslint-disable-next-line @typescript-eslint/ban-ts-comment
// @ts-nocheck -- teste de integração de um suplemento JavaScript (main.js sem tipos); valida o formato gerado.
import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { exportarIgz } from '../../plugins-exemplo/exportar-ingetrazo/main.js';

// ---- helpers de cena mock ---------------------------------------------------------------------

function boxMesh(x0, y0, z0, x1, y1, z1) {
  const positions = [
    [x0, y0, z0], [x1, y0, z0], [x1, y1, z0], [x0, y1, z0],
    [x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1],
  ].flat();
  // 6 faces em ordem CCW vista de fora (2 triângulos cada).
  const quads = [
    [0, 3, 2, 1], // z = z0 (baixo, normal -z)
    [4, 5, 6, 7], // z = z1 (topo, normal +z)
    [0, 1, 5, 4], // y = y0 (normal -y)
    [3, 7, 6, 2], // y = y1 (normal +y)
    [0, 4, 7, 3], // x = x0 (normal -x)
    [1, 2, 6, 5], // x = x1 (normal +x)
  ];
  const indices = [];
  for (const [a, b, c, d] of quads) indices.push(a, b, c, a, c, d);
  return {
    vertexCount: 8,
    indexCount: indices.length,
    positions,
    indices,
    groups: [{ start: 0, count: indices.length, materialId: null }],
    hash: 'mock',
  };
}

function entity(id, kind, mesh, extra = {}) {
  return {
    id,
    kind,
    name: extra.name ?? id,
    ...(extra.levelId ? { levelId: extra.levelId } : {}),
    ...(extra.materialIds ? { materialIds: extra.materialIds } : {}),
    transform: [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1],
    mesh,
    visible: true,
  };
}

function baseProject(elements = {}, levels = []) {
  return {
    schemaVersion: 30,
    name: 'Projeto Teste',
    levels,
    elements,
    openingTypes: {
      ot_door: { id: 'ot_door', kind: 'door' },
      ot_window: { id: 'ot_window', kind: 'window' },
    },
    materials: {},
    wallTypes: {},
  };
}

const IDENTITY_CTX = { scene: { read: async () => ({}), texture: async () => null } };

function decodeJson(bytes) {
  expect(bytes[0]).toBe(0x7b); // '{'
  return JSON.parse(new TextDecoder().decode(bytes));
}

// ---- ZIP stored mínimo para inspecionar o formato 2 no teste --------------------------------

let testCrcTable = null;
function crc32(bytes) {
  if (!testCrcTable) {
    testCrcTable = new Uint32Array(256);
    for (let n = 0; n < 256; n++) {
      let c = n;
      for (let k = 0; k < 8; k++) c = c & 1 ? (0xedb88320 ^ (c >>> 1)) >>> 0 : c >>> 1;
      testCrcTable[n] = c >>> 0;
    }
  }
  let c = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) c = (testCrcTable[(c ^ bytes[i]) & 0xff] ^ (c >>> 8)) >>> 0;
  return (c ^ 0xffffffff) >>> 0;
}

function parseStoredZip(bytes) {
  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const eocd = bytes.length - 22;
  expect(dv.getUint32(eocd, true)).toBe(0x06054b50);
  const count = dv.getUint16(eocd + 10, true);
  const cdOffset = dv.getUint32(eocd + 16, true);
  const entries = new Map();
  let pos = cdOffset;
  for (let i = 0; i < count; i++) {
    expect(dv.getUint32(pos, true)).toBe(0x02014b50);
    const method = dv.getUint16(pos + 10, true);
    const crc = dv.getUint32(pos + 16, true);
    const size = dv.getUint32(pos + 24, true);
    const nameLen = dv.getUint16(pos + 28, true);
    const extraLen = dv.getUint16(pos + 30, true);
    const commentLen = dv.getUint16(pos + 32, true);
    const localOffset = dv.getUint32(pos + 42, true);
    const name = new TextDecoder().decode(bytes.subarray(pos + 46, pos + 46 + nameLen));
    pos += 46 + nameLen + extraLen + commentLen;
    expect(method).toBe(0);
    expect(dv.getUint32(localOffset, true)).toBe(0x04034b50);
    const lNameLen = dv.getUint16(localOffset + 26, true);
    const lExtraLen = dv.getUint16(localOffset + 28, true);
    const dataStart = localOffset + 30 + lNameLen + lExtraLen;
    const data = bytes.slice(dataStart, dataStart + size);
    expect(crc32(data)).toBe(crc);
    entries.set(name, data);
  }
  return entries;
}

// ---- testes -----------------------------------------------------------------------------------

describe('exportar-ingetrazo: geometria', () => {
  it('funde 12 triângulos do cubo em 6 faces polígono, solda vértices, 12 arestas e orientação externa', async () => {
    const project = baseProject({ w1: { id: 'w1', kind: 'wall', levelId: 'lv0', name: 'Parede Cubo' } }, [
      { id: 'lv0', name: 'Térreo', elevation: 0 },
    ]);
    const scene = {
      projectId: 'proj-cubo',
      projectName: 'Projeto Teste',
      entities: [entity('w1', 'wall', boxMesh(0, 0, 0, 2, 3, 1), { name: 'Parede Cubo', levelId: 'lv0', materialIds: ['mat1'] })],
      materials: [{ id: 'mat1', name: 'Argila', color: '#cc9966', gloss: 0.1, opacity: 1 }],
      textures: [],
    };
    const bytes = await exportarIgz(IDENTITY_CTX, { project, scene, fileName: 'casa.igz' });
    const doc = decodeJson(bytes);
    expect(doc.igz_format).toBe(1);
    expect(doc.app_version).toBe('0.6.6');
    expect(doc.scene.ifc_namespace).toMatch(/^[0-9a-f]{32}$/);
    expect(doc.scene.layers.map((l) => l.name)).toEqual(['Layer 0', 'Térreo']);
    expect(doc.scene.materials).toEqual([
      { name: 'Argila', color: [0.8, 0.6, 0.4] },
    ]);

    const elementGroup = doc.scene.groups.find((g) => g.name === 'Parede Cubo')!;
    expect(elementGroup).toBeDefined();
    expect(elementGroup.children).toBeUndefined();
    expect(elementGroup.ext?.hestia).toMatchObject({ kind: 'wall', category: 'Paredes', levelName: 'Térreo' });
    expect(elementGroup.uid).toMatch(/^[0-9a-f]{16}$/);
    expect(elementGroup.layer).toBe('Térreo');
    expect(elementGroup.ifc).toMatchObject({ class: 'IfcWall', name: 'Parede Cubo' });
    expect(typeof elementGroup.ifc.id).toBe('number');
    expect(elementGroup.edges).toHaveLength(12);
    expect(elementGroup.faces).toHaveLength(6);

    for (const face of elementGroup.faces) {
      expect(face.vertices).toHaveLength(4);
      expect(face.holes).toBeUndefined();
      expect(face.color).toEqual([0.8, 0.6, 0.4]);
      expect(face.mat).toBe('Argila');
      expect(face.layer).toBe('Térreo');
      expect(face.ifc).toMatchObject({ class: 'IfcWall', name: 'Parede Cubo' });
      expect(face.opacity).toBeUndefined();
      expect(face.texture).toBeUndefined();

      // Normal externa (CCW vista de fora): aponta para longe do centro do cubo.
      const [a, b, c] = face.vertices;
      const ab = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
      const ac = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
      const n = [ab[1] * ac[2] - ab[2] * ac[1], ab[2] * ac[0] - ab[0] * ac[2], ab[0] * ac[1] - ab[1] * ac[0]];
      const cx = face.vertices.reduce((s, p) => s + p[0], 0) / 4 - 1;
      const cy = face.vertices.reduce((s, p) => s + p[1], 0) / 4 - 1.5;
      const cz = face.vertices.reduce((s, p) => s + p[2], 0) / 4 - 0.5;
      expect(n[0] * cx + n[1] * cy + n[2] * cz).toBeGreaterThan(0);
      // Todos os números são finitos (coordenadas na grade de 0,1 mm).
      for (const p of face.vertices) {
        for (const v of p) {
          expect(Number.isFinite(v)).toBe(true);
          expect(Math.abs(v * 10000 - Math.round(v * 10000))).toBeLessThan(1e-6);
        }
      }
    }
  });

  it('funde malha planar com furo em um polígono com hole (laço interno)', async () => {
    // Moldura 3x3 em XY (z=0), sem a célula central: 16 triângulos → 1 face com 1 furo.
    const positions = [];
    const idxOf = new Map();
    const vid = (x, y) => {
      const k = `${x},${y}`;
      if (!idxOf.has(k)) {
        idxOf.set(k, positions.length / 3);
        positions.push(x, y, 0);
      }
      return idxOf.get(k);
    };
    const indices = [];
    for (let ix = 0; ix < 3; ix++) {
      for (let iy = 0; iy < 3; iy++) {
        if (ix === 1 && iy === 1) continue;
        const a = vid(ix, iy);
        const b = vid(ix + 1, iy);
        const c = vid(ix + 1, iy + 1);
        const d = vid(ix, iy + 1);
        indices.push(a, b, c, a, c, d);
      }
    }
    const mesh = {
      vertexCount: positions.length / 3,
      indexCount: indices.length,
      positions,
      indices,
      groups: [{ start: 0, count: indices.length, materialId: 'm' }],
      hash: 'moldura',
    };
    const project = baseProject({ s: { id: 's', kind: 'slab', levelId: 'lv0', name: 'Laje Furada' } }, [
      { id: 'lv0', name: 'Térreo', elevation: 0 },
    ]);
    const scene = {
      projectId: 'p-furo',
      projectName: 'Furo',
      entities: [
        {
          ...entity('s', 'slab', mesh, { name: 'Laje Furada', levelId: 'lv0', materialIds: ['m'] }),
        },
      ],
      materials: [{ id: 'm', name: 'Concreto', color: '#cccccc', gloss: 0, opacity: 1 }],
      textures: [],
    };
    const doc = decodeJson(await exportarIgz(IDENTITY_CTX, { project, scene, fileName: 'f.igz' }));
    const g = doc.scene.groups.find((x) => x.name === 'Laje Furada')!;
    expect(g.faces).toHaveLength(1);
    expect(g.faces[0].holes).toBeDefined();
    expect(g.faces[0].holes).toHaveLength(1);
    expect(g.faces[0].holes[0].length).toBe(4);
    // Contorno externo 12 vértices (3 por lado) + furo 4; 12 arestas externas + 4 internas.
    expect(g.faces[0].vertices.length).toBe(12);
    expect(g.edges).toHaveLength(16);
  });

  it('aplica transform não identidade da entidade (column-major)', async () => {
    const project = baseProject({ w: { id: 'w', kind: 'wall', levelId: 'lv0', name: 'W' } }, [
      { id: 'lv0', name: 'Térreo', elevation: 0 },
    ]);
    const e = entity('w', 'wall', boxMesh(0, 0, 0, 1, 1, 1), { levelId: 'lv0' });
    e.transform = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 10, 20, 30, 1];
    const scene = { projectId: 'p', projectName: 'P', entities: [e], materials: [], textures: [] };
    const doc = decodeJson(await exportarIgz(IDENTITY_CTX, { project, scene, fileName: 't.igz' }));
    const all = doc.scene.groups.find((g) => g.name === 'W')!.faces.flatMap((f) => f.vertices);
    const xs = all.map((p) => p[0]);
    const ys = all.map((p) => p[1]);
    const zs = all.map((p) => p[2]);
    expect(Math.min(...xs)).toBe(10);
    expect(Math.max(...xs)).toBe(11);
    expect(Math.min(...ys)).toBe(20);
    expect(Math.max(...ys)).toBe(21);
    expect(Math.min(...zs)).toBe(30);
    expect(Math.max(...zs)).toBe(31);
  });

  it('recua para triângulos em faces não planas (sem fundir errado)', async () => {
    // Dois triângulos que compartilham aresta, quase coplanares (normais ~iguais) mas com desvio de 1 cm.
    const positions = [0, 0, 0, 100, 0, 0, 0, 100, 0, 100, 0, 0.01];
    const mesh = {
      vertexCount: 4,
      indexCount: 6,
      positions,
      indices: [0, 1, 2, 1, 3, 2],
      groups: [{ start: 0, count: 6, materialId: null }],
      hash: 'dobra',
    };
    const project = baseProject({ g1: { id: 'g1', kind: 'generic', levelId: 'lv0', sourceClass: 'IfcPipeSegment', name: 'Tubo' } }, [
      { id: 'lv0', name: 'Térreo', elevation: 0 },
    ]);
    const scene = {
      projectId: 'p',
      projectName: 'P',
      entities: [entity('g1', 'generic', mesh, { levelId: 'lv0' })],
      materials: [],
      textures: [],
    };
    const doc = decodeJson(await exportarIgz(IDENTITY_CTX, { project, scene, fileName: 'x.igz' }));
    const faces = doc.scene.groups.find((g) => g.name === 'Tubo')!.faces;
    expect(faces).toHaveLength(2);
    expect(faces.every((f) => f.vertices.length === 3)).toBe(true);
  });
});

describe('exportar-ingetrazo: hierarquia, camadas, materiais e IFC', () => {
  const levels = [
    { id: 'lv0', name: 'Térreo', elevation: 0 },
    { id: 'lv1', name: 'Cobertura', elevation: 3 },
  ];
  const elements = {
    w1: { id: 'w1', kind: 'wall', levelId: 'lv0', name: 'Parede 1' },
    s1: { id: 's1', kind: 'slab', levelId: 'lv0', name: 'Laje 1' },
    d1: { id: 'd1', kind: 'door', levelId: 'lv0', name: 'Porta 1' },
    j1: { id: 'j1', kind: 'window', levelId: 'lv0', name: 'Janela 1' },
    c1: { id: 'c1', kind: 'ceiling', levelId: 'lv0', name: 'Forro 1' },
    r1: { id: 'r1', kind: 'roof', levelId: 'lv1', name: 'Telhado 1' },
    col1: { id: 'col1', kind: 'column', levelId: 'lv0', name: 'Pilar 1' },
    bm1: { id: 'bm1', kind: 'beam', levelId: 'lv0', name: 'Viga 1' },
    ft1: { id: 'ft1', kind: 'footing', levelId: 'lv0', name: 'Sapata 1' },
    st1: { id: 'st1', kind: 'stair', levelId: 'lv0', name: 'Escada 1' },
    rp1: { id: 'rp1', kind: 'ramp', levelId: 'lv0', name: 'Rampa 1' },
    rc1: { id: 'rc1', kind: 'railing', levelId: 'lv0', name: 'Guarda-corpo 1' },
    cp1: { id: 'cp1', kind: 'component', levelId: 'lv0', name: 'Sofá' },
    gen1: { id: 'gen1', kind: 'generic', levelId: 'lv0', sourceClass: 'IFCPIPESEGMENT', name: 'Tubo' },
    gen2: { id: 'gen2', kind: 'generic', levelId: 'lv0', sourceClass: 'IFCFOO', name: 'Objeto IFC' },
  };
  const kinds = ['wall', 'slab', 'door', 'window', 'ceiling', 'roof', 'column', 'beam', 'footing', 'stair', 'ramp', 'railing', 'component', 'generic', 'generic'];
  const ids = Object.keys(elements);

  function makeScene() {
    return {
      projectId: 'proj-hier',
      projectName: 'Hierarquia',
      entities: ids.map((id, i) =>
        entity(id, kinds[i], boxMesh(0, 0, 0, 1, 1, 1), {
          name: elements[id].name,
          levelId: elements[id].levelId,
          materialIds: ['matA'],
        }),
      ),
      materials: [
        { id: 'matA', name: 'Aço', color: '#ff0000', gloss: 0.9, opacity: 0.5 },
      ],
      textures: [],
    };
  }

  it('exporta um grupo clássico por elemento na raiz, com camadas, materiais e tags IFC corretas', async () => {
    const doc = decodeJson(await exportarIgz(IDENTITY_CTX, { project: baseProject(elements, levels), scene: makeScene(), fileName: 'h.igz' }));
    expect(doc.scene.layers.map((l) => l.name)).toEqual(['Layer 0', 'Térreo', 'Cobertura']);
    expect(doc.scene.materials).toEqual([{ name: 'Aço', color: [1, 0, 0], opacity: 0.5 }]);
    expect(doc.scene.groups).toHaveLength(ids.length);
    expect(doc.scene.groups.every((g: { children?: unknown; component?: unknown }) => g.children === undefined && g.component === false)).toBe(true);

    const classes: Record<string, string> = {};
    const uids = new Set<string>();
    for (const g of doc.scene.groups) {
      expect(g.ifc).toBeDefined();
      expect(g.uid).toMatch(/^[0-9a-f]{16}$/);
      uids.add(g.uid);
      classes[g.ifc.name] = g.ifc.class;
      expect(g.layer === 'Térreo' || g.layer === 'Cobertura').toBe(true);
      expect(g.faces.length).toBeGreaterThan(0);
      expect(g.edges.length).toBe(12);
      expect(g.ext?.hestia?.levelName === 'Térreo' || g.ext?.hestia?.levelName === 'Cobertura').toBe(true);
      for (const f of g.faces) {
        expect(f.color).toEqual([1, 0, 0]);
        expect(f.mat).toBe('Aço');
        expect(f.opacity).toBe(0.5);
        expect(f.layer).toBe(g.layer);
        expect(f.ifc.class).toBe(g.ifc.class);
        expect(f.ifc.id).toBe(g.ifc.id);
        expect(f.vertices).toHaveLength(4);
      }
    }
    expect(classes['Parede 1']).toBe('IfcWall');
    expect(classes['Laje 1']).toBe('IfcSlab');
    expect(classes['Porta 1']).toBe('IfcDoor');
    expect(classes['Janela 1']).toBe('IfcWindow');
    expect(classes['Forro 1']).toBe('IfcCovering');
    expect(classes['Telhado 1']).toBe('IfcRoof');
    expect(classes['Pilar 1']).toBe('IfcColumn');
    expect(classes['Viga 1']).toBe('IfcBeam');
    expect(classes['Sapata 1']).toBe('IfcFooting');
    expect(classes['Escada 1']).toBe('IfcStair');
    expect(classes['Rampa 1']).toBe('IfcRamp');
    expect(classes['Guarda-corpo 1']).toBe('IfcRailing');
    expect(classes['Sofá']).toBe('IfcFurniture');
    expect(classes['Tubo']).toBe('IfcPipeSegment');
    expect(classes['Objeto IFC']).toBe('IfcBuildingElementProxy');
    expect(uids.size).toBe(ids.length);
  });

  it('sem nível, agrupa direto por categoria e usa a categoria como camada', async () => {
    const elementsNoLevel = {
      w9: { id: 'w9', kind: 'wall', name: 'Parede sem nível' },
      g9: { id: 'g9', kind: 'generic', sourceClass: 'IfcDuctSegment', name: 'Duto' },
    };
    const scene = {
      projectId: 'proj-sem-nivel',
      projectName: 'Sem Nível',
      entities: [
        entity('w9', 'wall', boxMesh(0, 0, 0, 1, 1, 1), { name: 'Parede sem nível' }),
        entity('g9', 'generic', boxMesh(1, 0, 0, 2, 1, 1), { name: 'Duto' }),
      ],
      materials: [],
      textures: [],
    };
    const project = baseProject(elementsNoLevel, []);
    project.elements.g9.color = '#00ff00';
    project.elements.g9.opacity = 0.25;
    const doc = decodeJson(await exportarIgz(IDENTITY_CTX, { project, scene, fileName: 's.igz' }));
    expect(doc.scene.layers.map((l) => l.name)).toEqual(['Layer 0', 'Paredes', 'Genéricos/Importados']);
    expect(doc.scene.groups.map((g) => g.name)).toEqual(['Parede sem nível', 'Duto']);
    const gParede = doc.scene.groups.find((g) => g.name === 'Parede sem nível')!;
    const gDuto = doc.scene.groups.find((g) => g.name === 'Duto')!;
    expect(gParede.layer).toBe('Paredes');
    expect(gDuto.ifc.class).toBe('IfcDuctSegment');
    expect(gDuto.layer).toBe('Genéricos/Importados');
    const faces = gDuto.faces;
    expect(faces[0].color).toEqual([0, 1, 0]);
    expect(faces[0].opacity).toBe(0.25);
    expect(faces[0].mat).toBeUndefined();
  });

  it('é determinístico: mesma entrada produz os mesmos bytes/JSON', async () => {
    const a = await exportarIgz(IDENTITY_CTX, { project: baseProject(elements, levels), scene: makeScene(), fileName: 'h.igz' });
    const b = await exportarIgz(IDENTITY_CTX, { project: baseProject(elements, levels), scene: makeScene(), fileName: 'outro.igz' });
    expect(Buffer.from(a).equals(Buffer.from(b))).toBe(true);
    const doc = decodeJson(a);
    expect(doc.scene.ifc_namespace).toMatch(/^[0-9a-f]{32}$/);
    // UID do elemento é hash determinístico do id do Hestia.
    const uids = [];
    for (const g of doc.scene.groups) {
      if (g.ifc) uids.push(g.uid);
    }
    expect(uids).toHaveLength(ids.length);
    expect(new Set(uids).size).toBe(ids.length);
    expect(uids.every((u) => /^[0-9a-f]{16}$/.test(u))).toBe(true);
  });
});

describe('exportar-ingetrazo: robustez', () => {
  it('ignora malhas ausentes, vazias, degeneradas e com números não finitos; não gera NaN/Infinity', async () => {
    const goodMesh = boxMesh(0, 0, 0, 1, 1, 1);
    const badPositions = [0, 0, 0, Number.NaN, 0, 0, 0, 1, 0, 0, 0, 1];
    const badMesh = {
      vertexCount: 4,
      indexCount: 6,
      positions: badPositions,
      indices: [0, 1, 2, 0, 2, 3],
      groups: [{ start: 0, count: 6, materialId: null }],
      hash: 'nan',
    };
    const degenMesh = {
      vertexCount: 3,
      indexCount: 3,
      positions: [0, 0, 0, 1, 0, 0, 2, 0, 0],
      indices: [0, 0, 1],
      groups: [{ start: 0, count: 3, materialId: null }],
      hash: 'deg',
    };
    const emptyMesh = { vertexCount: 0, indexCount: 0, positions: [], indices: [], groups: [], hash: 'vazio' };
    const scene = {
      projectId: 'proj-rob',
      projectName: 'Robustez',
      entities: [
        entity('ok', 'wall', goodMesh, { name: 'Ok', levelId: 'lv0', materialIds: ['nao-existe'] }),
        entity('nan', 'wall', badMesh, { levelId: 'lv0' }),
        entity('deg', 'wall', degenMesh, { levelId: 'lv0' }),
        entity('empty', 'wall', emptyMesh, { levelId: 'lv0' }),
        entity('nullmesh', 'wall', null, { levelId: 'lv0' }),
      ],
      materials: [{ id: 'outro', name: 'Outro', color: '#123456', opacity: 1 }],
      textures: [],
    };
    const project = baseProject({ ok: { id: 'ok', kind: 'wall', levelId: 'lv0', name: 'Ok' } }, [
      { id: 'lv0', name: 'Térreo', elevation: 0 },
    ]);
    const bytes = await exportarIgz(IDENTITY_CTX, { project, scene, fileName: 'r.igz' });
    const text = new TextDecoder().decode(bytes);
    expect(text).not.toMatch(/NaN|Infinity/);
    const doc = JSON.parse(text);
    const elements = [];
    for (const g of doc.scene.groups) {
      if (g.ifc) elements.push(g);
    }
    expect(elements).toHaveLength(1);
    expect(elements[0].name).toBe('Ok');
    expect(elements[0].faces).toHaveLength(6);
    expect(elements[0].faces[0].color).toEqual([0.8, 0.8, 0.8]);
    expect(elements[0].faces[0].mat).toBeUndefined();
  });

  it('solda vértices com ruído de ponto flutuante dentro de ~0,1 mm', async () => {
    // Cubo com 24 vértices repetidos (4 por face) e pequenos ruídos (< 0,05 mm): deve soldar em 6 quads.
    const corners = [
      [0, 0, 0], [2, 0, 0], [2, 2, 0], [0, 2, 0],
      [0, 0, 2], [2, 0, 2], [2, 2, 2], [0, 2, 2],
    ];
    const pos2 = [];
    const idx = [];
    const ids2 = [];
    const quadsC = [[0, 3, 2, 1], [4, 5, 6, 7], [0, 1, 5, 4], [3, 7, 6, 2], [0, 4, 7, 3], [1, 2, 6, 5]];
    let n = 0;
    for (const q of quadsC) {
      for (const ci of q) {
        const [x, y, z] = corners[ci];
        pos2.push(x + (n % 3 - 1) * 0.00002, y + (n % 2) * 0.00001, z + (n % 5 - 2) * 0.00001);
        ids2.push(n++);
      }
    }
    for (let f = 0; f < 6; f++) {
      const o = f * 4;
      idx.push(ids2[o], ids2[o + 1], ids2[o + 2], ids2[o], ids2[o + 2], ids2[o + 3]);
    }
    const mesh = {
      vertexCount: n,
      indexCount: idx.length,
      positions: pos2,
      indices: idx,
      groups: [{ start: 0, count: idx.length, materialId: null }],
      hash: 'solda',
    };
    const project = baseProject({ w: { id: 'w', kind: 'wall', levelId: 'lv0', name: 'W' } }, [{ id: 'lv0', name: 'T', elevation: 0 }]);
    const scene = {
      projectId: 'p',
      projectName: 'P',
      entities: [entity('w', 'wall', mesh, { levelId: 'lv0' })],
      materials: [],
      textures: [],
    };
    const doc = decodeJson(await exportarIgz(IDENTITY_CTX, { project, scene, fileName: 'w.igz' }));
    const g = doc.scene.groups.find((x) => x.name === 'W')!;
    expect(g.faces).toHaveLength(6);
    expect(g.edges).toHaveLength(12);
    // Todo vértice distinto compartilhado agora tem coordenadas exatas (grade 0,1 mm).
    const verts = new Set();
    for (const f of g.faces) for (const p of f.vertices) verts.add(p.join(','));
    expect(verts.size).toBe(8);
  });
});

describe('exportar-ingetrazo: texturas e ZIP (formato 2)', () => {
  const PNG_1X1 = Uint8Array.from([
    0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d, 0x49, 0x48, 0x44, 0x52,
    0x00, 0x00, 0x00, 0x01, 0x00, 0x00, 0x00, 0x01, 0x08, 0x02, 0x00, 0x00, 0x00, 0x90, 0x77, 0x53,
    0xde, 0x00, 0x00, 0x00, 0x0c, 0x49, 0x44, 0x41, 0x54, 0x08, 0xd7, 0x63, 0xf8, 0xcf, 0xc0, 0x00,
    0x00, 0x03, 0x01, 0x01, 0x00, 0x18, 0xdd, 0x8d, 0xb0, 0x00, 0x00, 0x00, 0x00, 0x49, 0x45, 0x4e,
    0x44, 0xae, 0x42, 0x60, 0x82,
  ]);

  const project = baseProject({ w: { id: 'w', kind: 'wall', levelId: 'lv0', name: 'Parede Tijolo' } }, [
    { id: 'lv0', name: 'Térreo', elevation: 0 },
  ]);
  const scene = {
    projectId: 'proj-tex',
    projectName: 'Textura',
    entities: [entity('w', 'wall', boxMesh(0, 0, 0, 1, 1, 1), { levelId: 'lv0', materialIds: ['matT'] })],
    materials: [
      {
        id: 'matT',
        name: 'Tijolo Aparente',
        color: '#aa5533',
        gloss: 0.2,
        opacity: 1,
        textures: [{ slot: 'color', textureId: 'tx1' }],
        textureMapping: { scaleMeters: 0.5, rotationDeg: 0, offsetMeters: [0, 0], repeat: true },
      },
    ],
    textures: [{ id: 'tx1', mime: 'image/png', hash: 'hash', uri: 'https://exemplo/tijolo.png' }],
  };

  it('embute textura em ZIP formato 2 com CRC32 válido e nome textures/<sha1-16>-<nome>', async () => {
    const seen = [];
    const ctx = {
      scene: {
        read: async () => scene,
        texture: async (id) => {
          seen.push(id);
          return id === 'tx1' ? { mime: 'image/png', bytes: PNG_1X1 } : null;
        },
      },
    };
    const zip = await exportarIgz(ctx, { project, scene, fileName: 'tex.igz' });
    expect(seen).toEqual(['tx1']);
    expect(zip[0]).toBe(0x50);
    expect(zip[1]).toBe(0x4b);
    const entries = parseStoredZip(zip);
    const sha16 = createHash('sha1').update(PNG_1X1).digest('hex').slice(0, 16);
    const expectedTexture = `textures/${sha16}-Tijolo_Aparente.png`;
    expect([...entries.keys()].sort()).toEqual(['document.json', expectedTexture]);
    expect(Buffer.from(entries.get(expectedTexture)).equals(Buffer.from(PNG_1X1))).toBe(true);
    const doc = JSON.parse(new TextDecoder().decode(entries.get('document.json')));
    expect(doc.igz_format).toBe(2);
    expect(doc.scene.materials).toEqual([
      {
        name: 'Tijolo Aparente',
        color: [0.666667, 0.333333, 0.2],
        texture: { embed: expectedTexture, sw: 0.5, sh: 0.5 },
      },
    ]);
    const g = doc.scene.groups.find((x) => x.ifc?.name === 'Parede Tijolo')!;
    expect(g.faces[0].texture).toEqual({ embed: expectedTexture, sw: 0.5, sh: 0.5 });
    expect(g.faces[0].mat).toBe('Tijolo Aparente');
  });

  it('sem bytes de textura, degrada para formato 1 (JSON) sem quebrar', async () => {
    const ctx = { scene: { texture: async () => null } };
    const bytes = await exportarIgz(ctx, { project, scene, fileName: 'sem-tex.igz' });
    const doc = decodeJson(bytes);
    expect(doc.igz_format).toBe(1);
    expect(doc.scene.materials).toEqual([
      { name: 'Tijolo Aparente', color: [0.666667, 0.333333, 0.2] },
    ]);
    const g = doc.scene.groups.find((x) => x.ifc?.name === 'Parede Tijolo')!;
    expect(g.faces[0].texture).toBeUndefined();
    expect(g.faces[0].mat).toBe('Tijolo Aparente');
  });
});

describe('exportar-ingetrazo: superfície contínua e materiais', () => {
  /** Duas águas que se encontram em x = 1, com a inclinação pedida. */
  const dobra = (dz: number) => ({
    positions: new Float32Array([0, 0, 0, 1, 0, dz, 1, 1, dz, 0, 1, 0, 2, 0, 0, 2, 1, 0]),
    indices: new Uint32Array([0, 1, 2, 0, 2, 3, 1, 4, 5, 1, 5, 2]),
  });
  const exportar = async (dz: number) => {
    const scene = { projectId: 'p', projectName: 'P', entities: [entity('t', 'terrain', dobra(dz))], materials: [], textures: [] };
    return decodeJson(await exportarIgz(IDENTITY_CTX, { project: baseProject(), scene, fileName: 'x.igz' })).scene.groups[0];
  };

  it('dobra suave perde a linha interna e quina real mantém', async () => {
    const suave = await exportar(0.1);
    expect(suave.faces).toHaveLength(2);
    const macias = suave.edges.filter((e: { soft?: boolean }) => e.soft);
    expect(macias).toHaveLength(1);
    expect([macias[0].a[0], macias[0].b[0]]).toEqual([1, 1]);
    expect((await exportar(1)).edges.some((e: { soft?: boolean }) => e.soft)).toBe(false);
  });

  it('materiais de mesma cor e nomes diferentes continuam separados', async () => {
    const mat = (id: string, name: string) => ({ id, name, color: '#ffffff', gloss: 0, opacity: 1 });
    const scene = {
      projectId: 'p', projectName: 'P', textures: [], materials: [mat('m1', 'Reboco'), mat('m2', 'Gesso')],
      entities: [
        entity('a', 'wall', boxMesh(0, 0, 0, 1, 1, 1), { materialIds: ['m1'] }),
        entity('b', 'ceiling', boxMesh(2, 0, 0, 3, 1, 1), { materialIds: ['m2'] }),
      ],
    };
    const doc = decodeJson(await exportarIgz(IDENTITY_CTX, { project: baseProject(), scene, fileName: 'x.igz' }));
    expect(doc.scene.materials.map((m: { name: string }) => m.name).sort()).toEqual(['Gesso', 'Reboco']);
  });
});
