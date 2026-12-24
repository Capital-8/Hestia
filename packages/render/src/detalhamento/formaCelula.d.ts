import type { Lang } from '../i18n.ts';
import { type PapelTraco } from './estilo.ts';
import type { FormaTrechos } from './formaTrechos.ts';
import type { Pincel } from './pincel.ts';
/** Caixa de uma célula da grade em mm de papel (x para a direita, y para baixo a partir do topo da tabela). */
export interface CaixaCelula {
    x0: number;
    y0: number;
    x1: number;
    y1: number;
}
/** Altura de linha (mm) que a forma precisa na tabela: barra reta é baixa; com dobra ou desvio, mais alta. */
export declare function alturaDaForma(f: FormaTrechos | null): number;
/**
 * Forma esquemática da barra dentro da célula da tabela, em VERDADEIRA GRANDEZA angular: a barra desenvolvida no plano
 * da dobra, a cota real de cada trecho (cm inteiro; a soma fecha com o comprimento da posição) e o ângulo de cada dobra.
 * Os comprimentos são comprimidos (raiz) só para caber e os trechos curtos não sumirem; nunca é a projeção de uma vista.
 */
export declare function desenharFormaNaCelula(p: Pincel, f: FormaTrechos | null, box: CaixaCelula, papel?: PapelTraco, lang?: Lang): void;
