import { isComponent, type Component, type Id, type Project } from '@hestia/model';
import { pegadaDoComponente } from '@hestia/engine';
import type { DxfLineEntity, DxfPolylineEntity } from './dxfDoc.ts';

/**
 * Símbolo da luminária na planta (`LUMINARIA §4/§5 L6`): círculo com raios em camada própria `HESTIA_LUMINARIA`.
 * A malha não entra no DXF; o símbolo é desenhado no centro da pegada do componente e gira junto com ele.
 *
 * A camada é fixa (não traduz o nome, como `COMPONENTES`): o arquivo é contrato com outros programas e o leitor
 * `parseDxfText` devolve o círculo e os raios como traços da camada, sem mexer no restante do DXF.
 */
export const DXF_LAYER_LUMINARIA = 'HESTIA_LUMINARIA';

/** Cor ACI da camada: 2, o amarelo (luz). */
export const LUMINARIA_COLOR = 2;

/** Símbolo: raio padrão e limites (m), segmentos do círculo e número de raios. */
const RAIO_PADRAO = 0.15;
const RAIO_MIN = 0.05;
const RAIO_MAX = 0.5;
const SEGMENTOS = 32;
const RAIOS = 8;
/** Comprimento do raio além do círculo, como fração do raio. */
const RAIADO = 0.4;

/** Componentes de família com bloco `luz` (categoria Iluminação) no nível, em ordem determinística de id. */
export function luminariasDoNivel(p: Project, levelId: Id): Component[] {
  return Object.values(p.elements)
    .filter((e): e is Component => isComponent(e) && e.levelId === levelId)
    .filter((comp) => !!p.componentFamilies?.[comp.familyId]?.luz)
    .sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
}

/** Centro e raio do símbolo: a caixa da pegada (metade da maior medida), limitada a uma faixa legível na planta. */
function simboloDe(p: Project, comp: Component): { cx: number; cy: number; raio: number } {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const poly of pegadaDoComponente(p, comp)) {
    for (const ring of poly) {
      for (const q of ring) {
        if (q.x < minX) minX = q.x;
        if (q.y < minY) minY = q.y;
        if (q.x > maxX) maxX = q.x;
        if (q.y > maxY) maxY = q.y;
      }
    }
  }
  if (!Number.isFinite(minX)) return { cx: comp.x, cy: comp.y, raio: RAIO_PADRAO };
  const medida = Math.max(maxX - minX, maxY - minY) / 2;
  return { cx: (minX + maxX) / 2, cy: (minY + maxY) / 2, raio: Math.min(RAIO_MAX, Math.max(RAIO_MIN, medida || RAIO_PADRAO)) };
}

/** Círculo fechado em torno do centro, no plano (x, y). */
function circulo(cx: number, cy: number, raio: number, layer: string): DxfPolylineEntity {
  const points = Array.from({ length: SEGMENTOS }, (_, i) => {
    const ang = (2 * Math.PI * i) / SEGMENTOS;
    return { x: cx + raio * Math.cos(ang), y: cy + raio * Math.sin(ang) };
  });
  return { kind: 'polyline', layer, points, closed: true, color: LUMINARIA_COLOR };
}

/**
 * Entidades da camada `HESTIA_LUMINARIA`: por luminária, o círculo fechado e oito raios que saem da borda para fora,
 * girados com a instância. Sem luminária no nível: lista vazia (o DXF de antes não muda). `hidden` (planta de disciplina,
 * decisão 0060 §7): os ids ocultos na vista não saem.
 */
export function dxfLuminariaEntities(p: Project, levelId: Id, layer = DXF_LAYER_LUMINARIA, hidden?: ReadonlySet<Id>): Array<DxfPolylineEntity | DxfLineEntity> {
  const out: Array<DxfPolylineEntity | DxfLineEntity> = [];
  for (const comp of luminariasDoNivel(p, levelId)) {
    if (hidden?.has(comp.id)) continue;
    const { cx, cy, raio } = simboloDe(p, comp);
    out.push(circulo(cx, cy, raio, layer));
    for (let i = 0; i < RAIOS; i++) {
      const ang = comp.rotation + (2 * Math.PI * i) / RAIOS;
      const cos = Math.cos(ang);
      const sen = Math.sin(ang);
      out.push({
        kind: 'line',
        layer,
        a: { x: cx + raio * cos, y: cy + raio * sen },
        b: { x: cx + raio * (1 + RAIADO) * cos, y: cy + raio * (1 + RAIADO) * sen },
        color: LUMINARIA_COLOR,
      });
    }
  }
  return out;
}
