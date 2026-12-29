import type { DxfNoteText } from './dxfNotes.ts';
import type { DxfPoint } from './dxf.ts';

/** Camada dos símbolos de piso antiderrapante na planta exportada em DXF. */
export const DXF_LAYER_ANTISLIP = 'PISO_ANTIDERRAPANTE';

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

function circle(at: DxfPoint, radius: number, n = 20): DxfPoint[] {
  return Array.from({ length: n }, (_, i) => {
    const a = (i / n) * Math.PI * 2;
    return { x: at.x + Math.cos(a) * radius, y: at.y + Math.sin(a) * radius };
  });
}

/** Polígonos (círculos) dos símbolos de piso antiderrapante para a camada dedicada. */
export function shapesAntiSlip(items: readonly DxfAntiSlipSymbol[]): Array<{ layer: string; pts: DxfPoint[]; closed?: boolean }> {
  const out: Array<{ layer: string; pts: DxfPoint[]; closed?: boolean }> = [];
  for (const s of items) {
    if (!(s.radius > 0)) continue;
    out.push({ layer: DXF_LAYER_ANTISLIP, pts: circle(s.at, s.radius) });
    const c = s.chamada;
    if (!c) continue;
    out.push({ layer: DXF_LAYER_ANTISLIP, pts: circle(c.centro, c.raio) });
    const dx = c.ancora.x - c.centro.x;
    const dy = c.ancora.y - c.centro.y;
    const dist = Math.hypot(dx, dy);
    if (dist > c.raio + 1e-9) {
      const start = { x: c.centro.x + (dx / dist) * c.raio, y: c.centro.y + (dy / dist) * c.raio };
      out.push({ layer: DXF_LAYER_ANTISLIP, pts: [start, c.ancora], closed: false });
    }
  }
  return out;
}

/** Textos dos símbolos de piso antiderrapante ("PAI", a classe e o número da chamada) na mesma camada. */
export function textsAntiSlip(items: readonly DxfAntiSlipSymbol[]): DxfNoteText[] {
  return items.flatMap((s): DxfNoteText[] => {
    const h = Math.max(0.1, s.radius * 0.55);
    const base: DxfNoteText[] = [
      { at: { x: s.at.x, y: s.at.y - h * 0.35 }, text: 'PAI', height: h, rotation: 0, layer: DXF_LAYER_ANTISLIP },
      ...(s.classe ? [{ at: { x: s.at.x, y: s.at.y - s.radius - h * 1.25 }, text: s.classe, height: h * 0.75, rotation: 0, layer: DXF_LAYER_ANTISLIP }] : []),
    ];
    if (s.chamada) {
      base.push({
        at: { x: s.chamada.centro.x, y: s.chamada.centro.y - s.chamada.fonte * 0.35 },
        text: String(s.chamada.numero),
        height: s.chamada.fonte,
        rotation: 0,
        layer: DXF_LAYER_ANTISLIP,
      });
    }
    return base;
  });
}
