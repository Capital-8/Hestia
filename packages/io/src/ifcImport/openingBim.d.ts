import type { OpeningType } from '@hestia/model';
import type { IfcFile } from './ifc.ts';
import type { StepEntity } from './step.ts';
/** Campos de desempenho e fabricante que a importação grava no tipo de porta/janela. */
export type BimFields = Pick<OpeningType, 'manufacturer' | 'solarFactor' | 'fireRating' | 'uValue' | 'acousticRw'>;
/**
 * Índice acústico (Rw, dB) a partir de `AcousticRating`: aceita número puro, `"30 dB"`, `"Rw 32"` e variações com
 * `Rw(C;Ctr)`. Texto sem número (ou sem indicação de Rw/dB) não vira valor.
 */
export declare function acousticRwOf(value: string | number | undefined): number | null;
/**
 * Fabricante (`Pset_ManufacturerTypeInformation`, no tipo) e desempenho do tipo, lidos dos conjuntos do elemento e do
 * tipo. Campo ausente, vazio ou fora da faixa física não entra no tipo.
 * - `fireRating`: `FireRating` de `Pset_WindowCommon` (janela) ou `Pset_DoorCommon` (porta).
 * units-ok: comentário.
 * - `uValue`: `ThermalTransmittance` do mesmo conjunto (W/m²·K).
 * - `acousticRw`: `AcousticRating` do mesmo conjunto (ver `acousticRwOf`).
 * - `solarFactor`: `SolarHeatGainTransmittance` de `Pset_WindowCommon` ou `Pset_DoorWindowGlazingType` (0 a 1).
 */
export declare function bimFieldsOf(f: IfcFile, filler: StepEntity, declared: StepEntity | undefined, kind: 'door' | 'window'): BimFields;
/** Operação de cada `IfcWindowPanelProperties` ligado à janela (ocorrência e tipo), na ordem do arquivo. */
export declare function windowPanelOperations(f: IfcFile, filler: StepEntity, declared: StepEntity | undefined): string[];
/** Painel que abre de fato (não fixo nem de operação indefinida). */
export declare const isOperablePanel: (op: string) => boolean;
/**
 * Lado da dobradiça pela primeira operação de painel que diga direita ou esquerda (`...RIGHT...` = true, como nas portas).
 * `undefined` quando nenhum painel informa o lado: nesse caso o chamador mantém o padrão.
 */
export declare function panelHandOf(operations: string[]): boolean | undefined;
