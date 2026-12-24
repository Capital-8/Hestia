import { type Component, type DadosPlacaDesenho, type FonteDeLuz } from '@hestia/model';
import { type IfcCtx } from './ifcCtx.ts';
import { type PropValue } from './ifcProperties.ts';
/** Property set dos dados próprios da placa de sinalização (conteúdo, textos, tecnologia, tamanho e altura). */
export declare const PSET_PLACA = "Hestia_Placa";
/** Property set dos dados próprios dos itens do preventivo (número da chamada e anotação de emergência). */
export declare const PSET_PREVENTIVO = "Hestia_Preventivo";
/** Propriedades da placa para o IFC: conteúdo, textos, modo, tecnologia, face, montagem, tamanho, altura e anotação. */
export declare function propriedadesDaPlaca(d: DadosPlacaDesenho, numeroChamada?: number): Array<[string, PropValue]>;
/** Property set próprio da luminária (`LUMINARIA §5 L6`): fluxo, temperatura, feixe, fontes e sombra. */
export declare const PSET_LUZ = "Pset_LightFixtureTypeCommon";
/** Propriedades da luminária: referência da família/tipo e a fotometria efetiva da instância (lm, K, °). */
export declare function propriedadesDaLuz(comp: Component, luz: FonteDeLuz): Array<[string, PropValue]>;
/** Componentes do projeto, depois dos elementos nativos e dos importados, contidos no pavimento pelo exportador. */
export declare function addComponents(c: IfcCtx): void;
