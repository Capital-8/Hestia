import {
  obterEspecieVegetacao,
  type EspecieVegetacao,
  type IdadeVegetacao,
} from './catalogo.ts';
import { PARAMS_GRAMADO } from './gramado.ts';
import {
  gerarMalhaVegetacao,
  type GeometriaMalhaVegetacao,
  type SlotVegetacao,
} from './gerador.ts';
import { corDoSlot } from './coresTexturas.ts';
import { ehEspecieNova } from './geradorNovas.ts';

export interface CenaSnapshotVegetacao {
  contract: 'render-scene/1.3';
  projectId: string;
  projectName: string;
  revision: number;
  units: { length: 'm'; angle: 'rad' };
  axes: { up: 'z'; handedness: 'right'; east: 'x'; north: 'y' };
  sceneHash: { algo: 'sha256'; value: string };
  entities: Array<Record<string, unknown>>;
  materials: Array<Record<string, unknown>>;
  textures: Array<Record<string, unknown>>;
  lights: Array<Record<string, unknown>>;
  camera: Record<string, unknown>;
  terrain: { entityId: string | null; planeFallback: { color: string; roughness: number } };
  visibility: { mode: 'all'; hiddenLevels: string[]; hiddenCategories: string[] };
  overrides?: Record<string, { params: Record<string, unknown> }>;
}

function hex64(seed: string): string {
  let h1 = 0x811c9dc5;
  let h2 = 0x12345678;
  for (let i = 0; i < seed.length; i++) {
    const c = seed.charCodeAt(i);
    h1 = Math.imul(h1 ^ c, 0x01000193) >>> 0;
    h2 = Math.imul(h2 ^ (c + i), 0x85ebca6b) >>> 0;
  }
  const seg = `${h1.toString(16).padStart(8, '0')}${h2.toString(16).padStart(8, '0')}`;
  return seg.repeat(4);
}

function hashTag(seed: string): string {
  return `blake3:${hex64(seed)}`;
}

function identidade4x4(tx = 0, ty = 0, tz = 0, yaw = 0, scale = 1): number[] {
  const c = Math.cos(yaw) * scale;
  const s = Math.sin(yaw) * scale;
  return [c, s, 0, 0, -s, c, 0, 0, 0, 0, scale, 0, tx, ty, tz, 1];
}

/** Dimensão real (px) das texturas empacotadas em `public/texturas-vegetacao/`. */
export function dimensaoTexturaVegetacao(uri: string): { width: number; height: number } {
  const nome = uri.split('/').pop() ?? uri;
  if (
    nome.startsWith('casca_dracena')
    || nome.startsWith('folha_dracena')
    || nome.startsWith('folha_espada_barba')
  ) {
    return { width: 512, height: 512 };
  }
  if (nome.startsWith('manga_casca')) {
    return { width: 1024, height: 1024 };
  }
  if (nome.includes('casca_') || nome.includes('capitel_')) {
    return { width: 2048, height: 2048 };
  }
  return { width: 1024, height: 1024 };
}

function registraTextura(
  textures: Array<Record<string, unknown>>,
  vistas: Set<string>,
  uri: string,
  colorSpace: 'srgb' | 'linear',
): string {
  const id = `tex:${uri}`;
  if (!vistas.has(id)) {
    vistas.add(id);
    const mime = uri.endsWith('.jpg') || uri.endsWith('.jpeg') ? 'image/jpeg' : 'image/png';
    const { width, height } = dimensaoTexturaVegetacao(uri);
    textures.push({
      id,
      mime,
      uri,
      hash: `estudio:${uri}`,
      colorSpace,
      width,
      height,
    });
  }
  return id;
}

export function registrarMateriaisEspecie(
  sp: EspecieVegetacao,
  materials: Array<Record<string, unknown>>,
  textures: Array<Record<string, unknown>>,
  texVistas: Set<string>,
  matVistas: Set<string>,
): Record<SlotVegetacao, string> {
  const prefix = `veg_${sp.id}`;
  const garantir = (slot: SlotVegetacao, build: () => Record<string, unknown>): string => {
    const id = `${prefix}_${slot}`;
    if (!matVistas.has(id)) {
      matVistas.add(id);
      materials.push({ id, ...build() });
    }
    return id;
  };

  const folTex = registraTextura(textures, texVistas, sp.texturaFolha, 'srgb');
  const folNrm = registraTextura(textures, texVistas, sp.texturaFolhaNormal, 'linear');
  const folRough = registraTextura(textures, texVistas, sp.texturaFolhaRoughness, 'linear');
  const cascaTex = registraTextura(textures, texVistas, sp.texturaCasca, 'srgb');
  const cascaRough = registraTextura(textures, texVistas, sp.texturaCascaRoughness, 'linear');
  const cascaNrm = sp.texturaCascaNormal ? registraTextura(textures, texVistas, sp.texturaCascaNormal, 'linear') : undefined;

  const folhaBrilho = sp.rugosidadeFolha <= 0.26;
  const matFolha = garantir('folha', () => ({
    name: `${sp.id} Folha`,
    color: corDoSlot(sp, 'folha'),
    gloss: 1.0 - sp.rugosidadeFolha,
    opacity: 1.0,
    metalness: 0.0,
    clearcoat: folhaBrilho ? 0.36 : 0.0,
    clearcoatRoughness: folhaBrilho ? 0.22 : 0.0,
    alphaMode: 'mask',
    alphaCutoff: sp.alphaCutoff,
    doubleSided: true,
    normalScale: 0.85,
    uvSource: 'mesh',
    subsurface: sp.subsuperficieFolha,
    optics: { diffuseTransmission: sp.subsuperficieFolha },
    textureMapping: { scaleMeters: 1, rotationDeg: 0, offsetMeters: [0, 0], repeat: false, variation: false },
    textures: [
      { slot: 'color', textureId: folTex },
      { slot: 'normal', textureId: folNrm },
      { slot: 'roughness', textureId: folRough },
    ],
  }));

  const matFlor = sp.texturaFlor
    ? garantir('flor', () => {
        const tC = registraTextura(textures, texVistas, sp.texturaFlor!, 'srgb');
        const tN = sp.texturaFlorNormal ? registraTextura(textures, texVistas, sp.texturaFlorNormal, 'linear') : undefined;
        const tR = sp.texturaFlorRoughness ? registraTextura(textures, texVistas, sp.texturaFlorRoughness, 'linear') : undefined;
        const tx = [{ slot: 'color', textureId: tC }];
        if (tN) tx.push({ slot: 'normal', textureId: tN });
        if (tR) tx.push({ slot: 'roughness', textureId: tR });
        // A luz que atravessa folha puxa para o verde-amarelado; nas flores do terceiro grupo isso mudaria a cor.
        const translucidez = ehEspecieNova(sp.id) ? 0.05 : 0.72;
        return {
          name: `${sp.id} Flor`,
          color: corDoSlot(sp, 'flor'),
          gloss: 0.42,
          opacity: 1.0,
          metalness: 0.0,
          alphaMode: 'mask',
          alphaCutoff: 0.42,
          doubleSided: true,
          normalScale: 0.65,
          uvSource: 'mesh',
          subsurface: translucidez,
          optics: { diffuseTransmission: translucidez },
          textureMapping: { scaleMeters: 1, rotationDeg: 0, offsetMeters: [0, 0], repeat: false, variation: false },
          textures: tx,
        };
      })
    : matFolha;

  const matCasca = garantir('casca', () => {
    const tx = [
      { slot: 'color', textureId: cascaTex },
      { slot: 'roughness', textureId: cascaRough },
    ];
    if (cascaNrm) tx.push({ slot: 'normal', textureId: cascaNrm });
    return {
      name: `${sp.id} Casca`,
      color: corDoSlot(sp, 'casca'),
      gloss: sp.id === 'palmeira_imperial' ? 0.28 : 0.22,
      opacity: 1.0,
      metalness: 0.0,
      alphaMode: 'opaque',
      doubleSided: false,
      normalScale: 1.15,
      uvSource: 'mesh',
      textureMapping: { scaleMeters: 1, rotationDeg: 0, offsetMeters: [0, 0], repeat: true, variation: true },
      textures: tx,
    };
  });

  const matCapitel = sp.texturaCapitel
    ? garantir('capitel', () => ({
        name: `${sp.id} Capitel`,
        color: corDoSlot(sp, 'capitel'),
        gloss: 0.78,
        opacity: 1.0,
        metalness: 0.0,
        clearcoat: 0.38,
        clearcoatRoughness: 0.20,
        alphaMode: 'opaque',
        doubleSided: false,
        normalScale: 0.35,
        uvSource: 'mesh',
        textureMapping: { scaleMeters: 1, rotationDeg: 0, offsetMeters: [0, 0], repeat: true, variation: false },
        textures: [
          { slot: 'color', textureId: registraTextura(textures, texVistas, sp.texturaCapitel!, 'srgb') },
          {
            slot: 'roughness',
            textureId: registraTextura(textures, texVistas, sp.texturaCapitelRoughness ?? sp.texturaCascaRoughness, 'linear'),
          },
        ],
      }))
    : matCasca;

  const matFruto = garantir('fruto', () => ({
    name: `${sp.id} Fruto`,
    color: '#2a182d',
    gloss: 0.72,
    opacity: 1.0,
    metalness: 0.0,
    alphaMode: 'opaque',
    doubleSided: false,
    uvSource: 'mesh',
    textures: [],
  }));

  const matVaso = garantir('vaso', () => ({
    name: `${sp.id} Vaso`,
    color: '#b4a595',
    gloss: 0.35,
    opacity: 1.0,
    metalness: 0.0,
    alphaMode: 'opaque',
    doubleSided: false,
    uvSource: 'mesh',
    textures: [],
  }));

  const matSolo = garantir('solo', () => ({
    name: `${sp.id} Substrato`,
    color: '#3a2c20',
    gloss: 0.12,
    opacity: 1.0,
    metalness: 0.0,
    alphaMode: 'opaque',
    doubleSided: false,
    uvSource: 'mesh',
    textures: [],
  }));

  return {
    casca: matCasca,
    folha: matFolha,
    flor: matFlor,
    capitel: matCapitel,
    fruto: matFruto,
    vaso: matVaso,
    solo: matSolo,
  };
}

function empacotarMalha(
  geo: GeometriaMalhaVegetacao,
  hash: string,
  mats: Record<SlotVegetacao, string>,
  sharedOnly = false,
): Record<string, unknown> {
  if (sharedOnly) {
    return { hash, shared: true };
  }
  return {
    hash,
    shared: true,
    vertexCount: geo.vertexCount,
    indexCount: geo.indexCount,
    topology: 'triangles',
    positions: Array.from(geo.positions),
    normals: Array.from(geo.normals),
    uvs: Array.from(geo.uvs),
    windWeights: Array.from(geo.windWeights),
    indices: Array.from(geo.indices),
    aabb: [...geo.boundsMin, ...geo.boundsMax],
    groups: geo.groups.map((g) => ({
      start: g.start,
      count: g.count,
      materialId: mats[g.slot],
    })),
  };
}

export function criarCenaEstudioEspecie(
  especieId: string,
  opts?: {
    variacao?: number;
    idade?: IdadeVegetacao;
    distanciaM?: number;
    tintHex?: string;
    comGrama?: boolean;
  },
): CenaSnapshotVegetacao {
  const sp = obterEspecieVegetacao(especieId);
  const variacao = opts?.variacao ?? 0;
  const idade = opts?.idade ?? 'adulta';
  const malha = gerarMalhaVegetacao({ especieId: sp.id, variacao, idade });

  const materials: Array<Record<string, unknown>> = [
    {
      id: 'studio_ground',
      name: 'Solo Estudio',
      color: opts?.comGrama ? '#3c6e26' : '#8b8a82',
      gloss: 0.14,
      opacity: 1.0,
      metalness: 0.0,
      alphaMode: 'opaque',
      doubleSided: false,
      textures: [],
    },
  ];
  const textures: Array<Record<string, unknown>> = [];
  const texVistas = new Set<string>();
  const matVistas = new Set<string>(['studio_ground']);
  const mats = registrarMateriaisEspecie(sp, materials, textures, texVistas, matVistas);

  const h0 = hashTag(`${sp.id}_${variacao}_${idade}_lod0`);
  const h1 = hashTag(`${sp.id}_${variacao}_${idade}_lod1`);
  const h2 = hashTag(`${sp.id}_${variacao}_${idade}_lod2`);

  const chaoSize = 40;
  const chaoHash = hashTag('studio_chao_quad');
  const distM = opts?.distanciaM ?? Math.max(2.0, malha.alturaM * 1.45);
  const targetZ = Math.max(0.25, malha.alturaM * 0.48);
  const camZ = Math.max(1.2, malha.alturaM * 0.35 + distM * 0.12);
  const fov = (45 * Math.PI) / 180;

  const overrides: Record<string, { params: Record<string, unknown> }> = {};
  if (opts?.comGrama) {
    overrides.studio_ground = { params: { ...PARAMS_GRAMADO } };
  }

  return {
    contract: 'render-scene/1.3',
    projectId: `studio_${sp.id}`,
    projectName: `Estudio ${sp.id}`,
    revision: 1,
    units: { length: 'm', angle: 'rad' },
    axes: { up: 'z', handedness: 'right', east: 'x', north: 'y' },
    sceneHash: { algo: 'sha256', value: hex64(`scene_${sp.id}_${variacao}_${idade}`) },
    entities: [
      {
        id: 'chao_estudio',
        kind: 'terrain',
        visible: true,
        transform: identidade4x4(0, 0, 0),
        materialIds: ['studio_ground'],
        aabb: [-chaoSize, -chaoSize, 0, chaoSize, chaoSize, 0],
        mesh: {
          hash: chaoHash,
          shared: false,
          vertexCount: 4,
          indexCount: 6,
          topology: 'triangles',
          positions: [-chaoSize, -chaoSize, 0, chaoSize, -chaoSize, 0, chaoSize, chaoSize, 0, -chaoSize, chaoSize, 0],
          normals: [0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1],
          uvs: [0, 0, 10, 0, 10, 10, 0, 10],
          indices: [0, 1, 2, 0, 2, 3],
          groups: [{ start: 0, count: 6, materialId: 'studio_ground' }],
          aabb: [-chaoSize, -chaoSize, 0, chaoSize, chaoSize, 0],
        },
      },
      {
        id: `asset_lod1_${sp.id}`,
        kind: 'vegetation_asset',
        visible: false,
        transform: identidade4x4(),
        materialIds: Object.values(mats),
        mesh: empacotarMalha(malha.lod1, h1, mats, false),
      },
      {
        id: `asset_lod2_${sp.id}`,
        kind: 'vegetation_asset',
        visible: false,
        transform: identidade4x4(),
        materialIds: Object.values(mats),
        mesh: empacotarMalha(malha.lod2, h2, mats, false),
      },
      {
        id: `asset_lod0_${sp.id}`,
        kind: 'vegetation_asset',
        name: `l1=${h1}|l2=${h2}`,
        visible: false,
        transform: identidade4x4(),
        materialIds: Object.values(mats),
        mesh: empacotarMalha(malha.lod0, h0, mats, false),
      },
      {
        id: `planta_principal_${sp.id}`,
        kind: 'vegetation',
        name: `veg|t=${(opts?.tintHex ?? '#ffffff').replace('#', '')}|w=0.17|a=${sp.pesoVento.toFixed(2)}${sp.grupo === 'palmeiras' ? '|p=1' : ''}`, // units-ok: nome interno do material de vento na cena, não é texto de tela
        visible: true,
        transform: identidade4x4(0, 0, 0),
        materialIds: Object.values(mats),
        mesh: empacotarMalha(malha.lod0, h0, mats, true),
      },
    ],
    materials,
    textures,
    lights: [],
    camera: {
      projection: 'perspective',
      position: { x: 0, y: -distM, z: camZ },
      target: { x: 0, y: 0, z: targetZ },
      up: { x: 0, y: 0, z: 1 },
      fovY: fov,
      near: 0.1,
      far: 300,
    },
    terrain: {
      entityId: 'chao_estudio',
      planeFallback: { color: '#9d9c96', roughness: 0.95 },
    },
    visibility: { mode: 'all', hiddenLevels: [], hiddenCategories: [] },
    overrides: Object.keys(overrides).length > 0 ? overrides : undefined,
  };
}
