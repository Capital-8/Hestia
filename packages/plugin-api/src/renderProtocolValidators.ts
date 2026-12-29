/* eslint-disable max-lines -- validadores de todos os blocos do settings numa só função; a ordem segue o Rust. */
/**
 * Validadores de forma do perfil 1.2 (`PROTOCOLO §1–§3`, `SCHEMAS §1–§2`).
 *
 * Separado de `renderProtocolCodec.ts` para não estourar o limite de linhas do lint. A ordem e os
 * códigos seguem o Rust (`crates/render/render-protocol`): forma inválida é `bad_request`; faixa de
 * settings é `invalid_settings`; payload acima do permitido é `unsupported`/`unsupported_feature`.
 */

import { renderSettingsHash } from './renderHash.ts';
import {
  RENDER_BLAKE3_RE,
  RENDER_MAX_DEADLINE_MS,
  RENDER_MAX_OUTPUT_PIXELS,
  RENDER_MAX_OUTPUT_PIXELS_WEB,
  RENDER_MAX_OUTPUT_SIDE,
  RENDER_MAX_OUTPUT_SIDE_WEB,
  RENDER_MAX_STILL_SAMPLES,
  RENDER_MIN_OUTPUT_SIDE,
  RENDER_PROTOCOL_VERSION,
  type HelloRender,
  type RenderErrorCode,
} from './renderProtocol.ts';
import { cleanRenderSettings } from './renderProtocolShape.ts';

export interface RenderValidationIssue { code: RenderErrorCode; field?: string; message: string }

const issue = (code: RenderErrorCode, field: string | undefined, message: string): RenderValidationIssue => ({ code, field, message });
const isObj = (x: unknown): x is Record<string, unknown> => typeof x === 'object' && x !== null && !Array.isArray(x);
const isInt = (x: unknown, min = 0, max = Number.MAX_SAFE_INTEGER): x is number => typeof x === 'number' && Number.isSafeInteger(x) && x >= min && x <= max;
const isNum = (x: unknown): x is number => typeof x === 'number' && Number.isFinite(x);
const isU32 = (x: unknown): x is number => isInt(x, 0, 0xffff_ffff);
const inRange = (name: string, v: unknown, min: number, max: number, out: RenderValidationIssue[]): void => {
  if (!isNum(v) || v < min || v > max) out.push(issue('invalid_settings', name, `${name} fora de ${min}..=${max} (sem clamp)`));
};
const oneOf = <T extends string>(name: string, v: unknown, values: readonly T[], out: RenderValidationIssue[]): v is T => {
  if (typeof v !== 'string' || !values.includes(v as T)) {
    out.push(issue('invalid_settings', name, `${name} fora do enum`));
    return false;
  }
  return true;
};
const isDate = (s: unknown): boolean => {
  if (typeof s !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  const month = Number(s.slice(5, 7));
  const day = Number(s.slice(8, 10));
  return month >= 1 && month <= 12 && day >= 1 && day <= 31;
};
const isHex = (s: unknown): boolean => typeof s === 'string' && /^#[0-9a-fA-F]{6}$/.test(s);
const ZERO_HASH = `blake3:${'0'.repeat(64)}`;

/** `skybox.file` é caminho **relativo** `.hdr`/`.exr` (`SCHEMAS §1.1`), como no modelo/Rust. */
const isRelativeSkyboxPath = (file: unknown): boolean => {
  if (typeof file !== 'string' || file.trim() === '' || file.includes('\0')) return false;
  if (file.startsWith('/') || file.includes('\\') || file.includes(':')) return false;
  if (file.split('/').some((part) => part === '..')) return false;
  return /\.(hdr|exr)$/i.test(file);
};

/** Valida o settings completo (`SCHEMAS §1.3`). Nunca aproxima valores (sem clamp). */
export function validateRenderSettings(value: unknown): RenderValidationIssue[] {
  const out: RenderValidationIssue[] = [];
  if (!isObj(value)) return [issue('invalid_settings', 'settings', 'settings precisa ser objeto')];
  const s = value;
  if (s.version !== 1) out.push(issue('invalid_settings', 'version', 'settings.version deve ser 1'));
  const a = s.atmosphere;
  if (!isObj(a)) return [...out, issue('invalid_settings', 'atmosphere', 'atmosphere ausente')];
  inRange('atmosphere.timeOfDay', a.timeOfDay, 0, 24, out);
  if (!isDate(a.date)) out.push(issue('invalid_settings', 'atmosphere.date', 'date não é YYYY-MM-DD válida'));
  if (!isInt(a.timeZone, -12, 14)) out.push(issue('invalid_settings', 'atmosphere.timeZone', 'timeZone fora de -12..14'));
  inRange('atmosphere.latitude', a.latitude, -90, 90, out);
  inRange('atmosphere.longitude', a.longitude, -180, 180, out);
  inRange('atmosphere.trueNorthOffset', a.trueNorthOffset, -180, 180, out);

  const sun = a.sun; const clouds = a.clouds; const wind = a.wind; const fog = a.fog; const sky = a.sky; const exp = a.exposure; const grade = a.grade;
  if (!isObj(sun) || !isObj(clouds) || !isObj(wind) || !isObj(fog) || !isObj(sky) || !isObj(exp) || !isObj(grade)) {
    return [...out, issue('invalid_settings', 'atmosphere', 'blocos de atmosphere ausentes')];
  }
  inRange('atmosphere.sun.intensity', sun.intensity, 0, 2, out);
  inRange('atmosphere.sun.moonIntensity', sun.moonIntensity, 0, 2, out);
  inRange('atmosphere.sun.moonSize', sun.moonSize, 0.5, 8, out);
  inRange('atmosphere.sun.starBrightness', sun.starBrightness, 0, 3, out);
  if (sun.sunSize !== undefined) inRange('atmosphere.sun.sunSize', sun.sunSize, 1, 8, out);
  if (clouds.auto !== undefined && typeof clouds.auto !== 'boolean') {
    out.push(issue('invalid_settings', 'atmosphere.clouds.auto', 'atmosphere.clouds.auto deve ser booleano'));
  }
  inRange('atmosphere.clouds.density', clouds.density, 0, 1, out);
  inRange('atmosphere.clouds.variety', clouds.variety, 0, 1, out);
  inRange('atmosphere.clouds.cirrus', clouds.cirrus, 0, 1, out);
  if (!isInt(clouds.contrails, 0, 8)) out.push(issue('invalid_settings', 'atmosphere.clouds.contrails', 'contrails fora de 0..8'));
  inRange('atmosphere.clouds.baseHeight', clouds.baseHeight, 200, 5000, out);
  inRange('atmosphere.clouds.thickness', clouds.thickness, 100, 3000, out);
  inRange('atmosphere.clouds.offsetX', clouds.offsetX, -20000, 20000, out);
  inRange('atmosphere.clouds.offsetZ', clouds.offsetZ, -20000, 20000, out);
  if (clouds.style !== undefined && clouds.style !== 'layered') {
    out.push(issue('invalid_settings', 'atmosphere.clouds.style', 'atmosphere.clouds.style deve ser "layered"'));
  }
  if (clouds.altocumulus !== undefined) inRange('atmosphere.clouds.altocumulus', clouds.altocumulus, 0, 1, out);
  if (clouds.haze !== undefined) inRange('atmosphere.clouds.haze', clouds.haze, 0, 1, out);
  if (clouds.skyBoost !== undefined) inRange('atmosphere.clouds.skyBoost', clouds.skyBoost, 0, 1, out);
  if (clouds.wispiness !== undefined) inRange('atmosphere.clouds.wispiness', clouds.wispiness, 0, 1, out);
  if (clouds.preset !== undefined && !['clear', 'few', 'partly', 'overcast', 'cirrus'].includes(clouds.preset as string)) {
    out.push(issue('invalid_settings', 'atmosphere.clouds.preset', 'atmosphere.clouds.preset desconhecido'));
  }
  inRange('atmosphere.wind.strength', wind.strength, 0, 1, out);
  inRange('atmosphere.wind.direction', wind.direction, 0, 360, out);
  inRange('atmosphere.fog.density', fog.density, 0, 1, out);
  inRange('atmosphere.fog.height', fog.height, 1, 500, out);
  if (!isInt(fog.steps) || (fog.steps !== 0 && (fog.steps < 8 || fog.steps > 96))) {
    out.push(issue('invalid_settings', 'atmosphere.fog.steps', 'fog.steps deve ser 0 ou 8..96'));
  }
  if (a.volumetric !== undefined) {
    if (!isObj(a.volumetric)) {
      out.push(issue('invalid_settings', 'atmosphere.volumetric', 'volumetric precisa ser objeto'));
    } else {
      if (typeof a.volumetric.enabled !== 'boolean') {
        out.push(issue('invalid_settings', 'atmosphere.volumetric.enabled', 'atmosphere.volumetric.enabled deve ser booleano'));
      }
      inRange('atmosphere.volumetric.intensity', a.volumetric.intensity, 0, 1, out);
    }
  }
  oneOf('atmosphere.sky.mode', sky.mode, ['cubemap', 'screen', 'hq'], out);
  inRange('atmosphere.sky.updateInterval', sky.updateInterval, 0, 2, out);
  oneOf('atmosphere.sky.horizonPlate', sky.horizonPlate, ['off', 'white', 'desert', 'forest', 'mountains', 'site', 'town', 'urban', 'whiteGround'], out);
  inRange('atmosphere.sky.horizonRotation', sky.horizonRotation, 0, 1, out);
  const skybox = sky.skybox;
  if (!isObj(skybox)) {
    out.push(issue('invalid_settings', 'atmosphere.sky.skybox', 'skybox ausente'));
  } else {
    if (skybox.file !== null && !isRelativeSkyboxPath(skybox.file)) {
      out.push(issue('invalid_settings', 'atmosphere.sky.skybox.file', 'file deve ser caminho relativo .hdr ou .exr'));
    }
    inRange('atmosphere.sky.skybox.rotation', skybox.rotation, 0, 360, out);
    inRange('atmosphere.sky.skybox.brightness', skybox.brightness, 0, 2, out);
    if (typeof skybox.sunFromBrightest !== 'boolean') out.push(issue('invalid_settings', 'atmosphere.sky.skybox.sunFromBrightest', 'booleano'));
    if (skybox.showBackground !== undefined && typeof skybox.showBackground !== 'boolean') {
      out.push(issue('invalid_settings', 'atmosphere.sky.skybox.showBackground', 'booleano'));
    }
  }
  inRange('atmosphere.exposure.target', exp.target, 0.05, 0.95, out);
  inRange('atmosphere.exposure.ev', exp.ev, -18, 10, out);
  inRange('atmosphere.exposure.adaptationSpeed', exp.adaptationSpeed, 0.1, 10, out);
  if (typeof exp.auto !== 'boolean') out.push(issue('invalid_settings', 'atmosphere.exposure.auto', 'booleano'));
  if (exp.mode !== undefined) oneOf('atmosphere.exposure.mode', exp.mode, ['auto', 'interior', 'manual'], out);
  inRange('atmosphere.grade.saturation', grade.saturation, 0, 2, out);
  inRange('atmosphere.grade.colorTemperature', grade.colorTemperature, 2000, 12000, out);
  inRange('atmosphere.grade.colorTemperatureStrength', grade.colorTemperatureStrength, 0, 1, out);
  inRange('atmosphere.grade.vignette', grade.vignette, 0, 1, out);
  inRange('atmosphere.grade.bloom', grade.bloom, 0, 1, out);
  inRange('atmosphere.grade.lensFlare', grade.lensFlare, 0, 1, out);
  inRange('atmosphere.grade.chromaticAberration', grade.chromaticAberration, 0, 1, out);

  const q = s.quality;
  if (!isObj(q)) return [...out, issue('invalid_settings', 'quality', 'quality ausente')];
  oneOf('quality.preview', q.preview, ['draft', 'balanced', 'high'], out);
  oneOf('quality.atmosphere', q.atmosphere, ['draft', 'medium', 'high', 'ultra'], out);
  oneOf('quality.shadows', q.shadows, ['draft', 'medium', 'high', 'ultra'], out);
  oneOf('quality.textures', q.textures, ['auto', '2k', '4k', '8k'], out);
  oneOf('quality.capture', q.capture, ['draft', 'medium', 'high', 'ultra', 'capture'], out);
  if (q.denoise === true) out.push(issue('unsupported_feature', 'quality.denoise', 'denoise é F6; v1 exige false'));
  else if (typeof q.denoise !== 'boolean') out.push(issue('invalid_settings', 'quality.denoise', 'booleano'));
  if (typeof q.temporalAA !== 'boolean') out.push(issue('invalid_settings', 'quality.temporalAA', 'booleano'));
  if (!isInt(q.maxFps) || ![0, 30, 60].includes(q.maxFps)) out.push(issue('invalid_settings', 'quality.maxFps', 'maxFps deve ser 0, 30 ou 60'));
  if (q.idleRefinement !== undefined) {
    if (!isObj(q.idleRefinement)) {
      out.push(issue('invalid_settings', 'quality.idleRefinement', 'idleRefinement precisa ser objeto'));
    } else {
      if (q.idleRefinement.enabled !== undefined && typeof q.idleRefinement.enabled !== 'boolean') {
        out.push(issue('invalid_settings', 'quality.idleRefinement.enabled', 'booleano'));
      }
      if (q.idleRefinement.maxLevel !== undefined) {
        oneOf('quality.idleRefinement.maxLevel', q.idleRefinement.maxLevel, ['preview', 'high', 'capture', 'pathtrace'], out);
      }
    }
  }
  // Nitidez adaptativa (W76, aditiva): ausente = padrão do serde (ligada, 0,4).
  if (q.sharpness !== undefined) {
    if (!isObj(q.sharpness)) {
      out.push(issue('invalid_settings', 'quality.sharpness', 'sharpness precisa ser objeto'));
    } else {
      if (q.sharpness.enabled !== undefined && typeof q.sharpness.enabled !== 'boolean') {
        out.push(issue('invalid_settings', 'quality.sharpness.enabled', 'booleano'));
      }
      inRange('quality.sharpness.strength', q.sharpness.strength ?? 0.4, 0, 1, out);
    }
  }
  if (q.previewFog !== undefined && typeof q.previewFog !== 'boolean') out.push(issue('invalid_settings', 'quality.previewFog', 'booleano'));
  if (q.machineLevel !== undefined) {
    oneOf('quality.machineLevel', q.machineLevel, ['auto', 'basico', 'medio', 'alto', 'referencia'], out);
  }

  const sh = s.shadows;
  if (!isObj(sh)) return [...out, issue('invalid_settings', 'shadows', 'shadows ausente')];
  if (typeof sh.enabled !== 'boolean') out.push(issue('invalid_settings', 'shadows.enabled', 'booleano'));
  oneOf('shadows.quality', sh.quality, ['draft', 'medium', 'high', 'ultra'], out);
  inRange('shadows.sharpness', sh.sharpness, 0, 1, out);
  if (typeof sh.cloudShadow !== 'boolean') out.push(issue('invalid_settings', 'shadows.cloudShadow', 'booleano'));

  const g = s.ground;
  if (!isObj(g)) return [...out, issue('invalid_settings', 'ground', 'ground ausente')];
  oneOf('ground.mode', g.mode, ['project', 'plane', 'none'], out);
  if (!isHex(g.color)) out.push(issue('invalid_settings', 'ground.color', 'ground.color precisa ser #rrggbb'));
  inRange('ground.roughness', g.roughness, 0, 1, out);

  // Lente (aditiva): ausente = DOF/motion blur desligados; presente exige o objeto completo.
  const lens = s.lens;
  if (lens !== undefined) {
    if (!isObj(lens)) {
      out.push(issue('invalid_settings', 'lens', 'lens precisa ser objeto'));
    } else {
      // Campos omitidos valem os defaults do serde do Rust (`LensSettings`), então o validador
      // confere o valor efetivo e não exige o objeto completo dentro de `lens`.
      if (lens.dofEnabled !== undefined && typeof lens.dofEnabled !== 'boolean') {
        out.push(issue('invalid_settings', 'lens.dofEnabled', 'booleano'));
      }
      const focusDistance = lens.focusDistance ?? 10;
      if (!isNum(focusDistance) || (focusDistance !== 0 && (focusDistance < 0.1 || focusDistance > 1000))) {
        out.push(issue('invalid_settings', 'lens.focusDistance', 'lens.focusDistance deve ser 0 (auto) ou 0.1..=1000 (sem clamp)'));
      }
      inRange('lens.aperture', lens.aperture ?? 5.6, 1, 32, out);
      inRange('lens.motionBlur', lens.motionBlur ?? 0, 0, 1, out);
    }
  }

  // Iluminação geral (W68, aditiva): ausente = padrões; presente usa os defaults do serde por campo.
  const lighting = s.lighting;
  if (lighting !== undefined) {
    if (!isObj(lighting)) {
      out.push(issue('invalid_settings', 'lighting', 'lighting precisa ser objeto'));
    } else {
      if (lighting.artificialEnabled !== undefined && typeof lighting.artificialEnabled !== 'boolean') {
        out.push(issue('invalid_settings', 'lighting.artificialEnabled', 'booleano'));
      }
      inRange('lighting.artificialIntensity', lighting.artificialIntensity ?? 1, 0, 4, out);
      inRange('lighting.giIntensity', lighting.giIntensity ?? 1, 0, 2, out);
      inRange('lighting.skyIntensity', lighting.skyIntensity ?? 1, 0, 2, out);
      inRange('lighting.sunIntensity', lighting.sunIntensity ?? 1, 0, 2, out);
      if (lighting.lampBrightness !== undefined) inRange('lighting.lampBrightness', lighting.lampBrightness, 0, 4, out);
      if (lighting.lampHalo !== undefined) inRange('lighting.lampHalo', lighting.lampHalo, 0, 2, out);
    }
  }
  if (s.textures !== undefined) {
    if (!isObj(s.textures)) out.push(issue('invalid_settings', 'textures', 'textures precisa ser objeto'));
    else {
      inRange('textures.normalStrength', s.textures.normalStrength ?? 1, 0, 2, out);
      if (s.textures.antiTiling !== undefined && typeof s.textures.antiTiling !== 'boolean') out.push(issue('invalid_settings', 'textures.antiTiling', 'booleano'));
    }
  }
  return out;
}

/** `viewport.rect` (contrato v2, interface → render): retângulo visível em pixels CSS. */
export function validateViewportRect(value: unknown): RenderValidationIssue[] {
  if (!isObj(value)) return [issue('bad_request', 'viewport.rect', 'viewport.rect precisa ser objeto')];
  const out: RenderValidationIssue[] = [];
  for (const name of ['x', 'y', 'width', 'height', 'scale'] as const) {
    if (!isNum(value[name])) out.push(issue('bad_request', `viewport.rect.${name}`, `${name} precisa ser número finito`));
  }
  if (isNum(value.width) && value.width < 0) out.push(issue('bad_request', 'viewport.rect.width', 'width não pode ser negativo'));
  if (isNum(value.height) && value.height < 0) out.push(issue('bad_request', 'viewport.rect.height', 'height não pode ser negativo'));
  if (isNum(value.scale) && value.scale <= 0) out.push(issue('bad_request', 'viewport.rect.scale', 'scale precisa ser positivo'));
  if (typeof value.visible !== 'boolean') out.push(issue('bad_request', 'viewport.rect.visible', 'visible precisa ser booleano'));
  return out;
}

/**
 * `scene.delta` (contrato v2): aceita a forma nova `{ sceneRevision, upserts[], removes[] }` **e**
 * mantém a 1.2 (`delta.ops[]`) que já viajava no mesmo `t`.
 */
export function validateSceneDelta(value: unknown): RenderValidationIssue[] {
  if (!isObj(value)) return [issue('bad_request', 'scene.delta', 'scene.delta precisa ser objeto')];
  if (value.delta !== undefined) {
    if (!isObj(value.delta) || !Array.isArray(value.delta.ops) || value.delta.ops.length === 0) {
      return [issue('bad_request', 'scene.delta', 'delta exige ops[] não vazio')];
    }
    return [];
  }
  const out: RenderValidationIssue[] = [];
  if (!isU32(value.sceneRevision)) out.push(issue('bad_request', 'scene.delta.sceneRevision', 'sceneRevision precisa ser u32'));
  if (!Array.isArray(value.upserts)) out.push(issue('bad_request', 'scene.delta.upserts', 'upserts precisa ser array'));
  if (!Array.isArray(value.removes)) out.push(issue('bad_request', 'scene.delta.removes', 'removes precisa ser array'));
  const upserts = Array.isArray(value.upserts) ? value.upserts : [];
  const removes = Array.isArray(value.removes) ? value.removes : [];
  if (upserts.length === 0 && removes.length === 0) {
    out.push(issue('bad_request', 'scene.delta', 'scene.delta sem upserts nem removes é proibido'));
  }
  upserts.forEach((element, i) => {
    if (!isObj(element)) out.push(issue('bad_request', `scene.delta.upserts[${i}]`, 'upsert precisa ser objeto'));
  });
  removes.forEach((id, i) => {
    if (typeof id !== 'string' || id.length === 0) out.push(issue('bad_request', `scene.delta.removes[${i}]`, 'remove exige id não vazio'));
  });
  return out;
}

/** `render.state` (render → interface, contrato v2): modo e progresso do refino. */
export function validateRenderState(value: unknown): RenderValidationIssue[] {
  if (!isObj(value)) return [issue('bad_request', 'render.state', 'render.state precisa ser objeto')];
  const out: RenderValidationIssue[] = [];
  if (value.mode !== 'interactive' && value.mode !== 'refining' && value.mode !== 'converged') {
    out.push(issue('bad_request', 'render.state.mode', 'mode fora de interactive/refining/converged'));
  }
  if (!isU32(value.samples)) out.push(issue('bad_request', 'render.state.samples', 'samples precisa ser u32'));
  if (!isU32(value.targetSamples)) out.push(issue('bad_request', 'render.state.targetSamples', 'targetSamples precisa ser u32'));
  if (isU32(value.samples) && isU32(value.targetSamples) && value.targetSamples > 0 && value.samples > value.targetSamples) {
    out.push(issue('bad_request', 'render.state.samples', 'samples acima de targetSamples'));
  }
  return out;
}

/** `render.stats` (render → interface, contrato v2): medição por quadro da prévia. */
export function validateRenderStats(value: unknown): RenderValidationIssue[] {
  if (!isObj(value)) return [issue('bad_request', 'render.stats', 'render.stats precisa ser objeto')];
  const out: RenderValidationIssue[] = [];
  if (!isNum(value.fps) || value.fps < 0) out.push(issue('bad_request', 'render.stats.fps', 'fps precisa ser número finito >= 0'));
  if (!isNum(value.frameMs) || value.frameMs < 0) out.push(issue('bad_request', 'render.stats.frameMs', 'frameMs precisa ser número finito >= 0'));
  if (value.gpuMs !== null && (!isNum(value.gpuMs) || value.gpuMs < 0)) {
    out.push(issue('bad_request', 'render.stats.gpuMs', 'gpuMs precisa ser número finito >= 0 ou null'));
  }
  if (!isNum(value.renderScale) || value.renderScale <= 0) {
    out.push(issue('bad_request', 'render.stats.renderScale', 'renderScale precisa ser positivo'));
  }
  if (!isU32(value.width)) out.push(issue('bad_request', 'render.stats.width', 'width precisa ser u32'));
  if (!isU32(value.height)) out.push(issue('bad_request', 'render.stats.height', 'height precisa ser u32'));
  if (
    value.level !== undefined &&
    (typeof value.level !== 'string' || !['basico', 'medio', 'alto', 'referencia'].includes(value.level))
  ) {
    out.push(issue('bad_request', 'render.stats.level', 'level precisa ser basico|medio|alto|referencia'));
  }
  if (value.economy !== undefined && (!isU32(value.economy) || value.economy > 3)) {
    out.push(issue('bad_request', 'render.stats.economy', 'economy precisa ser inteiro 0..=3'));
  }
  return out;
}

/**
 * `settingsHash` (`SCHEMAS §1.3`, `PROTOCOLO §3.6`): formato **e** igualdade com o canônico.
 * O canônico é calculado sobre a projeção tipada (campo desconhecido não entra no hash, como o serde).
 */
export function validateSettingsHash(value: unknown, settings: unknown, present: boolean): RenderValidationIssue[] {
  if (!present) return [];
  if (typeof value !== 'string' || !RENDER_BLAKE3_RE.test(value)) {
    return [issue('bad_request', 'settingsHash', 'settingsHash não é blake3:<64 hex>')];
  }
  if (value === ZERO_HASH) return [issue('bad_request', 'settingsHash', 'settingsHash zero nunca é o canônico')];
  if (validateRenderSettings(settings).length > 0) return [];
  let canonical: string;
  try {
    canonical = renderSettingsHash(cleanRenderSettings(settings));
  } catch {
    return [issue('bad_request', 'settingsHash', 'settings impossível de canonicalizar')];
  }
  return canonical === value ? [] : [issue('bad_request', 'settingsHash', `settingsHash não casa com o canônico (${canonical})`)];
}

/** Câmera (`CONTRATO-CENA §3.7`): defaults do serde (`near 0.1`, `far 1000`, `orthoHeight 0`). */
export function validateRenderCamera(value: unknown): RenderValidationIssue[] {
  if (!isObj(value)) return [issue('bad_request', 'camera', 'camera precisa ser objeto')];
  const c = value;
  if (typeof c.projection !== 'string') {
    return [issue('bad_request', 'camera.projection', 'camera.projection ausente')];
  }
  if (c.projection === 'orthographic') {
    return [issue('unsupported_feature', 'camera.projection', 'orthographic é v2; v1 só perspectiva')];
  }
  if (c.projection !== 'perspective') {
    return [issue('bad_request', 'camera.projection', 'projection fora de perspective/orthographic')];
  }
  const out: RenderValidationIssue[] = [];
  const vec = (name: string, v: unknown): boolean => {
    if (!isObj(v) || !isNum(v.x) || !isNum(v.y) || !isNum(v.z)) {
      out.push(issue('bad_request', name, `${name} não é vetor finito`));
      return false;
    }
    return true;
  };
  const pOk = vec('camera.position', c.position); const tOk = vec('camera.target', c.target); vec('camera.up', c.up);
  if (!isNum(c.fovY)) out.push(issue('bad_request', 'camera.fovY', 'fovY não é finito'));
  for (const name of ['orthoHeight', 'near', 'far'] as const) {
    if (c[name] !== undefined && !isNum(c[name])) out.push(issue('bad_request', `camera.${name}`, `${name} não é finito`));
  }
  const near = c.near === undefined ? 0.1 : c.near;
  const far = c.far === undefined ? 1000 : c.far;
  const ortho = c.orthoHeight === undefined ? 0 : c.orthoHeight;
  if (pOk && tOk && JSON.stringify(c.position) === JSON.stringify(c.target)) out.push(issue('bad_request', 'camera.position', 'position igual a target'));
  const up = c.up as Record<string, number>;
  if (isObj(up) && up.x === 0 && up.y === 0 && up.z === 0) out.push(issue('bad_request', 'camera.up', 'up é vetor zero'));
  if (isNum(c.fovY) && !(c.fovY > 0 && c.fovY <= 2.0943951)) out.push(issue('bad_request', 'camera.fovY', 'fovY fora de (0,120°]'));
  if (isNum(ortho) && ortho < 0) out.push(issue('bad_request', 'camera.orthoHeight', 'negativo'));
  if (isNum(near) && isNum(far) && (near <= 0 || far <= near)) out.push(issue('bad_request', 'camera.near', 'near/far inválidos'));
  return out;
}

/** `output` do still (`SCHEMAS §2.3`); `layers`/`objectIdMap` são v2 e recusados na v1 (C16). */
export function validateOutputSpec(value: unknown, profile: 'desktop' | 'web' = 'desktop'): RenderValidationIssue[] {
  const out: RenderValidationIssue[] = [];
  if (!isObj(value)) return [issue('bad_request', 'output', 'output precisa ser objeto')];
  const o = value;
  if (typeof o.basename !== 'string') out.push(issue('bad_request', 'output.basename', 'basename obrigatório'));
  else if (!/^[A-Za-z0-9._-]{1,120}$/.test(o.basename) || o.basename.includes('..') || o.basename === '.') {
    out.push(issue('bad_output', 'output.basename', 'basename inválido'));
  }
  if (!isU32(o.width) || !isU32(o.height)) {
    out.push(issue('bad_request', 'output.width', 'width/height obrigatórios (u32)'));
  } else if (!isInt(o.width, RENDER_MIN_OUTPUT_SIDE, RENDER_MAX_OUTPUT_SIDE) || !isInt(o.height, RENDER_MIN_OUTPUT_SIDE, RENDER_MAX_OUTPUT_SIDE)) {
    out.push(issue('invalid_settings', 'output.width', 'width/height fora de 320..8192'));
  } else if (o.width * o.height > RENDER_MAX_OUTPUT_PIXELS) {
    out.push(issue('invalid_settings', 'output', 'output excede 64 MP'));
  } else if (
    profile === 'web' &&
    (o.width > RENDER_MAX_OUTPUT_SIDE_WEB || o.height > RENDER_MAX_OUTPUT_SIDE_WEB || o.width * o.height > RENDER_MAX_OUTPUT_PIXELS_WEB)
  ) {
    out.push(issue('unsupported', 'output', 'resolução acima de hello.render.web.maxStillDim/maxStillMp'));
  }
  if (o.formats !== undefined && !Array.isArray(o.formats)) out.push(issue('bad_request', 'output.formats', 'formats deve ser array'));
  else if (!Array.isArray(o.formats) || o.formats.length === 0) out.push(issue('invalid_settings', 'output.formats', 'formats vazio'));
  else if (o.formats.some((f) => f !== 'png' && f !== 'exr')) out.push(issue('unsupported', 'output.formats', 'formato fora de png/exr (jpeg é v2)'));
  const samples = o.samples === undefined ? 0 : o.samples;
  if (!isU32(samples)) out.push(issue('bad_request', 'output.samples', 'samples deve ser inteiro u32'));
  else if (samples > RENDER_MAX_STILL_SAMPLES) {
    out.push(issue('invalid_settings', 'output.samples', `samples deve ser 0 ou 1..=${RENDER_MAX_STILL_SAMPLES}`));
  }
  if (o.untilStopped !== undefined && typeof o.untilStopped !== 'boolean') {
    out.push(issue('bad_request', 'output.untilStopped', 'untilStopped deve ser booleano'));
  }
  if (o.alpha !== undefined && typeof o.alpha !== 'boolean') out.push(issue('bad_request', 'output.alpha', 'alpha deve ser booleano'));
  if (o.layers !== undefined && !Array.isArray(o.layers)) out.push(issue('bad_request', 'output.layers', 'layers deve ser array'));
  else if (Array.isArray(o.layers) && o.layers.length > 0) out.push(issue('unsupported_feature', 'output.layers', 'layers é contrato-only na v1 (C16)'));
  if (o.objectIdMap === true) out.push(issue('unsupported_feature', 'output.objectIdMap', 'objectIdMap é v2 (C16)'));
  if (o.layerFormat === 'png') out.push(issue('invalid_settings', 'output.layerFormat', 'layerFormat png exige layers'));
  if (o.layerFormat !== undefined && o.layerFormat !== 'exr' && o.layerFormat !== 'png') out.push(issue('bad_request', 'output.layerFormat', 'layerFormat fora de exr/png'));
  if (profile === 'desktop' && o.dir === undefined) {
    out.push(issue('bad_output', 'output.dir', 'dir é obrigatório no desktop'));
  }
  if (o.dir !== undefined && (typeof o.dir !== 'string' || o.dir.length === 0 || o.dir.includes('\0'))) {
    out.push(issue('bad_output', 'output.dir', 'dir vazio ou com NUL'));
  }
  return out;
}

const JOB_ID_RE = /^[A-Za-z0-9._:-]{1,64}$/;
export const validJobId = (x: unknown): x is string => typeof x === 'string' && JOB_ID_RE.test(x);

/** Valida o pedido de still (`PROTOCOLO §3.6`), inclusive defaults do serde e `settingsHash` real. */
export function validateStillRequest(value: unknown, profile: 'desktop' | 'web' = 'desktop', expectedSettingsHash?: string): RenderValidationIssue[] {
  if (!isObj(value)) return [issue('bad_request', 'still', 'request precisa ser objeto')];
  const out: RenderValidationIssue[] = [];
  if (!validJobId(value.jobId)) out.push(issue('bad_request', 'jobId', 'jobId inválido'));
  if (value.id !== undefined && value.id !== value.jobId) out.push(issue('bad_request', 'jobId', 'jobId difere do id do envelope'));
  if (!isU32(value.sceneRevision)) out.push(issue('bad_request', 'sceneRevision', 'sceneRevision deve ser u32'));
  for (const name of ['cameraRev', 'settingsRev'] as const) {
    if (value[name] !== undefined && !isU32(value[name])) out.push(issue('bad_request', name, `${name} deve ser u32`));
  }
  out.push(...validateSettingsHash(value.settingsHash, value.settings, value.settingsHash !== undefined));
  if (expectedSettingsHash !== undefined && value.settingsHash !== expectedSettingsHash) {
    out.push(issue('bad_request', 'settingsHash', 'settingsHash difere do hash pinado do job'));
  }
  out.push(...validateRenderCamera(value.camera));
  out.push(...validateRenderSettings(value.settings));
  out.push(...validateOutputSpec(value.output, profile));
  if (value.deterministic !== undefined && typeof value.deterministic !== 'boolean') out.push(issue('bad_request', 'deterministic', 'deterministic deve ser booleano'));
  if (value.seed !== undefined && !isU32(value.seed)) out.push(issue('bad_request', 'seed', 'seed deve ser u32'));
  const deadline = value.deadlineMs === undefined ? 300_000 : value.deadlineMs;
  if (!isInt(deadline, 1, RENDER_MAX_DEADLINE_MS)) out.push(issue('invalid_settings', 'deadlineMs', 'deadlineMs fora de 1..900000'));
  return out;
}

// `validateJobDone` mora em `renderProtocolDone.ts` só pelo limite de linhas do lint.
export { validateJobDone } from './renderProtocolDone.ts';

const SESSION_CEILING = {
  desktop: { maxSnapshotBytes: 536_870_912, maxDeltaBytes: 33_554_432 },
  web: { maxSnapshotBytes: 201_326_592, maxDeltaBytes: 16_777_216 },
} as const;
const TEXTURE_FORMATS = ['rgba8unorm', 'rgba8unorm-srgb'] as const;
const WEB_FALLBACK = ['scale', 'preset:draft', 'maxFps:30', 'error'] as const;

function validateHelloTexture(texture: Record<string, unknown>, limits: Record<string, unknown>, hasWeb: boolean, out: RenderValidationIssue[]): void {
  if (texture.maxDimension !== limits.maxTextureDim) out.push(issue('bad_request', 'hello.render.texture', 'maxDimension difere de limits.maxTextureDim'));
  if (!Array.isArray(texture.formats) || texture.formats.length === 0) out.push(issue('bad_request', 'hello.render.texture.formats', 'formats vazio'));
  else if (texture.formats.some((f) => !TEXTURE_FORMATS.includes(f as never))) out.push(issue('bad_request', 'hello.render.texture.formats', 'formato fora de rgba8unorm(-srgb)'));
  if (texture.compressed === true) out.push(issue('unsupported_feature', 'hello.render.texture', 'texturas comprimidas são v2'));
  else if (texture.compressed !== false) out.push(issue('bad_request', 'hello.render.texture.compressed', 'compressed deve ser booleano'));
  if (texture.mips !== 'generated' || texture.decode !== 'worker' || texture.cache !== 'id+hash') out.push(issue('bad_request', 'hello.render.texture', 'política de textura fora da v1'));
  if (texture.downscale !== 'reject' && texture.downscale !== 'announced') out.push(issue('bad_request', 'hello.render.texture.downscale', 'downscale fora de reject/announced'));
  else if (!hasWeb && texture.downscale !== 'reject') out.push(issue('bad_request', 'hello.render.texture.downscale', 'desktop exige downscale reject'));
}

function validateHelloWeb(web: Record<string, unknown>, limits: Record<string, unknown>, texture: unknown, out: RenderValidationIssue[]): void {
  if (typeof web.budget !== 'string' || !web.budget.startsWith('web-')) out.push(issue('bad_request', 'hello.render.web.budget', 'budget fora de web-vN'));
  const canvas = web.canvas;
  if (!isObj(canvas) || !isU32(canvas.width) || !isU32(canvas.height) || canvas.width === 0 || canvas.height === 0 || !isNum(canvas.dpr) || canvas.dpr <= 0) {
    out.push(issue('bad_request', 'hello.render.web.canvas', 'canvas inválido (0x0 ou dpr <= 0)'));
  }
  const scale = web.scale;
  if (!isObj(scale) || !isNum(scale.min) || !isNum(scale.gate) || !isNum(scale.max)
    || [scale.min, scale.gate, scale.max].some((v) => (v as number) < 0 || (v as number) > 1)
    || scale.min > scale.gate || scale.gate > scale.max) {
    out.push(issue('bad_request', 'hello.render.web.scale', 'scale exige 0 <= min <= gate <= max <= 1'));
  }
  const fps = web.fps;
  if (!isObj(fps) || !isU32(fps.gate) || !isU32(fps.target) || fps.gate === 0 || fps.target === 0 || fps.gate > fps.target) {
    out.push(issue('bad_request', 'hello.render.web.fps', 'fps exige 0 < gate <= target'));
  }
  if (!isNum(web.frameP95Ms) || web.frameP95Ms <= 0) out.push(issue('bad_request', 'hello.render.web.frameP95Ms', 'frameP95Ms inválido'));
  const memory = web.memory;
  if (!isObj(memory) || !isU32(memory.workingSetTargetMiB) || !isU32(memory.workingSetGateMiB) || !isU32(memory.tabIdleMiB) || !isU32(memory.tabPeakMiB)
    || memory.workingSetTargetMiB === 0 || memory.workingSetTargetMiB > memory.workingSetGateMiB || memory.tabIdleMiB > memory.tabPeakMiB) {
    out.push(issue('bad_request', 'hello.render.web.memory', 'memory exige target <= gate e idle <= peak'));
  }
  if (!isU32(web.maxStillDim) || web.maxStillDim === 0 || web.maxStillDim > 4096) out.push(issue('bad_request', 'hello.render.web.maxStillDim', 'maxStillDim fora de 1..=4096'));
  if (!isU32(web.maxStillMp) || web.maxStillMp === 0 || web.maxStillMp > 32) out.push(issue('bad_request', 'hello.render.web.maxStillMp', 'maxStillMp fora de 1..=32'));
  if (!Array.isArray(web.fallback) || web.fallback.length === 0 || web.fallback.some((step) => !WEB_FALLBACK.includes(step as never))) {
    out.push(issue('bad_request', 'hello.render.web.fallback', 'fallback fora do enum'));
  }
  if (isInt(limits.maxTextureDim) && limits.maxTextureDim > 4096) out.push(issue('bad_request', 'hello.render.limits.maxTextureDim', 'web anuncia acima de 4096'));
  if (isObj(texture) && texture.downscale !== 'announced') out.push(issue('bad_request', 'hello.render.texture.downscale', 'web exige announced'));
}

/** Valida `hello.render` com a mesma cobertura de `HelloRender::validate` (`hello.rs:217-264`). */
export function validateHelloRender(value: unknown, profile: 'desktop' | 'web' = 'desktop'): RenderValidationIssue[] {
  if (!isObj(value)) return [issue('bad_request', 'hello.render', 'render ausente')];
  const r = value;
  const out: RenderValidationIssue[] = [];
  if (r.protocol !== RENDER_PROTOCOL_VERSION) out.push(issue('bad_request', 'hello.render.protocol', 'protocol não é 1.2'));
  if (typeof r.contract !== 'string') {
    out.push(issue('bad_request', 'hello.render.contract', 'contract obrigatório'));
  } else if (!/^render-scene\/\d+\.\d+$/.test(r.contract)) {
    out.push(issue('unsupported_contract', 'hello.render.contract', 'contract inválido'));
  } else if (!r.contract.startsWith('render-scene/1.')) {
    out.push(issue('unsupported_contract', 'hello.render.contract', 'contract não é major 1'));
  }
  const limits = r.limits;
  if (!isObj(limits)) return [...out, issue('bad_request', 'hello.render.limits', 'limits ausente')];
  for (const key of ['maxEntities', 'maxTriangles', 'maxVerticesPerMesh', 'maxSnapshotBytes', 'maxDeltaBytes', 'maxTextureDim'] as const) {
    if (!isInt(limits[key], 1)) out.push(issue('bad_request', `hello.render.limits.${key}`, 'limite zero/ausente'));
  }
  const ceiling = SESSION_CEILING[profile];
  if (isInt(limits.maxSnapshotBytes, 1) && limits.maxSnapshotBytes > ceiling.maxSnapshotBytes) {
    out.push(issue('bad_request', 'hello.render.limits.maxSnapshotBytes', 'acima do teto da sessão'));
  }
  if (isInt(limits.maxDeltaBytes, 1) && limits.maxDeltaBytes > ceiling.maxDeltaBytes) {
    out.push(issue('bad_request', 'hello.render.limits.maxDeltaBytes', 'acima do teto da sessão'));
  }
  if (!Array.isArray(r.features) || r.features.some((f) => typeof f !== 'string' || f.length === 0)) {
    out.push(issue('bad_request', 'hello.render.features', 'features exige array de strings não vazias'));
  }
  const texture = r.texture;
  if (texture !== undefined) {
    if (!isObj(texture)) out.push(issue('bad_request', 'hello.render.texture', 'texture precisa ser objeto'));
    else validateHelloTexture(texture, limits, r.web !== undefined, out);
  }
  const web = r.web;
  if (web !== undefined) {
    if (!isObj(web)) out.push(issue('bad_request', 'hello.render.web', 'web precisa ser objeto'));
    else validateHelloWeb(web, limits, texture, out);
    if (r.shm !== undefined) out.push(issue('bad_request', 'hello.render.shm', 'shm e web não coexistem'));
  }
  const shm = r.shm;
  if (shm !== undefined) {
    const p = isObj(shm) && isObj(shm.preview) ? shm.preview : undefined;
    if (p === undefined || p.slots !== 3 || p.header !== 'HSPV' || p.version !== 1) out.push(issue('bad_request', 'hello.render.shm', 'shm.preview fora de HSPV v1/3 slots'));
    else if (!isInt(p.strideAlign, 1) || p.strideAlign % 256 !== 0) out.push(issue('bad_request', 'hello.render.shm.strideAlign', 'strideAlign não é múltiplo de 256'));
    else if (!isInt(p.maxWidth, 1, 1920) || !isInt(p.maxHeight, 1, 1080)) out.push(issue('bad_request', 'hello.render.shm', 'prévia maior que 1920x1080'));
    if (p !== undefined && typeof p.unlinkAfterFirstFrame !== 'boolean') out.push(issue('bad_request', 'hello.render.shm.unlinkAfterFirstFrame', 'booleano'));
    if (r.preview !== 'shm') out.push(issue('bad_request', 'hello.render.shm', 'shm só viaja com preview=shm'));
  }
  if (r.preview === 'shm' && shm === undefined) out.push(issue('bad_request', 'hello.render.preview', 'preview shm exige o bloco shm'));
  if (r.preview !== 'shm' && r.preview !== 'ws' && r.preview !== 'none') out.push(issue('bad_request', 'hello.render.preview', 'canal de prévia inválido'));
  const gpu = r.gpu;
  if (gpu !== undefined) {
    if (!isObj(gpu) || typeof gpu.adapter !== 'string' || gpu.adapter.length === 0 || typeof gpu.vendor !== 'string' || gpu.vendor.length === 0) {
      out.push(issue('bad_request', 'hello.render.gpu', 'adapter/vendor vazios'));
    } else if (!['vulkan', 'metal', 'dx12', 'webgpu'].includes(gpu.backend as string)) {
      out.push(issue('bad_request', 'hello.render.gpu.backend', 'backend fora do enum'));
    }
  }
  const machine = r.machine;
  if (machine !== undefined) {
    if (
      !isObj(machine) ||
      typeof machine.adapter !== 'string' ||
      machine.adapter.length === 0 ||
      !isInt(machine.ramMb, 1) ||
      !['basico', 'medio', 'alto', 'referencia'].includes(machine.detectedLevel as string) ||
      !['integrada', 'dedicada', 'software', 'desconhecida'].includes(machine.gpuType as string)
    ) {
      out.push(issue('bad_request', 'hello.render.machine', 'machine inválido'));
    } else if (machine.vramMb !== undefined && !isU32(machine.vramMb)) {
      out.push(issue('bad_request', 'hello.render.machine.vramMb', 'vramMb precisa ser u32'));
    }
  }
  return out;
}

/** Valida `welcome.render` (`PROTOCOLO §2.2`). `shm` só pode ser confirmado se o hello trouxe o bloco. */
export function validateWelcomeRender(value: unknown, hello?: HelloRender): RenderValidationIssue[] {
  if (!isObj(value)) return [issue('bad_request', 'welcome.render', 'render ausente')];
  const out: RenderValidationIssue[] = [];
  if (typeof value.contract !== 'string') {
    out.push(issue('bad_request', 'welcome.render.contract', 'contract obrigatório'));
  } else if (!/^render-scene\/\d+\.\d+$/.test(value.contract)) {
    out.push(issue('unsupported_contract', 'welcome.render.contract', 'contract inválido'));
  }
  if (!isInt(value.sceneRevision, 0)) out.push(issue('bad_request', 'welcome.render.sceneRevision', 'sceneRevision deve ser u64'));
  if (!isInt(value.settingsRev, 0)) out.push(issue('bad_request', 'welcome.render.settingsRev', 'settingsRev deve ser u64'));
  const roots = value.outputRoots === undefined ? [] : value.outputRoots;
  if (!Array.isArray(roots) || roots.some((x) => typeof x !== 'string' || x.length === 0 || x.includes('\0'))) {
    out.push(issue('bad_request', 'welcome.render.outputRoots', 'outputRoots inválido'));
  }
  if (value.preview !== 'shm' && value.preview !== 'ws' && value.preview !== 'none') {
    out.push(issue('bad_request', 'welcome.render.preview', 'canal de prévia inválido'));
  }
  if (value.preview === 'shm') {
    if (Array.isArray(roots) && roots.length === 0) out.push(issue('bad_request', 'welcome.render.outputRoots', 'shm exige outputRoots'));
    if (hello !== undefined && hello.shm === undefined) out.push(issue('bad_request', 'welcome.render.preview', 'shm não oferecido no hello'));
  }
  return out;
}
