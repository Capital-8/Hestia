// Manifesto `HSC1` e `sceneHash` (SHA-256) em JS — porte fiel de
// crates/render/render-core/src/hash.rs (`scene_manifest`/`scene_hash`), gramática normativa em
// docs/render/CONTRATO-CENA.md §5.3. O render-core é o oráculo: os valores gravados pelo gerador
// foram conferidos contra `scene_hash()` do crate (ver CHANGELOG).
//
// Regras: textos escapados (`\\`, `\n`, `\r`, `\t`, `\,`, `\uXXXX` para C0/DEL); floats em
// `f32::to_bits()` com 8 hex minúsculos; entidades/materiais/texturas/luzes ordenados por id em
// bytes UTF-8; sem newline final extra. `revision`, `projectId`, `projectName`, `camera`,
// `overrides` e settings não entram no hash (§5.3).
import { createHash } from 'node:crypto';

const f32View = new DataView(new ArrayBuffer(4));
const f32Hex = (x) => {
  f32View.setFloat32(0, x, true);
  return f32View.getUint32(0, true).toString(16).padStart(8, '0');
};

/** Escapa um campo textual do manifesto (mesmo escape do `write_field` do render-core). */
function campo(value) {
  let out = '';
  for (const ch of String(value)) {
    const code = ch.codePointAt(0);
    if (ch === '\\') out += '\\\\';
    else if (ch === '\n') out += '\\n';
    else if (ch === '\r') out += '\\r';
    else if (ch === '\t') out += '\\t';
    else if (ch === ',') out += '\\,';
    else if (code < 0x20 || code === 0x7f) out += `\\u${code.toString(16).padStart(4, '0')}`;
    else out += ch;
  }
  return out;
}

const porId = (a, b) => Buffer.compare(Buffer.from(a.id, 'utf8'), Buffer.from(b.id, 'utf8'));
const canonical16 = (m) => m.map(f32Hex).join(',');

function canonicalMaterial(m) {
  const texturas = (m.textures ?? [])
    .map((t) => `${t.slot}:${campo(t.textureId)}`)
    .sort();
  const map = m.textureMapping ?? { scaleMeters: 1, rotationDeg: 0, offsetMeters: [0, 0], repeat: true };
  return [
    campo(m.id),
    campo(m.color),
    f32Hex(m.gloss),
    f32Hex(m.opacity),
    f32Hex(m.metalness ?? 0),
    m.alphaMode ?? 'opaque',
    m.doubleSided ? '1' : '0',
    f32Hex(m.normalScale ?? 1),
    texturas.join(','),
    `${f32Hex(map.scaleMeters)}:${f32Hex(map.rotationDeg)}:${f32Hex(map.offsetMeters[0])}:${f32Hex(map.offsetMeters[1])}:${map.repeat ? '1' : '0'}`,
  ].map((linha) => `${linha}\n`).join('');
}

function canonicalTerrain(terrain = {}) {
  const fallback = terrain.planeFallback ?? {};
  return [
    `${campo(terrain.entityId ?? 'null')}\n`,
    `${campo(terrain.meshHash ?? 'null')}\n`,
    `${campo(fallback.color ?? '')}\n`,
    `${f32Hex(fallback.roughness ?? 0)}\n`,
  ].join('');
}

/** Manifesto textual `HSC1` do snapshot (string UTF-8, sem newline extra no fim). */
export function sceneManifest(snapshot) {
  const partes = ['HSC1\n'];
  for (const e of [...(snapshot.entities ?? [])].sort(porId)) {
    const materiais = (e.materialIds ?? []).map(campo).sort();
    partes.push(
      `${campo(e.id)}\n${campo(e.kind)}\n${campo(e.levelId ?? '')}\n${canonical16(e.transform)}\n`
      + `${e.visible ? '1' : '0'}\n${campo(e.mesh?.hash ?? 'null')}\n${materiais.join(',')}\n`,
    );
  }
  for (const m of [...(snapshot.materials ?? [])].sort(porId)) partes.push(canonicalMaterial(m));
  for (const t of [...(snapshot.textures ?? [])].sort(porId)) {
    partes.push(`${campo(t.id)}\n${campo(t.hash)}\n${campo(t.colorSpace)}\n`);
  }
  partes.push(canonicalTerrain(snapshot.terrain));
  // v1 não tem luzes (CONTRATO-CENA §3.6). Falha alto em vez de gerar hash errado para v2.
  if ((snapshot.lights ?? []).length) throw new Error('scene-manifest: luzes (v2) ainda não são suportadas pelo manifesto JS');
  return partes.join('');
}

/** `sceneHash` (SHA-256 do manifesto HSC1), hexadecimal sem prefixo. */
export function sceneHashHex(snapshot) {
  return createHash('sha256').update(sceneManifest(snapshot), 'utf8').digest('hex');
}

/** Campo `snapshot.sceneHash` no formato do contrato. */
export function sceneHashField(snapshot) {
  return { algo: 'sha256', value: sceneHashHex(snapshot) };
}

/** Atalho para um documento `scene.snapshot` completo. */
export const sceneHashOfDoc = (doc) => sceneHashHex(doc.snapshot ?? doc);
