import { type IfcCtx } from './ifcCtx.ts';
import type { IfcMovelGeo } from './ifcTypes.ts';
/** Móveis exportados: pai `IFCFURNITURE` contido no pavimento, partes agregadas por `IFCRELAGGREGATES`. */
export declare function addMoveisExportados(c: IfcCtx, moveis: readonly IfcMovelGeo[] | undefined): void;
/** Nome do arquivo IFC do móvel: mantém o nome dado e troca a extensão por `.ifc`. */
export declare function nomeArquivoIfcMovel(nome: string): string;
