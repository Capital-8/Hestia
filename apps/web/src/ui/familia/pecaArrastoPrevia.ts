import type { PecaResolvida } from '@hestia/engine';
import { mmParaMetros, type CaixaVisual, type GuiaVisual, type VisualizadorFamilia } from '@hestia/render';
import type { Dict } from '../../editor/i18n.ts';
import { chaveDoEixoDaPeca } from './FamiliaPecaMedidas.tsx';
import {
  GRADE_MM,
  calcularArrasto,
  calcularMover,
  interpretarMedidaDigitada,
  type AlvoSnap,
  type EixoPeca3,
  type FaceDoArrasto,
} from './pecaArrasto.ts';
import { limitarEspacoDoContexto, type ContextoDivisao } from './pecaArrastoGravar.ts';

export interface Ponto3 { x: number; y: number; z: number }

export interface ResultadoVivoPeca {
  valorMm: number;
  totalMm: number;
  variacaoMm: number;
  alvo: AlvoSnap | null;
  faceDoAlvo: FaceDoArrasto | null;
  /** A face bateu no vizinho e o redimensionamento ficou limitado ao espaço livre. */
  travado?: boolean;
}

export interface ArrastoPecaState {
  pecaId: string;
  indice: number;
  eixo: EixoPeca3;
  face: FaceDoArrasto;
  mover: boolean;
  pid: number;
  centro: Ponto3;
  p0: Ponto3;
  extensaoMm: number;
  faceMm: number;
  box: { min: [number, number, number]; max: [number, number, number] };
  moverEixo: EixoPeca3 | null;
  alvos: AlvoSnap[];
  ctx: ContextoDivisao | null;
  /** Total máximo (mm) do espaço livre até o vizinho, calculado uma vez ao iniciar o arrasto. */
  limiteTotalMm?: number;
  digitado: string;
  brutoMm: number;
  vivo: ResultadoVivoPeca;
}

const arredonda1 = (v: number): number => Math.round(v * 10) / 10;

function chaveSnap(a: AlvoSnap): { chave: keyof Dict; nome?: string } {
  if (a.tipo === 'face') return { chave: 'famf_snap_face', nome: a.nome ?? '' };
  if (a.tipo === 'meio') return { chave: 'famf_snap_meio', nome: a.nome ?? '' };
  return { chave: a.tipo === 'espaco_borda' ? 'famf_snap_borda' : 'famf_snap_meio_espaco' };
}

function uniao(a: CaixaVisual, b: CaixaVisual): CaixaVisual {
  return {
    min: [Math.min(a.min[0], b.min[0]), Math.min(a.min[1], b.min[1]), Math.min(a.min[2], b.min[2])],
    max: [Math.max(a.max[0], b.max[0]), Math.max(a.max[1], b.max[1]), Math.max(a.max[2], b.max[2])],
  };
}

export function calcularPecaArrasto(
  arr: ArrastoPecaState,
  brutoMm: number,
  e: { shiftKey: boolean; altKey: boolean },
): ResultadoVivoPeca {
  const grade = e.shiftKey ? 1 : GRADE_MM;
  const snapAtivo = !e.altKey;
  if (arr.mover && arr.ctx !== null) {
    const ctx = arr.ctx;
    const digitado = arr.digitado === '' ? null : interpretarMedidaDigitada(arr.digitado, ctx.espacoMm);
    const r = calcularMover({
      inicioMm: ctx.inicioMm, espacoMm: ctx.espacoMm, espessuraMm: ctx.espessuraMm,
      brutoMm: digitado === null ? brutoMm : digitado - ctx.espacoMm,
      alvos: arr.alvos, limitar: (v) => limitarEspacoDoContexto(ctx, v),
      grade: digitado === null ? grade : 0.001,
      snapAtivo: digitado === null && snapAtivo,
    });
    return { valorMm: r.espacoMm, totalMm: r.espacoMm, variacaoMm: r.deltaMm, alvo: r.alvo, faceDoAlvo: r.faceDoAlvo };
  }
  const digitado = arr.digitado === '' ? null : interpretarMedidaDigitada(arr.digitado, arr.extensaoMm);
  const sinal = arr.face === 'max' ? 1 : -1;
  const limite = arr.limiteTotalMm;
  const r = calcularArrasto({
    eixo: arr.eixo, face: arr.face, extensaoMm: arr.extensaoMm, faceMm: arr.faceMm,
    brutoMm: digitado === null ? brutoMm : sinal * (digitado - arr.extensaoMm),
    alvos: arr.alvos, grade: digitado === null ? grade : 0.001, snapAtivo: digitado === null && snapAtivo,
    ...(limite === undefined ? {} : { limitar: (totalMm: number) => Math.min(totalMm, limite) }),
  });
  const travado = r.travado === true || (limite !== undefined && Number.isFinite(limite) && r.totalMm >= limite - 1e-6 && r.variacaoMm > 0);
  return { valorMm: r.deltaMm, totalMm: r.totalMm, variacaoMm: r.variacaoMm, alvo: r.alvo, faceDoAlvo: null, ...(travado ? { travado: true } : {}) };
}

export function rotuloPecaArrasto(
  arr: ArrastoPecaState,
  peca: PecaResolvida | null,
  r: ResultadoVivoPeca,
  snapAtivo: boolean,
  tt: (k: keyof Dict, a?: Record<string, string | number>) => string,
): string {
  const partes: string[] = [];
  if (arr.mover && arr.ctx !== null) {
    const sinal = r.variacaoMm > 0 ? '+' : '';
    partes.push(tt(arr.ctx.eixo === 'z' ? 'famf_mover_cota_z' : 'famf_mover_cota_x', { mm: arredonda1(r.totalMm), delta: `${sinal}${arredonda1(r.variacaoMm)}` }));
  } else {
    const nome = peca === null ? '' : `${tt(chaveDoEixoDaPeca(peca, arr.eixo))}: `;
    const sinal = r.variacaoMm > 0 ? '+' : '';
    partes.push(`${nome}${tt('famf_cota', { var: `${sinal}${arredonda1(r.variacaoMm)}`, total: arredonda1(r.totalMm) })}`);
  }
  if (r.alvo !== null) {
    const s = chaveSnap(r.alvo);
    partes.push(tt(s.chave, s.nome === undefined ? undefined : { nome: s.nome }));
  } else if (r.travado === true) partes.push(tt('famf_trava_vizinho'));
  else if (!snapAtivo) partes.push(tt('famf_snap_off'));
  partes.push(arr.digitado === '' ? tt('famf_digite_dica') : `⌨ ${arr.digitado}`);
  return partes.join(' · ');
}

export function mostrarPreviaPecaArrasto(v: VisualizadorFamilia, arr: ArrastoPecaState, r: ResultadoVivoPeca): void {
  const min = [...arr.box.min] as [number, number, number];
  const max = [...arr.box.max] as [number, number, number];
  let guias: GuiaVisual[] = [];
  let caixaGuia: CaixaVisual | null = null;
  if (arr.mover) {
    const d = mmParaMetros(r.variacaoMm);
    min[arr.eixo] += d;
    max[arr.eixo] += d;
    const vec: [number, number, number] = [0, 0, 0];
    vec[arr.eixo] = d;
    v.previewMoverPeca(arr.indice, vec);
    if (r.alvo !== null && arr.ctx !== null) {
      const pos = arr.ctx.inicioMm + r.totalMm + (r.faceDoAlvo === 'max' ? arr.ctx.espessuraMm : 0);
      guias = [{ eixo: arr.eixo, tipo: r.alvo.tipo === 'face' || r.alvo.tipo === 'espaco_borda' ? 'encosta' : 'alinha', posicaoM: mmParaMetros(pos) }];
      caixaGuia = uniao({ min, max }, r.alvo.caixaM);
    }
  } else {
    const novoMin = arr.face === 'min' ? max[arr.eixo]! - mmParaMetros(r.totalMm) : min[arr.eixo]!;
    const novoMax = arr.face === 'max' ? min[arr.eixo]! + mmParaMetros(r.totalMm) : max[arr.eixo]!;
    min[arr.eixo] = novoMin;
    max[arr.eixo] = novoMax;
    v.previewFacePeca(arr.indice, arr.eixo, novoMin, novoMax);
    if (r.alvo !== null) {
      const pos = arr.face === 'max' ? novoMax : novoMin;
      guias = [{ eixo: arr.eixo, tipo: r.alvo.tipo === 'face' || r.alvo.tipo === 'espaco_borda' ? 'encosta' : 'alinha', posicaoM: pos }];
      caixaGuia = uniao({ min, max }, r.alvo.caixaM);
    } else if (r.travado === true) {
      const pos = arr.face === 'max' ? novoMax : novoMin;
      guias = [{ eixo: arr.eixo, tipo: 'encosta', posicaoM: pos }];
    }
  }
  v.definirGuiasEncaixe(guias, caixaGuia);
  v.definirAlcasPeca({ min, max, moverEixo: arr.moverEixo });
}
