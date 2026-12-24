import { type Opening, type OpeningType } from '@hestia/model';
import { type IfcCtx } from './ifcCtx.ts';
import { type PropInput } from './ifcProperties.ts';
/** Operação de porta (IfcDoorTypeOperationEnum). `userDefined` só existe quando `operation` é `USERDEFINED`. */
export interface DoorOperation {
    operation: string;
    userDefined?: string;
}
/**
 * Operação da porta pela família e pelo número de folhas. `flipHand` inverte a dobradiça. Critérios:
 * - duas folhas (`leaves >= 2`) usam o valor de duas folhas da mesma família (`DOUBLE_DOOR_*`), não o de uma;
 * - `double` (duas folhas de giro) = `DOUBLE_DOOR_SINGLE_SWING`; `dblact` (vai-e-vem) = `DOUBLE_SWING_*` com uma folha e
 *   `DOUBLE_DOOR_DOUBLE_SWING` com duas;
 * - `pivot` (eixo vertical no meio da folha, não na lateral) não tem valor no enum: `USERDEFINED` + `PIVOT`;
 * - folha de giro com painel fixo lateral (`sidelights`) = `SWING_FIXED_*`, escolhido pelo lado da dobradiça (o enum não
 *   diz de que lado fica o painel fixo: ambiguidade registrada no relatório);
 * - seccionado (`garage`) = `ROLLINGUP`, o mais próximo no IFC4 (não há seccional); o `PredefinedType` vira `GATE`.
 */
export declare function doorOperationOf(t: Pick<OpeningType, 'plan'> & Partial<Pick<OpeningType, 'leaves' | 'sidelights'>>, flipHand: boolean): DoorOperation;
/** Operação da porta como texto do IFC (ver `doorOperationOf`). */
export declare function doorOperation(t: Parameters<typeof doorOperationOf>[0], flipHand: boolean): string;
/** `PredefinedType` da porta: `GATE` para o portão seccionado de garagem (acesso de veículo), `DOOR` nos demais. */
export declare function doorPredefinedType(t: Pick<OpeningType, 'plan'>): 'DOOR' | 'GATE';
/** Entrada de operação da janela: a família e, para a basculante, a posição do eixo horizontal. */
export type WindowOperationInput = Pick<OpeningType, 'plan'> & Partial<Pick<OpeningType, 'tiltAxis'>>;
/**
 * Operação da janela pela família (IfcWindowPanelOperationEnum), com `flipHand` invertendo a dobradiça. A basculante
 * (`tilt`) é `PIVOTHORIZONTAL` com eixo perto do centro (0,4 a 0,6, padrão 0,5) e `OTHEROPERATION` com eixo deslocado;
 * a veneziana não tem valor próprio e vai como `OTHEROPERATION` (o nome do tipo identifica a família).
 */
export declare function windowOperation(t: WindowOperationInput, flipHand: boolean): string;
/**
 * Operação de cada folha de uma janela com várias folhas. Nas famílias de giro lateral (`hinged`, `louver`) a folha
 * seguinte é espelhada (dobradiça do outro lado); nas demais todas abrem igual.
 */
export declare function windowLeafOperation(t: WindowOperationInput, flipHand: boolean, index: number): string;
/** Divisão de painéis de uma janela (IfcWindowTypePartitioningEnum) e o rótulo quando o valor é `USERDEFINED`. */
export interface WindowPartition {
    partition: string;
    userDefined?: string;
}
/**
 * Divisão da janela pelas folhas e pelo caixilho. Grade `n×m` e mais de três folhas não têm valor no enum: `USERDEFINED`
 * com o rótulo da divisão. Bandeira (painel fixo acima de uma folha) = `DOUBLE_PANEL_HORIZONTAL`; com mais folhas, `USERDEFINED`.
 */
export declare function windowPartitionOf(t: Pick<OpeningType, 'leaves'> & Partial<Pick<OpeningType, 'grid' | 'transom'>>): WindowPartition;
/** Divisão de painéis como texto do IFC (ver `windowPartitionOf`). */
export declare function windowPartition(t: Parameters<typeof windowPartitionOf>[0]): string;
/**
 * `IFCWINDOWPANELPROPERTIES` de uma janela: um por folha (B6), com `PanelPosition` da folha e a operação da folha. Janela
 * sem folha ou com uma folha escreve um único painel, como antes. `key` ancora os GlobalIds (`winpanel:<id>` ou
 * `wintypepanel:<tipo>`).
 */
export declare function windowPanels(c: IfcCtx, t: OpeningType, flipHand: boolean, key: string): number[];
/**
 * Fração vidrada estimada do tipo de janela: área do vidro (descontando o caixilho no perímetro e as divisões do `grid`)
 * sobre a área total do vão. É uma estimativa do tipo — o `OpeningType` não guarda a área de vidro medida — e vão livre
 * (sem folha) não tem vidro.
 */
export declare function glazingAreaFraction(t: OpeningType): number | null;
/**
 * Fração vidrada estimada da porta com vidro: `glassRatio` é a fração da altura da folha ocupada pelo vidro (a partir do
 * topo), e a folha ocupa a altura do vão menos a bandeira. Estimativa de altura apenas (a largura não entra).
 */
export declare function doorGlazingAreaFraction(t: OpeningType, height: number): number | null;
/** Sufixo da chave e do GlobalId do tipo de porta espelhado (mão invertida), à la Lapin: a mão é do tipo no IFC. */
export declare const MIRRORED_SUFFIX = "#mirrored";
/**
 * Tipo da abertura (`IFCDOORTYPE`/`IFCWINDOWTYPE`), um por tipo do projeto (e um espelhado para a porta de mão invertida): operação e `PredefinedType` da porta, e
 * divisão de painéis da janela. O IFC4 não tem `Operation` no `IFCWINDOWTYPE`; a operação da janela vai nas
 * `IFCWINDOWPANELPROPERTIES` do tipo (`HasPropertySets`), uma por folha, como o formato prevê.
 */
export declare function openingTypeEntity(c: IfcCtx, t: OpeningType, mirrored?: boolean): number;
/** `IFCRELDEFINESBYTYPE` de cada tipo de abertura com as instâncias escritas. */
export declare function addTypeRelations(c: IfcCtx): void;
/**
 * `Pset_DoorCommon`/`Pset_WindowCommon` com os tipos de medida do template IFC4 (ADD2): `Reference` é o código do TIPO
 * (IfcIdentifier; sem código, o nome do tipo), `IsExternal` (parede hospedeira externa) e, quando o tipo informa,
 * `FireRating`, `ThermalTransmittance` (IfcThermalTransmittanceMeasure) e `AcousticRating`. `GlazingAreaFraction` (ratio
 * positivo) sai na janela e na porta com vidro. O fator solar não está aqui: ver `openingGlazingProps`.
 */
export declare function openingCommonProps(o: Opening, t: OpeningType, external: boolean): Array<[string, PropInput]>;
/**
 * `Pset_DoorWindowGlazingType` da janela: `SolarHeatGainTransmittance` (IfcNormalisedRatioMeasure). O pset está no
 * template IFC4 com `ApplicableEntity` IfcDoor e IfcWindow, mas o Hestia só guarda o fator solar de janelas.
 */
export declare function openingGlazingProps(t: OpeningType): Array<[string, PropInput]>;
