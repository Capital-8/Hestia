import { type Element, type Id, type Project } from '@hestia/model';
import type { Vec2 } from '@hestia/geom';
/**
 * EXTENSÃO DO MODELO (contrato de ferramentas, regra 3): a caixa em planta (metros) que envolve TUDO o que aparece nas
 * vistas de elevação e de corte, de qualquer tipo de elemento. É a fonte única dos limites da elevação de edifício, do
 * "enquadrar tudo" da planta e das pranchas: ninguém mais calcula caixa só com paredes.
 *
 * `COLETORES` é um `Record<Element['kind'], ...>`: um kind novo em `Element` sem linha aqui não compila. Cada linha diz se
 * o kind entra na extensão (`entra: true`, com a função que devolve os pontos dele em planta) ou, com o motivo escrito,
 * por que não entra (hoje: o que o desenho de elevação ainda não mostra).
 */
export interface CaixaPlano {
    minX: number;
    minY: number;
    maxX: number;
    maxY: number;
}
type Pontos = Vec2[];
/** Os kinds que entram na extensão e os que não entram (com o motivo), para o teste-guarda e para a documentação. */
export declare const KINDS_NA_EXTENSAO: Readonly<Record<Element['kind'], {
    entra: boolean;
    motivo?: string;
}>>;
/** Kinds do sítio (não são a obra): o terreno e suas regiões. O lote já não entra na extensão. */
export declare const KINDS_DO_TERRENO: ReadonlySet<Element['kind']>;
/** O elemento faz parte da obra (entra na extensão e não é terreno, região de terreno nem lote)? */
export declare const ehDaObra: (e: Element) => boolean;
/** Pontos em planta de tudo o que entra na extensão (do nível dado, ou do modelo inteiro sem nível). */
export declare function pontosDaExtensao(p: Project, levelId?: Id, soObra?: boolean): Pontos;
/**
 * Caixa em planta (m, sem folga) de TODOS os elementos que aparecem em corte e elevação: paredes, esquadrias, pisos,
 * lajes, forros, telhados, escadas, rampas e guarda-corpos. Com `levelId`, só os daquele nível; sem ele, o modelo todo.
 * Null quando nada entra (modelo ou nível sem elemento desenhável).
 */
export declare function extensaoDoModelo(p: Project, levelId?: Id): CaixaPlano | null;
/**
 * Caixa em planta (m, sem folga) só da OBRA: como `extensaoDoModelo`, mas sem terreno, regiões de terreno e lotes (o que
 * é sítio, não edifício). É a base das elevações automáticas. Null sem nenhum elemento da obra.
 */
export declare function extensaoDaObra(p: Project, levelId?: Id): CaixaPlano | null;
export {};
