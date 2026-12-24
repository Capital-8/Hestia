import { caixaDoComponente, efeitosDoFiltro, filtroDaVista, resolverComponente } from '@hestia/engine';
import {
  RAIO_CHAMADA_MM,
  centroChamadaPreventivo,
  dadosPlacaDoComponente,
  desenharPlacaPlanta,
  disciplineOfElement,
  ehFamiliaPlacaDePlanta,
  ehFamiliaPreventivoComChamada,
  hiddenElementIdsOf,
  isComponent,
  planGraphicsOf,
  planHiddenOf,
  type Id,
  type Lang,
  type Project,
} from '@hestia/model';
import { eletricosForaDoPreventivo } from './preventivo/redeNaFolha.ts';

/*
 * Caixa em planta (m) de tudo que a planta desenha além da obra: os círculos das chamadas numeradas e a linha até o
 * símbolo. A caixa da vista usa isto para a prancha não cortar balão nenhum; o cálculo é cacheado por versão do projeto.
 */

export interface CaixaChamadas { minX: number; minY: number; maxX: number; maxY: number }

/** Ids de elementos escondidos na planta pedida (ocultação permanente, filtro de sistemas e disciplina). */
export function idsOcultosNaPlanta(p: Project, levelId: Id, planId?: Id): Set<Id> {
  const ocultos = new Set<Id>();
  for (const id of hiddenElementIdsOf(p, planHiddenOf(p, levelId, planId))) ocultos.add(id);
  const plano = planId === undefined ? undefined : p.planViews?.find((x) => x.id === planId && x.levelId === levelId);
  const disciplina = plano?.discipline ?? p.levels.find((l) => l.id === levelId)?.discipline;
  const sistemas = efeitosDoFiltro(
    p,
    filtroDaVista(p, { tipo: 'planta', nivelId: levelId, plantaId: planId ?? null }),
    disciplina === 'preventivo' ? { plantaPreventivo: true } : undefined,
  );
  for (const id of sistemas.ocultos) ocultos.add(id);
  if (disciplina === 'preventivo') {
    for (const id of eletricosForaDoPreventivo(p)) ocultos.add(id);
  } else if (disciplina === 'eletrico') {
    for (const e of Object.values(p.elements)) {
      if (isComponent(e) && (disciplineOfElement(e, p) === 'preventivo' || e.familyId.startsWith('fam_inc_'))) ocultos.add(e.id);
    }
  }
  return ocultos;
}

/** Componentes visíveis na planta do nível (para a legenda listar só o que aparece nela). */
export function idsVisiveisNaPlanta(p: Project, levelId: Id, planId?: Id): Set<Id> {
  const ocultos = idsOcultosNaPlanta(p, levelId, planId);
  const visiveis = new Set<Id>();
  for (const e of Object.values(p.elements)) {
    const lv = (e as { levelId?: Id }).levelId;
    if (lv === levelId && !ocultos.has(e.id)) visiveis.add(e.id);
  }
  return visiveis;
}

const CACHE_CAIXA_CHAMADAS = new WeakMap<Project, Map<string, CaixaChamadas | null>>();

/** Caixa (m) dos círculos de chamada visíveis na planta; null se não há chamada. */
export function caixaDasChamadasDaPlanta(
  p: Project,
  levelId: Id,
  planId: Id | undefined,
  escala: number,
  lang: Lang = 'pt',
): CaixaChamadas | null {
  const s = escala > 0 ? escala : 100;
  let porChave = CACHE_CAIXA_CHAMADAS.get(p);
  if (!porChave) {
    porChave = new Map();
    CACHE_CAIXA_CHAMADAS.set(p, porChave);
  }
  const chave = `${levelId}|${planId ?? ''}|${s}|${lang}`;
  if (porChave.has(chave)) return porChave.get(chave) ?? null;
  const ocultos = idsOcultosNaPlanta(p, levelId, planId);
  const raio = (RAIO_CHAMADA_MM * s) / 1000;
  const modoPlaca = planGraphicsOf(p, levelId, planId).modoPlaca ?? 'deitada';
  let caixa: CaixaChamadas | null = null;
  const incluir = (x: number, y: number, r = 0): void => {
    const b = { minX: x - r, minY: y - r, maxX: x + r, maxY: y + r };
    if (!caixa) { caixa = b; return; }
    caixa = {
      minX: Math.min(caixa.minX, b.minX),
      minY: Math.min(caixa.minY, b.minY),
      maxX: Math.max(caixa.maxX, b.maxX),
      maxY: Math.max(caixa.maxY, b.maxY),
    };
  };
  for (const e of Object.values(p.elements)) {
    if (!isComponent(e) || e.levelId !== levelId || ocultos.has(e.id)) continue;
    const familia = p.componentFamilies?.[e.familyId];
    if (ehFamiliaPlacaDePlanta(familia)) {
      const dados = dadosPlacaDoComponente(p, e, lang);
      if (!dados) continue;
      const desenho = desenharPlacaPlanta(e, dados, { escala: s, modo: modoPlaca, numero: 1, lang });
      const [cx, cy] = desenho.chamada.centro;
      incluir(cx, cy, raio);
      continue;
    }
    if (!ehFamiliaPreventivoComChamada(e.familyId)) continue;
    const res = resolverComponente(p, e);
    const cxCaixa = caixaDoComponente(p, e, res);
    const ancora: [number, number] = cxCaixa
      ? [(cxCaixa.min[0] + cxCaixa.max[0]) / 2, (cxCaixa.min[1] + cxCaixa.max[1]) / 2]
      : [e.x, e.y];
    const centro = centroChamadaPreventivo(e, ancora, s);
    incluir(centro[0], centro[1], raio);
  }
  porChave.set(chave, caixa);
  return caixa;
}
