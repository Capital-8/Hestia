import { type GraphicsCategory, type Id, type Project, type SheetViewport } from '@hestia/model';
import type { EixoDeRede } from '../model3d/scene3d.ts';
import type { ViewportParts } from './types.ts';
import type { CenaVetorial } from './vista3d.ts';
/** Tinta do desenho impresso, o mesmo tom da planta em papel. */
export declare const TINTA = "#16181c";
/** Categorias que ficam fora do isométrico de instalações (o edifício como contexto não esconde os tubos). */
export declare const CATEGORIAS_DO_EDIFICIO: readonly GraphicsCategory[];
/** O projeto tem alguma instalação (tubulação, aparelho, dispositivo ou equipamento MEP)? */
export declare function temInstalacoes(p: Project): boolean;
/** A vista 3D está numa prancha de instalações (pela disciplina, por planta MEP ou por legenda/tabela/diagrama nela)? */
export declare function emPranchaDeInstalacoes(p: Project, viewportId: Id): boolean;
export declare const ehDeRede: (p: Project, e: Project["elements"][string]) => boolean;
/**
 * Eixos dos tubos, eletrodutos e conexões em coordenadas da cena. O isométrico de instalações é unifilar: um cilindro liso não
 * tem arestas ao longo do comprimento, então sem o eixo o tubo não apareceria no papel.
 */
export declare function eixosDasRedes(p: Project): EixoDeRede[];
/** Um segmento de rede já em mm de papel. */
export interface RedeNoPapel {
    cor: string;
    dn: number | null;
    x0: number;
    y0: number;
    x1: number;
    y1: number;
}
/** Projeta os eixos das redes (isométrico) no quadro da vista; vazio nas demais vistas. */
export declare function redesDaCenaVista3d(cena: CenaVetorial, p: Project, vp: SheetViewport): RedeNoPapel[];
/** Traços coloridos das redes e o diâmetro de cada trecho que tenha espaço, sem textos sobrepostos. */
export declare function acrescentarRedes(out: ViewportParts, redes: readonly RedeNoPapel[], vp: SheetViewport): ViewportParts;
