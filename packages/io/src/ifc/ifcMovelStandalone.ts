import { createEmptyProject } from '@hestia/model';
import { exportIfc } from './ifcExport.ts';
import type { IfcExportOptions } from './ifcExport.ts';
import { nomeArquivoIfcMovel } from './ifcMovelExport.ts';
import type { IfcGeometry, IfcMovelGeo } from './ifcTypes.ts';

const GEOMETRIA_VAZIA: IfcGeometry = { walls: [], openings: [], floors: [], slabs: [], roofs: [], stairs: [] };

/**
 * Exporta um móvel do editor para IFC4 reutilizando o escritor completo do projeto (`exportIfc`): o móvel entra como
 * `IFCFURNITURE` no primeiro pavimento de um projeto mínimo, com as peças agregadas como partes. Determinístico com
 * `timestamp` fixo (o mesmo padrão de `exportIfc`).
 */
export function exportarMovelIfc(movel: IfcMovelGeo, opts: IfcExportOptions = {}): string {
  const projeto = createEmptyProject(movel.nome || 'Movel');
  return exportIfc(projeto, { ...GEOMETRIA_VAZIA, moveis: [movel] }, opts);
}

/** Nome sugerido para o arquivo `.ifc` do móvel. */
export { nomeArquivoIfcMovel };
