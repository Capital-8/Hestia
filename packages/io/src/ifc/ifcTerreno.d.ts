import { type Project } from '@hestia/model';
import { type IfcCtx } from './ifcCtx.ts';
import type { IfcGeometry } from './ifcTypes.ts';
/**
 * Terreno no IFC4 (A.7 do plano do terreno): um `IFCGEOGRAPHICELEMENT` de tipo `TERRAIN` por terreno, com a malha da superfície PROPOSTA (sem saia nem
 * base) em `IFCTRIANGULATEDFACESET`, contido no `IFCSITE` (e não num pavimento). A malha vem do kernel (consulta `terreno_malha`) já resolvida em
 * `geo.terrenos`; este módulo não calcula geometria. Quando o montador entrega `partes` separadas por `regiaoId`, cada região recebe seu próprio face set,
 * estilo de superfície (`IFCSTYLEDITEM`) e associação de material (`IFCMATERIAL` / `IFCMATERIALCONSTITUENTSET`). As cotas saem como no projeto (z do projeto,
 * como as dos pavimentos); a altitude real da cota 0 vai em `RefElevation` do `IFCSITE`. Sem `geo.terrenos` (kernel não pronto) o terreno NÃO sai e o
 * exportador avisa, sem falhar.
 */
/** Aviso de exportação: o terreno ficou fora do arquivo porque o kernel não deu a malha. */
export declare function avisoTerrenoSemKernel(c: IfcCtx, nome: string): void;
/** `RefElevation` do `IFCSITE`: a altitude real da cota 0 do projeto (`localizacao.cotaZero`); sem localização fica omitida. */
export declare const refElevationDoSitio: (p: Project) => string;
/** Terrenos do projeto como `IFCGEOGRAPHICELEMENT` (`TERRAIN`) sob o `IFCSITE` (`site`: id e colocação); sem malha do kernel, só o aviso. */
export declare function addTerrenos(c: IfcCtx, geo: IfcGeometry, site: {
    id: number;
    place: number;
}): void;
