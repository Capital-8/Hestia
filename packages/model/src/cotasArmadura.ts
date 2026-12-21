import type { Vec2 } from '@hestia/geom';
import { armaduraEfetiva, recobrimentoEfetivo, type ArmaduraElemento, type ArmaduraTipo } from './armadura.ts';
import { isElementoEstrutural, type ElementoEstrutural } from './camposEstruturais.ts';
import { ESTILO_DETALHAMENTO } from './estiloDetalhamento.ts';
import { barrasDoElemento } from './tabelaFerros.ts';
import type { Dimension, Id, Project } from './types.ts';

// ---------------------------------------------------------------------------------------------------------------------
// Cotas de cobrimento e espaçamento
// ---------------------------------------------------------------------------------------------------------------------

export interface OpcoesCotasArmadura {
  /** Modo da vista: seção horizontal do pilar (planta) ou corte/elevação vertical. */
  modo: 'secaoPilar' | 'corte' | 'planta';
  /** Projeção de um ponto 3D do modelo para as coordenadas da vista; ausente usa (x, y) da planta. */
  projetar?: (p: readonly [number, number, number]) => Vec2 | null;
  /** Prefixo dos ids das cotas (para não colidir com cotas do usuário). */
  prefixoId?: string;
}

function tipoDoElemento(project: Project, element: ElementoEstrutural): ArmaduraTipo | undefined {
  switch (element.kind) {
    case 'column': return project.columnTypes?.[element.typeId];
    case 'beam': return project.beamTypes?.[element.typeId];
    case 'footing': return project.footingTypes?.[element.typeId];
    case 'wall': return project.wallTypes[element.typeId] as ArmaduraTipo | undefined;
    case 'slab': return project.slabTypes[element.typeId] as ArmaduraTipo | undefined;
    case 'floor': return project.floorTypes[element.typeId] as ArmaduraTipo | undefined;
  }
}

const cotaArmadura = (
  id: Id, a: Vec2, b: Vec2, offset: number, mode: Dimension['mode'] = 'aligned',
): Dimension => ({
  id,
  a,
  b,
  offset,
  mode,
  unit: 'cm',
  precision: 1,
  showUnit: false,
  textHeight: ESTILO_DETALHAMENTO.texto.corpoMm,
  leader: false,
});

/**
 * Cotas de cobrimento e espaçamento de um elemento estrutural, prontas para entrar como anotações da vista (o mesmo
 * tipo `Dimension` das cotas comuns, com unidade em cm e sem sufixo). Sem armadura gerada no elemento, devolve vazio.
 * Cobrimento = distância da face do concreto à superfície da barra mais externa; espaçamento = entre os eixos das
 * barras nos dois sentidos (no corte, o espaçamento vertical usa o da regra de estribo quando não há dois níveis).
 */
export function cotasArmaduraDoElemento(
  project: Project,
  elementoId: Id,
  opts: OpcoesCotasArmadura,
): Dimension[] {
  const element = project.elements[elementoId];
  if (!element || !isElementoEstrutural(element)) return [];
  const barras = barrasDoElemento(project, element);
  if (barras.length === 0) return [];
  const projetar = opts.projetar ?? ((p: readonly [number, number, number]) => ({ x: p[0], y: p[1] }));
  const tipo = tipoDoElemento(project, element);
  const regras = armaduraEfetiva(element as unknown as ArmaduraElemento, tipo as ArmaduraElemento | undefined);
  const recRaw = recobrimentoEfetivo(element as unknown as ArmaduraElemento, tipo as ArmaduraElemento | undefined);
  const rec = typeof recRaw === 'number' && Number.isFinite(recRaw) && recRaw > 0
    ? Math.min(0.1, recRaw / 1000)
    : (() => {
        const r = regras.find((x) => typeof x.recobrimentoMm === 'number' && Number.isFinite(x.recobrimentoMm) && x.recobrimentoMm > 0)?.recobrimentoMm;
        return typeof r === 'number' ? Math.min(0.1, r / 1000) : 0.025;
      })();
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  let raioMax = 0;
  for (const barra of barras) {
    const raio = Number.isFinite(barra.bitolaMm) && barra.bitolaMm > 0 ? barra.bitolaMm / 2000 : 0;
    raioMax = Math.max(raioMax, raio);
    for (const p of barra.pontos) {
      const q = projetar(p);
      if (!q || !Number.isFinite(q.x) || !Number.isFinite(q.y)) continue;
      minX = Math.min(minX, q.x); maxX = Math.max(maxX, q.x);
      minY = Math.min(minY, q.y); maxY = Math.max(maxY, q.y);
    }
  }
  if (!Number.isFinite(minX) || !Number.isFinite(minY)) return [];
  const faceMinX = minX - raioMax - rec;
  const faceMaxX = maxX + raioMax + rec;
  const faceMinY = minY - raioMax - rec;
  const faceMaxY = maxY + raioMax + rec;
  const barraMinX = minX - raioMax;
  const barraMinY = minY - raioMax;
  const barraMaxY = maxY + raioMax;
  const prefixo = opts.prefixoId ?? `arm_${elementoId}`;
  const out: Dimension[] = [];
  const minDim = 0.005;
  const off = Math.max(0.02, Math.min(0.06, rec * 1.5));
  const meioY = (faceMinY + faceMaxY) / 2;
  const meioX = (faceMinX + faceMaxX) / 2;
  // Cobrimento horizontal (face esquerda até a superfície da barra externa).
  if (barraMinX - faceMinX >= minDim) {
    out.push(cotaArmadura(`${prefixo}:cobX`, { x: faceMinX, y: meioY }, { x: barraMinX, y: meioY }, -off, 'horizontal'));
  }
  // Cobrimento vertical: em seção/planta, na face inferior; no corte, também na face superior.
  const modoCorte = opts.modo === 'corte';
  if (!modoCorte && barraMinY - faceMinY >= minDim) {
    out.push(cotaArmadura(`${prefixo}:cobY`, { x: meioX, y: faceMinY }, { x: meioX, y: barraMinY }, -off, 'vertical'));
  } else if (modoCorte) {
    if (barraMinY - faceMinY >= minDim) {
      out.push(cotaArmadura(`${prefixo}:cobY`, { x: meioX, y: faceMinY }, { x: meioX, y: barraMinY }, off, 'vertical'));
    }
    if (faceMaxY - barraMaxY >= minDim) {
      out.push(cotaArmadura(`${prefixo}:cobYT`, { x: meioX, y: barraMaxY }, { x: meioX, y: faceMaxY }, -off, 'vertical'));
    }
  }
  // Espaçamento horizontal entre os eixos das barras externas.
  if (maxX - minX >= minDim) {
    const y = Math.min(barraMaxY, meioY);
    out.push(cotaArmadura(`${prefixo}:espX`, { x: minX, y }, { x: maxX, y }, off, 'horizontal'));
  }
  // Espaçamento vertical: entre eixos na seção/planta; no corte, o da regra de estribo (ou entre níveis de barras).
  if (!modoCorte && maxY - minY >= minDim) {
    out.push(cotaArmadura(`${prefixo}:espY`, { x: meioX, y: minY }, { x: meioX, y: maxY }, off, 'vertical'));
  } else if (modoCorte) {
    const espCm = regras.find((r) => typeof r.espacamentoCm === 'number' && Number.isFinite(r.espacamentoCm) && r.espacamentoCm > 0)?.espacamentoCm;
    if (typeof espCm === 'number' && espCm >= 1) {
      const passo = espCm / 100;
      const x = meioX;
      const y0 = Math.min(barraMinY + rec, meioY);
      const y1 = y0 + passo;
      if (y1 - y0 >= minDim && y1 <= faceMaxY + passo) {
        out.push(cotaArmadura(`${prefixo}:espY`, { x, y: y0 }, { x, y: y1 }, off, 'vertical'));
      }
    } else if (maxY - minY >= minDim && maxY - minY <= 1.5) {
      out.push(cotaArmadura(`${prefixo}:espY`, { x: meioX, y: minY }, { x: meioX, y: maxY }, off, 'vertical'));
    }
  }
  return out;
}

/** Posições geradas no elemento: útil para testes e para o botão "Etiquetar armaduras" conferir o que já existe. */
export function idsDeCotasArmadura(elementoId: Id): { cobX: string; cobY: string; cobYT: string; espX: string; espY: string } {
  const prefixo = `arm_${elementoId}`;
  return {
    cobX: `${prefixo}:cobX`,
    cobY: `${prefixo}:cobY`,
    cobYT: `${prefixo}:cobYT`,
    espX: `${prefixo}:espX`,
    espY: `${prefixo}:espY`,
  };
}
