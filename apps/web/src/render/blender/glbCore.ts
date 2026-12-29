/**
 * Exportador glTF 2.0 binario (.glb) a partir do mesmo conteudo de cena do render (`SceneContentComLuzes` / `SceneSnapshot`).
 *
 * Converte coordenadas destras Z-up do Hestia (metros) para o sistema Y-up do glTF 2.0 (tambem em metros):
 *   (x, y, z)_Zup -> (x, z, -y)_Yup   (det = +1, preserva enrolamento dos triangulos).
 * Preserva malhas compartilhadas (`mesh.hash`), materiais PBR metallic-roughness, vidro com
 * `KHR_materials_transmission` + `KHR_materials_ior`, emissivos com `KHR_materials_emissive_strength`,
 * luzes via `KHR_lights_punctual` (mais metadados completos de area em `extras.hestiaLight`) e camera ativa.
 *
 * Matemática em `glbMatematica.ts`, buffers em `glbBuffers.ts` e materiais em `glbMateriais.ts`
 * (limite de linhas de `docs/01 §9`).
 */

import type { SceneLight, SceneMesh, SceneSnapshot } from '@hestia/plugin-api';
import type { SceneContentComLuzes } from '../../plugins/sceneExport.ts';
import { BinBuilder, f32Bytes, gerarUvsPlanares, u16Bytes, u32Bytes } from './glbBuffers.ts';
import { construirMateriais } from './glbMateriais.ts';
import { ehIdentidade, hexSrgbParaLinear, matrizZupParaYup, quatParaDirecao, zupParaYup } from './glbMatematica.ts';
import type { GltfJson, OpcoesGlb, ResultadoGlb } from './glbTipos.ts';

export type { OpcoesGlb, ResumoGlb, ResultadoGlb, TexturaBytesGlb } from './glbTipos.ts';
export { hexSrgbParaLinear } from './glbMatematica.ts';

const GLB_MAGIC = 0x46546c67; // "glTF"
const GLB_VERSION = 2;
const CHUNK_JSON = 0x4e4f534a; // "JSON"
const CHUNK_BIN = 0x004e4942; // "BIN\0"

const COMP_UNSIGNED_SHORT = 5123;
const COMP_UNSIGNED_INT = 5125;
const COMP_FLOAT = 5126;

const TARGET_ARRAY_BUFFER = 34962;
const TARGET_ELEMENT_ARRAY_BUFFER = 34963;

/** Exporta `SceneContentComLuzes` ou `SceneSnapshot` para glTF 2.0 binario (.glb). */
export function exportarCenaParaGlb(cena: SceneContentComLuzes | SceneSnapshot, opcoes: OpcoesGlb = {}): ResultadoGlb {
  const bin = new BinBuilder();
  const bufferViews: GltfJson[] = [];
  const accessors: GltfJson[] = [];
  const images: GltfJson[] = [];
  const samplers: GltfJson[] = [];
  const textures: GltfJson[] = [];
  const materials: GltfJson[] = [];
  const meshes: GltfJson[] = [];
  const nodes: GltfJson[] = [];
  const cameras: GltfJson[] = [];
  const khrLights: GltfJson[] = [];
  const extensionsUsed = new Set<string>();
  const sceneNodeIndices: number[] = [];

  const addBufferView = (bytes: Uint8Array, target?: number): number => {
    const { byteOffset, byteLength } = bin.appendAligned(bytes);
    const view: GltfJson = { buffer: 0, byteOffset, byteLength };
    if (target !== undefined) view.target = target;
    bufferViews.push(view);
    return bufferViews.length - 1;
  };

  const { materialPorId, materialIdxPorId } = construirMateriais(
    cena,
    opcoes.texturasBytes,
    { bufferViews, images, samplers, textures, materials, extensionsUsed },
    addBufferView,
  );

  // Indice de malhas completas por hash para resolver instancias `shared: true`.
  const malhaFontePorHash = new Map<string, SceneMesh>();
  for (const e of cena.entities) {
    // O ativo de vegetação é invisível (não vira nó), mas é a fonte da malha das plantas.
    if ((!e.visible && e.kind !== 'vegetation_asset') || !e.mesh || e.mesh.shared) continue;
    if (e.mesh.positions.length > 0 && !malhaFontePorHash.has(e.mesh.hash)) {
      malhaFontePorHash.set(e.mesh.hash, e.mesh);
    }
  }

  let triangulosTotais = 0;
  const gltfMeshPorHash = new Map<string, number>();

  const construirMeshGltf = (nome: string, src: SceneMesh): number | null => {
    const existente = gltfMeshPorHash.get(src.hash);
    if (existente !== undefined) return existente;
    const vertCount = Math.floor(src.positions.length / 3);
    if (vertCount === 0 || src.indices.length < 3) return null;

    const posYup = new Array<number>(vertCount * 3);
    let minX = Infinity, minY = Infinity, minZ = Infinity;
    let maxX = -Infinity, maxY = -Infinity, maxZ = -Infinity;
    for (let i = 0; i < vertCount; i += 1) {
      const [gx, gy, gz] = zupParaYup(src.positions[i * 3]!, src.positions[i * 3 + 1]!, src.positions[i * 3 + 2]!);
      posYup[i * 3] = gx;
      posYup[i * 3 + 1] = gy;
      posYup[i * 3 + 2] = gz;
      if (gx < minX) minX = gx;
      if (gy < minY) minY = gy;
      if (gz < minZ) minZ = gz;
      if (gx > maxX) maxX = gx;
      if (gy > maxY) maxY = gy;
      if (gz > maxZ) maxZ = gz;
    }

    const posBv = addBufferView(f32Bytes(posYup), TARGET_ARRAY_BUFFER);
    accessors.push({
      bufferView: posBv,
      componentType: COMP_FLOAT,
      count: vertCount,
      type: 'VEC3',
      min: [minX, minY, minZ],
      max: [maxX, maxY, maxZ],
    });
    const posAcc = accessors.length - 1;

    let normAcc: number | null = null;
    if (src.normals && src.normals.length === src.positions.length) {
      const normYup = new Array<number>(vertCount * 3);
      for (let i = 0; i < vertCount; i += 1) {
        const [gx, gy, gz] = zupParaYup(src.normals[i * 3]!, src.normals[i * 3 + 1]!, src.normals[i * 3 + 2]!);
        normYup[i * 3] = gx;
        normYup[i * 3 + 1] = gy;
        normYup[i * 3 + 2] = gz;
      }
      const normBv = addBufferView(f32Bytes(normYup), TARGET_ARRAY_BUFFER);
      accessors.push({ bufferView: normBv, componentType: COMP_FLOAT, count: vertCount, type: 'VEC3' });
      normAcc = accessors.length - 1;
    }

    const grupos = src.groups.length > 0 ? src.groups : [{ start: 0, count: src.indices.length, materialId: null }];
    const algumGrupoTemTextura = grupos.some((g) => {
      const m = g.materialId ? materialPorId.get(g.materialId) : undefined;
      return Boolean(m?.textures && m.textures.length > 0);
    });

    let uvAcc: number | null = null;
    if (src.uvs && src.uvs.length === vertCount * 2) {
      const uvBv = addBufferView(f32Bytes(src.uvs), TARGET_ARRAY_BUFFER);
      accessors.push({ bufferView: uvBv, componentType: COMP_FLOAT, count: vertCount, type: 'VEC2' });
      uvAcc = accessors.length - 1;
    } else if (algumGrupoTemTextura) {
      const uvsPlan = gerarUvsPlanares(posYup, src.indices);
      const uvBv = addBufferView(f32Bytes(uvsPlan), TARGET_ARRAY_BUFFER);
      accessors.push({ bufferView: uvBv, componentType: COMP_FLOAT, count: vertCount, type: 'VEC2' });
      uvAcc = accessors.length - 1;
    }

    const usarU16 = vertCount <= 65535;
    const primitives: GltfJson[] = [];
    for (const g of grupos) {
      if (g.count < 3) continue;
      const slice = src.indices.slice(g.start, g.start + g.count);
      if (slice.length < 3) continue;
      const idxBv = addBufferView(usarU16 ? u16Bytes(slice) : u32Bytes(slice), TARGET_ELEMENT_ARRAY_BUFFER);
      accessors.push({
        bufferView: idxBv,
        componentType: usarU16 ? COMP_UNSIGNED_SHORT : COMP_UNSIGNED_INT,
        count: slice.length,
        type: 'SCALAR',
      });
      const idxAcc = accessors.length - 1;
      const attrs: Record<string, number> = { POSITION: posAcc };
      if (normAcc !== null) attrs.NORMAL = normAcc;
      if (uvAcc !== null) attrs.TEXCOORD_0 = uvAcc;
      const matIdx = g.materialId ? materialIdxPorId.get(g.materialId) : undefined;
      primitives.push({
        attributes: attrs,
        indices: idxAcc,
        ...(matIdx !== undefined ? { material: matIdx } : {}),
      });
      triangulosTotais += Math.floor(slice.length / 3);
    }
    if (primitives.length === 0) return null;
    meshes.push({ name: nome, primitives });
    const meshIdx = meshes.length - 1;
    gltfMeshPorHash.set(src.hash, meshIdx);
    return meshIdx;
  };

  for (const entity of cena.entities) {
    if (!entity.visible || !entity.mesh) continue;
    const fonte = entity.mesh.shared ? (malhaFontePorHash.get(entity.mesh.hash) ?? entity.mesh) : entity.mesh;
    const meshIdx = construirMeshGltf(entity.name || entity.id, fonte);
    if (meshIdx === null) continue;
    const node: GltfJson = {
      name: entity.name || entity.id,
      mesh: meshIdx,
      extras: { hestiaId: entity.id, hestiaKind: entity.kind },
    };
    if (!ehIdentidade(entity.transform)) {
      node.matrix = matrizZupParaYup(entity.transform);
    }
    nodes.push(node);
    sceneNodeIndices.push(nodes.length - 1);
  }

  // Luzes pontuais / spot / area via KHR_lights_punctual + metadados completos para o Cycles.
  const luzes = (cena.lights ?? []).filter((l: SceneLight) => l.kind !== 'unsupported');
  if (luzes.length > 0) {
    extensionsUsed.add('KHR_lights_punctual');
    for (const luz of luzes) {
      const rgb = hexSrgbParaLinear(luz.color, [1, 1, 1]);
      const posYup = zupParaYup(luz.position.x, luz.position.y, luz.position.z);
      const gltfLight: GltfJson = {
        name: luz.id,
        color: rgb,
        intensity: Math.max(0, luz.intensity),
        ...(luz.range && luz.range > 0 ? { range: luz.range } : {}),
      };
      let rot: [number, number, number, number] | null = null;
      if (luz.kind === 'spot') {
        const innerDeg = Math.max(0, Math.min(179, luz.innerConeDeg ?? 30));
        const outerDeg = Math.max(innerDeg + 0.1, Math.min(180, luz.outerConeDeg ?? 60));
        gltfLight.type = 'spot';
        gltfLight.spot = {
          innerConeAngle: (innerDeg * 0.5 * Math.PI) / 180,
          outerConeAngle: (outerDeg * 0.5 * Math.PI) / 180,
        };
        const d = luz.direction ?? { x: 0, y: 0, z: -1 };
        rot = quatParaDirecao(zupParaYup(d.x, d.y, d.z), [0, 1, 0]);
      } else if (luz.kind === 'area') {
        // Fallback aproximado para visualizadores glTF genericos; Cycles reconstroi o retangulo exato via extras.hestiaLight.
        const w = Math.max(0.01, luz.width ?? 1);
        const h = Math.max(0.01, luz.height ?? 1);
        gltfLight.type = 'point';
        gltfLight.intensity = Math.max(0, luz.intensity * w * h);
        const d = luz.direction ?? { x: 0, y: 0, z: -1 };
        rot = quatParaDirecao(zupParaYup(d.x, d.y, d.z), [0, 1, 0]);
      } else {
        gltfLight.type = 'point';
      }
      khrLights.push(gltfLight);
      const lightIndex = khrLights.length - 1;
      nodes.push({
        name: luz.id,
        translation: posYup,
        ...(rot ? { rotation: rot } : {}),
        extensions: { KHR_lights_punctual: { light: lightIndex } },
        extras: {
          hestiaLight: {
            id: luz.id,
            kind: luz.kind,
            color: luz.color,
            intensity: luz.intensity,
            unit: luz.unit,
            ...(luz.innerConeDeg !== undefined ? { innerConeDeg: luz.innerConeDeg } : {}),
            ...(luz.outerConeDeg !== undefined ? { outerConeDeg: luz.outerConeDeg } : {}),
            ...(luz.width !== undefined ? { width: luz.width } : {}),
            ...(luz.height !== undefined ? { height: luz.height } : {}),
            ...(luz.visibleLamp !== undefined ? { visibleLamp: luz.visibleLamp } : {}),
            ...(luz.lampRadius !== undefined ? { lampRadius: luz.lampRadius } : {}),
            castShadow: luz.castShadow,
          },
        },
      });
      sceneNodeIndices.push(nodes.length - 1);
    }
  }

  // Camera principal da cena.
  const cam = opcoes.camera ?? ('camera' in cena ? cena.camera : undefined);
  if (cam) {
    const posYup = zupParaYup(cam.position.x, cam.position.y, cam.position.z);
    const tgtYup = zupParaYup(cam.target.x, cam.target.y, cam.target.z);
    const upYup = zupParaYup(cam.up.x, cam.up.y, cam.up.z);
    const fwdYup: [number, number, number] = [tgtYup[0] - posYup[0], tgtYup[1] - posYup[1], tgtYup[2] - posYup[2]];
    const znear = Math.max(0.01, cam.near);
    const zfar = Math.max(znear + 1, cam.far);
    if (cam.projection === 'orthographic') {
      const ymag = Math.max(0.05, cam.orthoHeight * 0.5);
      cameras.push({
        name: 'HestiaCamera',
        type: 'orthographic',
        orthographic: { xmag: ymag * (16 / 9), ymag, znear, zfar },
      });
    } else {
      cameras.push({
        name: 'HestiaCamera',
        type: 'perspective',
        perspective: { yfov: cam.fovY, znear, zfar },
      });
    }
    nodes.push({
      name: 'HestiaCamera',
      camera: 0,
      translation: posYup,
      rotation: quatParaDirecao(fwdYup, upYup),
    });
    sceneNodeIndices.push(nodes.length - 1);
  }

  const binBytes = bin.finish();
  const gltf: GltfJson = {
    asset: {
      version: '2.0',
      generator: opcoes.generator ?? 'Hestia BIM glTF 2.0 Exporter',
      extras: { units: 'meters', upAxis: 'Y' },
    },
    scene: 0,
    scenes: [{ name: cena.projectName || 'Hestia', nodes: sceneNodeIndices }],
    nodes,
    meshes,
    materials,
    accessors,
    bufferViews,
    buffers: [{ byteLength: binBytes.byteLength }],
  };
  if (cameras.length > 0) gltf.cameras = cameras;
  if (images.length > 0) gltf.images = images;
  if (samplers.length > 0) gltf.samplers = samplers;
  if (textures.length > 0) gltf.textures = textures;
  if (extensionsUsed.size > 0) gltf.extensionsUsed = [...extensionsUsed].sort();
  if (khrLights.length > 0) gltf.extensions = { KHR_lights_punctual: { lights: khrLights } };

  const jsonRaw = new TextEncoder().encode(JSON.stringify(gltf));
  const jsonPad = (4 - (jsonRaw.byteLength % 4)) % 4;
  const jsonChunkLen = jsonRaw.byteLength + jsonPad;
  const binChunkLen = binBytes.byteLength;
  const totalBytes = 12 + 8 + jsonChunkLen + (binChunkLen > 0 ? 8 + binChunkLen : 0);

  const out = new Uint8Array(totalBytes);
  const dv = new DataView(out.buffer);
  dv.setUint32(0, GLB_MAGIC, true);
  dv.setUint32(4, GLB_VERSION, true);
  dv.setUint32(8, totalBytes, true);

  let cursor = 12;
  dv.setUint32(cursor, jsonChunkLen, true);
  dv.setUint32(cursor + 4, CHUNK_JSON, true);
  cursor += 8;
  out.set(jsonRaw, cursor);
  for (let i = 0; i < jsonPad; i += 1) out[cursor + jsonRaw.byteLength + i] = 0x20;
  cursor += jsonChunkLen;

  if (binChunkLen > 0) {
    dv.setUint32(cursor, binChunkLen, true);
    dv.setUint32(cursor + 4, CHUNK_BIN, true);
    cursor += 8;
    out.set(binBytes, cursor);
  }

  return {
    bytes: out,
    resumo: {
      malhas: meshes.length,
      nos: nodes.length,
      materiais: materials.length,
      texturas: textures.length,
      luzes: khrLights.length,
      triangulos: triangulosTotais,
      temCamera: cameras.length > 0,
    },
  };
}

/** Decodifica cabecalho e JSON de um `.glb` (util em testes e diagnostico). */
export function parsearGlb(bytes: Uint8Array): { json: Record<string, unknown>; bin: Uint8Array } {
  if (bytes.byteLength < 20) throw new Error('GLB muito curto');
  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (dv.getUint32(0, true) !== GLB_MAGIC) throw new Error('magic GLB invalido');
  if (dv.getUint32(4, true) !== GLB_VERSION) throw new Error('versao glTF diferente de 2');
  const len = dv.getUint32(8, true);
  if (len !== bytes.byteLength) throw new Error(`tamanho GLB divergente: ${len} != ${bytes.byteLength}`);
  const jsonLen = dv.getUint32(12, true);
  if (dv.getUint32(16, true) !== CHUNK_JSON) throw new Error('primeiro chunk nao e JSON');
  const jsonText = new TextDecoder().decode(bytes.subarray(20, 20 + jsonLen));
  const json = JSON.parse(jsonText) as Record<string, unknown>;
  const binHeader = 20 + jsonLen;
  let bin: Uint8Array = new Uint8Array(0);
  if (binHeader + 8 <= bytes.byteLength) {
    const binLen = dv.getUint32(binHeader, true);
    if (dv.getUint32(binHeader + 4, true) !== CHUNK_BIN) throw new Error('segundo chunk nao e BIN');
    bin = bytes.subarray(binHeader + 8, binHeader + 8 + binLen);
  }
  return { json, bin };
}
