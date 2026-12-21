/* eslint-disable max-lines -- contrato v2 (mensagens aditivas) fica no mesmo dono dos tipos do fio. */
/**
 * Contraparte TS do perfil de protocolo **1.2** do renderizador (`PROTOCOLO §1–§3`, `SCHEMAS §1–§2`).
 *
 * Esta é a **única** porta TS das formas do fio `render.*`; não redefine `protocol.ts`/`scene.ts`
 * (que continuam donos do 1.1 e da cena). O Rust é o oráculo: `crates/render/render-protocol`.
 * O cabeçalho de blob de 32 B (`PROTOCOLO §1.4`) é binário e fica para o canal de cena (F1.4).
 *
 * Regras herdadas que valem aqui:
 * - camelCase no fio; campo desconhecido é ignorado (aditivo), valor fora de faixa é erro;
 * - nada de pixels: `png/jpeg/image/frame/pixels/bitmap/screenshot` e `data:image/*` são recusados;
 * - `output` (singular) é spec do pedido; `outputs[]` é resultado do `done` (SCHEMAS §2);
 * - settings é objeto **completo** (replace), nunca patch.
 *
 * O JSON canônico e o `settingsHash` moram em `renderHash.ts` (dentro do `plugin-api`, porque a
 * fronteira `check-boundaries` proíbe depender de `@hestia/model`). O teste de paridade
 * `tests/render/contract/parity.test.ts` prova que o mesmo fixture produz o canônico/hash
 * idênticos ao Rust (T-V1-007/T-V1-057).
 */

import type { Envelope } from './protocol.ts';
import type { SceneCamera, CameraMode, SceneEntity, SceneLight, SceneMaterial, SceneTexture } from './scene.ts';

// ─────────────────────────────────────────────────────────────────────────────
// Versões, capacidades e códigos
// ─────────────────────────────────────────────────────────────────────────────

export const RENDER_PROTOCOL_VERSION = '1.2' as const;
export const RENDER_CONTRACT_PREFIX = 'render-scene/' as const;
export const RENDER_CONTRACT = 'render-scene/1.2' as const;
export const RENDER_DEFAULT_SEED = 42;
export const RENDER_DEFAULT_DEADLINE_MS = 300_000;
export const RENDER_MAX_DEADLINE_MS = 900_000;
export const RENDER_MAX_CONTROL_FRAME = 1024 * 1024;
export const RENDER_MAX_SCENE_FRAME = 64 * 1024 * 1024;
export const RENDER_MAX_OUTPUT_SIDE = 8192;
export const RENDER_MIN_OUTPUT_SIDE = 320;
export const RENDER_MAX_OUTPUT_PIXELS = 64_000_000;
export const RENDER_MAX_OUTPUT_SIDE_WEB = 4096;
export const RENDER_MAX_OUTPUT_PIXELS_WEB = 32_000_000;
/** Teto das amostras livres da captura (W35a); `0` continua auto e o enum antigo permanece válido. */
export const RENDER_MAX_STILL_SAMPLES = 65_536;
export const RENDER_BLAKE3_RE = /^blake3:[0-9a-f]{64}$/;

/** Códigos de `PROTOCOLO §3.13/§7.1` (protocolo/sessão). Inclui os 1.1 e os novos do 1.2. */
export type RenderErrorCode =
  | 'bad_frame' | 'unknown_type' | 'unsupported_version' | 'bad_manifest' | 'not_handshaken'
  | 'permission_denied' | 'bad_request' | 'out_of_order' | 'cancelled' | 'ack_timeout' | 'heartbeat_timeout'
  | 'image_payload_forbidden' | 'internal' | 'auth_failed' | 'unsupported_contract' | 'unsupported_feature'
  | 'bad_blob' | 'blob_timeout' | 'scene_too_large' | 'delta_too_large' | 'rate_limited' | 'invalid_settings'
  | 'unsupported' | 'bad_output';

/** Códigos conhecidos de `render.job.error`; desconhecido é preservado no fio (`other`). */
export type KnownJobErrorCode =
  | 'io' | 'out_of_memory' | 'invalid_settings' | 'invalid_scene' | 'stale_scene' | 'stale_camera' | 'stale_settings'
  | 'asset_missing' | 'asset_too_large' | 'busy' | 'unsupported' | 'unsupported_feature' | 'encoder_unavailable'
  | 'codec_unavailable' | 'frame_resolution_mismatch' | 'panorama_failed' | 'audio_unsupported' | 'gpu_lost'
  | 'timeout' | 'cancelled' | 'unknown_job' | 'bad_output' | 'internal';
export type JobErrorCode = KnownJobErrorCode | (string & {});

/** `PROTOCOLO §7.1`: o erro encerra a conexão. Igual a `ErrorCode::is_fatal` no Rust. */
export const FATAL_RENDER_ERRORS: ReadonlySet<RenderErrorCode> = new Set([
  'bad_frame', 'unsupported_version', 'out_of_order', 'auth_failed', 'scene_too_large', 'delta_too_large',
]);

const NON_RETRYABLE_JOB_ERRORS = new Set<string>([
  'invalid_settings', 'invalid_scene', 'asset_too_large', 'unsupported', 'unsupported_feature',
  'encoder_unavailable', 'frame_resolution_mismatch', 'audio_unsupported', 'unknown_job', 'bad_output',
]);

const KNOWN_JOB_ERRORS = new Set<string>([
  'io', 'out_of_memory', ...NON_RETRYABLE_JOB_ERRORS, 'stale_scene', 'stale_camera', 'stale_settings',
  'asset_missing', 'busy', 'codec_unavailable', 'panorama_failed', 'gpu_lost', 'timeout', 'cancelled', 'internal',
]);

/** Dica de retry da tabela de `PROTOCOLO §3.13`; código desconhecido conta como `internal`. */
export const jobErrorRetryable = (code: JobErrorCode): boolean => !NON_RETRYABLE_JOB_ERRORS.has(code);
/** Código efetivo para a UI (`PROTOCOLO §9.1 #6`); desconhecido vira `internal`. */
export const jobErrorEffective = (code: JobErrorCode): JobErrorCode => (KNOWN_JOB_ERRORS.has(code) ? code : 'internal');

/**
 * Capacidades exigidas por mensagem do render (`PROTOCOLO §2.3`), como **lista**: `scene.delta`
 * exige `scene.read` **e** `events.subscribe`, como `required_capabilities` no Rust.
 */
export const RENDER_REQUIRED_CAPABILITY: Readonly<Record<string, readonly string[] | undefined>> = {
  'scene.snapshot': ['scene.read'],
  'scene.delta': ['scene.read', 'events.subscribe'],
  'scene.resync': ['scene.read'],
  'camera.update': ['camera.read'],
  'viewport.rect': ['render.control'],
  'render.settings.set': ['render.control'],
  'render.cancel': ['render.control'],
  'render.job.stop': ['render.control'],
  'render.job.pause': ['render.control'],
  'render.job.resume': ['render.control'],
  'render.preview.pause': ['render.control'],
  'render.preview.resume': ['render.control'],
  'render.still.request': ['render.still'],
  'render.panorama.request': ['render.panorama'],
  'render.video.request': ['render.video'],
};

/** Flags de `hello.render.features` que a v1 pode anunciar (T-V1-050). As 35 completas são v2/F5/F6. */
export const RENDER_V1_FEATURES = [
  'mesh.inline', 'mesh.blob', 'mesh.normals', 'mesh.uvs', 'material.metalness', 'material.alpha',
  'terrain.plane', 'layers', 'panorama', 'video',
] as const;

/**
 * Flags 1.3 (aditivo, `CONTRATO-CENA §6.2`): o sidecar as anuncia como “aceito e guardado”; o render ainda não as usa.
 * Ficam fora de `RENDER_V1_FEATURES` (que é o oráculo 1.2 do `hello.render.features.json`).
 */
export const RENDER_V13_FEATURES = [
  'lights', 'material.emissive', 'texture.slots.metalness', 'texture.slots.ao', 'texture.slots.emissive', 'material.alphaMode',
] as const;
export type RenderFeature = (typeof RENDER_V1_FEATURES)[number] | (string & {});

// ─────────────────────────────────────────────────────────────────────────────
// Envelope e handshake (`PROTOCOLO §1.1/§2`)
// ─────────────────────────────────────────────────────────────────────────────

export interface ProtocolRange { min: string; max: string }
export type PreviewChannel = 'shm' | 'ws' | 'none';
export type TextureFormat = 'rgba8unorm' | 'rgba8unorm-srgb';
export type TextureDownscale = 'reject' | 'announced';
export type Backend = 'vulkan' | 'metal' | 'dx12' | 'webgpu';

export interface HelloLimits {
  maxEntities: number;
  maxTriangles: number;
  maxVerticesPerMesh: number;
  maxSnapshotBytes: number;
  maxDeltaBytes: number;
  maxTextureDim: number;
}

export interface TextureBlock {
  maxDimension: number;
  formats: TextureFormat[];
  mips: 'generated';
  compressed: false;
  decode: 'worker';
  cache: 'id+hash';
  downscale: TextureDownscale;
}

export interface WebBlock {
  budget: string;
  canvas: { width: number; height: number; dpr: number };
  scale: { min: number; gate: number; max: number };
  fps: { gate: number; target: number };
  frameP95Ms: number;
  memory: { workingSetTargetMiB: number; workingSetGateMiB: number; tabIdleMiB: number; tabPeakMiB: number };
  maxStillDim: number;
  maxStillMp: number;
  fallback: Array<'scale' | 'preset:draft' | 'maxFps:30' | 'error'>;
}

export interface ShmPreview {
  slots: 3;
  strideAlign: number;
  maxWidth: number;
  maxHeight: number;
  header: 'HSPV';
  version: 1;
  unlinkAfterFirstFrame: boolean;
}

/** Bloco aditivo `hello.render.shm`; só viaja com `preview:"shm"` e nunca com `web`. */
export interface ShmBlock { preview: ShmPreview }

export interface GpuInfo { adapter: string; vendor: string; backend: Backend }

export type MachineGpuType = 'integrada' | 'dedicada' | 'software' | 'desconhecida';
export type MachineLevelChoice = 'auto' | MachineLevel;

/** Perfil de hardware e nível detectado pelo backend (`hello.render.machine`, aditivo FP-30). */
export interface MachineInfo {
  detectedLevel: MachineLevel;
  gpuType: MachineGpuType;
  vramMb?: number;
  ramMb: number;
  adapter: string;
}

/** `hello.render` — perfil 1.2 efetivo (`PROTOCOLO §2.1`). `texture`/`web`/`shm` são opcionais. */
export interface HelloRender {
  protocol: typeof RENDER_PROTOCOL_VERSION | string;
  contract: string;
  features: RenderFeature[];
  limits: HelloLimits;
  texture?: TextureBlock;
  web?: WebBlock;
  shm?: ShmBlock;
  preview: PreviewChannel;
  gpu?: GpuInfo;
  machine?: MachineInfo;
}

/** `hello` 1.2. Distinto de `HelloMsg` (1.1) em `protocol.ts`: aqui `render` é tipado. */
export interface RenderHelloMsg extends Envelope {
  t: 'hello';
  protocol: ProtocolRange;
  manifest: Record<string, unknown>;
  auth?: { nonce: string };
  resume?: { sessionId: string; lastRevision: number };
  render?: HelloRender;
}

/** `welcome.render` — estado inicial do backend (`PROTOCOLO §2.2`). */
export interface WelcomeRender {
  contract: string;
  sceneRevision: number;
  settingsRev: number;
  outputRoots: string[];
  preview: PreviewChannel;
}

export interface RenderWelcomeMsg extends Envelope {
  t: 'welcome';
  protocol: string;
  api: string;
  sessionId: string;
  granted: string[];
  denied: string[];
  heartbeatMs: number;
  cameraMode: CameraMode;
  resumed: boolean;
  render?: WelcomeRender;
}

// ─────────────────────────────────────────────────────────────────────────────
// Settings (`SCHEMAS §1`) — forma do fio, camelCase
// ─────────────────────────────────────────────────────────────────────────────

export type PreviewQuality = 'draft' | 'balanced' | 'high';
export type QualityLevel = 'draft' | 'medium' | 'high' | 'ultra';
export type CapturePreset = 'draft' | 'medium' | 'high' | 'ultra' | 'capture';
export type TextureQuality = 'auto' | '2k' | '4k' | '8k';
export type SkyMode = 'cubemap' | 'screen' | 'hq';
export type HorizonPlate = 'off' | 'white' | 'desert' | 'forest' | 'mountains' | 'site' | 'town' | 'urban' | 'whiteGround';
export type GroundMode = 'project' | 'plane' | 'none';
export type RenderMaxFps = 0 | 30 | 60;

export interface SunSettings { intensity: number; moonIntensity: number; moonSize: number; starBrightness: number; sunSize?: number }
export interface CloudSettings {
  /** Clima automático (W28-N5); ausente = false e hash antigo preservado. */
  auto?: boolean;
  density: number; variety: number; cirrus: number; contrails: number;
  baseHeight: number; thickness: number; offsetX: number; offsetZ: number;
  /** Céu em camadas (0.2.9, aditivo): `'layered'`; ausente = o céu de sempre. */
  style?: 'layered';
  /** Altocúmulos (0.2.9, aditivo, 0..1). */
  altocumulus?: number;
  /** Predefinição de céu do painel (0.2.9, aditivo, informativo). */
  preset?: 'clear' | 'few' | 'partly' | 'overcast' | 'cirrus';
  /** Névoa do céu em camadas (0.2.9, aditivo, 0..1). */
  haze?: number;
  /** Realce do céu em camadas (0.2.9, aditivo, 0..1). */
  skyBoost?: number;
  /** Mistura de regimes e nuvens finas/esfumaçadas (aditivo, 0..1; 0 = céu legado). */
  wispiness?: number;
}
export interface WindSettings { strength: number; direction: number }
export interface FogSettings { density: number; height: number; steps: number }
export interface SkyboxSettings { file: string | null; rotation: number; brightness: number; sunFromBrightest: boolean; /** Aditivo (0.3.0): ausente = fundo visível. */ showBackground?: boolean }
export interface SkySettings {
  mode: SkyMode; updateInterval: number; horizonPlate: HorizonPlate; horizonRotation: number; skybox: SkyboxSettings;
}
export interface ExposureSettings { auto: boolean; mode?: 'auto' | 'interior' | 'manual'; target: number; ev: number; adaptationSpeed: number }
export interface GradeSettings {
  autoContrast: boolean; saturation: number; colorTemperature: number; colorTemperatureStrength: number;
  vignette: number; bloom: number; lensFlare: number; chromaticAberration: number;
  nightLook?: boolean;
}
export interface RenderAtmosphere {
  timeOfDay: number; date: string; timeZone: number; latitude: number; longitude: number; trueNorthOffset: number;
  sun: SunSettings; clouds: CloudSettings; wind: WindSettings; fog: FogSettings; sky: SkySettings;
  exposure: ExposureSettings; grade: GradeSettings;
  /** Raios de sol volumétricos (W59); aditivo, ausente = ligado com intensidade 0,5. */
  volumetric?: VolumetricSettings;
}
/** Raios de sol volumétricos (W59): `intensity` 0…1 com 0,5 = densidade padrão (1 = 2×). */
export interface VolumetricSettings { enabled: boolean; intensity: number }
/** Nível máximo do refino progressivo em repouso (G-repouso / G-pathtrace). */
export type IdleRefinementMaxLevel = 'preview' | 'high' | 'capture' | 'pathtrace';
/** Refino em repouso (G-repouso): aditivo; ausente = ligado até `capture`. */
export interface IdleRefinementSettings { enabled: boolean; maxLevel: IdleRefinementMaxLevel }
/** Nitidez adaptativa depois do TAA (W76): aditiva; ausente = ligada com força 0,4 (hash anterior). */
export interface SharpnessSettings { enabled: boolean; strength: number }
export interface RenderQualitySettings {
  preview: PreviewQuality; atmosphere: QualityLevel; shadows: QualityLevel; textures: TextureQuality;
  capture: CapturePreset; denoise: boolean; temporalAA: boolean; maxFps: RenderMaxFps;
  /** Refino progressivo em repouso (G-repouso); ausente = ligado até `capture`. */
  idleRefinement?: IdleRefinementSettings;
  /** Escala interna de renderização em movimento (`50..=100 %`; ausente = `67 %`). Aditivo (`G-upscale`). */
  movingRenderScale?: number;
  /** Nitidez adaptativa depois do TAA (W76): aditiva; ausente = ligada com força 0,4 (hash anterior). */
  sharpness?: SharpnessSettings;
  /** Remoção de ruído com IA opcional (`G-ia-denoise`): ausente = ligada quando instalada. */
  aiDenoise?: boolean;
  /** Escolha manual do nível da máquina (`auto|basico|medio|alto|referencia`, aditivo FP-30). */
  machineLevel?: MachineLevelChoice;
  /** Névoa na prévia (aditivo): `false` a desliga só na prévia interativa; ausente = ligada. */
  previewFog?: boolean;
}
export interface RenderShadowSettings { enabled: boolean; quality: QualityLevel; sharpness: number; cloudShadow: boolean }
export interface RenderGroundSettings { mode: GroundMode; color: string; roughness: number }
/** DOF e motion blur (`SPEC-POST-AA-LENTE §3/§4`); aditivo, ausente = desligado. */
export interface LensSettings {
  dofEnabled: boolean;
  /** Metros; `0` = foco automático no centro, senão `0,1…1000`. */
  focusDistance: number;
  /** f-number (`1…32`). */
  aperture: number;
  /** Intensidade do motion blur (`0…1`). */
  motionBlur: number;
}

/** Ajustes gerais de iluminação da cena (W68); aditivo, ausente = padrões e hash anterior. */
export interface LightingSettings {
  /** Multiplicador global das luminárias (`0…4`; `1` = fluxo do projeto). */
  artificialIntensity: number;
  /** `false` apaga todas as luminárias. */
  artificialEnabled: boolean;
  /** Multiplicador da luz rebatida/DDGI (`0…2`). */
  giIntensity: number;
  /** Multiplicador do céu/ambiente/IBL (`0…2`). */
  skyIntensity: number;
  /** Multiplicador do termo do sol (`0…2`). */
  sunIntensity: number;
  /** Brilho das lâmpadas/difusores visíveis (`0…4`; ausente = `1`). Aditivo (`G-luminarias`). */
  lampBrightness?: number;
  /** Intensidade/raio do halo de bloom nas luzes (`0…2`; ausente = `1`). Aditivo (`G-luminarias`). */
  lampHalo?: number;
}

/** Ajustes globais de textura e relevo (aba Texturas); aditivo, ausente = normal 1 e anti-repetição desligada. */
export interface TexturesSettings {
  /** Multiplicador global da intensidade do mapa normal (`0…2`, padrão `1`). */
  normalStrength: number;
  /** Ativa variação anti-repetição (stochastic tiling) em materiais com textura repetida. */
  antiTiling: boolean;
}

/** Curva de mapeamento tonal (`aces` = atual; `agx` = fílmica AgX). */
export type ToneCurve = 'aces' | 'agx';
/** Look 3D LUT embutido (`neutral` = identidade). */
export type ColorLook = 'neutral' | 'natural' | 'architectural' | 'warm' | 'cool';

/** Aparência de foto (G-foto): aditivo, ausente = tudo desligado / ACES / Neutro e hash anterior preservado. */
export interface PhotoSettings {
  localTonemap: number;
  autoWhiteBalance: boolean;
  toneCurve: ToneCurve;
  colorLook: ColorLook;
  colorLookStrength: number;
  filmGrain: number;
  lensFlare: number;
  chromaticAberration: number;
  godRays?: number;
  sunGlow?: number;
  sunStar?: number;
  sunGhosts?: number;
}

/** Objeto completo de settings (`SCHEMAS §1`); o mesmo conteúdo de `Project.render` projetado. */
export interface RenderSettings {
  version: 1;
  atmosphere: RenderAtmosphere;
  quality: RenderQualitySettings;
  shadows: RenderShadowSettings;
  ground: RenderGroundSettings;
  /** Lente de pós; ausente = DOF/motion blur desligados e hash anterior ao campo. */
  lens?: LensSettings;
  /** Iluminação geral; ausente = padrões e hash anterior ao campo. */
  lighting?: LightingSettings;
  /** Ajustes globais de textura; ausente = normalStrength 1, antiTiling false e hash anterior ao campo. */
  textures?: TexturesSettings;
  /** Aparência de foto (G-foto); ausente = desligado/ACES/Neutro e hash anterior ao campo. */
  photo?: PhotoSettings;
}

/** `render.settings.set` (host → plugin; `PROTOCOLO §3.5`). */
export interface RenderSettingsSetMsg extends Envelope {
  t: 'render.settings.set';
  settingsRev: number;
  settings: RenderSettings;
}

/**
 * `render.highlight.set` (interface → render, aditivo 0.2.9): destaque de material do conta-gotas.
 * Overlay do motor, fora da cena, dos materiais e do hash de settings. Lista vazia desliga.
 */
export interface RenderHighlightSetMsg extends Envelope {
  t: 'render.highlight.set';
  materialIds: string[];
  /** `pulse` (padrão): verde pulsando ~1 s e depois contorno; `outline`: direto ao contorno. */
  mode?: 'pulse' | 'outline';
}

/** `render.perf.set` (interface → render, aditivo FP-30): preferência manual da máquina fora do hash. */
export interface RenderPerfSetMsg extends Envelope {
  t: 'render.perf.set';
  level?: MachineLevelChoice;
  minScalePct?: number;
}

// ─────────────────────────────────────────────────────────────────────────────
// Câmera e jobs (`PROTOCOLO §3.4/§3.6–§3.13`)
// ─────────────────────────────────────────────────────────────────────────────

/** A câmera do fio é a mesma de `scene.ts` (`CONTRATO-CENA §3.7`). */
export type RenderCamera = SceneCamera;
export type CameraOrigin = 'hestia' | 'plugin';

export interface RenderCameraUpdateMsg extends Envelope {
  t: 'camera.update';
  camera: RenderCamera;
  cameraRev: number;
  origin: CameraOrigin;
}

export type StillFormat = 'png' | 'exr';
export type RenderLayer = 'alpha' | 'depth' | 'objectId' | 'materialId';
export type LayerFormat = 'exr' | 'png';
export type JobKind = 'still' | 'panorama' | 'video';

/** `output` do pedido (`SCHEMAS §2.3`); `dir` é omitido no web. */
export interface OutputSpec {
  dir?: string;
  basename: string;
  width: number;
  height: number;
  formats: StillFormat[];
  /** 0 = auto (legado) ou inteiro de 1 a 65 536 (W35a). */
  samples: number;
  /** "Até eu parar": sem alvo; acumula até `render.job.stop` (aditivo, W35a). */
  untilStopped?: boolean;
  alpha: boolean;
  layers: RenderLayer[];
  layerFormat: LayerFormat;
  objectIdMap: boolean;
}

export interface StillRequest extends Envelope {
  t: 'render.still.request';
  jobId: string;
  sceneRevision: number;
  cameraRev?: number;
  camera: RenderCamera;
  settingsRev?: number;
  settings: RenderSettings;
  settingsHash?: string;
  output: OutputSpec;
  deterministic: boolean;
  seed: number;
  deadlineMs: number;
}

export interface PanoramaSpec {
  width: number; height: number; stereo: boolean; yawOffsetDeg: number;
  format: StillFormat; pixelCopyRatio?: number;
}
export interface PanoramaOutputSpec {
  dir?: string; basename: string; format: StillFormat; alpha: boolean; layers: RenderLayer[];
}
export interface PanoramaRequest extends Envelope {
  t: 'render.panorama.request';
  jobId: string; sceneRevision: number; cameraRev?: number; camera: RenderCamera;
  settingsRev?: number; settings: RenderSettings; settingsHash?: string;
  panorama: PanoramaSpec; output: PanoramaOutputSpec;
  deterministic: boolean; seed: number; deadlineMs: number;
}

export type VideoBitrate = 'email' | 'web' | 'bluray' | 'maximum' | 'lossless';
export type VideoTransition = 'smooth' | 'cut' | 'hold';
export type VideoQualityMode = 'fast' | 'final';
export type StudioPreset = 'neutral' | 'light' | 'dark';
export interface VideoKeyframe {
  timestampSeconds: number;
  position: { x: number; y: number; z: number };
  lookAt: { x: number; y: number; z: number };
  up?: { x: number; y: number; z: number };
  fovY: number;
  hour?: number;
  date?: string;
  easing: 'linear' | 'smooth' | 'ease-in-out' | 'ease-in' | 'ease-out';
  smoothStartStop: boolean;
  transition?: VideoTransition;
  animateHour?: boolean;
  focusDistanceM?: number;
  apertureFStop?: number;
}
export interface VideoPath {
  fps: number; durationSeconds: number; bitrate: VideoBitrate;
  format: 'mp4' | 'mov' | 'png'; codec: 'auto' | 'h264' | 'hevc'; keyframes: VideoKeyframe[];
  qualityMode?: VideoQualityMode;
  samplesPerFrame?: number;
}
export interface VideoOutputSpec {
  dir?: string; basename: string; width: number; height: number;
  format: 'mp4' | 'mov' | 'png'; alpha: false;
}
export interface VideoRequest extends Envelope {
  t: 'render.video.request';
  jobId: string; sceneRevision: number; cameraRev?: number; camera: RenderCamera;
  settingsRev?: number; settings: RenderSettings; settingsHash?: string;
  path: VideoPath; output: VideoOutputSpec;
  deterministic: boolean; seed: number; deadlineMs: number;
}

/** Fase do job; desconhecida é preservada (`PROTOCOLO §9.1 #6`). */
export type Phase =
  | 'queued' | 'preparing' | 'building_bvh' | 'rendering' | 'denoising' | 'encoding' | 'writing' | 'done'
  | (string & {});

export interface JobAcceptedMsg extends Envelope {
  t: 'render.job.accepted';
  jobId: string; kind: JobKind; sceneRevision: number; estimatedMs?: number;
}
export interface JobProgressMsg extends Envelope {
  t: 'render.job.progress';
  jobId: string; phase: Phase; unit?: string; done?: number; total?: number; fraction?: number;
  etaMs?: number; samplesDone?: number;
  /** W75: etapa da preparação (`pipelines | clouds | gi`); aditivo, desconhecida é preservada. */
  stage?: string;
  frame?: number; totalFrames?: number; face?: number; strip?: number;
}
/** Um arquivo de `outputs[]`: caminho/handle + metadados, nunca pixels. */
export interface OutputFile {
  kind: string; format: string; path?: string; handle?: string; mime?: string;
  width: number; height: number; bytes: number; hash: string;
  colorSpace?: string; icc?: string; fps?: number; frames?: number; durationMs?: number;
}
export interface JobStats {
  ms: number; wallMs?: number; gpuMs?: number;
  oidnMs?: number; denoised?: boolean; denoiseWarning?: 'unavailable' | 'failed'; encodeMs?: number; writeMs?: number; thumbnailMs?: number;
  samples?: number; triangles?: number;
  drawCalls?: number; peakVramMb?: number; backend: Backend; preset?: CapturePreset;
}
export interface JobDoneMsg extends Envelope {
  t: 'render.job.done';
  jobId: string; kind: JobKind; sceneRevision: number; settingsHash: string; seed: number;
  frameIndex: number; exposureEv?: number; outputs: OutputFile[]; thumbnail?: OutputFile; stats: JobStats;
}
export interface JobErrorMsg extends Envelope {
  t: 'render.job.error';
  jobId?: string; phase?: Phase; code: JobErrorCode; message: string; retryable: boolean;
  detail?: Record<string, unknown>;
}
export interface RenderCancelMsg extends Envelope { t: 'render.cancel'; jobId: string }
/** W35a: "Parar e salvar" — encerra a acumulação e grava o still com as amostras feitas. */
export interface RenderJobStopMsg extends Envelope { t: 'render.job.stop'; jobId: string }
/** G-video: pausar e retomar o job de vídeo entre quadros. */
export interface RenderJobPauseMsg extends Envelope { t: 'render.job.pause'; jobId: string }
export interface RenderJobResumeMsg extends Envelope { t: 'render.job.resume'; jobId: string }
export interface RenderPreviewPauseMsg extends Envelope { t: 'render.preview.pause' }
export interface RenderPreviewResumeMsg extends Envelope { t: 'render.preview.resume' }

// ─────────────────────────────────────────────────────────────────────────────
// Contrato v2 (aditivo): viewport, delta de cena, estado e estatísticas
// ─────────────────────────────────────────────────────────────────────────────

/** Retângulo visível do palco em pixels CSS (contrato v2, interface → render). */
export interface ViewportRectMsg extends Envelope {
  t: 'viewport.rect';
  x: number;
  y: number;
  width: number;
  height: number;
  scale: number;
  visible: boolean;
}

/** Elemento de cena aceito por `scene.delta.upserts`; os mesmos tipos de `scene.snapshot`. */
export type SceneElement = SceneEntity | SceneMaterial | SceneTexture | SceneLight;

/**
 * `scene.delta` do contrato v2 (interface → render): upserts/removes por revisão.
 * A forma 1.2 (`delta.ops[]`) continua aceita no mesmo `t` e não foi removida.
 */
export interface SceneDeltaMsg extends Envelope {
  t: 'scene.delta';
  sceneRevision: number;
  upserts: SceneElement[];
  removes: string[];
}

export type RenderStateMode = 'interactive' | 'refining' | 'converged';

/** Nível de qualidade efetivo da máquina (`niveis.rs`, FP-29). */
export type MachineLevel = 'basico' | 'medio' | 'alto' | 'referencia';

/** `render.state` (render → interface, contrato v2): modo e progresso do refino. */
export interface RenderStateMsg extends Envelope {
  t: 'render.state';
  mode: RenderStateMode;
  samples: number;
  targetSamples: number;
}

/** `render.stats` (render → interface, contrato v2): medição por quadro da prévia. */
export interface RenderStatsMsg extends Envelope {
  t: 'render.stats';
  fps: number;
  frameMs: number;
  gpuMs: number | null;
  renderScale: number;
  width: number;
  height: number;
  /** Nível efetivo da máquina (`basico|medio|alto|referencia`, aditivo FP-29). */
  level?: MachineLevel;
  /** Economia do controlador de orçamento (`0..=3`, aditivo FP-29). */
  economy?: number;
}

/** G-materiais-vivo: atualização rápida "uniforme" só de materiais/texturas sem remontar malhas. */
export interface SceneMaterialsUpdateMsg extends Envelope {
  t: 'scene.materials.update';
  materials: Array<Record<string, unknown>>;
  textures?: Array<Record<string, unknown>>;
}

/** G-materiais-vivo: conta-gotas/drag não-bloqueante no palco (coordenadas normalizadas `0..1`). */
export interface RenderPickMsg extends Envelope {
  t: 'render.pick';
  x: number;
  y: number;
}

export type PickOrigem = 'projeto' | 'bloco' | 'componente';

export interface RenderPickResultMsg extends Envelope {
  t: 'render.pick.result';
  hit: boolean;
  entityId?: string;
  materialId?: string;
  rawMaterialId?: string;
  origem?: PickOrigem;
  slotId?: string;
}

/** G-materiais-vivo: geração em segundo plano da esfera de estúdio PBR (96 px / 256 px). */
export interface RenderMaterialPreviewMsg extends Envelope {
  t: 'render.materialPreview';
  hash: string;
  size: 96 | 256;
  material: Record<string, unknown>;
  textures?: Array<Record<string, unknown>>;
  studio?: StudioPreset;
}

export interface RenderMaterialPreviewResultMsg extends Envelope {
  t: 'render.materialPreview.result';
  hash: string;
  size: number;
  mime: string;
  thumbBase64?: string;
  cached?: boolean;
  error?: string;
}

export type PrepareStage = 'materiais-shaders' | 'iluminacao' | 'pronto';

/** Etapas reais da estabilização no servidor até o primeiro quadro estável (Pilar 3). */
export interface RenderPrepareStageMsg extends Envelope {
  t: 'render.prepare.stage';
  stage: PrepareStage;
  warmupHit?: boolean;
  elapsedMs?: number;
}
