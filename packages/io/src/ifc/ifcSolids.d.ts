import { StepWriter } from './ifcStep.ts';
import type { IfcPlane, IfcPoint, IfcPolygon, IfcPrism, IfcRing } from './ifcTypes.ts';
import { type Lang } from '../i18n.ts';
/** Retângulo `width` × `thickness` centrado na origem do sistema local (x ao longo do eixo do vão, y na espessura). */
export declare function rectOf(width: number, thickness: number): IfcPolygon;
/** Anel sem vértices repetidos (consecutivos) nem o de fechamento. Menos de 3 vértices: devolve vazio. */
export declare function cleanRing(ring: IfcRing): IfcRing;
/** Área absoluta do anel (em metros quadrados). */
export declare const ringArea: (ring: IfcRing) => number;
/** Centro do anel (média dos vértices), em planta. */
export declare function ringCentroid(ring: IfcRing): IfcPoint;
/** Direção unitária do centro do primeiro ao do último anel da cadeia; null quando os centros coincidem. */
export declare function ringChainDirection(rings: readonly IfcRing[]): IfcPoint | null;
/** Passo mediano entre os centros de anéis consecutivos (m); null quando não há dois passos. */
export declare function ringChainStep(rings: readonly IfcRing[]): number | null;
/** Polígono limpo: contorno externo anti-horário, furos horários. Anéis sem área saem. */
export declare function normalizePolygon(polygon: IfcPolygon): IfcPolygon;
/** Coordenada de um plano no ponto (x, y). */
export declare const planeZ: (pl: IfcPlane, p: IfcPoint) => number;
/** Plano em cota local (relativa ao nível de `elev`). */
export declare const localPlane: (pl: IfcPlane, elev: number) => IfcPlane;
/** Entidade IFCDIRECTION. */
export declare function direction(w: StepWriter, x: number, y: number, z: number): number;
/** Entidade IFCAXIS2PLACEMENT3D: origem e, opcional, a direção de X. */
export declare function axis3(w: StepWriter, loc: readonly [number, number, number], refDir?: IfcPoint): number;
/** IFCLOCALPLACEMENT relativo a `relTo` (null = raiz do arquivo). */
export declare function localPlacement(w: StepWriter, relTo: number | null, loc: readonly [number, number, number], refDir?: IfcPoint): number;
/**
 * Sólido por extrusão vertical do polígono: começa em `zBase` (cota local) e sobe `depth`. `origin` é a origem do
 * posicionamento do sólido (padrão, zero); o polígono fica nas coordenadas do posicionamento.
 */
export declare function extrudeSolid(w: StepWriter, polygon: IfcPolygon, zBase: number, depth: number): number;
/**
 * Sólido por extrusão ao longo de um eixo 3D arbitrário (usado para vigas I/T no eixo longitudinal).
 */
export declare function extrudeHorizontalProfile(w: StepWriter, profileRing: IfcRing, origin: readonly [number, number, number], axisDir: readonly [number, number, number], refDir: readonly [number, number, number], depth: number): number;
/** Mapa de planta da parede inclinada: (x, y) do vértice vertical na cota z acima da base. */
export type TiltPlanMap = (x: number, y: number, z: number) => [number, number];
/**
 * Parede reta inclinada: perfil = contorno na base (mapa z=0) e extrusão oblíqua até a cota `height`. A direção é a do
 * deslocamento do topo do primeiro vértice (o cisalhamento é uniforme na reta), normalizada; a profundidade é medida
 * ao longo dela (height / cosθ). Volume = área da base × height.
 */
export declare function tiltExtrudeSolid(w: StepWriter, polygon: IfcPolygon, map: TiltPlanMap, zBase: number, height: number): number;
/** Parede em arco inclinada: IFCFACETEDBREP com a base (z=0) e o topo (z=height) mapeados vértice a vértice e laterais em triângulos (partidas nas cotas `zsMid` da junção exata, J4). */
export declare function tiltBrepSolid(w: StepWriter, polygon: IfcPolygon, map: TiltPlanMap, zBase: number, height: number, lang?: Lang, zsMid?: readonly number[]): number;
/** Sólido fechado de faces triangulares (IFCFACETEDBREP): cada triângulo é uma face, com as normais para fora na ordem dada. */
export declare function brepDeTriangulos(w: StepWriter, tris: ReadonlyArray<readonly [P3, P3, P3]>): number;
/** Ponto 3D, com a cota já calculada no plano. */
export interface P3 {
    x: number;
    y: number;
    z: number;
}
/**
 * Sólido de faces planas (IFCFACETEDBREP) entre o plano de topo e o de fundo, em cota local. Contorno externo
 * anti-horário e furos horários, pela regra da mão direita: as normais saem do sólido. Topo e fundo são as faces
 * com furos; cada aresta de anel vira um quadrilátero vertical (ou inclinado, se o topo é inclinado).
 */
export declare function brepSolid(w: StepWriter, polygon: IfcPolygon, top: IfcPlane, bottom: IfcPlane, lang?: Lang): number;
/**
 * Representação do corpo do produto a partir de prismas (IFCSHAPEREPRESENTATION no contexto `ctx`, dentro de
 * IFCPRODUCTDEFINITIONSHAPE). Todos de cota constante: extrusões (`SweptSolid`); senão, malhas de faces planas
 * (`Brep`) para todos. Prismas sem área ou sem espessura saem. `elev` é a cota do nível do dono (geometria em cota local).
 */
export declare function prismsShape(w: StepWriter, ctx: number, prisms: readonly IfcPrism[], elev: number, lang?: Lang): number;
/**
 * Representação do corpo de um produto: IFCSHAPEREPRESENTATION no contexto `ctx` (tipo `SweptSolid` ou `Brep`) dentro de
 * IFCPRODUCTDEFINITIONSHAPE. Devolve o id da definição de forma.
 */
export declare function bodyShape(w: StepWriter, ctx: number, type: 'SweptSolid' | 'Brep' | 'Clipping', items: readonly number[]): number;
