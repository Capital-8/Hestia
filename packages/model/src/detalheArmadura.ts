/**
 * Detalhamento de armaduras na prancha (apresentação, sem cálculo nem verificação): resolve o elemento ou a marca do
 * detalhe e as partes desenhadas com as escalas de convenção (viga 1:50 + corte 1:25, pilar seção 1:20 + elevação
 * 1:35, sapata/bloco/estaca 1:25). Puro, determinístico e aditivo.
 */
import { isBeam, isColumn, isFooting, isPile, type Element, type Id, type Project } from './types.ts';
import { DEFAULT_PILE_TYPES, type FootingType } from './footing.ts';
import type { ElementoEstrutural } from './camposEstruturais.ts';
import type { ArmaduraDetailKind, ArmaduraDetailPart } from './sheet.ts';

export interface ArmaduraDetailPartScale {
  part: ArmaduraDetailPart;
  /** Denominador da escala (50 = 1:50). */
  scale: number;
}

/** Partes e escalas de convenção por tipo de elemento (CONVENCOES.md / ficha det-prancha). */
export const PARTES_DETALHE_ARMADURA: Readonly<Record<ArmaduraDetailKind, readonly ArmaduraDetailPartScale[]>> = {
  beam: [
    { part: 'elevation', scale: 50 },
    { part: 'section', scale: 25 },
  ],
  column: [
    { part: 'section', scale: 20 },
    { part: 'elevation', scale: 35 },
  ],
  footing: [
    { part: 'plan', scale: 25 },
    { part: 'section', scale: 25 },
  ],
  pile: [
    { part: 'plan', scale: 25 },
    { part: 'elevation', scale: 25 },
  ],
};

export const ARMADURA_DETAIL_PARTS: readonly ArmaduraDetailPart[] = ['elevation', 'section', 'plan'];
export const ARMADURA_DETAIL_KINDS: readonly ArmaduraDetailKind[] = ['column', 'beam', 'footing', 'pile'];

export function ehArmaduraDetailKind(v: unknown): v is ArmaduraDetailKind {
  return typeof v === 'string' && (ARMADURA_DETAIL_KINDS as readonly string[]).includes(v);
}

export function ehArmaduraDetailPart(v: unknown): v is ArmaduraDetailPart {
  return typeof v === 'string' && (ARMADURA_DETAIL_PARTS as readonly string[]).includes(v);
}

function kindDoElemento(e: Element | null | undefined): ArmaduraDetailKind | null {
  if (!e) return null;
  if (isColumn(e)) return 'column';
  if (isBeam(e)) return 'beam';
  if (isFooting(e)) return 'footing';
  if (isPile(e)) return 'pile';
  return null;
}

/** Tipo de detalhe de um elemento estrutural, ou null para paredes/lajes/pisos e não estruturais. */
export function kindDoDetalheArmadura(e: Element | null | undefined): ArmaduraDetailKind | null {
  return kindDoElemento(e);
}

/** O elemento tem regras de armadura definidas (próprias ou do tipo, ou estacas do bloco), sem gerar as barras. */
export function temArmaduraDefinida(p: Pick<Project, 'elements'> & Partial<Pick<Project, 'columnTypes' | 'beamTypes' | 'footingTypes' | 'pileTypes'>>, e: Element | null | undefined): boolean {
  const kind = kindDoElemento(e);
  if (!e || !kind) return false;
  const typeId = (e as ElementoEstrutural).typeId;
  let tipo: { armadura?: unknown; shape?: unknown; piles?: readonly { pileTypeId: Id }[] } | undefined;
  switch (kind) {
    case 'column': tipo = p.columnTypes?.[typeId]; break;
    case 'beam': tipo = p.beamTypes?.[typeId]; break;
    case 'footing': tipo = p.footingTypes?.[typeId]; break;
    case 'pile': tipo = p.pileTypes?.[typeId] ?? DEFAULT_PILE_TYPES.find((x) => x.id === typeId); break;
  }
  const propria = (e as { armadura?: unknown }).armadura;
  const regras = propria !== undefined && propria !== null ? propria : tipo?.armadura;
  if (Array.isArray(regras) && regras.length > 0) return true;
  if (kind === 'footing' && (tipo as FootingType | undefined)?.shape === 'blocoEstaca') {
    return ((tipo as FootingType).piles ?? []).some((pl) => {
      const pt = p.pileTypes?.[pl.pileTypeId] ?? DEFAULT_PILE_TYPES.find((x) => x.id === pl.pileTypeId);
      return Array.isArray(pt?.armadura) && pt.armadura.length > 0;
    });
  }
  return false;
}

/** Partes e escalas de um tipo de detalhe. */
export function partesDoDetalheArmadura(kind: ArmaduraDetailKind): readonly ArmaduraDetailPartScale[] {
  return PARTES_DETALHE_ARMADURA[kind] ?? [];
}

/** Escala de convenção de uma parte; 25 quando a parte não existe para o tipo. */
export function escalaDaParteDetalheArmadura(kind: ArmaduraDetailKind, part: ArmaduraDetailPart | undefined): number {
  const partes = partesDoDetalheArmadura(kind);
  if (part === undefined) return partes[0]?.scale ?? 25;
  return partes.find((p) => p.part === part)?.scale ?? partes[0]?.scale ?? 25;
}

function ordenar(a: ElementoEstrutural, b: ElementoEstrutural): number {
  const oa = (a as { order?: number }).order ?? 0;
  const ob = (b as { order?: number }).order ?? 0;
  if (oa !== ob) return oa - ob;
  return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
}

/** Elementos estruturais de um tipo de detalhe, opcionalmente filtrados por marca e/ou ids. */
export function elementosDoDetalheArmadura(
  p: Pick<Project, 'elements'>,
  sel: { elementId?: Id; marca?: string; elementKind?: ArmaduraDetailKind; elementoIds?: readonly Id[] },
): ElementoEstrutural[] {
  const idsPermitidos = sel.elementoIds ? new Set(sel.elementoIds) : null;
  const marca = typeof sel.marca === 'string' ? sel.marca.trim() : '';
  const out: ElementoEstrutural[] = [];
  for (const e of Object.values(p.elements)) {
    if (!e) continue;
    if (sel.elementId !== undefined && e.id !== sel.elementId) continue;
    if (idsPermitidos && !idsPermitidos.has(e.id)) continue;
    const kind = kindDoElemento(e);
    if (!kind) continue;
    if (sel.elementKind !== undefined && kind !== sel.elementKind) continue;
    if (marca !== '') {
      const m = typeof (e as { marca?: unknown }).marca === 'string' ? (e as { marca: string }).marca.trim() : '';
      if (m !== marca) continue;
    }
    out.push(e as ElementoEstrutural);
  }
  out.sort(ordenar);
  return out;
}

/** Elemento representante de um seletor de detalhe (id do elemento ou marca+tipo), ou undefined se não resolve. */
export function resolverElementoDetalheArmadura(
  p: Pick<Project, 'elements'>,
  sel: { elementId?: Id; marca?: string; elementKind?: ArmaduraDetailKind },
): ElementoEstrutural | undefined {
  if (sel.elementId !== undefined) {
    const e = p.elements[sel.elementId];
    const kind = kindDoElemento(e);
    if (!kind) return undefined;
    if (sel.elementKind !== undefined && kind !== sel.elementKind) return undefined;
    return e as ElementoEstrutural;
  }
  const marca = typeof sel.marca === 'string' ? sel.marca.trim() : '';
  if (marca === '') return undefined;
  return elementosDoDetalheArmadura(p, { marca, ...(sel.elementKind !== undefined ? { elementKind: sel.elementKind } : {}) })[0];
}

/** Tipo (column/beam/footing/pile) de um seletor de detalhe, ou null. */
export function kindDoSeletorDetalheArmadura(
  p: Pick<Project, 'elements'>,
  sel: { elementId?: Id; marca?: string; elementKind?: ArmaduraDetailKind },
): ArmaduraDetailKind | null {
  if (sel.elementKind !== undefined) return sel.elementKind;
  return kindDoElemento(resolverElementoDetalheArmadura(p, sel));
}
