import { extensaoVerticalDoComponente, secoesDoComponenteNoZ, valorDaFamilia } from '@hestia/engine';
import { levelElevation, matrizDoComponente, type Component, type Familia, type Project } from '@hestia/model';
import { ancoraEtiquetaTubo } from './planEtiquetasMep.ts';
import type { LabelOp, PlanTheme, StrokeOp } from './types.ts';

/** Marcador de prumada (marcadores de água, esgoto, gás, incêndio...): aparece em todos os pavimentos que atravessa. */
export const ehFamiliaPrumada = (familiaId: string): boolean => familiaId.startsWith('fam_prumada_');

/**
 * Prumada em planta: o marcador de família (`fam_prumada_*`) e o trecho de tubo/eletroduto traçado na vertical
 * (ferramenta Tubo entre cotas diferentes), que também atravessa os pavimentos como prumada.
 */
export function ehPrumadaDoComponente(p: Project, c: Component): boolean {
  if (ehFamiliaPrumada(c.familyId)) return true;
  const fam = p.componentFamilies?.[c.familyId];
  if (!fam || (fam.categoria !== 'tubulacao' && fam.categoria !== 'eletroduto')) return false;
  const inc = c.inclinacao?.[0];
  if (typeof inc === 'number' && Number.isFinite(inc)) return Math.abs(Math.sin(inc)) < 0.05;
  return Math.abs((matrizDoComponente(c)[10] ?? 0)) > 0.99;
}

/** Faixa vertical da prumada por instância (projeto imutável/famílias e nível): subir de pavimento não resolve de novo. */
const EXTENSAO_PRUMADA = new WeakMap<Component, { familias: unknown; elevacao: number; ext: { z0: number; z1: number } | null }>();

/** A prumada ocupa a cota do pavimento (do seu pé ao topo declarado), inclusive as pontas. */
export function prumadaAtravessaNivel(p: Project, c: Component, zNivel: number): boolean {
  const elevacao = levelElevation(p, c.levelId);
  const guardada = EXTENSAO_PRUMADA.get(c);
  let ext = guardada && guardada.familias === p.componentFamilies && guardada.elevacao === elevacao ? guardada.ext : undefined;
  if (ext === undefined) {
    ext = extensaoVerticalDoComponente(p, c);
    EXTENSAO_PRUMADA.set(c, { familias: p.componentFamilies, elevacao, ext });
  }
  return ext !== null && ext.z0 <= zNivel + 1e-6 && ext.z1 >= zNivel - 1e-6;
}

/** Projeção tracejada de um componente de outro pavimento que atravessa a cota deste (ex.: chaminé na planta de cima). */
export function desenharProjecaoDoComponente(p: Project, c: Component, zNivel: number, theme: PlanTheme, strokes: StrokeOp[]): void {
  for (const ring of secoesDoComponenteNoZ(p, c, zNivel, 0)) {
    if (ring.length >= 3) strokes.push({ pts: ring, closed: true, widthPx: 1, color: theme.inkSoft, alpha: 0.75, dash: [4, 3] });
  }
}

/** Nome curto do marcador de prumada por sistema. */
export const NOME_PRUMADA: Readonly<Record<string, string>> = {
  fam_prumada_af: 'Água fria', fam_prumada_aq: 'Água quente', fam_prumada_esgoto: 'Esgoto', fam_prumada_vent: 'Ventilação',
  fam_prumada_pluvial: 'Pluvial', fam_prumada_gas: 'Gás', fam_prumada_inc: 'Incêndio',
};

/** Nome curto do sistema de uma prumada feita por tubo (pelo domínio das portas da família). */
const NOME_DOMINIO: Readonly<Record<string, string>> = {
  agua_fria: 'Água fria', agua_quente: 'Água quente', esgoto: 'Esgoto', ventilacao: 'Ventilação', pluvial: 'Pluvial',
  gas: 'Gás', incendio: 'Incêndio', eletroduto: 'Eletroduto', eletrocalha: 'Eletrocalha',
};

/** Sentido da prumada pelo eixo local +Z transformado pela pose: marcador de pé sobe; invertido desce. */
export function sentidoDaPrumada(c: Component): 'sobe' | 'desce' {
  return matrizDoComponente(c)[10]! >= 0 ? 'sobe' : 'desce';
}

/** Rótulo curto da prumada na planta: nome do sistema, DN e sentido (sobe/desce), ao lado do anel. */
export function rotuloDaPrumada(c: Component, familia: Familia | undefined, escala: number): LabelOp | null {
  const dominio = familia?.ligacoes?.find((l) => typeof l.dominio === 'string')?.dominio;
  const nome = NOME_PRUMADA[c.familyId] ?? (dominio ? NOME_DOMINIO[dominio] : undefined) ?? (c.mark?.trim() || familia?.nome?.trim() || 'Prumada');
  const dn = typeof c.values?.DN === 'number' && Number.isFinite(c.values.DN)
    ? c.values.DN
    : familia
      ? valorDaFamilia(familia, c.typeId, 'DN', 0)
      : 0;
  const sentido = sentidoDaPrumada(c);
  const partes = [nome, ...(dn > 0 ? [`DN ${Math.round(dn)}`] : []), sentido];
  const ancora = ancoraEtiquetaTubo({ x: c.x, y: c.y }, undefined, Math.max(dn, 0) / 2000, escala);
  return { at: ancora.at, text: partes.join(' · '), rotation: ancora.rotation, tone: 'soft', center: true, papel: ancora.papel };
}
