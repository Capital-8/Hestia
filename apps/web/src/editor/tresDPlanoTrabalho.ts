import { Vector3, type Camera, type Object3D } from 'three';
import { idDoProjetoDoPick, lerIdEsquadriaCortina } from '@hestia/engine';
import type { Id } from '@hestia/model';
import { coletarSuperficies3d, PreviaTresD, raioDaCamera3d } from '@hestia/render';
import type { PointerInfo, SegmentoPrevia3D, Tool } from '@hestia/tools';

/*
 * Ponte entre a vista 3D e as ferramentas com plano de trabalho sob o cursor (M22):
 * monta o raio 3D e as superfícies visíveis não bloqueadas no `PointerInfo` e sincroniza os segmentos de prévia.
 */

const POR_CENA = new WeakMap<Object3D, PreviaTresD>();

interface Mods3D {
  shift: boolean;
  ctrl: boolean;
  alt: boolean;
}

const normalizarId = (id: Id): Id => (lerIdEsquadriaCortina(id) ? idDoProjetoDoPick(id) : id);

/** Ponto de interseção do raio com o plano `z = cota` para manter `raw` coerente mesmo sem malha sob o cursor. */
function pontoNoPlanoPadrao(ray: { origem: readonly [number, number, number]; direcao: readonly [number, number, number] }, cota: number): { x: number; y: number } {
  const dz = ray.direcao[2];
  if (Math.abs(dz) > 1e-6) {
    const t = (cota - ray.origem[2]) / dz;
    if (t >= 0) return { x: ray.origem[0] + ray.direcao[0] * t, y: ray.origem[1] + ray.direcao[1] * t };
  }
  return { x: ray.origem[0], y: ray.origem[1] };
}

/** Constrói o `PointerInfo` 3D com `ray3d`, `superficies3d` não bloqueadas e fallback para ferramentas simples. */
export function montarPointer3d(
  camera: Camera,
  scene: Object3D,
  rect: { width: number; height: number },
  pt: { x: number; y: number },
  mods: Mods3D,
  bloqueado: (id: Id) => boolean,
  cotaFallback: number,
): PointerInfo {
  const ndc = { x: (pt.x / Math.max(rect.width, 1)) * 2 - 1, y: 1 - (pt.y / Math.max(rect.height, 1)) * 2 };
  const ray3d = raioDaCamera3d(camera, ndc);
  const superficies3d = coletarSuperficies3d(scene, camera, ndc, normalizarId, (id) => !bloqueado(id));
  const topo = superficies3d[0];
  const raw = topo ? { x: topo.ponto[0], y: topo.ponto[1] } : pontoNoPlanoPadrao(ray3d, cotaFallback);
  return {
    raw,
    ...mods,
    hit3d: topo?.elementId ?? null,
    hitZ: topo ? topo.ponto[2] : undefined,
    ray3d,
    superficies3d,
  };
}

/** Sincroniza os segmentos 3D da prévia da ferramenta ativa sobre a cena (`PreviaTresD`). */
export function sincronizarPrevia3d(cena: Object3D, tool: Tool, ativo: boolean): SegmentoPrevia3D[] {
  let previa = POR_CENA.get(cena);
  if (!ativo || !tool.preview3d) {
    previa?.atualizar([]);
    return [];
  }
  if (!previa) {
    previa = new PreviaTresD(cena);
    POR_CENA.set(cena, previa);
  } else if (previa.grupo.parent !== cena) {
    cena.add(previa.grupo);
  }
  const segs = tool.preview3d();
  previa.atualizar(segs);
  return segs;
}

const tmpVec3 = new Vector3();

/** Projeta a dica 3D ativa para coordenadas em pixels no viewport: porta ativa com rótulo ou, sem ela, a dica do traçado (eixo/face/comprimento). */
export function dicaSnap3dEmTela(
  camera: Camera,
  rect: { width: number; height: number },
  segs: readonly SegmentoPrevia3D[],
): { x: number; y: number; text: string } | null {
  if (rect.width <= 0 || rect.height <= 0) return null;
  const ativa = segs.find((s) => s.portKind === 'ativa' && typeof s.label === 'string' && s.label.length > 0)
    ?? segs.find((s) => typeof s.label === 'string' && s.label.length > 0);
  if (!ativa) return null;
  const pt = ativa.point ?? ativa.a;
  tmpVec3.set(pt[0], pt[1], pt[2]).project(camera);
  if (tmpVec3.z < -1 || tmpVec3.z > 1) return null;
  return {
    x: (tmpVec3.x * 0.5 + 0.5) * rect.width,
    y: (-tmpVec3.y * 0.5 + 0.5) * rect.height,
    text: ativa.label!,
  };
}
