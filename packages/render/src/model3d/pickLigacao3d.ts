import * as THREE from 'three';
import { ligacoesDoComponenteNoMundo, resolverComponente } from '@hestia/engine';
import { categoriaDoElemento, isComponent, levelElevation, view3dOf, type Id, type Project } from '@hestia/model';

/*
 * Picking de ligações MEP na vista 3D (M21): projeta cada ligação visível para NDC e escolhe a mais próxima ao cursor
 * dentro da tolerância em pixels, respeitando categorias ocultas, `hidden` e disciplina bloqueada (`bloqueados`).
 */

export interface Ligacao3dHit {
  componentId: Id;
  ligacaoId: string;
  posicao: [number, number, number];
  distancePx: number;
  ndcZ: number;
}

export interface PickLigacao3dOpts {
  tolerancePx?: number;
  viewportWidth?: number;
  viewportHeight?: number;
  hidden?: ReadonlySet<Id>;
  bloqueados?: ReadonlySet<Id>;
  /** Filtro opcional: só entram na escolha as ligações aceitas (ex.: as portas livres de tubo/eletroduto). */
  aceitar?: (componentId: Id, ligacaoId: string) => boolean;
  /** Limita a busca a um componente (hover da alça "+" da peça selecionada, sem varrer o projeto inteiro). */
  componentId?: Id;
}

const tmpV = new THREE.Vector3();

/** Seleciona a ligação MEP mais próxima de `ndc` (entre −1 e 1) na câmera 3D, ou null se fora da tolerância. */
export function pickLigacao3d(
  p: Project,
  camera: THREE.Camera,
  ndc: { x: number; y: number },
  opts: PickLigacao3dOpts = {},
): Ligacao3dHit | null {
  const tolPx = opts.tolerancePx ?? 14;
  const w = opts.viewportWidth ?? 1280;
  const h = opts.viewportHeight ?? 720;
  const ov = view3dOf(p).overrides;
  camera.updateMatrixWorld();

  let melhor: Ligacao3dHit | null = null;
  // Com `componentId` (alça da peça selecionada) não varre o projeto: é só a peça selecionada.
  const elementos = opts.componentId !== undefined
    ? (p.elements[opts.componentId] ? [p.elements[opts.componentId]!] : [])
    : Object.values(p.elements);
  for (const e of elementos) {
    if (!isComponent(e) || opts.hidden?.has(e.id) || opts.bloqueados?.has(e.id)) continue;
    if (opts.componentId !== undefined && e.id !== opts.componentId) continue;
    const fam = p.componentFamilies?.[e.familyId];
    if (!fam?.ligacoes?.length) continue;
    const cat = categoriaDoElemento(e, p) ?? 'generic';
    if (ov?.[cat]?.visible === false) continue;
    const elev = levelElevation(p, e.levelId);
    const res = resolverComponente(p, e);
    for (const l of ligacoesDoComponenteNoMundo(res, e)) {
      if (opts.aceitar && !opts.aceitar(e.id, l.id)) continue;
      const pos: [number, number, number] = [l.posicaoMundo[0], l.posicaoMundo[1], l.posicaoMundo[2] + elev];
      tmpV.set(pos[0], pos[1], pos[2]).project(camera);
      if (tmpV.z < -1 || tmpV.z > 1) continue;
      const dPx = Math.hypot(((tmpV.x - ndc.x) * w) / 2, ((tmpV.y - ndc.y) * h) / 2);
      if (dPx > tolPx) continue;
      if (!melhor || tmpV.z < melhor.ndcZ - 1e-4 || (Math.abs(tmpV.z - melhor.ndcZ) <= 1e-4 && dPx < melhor.distancePx)) {
        melhor = {
          componentId: e.id,
          ligacaoId: l.id,
          posicao: pos,
          distancePx: dPx,
          ndcZ: tmpV.z,
        };
      }
    }
  }
  return melhor;
}
