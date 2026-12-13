import { dist, type Vec2 } from '@hestia/geom';
import {
  beamElevationSpan,
  columnElevationSpan,
  findBeamType,
  findFootingType,
  footingElevationSpan,
  isBeam,
  isColumn,
  isComponent,
  isFooting,
  isWall,
  levelElevation,
  wallTopElevation,
  type Column,
  type Element,
  type Id,
  type Project,
} from '@hestia/model';
import { niveisOrdenados } from './planoTrabalho3d.ts';
import type { SegmentoPrevia3D, Superficie3DInfo } from './types.ts';

/*
 * Apoios das ferramentas estruturais no 3D (pilar, viga e sapata) sobre a base comum.
 *
 * A base comum (`planoTrabalho3d`, `calculadorPosicao3d`, `servicoSnap3d`) resolve o ponto e os snaps de desenho. Aqui ficam
 * só as leituras semânticas que faltam para estruturas: o TOPO de um apoio sob o raio (pilar, parede, viga, sapata) e o
 * centro do pilar em planta (para a sapata). Tudo em z ABSOLUTO (`quadroZ.ts`); funções puras, não alteram o projeto.
 */

export type TipoApoio3D = 'coluna' | 'parede' | 'viga' | 'sapata';

export interface Apoio3D {
  tipo: TipoApoio3D;
  id: Id;
  /** Centro/eixo do topo do apoio (absoluto). */
  x: number;
  y: number;
  z: number;
}

/** Z de topo de cada tipo de apoio (absoluto), ou null se o elemento não for apoio. */
function topoDoElemento(p: Project, e: Element | undefined): number | null {
  if (isColumn(e)) return columnElevationSpan(p, e).z1;
  if (isWall(e)) return wallTopElevation(p, e);
  if (isBeam(e)) return beamElevationSpan(p, e, findBeamType(p, e.typeId)).z1;
  if (isFooting(e)) return footingElevationSpan(p, e, findFootingType(p, e.typeId)).z1;
  return null;
}

const TOL_TOPO = 0.05;

/**
 * Topo do apoio sob o raio (absoluto): o primeiro candidato cujo topo coincide com o ponto tocado (dentro de 5 cm) e com
 * a cota da superfície mais próxima. Pilar, viga e sapata devolvem o centro/eixo em planta; parede devolve o ponto tocado
 * no topo dela. Peças e superfícies que não são de apoio não bloqueiam (a laje em cima do pilar continua valendo).
 */
export function apoioNoPonteiro3d(p: Project, superficies: readonly Superficie3DInfo[] | undefined): Apoio3D | null {
  const lista = [...(superficies ?? [])].sort((a, b) => a.distancia - b.distancia);
  const zProximo = lista[0]?.ponto[2] ?? null;
  for (const s of lista) {
    const e = p.elements[s.elementId];
    if (!e || isComponent(e)) continue;
    const topo = topoDoElemento(p, e);
    if (topo === null) continue;
    if (Math.abs(s.ponto[2] - topo) > TOL_TOPO) continue;
    if (zProximo !== null && Math.abs(topo - zProximo) > TOL_TOPO) continue;
    if (isColumn(e) || isFooting(e)) return { tipo: isColumn(e) ? 'coluna' : 'sapata', id: e.id, x: e.at.x, y: e.at.y, z: topo };
    if (isBeam(e)) {
      const q = pontoMaisProximoNoEixo(e.a, e.b, { x: s.ponto[0], y: s.ponto[1] });
      return { tipo: 'viga', id: e.id, x: q.x, y: q.y, z: topo };
    }
    return { tipo: 'parede', id: e.id, x: s.ponto[0], y: s.ponto[1], z: topo };
  }
  return null;
}

/** Ponto do eixo a→b mais próximo de `q` (em planta); preso ao segmento. */
export function pontoMaisProximoNoEixo(a: Vec2, b: Vec2, q: Vec2): Vec2 {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const L2 = dx * dx + dy * dy;
  if (L2 < 1e-12) return { x: a.x, y: a.y };
  const t = Math.max(0, Math.min(1, ((q.x - a.x) * dx + (q.y - a.y) * dy) / L2));
  return { x: a.x + dx * t, y: a.y + dy * t };
}

/** Nível da cota: o de elevação igual (2 cm) ou, senão, o mais alto abaixo dela. */
export function nivelDoTopo(p: Project, z: number): Id {
  const lista = niveisOrdenados(p);
  if (lista.length === 0) return 'lv_0';
  for (const l of lista) if (Math.abs(l.elevation - z) <= 0.02) return l.id;
  let abaixo = lista[0]!;
  for (const l of lista) if (l.elevation <= z) abaixo = l;
  return abaixo.id;
}

/** Cota relativa do topo no nível escolhido (para o zOffset/heightOffset do modelo). */
export function relativoAoNivel(p: Project, levelId: Id, zAbs: number): number {
  return zAbs - levelElevation(p, levelId);
}

/**
 * Pilar mais próximo em planta, dentro de `tolM`; `visivel` descarta ocultos/bloqueados. Usado pela sapata
 * ("sob pilar existente": o centro do pilar é capturado).
 */
export function pilarMaisProximoEmPlanta(
  p: Project,
  x: number,
  y: number,
  tolM: number,
  visivel?: (id: Id) => boolean,
): Column | null {
  let melhor: Column | null = null;
  let menor = tolM;
  for (const e of Object.values(p.elements)) {
    if (!isColumn(e) || (visivel && !visivel(e.id))) continue;
    const d = dist(e.at, { x, y });
    if (d <= menor) {
      menor = d;
      melhor = e;
    }
  }
  return melhor;
}

/** Volume de uma estrutura em arestas (anel em planta nas cotas absolutas z0 e z1), com o eixo central tracejado. */
export function volumeDaEstrutura(
  anel: readonly Vec2[],
  z0: number,
  z1: number,
  opcoes: { invalid?: boolean; tracejadoBase?: boolean } = {},
): SegmentoPrevia3D[] {
  if (anel.length < 3) return [];
  const marca = opcoes.invalid ? { invalid: true as const } : {};
  const passo = Math.max(1, Math.floor(anel.length / 8));
  const out: SegmentoPrevia3D[] = [];
  for (let i = 0; i < anel.length; i++) {
    const q = anel[i]!;
    const r = anel[(i + 1) % anel.length]!;
    out.push({ a: [q.x, q.y, z0], b: [r.x, r.y, z0], ...marca });
    out.push({ a: [q.x, q.y, z1], b: [r.x, r.y, z1], ...marca });
    if (i % passo === 0) out.push({ a: [q.x, q.y, z0], b: [q.x, q.y, z1], ...marca });
  }
  const cx = anel.reduce((s, q) => s + q.x, 0) / anel.length;
  const cy = anel.reduce((s, q) => s + q.y, 0) / anel.length;
  out.push({ a: [cx, cy, z0], b: [cx, cy, z1], dashed: true, ...marca });
  if (opcoes.tracejadoBase) out.push({ a: [anel[0]!.x, anel[0]!.y, z0], b: [anel[1]!.x, anel[1]!.y, z0], dashed: true, ...marca });
  return out;
}
