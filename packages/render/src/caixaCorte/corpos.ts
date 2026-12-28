import * as THREE from 'three';
import { eixosDaCaixa, planosDaCaixaCorte, type CaixaCorte, type GraphicsCategory, type HatchKind, type Id, type Project } from '@hestia/model';
import type { ElementRange } from '../model3d/solids.ts';
import { materialComponente } from '../section/sectionHelpers.ts';
import { corPadraoCorte } from '../plan/materialPlan.ts';
import { cortarCorpo, corteVazio, type Corte } from './secao.ts';

/**
 * Corpos do modelo 3D atravessados pela caixa: as malhas com faixas de elemento (as mesmas que o clique lê) e, dentro
 * delas, um corpo por elemento (ou por caixa, nas paredes instanciadas). Devolve as faces cortadas agrupadas.
 */

/** Um grupo de faces cortadas com o mesmo lado da caixa, cor e categoria. */
export interface GrupoCortado extends Corte {
  face: number;
  cor: string;
  corHachura: string;
  kind: GraphicsCategory;
  /** Faixas de elemento sobre os triângulos de `tri` (o clique na face cortada escolhe o elemento). */
  faixas: ElementRange[];
}

export interface OpcoesDeCorpos {
  /** Vista sem preenchimento de material (linha oculta): faces na cor do papel. */
  papel?: string | null;
  dark?: boolean;
  /** Passo (m) da hachura do solo cortado; ausente = o das demais faces. */
  passoDoSolo?: number;
}

const ehCap = (o: THREE.Object3D): boolean => o.userData.capDoCorte === true;

/** Malhas do modelo que têm volume para cortar. */
export function malhasCortaveis(raiz: THREE.Object3D): THREE.Mesh[] {
  const out: THREE.Mesh[] = [];
  raiz.traverse((o) => {
    const m = o as THREE.Mesh;
    if (!m.isMesh || ehCap(m) || !m.userData.ranges || m.userData.semPick === true || (m as THREE.InstancedMesh).isInstancedMesh) return;
    if (!m.visible && m.userData.caixasPick !== true) return;
    for (let p = m.parent; p; p = p.parent) if (!p.visible) return;
    out.push(m);
  });
  return out;
}

function aparencia(p: Project, m: THREE.Mesh, o: OpcoesDeCorpos): { cor: string; corHachura: string; hachura: HatchKind } {
  const id = m.userData.materialId as Id | undefined;
  const mat = id ? (p.materials[id] ?? materialComponente(id)) : undefined;
  const proprio = Array.isArray(m.material) ? undefined : (m.material as THREE.MeshStandardMaterial | undefined)?.color;
  if (!mat) return { cor: o.papel ?? `#${(proprio ?? new THREE.Color(0xbdbdbd)).getHexString()}`, corHachura: '#55524c', hachura: 'none' };
  const c = corPadraoCorte(mat, { dark: o.dark === true, detail: 'medium' });
  const hachura = c.padrao?.kind ?? 'none';
  const traco = new THREE.Color(c.fundo).multiplyScalar(0.45);
  return { cor: o.papel ?? c.fundo, corHachura: `#${traco.getHexString()}`, hachura };
}

/** Posições em mundo (9 por triângulo) das faces `[de, de + n)` da malha. */
function triangulos(m: THREE.Mesh, de: number, n: number): Float32Array {
  const pos = m.geometry.getAttribute('position');
  const index = m.geometry.index;
  const out = new Float32Array(n * 9);
  const v = new THREE.Vector3();
  for (let i = 0; i < n * 3; i++) {
    const k = de * 3 + i;
    v.fromBufferAttribute(pos, index ? index.getX(k) : k).applyMatrix4(m.matrixWorld);
    out[i * 3] = v.x;
    out[i * 3 + 1] = v.y;
    out[i * 3 + 2] = v.z;
  }
  return out;
}

/** A malha cruza alguma face? (caixa envolvente contra os planos: pula o que está inteiro dentro ou fora.) */
function cruza(caixa: THREE.Box3, planos: readonly { nx: number; ny: number; nz: number; c: number }[]): boolean {
  let parcial = false;
  for (const q of planos) {
    const perto = q.nx * (q.nx > 0 ? caixa.min.x : caixa.max.x) + q.ny * (q.ny > 0 ? caixa.min.y : caixa.max.y) + q.nz * (q.nz > 0 ? caixa.min.z : caixa.max.z) + q.c;
    const longe = q.nx * (q.nx > 0 ? caixa.max.x : caixa.min.x) + q.ny * (q.ny > 0 ? caixa.max.y : caixa.min.y) + q.nz * (q.nz > 0 ? caixa.max.z : caixa.min.z) + q.c;
    if (longe < 0) return false;
    if (perto < 0) parcial = true;
  }
  return parcial;
}

const eTerreno = (p: Project, m: THREE.Mesh): boolean =>
  m.userData.kind === 'site' &&
  (m.userData.ranges as ElementRange[]).every((r) => {
    const k = p.elements[r.id]?.kind;
    return k === 'terrain' || k === 'terrainRegion';
  });

interface Corpo {
  tri: Float32Array;
  /** Elemento escolhido ao clicar na face cortada ('' = nenhum). */
  id: Id;
  ap: ReturnType<typeof aparencia>;
  kind: GraphicsCategory;
  passo?: number | undefined;
}

/**
 * O solo é um volume só, mas a cena o desenha em uma malha por material (superfície, saia e base), cada uma aberta:
 * juntas elas fecham o contorno do corte. A aparência é a da malha que desce mais fundo (o solo).
 */
function corpoDoSolo(p: Project, malhas: readonly THREE.Mesh[], o: OpcoesDeCorpos): Corpo | null {
  if (malhas.length === 0) return null;
  const partes = malhas.map((m) => triangulos(m, 0, (m.geometry.index?.count ?? m.geometry.getAttribute('position').count) / 3));
  const tri = new Float32Array(partes.reduce((n, t) => n + t.length, 0));
  let em = 0;
  let fundo = 0;
  let z = Infinity;
  partes.forEach((t, i) => {
    tri.set(t, em);
    em += t.length;
    for (let k = 2; k < t.length; k += 3) if (t[k]! < z) { z = t[k]!; fundo = i; }
  });
  const ids = malhas.flatMap((m) => (m.userData.ranges as ElementRange[]).map((r) => r.id));
  const id = ids.find((x) => p.elements[x]?.kind === 'terrain') ?? ids[0] ?? '';
  return { tri, id, ap: aparencia(p, malhas[fundo]!, o), kind: 'site', passo: o.passoDoSolo };
}

/** Os corpos fechados que a caixa atravessa: um por elemento (ou por caixa instanciada) e o do solo. */
function corpos(p: Project, raiz: THREE.Object3D, planos: ReturnType<typeof planosDaCaixaCorte>, o: OpcoesDeCorpos): Corpo[] {
  const out: Corpo[] = [];
  const solo: THREE.Mesh[] = [];
  const bbox = new THREE.Box3();
  for (const m of malhasCortaveis(raiz)) {
    if (eTerreno(p, m)) {
      solo.push(m);
      continue;
    }
    if (!m.geometry.boundingBox) m.geometry.computeBoundingBox();
    bbox.copy(m.geometry.boundingBox!).applyMatrix4(m.matrixWorld);
    if (!cruza(bbox, planos)) continue;
    const kind = m.userData.kind as GraphicsCategory;
    const ap = aparencia(p, m, o);
    const faces = (m.geometry.index?.count ?? m.geometry.getAttribute('position').count) / 3;
    const faixas = m.userData.ranges as ElementRange[];
    // Sem faixas (meio-tom), a malha inteira é um corpo. Caixas instanciadas: um corpo por caixa de 12 triângulos.
    for (const r of faixas.length ? faixas : [{ id: '', start: 0, count: faces * 3 }]) {
      const de = r.start / 3;
      const total = Math.min(r.count / 3, faces - de);
      const passo = m.userData.caixasPick === true ? 12 : total;
      for (let ini = 0; ini < total; ini += passo) out.push({ tri: triangulos(m, de + ini, Math.min(passo, total - ini)), id: r.id, ap, kind });
    }
  }
  const terra = corpoDoSolo(p, solo, o);
  if (terra) out.push(terra);
  return out;
}

/** Faces cortadas de todo o modelo sob `raiz`. */
export function facesCortadas(raiz: THREE.Object3D, p: Project, caixa: CaixaCorte, o: OpcoesDeCorpos = {}): GrupoCortado[] {
  raiz.updateMatrixWorld(true);
  const planos = planosDaCaixaCorte(caixa);
  const { u } = eixosDaCaixa(caixa.giro);
  const grupos = new Map<string, GrupoCortado>();
  for (const { tri, id, ap, kind, passo } of corpos(p, raiz, planos, o)) {
    const antes = new Map<GrupoCortado, number>();
    cortarCorpo(
      tri, 0, tri.length / 9, planos, u, ap.hachura,
      (face) => {
        const chave = `${face}|${ap.cor}|${ap.corHachura}|${kind}`;
        let g = grupos.get(chave);
        if (!g) grupos.set(chave, (g = { ...corteVazio(), face, cor: ap.cor, corHachura: ap.corHachura, kind, faixas: [] }));
        if (!antes.has(g)) antes.set(g, g.tri.length);
        return g;
      },
      passo,
    );
    if (!id) continue;
    for (const [g, inicio] of antes) {
      const count = (g.tri.length - inicio) / 3;
      if (count > 0) g.faixas.push({ id, start: inicio / 3, count });
    }
  }
  return [...grupos.values()];
}
