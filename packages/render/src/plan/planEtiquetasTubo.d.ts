import { type Project } from '@hestia/model';
import type { Vec2 } from '@hestia/geom';
import type { EtiquetaMep } from './planEtiquetasMep.ts';
import type { CaixaRotulo } from './roofsRotulos.ts';
import type { LabelOp } from './types.ts';
/** Trecho reto a que cada etiqueta de tubo pertence (o rótulo guardado em cache é o mesmo objeto). */
export declare const TRECHO_DO_ROTULO: WeakMap<LabelOp, {
    a: Vec2;
    b: Vec2;
}>;
/** Paredes e o eixo de cada tubo do nível, com a largura desenhada. */
export declare function caixasDeParedesETubos(p: Project, levelId: string): CaixaRotulo[];
/** Trechos seguidos, alinhados e com o mesmo texto (DN e cota) levam uma etiqueta só: a do trecho mais comprido. */
export declare function unirTrechosIguais(itens: readonly EtiquetaMep[]): EtiquetaMep[];
/** Une os trechos repetidos (`unir`: falso quando o usuário escolheu as etiquetas, que então saem em todos os trechos) e diz o que a etiqueta de tubo não pode cobrir nem cruzar. */
export declare function comoEtiquetasDeTubo(p: Project, levelId: string, escala: number, itens: readonly EtiquetaMep[], unir?: boolean): EtiquetaMep[];
