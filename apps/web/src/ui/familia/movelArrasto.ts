import { definirMedidaFinal } from '@hestia/model';
import {
  alvosDeAlcaDoMovel,
  mmParaMetros,
  novaMedidaDoMovel,
  parametroDaAlcaDoMovel,
  type CaixaMovel,
  type EixoAlca,
  type FaceAlca,
  type MedidaMovel,
  type VisualizadorFamilia,
} from '@hestia/render';
import type { Dict } from '../../editor/i18n.ts';
import { useAvisoDesfazer } from './familiaAvisoDesfazer.ts';
import { useFamilia } from './familiaStore.ts';
import { interpretarMedidaDigitada } from './pecaArrasto.ts';

/*
 * Arrasto das alças globais do móvel inteiro (E11): quando nenhuma peça, espaço ou frente está selecionada na camada
 * Caixa, arrastar as faces externas do cubo envolvente ajusta L, P ou A com grade 10 mm (Shift 1 mm, Alt livre) e
 * grava um único passo de desfazer via `definirMedidaFinal`.
 */

export interface Ponto3 { x: number; y: number; z: number }

export interface ArrastoMovel {
  pid: number;
  eixo: EixoAlca;
  face: FaceAlca;
  param: MedidaMovel;
  centro: Ponto3;
  p0: Ponto3;
  caixa0: CaixaMovel;
  atualMm: number;
  brutoMm: number;
  digitado: string;
  totalMm: number;
  variacaoMm: number;
}

const CHAVE_VCB: Readonly<Record<MedidaMovel, keyof Dict>> = {
  L: 'fame_alca_movel_l',
  P: 'fame_alca_movel_p',
  A: 'fame_alca_movel_a',
};

const arredonda1 = (v: number): number => Math.round(v * 10) / 10;

export function calcularMovelArrasto(
  arr: ArrastoMovel,
  brutoMm: number,
  e: { shiftKey: boolean; altKey: boolean },
): { totalMm: number; variacaoMm: number } {
  const digitado = arr.digitado === '' ? null : interpretarMedidaDigitada(arr.digitado, arr.atualMm);
  if (digitado !== null) {
    const total = Math.min(4000, Math.max(200, arredonda1(digitado)));
    return { totalMm: total, variacaoMm: arredonda1(total - arr.atualMm) };
  }
  const sinal = arr.face === 'max' ? 1 : -1;
  const total = novaMedidaDoMovel(arr.atualMm, sinal * brutoMm, { shift: e.shiftKey, alt: e.altKey });
  return { totalMm: total, variacaoMm: arredonda1(total - arr.atualMm) };
}

export function rotuloMovelArrasto(
  arr: ArrastoMovel,
  tt: (k: keyof Dict, a?: Record<string, string | number>) => string,
): string {
  const sinal = arr.variacaoMm > 0 ? '+' : '';
  const varTxt = `${sinal}${arredonda1(arr.variacaoMm)}`;
  const partes = [
    tt(CHAVE_VCB[arr.param], { var: varTxt, total: arredonda1(arr.totalMm) }),
    arr.digitado === '' ? tt('famf_digite_dica') : `⌨ ${arr.digitado}`,
  ];
  return partes.join(' · ');
}

export function mostrarPreviaMovelArrasto(v: VisualizadorFamilia, arr: ArrastoMovel): void {
  const min = [...arr.caixa0.min] as [number, number, number];
  const max = [...arr.caixa0.max] as [number, number, number];
  const dM = mmParaMetros(arr.variacaoMm);
  if (arr.face === 'max') max[arr.eixo] += dM;
  else min[arr.eixo] -= dM;
  v.definirAlcasPeca(alvosDeAlcaDoMovel({ min, max }));
  v.definirGuiasEncaixe([], { min, max });
}

export function gravarMovelArrasto(
  arr: ArrastoMovel,
  tt: (k: keyof Dict, a?: Record<string, string | number>) => string,
): void {
  if (arr.variacaoMm === 0) return;
  const rotulo = tt(CHAVE_VCB[arr.param], { var: `${arr.variacaoMm > 0 ? '+' : ''}${arredonda1(arr.variacaoMm)}`, total: arredonda1(arr.totalMm) });
  const erro = useFamilia.getState().executar(rotulo, (f) => definirMedidaFinal(f, arr.param, arr.totalMm));
  if (erro === null) {
    useAvisoDesfazer.getState().mostrar(rotulo, () => useFamilia.getState().desfazer());
  }
}

export function iniciouArrastoMovel(
  v: VisualizadorFamilia,
  caixa: CaixaMovel | null,
  eixo: EixoAlca,
  face: FaceAlca,
  pid: number,
  pontoDoAlvo: (v: VisualizadorFamilia, x: number, y: number, centro: Ponto3, eixo: EixoAlca) => Ponto3 | null,
  clientX: number,
  clientY: number,
): ArrastoMovel | null {
  if (caixa === null) return null;
  const c = [
    (caixa.min[0] + caixa.max[0]) / 2,
    (caixa.min[1] + caixa.max[1]) / 2,
    (caixa.min[2] + caixa.max[2]) / 2,
  ];
  c[eixo] = face === 'max' ? caixa.max[eixo] : caixa.min[eixo];
  const centro: Ponto3 = { x: c[0]!, y: c[1]!, z: c[2]! };
  const p0 = pontoDoAlvo(v, clientX, clientY, centro, eixo);
  if (p0 === null) return null;
  const atualMm = Math.max(200, Math.round((caixa.max[eixo] - caixa.min[eixo]) * 1000));
  return {
    pid,
    eixo,
    face,
    param: parametroDaAlcaDoMovel(eixo),
    centro,
    p0,
    caixa0: caixa,
    atualMm,
    brutoMm: 0,
    digitado: '',
    totalMm: atualMm,
    variacaoMm: 0,
  };
}
