import {
  desenharPlacaPlanta,
  type Component,
  type DadosPlacaDesenho,
  type DesenhoPlacaPlanta,
  type Lang,
  type ModoPlantaPlaca,
} from '@hestia/model';
import type { FillOp, LabelOp, PlanTheme, StrokeOp } from './types.ts';

/*
 * Placas de sinalização na planta (desenho da face rebatida ou do símbolo com código, chamada numerada e anotação da
 * placa iluminada). A geometria pura vem do modelo (`desenharPlacaPlanta`); aqui só vira operações de desenho do render,
 * com o tamanho fixo em mm de papel pela escala da vista.
 */

export interface OpcoesPlacaPlantaRender {
  escala: number;
  modo?: ModoPlantaPlaca;
  numero: number;
  theme: PlanTheme;
  lang?: Lang;
}

export interface ResultadoPlacaPlantaRender {
  fills: FillOp[];
  strokes: StrokeOp[];
  labels: LabelOp[];
  desenho: DesenhoPlacaPlanta;
}

const paraVec = (pt: [number, number]): { x: number; y: number } => ({ x: pt[0], y: pt[1] });

/** Converte o desenho puro da placa (metros) nas listas de desenho da planta. */
export function desenhoPlacaEmPlanta(
  c: Component,
  dados: DadosPlacaDesenho,
  opcoes: OpcoesPlacaPlantaRender,
): ResultadoPlacaPlantaRender {
  const escala = opcoes.escala > 0 ? opcoes.escala : 100;
  const desenho = desenharPlacaPlanta(c, dados, {
    escala,
    ...(opcoes.modo === undefined ? {} : { modo: opcoes.modo }),
    numero: opcoes.numero,
    ...(opcoes.lang === undefined ? {} : { lang: opcoes.lang }),
    corTinta: opcoes.theme.ink,
  });
  const fills: FillOp[] = desenho.fills.map((f) => ({
    polygons: [[f.anel.map(paraVec), ...(f.furos ?? []).map((furo) => furo.map(paraVec))]],
    color: f.cor,
    alpha: 1,
  }));
  const strokes: StrokeOp[] = desenho.strokes.map((s) => ({
    pts: s.pts.map(paraVec),
    closed: s.fechado,
    widthPx: 1,
    papel: { mm: s.pesoMm, escala },
    color: s.cor,
    alpha: 1,
    ...(s.tracejado ? { dash: [4, 3] as [number, number] } : {}),
  }));
  const labels: LabelOp[] = desenho.texts.map((t) => ({
    at: paraVec(t.at),
    text: t.texto,
    color: t.cor,
    ...(t.rotacao !== undefined ? { rotation: t.rotacao } : {}),
    ...(t.centro ? { center: true } : {}),
    papel: { escala, fontMm: t.fonteMm },
  }));
  return { fills, strokes, labels, desenho };
}
