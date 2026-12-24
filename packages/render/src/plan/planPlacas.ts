import {
  desenharPlacaPlanta,
  LARGURA_PAPEL_PLACA_MM,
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

/** Largura de tela (px) abaixo da qual a placa vira o retângulo simplificado, sem glifos. */
export const LARGURA_MINIMA_PLACA_PX = 24;

/** Zoom (px/m) em que a placa começa a ficar pequena demais para os glifos: largura de papel × escala. */
export function limiarZoomPlacaSimplificada(dados: Pick<DadosPlacaDesenho, 'larguraMm' | 'alturaMm'>, escala: number): number {
  const maxDim = Math.max(dados.larguraMm, dados.alturaMm);
  const larguraM = ((dados.larguraMm / Math.max(maxDim, 1e-9)) * LARGURA_PAPEL_PLACA_MM * (escala > 0 ? escala : 100)) / 1000;
  return larguraM > 0 ? LARGURA_MINIMA_PLACA_PX / larguraM : Number.POSITIVE_INFINITY;
}

export interface OpcoesPlacaPlantaRender {
  escala: number;
  modo?: ModoPlantaPlaca;
  numero: number;
  theme: PlanTheme;
  lang?: Lang;
  /** Maior lado do símbolo em mm de papel (padrão do modelo). */
  larguraPapelMm?: number;
  /** Vão (m) da porta que hospeda a placa: o símbolo sai do vão. */
  vaoPortaM?: number;
  /** Desenha só o retângulo na cor (planta afastada). A prancha/PDF não usa. */
  simplificada?: boolean;
}

export interface ResultadoPlacaPlantaRender {
  fills: FillOp[];
  strokes: StrokeOp[];
  labels: LabelOp[];
  desenho: DesenhoPlacaPlanta;
}

const paraVec = (pt: [number, number]): { x: number; y: number } => ({ x: pt[0], y: pt[1] });

/** Cache das listas de desenho por instância imutável e opções: redesenhar/mover outra placa reaproveita as demais. */
const cacheRenderPlaca = new WeakMap<Component, Map<string, ResultadoPlacaPlantaRender>>();
const TETO_CACHE_RENDER_PLACA = 8;

function chaveRenderPlaca(c: Component, opcoes: OpcoesPlacaPlantaRender): string {
  return JSON.stringify([
    c.x, c.y, c.z, c.rotation, c.mirrored, c.chamadaPlaca?.x ?? null, c.chamadaPlaca?.y ?? null,
    opcoes.escala, opcoes.modo ?? null, opcoes.numero, opcoes.theme.ink, opcoes.lang ?? null,
    opcoes.simplificada === true, opcoes.larguraPapelMm ?? null, opcoes.vaoPortaM ?? null,
  ]);
}

/** Converte o desenho puro da placa (metros) nas listas de desenho da planta (com cache por instância e opções). */
export function desenhoPlacaEmPlanta(
  c: Component,
  dados: DadosPlacaDesenho,
  opcoes: OpcoesPlacaPlantaRender,
): ResultadoPlacaPlantaRender {
  let porChave = cacheRenderPlaca.get(c);
  if (!porChave) {
    porChave = new Map();
    cacheRenderPlaca.set(c, porChave);
  }
  const chave = chaveRenderPlaca(c, opcoes);
  const guardado = porChave.get(chave);
  if (guardado !== undefined) {
    porChave.delete(chave);
    porChave.set(chave, guardado);
    return guardado;
  }
  const escala = opcoes.escala > 0 ? opcoes.escala : 100;
  const desenho = desenharPlacaPlanta(c, dados, {
    escala,
    ...(opcoes.modo === undefined ? {} : { modo: opcoes.modo }),
    numero: opcoes.numero,
    ...(opcoes.lang === undefined ? {} : { lang: opcoes.lang }),
    corTinta: opcoes.theme.ink,
    ...(opcoes.simplificada === true ? { simplificada: true } : {}),
    ...(opcoes.larguraPapelMm === undefined ? {} : { larguraPapelMm: opcoes.larguraPapelMm }),
    ...(opcoes.vaoPortaM === undefined ? {} : { vaoPortaM: opcoes.vaoPortaM }),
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
    ...(t.centro ? { center: true, centroVertical: true } : {}),
    papel: { escala, fontMm: t.fonteMm },
  }));
  const resultado = { fills, strokes, labels, desenho };
  porChave.set(chave, resultado);
  if (porChave.size > TETO_CACHE_RENDER_PLACA) {
    const maisAntiga = porChave.keys().next().value;
    if (maisAntiga !== undefined) porChave.delete(maisAntiga);
  }
  return resultado;
}
