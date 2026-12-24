import type { DxfNoteText } from './dxfNotes.ts';
import type { DxfPoint } from './dxf.ts';
/** Camada dos símbolos de piso antiderrapante na planta exportada em DXF. */
export declare const DXF_LAYER_ANTISLIP = "PISO_ANTIDERRAPANTE";
export interface DxfAntiSlipChamada {
    centro: DxfPoint;
    raio: number;
    ancora: DxfPoint;
    numero: number;
    fonte: number;
}
export interface DxfAntiSlipSymbol {
    at: DxfPoint;
    classe: string;
    radius: number;
    chamada?: DxfAntiSlipChamada;
}
/** Polígonos (círculos) dos símbolos de piso antiderrapante para a camada dedicada. */
export declare function shapesAntiSlip(items: readonly DxfAntiSlipSymbol[]): Array<{
    layer: string;
    pts: DxfPoint[];
    closed?: boolean;
}>;
/** Textos dos símbolos de piso antiderrapante ("PAI", a classe e o número da chamada) na mesma camada. */
export declare function textsAntiSlip(items: readonly DxfAntiSlipSymbol[]): DxfNoteText[];
