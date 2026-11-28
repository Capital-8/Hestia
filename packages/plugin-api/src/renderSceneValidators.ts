/**
 * Validação TS do contrato de cena 1.3 (`CONTRATO-CENA §3.4`, `§3.6`, `§6.2`): luzes, emissivo, `alphaCutoff`,
 * slots novos e features. **Espelha** `crates/render/render-core/src/validate.rs` (mesmos `code` e `field`); o teste
 * `tests/render/contract/scene13.parity.test.ts` lê o mesmo fixture que o Rust e compara os dois lados.
 *
 * Sem clamp: cada violação é uma recusa com campo e id. Aviso `feature_parsed_not_rendered` = aceito e guardado,
 * ainda não renderizado (uma marca por tipo). Não substitui a validação do sidecar: é a conferência do host.
 */

import type { SceneLight, SceneMaterial } from './scene.ts';

/** Código de recusa do contrato (`render-core::IssueCode`). */
export type SceneContractCode = 'invalid_scene' | 'unsupported' | 'unsupported_feature';

export interface SceneContractIssue {
  code: SceneContractCode;
  field: string;
  id?: string;
  message: string;
}

/** Limite de luzes do desktop (`render-core::params::LIGHTS_MAX_DESKTOP`, `CONTRATO-CENA §7.1`). */
export const SCENE_LIGHTS_MAX_DESKTOP = 4096;
/** `render-core::params::LIGHT_INTENSITY_MAX` (cd ou cd/m2). */
export const LIGHT_INTENSITY_MAX = 1.0e9;
/** `render-core::params::LIGHT_RANGE_MAX_M`. */
export const LIGHT_RANGE_MAX_M = 1000;
/** `render-core::params::LIGHT_AREA_SIDE_MAX_M`. */
export const LIGHT_AREA_SIDE_MAX_M = 1000;
/** `render-core::params::LIGHT_CONE_MAX_DEG`. */
export const LIGHT_CONE_MAX_DEG = 90;
/** `render-core::params::LIGHT_DIRECTION_UNIT_EPSILON`. */
export const LIGHT_DIRECTION_UNIT_EPSILON = 1.0e-3;
/** `render-core::params::EMISSIVE_INTENSITY_MAX`. */
export const EMISSIVE_INTENSITY_MAX = 1000;
/** `render-core::params::ANISOTROPY_STRENGTH_MAX` (W55). */
export const ANISOTROPY_STRENGTH_MAX = 1;
/** `render-core::params::ANISOTROPY_ROTATION_DEG_MAX` (W55). */
export const ANISOTROPY_ROTATION_DEG_MAX = 360;
/** `render-core::params::HEIGHT_SCALE_MAX_M` (W55): altura do relevo em metros. */
export const HEIGHT_SCALE_MAX_M = 0.2;
/** `render-core::params::SHEEN_ROUGHNESS_DEFAULT` (W55). */
export const SHEEN_ROUGHNESS_DEFAULT = 0.5;

const HEX_COLOR = /^#[0-9a-fA-F]{6}$/;
const ID_MAX_CHARS = 128;

function isFiniteNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value);
}

function isHexColor(value: unknown): boolean {
  return typeof value === 'string' && HEX_COLOR.test(value);
}

/** Mesma regra de `render-core::validate::is_safe_texture_uri`: sem esquema, sem `..`, sem UNC, sem vazio/NUL. */
export function isSafeTextureUri(uri: string): boolean {
  if (uri === '' || uri.includes('\0')) return false;
  if (uri.startsWith('//') || uri.startsWith('\\\\')) return false;
  const colon = uri.indexOf(':');
  if (colon >= 0) {
    const sepSlash = uri.indexOf('/');
    const sepBack = uri.indexOf('\\');
    const sepCandidates = [sepSlash, sepBack].filter((i) => i >= 0);
    const firstSep = sepCandidates.length > 0 ? Math.min(...sepCandidates) : Number.MAX_SAFE_INTEGER;
    const windowsDrive = colon === 1 && /^[A-Za-z]$/.test(uri.charAt(0));
    if (colon < firstSep && !windowsDrive) return false;
  }
  return !uri.split(/[/\\]/).includes('..');
}

function push(out: SceneContractIssue[], code: SceneContractCode, field: string, message: string, id?: string): void {
  out.push(id === undefined ? { code, field, message } : { code, field, id, message });
}

/** Faixa fechada `[min, max]`, sem clamp (`check_range` do Rust). */
function checkRange(out: SceneContractIssue[], field: string, value: unknown, min: number, max: number, id?: string): void {
  if (!isFiniteNumber(value)) {
    push(out, 'invalid_scene', field, `${field} não é finito (NaN/Inf recusado)`, id);
    return;
  }
  if (value < min || value > max) {
    push(out, 'invalid_scene', field, `${field} = ${value} fora de [${min}, ${max}] (sem clamp)`, id);
  }
}

/** Valor em `(0, max]` (`check_positive` do Rust). */
function checkPositive(out: SceneContractIssue[], field: string, value: unknown, max: number, id?: string): void {
  if (!isFiniteNumber(value)) {
    push(out, 'invalid_scene', field, `${field} não é finito (NaN/Inf recusado)`, id);
    return;
  }
  if (value <= 0 || value > max) {
    push(out, 'invalid_scene', field, `${field} = ${value} fora de (0, ${max}] (sem clamp)`, id);
  }
}

/**
 * Uma luz (`CONTRATO-CENA §3.6`): unidade `cd`/`cd/m2`, faixas, cones, direção e `ies` seguro.
 * `null` e ausência valem o mesmo (`Option` do serde no Rust): as checagens usam `!= null`.
 */
export function validateSceneLight(light: SceneLight | Record<string, unknown>): SceneContractIssue[] {
  const out: SceneContractIssue[] = [];
  const raw = light as Record<string, unknown>;
  const id = typeof raw.id === 'string' ? raw.id : '';
  const idOpt = id === '' ? undefined : id;
  if (id === '' || [...id].length > ID_MAX_CHARS) {
    push(out, 'invalid_scene', 'lights.id', `id vazio ou com mais de ${ID_MAX_CHARS} caracteres`, idOpt);
  }
  const kind = raw.kind;
  let unidade: string;
  let forma: string;
  if (kind === 'point') {
    unidade = 'cd';
    forma = 'point';
  } else if (kind === 'spot') {
    unidade = 'cd';
    forma = 'spot';
  } else if (kind === 'area') {
    unidade = 'cd/m2';
    forma = 'area';
  } else {
    push(out, 'unsupported', 'lights.kind', 'kind fora de point/spot/area; directional é proibido (o sol é setting, §3.6)', idOpt);
    return out;
  }
  if (raw.unit !== unidade) {
    push(out, 'invalid_scene', 'lights.unit', `unit = ${JSON.stringify(raw.unit)}; ${forma} usa ${unidade} (lm não vai no fio, §3.6)`, idOpt);
  }
  const position = raw.position as Record<string, unknown> | undefined;
  if (!position || !isFiniteNumber(position.x) || !isFiniteNumber(position.y) || !isFiniteNumber(position.z)) {
    push(out, 'invalid_scene', 'lights.position', 'position tem NaN ou Inf', idOpt);
  }
  checkRange(out, 'lights.intensity', raw.intensity, 0, LIGHT_INTENSITY_MAX, idOpt);
  if (!isHexColor(raw.color)) {
    push(out, 'invalid_scene', 'lights.color', `color = ${JSON.stringify(raw.color)} não é #rrggbb`, idOpt);
  }
  if (raw.range != null) checkPositive(out, 'lights.range', raw.range, LIGHT_RANGE_MAX_M, idOpt);
  if (raw.direction != null) {
    const d = raw.direction as Record<string, unknown>;
    const finito = isFiniteNumber(d.x) && isFiniteNumber(d.y) && isFiniteNumber(d.z);
    const comprimento = finito ? Math.sqrt((d.x as number) ** 2 + (d.y as number) ** 2 + (d.z as number) ** 2) : Number.NaN;
    if (!finito || Math.abs(comprimento - 1) > LIGHT_DIRECTION_UNIT_EPSILON) {
      push(out, 'invalid_scene', 'lights.direction', `direction deve ser unitária (|d| = 1 ± ε); |d| = ${comprimento}`, idOpt);
    }
  } else if (kind === 'spot' || kind === 'area') {
    push(out, 'invalid_scene', 'lights.direction', `${forma} exige direction`, idOpt);
  }
  if (kind === 'spot') {
    // Sem cone = derivado pelo renderizador (como `range`); com cone, os dois vêm juntos.
    if (raw.innerConeDeg == null && raw.outerConeDeg == null) {
      // nada a checar
    } else if (raw.innerConeDeg == null || raw.outerConeDeg == null) {
      push(out, 'invalid_scene', 'lights.innerConeDeg', 'innerConeDeg e outerConeDeg vêm juntos (ausentes = derivados pelo renderizador)', idOpt);
    } else {
      checkRange(out, 'lights.innerConeDeg', raw.innerConeDeg, 0, LIGHT_CONE_MAX_DEG, idOpt);
      checkRange(out, 'lights.outerConeDeg', raw.outerConeDeg, 0, LIGHT_CONE_MAX_DEG, idOpt);
      const interno = raw.innerConeDeg;
      const externo = raw.outerConeDeg;
      if (isFiniteNumber(interno) && isFiniteNumber(externo) && interno > externo) {
        push(out, 'invalid_scene', 'lights.innerConeDeg', `cone interno (${interno}°) maior que o externo (${externo}°)`, idOpt);
      }
    }
  }
  if (kind === 'area') {
    if (raw.width == null || raw.height == null) {
      push(out, 'invalid_scene', 'lights.width', 'área exige width e height', idOpt);
    } else {
      checkPositive(out, 'lights.width', raw.width, LIGHT_AREA_SIDE_MAX_M, idOpt);
      checkPositive(out, 'lights.height', raw.height, LIGHT_AREA_SIDE_MAX_M, idOpt);
    }
  }
  if (raw.ies != null && (typeof raw.ies !== 'string' || !isSafeTextureUri(raw.ies))) {
    push(out, 'invalid_scene', 'lights.ies', `caminho IES ${JSON.stringify(raw.ies)} inseguro`, idOpt);
  }
  if (
    raw.iesProfile != null &&
    (typeof raw.iesProfile !== 'string' || !['downlight_open', 'spot_narrow', 'wall_washer', 'diffuse'].includes(raw.iesProfile))
  ) {
    push(out, 'invalid_scene', 'lights.iesProfile', `iesProfile inválido (${String(raw.iesProfile)})`, idOpt);
  }
  if (raw.iesData != null && (typeof raw.iesData !== 'string' || raw.iesData.trim() === '' || raw.iesData.length > 262_144)) {
    push(out, 'invalid_scene', 'lights.iesData', 'iesData inválido ou excede 256 KiB', idOpt);
  }
  if (raw.visibleLamp != null && typeof raw.visibleLamp !== 'boolean') {
    push(out, 'invalid_scene', 'lights.visibleLamp', 'visibleLamp deve ser booleano', idOpt);
  }
  if (raw.lampRadius != null) {
    checkPositive(out, 'lights.lampRadius', raw.lampRadius, LIGHT_AREA_SIDE_MAX_M, idOpt);
  }
  if (raw.diffuserColor != null && !isHexColor(raw.diffuserColor)) {
    push(out, 'invalid_scene', 'lights.diffuserColor', `diffuserColor = ${JSON.stringify(raw.diffuserColor)} não é #rrggbb`, idOpt);
  }
  return out;
}

/** Lista de luzes do snapshot: limite, id único e cada luz (`validate_lights` do Rust). */
export function validateSceneLights(lights: readonly (SceneLight | Record<string, unknown>)[], maxLights = SCENE_LIGHTS_MAX_DESKTOP): SceneContractIssue[] {
  const out: SceneContractIssue[] = [];
  if (lights.length > maxLights) {
    push(out, 'unsupported_feature', 'lights', `${lights.length} luzes excedem o limite de ${maxLights} (CONTRATO-CENA §7.1)`);
  }
  const vistos = new Set<string>();
  for (const light of lights) {
    const id = String((light as Record<string, unknown>).id ?? '');
    if (vistos.has(id)) push(out, 'invalid_scene', 'lights.id', `id ${JSON.stringify(id)} duplicado no snapshot`);
    vistos.add(id);
    out.push(...validateSceneLight(light));
  }
  return out;
}

/**
 * Campos de material da 1.3: `alphaCutoff` em 0…1, `emissive` (cor e intensidade) e, se `textureIds` for dado,
 * a referência de cada slot (`materials.textures[i].textureId`), como `validate_material` no Rust.
 */
export function validateSceneMaterial133(material: SceneMaterial | Record<string, unknown>, textureIds?: ReadonlySet<string>): SceneContractIssue[] {
  const out: SceneContractIssue[] = [];
  const raw = material as Record<string, unknown>;
  const id = typeof raw.id === 'string' ? raw.id : undefined;
  if (raw.alphaCutoff != null) checkRange(out, 'materials.alphaCutoff', raw.alphaCutoff, 0, 1, id);
  if (raw.emissive != null) {
    const e = raw.emissive as Record<string, unknown>;
    if (!isHexColor(e.color)) push(out, 'invalid_scene', 'materials.emissive.color', `color = ${JSON.stringify(e.color)} não é #rrggbb`, id);
    checkRange(out, 'materials.emissive.intensity', e.intensity, 0, EMISSIVE_INTENSITY_MAX, id);
  }
  // W55: sheen, anisotropia e altura do POM — mesmas faixas de `render-core::validate::validate_material`.
  if (raw.sheen != null) {
    const sheen = raw.sheen as Record<string, unknown>;
    if (!isHexColor(sheen.color)) push(out, 'invalid_scene', 'materials.sheen.color', `color = ${JSON.stringify(sheen.color)} não é #rrggbb`, id);
    if (sheen.roughness != null) checkRange(out, 'materials.sheen.roughness', sheen.roughness, 0, 1, id);
    if (sheen.intensity != null) checkRange(out, 'materials.sheen.intensity', sheen.intensity, 0, 1, id);
  }
  if (raw.anisotropy != null) {
    const anisotropy = raw.anisotropy as Record<string, unknown>;
    checkRange(out, 'materials.anisotropy.strength', anisotropy.strength, 0, ANISOTROPY_STRENGTH_MAX, id);
    if (anisotropy.rotationDeg != null) {
      checkRange(out, 'materials.anisotropy.rotationDeg', anisotropy.rotationDeg, -ANISOTROPY_ROTATION_DEG_MAX, ANISOTROPY_ROTATION_DEG_MAX, id);
    }
  }
  if (raw.heightScale != null) checkPositive(out, 'materials.heightScale', raw.heightScale, HEIGHT_SCALE_MAX_M, id);
  if (raw.textureMapping != null && typeof raw.textureMapping === 'object' && !Array.isArray(raw.textureMapping)) {
    const mapping = raw.textureMapping as Record<string, unknown>;
    if (mapping.variation !== undefined && typeof mapping.variation !== 'boolean') {
      push(out, 'invalid_scene', 'materials.textureMapping.variation', 'variation deve ser booleano', id);
    }
  }
  if (textureIds) {
    const texturas = (Array.isArray(raw.textures) ? raw.textures : []) as Array<Record<string, unknown>>;
    texturas.forEach((t, index) => {
      if (typeof t.textureId !== 'string' || !textureIds.has(t.textureId)) {
        push(out, 'invalid_scene', `materials.textures[${index}].textureId`, `textura ${JSON.stringify(t.textureId)} não existe no snapshot (CONTRATO-CENA §7.2)`, id);
      }
    });
  }
  return out;
}

/**
 * Features 1.3 presentes (aceitas e guardadas, não renderizadas). Ordem alfabética, uma marca por tipo, igual ao
 * `feature_parsed_not_rendered` do Rust.
 */
export function sceneFeatureTags(materials: readonly SceneMaterial[], lights: readonly unknown[]): string[] {
  const tags = new Set<string>();
  if (lights.length > 0) tags.add('lights');
  for (const material of materials) {
    if (material.emissive != null) tags.add('material.emissive');
    if (material.alphaCutoff != null) tags.add('material.alphaCutoff');
    for (const texture of material.textures ?? []) {
      if (texture.slot === 'metalness') tags.add('texture.slot.metalness');
      else if (texture.slot === 'ao') tags.add('texture.slot.ao');
      else if (texture.slot === 'emissive') tags.add('texture.slot.emissive');
    }
  }
  return [...tags].sort();
}
