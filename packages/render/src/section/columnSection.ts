import { ESTILO_DETALHAMENTO, estiloDetalhamentoDaVista, tituloDetalhamento, type SectionView } from '@hestia/model';
import { t as translate, type Lang } from '../i18n.ts';
import { projetarSecaoHorizontalPilar } from '../armaduras/secaoPilar.ts';
import { opsDePrimitivasPlanta } from '../plan/armadurasPlanta.ts';
import type { PlanDrawList } from '../plan/types.ts';
import type { SectionInput } from './build.ts';

export function buildColumnSectionDrawList(input: Omit<SectionInput, 'section'> & { view: SectionView }): PlanDrawList {
  const { project: p, theme, viewport: v, view } = input;
  const secao = projetarSecaoHorizontalPilar(p, view.columnId ?? '', {
    ...(view.cutOffsetM !== undefined ? { cutOffsetM: view.cutOffsetM } : {}),
    escala: 20,
  });
  if (input.hidden?.has(view.columnId ?? '')) return { background: theme.bg, fills: [], strokes: [], labels: [] };
  const perfil = estiloDetalhamentoDaVista(view, { armadura: true });
  const ops = opsDePrimitivasPlanta(secao.primitivas, secao.chamadas, {
    escala: secao.escala,
    zoom: v.zoom,
    theme,
    ...(input.armaduras?.estiloDetalhamento || view.estiloDetalhamento || perfil.ativo === false
      ? { estiloDetalhamento: { ...(view.estiloDetalhamento ?? {}), ...(input.armaduras?.estiloDetalhamento ?? {}) } }
      : {}),
  });
  if (perfil.ativo && view.name.trim()) {
    const lang: Lang = input.lang ?? 'pt';
    const cor = perfil.monocromatico ? ESTILO_DETALHAMENTO.cores.monocromatico : theme.ink;
    const titulo = tituloDetalhamento(view.name, secao.escala);
    ops.labels.push(
      {
        at: { x: secao.caixa.minX, y: secao.caixa.maxY + 0.5 },
        text: titulo.nome,
        align: 'left',
        underline: ESTILO_DETALHAMENTO.titulo.sublinhado,
        bold: true,
        color: cor,
        papel: { escala: secao.escala, fontMm: ESTILO_DETALHAMENTO.texto.tituloMm, desvio: { mm: 0.15, uy: 1 } },
      },
      {
        at: { x: secao.caixa.minX, y: secao.caixa.maxY + 0.5 - ESTILO_DETALHAMENTO.texto.tituloMm * 1.35 * (secao.escala / 1000) },
        text: titulo.escala,
        align: 'left',
        color: cor,
        papel: { escala: secao.escala, fontMm: ESTILO_DETALHAMENTO.texto.tituloMm, desvio: { mm: 0.15, uy: 1 } },
      },
      {
        at: { x: secao.caixa.minX, y: secao.caixa.minY - 0.35 },
        text: translate(lang, 'rn_cotas_em_cm'),
        align: 'left',
        color: cor,
        papel: { escala: secao.escala, fontMm: ESTILO_DETALHAMENTO.texto.corpoMm },
      },
    );
  }
  return { background: theme.bg, fills: ops.fills, strokes: ops.strokes, labels: ops.labels };
}
