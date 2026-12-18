import {
  FAMILIA_PISO_ANTIDERRAPANTE,
  classePisoAntiderrapanteDe,
  desenharChamadaPreventivo,
  itensLegendaPreventivo,
  type GraphicsCategory,
  type Id,
  type Project,
} from '@hestia/model';
import { labelPoint, planFootprint, rampFootprint, roomLabelAt } from '@hestia/render';
import { resolveRampsOnLevel, resolveRooms, resolveStairsOnLevel } from '@hestia/engine';
import type { DxfLevelGeometry } from '@hestia/io';

type PisoDxf = NonNullable<DxfLevelGeometry['antiSlip']>;

/** Símbolos de piso antiderrapante no DXF: círculo "PAI", classe e chamada numerada na mesma posição da planta. */
export function antiSlipDxfOf(
  p: Project,
  levelId: Id,
  vg: { escala: number },
  ocultos: ReadonlySet<Id>,
  visivel: (c: GraphicsCategory) => boolean,
  rooms: ReturnType<typeof resolveRooms>,
): PisoDxf {
  const antiSlip: PisoDxf = [];
  const mPorMm = vg.escala / 1000;
  const itensPiso = itensLegendaPreventivo(p, { levelId, lang: p.lang ?? 'pt' }).filter((i) => i.familiaId === FAMILIA_PISO_ANTIDERRAPANTE);
  const numeroPorClasse = new Map(itensPiso.filter((i) => i.tipoId !== undefined).map((i) => [i.tipoId!, i.numero] as const));
  const primeiroNumeroPiso = itensPiso[0]?.numero;
  const marcarPai = (base: { x: number; y: number } | null, classe: string, dyMm: number): void => {
    if (!base) return;
    const at = { x: base.x, y: base.y + dyMm * mPorMm };
    const radius = 2.8 * mPorMm;
    const numeroPiso = numeroPorClasse.get(classe.trim()) ?? primeiroNumeroPiso;
    let chamada: NonNullable<PisoDxf[number]['chamada']> | undefined;
    if (numeroPiso !== undefined) {
      const ancora = { x: at.x + radius * Math.SQRT1_2, y: at.y - radius * Math.SQRT1_2 };
      const des = desenharChamadaPreventivo({}, { ancora: [ancora.x, ancora.y], escala: vg.escala, numero: numeroPiso, corTinta: '#16181c' });
      chamada = {
        centro: { x: des.centro[0], y: des.centro[1] },
        raio: (des.raioMm * vg.escala) / 1000,
        ancora,
        numero: numeroPiso,
        fonte: (2.2 * vg.escala) / 1000,
      };
    }
    antiSlip.push({ at, classe, radius, ...(chamada ? { chamada } : {}) });
  };
  if (visivel('room')) {
    for (const r of rooms) {
      const el = p.elements[r.roomId];
      if (el?.kind !== 'room') continue;
      const classe = classePisoAntiderrapanteDe(el);
      if (classe !== undefined) marcarPai(el.labelPosition ?? roomLabelAt(r) ?? el.point, classe, -5.5);
    }
  }
  if (visivel('stair')) {
    for (const s of resolveStairsOnLevel(p, levelId)) {
      if (ocultos.has(s.id)) continue;
      const el = p.elements[s.id];
      if (el?.kind !== 'stair') continue;
      const classe = classePisoAntiderrapanteDe(el);
      if (classe !== undefined) marcarPai(labelPoint(planFootprint(s)), classe, -8);
    }
  }
  if (visivel('ramp')) {
    for (const rr of resolveRampsOnLevel(p, levelId)) {
      if (ocultos.has(rr.id)) continue;
      const el = p.elements[rr.id];
      if (el?.kind !== 'ramp') continue;
      const classe = classePisoAntiderrapanteDe(el);
      if (classe !== undefined) marcarPai(labelPoint(rampFootprint(rr)), classe, -8);
    }
  }
  return antiSlip;
}
