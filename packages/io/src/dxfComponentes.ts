import { classeDoComponenteEletroduto, conjuntoSimbolosAtivo, ehFamiliaPlacaDePlanta, isComponent, planGraphicsOf, type Component, type Id, type Project } from '@hestia/model';
import { geometriaConexaoPlanta, pegadaDoComponente, simbolosDoComponenteNoConjunto, type PrimitivoResolvido, type SimboloResolvido } from '@hestia/engine';
import type { DxfPoint } from './dxf.ts';
import type { DxfPolylineEntity, DxfTextEntity } from './dxfDoc.ts';
import type { DxfHatchEntity } from './dxfHatch.ts';

/**
 * Camada dos componentes colocados no projeto (`Component`, móveis e equipamentos): o contorno em planta de cada peça
 * não vazia, unido pela pegada do componente, ou o símbolo 2D quando o conjunto de símbolos ativo tem um desenho que
 * substitui a geometria. A malha em si não entra no DXF da planta.
 */
export const DXF_LAYER_COMPONENTE = 'COMPONENTES';

/** Cor ACI da camada dos componentes: 3, o verde. */
const COMPONENT_COLOR = 3;
/** Segmentos do círculo e passo do arco (graus) do símbolo no DXF: determinísticos, como na planta. */
const PONTOS_CIRCULO = 32;
const PASSO_ARCO_GRAUS = 10;

type DxfComponentHatchEntity = DxfHatchEntity & { points: readonly DxfPoint[]; closed: true; color?: number };
type DxfComponentTextEntity = DxfTextEntity & { points: readonly DxfPoint[]; closed: false; color?: number };
export type DxfComponentEntity = DxfPolylineEntity | DxfComponentHatchEntity | DxfComponentTextEntity;

/** Ponto da pegada (Vec2 do geom) no formato do DXF em planta. */
const pointOf = (q: { x: number; y: number }): DxfPoint => ({ x: q.x, y: q.y });

/** Ângulo de leitura em graus: acompanha a rotação, mas fica em (-90, 90] (texto nunca de cabeça para baixo). */
function anguloLegivel(graus: number): number {
  let r = graus % 180;
  if (r < 0) r += 180;
  if (r > 90 + 1e-9) r -= 180;
  else if (r > 90) r = 90;
  return r === 0 ? 0 : r;
}

interface TransformacaoComponente {
  x: number;
  y: number;
  cos: number;
  sen: number;
  mirrored: boolean;
}

function transformacaoDe(c: Component): TransformacaoComponente {
  return { x: c.x, y: c.y, cos: Math.cos(c.rotation), sen: Math.sin(c.rotation), mirrored: c.mirrored };
}

function pontoMundo(t: TransformacaoComponente, q: readonly [number, number]): DxfPoint {
  const sx = t.mirrored ? -q[0] : q[0];
  return { x: t.x + sx * t.cos - q[1] * t.sen, y: t.y + sx * t.sen + q[1] * t.cos };
}

function pontosDoArco(centro: readonly [number, number], raio: number, inicioRad: number, fimRad: number): Array<[number, number]> {
  const varrido = Math.abs(fimRad - inicioRad);
  const passos = Math.max(2, Math.ceil((varrido * 180) / Math.PI / PASSO_ARCO_GRAUS));
  const out: Array<[number, number]> = [];
  for (let i = 0; i <= passos; i++) {
    const a = inicioRad + ((fimRad - inicioRad) * i) / passos;
    out.push([centro[0] + raio * Math.cos(a), centro[1] + raio * Math.sin(a)]);
  }
  return out;
}

function escreverPrimitivo(
  prim: PrimitivoResolvido,
  layer: string,
  t: TransformacaoComponente,
  rotacaoGraus: number,
  out: DxfComponentEntity[],
  tracejado = false,
): void {
  const dashed = tracejado ? { dashed: true } : {};
  switch (prim.tipo) {
    case 'linha': {
      const points = [pontoMundo(t, prim.de), pontoMundo(t, prim.ate)];
      out.push({ kind: 'polyline', layer, points, closed: false, color: COMPONENT_COLOR, ...dashed });
      return;
    }
    case 'polilinha': {
      const points = prim.pontos.map((q) => pontoMundo(t, q));
      out.push({ kind: 'polyline', layer, points, closed: prim.fechada, color: COMPONENT_COLOR, ...dashed });
      return;
    }
    case 'circulo': {
      const points: DxfPoint[] = [];
      for (let i = 0; i < PONTOS_CIRCULO; i++) {
        const a = (2 * Math.PI * i) / PONTOS_CIRCULO;
        const local: [number, number] = [prim.centro[0] + prim.raio * Math.cos(a), prim.centro[1] + prim.raio * Math.sin(a)];
        points.push(pontoMundo(t, local));
      }
      out.push({ kind: 'polyline', layer, points, closed: true, color: COMPONENT_COLOR, ...dashed });
      return;
    }
    case 'arco': {
      const points = pontosDoArco(prim.centro, prim.raio, prim.inicioRad, prim.fimRad).map((q) => pontoMundo(t, q));
      out.push({ kind: 'polyline', layer, points, closed: false, color: COMPONENT_COLOR, ...dashed });
      return;
    }
    case 'mascara': {
      const points = prim.pontos.map((q) => pontoMundo(t, q));
      if (prim.preenchimento) {
        out.push({
          kind: 'hatch',
          layer,
          loops: [points],
          pattern: 'SOLID',
          solid: true,
          points,
          closed: true,
          color: COMPONENT_COLOR,
        });
      }
      if (prim.borda) {
        out.push({ kind: 'polyline', layer, points, closed: true, color: COMPONENT_COLOR });
      }
      return;
    }
    case 'texto': {
      const at = pontoMundo(t, prim.posicao);
      out.push({
        kind: 'text',
        layer,
        at,
        height: prim.altura,
        text: prim.texto,
        rotation: anguloLegivel(rotacaoGraus),
        centered: true,
        color: COMPONENT_COLOR,
        points: [at],
        closed: false,
      });
      return;
    }
  }
}

function entidadesDoSimbolo(simbolos: readonly SimboloResolvido[], comp: Component, layer: string, out: DxfComponentEntity[], tracejado = false): void {
  const t = transformacaoDe(comp);
  const rotacaoGraus = (comp.rotation * 180) / Math.PI;
  for (const s of simbolos) {
    for (const prim of s.primitivos) escreverPrimitivo(prim, layer, t, rotacaoGraus, out, tracejado);
  }
}

function escalaDaPlanta(p: Project, levelId: Id): number {
  try {
    const s = planGraphicsOf(p, levelId).scale;
    return Number.isFinite(s) && s > 0 ? s : 100;
  } catch {
    return 100;
  }
}

/**
 * Entidades R2000 dos componentes do nível: uma polilinha fechada por anel da pegada (contorno e furos), na camada
 * `COMPONENTES` (`layer`), em ordem determinística de `id`. Componente cujo conjunto de símbolos ativo tem desenho de
 * planta que substitui a geometria sai com os primitivos do desenho (traços e preenchimentos na cor do traço) no lugar
 * da pegada. A cor vai na própria entidade (código 62), verde. Componente sem pegada nem desenho não desenha nada.
 * `hidden` (planta de disciplina, decisão 0060 §7): os ids ocultos na vista não saem.
 */
export function dxfComponentEntities(p: Project, levelId: Id, layer = DXF_LAYER_COMPONENTE, hidden?: ReadonlySet<Id>): DxfComponentEntity[] {
  const components = Object.values(p.elements)
    .filter((e): e is Component => isComponent(e) && e.levelId === levelId && !p.componentFamilies?.[e.familyId]?.luz && !ehFamiliaPlacaDePlanta(p.componentFamilies?.[e.familyId]) && !hidden?.has(e.id))
    .sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  const out: DxfComponentEntity[] = [];
  const conjunto = conjuntoSimbolosAtivo(p);
  const escala = escalaDaPlanta(p, levelId);
  for (const comp of components) {
    const familia = p.componentFamilies?.[comp.familyId];
    const tracejado = classeDoComponenteEletroduto(comp, familia) === 'piso';
    const resolvidos = simbolosDoComponenteNoConjunto(p, comp, conjunto, escala);
    const visiveis = (resolvidos ?? []).filter((s) => s.vistas.includes('planta') && s.plano === 'xy');
    const substitui = visiveis.some((s) => s.substituiGeometria);
    if (!substitui) {
      // Conexões de tubo: o MESMO contorno único da planta (gerador compartilhado), em vez da caixa da pegada.
      const geo = familia?.categoria === 'conexao_tubo' ? geometriaConexaoPlanta(p, comp) : null;
      if (geo?.contorno && geo.contorno.length >= 3) {
        out.push({ kind: 'polyline', layer, points: geo.contorno.map(pointOf), closed: true, color: COMPONENT_COLOR, ...(tracejado ? { dashed: true } : {}) });
      } else {
        for (const poly of pegadaDoComponente(p, comp)) {
          for (const ring of poly) {
            if (ring.length < 3) continue;
            out.push({ kind: 'polyline', layer, points: ring.map(pointOf), closed: true, color: COMPONENT_COLOR, ...(tracejado ? { dashed: true } : {}) });
          }
        }
      }
    }
    if (visiveis.length > 0) entidadesDoSimbolo(visiveis, comp, layer, out, tracejado);
  }
  return out;
}
