import type { Vec2 } from '@hestia/geom';
import { isWall, slabsOnLevel, wallBaseElevation, wallTopElevation, type Id, type Project } from '@hestia/model';
import { contextoDeCapturaDePlanta } from './base.ts';
import { floorVertices } from './floorPick.ts';
import { infer } from './infer.ts';
import { t as translate, type DictKey, type Lang } from './i18n.ts';
import type { PlanoTrabalho3D } from './planoTrabalho3d.ts';
import type { TipoInferencia3D, V3 } from './traco3d.ts';
import { DEFAULT_SNAP, type PointerInfo, type SnapKind, type ToolEnv } from './types.ts';
import { podeCapturar } from './visibilidade.ts';

/*
 * Snaps do 3D com a MESMA régua da planta (0.2.9): o motor de captura da planta (`infer`: extremidade, meio, interseção,
 * perpendicular, faces e eixos de parede, cantos de laje/piso, componentes, malhas indexadas, CAD, prioridade por tipo) é
 * consultado sobre o plano de trabalho horizontal, com a tolerância em PIXELS de tela (a câmera entra por `ptr.tela3d`), e os
 * pontos dos OUTROS níveis (parede do pavimento de baixo vista no 3D) são pegos pela posição deles na tela e projetados no plano.
 */

/** Tolerância da captura, em pixels de tela (a mesma da planta). */
export const TOLERANCIA_PX_3D = 10;
/** Tolerância (m) quando não há câmera (testes e ferramentas sem viewport). */
export const TOLERANCIA_M_SEM_CAMERA = 0.15;

/** Custo por tipo (menor vence), o mesmo da planta: vértice, depois interseção/face, meio, perpendicular, aresta. */
const PESO: Partial<Record<SnapKind, number>> = {
  endpoint: 0, face: 0.1, intersection: 0.1, topFace: 0.1, center: 0.2, midpoint: 0.25, perpendicular: 0.3, tangent: 0.3, core: 0.4, nearest: 0.7,
};

const TIPO3D: Partial<Record<SnapKind, TipoInferencia3D>> = {
  endpoint: 'extremidade', midpoint: 'meio', intersection: 'interseccao', perpendicular: 'perpendicular', face: 'face', topFace: 'face', core: 'face',
  center: 'centro', nearest: 'aresta', tangent: 'ponto',
};

const CHAVE_ROTULO: Partial<Record<SnapKind, DictKey>> = {
  endpoint: 'tl_3d_ref_endpoint', midpoint: 'tl_3d_ref_midpoint', intersection: 'tl_3d_ref_intersection', perpendicular: 'tl_snap_perpendicular', face: 'tl_snap_face',
  topFace: 'tl_snap_top_face', core: 'tl_snap_core', center: 'tl_snap_center', nearest: 'tl_snap_nearest', tangent: 'tl_snap_tangent',
};

const maiuscula = (t: string): string => (t.length > 0 ? t[0]!.toUpperCase() + t.slice(1) : t);

/** Tolerância da captura em metros: pixels de tela na profundidade do ponto (com câmera) ou o padrão fixo (sem câmera). */
export function toleranciaDaCaptura3d(ptr: Pick<PointerInfo, 'tela3d'>, ponto: readonly [number, number, number], padraoM = TOLERANCIA_M_SEM_CAMERA): number {
  const t = ptr.tela3d;
  if (!t) return padraoM;
  const mpp = t.metrosPorPixel(ponto);
  return Number.isFinite(mpp) && mpp > 0 ? Math.max(mpp * TOLERANCIA_PX_3D, 1e-4) : padraoM;
}

export interface SnapPlano3D {
  ponto: V3;
  tipo: TipoInferencia3D;
  rotulo: string;
  /** Custo comparável (distância normalizada pela tolerância + peso do tipo); menor vence. */
  custo: number;
  /** Elemento dono do ponto, quando o motor o informa. */
  hostId?: Id;
  /** Nível do elemento capturado (diferente do plano quando o snap veio de outro pavimento). */
  nivelId?: Id;
  guia?: { de: V3; para: V3 };
}

export interface PedidoSnapPlano3D {
  plano: PlanoTrabalho3D;
  /** Ponto do cursor sobre o plano (absoluto). */
  cursor: V3;
  inicio?: readonly [number, number, number];
  tolM: number;
  lang: Lang;
  /** Id da ferramenta (a captura da planta dá peso próprio à face superior das ferramentas de topo). */
  ferramenta?: string;
  ignorar?: ReadonlySet<Id>;
}

/** Plano horizontal do nível `nivelId` na cota absoluta `z` (para quem não passa pelo plano de trabalho, como o traçado MEP). */
export function planoHorizontalDoNivel(projeto: Project, nivelId: Id, z: number): PlanoTrabalho3D {
  const elevacao = projeto.levels.find((l) => l.id === nivelId)?.elevation ?? 0;
  return { modo: 'nivel', nivelId, elevacao, ponto: [0, 0, z], normal: [0, 0, 1] };
}

/** Cantos das lajes do nível (contorno e furos): a planta captura os de piso; os da laje entram aqui para o 3D pegar igual. */
function cantosDeLaje(projeto: Project, nivelId: Id): Array<{ x: number; y: number; hostId: Id }> {
  return slabsOnLevel(projeto, nivelId).flatMap((l) => [...l.boundary, ...l.holes.flat()].map((v) => ({ x: v.x, y: v.y, hostId: l.id })));
}

const horizontal = (p: PlanoTrabalho3D): boolean => Math.abs(p.normal[2]) > 0.99;

function rotuloDe(tipo: SnapKind, lang: Lang): string {
  const chave = CHAVE_ROTULO[tipo];
  return chave ? maiuscula(translate(lang, chave)) : '';
}

/** Pontos 3D de elementos de OUTROS níveis (parede: pontas e meio na base e no topo; piso/laje: cantos), vistos no 3D. */
function pontosDeOutrosNiveis(env: ToolEnv, projeto: Project, nivelPlano: Id): Array<{ p: V3; tipo: SnapKind; hostId: Id; nivelId: Id }> {
  const out: Array<{ p: V3; tipo: SnapKind; hostId: Id; nivelId: Id }> = [];
  for (const el of Object.values(projeto.elements)) {
    if (!isWall(el) || el.levelId === nivelPlano || !podeCapturar(env, el.id)) continue;
    const zb = wallBaseElevation(projeto, el);
    const zt = wallTopElevation(projeto, el);
    for (const z of zt - zb > 1e-6 ? [zb, zt] : [zb]) {
      out.push({ p: [el.a.x, el.a.y, z], tipo: 'endpoint', hostId: el.id, nivelId: el.levelId });
      out.push({ p: [el.b.x, el.b.y, z], tipo: 'endpoint', hostId: el.id, nivelId: el.levelId });
      out.push({ p: [(el.a.x + el.b.x) / 2, (el.a.y + el.b.y) / 2, z], tipo: 'midpoint', hostId: el.id, nivelId: el.levelId });
    }
  }
  for (const lv of projeto.levels) {
    if (lv.id === nivelPlano) continue;
    for (const q of cantosDeLaje(projeto, lv.id)) {
      if (podeCapturar(env, q.hostId)) out.push({ p: [q.x, q.y, lv.elevation], tipo: 'endpoint', hostId: q.hostId, nivelId: lv.id });
    }
    for (const q of floorVertices(projeto, lv.id)) {
      if (q.hostId !== undefined && !podeCapturar(env, q.hostId)) continue;
      out.push({ p: [q.x, q.y, lv.elevation], tipo: 'endpoint', hostId: q.hostId ?? '', nivelId: lv.id });
    }
  }
  return out;
}

/**
 * Melhor snap geométrico sob o cursor no plano de trabalho horizontal, pela régua da planta; `null` quando nada está ao alcance, a
 * captura está desligada ou o plano não é horizontal (faces verticais seguem a inferência própria do 3D).
 */
export function snapComoNaPlanta3d(env: ToolEnv, ptr: PointerInfo, pedido: PedidoSnapPlano3D): SnapPlano3D | null {
  const { plano, cursor, lang } = pedido;
  if (!horizontal(plano)) return null;
  const proj = env.project();
  const opcoes = env.options().snap ?? DEFAULT_SNAP;
  if (opcoes.enabled === false) return null;
  const tolM = Math.max(pedido.tolM, 1e-4);
  const mpp = tolM / TOLERANCIA_PX_3D;
  const zPlano = cursor[2];
  const cursor2: Vec2 = { x: cursor[0], y: cursor[1] };
  const inicio2: Vec2 | undefined = pedido.inicio ? { x: pedido.inicio[0], y: pedido.inicio[1] } : undefined;
  const ferramenta = pedido.ferramenta ?? '';
  let melhor: SnapPlano3D | null = null;
  const oferecer = (c: SnapPlano3D): void => {
    if (!melhor || c.custo < melhor.custo) melhor = c;
  };

  // 1) A régua da planta, no nível do plano e em cada outro nível (arestas, faces, interseções projetadas no plano).
  const niveis = [plano.nivelId, ...proj.levels.map((l) => l.id).filter((id) => id !== plano.nivelId)];
  for (const nivelId of niveis) {
    const ctx = contextoDeCapturaDePlanta(
      env,
      ferramenta,
      { noGrid: true, orthoLock: false, polar: false, extraPoints: cantosDeLaje(proj, nivelId).filter((q) => podeCapturar(env, q.hostId)), ...(inicio2 ? { from: inicio2 } : {}), ...(pedido.ignorar ? { ignore: new Set(pedido.ignorar) } : {}) },
      { levelId: nivelId, mpp },
    );
    const r = infer(cursor2, ctx);
    const tipo3d = TIPO3D[r.kind];
    const peso = PESO[r.kind];
    if (!tipo3d || peso === undefined) continue;
    const d = Math.hypot(r.point.x - cursor2.x, r.point.y - cursor2.y);
    if (d > tolM * 1.0001) continue;
    const ponto: V3 = [r.point.x, r.point.y, zPlano];
    const guia = r.guides.find((g) => g.kind === 'perpendicular');
    oferecer({
      ponto, tipo: tipo3d, rotulo: rotuloDe(r.kind, lang), custo: d / tolM + peso,
      ...(r.hostId !== undefined ? { hostId: r.hostId } : {}), nivelId,
      ...(guia ? { guia: { de: [guia.from.x, guia.from.y, zPlano], para: [guia.to.x, guia.to.y, zPlano] } } : {}),
    });
  }

  // 2) Pontos de outros pavimentos pela POSIÇÃO NA TELA: o que se vê no 3D é o que se pega, mesmo com a paralaxe da câmera.
  const tela = ptr.tela3d;
  for (const q of pontosDeOutrosNiveis(env, proj, plano.nivelId)) {
    const peso = PESO[q.tipo] ?? 0;
    let distNorm: number;
    if (tela) {
      const px = tela.projetar(q.p);
      if (!px) continue;
      distNorm = Math.hypot(px[0] - tela.cursorPx[0], px[1] - tela.cursorPx[1]) / TOLERANCIA_PX_3D;
    } else {
      distNorm = Math.hypot(q.p[0] - cursor[0], q.p[1] - cursor[1]) / tolM;
    }
    if (distNorm > 1.0001) continue;
    oferecer({
      ponto: [q.p[0], q.p[1], zPlano], tipo: TIPO3D[q.tipo]!, rotulo: rotuloDe(q.tipo, lang), custo: distNorm + peso,
      ...(q.hostId ? { hostId: q.hostId } : {}), nivelId: q.nivelId,
    });
  }
  return melhor;
}
