import type { Familia } from '@hestia/model';
import type { ResolucaoFamilia } from '@hestia/engine';
import type { PropInput } from './ifcProperties.ts';
/** `PredefinedType` da ocorrência: o da família, o da tabela por id ou o genérico da classe. */
export declare function predefinidoDoComponente(familia: Familia | undefined, classe: string): string | undefined;
/** Classe do `IfcTypeObject` para a classe da ocorrência (sem tipo IFC, `undefined`). */
export declare function tipoIfcDaClasse(classe: string): string | undefined;
/** Nome do `Pset_*TypeCommon` da classe, ou `undefined` quando não há conjunto padrão. */
export declare function psetComumDaClasse(classe: string): string | undefined;
/**
 * Propriedades do `Pset_*TypeCommon`: `Reference` é o id da família (IfcIdentifier); os diâmetros nominais vêm do meio
 * resolvido em milímetros e só entram nas classes em que o IFC4 os define (tubo, conexão de tubo e válvula).
 */
export declare function propriedadesComuns(classe: string, familia: Familia, res: ResolucaoFamilia): Array<[string, PropInput]>;
