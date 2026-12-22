// Módulo à parte: `stamp.ts` lê estas constantes ao carregar e `sheet.ts` importa `stamp.ts`.

/** Margens por lado (mm de papel). */
export interface SheetMargins {
  left: number;
  right: number;
  top: number;
  bottom: number;
}

/** Margens das folhas novas: 25 mm à esquerda (encadernação) e 10 mm nos demais lados. */
export const SHEET_BINDING_MARGINS: Readonly<SheetMargins> = { left: 25, right: 10, top: 10, bottom: 10 };

/** Margens efetivas: as por lado, ou a margem única dos arquivos anteriores. */
export function sheetMargins(s: { margin: number; margins?: SheetMargins }): SheetMargins {
  return s.margins ?? { left: s.margin, right: s.margin, top: s.margin, bottom: s.margin };
}
