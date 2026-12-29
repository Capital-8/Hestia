import * as THREE from 'three';
import { triangulate, type Polygon, type Vec2 } from '@hestia/geom';
import { rampBody, resolveRampOne, resolveStairOne, roomRegionAt, wallsSignature } from '@hestia/engine';
import {
  classePisoAntiderrapanteDe,
  isRamp,
  isRoom,
  isStair,
  levelRoomSeparators,
  type GraphicsCategory,
  type Id,
  type Project,
} from '@hestia/model';

/*
 * Piso antiderrapante no 3D (0.3.0): película verde fina sobre o piso acabado de ambientes, degraus e rampas marcados.
 * Cada elemento tem a sua malha em cache fraco por objeto e dependência de geometria: mover, selecionar ou inserir outro
 * elemento não refaz a malha dos demais. O nível 3D normal não é remontado por causa da película.
 */

const ANTI_SLIP_ELEVACAO_M = 0.012;

interface EntradaPiso {
  el: object;
  dep: string;
  geo: THREE.BufferGeometry;
  mesh: THREE.Mesh;
}

function trianguloDaPolygon(polygon: Polygon, zAt: (x: number, y: number) => number): { positions: number[]; indices: number[] } {
  const malha = triangulate(polygon);
  const positions: number[] = [];
  const indices: number[] = [];
  for (let i = 0; i < malha.positions.length; i += 2) {
    const x = malha.positions[i]!;
    const y = malha.positions[i + 1]!;
    positions.push(x, y, zAt(x, y));
  }
  for (const idx of malha.indices) indices.push(idx);
  return { positions, indices };
}

function geometriaDe(p: Project, el: Project['elements'][Id]): { geo: THREE.BufferGeometry; dep: string } | null {
  const positions: number[] = [];
  const indices: number[] = [];
  let base = 0;
  const adicionar = (polygon: Polygon, zAt: (x: number, y: number) => number): void => {
    if (polygon.length === 0) return;
    const m = trianguloDaPolygon(polygon, zAt);
    if (m.indices.length === 0) return;
    for (const v of m.positions) positions.push(v);
    for (const idx of m.indices) indices.push(base + idx);
    base += m.positions.length / 3;
  };
  let dep = '';
  if (isRoom(el)) {
    dep = `${wallsSignature(p, el.levelId)}|${JSON.stringify(levelRoomSeparators(p, el.levelId))}`;
    const point = el.point as Vec2 | undefined;
    if (!point || !Number.isFinite(point.x) || !Number.isFinite(point.y)) return null;
    const r = roomRegionAt(p, el.levelId, point);
    if (r.problem !== null || r.polygon === null) return null;
    const zNivel = p.levels.find((l) => l.id === el.levelId)?.elevation ?? 0;
    const z = zNivel + (el.heightOffset ?? 0) + ANTI_SLIP_ELEVACAO_M;
    adicionar(r.polygon, () => z);
  } else if (isStair(el)) {
    dep = JSON.stringify(p.levels.map((l) => [l.id, l.elevation]));
    const s = resolveStairOne(p, el, 'pt');
    if (!s) return null;
    for (const st of s.steps) adicionar([st.polygon], () => st.z + ANTI_SLIP_ELEVACAO_M);
  } else if (isRamp(el)) {
    dep = JSON.stringify(p.levels.map((l) => [l.id, l.elevation]));
    const r = resolveRampOne(p, el, 'pt');
    if (!r) return null;
    for (const piece of rampBody(r).pieces) adicionar([piece.polygon], (x, y) => piece.top.a * x + piece.top.b * y + piece.top.c + ANTI_SLIP_ELEVACAO_M);
  } else {
    return null;
  }
  if (indices.length === 0) return null;
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  geo.computeBoundingSphere();
  return { geo, dep };
}

/** Camada própria do piso antiderrapante na cena 3D, com malha reaproveitada por elemento inalterado. */
export class PisoAntiderrapante3d {
  readonly grupo = new THREE.Group();
  private readonly material: THREE.MeshBasicMaterial;
  private readonly entradas = new Map<Id, EntradaPiso>();
  private criadas = 0;

  constructor() {
    this.grupo.name = 'piso-antiderrapante';
    this.grupo.userData = { antiSlip: true };
    this.material = new THREE.MeshBasicMaterial({ color: 0x1f7a3a, transparent: true, opacity: 0.38, depthWrite: false, side: THREE.DoubleSide });
  }

  /** Contadores para testes e diagnóstico: geometrias construídas e elementos visíveis na camada. */
  estatisticas(): { geometriasCriadas: number; elementos: number } {
    return { geometriasCriadas: this.criadas, elementos: this.entradas.size };
  }

  /** Geometria em cache de um elemento (diagnóstico e testes de reaproveitamento). */
  geometriaDoElemento(id: Id): object | undefined {
    return this.entradas.get(id)?.geo;
  }

  /** Atualiza a película: só o elemento novo ou alterado tem a malha refeita; o resto continua o mesmo objeto. */
  atualizar(
    p: Project,
    levelIds: ReadonlySet<Id>,
    ocultos: ReadonlySet<Id>,
    visivel: (categoria: GraphicsCategory) => boolean,
  ): void {
    const vistos = new Set<Id>();
    for (const el of Object.values(p.elements)) {
      if (!(isRoom(el) || isStair(el) || isRamp(el))) continue;
      if (!levelIds.has(el.levelId) || ocultos.has(el.id) || classePisoAntiderrapanteDe(el) === undefined) continue;
      const cat: GraphicsCategory = isRoom(el) ? 'room' : isStair(el) ? 'stair' : 'ramp';
      if (!visivel(cat)) continue;
      const dep = isRoom(el)
        ? `${wallsSignature(p, el.levelId)}|${JSON.stringify(levelRoomSeparators(p, el.levelId))}|${el.heightOffset ?? 0}|${p.levels.find((l) => l.id === el.levelId)?.elevation ?? 0}`
        : JSON.stringify(p.levels.map((l) => [l.id, l.elevation]));
      const anterior = this.entradas.get(el.id);
      vistos.add(el.id);
      if (anterior && anterior.el === el && anterior.dep === dep) {
        anterior.mesh.visible = true;
        continue;
      }
      const montada = geometriaDe(p, el);
      if (!montada) continue;
      if (anterior) {
        this.grupo.remove(anterior.mesh);
        anterior.geo.dispose();
      }
      const mesh = new THREE.Mesh(montada.geo, this.material);
      mesh.renderOrder = 4;
      mesh.userData = { antiSlip: true, elementId: el.id };
      this.grupo.add(mesh);
      this.entradas.set(el.id, { el, dep, geo: montada.geo, mesh });
      this.criadas += 1;
    }
    for (const [id, entrada] of this.entradas) {
      if (vistos.has(id)) continue;
      this.grupo.remove(entrada.mesh);
      entrada.geo.dispose();
      this.entradas.delete(id);
    }
  }

  dispose(): void {
    for (const entrada of this.entradas.values()) {
      this.grupo.remove(entrada.mesh);
      entrada.geo.dispose();
    }
    this.entradas.clear();
    this.material.dispose();
  }
}
