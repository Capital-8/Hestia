import type { Familia, Parametro } from '../tipos.ts';

/*
 * Encaixe das caixas de embutir com tomadas e interruptores (ficha elet-caixa-encaixe).
 * A caixa e a peça compartilham a orientação: `em_pe` (padrão, 4×2 em retrato) ou `deitada` (girada 90° no plano da
 * parede, também usada em calha). O parâmetro é de instância, editável nas propriedades; a peça vinculada a uma caixa
 * segue a orientação dela. O motor aplica a rotação à geometria resolvida e às ligações, mantendo os ids e as medidas.
 */

export const PARAM_ORIENTACAO_CAIXA = 'orientacao';
export type OrientacaoCaixa = 'em_pe' | 'deitada';
export const ORIENTACAO_EM_PE: OrientacaoCaixa = 'em_pe';
export const ORIENTACAO_DEITADA: OrientacaoCaixa = 'deitada';

/** Parâmetro de orientação da caixa/peça: enum de instância, padrão em pé. */
export const parametroOrientacaoCaixa: Parametro = {
  id: PARAM_ORIENTACAO_CAIXA,
  nome: 'Orientação da caixa (em pé ou deitada)',
  tipo: 'enum',
  escopo: 'instancia',
  padrao: ORIENTACAO_EM_PE,
  grupo: 'Geometria',
  opcoes: [
    { valor: ORIENTACAO_EM_PE, rotulo: 'Em pé' },
    { valor: ORIENTACAO_DEITADA, rotulo: 'Deitada' },
  ],
};

/** Acrescenta o parâmetro de orientação (se ainda não existe) e a marca de caixa embutida à família. */
export function comOrientacaoECaixa(f: Familia, caixaEmbutida?: '4x2' | '4x4' | 'auto'): Familia {
  return {
    ...f,
    parametros: f.parametros.some((p) => p.id === PARAM_ORIENTACAO_CAIXA) ? f.parametros : [...f.parametros, parametroOrientacaoCaixa],
    ...(caixaEmbutida === undefined ? {} : { caixaEmbutida }),
  };
}

/** Tamanho da caixa embutida de uma peça: o declarado ou `auto` por L (L <= 80 mm = 4×2; acima = 4×4). */
export function tamanhoCaixaEmbutida(f: Pick<Familia, 'caixaEmbutida'>, L?: number): '4x2' | '4x4' | null {
  if (f.caixaEmbutida === undefined) return null;
  if (f.caixaEmbutida === 'auto') return L === undefined ? null : L <= 80 ? '4x2' : '4x4';
  return f.caixaEmbutida;
}
