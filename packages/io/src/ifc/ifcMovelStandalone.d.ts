import type { IfcExportOptions } from './ifcExport.ts';
import { nomeArquivoIfcMovel } from './ifcMovelExport.ts';
import type { IfcMovelGeo } from './ifcTypes.ts';
/**
 * Exporta um móvel do editor para IFC4 reutilizando o escritor completo do projeto (`exportIfc`): o móvel entra como
 * `IFCFURNITURE` no primeiro pavimento de um projeto mínimo, com as peças agregadas como partes. Determinístico com
 * `timestamp` fixo (o mesmo padrão de `exportIfc`).
 */
export declare function exportarMovelIfc(movel: IfcMovelGeo, opts?: IfcExportOptions): string;
/** Nome sugerido para o arquivo `.ifc` do móvel. */
export { nomeArquivoIfcMovel };
