import { Vector3, type Camera } from 'three';
import { categoriaDoElemento, isComponent, view3dOf, type Id, type Project } from '@hestia/model';
import { distribuirAlcas, saidasDaPeca, type PontoNaTela, type SaidaDaPeca } from '@hestia/tools';

/*
 * Alças das saídas da peça selecionada no 3D, em pixels de tela: o mesmo cálculo serve ao desenho e ao clique.
 */

export interface AlcaNaTela {
  saida: SaidaDaPeca;
  porta: { x: number; y: number };
  /** Ponta da alça; na saída ocupada coincide com a porta. */
  ponta: { x: number; y: number };
}

const v = new Vector3();
const direita = new Vector3();

export function pontoNaTela(camera: Camera, rect: { width: number; height: number }, p: readonly number[]): { x: number; y: number } | null {
  v.set(p[0]!, p[1]!, p[2]!).project(camera);
  if (v.z < -1 || v.z > 1) return null;
  return { x: (v.x * 0.5 + 0.5) * rect.width, y: (-v.y * 0.5 + 0.5) * rect.height };
}

/** Porta na tela e a direção de saída projetada (nula quando quase de frente para o observador). */
function projetar(camera: Camera, rect: { width: number; height: number }, s: SaidaDaPeca): PontoNaTela | null {
  const a = pontoNaTela(camera, rect, s.pos);
  if (!a) return null;
  const b = pontoNaTela(camera, rect, [s.pos[0] + s.dir[0] * 0.1, s.pos[1] + s.dir[1] * 0.1, s.pos[2] + s.dir[2] * 0.1]);
  direita.setFromMatrixColumn(camera.matrixWorld, 0).multiplyScalar(0.1);
  const r = pontoNaTela(camera, rect, [s.pos[0] + direita.x, s.pos[1] + direita.y, s.pos[2] + direita.z]);
  const escala = r ? Math.hypot(r.x - a.x, r.y - a.y) : 0;
  const d = b ? Math.hypot(b.x - a.x, b.y - a.y) : 0;
  const serve = b && d > escala * 0.25 && d > 1e-6;
  return { x: a.x, y: a.y, dx: serve ? (b.x - a.x) / d : 0, dy: serve ? (b.y - a.y) / d : 0 };
}

export function alcas3dNaTela(
  p: Project,
  camera: Camera,
  rect: { width: number; height: number },
  selecionada: Id,
  filtro: { hidden?: ReadonlySet<Id> | undefined; bloqueados?: ReadonlySet<Id> | undefined } = {},
): AlcaNaTela[] {
  const saidas = saidasDaPeca(p, selecionada);
  const dono = saidas[0] ? p.elements[saidas[0].componentId] : undefined;
  if (!isComponent(dono) || filtro.hidden?.has(selecionada) || filtro.hidden?.has(dono.id) || filtro.bloqueados?.has(dono.id)) return [];
  if (view3dOf(p).overrides?.[categoriaDoElemento(dono, p) ?? 'generic']?.visible === false) return [];
  camera.updateMatrixWorld();
  const vistas = saidas.flatMap((saida) => {
    const tela = projetar(camera, rect, saida);
    return tela ? [{ saida, tela }] : [];
  });
  const pontas = distribuirAlcas(vistas.filter((q) => !q.saida.ocupada).map((q) => q.tela));
  let k = 0;
  return vistas.map(({ saida, tela }) => {
    const porta = { x: tela.x, y: tela.y };
    return { saida, porta, ponta: saida.ocupada ? porta : pontas[k++]! };
  });
}
