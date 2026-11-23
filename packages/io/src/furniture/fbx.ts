/* eslint-disable @typescript-eslint/no-explicit-any -- os objetos do FBXLoader do three (Group, Mesh, Material) nao tem tipos estaveis; o leitor valida cada campo antes de usar. */
/**
 * Leitor de FBX usando o FBXLoader do three (ja no repo, via packages/render).
 *
 * - Unidade: `GlobalSettings.UnitScaleFactor` (1 = centimetro, 100 = metro); FBX sem a propriedade e lido como cm.
 * - Eixo: FBX costuma ser Y para cima; o leitor assume isso e converte para Z (aviso emitido).
 * - Textura DIFUSA: extraida do proprio FBX. Embutida (`Video.Content`, binario ou ASCII em base64) ou externa
 *   (`RelativeFilename`/`Filename`/`FileName`/`Media`) resolvida nos arquivos vizinhos do pacote (ZIP). A ligacao
 *   textura -> material vem das `Connections` do FBX (`DiffuseColor`); material sem textura fica so com a cor.
 *   Imagem corrompida, formato desconhecido ou acima de 32 MiB cai na cor difusa com aviso (nunca lanca).
 * - UV: o FBX usa V para CIMA, origem embaixo-esquerda. As UVs sao repassadas como o leitor ja entrega hoje (sem
 *   inverter o V): a convencao unica do asset e definida na frente W9f e o ajuste do FBX vem depois.
 * - Limitacao: o FBXLoader depende do parser do three. Se ele falhar em Node, a mensagem sai em portugues.
 */
import type { LoadingManager } from 'three';
import { FBXLoader } from 'three/examples/jsm/loaders/FBXLoader.js';
import {
  AXIS_Y_UP_TO_Z,
  base64ToBytes,
  baseName,
  buildModel,
  changeAxisMat,
  checkAbort,
  decodeText,
  defaultMaterial,
  emptyContext,
  extForMime,
  guessCategory,
  ImportError,
  lookupFile,
  MeshBuilder,
  progress,
  type ReaderContext,
  rot3,
  safeFileName,
  scaleTranslation,
  sniffImage,
} from './fmtCommon.ts';
import type { ImportedInstance, ImportedMaterial, ImportedMeshDef, ImportedModel, ImportedTexture, ImportFn, ImportOptions, Mat4 } from './types.ts';

/** Objeto minimo do three que usamos (evita depender de tipos completos). */
interface ThreeObj {
  isMesh?: boolean;
  name: string;
  matrixWorld: { elements: number[] };
  geometry: any;
  material: any;
  children: ThreeObj[];
  userData: Record<string, any>;
  updateMatrixWorld?: (force: boolean) => void;
}

/** Teto por textura: o mesmo do caminho do render para blocos (`TEXTURA_BLOCO_LIMITE_BYTES` em
 *  `apps/web/src/plugins/sceneBlocos.ts`). Acima dele o render recusaria a imagem; aqui o material fica com a cor. */
const FBX_TEXTURE_MAX_BYTES = 32 * 1024 * 1024;
/** Nomes de propriedade de conexao (Texture -> Material) que representam a cor difusa. */
const FBX_DIFFUSE_PROPS = new Set(['diffusecolor', 'diffuse', 'maya|tex_color_map']);
/** Assinatura do FBX binario (21 bytes; os 2 bytes seguintes sao 0x1a 0x00 e depois a versao). */
const FBX_BINARY_MAGIC = 'Kaydara FBX Binary  \0';
/** Ordem dos filhos de Video/Texture que trazem o nome do arquivo da imagem. */
const FBX_FILE_PROPS = ['RelativeFilename', 'Filename', 'FileName', 'Path', 'Media'] as const;

/** Propriedade de um no do FBX: escalar, texto, bytes crus (`R`) ou `null` para arrays (nao decodificados). */
type FbxProp = string | number | Uint8Array | null;
interface FbxNode { name: string; props: FbxProp[]; children: FbxNode[] }
interface FbxImage { content?: Uint8Array; base64?: string; names: string[] }
interface FbxLink { from: number; to: number; property: string }
interface FbxScan { videos: Map<number, FbxImage>; textures: Map<number, string[]>; materials: Map<number, string>; links: FbxLink[] }

const propNumber = (p: FbxProp | undefined): number | undefined => (typeof p === 'number' && Number.isFinite(p) ? p : undefined);

/** Texto de bytes crus (nomes e caminhos do FBX sao UTF-8, com exportadores antigos em latin-1). */
const fbxText = (bytes: Uint8Array): string => new TextDecoder('utf-8').decode(bytes);

/** Le um FBX binario (formato da Kaydara/Autodesk) ate a arvore de nos, sem decodificar arrays nem zlib. */
function parseBinaryFbx(bytes: Uint8Array): FbxNode[] {
  if (bytes.length < 27) throw new Error('arquivo binário truncado');
  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const wide = dv.getUint32(23, true) >= 7500;
  let off = 27;
  const need = (n: number): void => { if (off + n > bytes.length) throw new Error('arquivo binário truncado'); };
  // Escalares: leem `size` bytes e avancam o cursor (os offsets de 64 bits so existem no FBX 7500+).
  const num = (size: number, read: (o: number) => number): number => { need(size); const v = read(off); off += size; return v; };
  const u32 = (): number => num(4, (o) => dv.getUint32(o, true));
  const length = (): number => (wide ? num(8, (o) => Number(dv.getBigUint64(o, true))) : u32());
  const prop = (): FbxProp => {
    need(1);
    const type = String.fromCharCode(dv.getUint8(off));
    off += 1;
    switch (type) {
      case 'C': return num(1, (o) => dv.getUint8(o) & 1);
      case 'Y': return num(2, (o) => dv.getInt16(o, true));
      case 'I': return num(4, (o) => dv.getInt32(o, true));
      case 'F': return num(4, (o) => dv.getFloat32(o, true));
      case 'D': return num(8, (o) => dv.getFloat64(o, true));
      case 'L': return num(8, (o) => Number(dv.getBigInt64(o, true)));
      case 'S':
      case 'R': {
        const len = u32();
        need(len);
        const slice = bytes.subarray(off, off + len);
        off += len;
        return type === 'S' ? fbxText(slice) : slice;
      }
      case 'b': case 'c': case 'd': case 'f': case 'i': case 'l': {
        const count = u32();
        const encoding = u32();
        const compressed = u32();
        const elem = type === 'b' || type === 'c' ? 1 : type === 'd' || type === 'l' ? 8 : 4;
        const payload = encoding === 0 ? count * elem : compressed;
        need(payload);
        off += payload;
        return null;
      }
      default:
        throw new Error(`tipo de propriedade desconhecido (${type})`);
    }
  };
  const readNode = (): FbxNode | undefined => {
    const endOffset = length(); const numProps = length(); void length(); // 3o campo: tamanho da lista (nao usado)
    need(1);
    const nameLen = dv.getUint8(off);
    off += 1;
    need(nameLen);
    const name = fbxText(bytes.subarray(off, off + nameLen));
    off += nameLen;
    if (endOffset === 0) return undefined; // registro nulo: fim da lista de filhos
    if (endOffset > bytes.length || endOffset < off) throw new Error('no do FBX fora do arquivo');
    const props: FbxProp[] = [];
    for (let i = 0; i < numProps && i < 100_000; i += 1) props.push(prop());
    const children: FbxNode[] = [];
    while (off < endOffset) {
      const child = readNode();
      if (!child) break;
      children.push(child);
    }
    off = endOffset;
    return { name, props, children };
  };
  const nodes: FbxNode[] = [];
  // O rodape do FBX (160 bytes + alinhamento) vem depois do ultimo no; um registro nulo encerra a leitura antes.
  while (off < bytes.length && bytes.length - off > 176) {
    const before = off;
    const node = readNode();
    if (!node) break;
    if (off <= before) throw new Error('leitura do FBX binario nao avancou');
    nodes.push(node);
  }
  return nodes;
}

/** Le um FBX ASCII (comentarios com `;`) ate a arvore de nos. Tolerante a espacos, nao depende de tabulacao. */
function parseAsciiFbx(text: string): FbxNode[] {
  let i = 0;
  const n = text.length;
  const skip = (): void => {
    while (i < n) {
      const c = text.charCodeAt(i);
      if (c === 59) { while (i < n && text.charCodeAt(i) !== 10) i += 1; continue; } // comentario ate o fim da linha
      if (c === 9 || c === 10 || c === 13 || c === 32) { i += 1; continue; }
      return;
    }
  };
  const readQuoted = (): string => {
    i += 1; // aspas de abertura
    let out = '';
    while (i < n) {
      const c = text[i]!;
      if (c === '"') { i += 1; return out; }
      if (c === '\\' && i + 1 < n) { out += text[i + 1]; i += 2; continue; }
      out += c;
      i += 1;
    }
    return out; // aspas nao fechadas: usa o que tem (arquivo truncado)
  };
  const readToken = (): string => {
    const start = i;
    while (i < n && !',:{}"; \t\r\n'.includes(text[i]!)) i += 1;
    return text.slice(start, i);
  };
  const readNodes = (): FbxNode[] => {
    const out: FbxNode[] = [];
    for (;;) {
      skip();
      if (i >= n) return out;
      if (text[i] === '}') { i += 1; return out; }
      if (text[i] === ',') { i += 1; continue; }
      const name = readToken();
      skip();
      if (!name || text[i] !== ':') continue; // token solto: descarta
      i += 1;
      out.push(readNode(name));
    }
  };
  const readNode = (name: string): FbxNode => {
    const node: FbxNode = { name, props: [], children: [] };
    for (;;) {
      skip();
      if (i >= n) return node;
      const c = text[i]!;
      if (c === '{') { i += 1; node.children = readNodes(); return node; }
      if (c === ',') { i += 1; continue; }
      if (c === '}') return node; // fecha o bloco do pai
      if (c === '"') { node.props.push(readQuoted()); continue; }
      const start = i;
      const raw = readToken();
      if (!raw) { i += 1; continue; }
      skip();
      if (text[i] === ':') { i = start; return node; } // o token era o nome do proximo no
      const value = Number(raw.startsWith('*') ? raw.slice(1) : raw);
      node.props.push(Number.isFinite(value) ? value : raw);
    }
  };
  return readNodes();
}

/** Varre o FBX (binario ou ASCII) atras de Video/Texture/Material e das conexoes entre eles. */
function scanFbx(bytes: Uint8Array): FbxScan {
  const binary = bytes.length >= FBX_BINARY_MAGIC.length && fbxText(bytes.subarray(0, FBX_BINARY_MAGIC.length)) === FBX_BINARY_MAGIC;
  const tree = binary ? parseBinaryFbx(bytes) : parseAsciiFbx(decodeText(bytes));
  const scan: FbxScan = { videos: new Map(), textures: new Map(), materials: new Map(), links: [] };
  const fileNames = (node: FbxNode): string[] => {
    const out: string[] = [];
    for (const child of node.children) {
      const value = child.props[0];
      if (FBX_FILE_PROPS.includes(child.name as (typeof FBX_FILE_PROPS)[number]) && typeof value === 'string' && value && !out.includes(value)) out.push(value);
    }
    return out;
  };
  const walk = (node: FbxNode, parent?: string): void => {
    if (node.name === 'Video') {
      const id = propNumber(node.props[0]);
      const raw = node.children.find((c) => c.name === 'Content')?.props[0];
      if (id !== undefined) {
        const video: FbxImage = { names: fileNames(node) };
        if (typeof raw === 'string' && raw.trim() !== '') video.base64 = raw;
        else if (raw instanceof Uint8Array && raw.length > 0) video.content = raw;
        scan.videos.set(id, video);
      }
    } else if (node.name === 'Texture') {
      const id = propNumber(node.props[0]);
      if (id !== undefined) scan.textures.set(id, fileNames(node));
    } else if (node.name === 'Material') {
      const id = propNumber(node.props[0]);
      if (id !== undefined) scan.materials.set(id, typeof node.props[1] === 'string' ? node.props[1] : '');
    } else if (node.name === 'C' && parent === 'Connections') {
      const from = propNumber(node.props[1]);
      const to = propNumber(node.props[2]);
      if (from !== undefined && to !== undefined) scan.links.push({ from, to, property: typeof node.props[3] === 'string' ? node.props[3] : '' });
    }
    for (const child of node.children) walk(child, node.name);
  };
  for (const node of tree) walk(node);
  return scan;
}

/** Hash FNV-1a dos bytes, so para deduplicar imagens iguais (deterministico entre execucoes). */
function hashBytes(bytes: Uint8Array): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < bytes.length; i += 1) h = Math.imul(h ^ bytes[i]!, 0x01000193) >>> 0;
  return h.toString(16).padStart(8, '0');
}

const sameBytes = (a: Uint8Array, b: Uint8Array): boolean => a.length === b.length && a.every((v, i) => v === b[i]);

function warnOnce(warnings: string[], message: string): void {
  if (!warnings.includes(message)) warnings.push(message);
}

/** Chaves de nome do material: o three entrega o `attrName` cru no binario e sem o prefixo no ASCII. */
const materialNameKeys = (name: string): string[] => {
  const stripped = name.replace(/^(\w+)::/, '');
  return stripped === name ? [name] : [name, stripped];
};

/** Bytes de uma imagem do FBX: conteudo embutido ou arquivo vizinho (ZIP). */
function fbxTextureBytes(image: FbxImage, texture: string[], ctx: ReaderContext): { bytes: Uint8Array; name: string } | undefined {
  const candidates = [...new Set([...image.names, ...texture])];
  const label = candidates[0] ?? 'textura';
  if (image.content) return { bytes: image.content, name: label };
  if (image.base64 !== undefined) return { bytes: base64ToBytes(image.base64), name: label };
  for (const candidate of candidates) {
    const bytes = lookupFile(ctx, candidate);
    if (bytes) return { bytes, name: candidate };
  }
  return undefined;
}

/**
 * Extrai as texturas difusas do FBX e devolve o indice em `textures` por nome de material.
 * Nunca lanca: qualquer problema vira aviso e o material fica com a cor difusa.
 */
function collectFbxTextures(bytes: Uint8Array, ctx: ReaderContext, warnings: string[], textures: ImportedTexture[]): Map<string, number> {
  const byMaterial = new Map<string, number>();
  let scan: FbxScan;
  try {
    scan = scanFbx(bytes);
  } catch (e) {
    const motivo = e instanceof Error ? e.message : String(e);
    warnOnce(warnings, `FBX: não foi possível ler as texturas do arquivo (${motivo}); usada a cor difusa.`);
    return byMaterial;
  }
  const byKey = new Map<string, number>();
  for (const materialId of [...scan.materials.keys()].sort((a, b) => a - b)) {
    const rawName = scan.materials.get(materialId) ?? '';
    const keys = materialNameKeys(rawName);
    if (keys.some((key) => byMaterial.has(key))) continue;
    const display = rawName.replace(/^(\w+)::/, '') || `material-${materialId}`;
    const linked = scan.links.filter((link) => link.to === materialId && scan.textures.has(link.from));
    if (linked.length === 0) continue;
    const diffuse = linked.filter((link) => FBX_DIFFUSE_PROPS.has(link.property.toLowerCase()));
    // Sem a propriedade declarada, aceita a unica textura ligada ao material (exportadores antigos omitem).
    const chosen = diffuse[0] ?? (linked.length === 1 ? linked[0] : undefined);
    if (!chosen) {
      warnOnce(warnings, `FBX: material "${display}" tem texturas ligadas sem indicar a difusa; usada a cor difusa.`);
      continue;
    }
    const textureNames = scan.textures.get(chosen.from)!;
    const imageIds = scan.links.filter((link) => link.to === chosen.from && scan.videos.has(link.from)).map((link) => link.from).sort((a, b) => a - b);
    const image = imageIds.length > 0 ? scan.videos.get(imageIds[0]!) : undefined;
    if (!image) {
      warnOnce(warnings, `FBX: material "${display}" aponta para uma textura sem imagem; usada a cor difusa.`);
      continue;
    }
    let found: { bytes: Uint8Array; name: string } | undefined;
    try {
      found = fbxTextureBytes(image, textureNames, ctx);
    } catch (e) {
      const motivo = e instanceof Error ? e.message : String(e);
      warnOnce(warnings, `FBX: textura do material "${display}" está corrompida (${motivo}); usada a cor difusa.`);
      continue;
    }
    if (!found) {
      warnOnce(warnings, `FBX: textura "${baseName(image.names[0] ?? textureNames[0] ?? '')}" do material "${display}" não foi encontrada ao lado do FBX; usada a cor difusa.`);
      continue;
    }
    if (found.bytes.length > FBX_TEXTURE_MAX_BYTES) {
      warnOnce(warnings, `FBX: textura "${baseName(found.name)}" do material "${display}" passa de 32 MB; usada a cor difusa.`);
      continue;
    }
    const mime = sniffImage(found.bytes);
    if (!mime) {
      warnOnce(warnings, `FBX: textura "${baseName(found.name)}" do material "${display}" em formato não suportado (só PNG e JPEG); usada a cor difusa.`);
      continue;
    }
    // Uma imagem usada por varios materiais vira uma unica textura no asset.
    const key = `${mime}:${found.bytes.length}:${hashBytes(found.bytes)}`;
    let textureIndex = byKey.get(key);
    if (textureIndex !== undefined && (textures[textureIndex]!.mime !== mime || !sameBytes(textures[textureIndex]!.bytes, found.bytes))) textureIndex = undefined;
    if (textureIndex === undefined) {
      const base = safeFileName(found.name);
      textures.push({ fileName: /\.(png|jpe?g)$/i.test(base) ? base : `${base}.${extForMime(mime)}`, mime, bytes: found.bytes.slice() });
      textureIndex = textures.length - 1;
      byKey.set(key, textureIndex);
    }
    for (const key of keys) if (!byMaterial.has(key)) byMaterial.set(key, textureIndex);
  }
  return byMaterial;
}

export async function readFbx(file: { name: string; bytes: Uint8Array }, opts: ImportOptions | undefined, ctx: ReaderContext): Promise<ImportedModel> {
  const startedAt = Date.now();
  checkAbort(opts);
  progress(opts, 0.05, 'Lendo FBX');
  const warnings: string[] = [];
  let root: ThreeObj;
  // O three carrega imagens com TextureLoader/Image do DOM, que nao existe em Node. O gerenciador falso devolve uma
  // textura vazia (nunca usada: os bytes da imagem saem do nosso scanner) e o `window` minimo cobre o
  // `URL.createObjectURL` do FBX binario. Sem isso, hoje qualquer FBX com textura quebra a importacao no Node.
  const dummyLoader = { path: '', setPath(p?: string) { this.path = p ?? ''; return this; }, load() { return { repeat: { x: 1, y: 1 }, offset: { x: 0, y: 0 } }; } };
  const manager = { getHandler: () => dummyLoader };
  const scope = globalThis as unknown as { window?: unknown };
  const needWindow = !('window' in scope);
  if (needWindow) scope.window = { URL: { createObjectURL: () => 'blob:fbx' } };
  try {
    const buf = file.bytes.buffer.slice(file.bytes.byteOffset, file.bytes.byteOffset + file.bytes.byteLength) as ArrayBuffer;
    root = new FBXLoader(manager as unknown as LoadingManager).parse(buf, '') as unknown as ThreeObj;
  } catch (e) {
    const motivo = e instanceof Error ? e.message : String(e);
    throw new ImportError(`Não foi possível ler este FBX (${motivo}). Exporte como glTF (.glb) ou OBJ no software 3D.`);
  } finally {
    if (needWindow) delete scope.window;
  }
  root.updateMatrixWorld?.(true);
  const unitScale = Number(root.userData?.unitScaleFactor ?? 1);
  const toMeters = (Number.isFinite(unitScale) && unitScale > 0 ? unitScale : 1) / 100;
  if (!root.userData?.unitScaleFactor) warnings.push('FBX sem unidade declarada: presumido centímetro.');
  warnings.push('FBX: eixo presumido Y para cima (convertido para Z).');

  const textures: ImportedTexture[] = [];
  const textureByMaterial = collectFbxTextures(file.bytes, ctx, warnings, textures);
  const materials: ImportedMaterial[] = [];
  const matIndexByObj = new Map<unknown, number>();
  const materialOf = (m: any): number => {
    const hit = matIndexByObj.get(m); if (hit !== undefined) return hit;
    const rawName: string = typeof m?.name === 'string' ? m.name : '';
    const name = rawName || `material-${materials.length}`;
    const c = m?.color;
    const mat: ImportedMaterial = {
      name,
      color: c ? [c.r ?? 0.8, c.g ?? 0.8, c.b ?? 0.8] : [0.8, 0.8, 0.8],
      opacity: typeof m?.opacity === 'number' ? Math.min(1, Math.max(0, m.opacity)) : 1,
      category: guessCategory(name),
    };
    const textureIndex = textureByMaterial.get(rawName);
    if (textureIndex !== undefined) mat.textureIndex = textureIndex;
    materials.push(mat);
    matIndexByObj.set(m, materials.length - 1);
    return materials.length - 1;
  };

  const defs: ImportedMeshDef[] = [];
  const defByGeom = new Map<unknown, string>();
  const instances: ImportedInstance[] = [];
  const buildDef = (geom: any, mats: any[]): ImportedMeshDef | undefined => {
    const pos = geom.attributes?.position;
    if (!pos) return undefined;
    const nor = geom.attributes.normal; const uv = geom.attributes.uv;
    const mb = new MeshBuilder();
    const n = pos.count as number;
    for (let v = 0; v < n; v += 1) {
      const p = rot3(AXIS_Y_UP_TO_Z, pos.getX(v) * toMeters, pos.getY(v) * toMeters, pos.getZ(v) * toMeters);
      const nv = nor ? rot3(AXIS_Y_UP_TO_Z, nor.getX(v), nor.getY(v), nor.getZ(v)) : undefined;
      // UV do FBX: V para cima, origem embaixo-esquerda (convencao do proprio formato). A convencao unica do asset
      // (docs/render/UV-CONVENCAO.md) tem origem no canto superior esquerdo: `v' = 1 - v` aqui, no leitor.
      const tv = uv ? [uv.getX(v), 1 - uv.getY(v)] : undefined;
      mb.vertex(null, p, nv, tv);
    }
    const index: ArrayLike<number> | undefined = geom.index?.array;
    const triCount = Math.floor((index ? index.length : n) / 3); const at = (k: number) => (index ? (index[k] as number) : k);
    const groups: Array<{ start: number; count: number; materialIndex: number }> = geom.groups?.length ? geom.groups : [{ start: 0, count: triCount * 3, materialIndex: 0 }];
    for (const g of groups) {
      const mIdx = mats.length ? materialOf(mats[g.materialIndex] ?? mats[0]) : materialOf(undefined);
      for (let k = g.start; k + 2 < g.start + g.count; k += 3) mb.triangle(mIdx, at(k), at(k + 1), at(k + 2));
    }
    return mb.build(`f${defs.length}`, geom.name || `malha-${defs.length}`);
  };

  const visit = (o: ThreeObj, depth: number): void => {
    if (depth > 256) throw new ImportError('Hierarquia do FBX profunda demais.');
    if (o.isMesh && o.geometry) {
      let defId = defByGeom.get(o.geometry);
      if (!defId) {
        const mats: any[] = Array.isArray(o.material) ? o.material : [o.material];
        const def = buildDef(o.geometry, mats);
        if (def) {
          defs.push(def);
          defId = def.id;
          defByGeom.set(o.geometry, defId);
        }
      }
      if (defId) instances.push({ defId, name: o.name || undefined, transform: scaleTranslation(changeAxisMat(o.matrixWorld.elements as Mat4, AXIS_Y_UP_TO_Z), toMeters) });
    }
    for (const c of o.children) visit(c, depth + 1);
  };
  visit(root, 0);
  if (defs.length === 0) throw new ImportError('Nenhuma malha encontrada no FBX.');
  if (textures.length > 0 && !materials.some((m) => m.textureIndex !== undefined)) {
    warnOnce(warnings, 'FBX: textura encontrada, mas nenhum material correspondente; usada a cor difusa.');
  }
  progress(opts, 0.9, 'Montando modelo');
  return buildModel({
    name: baseName(file.name).replace(/\.fbx$/i, ''),
    sourceFileName: file.name,
    sourceFormat: 'fbx',
    defs,
    instances,
    materials: materials.length ? materials : [defaultMaterial()],
    textures,
    warnings,
    startedAt,
    sourceBytes: file.bytes.length,
    scale: opts?.scale,
  });
}

/** `ImportFn` do FBX. */
export const importFbx: ImportFn = (file, opts) => readFbx(file, opts, emptyContext());
