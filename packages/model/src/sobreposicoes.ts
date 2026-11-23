import type { Component, Element, Id, Project } from './types.ts';
import type { Furniture } from './furniture/types.ts';
import type { FonteTextura, Mapeamento, SobreposicaoAjuste } from './materialUnico.ts';

/**
 * Sobreposições de material por INSTÂNCIA (`docs/render/MATERIAL-UNICO.md §4`). Dado opcional e aditivo na instância
 * (`Furniture.sobreposicoes` / `Component.sobreposicoes`); vale só no render. A identidade do slot é estável:
 *
 * - bloco: `b:` + os 12 primeiros hex do `asset.contentHash` + `:` + índice em `asset.materials` (o asset é imutável
 *   após a importação, então o índice não muda; o hash protege contra trocar o `assetId`);
 * - componente: `c:` + o id do material resolvido do grupo (`comp_corpo`, `comp_nogueira`…). Trocar o acabamento da
 *   instância muda o id do grupo e deixa a sobreposição órfã (aviso `sobreposicao_orfa`, nunca erro).
 *
 * Este arquivo é só de dados e normalização pura; os comandos ficam em `sobreposicaoCommands.ts`. `ref` para material
 * inexistente NÃO é tratada aqui: o exportador a ignora e avisa (`§2`, passo 4).
 */

export type SlotId = string;

/** `ajuste` altera o material base (`materialUnico.aplicarSobreposicao`); `ref` troca pelo material do projeto. */
export type Sobreposicao = SobreposicaoAjuste | { tipo: 'ref'; materialId: Id };

export type SobreposicoesDe = Readonly<Record<SlotId, Sobreposicao>>;

/** Forma canônica do slot: `b:<12 hex>:<índice>` (bloco) ou `c:<material>` (componente). */
export const SLOT_RE = /^(b:[0-9a-f]{12}:\d+|c:[A-Za-z0-9_]+)$/;

export type SlotAnalisado =
  | { tipo: 'bloco'; hash: string; indice: number }
  | { tipo: 'componente'; materialId: Id };

/** Interpreta um slot; `null` quando fora da forma canônica. */
export function parseSlot(slot: SlotId): SlotAnalisado | null {
  if (typeof slot !== 'string' || !SLOT_RE.test(slot)) return null;
  if (slot.startsWith('b:')) {
    const [, hash, indice] = slot.split(':');
    return { tipo: 'bloco', hash: hash!, indice: Number(indice) };
  }
  return { tipo: 'componente', materialId: slot.slice(2) };
}

/** Slot de um material de bloco: `b:<12 hex do contentHash>:<índice>`. */
export function slotDeBloco(asset: { contentHash: string }, indice: number): SlotId {
  return `b:${asset.contentHash.slice(0, 12).toLowerCase()}:${indice}`;
}

/** Slot de um material de grupo de componente: `c:<materialId>`. */
export function slotDeComponente(materialId: Id): SlotId {
  return `c:${materialId}`;
}

const HEX = /^#[0-9a-fA-F]{6}$/;
const SHA = /^[0-9a-f]{32,64}$/i;
const finito = (n: unknown): n is number => typeof n === 'number' && Number.isFinite(n);
const clamp01 = (n: number): number => Math.min(1, Math.max(0, n));
const objeto = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);

/** Fonte de textura válida vinda de arquivo; guarda só os campos conhecidos. */
function normalizarFonte(v: unknown): FonteTextura | null {
  if (!objeto(v)) return null;
  switch (v.tipo) {
    case 'catalogo':
      return typeof v.imagemId === 'string' && v.imagemId.length > 0 ? { tipo: 'catalogo', imagemId: v.imagemId } : null;
    case 'embutida':
    case 'usuario':
      return typeof v.sha256 === 'string' && SHA.test(v.sha256) ? { tipo: v.tipo, sha256: v.sha256.toLowerCase() } : null;
    case 'procedural':
      return typeof v.receita === 'string' && v.receita.length > 0 ? { tipo: 'procedural', receita: v.receita } : null;
    default:
      return null;
  }
}

/** Mapeamento parcial válido; `null` = entrada inválida, `{}` = nada a aplicar. */
function normalizarMapeamento(v: unknown): Partial<Mapeamento> | null {
  if (!objeto(v)) return null;
  const out: Partial<Mapeamento> = {};
  if ('modo' in v) {
    if (v.modo !== 'uv-da-malha' && v.modo !== 'planar-mundo') return null;
    out.modo = v.modo;
  }
  if ('sizeM' in v) {
    if (!finito(v.sizeM) || v.sizeM <= 0) return null;
    out.sizeM = v.sizeM;
  }
  if ('rotacaoGraus' in v) {
    if (!finito(v.rotacaoGraus)) return null;
    out.rotacaoGraus = v.rotacaoGraus;
  }
  if ('deslocamentoM' in v) {
    const d = v.deslocamentoM;
    if (!Array.isArray(d) || d.length !== 2 || !d.every(finito)) return null;
    out.deslocamentoM = [d[0]!, d[1]!];
  }
  if ('repetir' in v) {
    if (typeof v.repetir !== 'boolean') return null;
    out.repetir = v.repetir;
  }
  return out;
}

/** Texturas parciais válidas; `null` = entrada inválida, `{}` = nada a aplicar. `null` no slot remove. */
function normalizarTexturas(v: unknown): Partial<Record<'cor' | 'normal' | 'rugosidade', FonteTextura | null>> | null {
  if (!objeto(v)) return null;
  const out: Partial<Record<'cor' | 'normal' | 'rugosidade', FonteTextura | null>> = {};
  for (const slot of ['cor', 'normal', 'rugosidade'] as const) {
    if (!(slot in v)) continue;
    const fonte = v[slot];
    if (fonte === null) {
      out[slot] = null;
      continue;
    }
    const f = normalizarFonte(fonte);
    if (!f) return null;
    out[slot] = f;
  }
  return out;
}

/**
 * Ajuste normalizado. Qualquer campo presente e malformado (cor fora de `#rrggbb`, número não finito, mapeamento ou
 * textura inválidos) descarta a ENTRADA inteira; números de 0..1 são grampeados. Ajuste sem nenhum campo é descartado.
 */
function normalizarAjuste(o: Record<string, unknown>): SobreposicaoAjuste | null {
  const out: SobreposicaoAjuste = { tipo: 'ajuste' };
  let algum = false;
  if ('cor' in o) {
    if (typeof o.cor !== 'string' || !HEX.test(o.cor)) return null;
    out.cor = o.cor;
    algum = true;
  }
  for (const chave of ['gloss', 'metal', 'opacidade'] as const) {
    if (!(chave in o)) continue;
    const n = o[chave];
    if (!finito(n)) return null;
    out[chave] = clamp01(n);
    algum = true;
  }
  if ('mapeamento' in o) {
    const m = normalizarMapeamento(o.mapeamento);
    if (m === null) return null;
    if (Object.keys(m).length > 0) {
      out.mapeamento = m;
      algum = true;
    }
  }
  if ('texturas' in o) {
    const t = normalizarTexturas(o.texturas);
    if (t === null) return null;
    if (Object.keys(t).length > 0) {
      out.texturas = t;
      algum = true;
    }
  }
  return algum ? out : null;
}

/** Sobreposição normalizada (cópia) ou `null` quando malformada. `ref` só exige um id não vazio. */
export function normalizarSobreposicao(v: unknown): Sobreposicao | null {
  if (!objeto(v)) return null;
  if (v.tipo === 'ref') {
    return typeof v.materialId === 'string' && v.materialId.length > 0 ? { tipo: 'ref', materialId: v.materialId } : null;
  }
  if (v.tipo !== 'ajuste') return null;
  return normalizarAjuste(v);
}

/**
 * Mapa normalizado: descarta slots fora da forma canônica e entradas malformadas, ordena os slots (determinismo) e
 * devolve `undefined` quando não sobra nada (o campo desaparece do JSON).
 */
export function normalizarMapaSobreposicoes(v: unknown): SobreposicoesDe | undefined {
  if (!objeto(v)) return undefined;
  const out: Record<SlotId, Sobreposicao> = {};
  for (const slot of Object.keys(v).sort()) {
    if (!SLOT_RE.test(slot)) continue;
    const s = normalizarSobreposicao(v[slot]);
    if (s) out[slot] = s;
  }
  return Object.keys(out).length > 0 ? out : undefined;
}

/** Normaliza UM elemento: devolve o mesmo objeto quando nada muda (projeto sem o campo abre idêntico). */
function normalizarElemento(e: Element): Element {
  if (e.kind !== 'furniture' && e.kind !== 'component') return e;
  const inst = e as Furniture | Component;
  if (inst.sobreposicoes === undefined) return e;
  const limpo = normalizarMapaSobreposicoes(inst.sobreposicoes);
  if (limpo === undefined) {
    const { sobreposicoes: _s, ...resto } = inst;
    return resto as Element;
  }
  if (JSON.stringify(limpo) === JSON.stringify(inst.sobreposicoes)) return e;
  return { ...inst, sobreposicoes: limpo } as Element;
}

/**
 * Limpa as sobreposições malformadas do projeto inteiro (`migrateProject`), sem tocar em quem não as tem. Pura: devolve
 * o próprio `p` quando nada muda e um projeto novo com `elements` copiado quando muda. Idempotente.
 */
export function normalizarSobreposicoes(p: Project): Project {
  let elements = p.elements;
  let mudou = false;
  for (const [id, e] of Object.entries(p.elements)) {
    const n = normalizarElemento(e);
    if (n === e) continue;
    if (!mudou) {
      elements = { ...p.elements };
      mudou = true;
    }
    elements[id] = n;
  }
  return mudou ? { ...p, elements } : p;
}
