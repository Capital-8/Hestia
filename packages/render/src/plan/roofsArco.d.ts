import { type ResolvedRoof, type RoofLine } from '@hestia/engine';
import { type Project, type Roof } from '@hestia/model';
/**
 * Lados do contorno que levam símbolo próprio (triângulo "define inclinação" e, na planta, seta e percentual): todos,
 * exceto os lados de um trecho curvo (arco amostrado em muitos lados, `edgeGroupsOf`) que não são o do meio do trecho.
 * O trecho curvo tem um símbolo só, no meio, e não um por lado amostrado.
 */
export declare function ladosComSimbolo(roof: Roof): boolean[];
/**
 * Leitura dos trechos curvos de um telhado para o desenho na planta. `deArco`: a linha é divisa entre facetas do mesmo
 * trecho com desvio de direção abaixo de `ARC_TURN_DEG` (geratriz da amostragem, não cumeeira nem espigão), e sai.
 * `comSinal`: a água leva seta e percentual (uma por trecho curvo, na faceta do meio). Sem o projeto (testes e águas
 * soltas), tudo sai como antes.
 */
export declare function arcoDoTelhado(p: Project, r: ResolvedRoof): {
    deArco: (ln: RoofLine) => boolean;
    comSinal: (k: number) => boolean;
};
