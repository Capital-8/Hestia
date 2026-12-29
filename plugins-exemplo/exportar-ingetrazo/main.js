/* global TextEncoder, setTimeout, clearTimeout */
// Exportador do Hestia para o formato nativo `.igz` do IngeTrazo 0.6.6 (runtime script, sem imports).
// Recebe `{ project, scene, fileName }` (cena tesselada do contrato de cena) e devolve os bytes do
// `.igz`: JSON puro (igz_format 1) ou ZIP com document.json + textures/ (igz_format 2).
//
// Decisões principais:
// - solda de vértices por entidade em grade de 0,1 mm (4 casas decimais);
// - fusão de triângulos coplanares em polígonos (1 contorno externo + furos), com recuo seguro para
//   triângulos quando o contorno falha, a face não é plana ou há múltiplos contornos externos;
// - um grupo clássico por elemento na raiz (geometria inline); o nível vira camada;
// - arestas internas de superfície contínua (terreno, peças curvas) saem com `soft`, sem linha visível;
// - tags IFC em grupos e faces para o takeoff; uid 16 hex determinístico;
// - texturas de cor embutidas em formato 2 (ZIP stored com CRC32 próprio e SHA-1 próprio); sem textura
//   disponível, o documento sai em formato 1 sem quebrar.
//
// Ver docs/plugins/ingetrazo-formato.md para o contrato do formato.

const DEFAULT_COLOR = [0.8, 0.8, 0.8];
const DEFAULT_LAYER = 'Layer 0';
const COORD_QUANT = 10000; // 0,1 mm
const SOFT_COS = 0.85; // cosseno do maior ângulo (~32°) entre faces tratadas como superfície contínua

const CATEGORY_ORDER = [
  'Paredes',
  'Lajes',
  'Pisos',
  'Tetos',
  'Telhados',
  'Aberturas',
  'Escadas',
  'Rampas',
  'Guarda-corpos',
  'Pilares',
  'Vigas',
  'Sapatas',
  'Componentes',
  'Genéricos/Importados',
  'Outros',
];
const CATEGORY_RANK = new Map(CATEGORY_ORDER.map((c, i) => [c, i]));

const KIND_CATEGORY = {
  wall: 'Paredes',
  slab: 'Lajes',
  floor: 'Pisos',
  ceiling: 'Tetos',
  roof: 'Telhados',
  door: 'Aberturas',
  window: 'Aberturas',
  opening: 'Aberturas',
  stair: 'Escadas',
  ramp: 'Rampas',
  railing: 'Guarda-corpos',
  guardaCorpo: 'Guarda-corpos',
  column: 'Pilares',
  beam: 'Vigas',
  footing: 'Sapatas',
  component: 'Componentes',
  furniture: 'Componentes',
  generic: 'Genéricos/Importados',
  mass: 'Genéricos/Importados',
  terrain: 'Genéricos/Importados',
  region: 'Genéricos/Importados',
  lot: 'Genéricos/Importados',
  cadDrawing: 'Genéricos/Importados',
};

// Lista de classes IFC que o IngeTrazo reconhece (core/bim.py IFC_CLASSES). Usada para normalizar
// `Generic.sourceClass` em qualquer caixa (ex.: `IFCPIPESEGMENT` → `IfcPipeSegment`).
const IFC_CLASSES = [
  'IfcWall', 'IfcSlab', 'IfcColumn', 'IfcBeam', 'IfcFooting', 'IfcRoof', 'IfcStair', 'IfcRamp',
  'IfcDoor', 'IfcWindow', 'IfcRailing', 'IfcCovering', 'IfcPile', 'IfcMember', 'IfcSpace',
  'IfcReinforcingBar', 'IfcPlate', 'IfcChimney', 'IfcCurtainWall', 'IfcShadingDevice',
  'IfcStairFlight', 'IfcRampFlight', 'IfcFurniture', 'IfcSystemFurnitureElement',
  'IfcElementAssembly', 'IfcDiscreteAccessory', 'IfcMechanicalFastener', 'IfcTransportElement',
  'IfcGeographicElement', 'IfcBuildingElementProxy', 'IfcPipeSegment', 'IfcPipeFitting', 'IfcValve',
  'IfcPump', 'IfcTank', 'IfcBoiler', 'IfcSpaceHeater', 'IfcUnitaryEquipment', 'IfcSolarDevice',
  'IfcFlowMeter', 'IfcActuator', 'IfcDuctSegment', 'IfcDuctFitting', 'IfcDamper', 'IfcAirTerminal',
  'IfcSanitaryTerminal', 'IfcWasteTerminal', 'IfcDistributionChamberElement', 'IfcCableSegment',
  'IfcCableCarrierSegment', 'IfcElectricDistributionBoard', 'IfcSwitchingDevice', 'IfcOutlet',
  'IfcLightFixture', 'IfcElectricAppliance',
];
const IFC_BY_UPPER = new Map(IFC_CLASSES.map((c) => [c.toUpperCase(), c]));

// ---- utilidades numéricas / texto -------------------------------------------------------------

function isNum(v) {
  return typeof v === 'number' && Number.isFinite(v);
}

function clamp01(v) {
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

function round6(v) {
  return Math.round(v * 1e6) / 1e6;
}

function parseColorHex(hex, fallback = DEFAULT_COLOR) {
  if (typeof hex !== 'string') return fallback.slice();
  const m = /^#?([0-9a-f]{6})$/i.exec(hex.trim());
  if (!m) return fallback.slice();
  const n = parseInt(m[1], 16);
  return [round6(((n >> 16) & 255) / 255), round6(((n >> 8) & 255) / 255), round6((n & 255) / 255)];
}

// FNV-1a 64 bits (BigInt) → 16 hex minúsculos determinísticos.
function fnv1a64(text) {
  let h = 0xcbf29ce484222325n;
  const prime = 0x100000001b3n;
  const mask = 0xffffffffffffffffn;
  for (let i = 0; i < text.length; i++) {
    h ^= BigInt(text.charCodeAt(i));
    h = (h * prime) & mask;
  }
  return h;
}

function hash16(text) {
  return fnv1a64(String(text)).toString(16).padStart(16, '0');
}

function ifcNamespaceFor(projectKey) {
  return hash16(`hestia-ifc-ns-a:${projectKey}`) + hash16(`hestia-ifc-ns-b:${projectKey}`);
}

function sanitizeName(raw, fallback = 'elemento') {
  let s = String(raw ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^A-Za-z0-9._-]+/g, '_')
    .replace(/_+/g, '_')
    .replace(/^[._-]+|[._-]+$/g, '');
  if (!s) s = fallback;
  if (s.length > 48) s = s.slice(0, 48).replace(/[._-]+$/g, '') || fallback;
  return s;
}

function encodeUtf8(text) {
  return new TextEncoder().encode(text);
}

function toUint8(bytes) {
  if (!bytes) return null;
  if (bytes instanceof Uint8Array) return bytes;
  if (bytes instanceof ArrayBuffer) return new Uint8Array(bytes);
  if (ArrayBuffer.isView(bytes)) return new Uint8Array(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (Array.isArray(bytes)) return Uint8Array.from(bytes);
  return null;
}

// ---- SHA-1 puro (para nome de textura embedded, 16 primeiros hex) -----------------------------

function rotl32(x, n) {
  return ((x << n) | (x >>> (32 - n))) >>> 0;
}

function sha1Hex(bytes) {
  const len = bytes.length;
  const total = (((len + 9 + 63) >> 6) << 6);
  const data = new Uint8Array(total);
  data.set(bytes);
  data[len] = 0x80;
  const bitLen = len * 8;
  const hi = Math.floor(bitLen / 0x100000000) >>> 0;
  const lo = bitLen >>> 0;
  data[total - 8] = (hi >>> 24) & 255;
  data[total - 7] = (hi >>> 16) & 255;
  data[total - 6] = (hi >>> 8) & 255;
  data[total - 5] = hi & 255;
  data[total - 4] = (lo >>> 24) & 255;
  data[total - 3] = (lo >>> 16) & 255;
  data[total - 2] = (lo >>> 8) & 255;
  data[total - 1] = lo & 255;

  let h0 = 0x67452301;
  let h1 = 0xefcdab89;
  let h2 = 0x98badcfe;
  let h3 = 0x10325476;
  let h4 = 0xc3d2e1f0;
  const w = new Uint32Array(80);
  for (let off = 0; off < total; off += 64) {
    for (let i = 0; i < 16; i++) {
      const j = off + i * 4;
      w[i] = ((data[j] << 24) | (data[j + 1] << 16) | (data[j + 2] << 8) | data[j + 3]) >>> 0;
    }
    for (let i = 16; i < 80; i++) {
      w[i] = rotl32(w[i - 3] ^ w[i - 8] ^ w[i - 14] ^ w[i - 16], 1);
    }
    let a = h0;
    let b = h1;
    let c = h2;
    let d = h3;
    let e = h4;
    for (let i = 0; i < 80; i++) {
      let f;
      let k;
      if (i < 20) {
        f = (b & c) | (~b & d);
        k = 0x5a827999;
      } else if (i < 40) {
        f = b ^ c ^ d;
        k = 0x6ed9eba1;
      } else if (i < 60) {
        f = (b & c) | (b & d) | (c & d);
        k = 0x8f1bbcdc;
      } else {
        f = b ^ c ^ d;
        k = 0xca62c1d6;
      }
      const temp = (rotl32(a, 5) + (f >>> 0) + e + k + w[i]) >>> 0;
      e = d;
      d = c;
      c = rotl32(b, 30);
      b = a;
      a = temp;
    }
    h0 = (h0 + a) >>> 0;
    h1 = (h1 + b) >>> 0;
    h2 = (h2 + c) >>> 0;
    h3 = (h3 + d) >>> 0;
    h4 = (h4 + e) >>> 0;
  }
  const hex = (v) => v.toString(16).padStart(8, '0');
  return hex(h0) + hex(h1) + hex(h2) + hex(h3) + hex(h4);
}

// ---- CRC32 + ZIP stored mínimo (formato 2 do .igz) --------------------------------------------

let crcTable = null;
function crc32(bytes) {
  if (!crcTable) {
    crcTable = new Uint32Array(256);
    for (let n = 0; n < 256; n++) {
      let c = n;
      for (let k = 0; k < 8; k++) c = c & 1 ? (0xedb88320 ^ (c >>> 1)) >>> 0 : c >>> 1;
      crcTable[n] = c >>> 0;
    }
  }
  let c = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) {
    c = (crcTable[(c ^ bytes[i]) & 0xff] ^ (c >>> 8)) >>> 0;
  }
  return (c ^ 0xffffffff) >>> 0;
}

function writeU16(arr, off, v) {
  arr[off] = v & 255;
  arr[off + 1] = (v >>> 8) & 255;
}

function writeU32(arr, off, v) {
  arr[off] = v & 255;
  arr[off + 1] = (v >>> 8) & 255;
  arr[off + 2] = (v >>> 16) & 255;
  arr[off + 3] = (v >>> 24) & 255;
}

function concatChunks(chunks, total) {
  const out = new Uint8Array(total);
  let pos = 0;
  for (const c of chunks) {
    out.set(c, pos);
    pos += c.length;
  }
  return out;
}

// ZIP sem compressão (stored), com data/hora fixas (1980-01-01 00:00:00) para saída byte-idêntica.
function zipStored(entries) {
  const enc = new TextEncoder();
  const prepared = entries.map((e) => {
    const nameBytes = enc.encode(e.name);
    const data = e.data;
    return { name: e.name, nameBytes, data, crc: crc32(data), size: data.length };
  });
  const chunks = [];
  let total = 0;
  const push = (arr) => {
    chunks.push(arr);
    total += arr.length;
  };

  // Local file headers + dados
  const locals = [];
  for (const e of prepared) {
    const off = total;
    const h = new Uint8Array(30 + e.nameBytes.length);
    writeU32(h, 0, 0x04034b50);
    writeU16(h, 4, 20); // version needed
    writeU16(h, 6, 0x0800); // UTF-8
    writeU16(h, 8, 0); // stored
    writeU16(h, 10, 0); // time
    writeU16(h, 12, 0x21); // date 1980-01-01
    writeU32(h, 14, e.crc);
    writeU32(h, 18, e.size);
    writeU32(h, 22, e.size);
    writeU16(h, 26, e.nameBytes.length);
    writeU16(h, 28, 0);
    h.set(e.nameBytes, 30);
    push(h);
    push(e.data);
    locals.push({ ...e, offset: off });
  }

  const centralStart = total;
  for (const e of locals) {
    const h = new Uint8Array(46 + e.nameBytes.length);
    writeU32(h, 0, 0x02014b50);
    writeU16(h, 4, 20); // version made by
    writeU16(h, 6, 20); // version needed
    writeU16(h, 8, 0x0800);
    writeU16(h, 10, 0);
    writeU16(h, 12, 0);
    writeU16(h, 14, 0x21);
    writeU32(h, 16, e.crc);
    writeU32(h, 20, e.size);
    writeU32(h, 24, e.size);
    writeU16(h, 28, e.nameBytes.length);
    writeU16(h, 30, 0);
    writeU16(h, 32, 0);
    writeU16(h, 34, 0);
    writeU16(h, 36, 0);
    writeU32(h, 38, 0);
    writeU32(h, 42, e.offset);
    h.set(e.nameBytes, 46);
    push(h);
  }
  const centralSize = total - centralStart;
  const eocd = new Uint8Array(22);
  writeU32(eocd, 0, 0x06054b50);
  writeU16(eocd, 4, 0);
  writeU16(eocd, 6, 0);
  writeU16(eocd, 8, prepared.length);
  writeU16(eocd, 10, prepared.length);
  writeU32(eocd, 12, centralSize);
  writeU32(eocd, 16, centralStart);
  writeU16(eocd, 20, 0);
  push(eocd);
  return concatChunks(chunks, total);
}

// ---- classificação de elementos / IFC ---------------------------------------------------------

function normalizeIfcClass(raw, fallback = 'IfcBuildingElementProxy') {
  if (typeof raw !== 'string') return fallback;
  const s = raw.trim();
  if (!s) return fallback;
  const upper = s.replace(/[^A-Za-z0-9]/g, '').toUpperCase();
  const known = IFC_BY_UPPER.get(upper);
  if (known) return known;
  if (/^Ifc[A-Z][A-Za-z0-9]*$/.test(s)) return s;
  return fallback;
}

function openingIfcClass(entity, element, project) {
  const k = (element && typeof element.kind === 'string' ? element.kind : '') || entity.kind;
  if (k === 'window') return 'IfcWindow';
  if (k === 'door') return 'IfcDoor';
  const typeId = element && typeof element.typeId === 'string' ? element.typeId : null;
  const types = project && typeof project === 'object' ? project.openingTypes : null;
  const t = typeId && types && typeof types === 'object' ? types[typeId] : null;
  if (t && t.kind === 'window') return 'IfcWindow';
  if (t && t.kind === 'door') return 'IfcDoor';
  if (t && typeof t.kind === 'string') return t.kind.toLowerCase().includes('window') ? 'IfcWindow' : 'IfcDoor';
  const text = `${entity.kind ?? ''} ${entity.name ?? ''} ${element?.name ?? ''} ${element?.kind ?? ''}`.toLowerCase();
  if (text.includes('window') || text.includes('janela')) return 'IfcWindow';
  if (text.includes('door') || text.includes('porta')) return 'IfcDoor';
  return 'IfcDoor';
}

function ifcClassOf(entity, element, project) {
  const kind = typeof entity.kind === 'string' ? entity.kind : '';
  switch (kind) {
    case 'wall':
      return 'IfcWall';
    case 'slab':
    case 'floor':
      return 'IfcSlab';
    case 'ceiling':
      return 'IfcCovering';
    case 'roof':
      return 'IfcRoof';
    case 'door':
    case 'window':
    case 'opening':
    case 'abertura':
      return openingIfcClass(entity, element, project);
    case 'stair':
      return 'IfcStair';
    case 'ramp':
      return 'IfcRamp';
    case 'railing':
    case 'guardaCorpo':
      return 'IfcRailing';
    case 'column':
      return 'IfcColumn';
    case 'beam':
      return 'IfcBeam';
    case 'footing':
      return 'IfcFooting';
    case 'component':
    case 'furniture':
      return 'IfcFurniture';
    case 'generic': {
      const src = element && typeof element.sourceClass === 'string' ? element.sourceClass : entity.sourceClass;
      return normalizeIfcClass(src, 'IfcBuildingElementProxy');
    }
    case 'terrain':
    case 'region':
      return 'IfcGeographicElement';
    case 'mass':
    case 'lot':
    case 'cadDrawing':
    default:
      return 'IfcBuildingElementProxy';
  }
}

function categoryOf(entity) {
  const kind = typeof entity.kind === 'string' ? entity.kind : '';
  if (KIND_CATEGORY[kind]) return KIND_CATEGORY[kind];
  if (kind.toLowerCase().includes('wall')) return 'Paredes';
  if (kind.toLowerCase().includes('slab')) return 'Lajes';
  return 'Outros';
}

// ---- geometria: solda, fusão coplanar, contornos e arestas ------------------------------------

function applyTransform(px, py, pz, m) {
  // Matriz 4x4 column-major.
  return [
    m[0] * px + m[4] * py + m[8] * pz + m[12],
    m[1] * px + m[5] * py + m[9] * pz + m[13],
    m[2] * px + m[6] * py + m[10] * pz + m[14],
  ];
}

function matrixUsable(m) {
  if (!m || typeof m.length !== 'number' || m.length !== 16) return false;
  for (let i = 0; i < 16; i++) if (!isNum(m[i])) return false;
  // Identidade exata (caso comum: malha já em mundo)
  const id = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
  let same = true;
  for (let i = 0; i < 16; i++) if (m[i] !== id[i]) { same = false; break; }
  return !same;
}

function signedArea(loop, pts, n) {
  let sx = 0;
  let sy = 0;
  let sz = 0;
  const m = loop.length;
  for (let i = 0; i < m; i++) {
    const a = pts[loop[i]];
    const b = pts[loop[(i + 1) % m]];
    sx += a[1] * b[2] - a[2] * b[1];
    sy += a[2] * b[0] - a[0] * b[2];
    sz += a[0] * b[1] - a[1] * b[0];
  }
  return 0.5 * (sx * n[0] + sy * n[1] + sz * n[2]);
}

function dot3(a, b) {
  return a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
}

// Recebe um bucket de triângulos coplanares (mesmo estilo) e devolve polígonos: cada componente
// conectado por arestas vira um ou mais polígonos (com furos); um componente problemático recua só
// ele para triângulos, sem estragar os demais planos/regiões.
function mergeBucket(tris, pts, n, planeD) {
  if (tris.length === 0) return [];
  if (tris.length === 1) return [{ outer: tris[0].slice(), holes: [] }];

  const nV = pts.length;
  const useNumeric = nV > 0 && nV <= 90000000;
  const keyOf = useNumeric
    ? (u, v) => (u < v ? u * nV + v : v * nV + u)
    : (u, v) => (u < v ? `${u},${v}` : `${v},${u}`);

  // Arestas do bucket e adjacência por aresta oposta (triângulos que compartilham só um vértice
  // ficam em componentes diferentes — ex.: faixas de parede que se tocam no canto de um vão).
  const edges = new Map();
  const triKeys = [];
  for (let ti = 0; ti < tris.length; ti++) {
    const t = tris[ti];
    const keys = [];
    for (const [u, v] of [[t[0], t[1]], [t[1], t[2]], [t[2], t[0]]]) {
      if (u === v) { keys.push(null); continue; }
      const k = keyOf(u, v);
      let e = edges.get(k);
      if (!e) {
        e = [];
        edges.set(k, e);
      }
      e.push({ ti, u, v });
      keys.push(k);
    }
    triKeys.push(keys);
  }
  const adj = Array.from({ length: tris.length }, () => []);
  for (const e of edges.values()) {
    if (e.length === 2 && e[0].u === e[1].v && e[0].v === e[1].u) {
      adj[e[0].ti].push(e[1].ti);
      adj[e[1].ti].push(e[0].ti);
    }
  }
  const seen = new Array(tris.length).fill(false);
  const outPolygons = [];

  const fallback = (comp) => {
    for (const ti of comp) outPolygons.push({ outer: tris[ti].slice(), holes: [] });
  };

  for (let start = 0; start < tris.length; start++) {
    if (seen[start]) continue;
    const comp = [];
    const stack = [start];
    seen[start] = true;
    while (stack.length > 0) {
      const cur = stack.pop();
      comp.push(cur);
      for (const nx of adj[cur]) {
        if (!seen[nx]) { seen[nx] = true; stack.push(nx); }
      }
    }
    comp.sort((a, b) => a - b);

    // Arestas de fronteira do componente (as internas viram arestas não-dirigidas compartilhadas).
    const boundarySet = new Map();
    let invalid = false;
    for (const ti of comp) {
      const t = tris[ti];
      for (let j = 0; j < 3; j++) {
        const u = t[j];
        const v = t[(j + 1) % 3];
        if (u === v) { invalid = true; break; }
        const k = keyOf(u, v);
        const list = edges.get(k);
        if (!list) { invalid = true; break; }
        if (list.length === 1) {
          const e = list[0];
          let out = boundarySet.get(e.u);
          if (!out) { out = []; boundarySet.set(e.u, out); }
          out.push(e.v);
        } else if (list.length === 2) {
          const [a, b] = list;
          if (!(a.u === b.v && a.v === b.u)) { invalid = true; break; }
          // ambíguo se os dois triângulos do mesmo componente? (não deve ocorrer: seriam adjacentes)
        } else {
          invalid = true; break;
        }
      }
      if (invalid) break;
    }
    if (invalid) { fallback(comp); continue; }
    let outDegreeOk = true;
    for (const out of boundarySet.values()) if (out.length !== 1) { outDegreeOk = false; break; }
    if (!outDegreeOk) { fallback(comp); continue; }

    const nextOf = new Map();
    for (const [u, out] of boundarySet) nextOf.set(u, out[0]);
    const used = new Set();
    const loops = [];
    let loopOk = true;
    for (const [startU] of nextOf) {
      if (used.has(startU)) continue;
      const loop = [];
      let u = startU;
      let guard = 0;
      while (guard++ <= nextOf.size + 1) {
        if (used.has(u)) { loopOk = false; break; }
        used.add(u);
        const v = nextOf.get(u);
        if (v === undefined) { loopOk = false; break; }
        loop.push(u);
        u = v;
        if (u === startU) break;
      }
      if (!loopOk || u !== startU || loop.length < 3) { loopOk = false; break; }
      loops.push(loop);
    }
    if (!loopOk || loops.length === 0 || used.size !== nextOf.size) { fallback(comp); continue; }

    // Planicidade e orientação do componente.
    for (const loop of loops) {
      for (const id of loop) {
        if (Math.abs(dot3(n, pts[id]) - planeD) > 2e-3) { loopOk = false; break; }
      }
      if (!loopOk) break;
    }
    if (!loopOk) { fallback(comp); continue; }
    for (const ti of comp) {
      const t = tris[ti];
      const a = pts[t[0]];
      const b = pts[t[1]];
      const c = pts[t[2]];
      const ab = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
      const ac = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
      const tn = [
        ab[1] * ac[2] - ab[2] * ac[1],
        ab[2] * ac[0] - ab[0] * ac[2],
        ab[0] * ac[1] - ab[1] * ac[0],
      ];
      const len = Math.hypot(tn[0], tn[1], tn[2]);
      if (len <= 1e-14 || (tn[0] * n[0] + tn[1] * n[1] + tn[2] * n[2]) / len < 0.99) { loopOk = false; break; }
    }
    if (!loopOk) { fallback(comp); continue; }

    const areas = loops.map((loop) => signedArea(loop, pts, n));
    const outers = [];
    const holes = [];
    for (let i = 0; i < loops.length; i++) {
      const a = areas[i];
      if (Math.abs(a) <= 1e-10) { loopOk = false; break; }
      if (a > 0) outers.push({ loop: loops[i], area: a, holes: [] });
      else holes.push({ loop: loops[i], area: -a });
    }
    if (!loopOk || outers.length === 0) { fallback(comp); continue; }
    outers.sort((a, b) => a.area - b.area);

    const drop = Math.abs(n[0]) >= Math.abs(n[1]) && Math.abs(n[0]) >= Math.abs(n[2])
      ? 0
      : (Math.abs(n[1]) >= Math.abs(n[2]) ? 1 : 2);
    const proj = (p) => (drop === 0 ? [p[1], p[2]] : drop === 1 ? [p[0], p[2]] : [p[0], p[1]]);
    const pointInLoop2D = (pt, loop) => {
      let inside = false;
      let prev = proj(pts[loop[loop.length - 1]]);
      for (const id of loop) {
        const cur = proj(pts[id]);
        const intersects = ((prev[1] > pt[1]) !== (cur[1] > pt[1]))
          && (pt[0] < ((cur[0] - prev[0]) * (pt[1] - prev[1])) / (cur[1] - prev[1]) + prev[0]);
        if (intersects) inside = !inside;
        prev = cur;
      }
      return inside;
    };
    for (const h of holes) {
      const test = proj(pts[h.loop[0]]);
      let owner = null;
      for (const o of outers) {
        if (o.area <= h.area) continue;
        if (pointInLoop2D(test, o.loop)) { owner = o; break; }
      }
      if (!owner) {
        let cx = 0;
        let cy = 0;
        for (const id of h.loop) {
          const q = proj(pts[id]);
          cx += q[0];
          cy += q[1];
        }
        const c = [cx / h.loop.length, cy / h.loop.length];
        for (const o of outers) {
          if (o.area <= h.area) continue;
          if (pointInLoop2D(c, o.loop)) { owner = o; break; }
        }
      }
      if (!owner) { loopOk = false; break; }
      owner.holes.push(h.loop);
    }
    if (!loopOk) { fallback(comp); continue; }
    for (const o of outers) outPolygons.push({ outer: o.loop, holes: o.holes });
  }
  return outPolygons;
}

// Acha o PRIMEIRO plano criado que aceita o triângulo (normal com cosseno >= 0,99 e os três vértices a até 2 mm). Os
// planos ficam numa grade pela normal: só os vizinhos possíveis são conferidos, com o mesmo resultado da busca completa.
const PLANE_TOL = 2e-3;
const PLANE_COS = 0.99;
const NORMAL_CELL = 0.3;
const NORMAL_REACH = 0.1415; // maior diferença por eixo entre normais unitárias com cosseno >= 0,99

function planeFinder(pts) {
  const all = [];
  const cells = new Map();
  const cellOf = (v) => Math.floor(v / NORMAL_CELL) + 8;
  const keyOf = (x, y, z) => (x * 32 + y) * 32 + z;
  const accepts = (cand, n, a, b, c) => {
    const m = cand.n;
    if (m[0] * n[0] + m[1] * n[1] + m[2] * n[2] < PLANE_COS) return false;
    const d = cand.d;
    return Math.abs(m[0] * a[0] + m[1] * a[1] + m[2] * a[2] - d) <= PLANE_TOL
      && Math.abs(m[0] * b[0] + m[1] * b[1] + m[2] * b[2] - d) <= PLANE_TOL
      && Math.abs(m[0] * c[0] + m[1] * c[1] + m[2] * c[2] - d) <= PLANE_TOL;
  };
  return {
    add(plane) {
      const key = keyOf(cellOf(plane.n[0]), cellOf(plane.n[1]), cellOf(plane.n[2]));
      const list = cells.get(key);
      if (list) list.push(all.length);
      else cells.set(key, [all.length]);
      all.push(plane);
    },
    first(tri) {
      const n = tri.n;
      const a = pts[tri.ids[0]];
      const b = pts[tri.ids[1]];
      const c = pts[tri.ids[2]];
      if (all.length <= 24) {
        for (const cand of all) if (accepts(cand, n, a, b, c)) return cand;
        return null;
      }
      let best = all.length;
      const x1 = cellOf(n[0] + NORMAL_REACH);
      const y1 = cellOf(n[1] + NORMAL_REACH);
      const z1 = cellOf(n[2] + NORMAL_REACH);
      for (let x = cellOf(n[0] - NORMAL_REACH); x <= x1; x++) {
        for (let y = cellOf(n[1] - NORMAL_REACH); y <= y1; y++) {
          for (let z = cellOf(n[2] - NORMAL_REACH); z <= z1; z++) {
            const list = cells.get(keyOf(x, y, z));
            if (!list) continue;
            for (const i of list) {
              if (i >= best) break;
              if (accepts(all[i], n, a, b, c)) { best = i; break; }
            }
          }
        }
      }
      return best < all.length ? all[best] : null;
    },
  };
}

function buildEntityGeometry(entity, element, resolvedStyles) {
  const mesh = entity.mesh;
  if (!mesh || typeof mesh !== 'object') return null;
  const positions = mesh.positions;
  const indices = mesh.indices;
  if (!positions || typeof positions.length !== 'number' || !indices || typeof indices.length !== 'number') return null;
  if (positions.length < 3 || indices.length < 3) return null;

  const transform = matrixUsable(entity.transform) ? entity.transform : null;
  const weld = new Map();
  const pts = []; // coordenadas quantizadas [x,y,z]
  const weldPoint = (x, y, z) => {
    const qx = Math.round(x * COORD_QUANT);
    const qy = Math.round(y * COORD_QUANT);
    const qz = Math.round(z * COORD_QUANT);
    if (!Number.isFinite(qx) || !Number.isFinite(qy) || !Number.isFinite(qz)) return -1;
    const key = `${qx},${qy},${qz}`;
    let id = weld.get(key);
    if (id === undefined) {
      id = pts.length;
      weld.set(key, id);
      pts.push([qx / COORD_QUANT, qy / COORD_QUANT, qz / COORD_QUANT]);
    }
    return id;
  };

  const VCOUNT = Math.floor(positions.length / 3);
  let hasNonFinite = false;
  const getPoint = (vi) => {
    if (!Number.isInteger(vi) || vi < 0 || vi >= VCOUNT) return null;
    const base = vi * 3;
    const x = positions[base];
    const y = positions[base + 1];
    const z = positions[base + 2];
    if (!isNum(x) || !isNum(y) || !isNum(z)) {
      hasNonFinite = true;
      return null;
    }
    if (transform) {
      const t = applyTransform(x, y, z, transform);
      if (!isNum(t[0]) || !isNum(t[1]) || !isNum(t[2])) {
        hasNonFinite = true;
        return null;
      }
      const id = weldPoint(t[0], t[1], t[2]);
      if (id < 0) hasNonFinite = true;
      return id < 0 ? null : id;
    }
    const id = weldPoint(x, y, z);
    if (id < 0) hasNonFinite = true;
    return id < 0 ? null : id;
  };

  // Estilo padrão do elemento quando não há material resolvido (ex.: Generic.color).
  const fallbackColor = parseColorHex(
    element && typeof element.color === 'string' ? element.color : entity.color,
    DEFAULT_COLOR,
  );
  const rawOpacity = element && isNum(element.opacity) ? element.opacity : entity.opacity;
  const fallbackStyle = { color: fallbackColor, mat: null, texture: null };
  if (isNum(rawOpacity) && rawOpacity < 1) fallbackStyle.opacity = clamp01(rawOpacity);

  const styleForKey = (materialId) => {
    if (typeof materialId === 'string' && materialId && resolvedStyles.has(materialId)) {
      return { key: `m:${materialId}`, style: resolvedStyles.get(materialId) };
    }
    return { key: 'e:fallback', style: fallbackStyle };
  };

  // Faixas de índice por material (grupos da malha ou a malha inteira).
  const defaultMaterialId = Array.isArray(entity.materialIds) && typeof entity.materialIds[0] === 'string'
    ? entity.materialIds[0]
    : null;
  const ranges = [];
  const groups = Array.isArray(mesh.groups) ? mesh.groups : [];
  if (groups.length > 0) {
    for (const g of groups) {
      if (!g || typeof g !== 'object') continue;
      let start = Number.isInteger(g.start) && g.start >= 0 ? g.start : 0;
      let count = Number.isInteger(g.count) && g.count > 0 ? g.count : 0;
      if (start >= indices.length) continue;
      if (start + count > indices.length) count = indices.length - start;
      count -= count % 3;
      if (count <= 0) continue;
      const materialId = typeof g.materialId === 'string' && g.materialId ? g.materialId : defaultMaterialId;
      ranges.push({ start, count, materialId });
    }
  }
  if (ranges.length === 0) {
    const count = indices.length - (indices.length % 3);
    if (count >= 3) ranges.push({ start: 0, count, materialId: defaultMaterialId });
  }

  // Triângulos agrupados por estilo; depois por plano (semente = maior triângulo, tolerância de
  // coplanaridade de 2 mm) para que faces de paredes longas com vértices em float32 se fundam.
  const styleTris = new Map(); // styleKey -> { styleKey, style, tris: [{ ids, n, area }] }
  let triangleTotal = 0;
  for (const range of ranges) {
    const { key: styleKey, style } = styleForKey(range.materialId);
    let st = styleTris.get(styleKey);
    if (!st) {
      st = { styleKey, style, tris: [] };
      styleTris.set(styleKey, st);
    }
    for (let i = range.start; i + 2 < range.start + range.count; i += 3) {
      const ia = indices[i];
      const ib = indices[i + 1];
      const ic = indices[i + 2];
      const a = getPoint(ia);
      const b = getPoint(ib);
      const c = getPoint(ic);
      if (a === null || b === null || c === null) continue;
      if (a === b || b === c || c === a) continue;
      const pa = pts[a];
      const pb = pts[b];
      const pc = pts[c];
      const ab = [pb[0] - pa[0], pb[1] - pa[1], pb[2] - pa[2]];
      const ac = [pc[0] - pa[0], pc[1] - pa[1], pc[2] - pa[2]];
      const nx = ab[1] * ac[2] - ab[2] * ac[1];
      const ny = ab[2] * ac[0] - ab[0] * ac[2];
      const nz = ab[0] * ac[1] - ab[1] * ac[0];
      const len = Math.hypot(nx, ny, nz);
      if (!isNum(len) || len <= 1e-10) continue;
      const n = [nx / len, ny / len, nz / len];
      if (!isNum(n[0]) || !isNum(n[1]) || !isNum(n[2])) continue;
      st.tris.push({ ids: [a, b, c], n, area: len * 0.5 });
      triangleTotal++;
    }
  }
  const buckets = [];
  for (const st of styleTris.values()) {
    st.tris.sort((x, y) => y.area - x.area);
    const find = planeFinder(pts);
    for (const tri of st.tris) {
      let placed = find.first(tri);
      if (!placed) {
        placed = { n: tri.n, d: dot3(tri.n, pts[tri.ids[0]]), styleKey: st.styleKey, style: st.style, tris: [] };
        find.add(placed);
        buckets.push(placed);
      }
      placed.tris.push(tri.ids);
    }
  }
  if (hasNonFinite) return null;
  if (triangleTotal === 0) return null;

  // Converte buckets em faces + arestas.
  const faces = [];
  const edgeByKey = new Map(); // chave -> { edge, n, styleKey, uses, smooth }
  const nV = pts.length;
  const useNumericEdge = nV > 0 && nV <= 90000000;
  const addEdge = (u, v, bucket) => {
    if (u === v) return;
    const lo = u < v ? u : v;
    const hi = u < v ? v : u;
    const key = useNumericEdge ? lo * nV + hi : `${lo},${hi}`;
    const seen = edgeByKey.get(key);
    if (seen) {
      seen.uses++;
      seen.smooth = seen.styleKey === bucket.styleKey && dot3(seen.n, bucket.n) >= SOFT_COS;
      return;
    }
    edgeByKey.set(key, { edge: { a: pts[lo].slice(), b: pts[hi].slice() }, n: bucket.n, styleKey: bucket.styleKey, uses: 1, smooth: false });
  };

  for (const bucket of buckets) {
      const polygons = mergeBucket(bucket.tris, pts, bucket.n, bucket.d);
      const facePolys = [];
      if (polygons && polygons.length > 0) {
        for (const poly of polygons) facePolys.push(poly);
      } else {
        for (const t of bucket.tris) facePolys.push({ outer: [t[0], t[1], t[2]], holes: [] });
      }
      for (const poly of facePolys) {
        const style = bucket.style;
        // Arestas (contorno externo + furos) antes de converter em coordenadas.
        addEdge(poly.outer[0], poly.outer[poly.outer.length - 1], bucket);
        for (let i = 0; i + 1 < poly.outer.length; i++) addEdge(poly.outer[i], poly.outer[i + 1], bucket);
        for (const hole of poly.holes) {
          addEdge(hole[0], hole[hole.length - 1], bucket);
          for (let i = 0; i + 1 < hole.length; i++) addEdge(hole[i], hole[i + 1], bucket);
        }
        const face = {
          vertices: poly.outer.map((id) => pts[id].slice()),
        };
        if (poly.holes.length > 0) {
          face.holes = poly.holes.map((loop) => loop.map((id) => pts[id].slice()));
        }
        face.color = style.color.slice();
        if (style.mat) face.mat = style.mat;
        if (style.texture) {
          face.texture = { embed: style.texture.embed, sw: style.texture.sw, sh: style.texture.sh };
        }
        if (style.opacity !== undefined) face.opacity = style.opacity;
        faces.push({ face, poly });
      }
  }

  if (faces.length === 0) return null;
  // Só é contínua a aresta com exatamente duas faces do mesmo material e ângulo pequeno; quina real continua com linha.
  const edges = [];
  for (const { edge, uses, smooth } of edgeByKey.values()) {
    if (uses === 2 && smooth) edge.soft = true;
    edges.push(edge);
  }
  return { faces, edges, pts };
}

// ---- texturas ---------------------------------------------------------------------------------

async function readTexture(ctx, textureId) {
  try {
    const port = ctx && ctx.scene;
    if (!port || typeof port.texture !== 'function') return null;
    const res = await port.texture(textureId);
    if (!res || typeof res !== 'object') return null;
    const bytes = toUint8(res.bytes);
    if (!bytes || bytes.length === 0) return null;
    return { mime: typeof res.mime === 'string' ? res.mime : 'image/png', bytes };
  } catch {
    return null;
  }
}

function extForMime(mime) {
  const m = String(mime || '').toLowerCase().split(';')[0].trim();
  if (m === 'image/png') return 'png';
  if (m === 'image/jpeg' || m === 'image/jpg') return 'jpg';
  if (m === 'image/webp') return 'webp';
  if (m === 'image/gif') return 'gif';
  if (m === 'image/bmp') return 'bmp';
  if (m === 'image/tiff') return 'tif';
  return 'png';
}

// ---- georreferência (opcional; o Hestia não guarda lat/lon nativos) ----------------------------

function georefFromProject(project) {
  if (!project || typeof project !== 'object') return null;
  const g = project.georef;
  if (!g || typeof g !== 'object') return null;
  const src = g.datum && typeof g.datum === 'object' ? g.datum : g;
  const latRaw = src.lat !== undefined ? src.lat : src.latitude;
  const lonRaw = src.lon !== undefined ? src.lon : src.longitude;
  const lat = typeof latRaw === 'string' ? Number(latRaw) : latRaw;
  const lon = typeof lonRaw === 'string' ? Number(lonRaw) : lonRaw;
  if (!isNum(lat) || !isNum(lon) || lat < -90 || lat > 90 || lon < -180 || lon > 180) return null;
  const datum = { lat, lon };
  const altRaw = src.alt !== undefined ? src.alt : src.altitude;
  const alt = typeof altRaw === 'string' ? Number(altRaw) : altRaw;
  if (isNum(alt)) datum.alt = alt;
  const northRaw = src.north !== undefined ? src.north : src.northDeg;
  const north = typeof northRaw === 'string' ? Number(northRaw) : northRaw;
  if (isNum(north) && north !== 0) datum.north = north;
  return { datum };
}

// ---- exportador -------------------------------------------------------------------------------

/**
 * Gera os bytes do `.igz` só com dados (sem janela nem arquivo): `{ project, scene }`.
 * @param {any} ctx
 * @param {{ project?: any, scene?: any, fileName?: string }} [input]
 * @returns {Promise<Uint8Array>}
 */
export async function exportarIgz(ctx, input = {}) {
  return (await gerarIgz(ctx, input)).bytes;
}

/**
 * Núcleo da exportação. `passo(fração, etapa)` é chamado com frequência: informa o andamento, devolve a vez ao Worker e
 * lança se o usuário cancelou. `aceita(entity, element)` filtra; `texturas: false` leva só as cores.
 */
async function gerarIgz(ctx, input = {}, { passo = async () => {}, aceita = () => true, texturas = true } = {}) {
  const project = input && input.project && typeof input.project === 'object' ? input.project : {};
  const scene = input && input.scene && typeof input.scene === 'object' ? input.scene : {};

  const levels = Array.isArray(project.levels) ? project.levels.filter((l) => l && typeof l === 'object') : [];
  const levelNameById = new Map();
  for (const l of levels) {
    if (typeof l.id === 'string') {
      const nm = typeof l.name === 'string' && l.name.trim() ? l.name.trim() : l.id;
      levelNameById.set(l.id, nm);
    }
  }
  const elements = project.elements && typeof project.elements === 'object' ? project.elements : {};
  const sceneMaterials = Array.isArray(scene.materials) ? scene.materials.filter((m) => m && typeof m === 'object') : [];
  const sceneTextures = Array.isArray(scene.textures) ? scene.textures.filter((t) => t && typeof t === 'object') : [];
  const textureMetaById = new Map();
  for (const t of sceneTextures) {
    if (typeof t.id === 'string') textureMetaById.set(t.id, t);
  }
  const materialById = new Map();
  for (const m of sceneMaterials) {
    if (typeof m.id === 'string') materialById.set(m.id, m);
  }

  const entitiesRaw = Array.isArray(scene.entities) ? scene.entities : [];
  const entities = entitiesRaw
    .filter((e) => e && typeof e === 'object' && aceita(e, elements[e.id]))
    .slice()
    .sort((a, b) => {
      const ai = String(a.id ?? '');
      const bi = String(b.id ?? '');
      return ai < bi ? -1 : ai > bi ? 1 : 0;
    });

  // Materiais usados pela cena (para resolver texturas apenas do que interessa).
  const usedMaterialIds = new Set();
  for (const entity of entities) {
    const mesh = entity.mesh;
    if (!mesh) continue;
    if (Array.isArray(mesh.groups)) {
      for (const g of mesh.groups) {
        if (g && typeof g.materialId === 'string' && g.materialId) usedMaterialIds.add(g.materialId);
      }
    }
    if (Array.isArray(entity.materialIds)) {
      for (const id of entity.materialIds) if (typeof id === 'string' && id) usedMaterialIds.add(id);
    }
  }

  const embeddedTextures = new Map(); // member -> Uint8Array
  const resolvedStyles = new Map(); // materialId -> style
  const materialsOut = [];
  const recipeByName = new Map(); // nome final -> assinatura
  const styleBySignature = new Map(); // nome + assinatura -> style
  const usedIds = [...usedMaterialIds].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));

  for (const id of usedIds) {
    const m = materialById.get(id);
    if (!m) continue;
    const color = parseColorHex(m.color, DEFAULT_COLOR);
    const opacityVal = isNum(m.opacity) ? clamp01(m.opacity) : 1;
    const colorTex = Array.isArray(m.textures)
      ? m.textures.find((t) => t && t.slot === 'color' && typeof t.textureId === 'string')
      : null;
    const scale = m.textureMapping && isNum(m.textureMapping.scaleMeters) && m.textureMapping.scaleMeters > 0
      ? m.textureMapping.scaleMeters
      : 1;
    const signature = `${color.join(',')}|${opacityVal < 1 ? opacityVal : 1}|${colorTex ? colorTex.textureId : ''}|${scale}`;
    const baseName = typeof m.name === 'string' && m.name.trim() ? m.name.trim() : id;
    // O nome entra na chave: materiais diferentes de mesma cor não podem virar um só (o nome aparece no levantamento).
    const styleKey = `${baseName}|${signature}`;
    const existingStyle = styleBySignature.get(styleKey);
    if (existingStyle) {
      resolvedStyles.set(id, existingStyle);
      continue;
    }

    let name = baseName;
    let suffix = 2;
    while (recipeByName.has(name) && recipeByName.get(name) !== signature) {
      name = `${baseName} (${suffix++})`;
    }
    recipeByName.set(name, signature);

    const style = { color, mat: name, texture: null };
    if (opacityVal < 1) style.opacity = opacityVal;

    if (colorTex && texturas) {
      await passo(0.05, 'texturas');
      const texMeta = textureMetaById.get(colorTex.textureId);
      const texData = await readTexture(ctx, colorTex.textureId);
      if (texData) {
        const buf = texData.bytes;
        const sha = sha1Hex(buf).slice(0, 16);
        const ext = extForMime(texData.mime || texMeta?.mime || 'image/png');
        const safe = sanitizeName(name, 'textura');
        const member = `textures/${sha}-${safe}.${ext}`;
        const prev = embeddedTextures.get(member);
        if (!prev) embeddedTextures.set(member, buf);
        style.texture = { embed: member, sw: scale, sh: scale };
      }
    }
    styleBySignature.set(styleKey, style);
    resolvedStyles.set(id, style);

    const entry = { name, color: color.slice() };
    if (style.opacity !== undefined) entry.opacity = style.opacity;
    if (style.texture) entry.texture = { embed: style.texture.embed, sw: style.texture.sw, sh: style.texture.sh };
    materialsOut.push(entry);
  }

  // Processa cada entidade (geometria + metadados).
  const processed = [];
  let ifcSeq = 0;
  let feitas = 0;
  for (const entity of entities) {
    await passo(0.1 + 0.6 * (feitas++ / entities.length), 'geometria');
    if (!entity.mesh) continue;
    if (entity.kind === 'room') continue;
    const element = typeof entity.id === 'string' && elements[entity.id] && typeof elements[entity.id] === 'object'
      ? elements[entity.id]
      : null;
    const levelId = (typeof entity.levelId === 'string' && entity.levelId)
      || (element && typeof element.levelId === 'string' && element.levelId)
      || null;
    const levelName = levelId ? (levelNameById.get(levelId) ?? levelId) : null;
    const category = categoryOf(element && typeof element.kind === 'string' ? element : entity);
    const layerName = levelName ?? category;
    const elementName = (element && typeof element.name === 'string' && element.name.trim())
      || (typeof entity.name === 'string' && entity.name.trim())
      || (element && typeof element.mark === 'string' && element.mark.trim())
      || (typeof entity.id === 'string' && entity.id)
      || 'Elemento';
    const geom = buildEntityGeometry(entity, element, resolvedStyles);
    if (!geom || geom.faces.length === 0) continue;
    const ifcClass = ifcClassOf(entity, element, project);
    const uid = hash16(entity.id);
    const ifcId = ++ifcSeq;
    const ifcTag = { class: ifcClass, name: elementName, id: ifcId, uid };
    processed.push({
      entity,
      element,
      levelId,
      levelName,
      category,
      layerName,
      elementName,
      uid,
      ifcTag,
      geom,
    });
  }

  // Grupos: UM grupo clássico por elemento, todos na raiz. O IngeTrazo trata grupos aninhados como
  // caixas: clicar seleciona o contêiner inteiro e seria preciso explodir nível → categoria → elemento
  // antes de editar. A organização por nível fica nas camadas (`layer`), a categoria/kind em `ext.hestia`
  // (e no nome/classe IFC do grupo), então cada elemento já abre selecionável e editável (double-click/Explode).
  const usedLayers = new Set();
  const noteLayer = (name) => {
    if (name && name !== DEFAULT_LAYER) usedLayers.add(name);
  };

  const levelOrder = new Map();
  for (let i = 0; i < levels.length; i++) {
    const id = typeof levels[i].id === 'string' ? levels[i].id : null;
    if (id && !levelOrder.has(id)) levelOrder.set(id, i);
  }
  const sortKey = (p) => {
    const li = p.levelId && levelOrder.has(p.levelId) ? levelOrder.get(p.levelId) : 1e9;
    const ci = CATEGORY_RANK.has(p.category) ? CATEGORY_RANK.get(p.category) : 999;
    return [li, ci, String(p.elementName), String(p.uid)];
  };
  const sortedProcessed = processed.slice().sort((a, b) => {
    const ka = sortKey(a);
    const kb = sortKey(b);
    for (let i = 0; i < ka.length; i++) {
      if (ka[i] < kb[i]) return -1;
      if (ka[i] > kb[i]) return 1;
    }
    return 0;
  });

  const sceneGroups = [];
  for (const p of sortedProcessed) {
    noteLayer(p.layerName);
    for (const { face } of p.geom.faces) {
      face.layer = p.layerName;
      face.ifc = { ...p.ifcTag };
    }
    const extInfo = {
      id: typeof p.entity.id === 'string' ? p.entity.id : null,
      kind: typeof p.entity.kind === 'string' ? p.entity.kind : null,
      category: p.category,
      levelId: p.levelId,
      levelName: p.levelName,
    };
    sceneGroups.push({
      name: p.elementName,
      layer: p.layerName,
      uid: p.uid,
      ifc: { ...p.ifcTag },
      component: false,
      ext: { hestia: extInfo },
      edges: p.geom.edges,
      faces: p.geom.faces.map((x) => x.face),
    });
  }

  const layers = [{ name: DEFAULT_LAYER }];
  for (const name of usedLayers) layers.push({ name });

  const projectKey = (typeof scene.projectId === 'string' && scene.projectId)
    || (typeof project.id === 'string' && project.id)
    || (typeof project.name === 'string' && project.name)
    || 'hestia';
  const georef = georefFromProject(project);
  const hasTextures = embeddedTextures.size > 0;

  const sceneOut = {
    ifc_namespace: ifcNamespaceFor(projectKey),
  };
  if (georef) sceneOut.georef = georef;
  sceneOut.layers = layers;
  sceneOut.materials = materialsOut;
  sceneOut.groups = sceneGroups;

  const document = {
    igz_format: hasTextures ? 2 : 1,
    app_version: '0.6.6',
    scene: sceneOut,
  };
  const info = { elementos: sceneGroups.length, camadas: layers.length - 1, texturas: embeddedTextures.size };
  const docBytes = await documentoEmBytes(document, passo);
  if (!hasTextures) return { bytes: docBytes, ...info };

  const zipEntries = [{ name: 'document.json', data: docBytes }];
  const textureMembers = [...embeddedTextures.keys()].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
  for (const member of textureMembers) {
    zipEntries.push({ name: member, data: embeddedTextures.get(member) });
  }
  return { bytes: zipStored(zipEntries), ...info };
}

/** O mesmo texto de `JSON.stringify(document)`, montado grupo a grupo para não prender o Worker. */
async function documentoEmBytes(document, passo) {
  const { groups, ...resto } = document.scene;
  const cabeca = JSON.stringify({ ...document, scene: resto });
  const partes = [encodeUtf8(`${cabeca.slice(0, -2)},"groups":[`)];
  let total = partes[0].length;
  for (let i = 0; i < groups.length; i++) {
    await passo(0.7 + 0.15 * (i / groups.length), 'arquivo');
    const p = encodeUtf8((i > 0 ? ',' : '') + JSON.stringify(groups[i]));
    partes.push(p);
    total += p.length;
  }
  const fim = encodeUtf8(']}}');
  partes.push(fim);
  return concatChunks(partes, total + fim.length);
}

// ---- janela de exportação ---------------------------------------------------------------------

const TITULO = { pt: 'Exportar para IngeTrazo', en: 'Export to IngeTrazo' };
const ETAPAS = {
  cena: 'Lendo o modelo 3D / Reading the 3D model',
  texturas: 'Texturas / Textures',
  geometria: 'Geometria / Geometry',
  arquivo: 'Montando o arquivo / Building the file',
  gravar: 'Gravando / Writing',
};
const ESPERA_MS = 20000; // o Hestia encerra uma chamada em 30 s; depois disto a tarefa segue sozinha na barra de estado
const BLOCO = 2 * 1024 * 1024;
const PAUSA_MS = 40;

let emAndamento = false;

const aviso = (pt, en) => ({ title: TITULO, message: { pt, en } });
const textoDoErro = (e) => (e instanceof Error ? e.message : String(e));

function nomeDoArquivo(projeto) {
  // eslint-disable-next-line no-control-regex -- caracteres de controle e reservados não entram em nome de arquivo
  const limpo = String(projeto?.name ?? '').replace(/[\u0000-\u001f<>:"/\\|?*]+/g, ' ').replace(/\s+/g, ' ').trim().replace(/\.+$/, '');
  return `${limpo.slice(0, 80).trim() || 'projeto'}.igz`;
}

const simplifica = (t) => String(t).normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim().toLowerCase();

/** Pavimentos pedidos por nome, separados por vírgula ou ponto e vírgula; vazio = todos (`null`). */
function pavimentosPedidos(texto, niveis) {
  const pedidos = String(texto ?? '').split(/[,;]/).map((t) => t.trim()).filter(Boolean);
  if (pedidos.length === 0) return { ids: null, faltam: [] };
  const ids = new Set();
  const faltam = [];
  for (const p of pedidos) {
    const achados = niveis.filter((l) => simplifica(l.name) === simplifica(p));
    if (achados.length === 0) faltam.push(p);
    for (const l of achados) ids.add(l.id);
  }
  return { ids, faltam };
}

/** Filtro das opções da janela. Porta e janela seguem o pavimento da parede onde estão. */
function filtroDe(project, ids, valores) {
  const elements = project.elements ?? {};
  return (entity, element) => {
    const kind = entity.kind;
    if (kind === 'terrain' || kind === 'terrainRegion' || kind === 'region') return valores.terreno !== false;
    if ((kind === 'component' || kind === 'furniture') && valores.componentes === false) return false;
    if (!ids) return true;
    return ids.has(entity.levelId || element?.levelId || elements[element?.hostId]?.levelId);
  };
}

/** Gera e grava o arquivo já escolhido pelo usuário. Erro ou cancelamento descarta a gravação. */
async function gerarEGravar(ctx, { id, project, valores, ids }, signal, progress) {
  let ultima = Date.now();
  const passo = async (fracao, etapa, ja = false) => {
    if (signal.aborted) throw new Error('cancelado');
    if (!ja && Date.now() - ultima < PAUSA_MS) return;
    progress(fracao, ETAPAS[etapa]);
    await new Promise((r) => setTimeout(r, 0));
    ultima = Date.now();
    if (signal.aborted) throw new Error('cancelado');
  };
  try {
    await passo(0.01, 'cena', true);
    const scene = await ctx.scene.read();
    const r = await gerarIgz(ctx, { project, scene }, { passo, aceita: filtroDe(project, ids, valores), texturas: valores.texturas !== false });
    if (r.elementos === 0) throw new Error('vazio');
    for (let i = 0; i < r.bytes.length; i += BLOCO) {
      await passo(0.85 + 0.15 * (i / r.bytes.length), 'gravar', true);
      await ctx.fs.saveChunk(id, r.bytes.slice(i, i + BLOCO));
    }
    await passo(0.99, 'gravar', true);
    const { name } = await ctx.fs.saveEnd(id);
    return { name, tamanho: r.bytes.length, elementos: r.elementos, camadas: r.camadas };
  } catch (e) {
    await ctx.fs.saveAbort(id).catch(() => undefined);
    throw e;
  }
}

function avisoFinal(r) {
  const mb = (r.tamanho / 1e6).toFixed(1);
  return aviso(
    `Arquivo salvo: ${r.name}\n${r.elementos} elementos, ${r.camadas} camadas, ${mb.replace('.', ',')} MB.\n\n`
      + 'Está na pasta que você escolheu (no navegador, na pasta de downloads).\nVegetação não é exportada.',
    `File saved: ${r.name}\n${r.elementos} elements, ${r.camadas} layers, ${mb} MB.\n\n`
      + 'It is in the folder you chose (in the browser, in the downloads folder).\nVegetation is not exported.',
  );
}

function avisoDeErro(e) {
  const msg = textoDoErro(e);
  if (msg === 'cancelado') return aviso('Exportação cancelada. Nenhum arquivo foi salvo.', 'Export cancelled. No file was saved.');
  if (msg === 'vazio') {
    return aviso('Não há nada para exportar com estas opções. Nenhum arquivo foi salvo.', 'There is nothing to export with these options. No file was saved.');
  }
  return aviso(`A exportação falhou e nenhum arquivo foi salvo.\n\nDetalhe: ${msg}`, `The export failed and no file was saved.\n\nDetail: ${msg}`);
}

/** Botão "Exportar" da janela: escolhe o destino, exporta em segundo plano com andamento e avisa no fim. */
export async function exportarPelaJanela(ctx, valores = {}) {
  if (!ctx.model || !ctx.scene || !ctx.fs || !ctx.jobs) {
    return aviso(
      'Faltam permissões. Em Gerenciar suplementos, permita ler o modelo, ler a cena 3D, gravar arquivos e rodar tarefas.',
      'Permissions are missing. In Manage add-ins, allow reading the model, reading the 3D scene, writing files and running tasks.',
    );
  }
  if (emAndamento) {
    return aviso('Já há uma exportação em andamento. Acompanhe na barra de estado.', 'An export is already running. Follow it in the status bar.');
  }
  emAndamento = true;
  let solto = false;
  try {
    const project = await ctx.model.read();
    const niveis = (Array.isArray(project.levels) ? project.levels : []).filter((l) => l && typeof l.name === 'string');
    const { ids, faltam } = pavimentosPedidos(valores.pavimentos, niveis);
    if (faltam.length > 0) {
      const lista = niveis.map((l) => l.name).join(', ');
      return aviso(
        `Pavimento não encontrado: ${faltam.join(', ')}.\nPavimentos deste projeto: ${lista}.`,
        `Level not found: ${faltam.join(', ')}.\nLevels in this project: ${lista}.`,
      );
    }
    const destino = await ctx.fs.saveBegin({ name: nomeDoArquivo(project), mime: 'application/octet-stream' });
    if (!destino) return avisoDeErro(new Error('cancelado'));

    let job;
    try {
      job = await ctx.jobs.run({
        name: 'IngeTrazo (.igz)',
        run: (signal, progress) => gerarEGravar(ctx, { id: destino.id, project, valores, ids }, signal, progress),
      });
    } catch (e) {
      await ctx.fs.saveAbort(destino.id).catch(() => undefined);
      throw e;
    }
    const fim = job.done.then(avisoFinal, avisoDeErro);
    let relogio;
    const demorou = new Promise((r) => { relogio = setTimeout(() => r(null), ESPERA_MS); });
    const pronto = await Promise.race([fim, demorou]);
    clearTimeout(relogio);
    if (pronto) return pronto;
    solto = true;
    void fim.then((r) => { emAndamento = false; ctx.log?.info(r.message.pt); });
    return aviso(
      'O projeto é grande e a exportação continua em segundo plano.\nAcompanhe ou cancele na barra de estado: ao chegar a 100 %, o arquivo está na pasta que você escolheu.',
      'This is a large project and the export goes on in the background.\nFollow or cancel it in the status bar: at 100% the file is in the folder you chose.',
    );
  } catch (e) {
    return avisoDeErro(e);
  } finally {
    if (!solto) emAndamento = false;
  }
}
