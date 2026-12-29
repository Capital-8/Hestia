export * from './dxf.ts';
export * from './dxfDoc.ts';
export * from './dxfHatch.ts';
export { parseDxfText, METROS_POR_UNIDADE, type DxfImportResult } from './dxfImport.ts';
export * from './dxfTerreno.ts';
export * from './dxfPlantaTerreno.ts';
export * from './csvPontos.ts';
export * from './simplificarPolilinha.ts';
export * from './dxfGeneric.ts';
export * from './dxfMassa.ts';
export * from './dxfComponentes.ts';
export * from './dxfLuminaria.ts';
export * from './dxfPlacas.ts';
export * from './dxfPreventivo.ts';
export * from './dxfAntiSlip.ts';
export * from './dxfSection.ts';
export * from './dxfSectionNotes.ts';
export * from './ifc/ifcExport.ts';
export { exportarMovelIfc, nomeArquivoIfcMovel } from './ifc/ifcMovelStandalone.ts';
export * from './ifc/ifcHestia.ts';
export * from './ifc/ifcTypes.ts';
export {
  importIfc,
  parseStep,
  aplicarFamiliaAosGenericos,
  aplicarFamiliasAosGenericos,
  chaveReconhecimento,
  reconhecer,
  type AlvoFamiliaGenericos,
  type ConfiancaReconhecimento,
  type EscolhaReconhecimento,
  type EscolhasReconhecimento,
  type GrupoReconhecimento,
  type IfcImportProgress,
  type IfcImportStage,
  type IfcProgressFn,
  type ImportOptions,
  type ImportReport,
  type ImportResult,
  type MedidasReconhecimento,
  type ResultadoReconhecimento,
} from './ifcImport/index.ts';
export * from './dxfNotes.ts';
export * from './dxfSectionMarks.ts';
// Pranchas em PDF vetorial (decisão 0022): escritor sem dependências, uma página por prancha.
export * from './pdf/types.ts';
export { exportSheetsPdf } from './pdf/sheetsPdf.ts';
export { buildPdf, type PdfPageSpec } from './pdf/pdfWriter.ts';
export * from './dxfCheck.ts';
export * from './zip.ts';
export * from './pluginIo.ts';
export {
  PT_IO_PACKAGE,
  EN_IO_PACKAGE,
  ES_IO_PACKAGE,
  DE_IO_PACKAGE,
  FR_IO_PACKAGE,
  IT_IO_PACKAGE,
  PL_IO_PACKAGE,
  dxfLayerName,
  dxfLayerCanonical,
} from './i18n.ts';
// SUPLEMENTOS (Fase D): leitor de zip com limites e pacote `.hestiapkg`.
export * from './zipRead.ts';
export * from './pkg.ts';
export * from './texturasCatalogo.ts';
export * from './dxfPecas.ts';
// Importação de móveis/blocos (skp, glb, gltf, obj, dae, fbx, zip) em Web Worker.
export { importInWorker, type ImportInWorkerOptions, type WorkerFactory, type WorkerLike } from './furniture/importInWorker.ts';
export {
  IMPORT_LIMITS,
  type ImportedModel as FurnitureImportedModel,
  type ImportedMaterial as FurnitureImportedMaterial,
  type ImportCategory as FurnitureImportCategory,
} from './furniture/types.ts';
export * from './notasPadraoArquivo.ts';
