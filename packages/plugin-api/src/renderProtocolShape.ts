/**
 * Forma tipada do fio 1.2: projeção por allowlist (o que o `serde` mantém), medição de bytes
 * UTF-8 e leitura estrutural do `t` **antes** do parse (`PROTOCOLO §1.3/§1.7`).
 *
 * `encodeRenderFrame` não é passthrough: reconstrói a mensagem a partir dos campos que existem
 * nos tipos Rust, descartando campos desconhecidos e `$schema`/`$comment` em qualquer nível.
 * Os defaults do `serde` (`near/far/orthoHeight`, `samples`, `deadlineMs`, ...) são materializados
 * aqui, porque o Rust os serializa mesmo quando ausentes no quadro de entrada.
 */

type WireObject = Record<string, unknown>;

const isObj = (x: unknown): x is WireObject => typeof x === 'object' && x !== null && !Array.isArray(x);

function pick(value: unknown, keys: readonly string[]): WireObject {
  const out: WireObject = {};
  if (!isObj(value)) return out;
  for (const key of keys) if (value[key] !== undefined) out[key] = value[key];
  return out;
}

function mapChild(value: WireObject, key: string, clean: (child: unknown) => unknown): void {
  if (value[key] !== undefined) value[key] = clean(value[key]);
}

function mapArray(value: WireObject, key: string, clean: (child: unknown) => unknown): void {
  if (Array.isArray(value[key])) value[key] = (value[key] as unknown[]).map(clean);
}

const VEC3 = ['x', 'y', 'z'] as const;
const SETTINGS_KEYS = ['version', 'atmosphere', 'quality', 'shadows', 'ground', 'lens', 'lighting', 'textures', 'photo'] as const;
const ATMOSPHERE_KEYS = [
  'timeOfDay', 'date', 'timeZone', 'latitude', 'longitude', 'trueNorthOffset',
  'sun', 'clouds', 'wind', 'fog', 'sky', 'exposure', 'grade', 'volumetric',
] as const;
const SUN_KEYS = ['intensity', 'moonIntensity', 'moonSize', 'starBrightness', 'sunSize'] as const;
const CLOUDS_KEYS = ['auto', 'density', 'variety', 'cirrus', 'contrails', 'baseHeight', 'thickness', 'offsetX', 'offsetZ', 'style', 'altocumulus', 'preset', 'haze', 'skyBoost', 'wispiness'] as const;
const WIND_KEYS = ['strength', 'direction'] as const;
const FOG_KEYS = ['density', 'height', 'steps'] as const;
const SKY_KEYS = ['mode', 'updateInterval', 'horizonPlate', 'horizonRotation', 'skybox'] as const;
const SKYBOX_KEYS = ['file', 'rotation', 'brightness', 'sunFromBrightest', 'useAsLighting', 'showBackground'] as const;
const EXPOSURE_KEYS = ['auto', 'mode', 'target', 'ev', 'adaptationSpeed'] as const;
const GRADE_KEYS = [
  'autoContrast', 'saturation', 'colorTemperature', 'colorTemperatureStrength',
  'vignette', 'bloom', 'lensFlare', 'chromaticAberration', 'nightLook',
] as const;
const QUALITY_KEYS = ['preview', 'atmosphere', 'shadows', 'textures', 'capture', 'denoise', 'temporalAA', 'maxFps', 'edges', 'idleRefinement', 'movingRenderScale', 'sharpness', 'aiDenoise', 'machineLevel', 'previewFog'] as const;
const IDLE_REFINEMENT_KEYS = ['enabled', 'maxLevel'] as const;
const SHARPNESS_KEYS = ['enabled', 'strength'] as const;
const SHADOW_KEYS = ['enabled', 'quality', 'sharpness', 'cloudShadow'] as const;
const GROUND_KEYS = ['mode', 'color', 'roughness'] as const;
const LENS_KEYS = ['dofEnabled', 'focusDistance', 'aperture', 'motionBlur'] as const;
const LIGHTING_KEYS = ['artificialIntensity', 'artificialEnabled', 'giIntensity', 'skyIntensity', 'sunIntensity', 'lampBrightness', 'lampHalo'] as const;
const TEXTURES_SETTINGS_KEYS = ['normalStrength', 'antiTiling'] as const;
const PHOTO_KEYS = [
  'localTonemap',
  'autoWhiteBalance',
  'toneCurve',
  'colorLook',
  'colorLookStrength',
  'filmGrain',
  'lensFlare',
  'chromaticAberration',
  'godRays',
  'sunGlow',
  'sunStar',
  'sunGhosts',
] as const;
const VOLUMETRIC_KEYS = ['enabled', 'intensity'] as const;
const OUTPUT_KEYS = ['dir', 'basename', 'width', 'height', 'formats', 'samples', 'untilStopped', 'alpha', 'layers', 'layerFormat', 'objectIdMap'] as const;
const LIMIT_KEYS = ['maxEntities', 'maxTriangles', 'maxVerticesPerMesh', 'maxSnapshotBytes', 'maxDeltaBytes', 'maxTextureDim'] as const;
const TEXTURE_KEYS = ['maxDimension', 'formats', 'mips', 'compressed', 'decode', 'cache', 'downscale'] as const;
const WEB_KEYS = ['budget', 'canvas', 'scale', 'fps', 'frameP95Ms', 'memory', 'maxStillDim', 'maxStillMp', 'fallback'] as const;
const SHM_KEYS = ['preview'] as const;
const SHM_PREVIEW_KEYS = ['slots', 'strideAlign', 'maxWidth', 'maxHeight', 'header', 'version', 'unlinkAfterFirstFrame'] as const;
const STATS_KEYS = ['ms', 'wallMs', 'gpuMs', 'samples', 'triangles', 'drawCalls', 'peakVramMb', 'backend', 'preset'] as const;
const OUTPUT_FILE_KEYS = ['kind', 'format', 'path', 'handle', 'mime', 'width', 'height', 'bytes', 'hash', 'colorSpace', 'icc', 'fps', 'frames', 'durationMs'] as const;
const BLOB_KEYS = ['id', 'kind', 'byteLength', 'chunks', 'hash'] as const;

export function cleanVec3(value: unknown): unknown {
  return isObj(value) ? pick(value, VEC3) : value;
}

/** Parâmetros escalares de um override (o `serde` recusa objetos/arrays dentro de `params`). */
function cleanOverrideParams(value: unknown): unknown {
  if (!isObj(value)) return value;
  const out: WireObject = {};
  for (const [key, raw] of Object.entries(value)) {
    if (typeof raw === 'boolean' || typeof raw === 'string') out[key] = raw;
    else if (typeof raw === 'number' && Number.isFinite(raw)) out[key] = raw;
  }
  return out;
}

function cleanViewOverride(value: unknown): unknown {
  if (!isObj(value)) return value;
  const out = pick(value, ['color', 'opacity', 'gloss', 'textureMapping', 'params']);
  mapChild(out, 'textureMapping', (m) => (isObj(m) ? pick(m, ['scaleMeters', 'rotationDeg', 'offsetMeters', 'repeat']) : m));
  mapChild(out, 'params', cleanOverrideParams);
  return out;
}

export function cleanCamera(value: unknown): WireObject {
  const out = pick(value, ['projection', 'position', 'target', 'up', 'fovY', 'orthoHeight', 'near', 'far']);
  for (const key of ['position', 'target', 'up'] as const) mapChild(out, key, cleanVec3);
  // `#[serde(default)]` do Rust: o tipo é materializado mesmo quando o quadro omitiu o campo.
  out.orthoHeight ??= 0;
  out.near ??= 0.1;
  out.far ??= 1000;
  return out;
}

export function cleanRenderSettings(value: unknown): WireObject {
  const out = pick(value, SETTINGS_KEYS);
  if (isObj(out.atmosphere)) {
    const a = pick(out.atmosphere, ATMOSPHERE_KEYS);
    mapChild(a, 'sun', (v) => pick(v, SUN_KEYS));
    mapChild(a, 'clouds', (v) => {
      const clouds = pick(v, CLOUDS_KEYS);
      // Espelha o `skip_serializing_if`/`serde(default)` do Rust: `false` não entra no fio.
      if (clouds.auto === false) delete clouds.auto;
      return clouds;
    });
    mapChild(a, 'wind', (v) => pick(v, WIND_KEYS));
    mapChild(a, 'fog', (v) => pick(v, FOG_KEYS));
    mapChild(a, 'sky', (v) => {
      const sky = pick(v, SKY_KEYS);
      mapChild(sky, 'skybox', (box) => pick(box, SKYBOX_KEYS));
      return sky;
    });
    mapChild(a, 'exposure', (v) => pick(v, EXPOSURE_KEYS));
    mapChild(a, 'grade', (v) => pick(v, GRADE_KEYS));
    // `#[serde(default)]` do bloco de volumétrico: presente, o Rust materializa os dois campos.
    mapChild(a, 'volumetric', (v) => {
      const volumetric = pick(v, VOLUMETRIC_KEYS);
      volumetric.enabled ??= true;
      volumetric.intensity ??= 0.5;
      return volumetric;
    });
    out.atmosphere = a;
  }
  mapChild(out, 'quality', (v) => {
    const q = pick(v, QUALITY_KEYS);
    if (isObj(q.idleRefinement)) {
      const idle = pick(q.idleRefinement, IDLE_REFINEMENT_KEYS);
      idle.enabled ??= true;
      idle.maxLevel ??= 'capture';
      q.idleRefinement = idle;
    }
    // W76: `#[serde(default)]` do `SharpnessSettings`; o hash só tem `sharpness` se o settings o trouxer.
    if (isObj(q.sharpness)) {
      const sharpness = pick(q.sharpness, SHARPNESS_KEYS);
      sharpness.enabled ??= true;
      sharpness.strength ??= 0.4;
      q.sharpness = sharpness;
    }
    return q;
  });
  mapChild(out, 'shadows', (v) => pick(v, SHADOW_KEYS));
  mapChild(out, 'ground', (v) => pick(v, GROUND_KEYS));
  // `#[serde(default)]` de cada campo de `LensSettings`: o Rust materializa os defaults dentro do
  // objeto quando ele existe; o hash canônico só tem `lens` se o settings o trouxer.
  if (isObj(out.lens)) {
    const lens = pick(out.lens, LENS_KEYS);
    lens.dofEnabled ??= false;
    lens.focusDistance ??= 10;
    lens.aperture ??= 5.6;
    lens.motionBlur ??= 0;
    out.lens = lens;
  }
  // W68: `#[serde(default)]` de cada campo; o hash só tem `lighting` se o settings o trouxer.
  if (isObj(out.lighting)) {
    const lighting = pick(out.lighting, LIGHTING_KEYS);
    lighting.artificialIntensity ??= 1;
    lighting.artificialEnabled ??= true;
    lighting.giIntensity ??= 1;
    lighting.skyIntensity ??= 1;
    lighting.sunIntensity ??= 1;
    out.lighting = lighting;
  }
  if (isObj(out.textures)) {
    const textures = pick(out.textures, TEXTURES_SETTINGS_KEYS);
    textures.normalStrength ??= 1;
    textures.antiTiling ??= false;
    out.textures = textures;
  }
  if (isObj(out.photo)) {
    const photo = pick(out.photo, PHOTO_KEYS);
    photo.localTonemap ??= 0;
    photo.autoWhiteBalance ??= false;
    photo.toneCurve ??= 'aces';
    photo.colorLook ??= 'neutral';
    photo.colorLookStrength ??= 1;
    photo.filmGrain ??= 0;
    photo.lensFlare ??= 0;
    photo.chromaticAberration ??= 0;
    out.photo = photo;
  }
  return out;
}

export function cleanOutputSpec(value: unknown): WireObject {
  const out = pick(value, OUTPUT_KEYS);
  out.samples ??= 0;
  out.alpha ??= false;
  out.layers ??= [];
  out.layerFormat ??= 'exr';
  out.objectIdMap ??= false;
  return out;
}

export function cleanOutputFile(value: unknown): WireObject {
  return pick(value, OUTPUT_FILE_KEYS);
}

export function cleanStats(value: unknown): WireObject {
  return pick(value, STATS_KEYS);
}

function cleanProtocolRange(value: unknown): WireObject {
  return pick(value, ['min', 'max']);
}

function cleanTextureBlock(value: unknown): WireObject {
  return pick(value, TEXTURE_KEYS);
}

function cleanWebBlock(value: unknown): WireObject {
  const out = pick(value, WEB_KEYS);
  mapChild(out, 'canvas', (v) => pick(v, ['width', 'height', 'dpr']));
  mapChild(out, 'scale', (v) => pick(v, ['min', 'gate', 'max']));
  mapChild(out, 'fps', (v) => pick(v, ['gate', 'target']));
  mapChild(out, 'memory', (v) => pick(v, ['workingSetTargetMiB', 'workingSetGateMiB', 'tabIdleMiB', 'tabPeakMiB']));
  return out;
}

function cleanShmBlock(value: unknown): WireObject {
  return pick(value, SHM_KEYS);
}

export function cleanHelloRender(value: unknown): WireObject {
  const out = pick(value, ['protocol', 'contract', 'features', 'limits', 'texture', 'web', 'shm', 'preview', 'gpu', 'machine']);
  mapChild(out, 'limits', (v) => pick(v, LIMIT_KEYS));
  mapChild(out, 'texture', cleanTextureBlock);
  mapChild(out, 'web', cleanWebBlock);
  mapChild(out, 'shm', (v) => {
    const shm = cleanShmBlock(v);
    mapChild(shm, 'preview', (p) => pick(p, SHM_PREVIEW_KEYS));
    return shm;
  });
  mapChild(out, 'gpu', (v) => pick(v, ['adapter', 'vendor', 'backend']));
  mapChild(out, 'machine', (v) => pick(v, ['detectedLevel', 'gpuType', 'vramMb', 'ramMb', 'adapter']));
  return out;
}

export function cleanWelcomeRender(value: unknown): WireObject {
  return pick(value, ['contract', 'sceneRevision', 'settingsRev', 'outputRoots', 'preview']);
}

function cleanBlobs(value: unknown): unknown {
  return Array.isArray(value) ? value.map((blob) => pick(blob, BLOB_KEYS)) : value;
}

function cleanProtocolError(value: unknown): WireObject {
  return pick(value, ['code', 'message', 'fatal', 'detail']);
}

const ENVELOPE_KEYS = ['seq', 'id', 're'] as const;

function withEnvelope(raw: WireObject, body: WireObject): WireObject {
  return { t: raw.t, ...pick(raw, ENVELOPE_KEYS), ...body };
}

/** Reconstrói a mensagem do fio só com campos tipados (o resto é ignorado, como o `serde`). */
export function projectRenderMessage(raw: unknown): WireObject {
  if (!isObj(raw)) return {};
  const t = raw.t;
  switch (t) {
    case 'hello': {
      const body = pick(raw, ['protocol', 'manifest', 'auth', 'resume', 'render']);
      mapChild(body, 'protocol', cleanProtocolRange);
      mapChild(body, 'auth', (v) => pick(v, ['nonce']));
      mapChild(body, 'resume', (v) => pick(v, ['sessionId', 'lastRevision']));
      mapChild(body, 'render', cleanHelloRender);
      return withEnvelope(raw, body);
    }
    case 'welcome': {
      const body = pick(raw, ['protocol', 'api', 'sessionId', 'granted', 'denied', 'heartbeatMs', 'cameraMode', 'resumed', 'render']);
      body.granted ??= [];
      body.denied ??= [];
      mapChild(body, 'render', cleanWelcomeRender);
      return withEnvelope(raw, body);
    }
    case 'scene.snapshot': {
      const body = pick(raw, ['snapshot', 'blobs']);
      mapChild(body, 'blobs', cleanBlobs);
      return withEnvelope(raw, body);
    }
    case 'scene.delta': {
      // Contrato v2: `sceneRevision`/`upserts`/`removes`; a forma 1.2 (`delta`) continua no fio.
      const body = pick(raw, ['delta', 'sceneRevision', 'upserts', 'removes', 'blobs']);
      mapChild(body, 'blobs', cleanBlobs);
      return withEnvelope(raw, body);
    }
    case 'scene.resync':
      return withEnvelope(raw, pick(raw, ['reason']));
    case 'scene.materials.update':
      return withEnvelope(raw, pick(raw, ['materials', 'textures']));
    case 'camera.update': {
      const body = pick(raw, ['camera', 'cameraRev', 'origin']);
      mapChild(body, 'camera', cleanCamera);
      return withEnvelope(raw, body);
    }
    case 'viewport.rect':
      return withEnvelope(raw, pick(raw, ['x', 'y', 'width', 'height', 'scale', 'visible']));
    case 'render.state':
      return withEnvelope(raw, pick(raw, ['mode', 'samples', 'targetSamples']));
    case 'render.stats':
      return withEnvelope(raw, pick(raw, ['fps', 'frameMs', 'gpuMs', 'renderScale', 'width', 'height', 'level', 'economy']));
    case 'render.settings.set': {
      const body = pick(raw, ['settingsRev', 'settings']);
      mapChild(body, 'settings', cleanRenderSettings);
      return withEnvelope(raw, body);
    }
    case 'render.highlight.set':
      return withEnvelope(raw, pick(raw, ['materialIds', 'mode']));
    case 'render.perf.set':
      return withEnvelope(raw, pick(raw, ['level', 'minScalePct']));
    case 'render.still.request': {
      const body = pick(raw, [
        'jobId', 'sceneRevision', 'cameraRev', 'camera', 'settingsRev', 'settings', 'settingsHash',
        'output', 'deterministic', 'seed', 'deadlineMs',
      ]);
      mapChild(body, 'camera', cleanCamera);
      mapChild(body, 'settings', cleanRenderSettings);
      mapChild(body, 'output', cleanOutputSpec);
      body.deterministic ??= true;
      body.seed ??= 42;
      body.deadlineMs ??= 300_000;
      return withEnvelope(raw, body);
    }
    case 'render.cancel':
      return withEnvelope(raw, pick(raw, ['jobId']));
    case 'render.job.stop':
      return withEnvelope(raw, pick(raw, ['jobId']));
    case 'render.job.pause':
      return withEnvelope(raw, pick(raw, ['jobId']));
    case 'render.job.resume':
      return withEnvelope(raw, pick(raw, ['jobId']));
    case 'render.preview.pause':
    case 'render.preview.resume':
      return withEnvelope(raw, {});
    case 'render.video.request': {
      const body = pick(raw, [
        'jobId', 'sceneRevision', 'cameraRev', 'camera', 'settingsRev', 'settings', 'settingsHash',
        'path', 'output', 'deterministic', 'seed', 'deadlineMs',
      ]);
      mapChild(body, 'camera', cleanCamera);
      mapChild(body, 'settings', cleanRenderSettings);
      if (isObj(body.path)) {
        const path = pick(body.path, ['fps', 'durationSeconds', 'bitrate', 'format', 'codec', 'keyframes', 'qualityMode', 'samplesPerFrame']);
        mapArray(path, 'keyframes', (kf) => {
          const item = pick(kf, ['timestampSeconds', 'position', 'lookAt', 'up', 'fovY', 'hour', 'date', 'easing', 'smoothStartStop', 'transition', 'animateHour', 'focusDistanceM', 'apertureFStop']);
          mapChild(item, 'position', cleanVec3);
          mapChild(item, 'lookAt', cleanVec3);
          mapChild(item, 'up', cleanVec3);
          return item;
        });
        body.path = path;
      }
      if (isObj(body.output)) {
        const outSpec = pick(body.output, ['dir', 'basename', 'width', 'height', 'format', 'alpha']);
        outSpec.format ??= 'mp4';
        outSpec.alpha ??= false;
        body.output = outSpec;
      }
      body.deterministic ??= true;
      body.seed ??= 42;
      body.deadlineMs ??= 300_000;
      return withEnvelope(raw, body);
    }
    case 'render.job.accepted':
      return withEnvelope(raw, pick(raw, ['jobId', 'kind', 'sceneRevision', 'estimatedMs']));
    case 'render.job.progress':
      return withEnvelope(raw, pick(raw, [
        'jobId', 'phase', 'unit', 'done', 'total', 'fraction', 'etaMs', 'samplesDone', 'stage',
        'frame', 'totalFrames', 'face', 'strip',
      ]));
    case 'render.job.done': {
      const body = pick(raw, ['jobId', 'kind', 'sceneRevision', 'settingsHash', 'seed', 'frameIndex', 'exposureEv', 'outputs', 'stats']);
      mapArray(body, 'outputs', cleanOutputFile);
      mapChild(body, 'stats', cleanStats);
      body.frameIndex ??= 0;
      return withEnvelope(raw, body);
    }
    case 'render.job.error':
      return withEnvelope(raw, pick(raw, ['jobId', 'phase', 'code', 'message', 'retryable', 'detail']));
    case 'render.pick':
      return withEnvelope(raw, pick(raw, ['x', 'y']));
    case 'render.pick.result':
      return withEnvelope(raw, pick(raw, ['hit', 'entityId', 'materialId', 'rawMaterialId', 'origem', 'slotId']));
    case 'render.materialPreview':
      return withEnvelope(raw, pick(raw, ['hash', 'size', 'material', 'textures', 'studio']));
    case 'render.materialPreview.result':
      return withEnvelope(raw, pick(raw, ['hash', 'size', 'mime', 'thumbBase64', 'cached', 'error']));
    case 'overrides.set': {
      const body = pick(raw, ['materialId', 'override']);
      mapChild(body, 'override', cleanViewOverride);
      return withEnvelope(raw, body);
    }
    case 'overrides.clear':
      return withEnvelope(raw, pick(raw, ['materialId']));
    case 'overrides.state':
      return withEnvelope(raw, pick(raw, ['overrides']));
    case 'ack':
      return withEnvelope(raw, pick(raw, ['ack']));
    case 'ping':
    case 'pong':
      return withEnvelope(raw, pick(raw, ['n']));
    case 'bye':
      return withEnvelope(raw, pick(raw, ['reason']));
    case 'error': {
      const body = pick(raw, ['error']);
      mapChild(body, 'error', cleanProtocolError);
      return withEnvelope(raw, body);
    }
    default:
      return withEnvelope(raw, {});
  }
}

/** Bytes UTF-8 reais (`frame.len()` do Rust), sem alocar a codificação inteira. */
export function utf8ByteLength(text: string): number {
  let bytes = 0;
  for (let i = 0; i < text.length; i++) {
    const code = text.charCodeAt(i);
    if (code < 0x80) bytes += 1;
    else if (code < 0x800) bytes += 2;
    else if (code >= 0xd800 && code <= 0xdbff && i + 1 < text.length && text.charCodeAt(i + 1) >= 0xdc00 && text.charCodeAt(i + 1) <= 0xdfff) {
      bytes += 4;
      i++;
    } else bytes += 3; // BMP e substituto solto (o TextEncoder emitiria U+FFFD)
  }
  return bytes;
}

export { scanTopLevelType } from './renderProtocolScan.ts';
