import { sectionLevelNeighbors } from '@hestia/render';
import { parseQuantityText, type TempDim } from '@hestia/tools';
import { type Id, type Project, type ResolvedUnits } from '@hestia/model';
import { t, useI18n, type Lang } from '../../editor/i18n.ts';
import { resolveDimEdit } from './dimsActions.ts';

/**
 * Cotas temporárias do nível selecionado no corte/elevação (issue #46): a distância vertical do nível até o vizinho
 * imediatamente abaixo e acima (pela cota). Digitar um valor move o nível SELECIONADO (o vizinho fica parado); quem grava
 * é `commitLevelElevation` (o mesmo caminho do painel: reajusta escadas/rampas e abre o diálogo de conflito).
 */

/** Provedor da chave da cota (`sectionLevel:<nível>:below|above`). */
export const SECTION_LEVEL_DIM = 'sectionLevel';

/** Folga (m) da cota em relação à ponta esquerda da linha do nível. */
const MARGEM_X = 0.4;

export type SectionLevelSide = 'below' | 'above';

/** Cota de nível de corte? (a chave começa por `sectionLevel:`). */
export const ehCotaDeNivel = (dim: TempDim): boolean => dim.key.startsWith(`${SECTION_LEVEL_DIM}:`);

/** Nível e lado de uma cota de nível. */
export function ladoDaCotaDeNivel(dim: TempDim): { levelId: Id; side: SectionLevelSide } | null {
  if (!ehCotaDeNivel(dim)) return null;
  const rest = dim.key.slice(SECTION_LEVEL_DIM.length + 1);
  const i = rest.lastIndexOf(':');
  const side = rest.slice(i + 1);
  return i > 0 && (side === 'below' || side === 'above') ? { levelId: rest.slice(0, i), side } : null;
}

const fim = (slot: string, at: { x: number; y: number }): TempDim['ends'][number] => ({ at, slot, kind: 'wall', current: 'axis', options: [] });

/**
 * Cotas do nível selecionado até os vizinhos. Vazia sem nível, sem vista de corte ou sem vizinhos. A linha de cota
 * é vertical, junto da ponta esquerda da linha do nível; o valor é a diferença de cotas, sempre positiva.
 */
export function sectionLevelDims(p: Project, sectionId: Id | null, levelId: Id | null): TempDim[] {
  if (!sectionId || !levelId) return [];
  const view = p.views.find((v) => v.id === sectionId);
  const self = p.levels.find((l) => l.id === levelId);
  if (!view || !self) return [];
  const ext = view.levelExtents?.[levelId];
  const x = (ext ? Math.min(ext.a, ext.b) : -0.5) + MARGEM_X;
  const n = sectionLevelNeighbors(p.levels.map((l) => ({ levelId: l.id, z: l.elevation })), levelId);
  const lang = useI18n.getState().lang;
  const edit = (v: number): ReturnType<NonNullable<TempDim['edit']>> => (v > 1e-6 ? { commands: [] } : { error: t(lang, 'cvv_level_dim_invalid') });
  const make = (side: SectionLevelSide, lo: number, hi: number): TempDim => ({
    key: `${SECTION_LEVEL_DIM}:${levelId}:${side}`,
    a: { x, y: lo },
    b: { x, y: hi },
    offset: 0,
    value: hi - lo,
    conversivel: false,
    ends: [fim('a', { x, y: lo }), fim('b', { x, y: hi })],
    edit,
  });
  const out: TempDim[] = [];
  if (n.below) out.push(make('below', n.below.z, self.elevation));
  if (n.above) out.push(make('above', self.elevation, n.above.z));
  return out;
}

/** Cota nova do nível a partir da distância digitada: `below` soma ao vizinho de baixo, `above` subtrai do vizinho de cima. */
export function elevacaoPelaCota(p: Project, dim: TempDim, distancia: number): number | null {
  const alvo = ladoDaCotaDeNivel(dim);
  if (!alvo) return null;
  const self = p.levels.find((l) => l.id === alvo.levelId);
  if (!self) return null;
  const n = sectionLevelNeighbors(p.levels.map((l) => ({ levelId: l.id, z: l.elevation })), alvo.levelId);
  const vizinho = alvo.side === 'below' ? n.below : n.above;
  if (!vizinho) return null;
  const z = alvo.side === 'below' ? vizinho.z + distancia : vizinho.z - distancia;
  return Math.round(z * 1e6) / 1e6;
}

export type SectionLevelDimOutcome = { kind: 'done'; levelId: Id; elevation: number } | { kind: 'error'; message: string };

/** Lê o texto digitado numa cota de nível e devolve o nível e a cota nova (sem gravar). */
export function resolveSectionLevelDimEdit(p: Project, dim: TempDim, text: string, units: ResolvedUnits, lang: Lang = 'pt'): SectionLevelDimOutcome {
  const r = resolveDimEdit(dim, text, units, lang);
  if (r.kind === 'error') return r;
  const si = parseQuantityText(text, units, 'length');
  const alvo = ladoDaCotaDeNivel(dim);
  const elevation = si === null ? null : elevacaoPelaCota(p, dim, si);
  if (!alvo || elevation === null) return { kind: 'error', message: t(lang, 'eds_msg_level_missing') };
  return { kind: 'done', levelId: alvo.levelId, elevation };
}
