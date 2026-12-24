import type { CurvaNivelTN } from '@hestia/engine';
import { type Project, type Terrain, type TerrainTextFamily } from '@hestia/model';
import type { LabelOp } from './types.ts';
/** Corpo do texto dos rótulos de cota, em mm de papel. */
export declare const COTA_TEXTO_MM = 1.8;
type Pt = {
    x: number;
    y: number;
};
/** Ângulo do texto (graus), sempre legível: de −90 (exclusive) a 90. */
export declare function anguloLegivel(dx: number, dy: number): number;
/** Texto da cota exibida (z do projeto + cota zero da localização) pela unidade do projeto. */
export declare function textoDaCota(p: Project, z: number): string;
/** Rótulo do ponto cotado: o valor ao lado da cruz. */
export declare function rotuloDeCota(p: Project, at: Pt, z: number, escala: number, fam?: TerrainTextFamily): LabelOp;
/** Cota exibida com prefixo, unidade e casas da família. */
export declare function textoDaFamilia(p: Project, z: number, f: TerrainTextFamily): string;
/** Cor, negrito, itálico e fonte da família no rótulo (só o que a família define). */
export declare function estiloDaFamilia(f: TerrainTextFamily): Pick<LabelOp, 'color' | 'bold' | 'italic' | 'fontFamily'>;
/**
 * Rótulos de curva: onde cada linha de rótulo do terreno (x1, y1, x2, y2) cruza uma curva mestra, o valor da cota, centrado no cruzamento e
 * alinhado à curva (o segmento cruzado). Recebe só as curvas mestras do terreno, já vindas do kernel.
 */
export declare function rotulosDeCurva(p: Project, t: Terrain, mestras: readonly CurvaNivelTN[], escala: number, ocupados?: OcupadoRotulo[]): LabelOp[];
/** Espaço mínimo entre dois rótulos automáticos da mesma curva (mm de papel). */
export declare const ROTULO_AUTO_ESPACO_MM = 90;
/** Disco que um rótulo já colocado ocupa (coordenadas do modelo), para os automáticos o evitarem. */
export interface OcupadoRotulo {
    at: Pt;
    r: number;
}
/** Disco de um rótulo: a metade da largura estimada do texto (mais uma folga de meio corpo) em metros do modelo. */
export declare function discoDoRotulo(texto: string, fontMm: number, escala: number, at: Pt): OcupadoRotulo;
/**
 * Rótulos automáticos de cota nas curvas mestras do terreno (tipo com `rotularCurvas`): em uma de cada `rotularCada` cotas mestras distintas, um ou mais
 * por curva, espaçados por `ROTULO_AUTO_ESPACO_MM` de papel (mais curvas longas, mais rótulos; curvas curtas demais para o texto não levam nenhum).
 * Cada rótulo fica sobre um trecho quase reto da própria curva, alinhado a ele, e não pode tocar outro (os `ocupados` incluem os das linhas de rótulo
 * manuais). A distância é em mm de papel, então a quantidade acompanha a escala da vista. Determinístico: mesma entrada, mesma saída.
 */
export declare function rotulosAutomaticosDeCurva(p: Project, t: Terrain, mestras: readonly CurvaNivelTN[], escala: number, cada: number, ocupados: OcupadoRotulo[]): LabelOp[];
export {};
