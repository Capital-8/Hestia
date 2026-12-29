/**
 * Contrato de cena (API 1.x). Tudo é dado serializável em JSON, sem referência a stores, componentes ou estruturas
 * mutáveis do editor. A cena é descrita, não renderizada: não existe imagem neste contrato.
 *
 * Convenções (fixas na versão 1, também enviadas no snapshot em `units` e `axes`):
 *  - unidade: metro; ângulos em radiano;
 *  - eixos: destro, X leste, Y norte, Z para cima (a mesma convenção do modelo do Hestia);
 *  - matriz 4×4 em ordem de colunas (16 números), como no three.js / glTF; a geometria fica no espaço local do objeto.
 */

export type EntityId = string;
export type MaterialId = string;
export type TextureId = string;

export interface SceneUnits { length: 'm'; angle: 'rad' }
export interface SceneAxes { up: 'z'; handedness: 'right'; east: 'x'; north: 'y' }
export const SCENE_UNITS: SceneUnits = { length: 'm', angle: 'rad' };
export const SCENE_AXES: SceneAxes = { up: 'z', handedness: 'right', east: 'x', north: 'y' };

export interface SceneMeshBinaryAttr {
  offset: number;
  type: 'f32x4' | 'f32x3' | 'f32x2' | 'u32';
}

export interface SceneMeshBinaryLayout {
  positions?: SceneMeshBinaryAttr;
  normals?: SceneMeshBinaryAttr;
  uvs?: SceneMeshBinaryAttr;
  windWeights?: SceneMeshBinaryAttr;
  indices?: SceneMeshBinaryAttr;
}

export interface SceneMeshBinary {
  blobId: number;
  byteLength: number;
  layout: SceneMeshBinaryLayout;
}

/** Malha triangulada. `groups` divide o índice por material (um grupo = uma chamada de desenho). */
export interface SceneMesh {
  /** Nº de vértices (obrigatório no fio: o Rust recusa malha inline com 0). */
  vertexCount: number;
  /** Nº de índices (3 por triângulo). */
  indexCount: number;
  positions: number[];
  /** Normais por vértice (opcional; o plugin pode recalcular). */
  normals?: number[];
  /** Coordenadas de textura por vértice (opcional). */
  uvs?: number[];
  /** Pesos de vento por vértice (4 f32: tronco, galho, folha, altura); só vegetação. Fora do hash `HSM1`. */
  windWeights?: number[];
  /** Caixa local `[minX, minY, minZ, maxX, maxY, maxZ]`; nas plantas serve ao enquadramento e ao clique sem os arrays. */
  aabb?: [number, number, number, number, number, number];
  indices: number[];
  groups: Array<{ start: number; count: number; materialId: MaterialId | null }>;
  /** Hash de conteúdo: igual = geometria igual, o plugin pode reaproveitar o que já tem. */
  hash: string;
  /** Payload binário empacotado em `blobs[]` (`CONTRATO-CENA §3.3`). */
  binary?: SceneMeshBinary;
  /** `true` = só o hash (arrays vazios): a geometria já veio, completa, em outra entidade ou na sessão (`CONTRATO-CENA §3.3`). */
  shared?: boolean;
}

/** `kind` é o nome da família do Hestia em texto livre (`wall`, `floor`, `slab`, `roof`, `opening`...). */
export interface SceneEntity {
  id: EntityId;
  kind: string;
  name?: string;
  levelId?: string;
  /** Materiais de origem que a entidade usa (camadas do tipo). `mesh.groups` mapeia por triângulo quando o host sabe; senão `materialId: null`. */
  materialIds?: MaterialId[];
  /** Matriz local→mundo, 16 números. */
  transform: number[];
  /** null = entidade sem geometria própria (agrupador). */
  mesh: SceneMesh | null;
  visible: boolean;
}

export interface SceneMaterial {
  id: MaterialId;
  name: string;
  /** #rrggbb */
  color: string;
  /** 0 fosco … 1 espelhado (campo `gloss` do Hestia). */
  gloss: number;
  opacity: number;
  /** Índice de refração dielétrico (aditivo; ausente = 1,5). */
  ior?: number;
  /** 0 dielétrico … 1 metal (glTF); ausente = 0. */
  metalness?: number;
  /** Desenhar as duas faces (chapas, tecidos, faces do .skp com frente e verso iguais). Ausente = um lado só. */
  doubleSided?: boolean;
  /**
   * De onde vem a coordenada da textura: `world` (padrão) é o planar em metros de `textureMapping`; `mesh` usa os `uvs` da
   * malha (texturas embutidas dos blocos, em repetições da textura, origem no canto superior esquerdo).
   */
  uvSource?: 'world' | 'mesh';
  /** Texturas referenciadas por id (os bytes não viajam neste contrato; ver docs/plugins). */
  // spec: CONTRATO-CENA §3.4 (slots metalness/ao/emissive/height; height = POM da W55, aditivo)
  textures?: Array<{ slot: 'color' | 'normal' | 'roughness' | 'metalness' | 'ao' | 'emissive' | 'height'; textureId: TextureId }>;
  /** Como a textura cobre a superfície (só com `textures`): escala real, rotação, deslocamento e repetição. */
  textureMapping?: {
    /** Lado de um ladrilho da textura, em metros. */
    scaleMeters: number;
    /** Graus, anti-horário. */
    rotationDeg: number;
    /** Metros, no plano da textura. */
    offsetMeters: [number, number];
    repeat: boolean;
    /** Anti-repetição estocástica no render (G-materiais); ausente/false = tiling regular. */
    variation?: boolean;
  };
  // spec: CONTRATO-CENA §3.4 (campos aditivos; o sidecar já os aceita)
  /** Modo de alfa (`opaque` padrão). `mask` é aceito na 1.3 (o sidecar valida o limiar; o raster ainda usa 0,5 fixo). */
  alphaMode?: 'opaque' | 'blend' | 'mask';
  /** Limiar do modo `mask` em 0…1 (ausente = 0,5). Aceito e validado na 1.3; o raster ainda não o aplica. */
  alphaCutoff?: number;
  /** Emissivo (1.3): cor sRGB `#rrggbb` e multiplicador de intensidade (0 desliga). Aceito e guardado; o render ainda não o usa. */
  emissive?: { color: string; intensity: number };
  /** Intensidade do mapa de normal (1 = neutro). Ausente = 1. */
  normalScale?: number;
  /** W55: sheen de tecido (Charlie/Estevez-Kulla). Ausente = sem sheen (imagem de antes). */
  sheen?: SceneSheen;
  /** W55: GGX anisotrópico para metal escovado. Ausente = GGX isotrópico. */
  anisotropy?: SceneAnisotropy;
  /** W55: altura do relevo em metros (só com textura no slot `height`); ausente = sem POM. */
  heightScale?: number;
  /** 0.2.9: óptica de meio translúcido (tecido que difunde a luz, água com absorção e ondulação). Ausente = imagem de antes. */
  optics?: SceneOptics;
}

/** Óptica de meio translúcido (0.2.9): todos os campos opcionais; ausentes não mudam imagem nem hash. */
export interface SceneOptics {
  /** 0…1: fração da luz que atravessa o tecido e sai espalhada (voil); 0/ausente = película sem espalhamento. */
  diffuseTransmission?: number;
  /** Absorção por profundidade (Beer–Lambert): a cor que sobra depois de `distance` metros dentro do meio. */
  absorption?: SceneAbsorption;
  /** Ondulação procedural da superfície (normal perturbada; estática na captura, animável pela fase). */
  ripple?: SceneRipple;
}

/** Absorção por profundidade: `color` (`#rrggbb` sRGB) é a transmitância depois de `distance` metros (`0 < distance ≤ 100`). */
export interface SceneAbsorption {
  color: string;
  distance: number;
}

/** Ondulação da água: altura máxima (m, 0…0,05), comprimento de onda (m, 0,05…5; ausente = 0,35) e fase (rad). */
export interface SceneRipple {
  amplitude: number;
  wavelength?: number;
  phase?: number;
}

/** Sheen de tecido (W55): cor sRGB, rugosidade e peso próprios. */
export interface SceneSheen {
  /** `#rrggbb` sRGB do lóbulo de sheen. */
  color: string;
  /** Rugosidade perceptual (glTF direto, `α = r²`); ausente = 0,5. */
  roughness?: number;
  /** Peso em 0…1; ausente = 1. */
  intensity?: number;
}

/** Anisotropia do GGX (W55): força e direção no plano tangente. */
export interface SceneAnisotropy {
  /** 0…1: `at = α(1 + força)`, `ab = α(1 − força)`. */
  strength: number;
  /** Rotação em graus a partir da tangente da malha; ausente = 0. */
  rotationDeg?: number;
}

export interface SceneTexture {
  id: TextureId;
  mime: string;
  /** Hash do conteúdo. */
  hash: string;
  /** Origem endereçável (arquivo do projeto); nunca `data:` com imagem embutida. */
  uri: string;
  // spec: CONTRATO-CENA §3.5 (colorSpace por slot; normalConvention só no slot normal)
  /** Espaço de cor dos bytes: `srgb` para cor, `linear` para normal e rugosidade. Ausente = `srgb`. Incoerência com o slot = aviso. */
  colorSpace?: 'srgb' | 'linear';
  /** Convenção do mapa de normal: `gl` (+Y = +v, padrão do shader) ou `dx` (verde invertido; o sidecar inverte no carregamento). */
  normalConvention?: 'gl' | 'dx';
}

export type CameraMode = 'follow-hestia' | 'plugin-drives';

export interface Vec3 { x: number; y: number; z: number }

/** Tipos de `SceneLight` (`CONTRATO-CENA §3.6`, 1.3); `unsupported` é lido do fio, nunca emitido pelo host. */
export type SceneLightKind = 'point' | 'spot' | 'area' | 'unsupported';

/** Perfis fotométricos embutidos no renderizador (`G-luminarias`). */
export type SceneIesPreset = 'downlight_open' | 'spot_narrow' | 'wall_washer' | 'diffuse';

/**
 * Luz artificial da cena (`CONTRATO-CENA §3.6`, 1.3): espelho de `render-core::SceneLight` em camelCase.
 * Unidades no fio: `cd` (pontual/spot) e `cd/m2` (área). `lm` nunca vai no fio; a conversão é `luzParaCena`.
 */
export interface SceneLight {
  id: string;
  kind: SceneLightKind;
  /** Posição em metros, eixos do projeto (Z para cima). */
  position: Vec3;
  /** Só spot e área; vetor unitário do eixo do feixe. */
  direction?: Vec3;
  /** Cor de tint em sRGB, `#rrggbb`. */
  color: string;
  /** Na unidade de `unit`: `cd` (pontual/spot) ou `cd/m2` (área). */
  intensity: number;
  unit: string;
  /** Raio de influência em metros; ausente = derivado pelo renderizador. */
  range?: number;
  /** Spot: cone interno e externo em graus. */
  innerConeDeg?: number;
  outerConeDeg?: number;
  /** Área: largura e altura do emissor em metros. */
  width?: number;
  height?: number;
  castShadow: boolean;
  /** Perfil IES (`1.3`, opcional): caminho relativo dentro do projeto. */
  ies?: string;
  /** Perfil IES embutido selecionado na família/instância (`G-luminarias`, aditivo). */
  iesProfile?: SceneIesPreset;
  /** Conteúdo textual IESNA LM-63 importado (`G-luminarias`, aditivo). */
  iesData?: string;
  /** Mostra a lâmpada/difusor luminoso visível no render (`G-luminarias`, aditivo). */
  visibleLamp?: boolean;
  /** Raio efetivo da lâmpada/difusor em metros (`G-luminarias`, aditivo). */
  lampRadius?: number;
  /** Cor sRGB `#rrggbb` do difusor visível (`G-luminarias`, aditivo). */
  diffuserColor?: string;
}

export interface SceneCamera {
  projection: 'perspective' | 'orthographic';
  /** Ponto para onde a câmera olha (m). */
  target: Vec3;
  /** Posição da câmera (m). */
  position: Vec3;
  /** Vetor "para cima" da câmera. */
  up: Vec3;
  /** Campo de visão vertical, em radianos (perspectiva). */
  fovY: number;
  /** Altura visível em metros no plano do alvo (ortográfica). */
  orthoHeight: number;
  near: number;
  far: number;
}

/** Substituição de visualização de um material de origem. Não altera o material do projeto. */
export interface ViewMaterialOverride {
  color?: string;
  opacity?: number;
  gloss?: number;
  /** Parâmetros do renderizador que o Hestia só guarda (chaves e valores escalares). */
  params?: Record<string, number | string | boolean>;
}

export interface SceneSnapshot {
  /** ID estável do projeto (persistido no arquivo). */
  projectId: string;
  projectName: string;
  /** Contador que cresce a cada alteração da cena que o host publica. */
  revision: number;
  units: SceneUnits;
  axes: SceneAxes;
  /** Contrato do fio (`render-scene/1.3`, aditivo sobre 1.2); obrigatório no Rust. */
  contract?: string;
  /** Hash canônico da cena (`{algo:'sha256', value}`); obrigatório no Rust. */
  sceneHash?: { algo: string; value: string };
  entities: SceneEntity[];
  materials: SceneMaterial[];
  textures: SceneTexture[];
  /** Luzes artificiais (1.3: aceitas e guardadas); ausente = nenhuma, como nos snapshots anteriores. */
  lights?: SceneLight[];
  camera: SceneCamera;
  /** Terreno (geometria/fallback); obrigatório no Rust. */
  terrain?: { entityId?: EntityId | null; planeFallback?: { color: string; roughness: number } };
  /** Substituições de visualização deste plugin, por id do material de origem. */
  overrides: Record<MaterialId, ViewMaterialOverride>;
}

export type SceneOp =
  | { op: 'entity.add'; entity: SceneEntity }
  | { op: 'entity.update'; entity: SceneEntity }
  | { op: 'entity.remove'; id: EntityId }
  | { op: 'material.add'; material: SceneMaterial }
  | { op: 'material.update'; material: SceneMaterial }
  | { op: 'material.remove'; id: MaterialId }
  | { op: 'texture.add'; texture: SceneTexture }
  | { op: 'texture.update'; texture: SceneTexture }
  | { op: 'texture.remove'; id: TextureId }
  // spec: CONTRATO-CENA §4.1 (light.*, 1.3: aceitas e guardadas)
  | { op: 'light.add'; light: SceneLight }
  | { op: 'light.update'; light: SceneLight }
  | { op: 'light.remove'; id: string };

/** Atualização incremental: só vale sobre `baseRevision`. Fora de ordem → o plugin pede `scene.resync`. */
export interface SceneDelta {
  baseRevision: number;
  revision: number;
  ops: SceneOp[];
}

export const IDENTITY_MATRIX: readonly number[] = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
