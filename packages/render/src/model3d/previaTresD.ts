import * as THREE from 'three';
import type { Id } from '@hestia/model';
import { pickSuperficies3d, type Superficie3dHit } from './pick3d.ts';

/*
 * Camada visual leve para traçado 3D sob o cursor (M22):
 * desenha os segmentos da prévia (verde válido, vermelho inválido, azul tracejado para prumada/guia)
 * e um marcador 3D de snap sobre a cena, sem entrar no picking (`userData.semPick = true`).
 */

export interface SegmentoPrevia3DVisual {
  a: readonly [number, number, number];
  b: readonly [number, number, number];
  dashed?: boolean;
  invalid?: boolean;
  point?: readonly [number, number, number];
  portKind?: 'livre' | 'ativa';
  normal?: readonly [number, number, number];
  label?: string;
  /** Eixo do mundo que o segmento indica (inferência 3D): X vermelho, Y verde, Z azul. */
  eixo?: 'x' | 'y' | 'z';
  /** Guia de eixo mais fina (opacidade menor) que o traço ativo. */
  fina?: boolean;
  /** Linha da grade do plano de trabalho: traço fino e discreto. */
  grade?: boolean;
}

export interface Raio3DVisual {
  origem: [number, number, number];
  direcao: [number, number, number];
}

const COR_VALIDA = 0x16a34a;
const COR_INVALIDA = 0xdc2626;
const COR_GUIA = 0x0284c7;
const COR_EIXO = { x: 0xef4444, y: 0x22c55e, z: 0x3b82f6 } as const;
const COR_GRADE = 0x94a3b8;
const RENDER_ORDER_PREVIA = 42;
const CRUZ_TAMANHO_M = 0.06;
/** Raio (m) do anel da porta livre: grande o bastante para a alça "+" do 3D ser vista e clicada. */
export const RAIO_PORTA_LIVRE_3D = 0.055;
/** Raio (m) do anel da porta ativa (a que o traçado vai encaixar). */
export const RAIO_PORTA_ATIVA_3D = 0.075;

const tmpRc = new THREE.Raycaster();

/** Monta o raio 3D em coordenadas do mundo a partir da câmera e do ponto normalizado (-1..1). */
export function raioDaCamera3d(camera: THREE.Camera, ndc: { x: number; y: number }): Raio3DVisual {
  camera.updateMatrixWorld(true);
  tmpRc.setFromCamera(new THREE.Vector2(ndc.x, ndc.y), camera);
  return {
    origem: [tmpRc.ray.origin.x, tmpRc.ray.origin.y, tmpRc.ray.origin.z],
    direcao: [tmpRc.ray.direction.x, tmpRc.ray.direction.y, tmpRc.ray.direction.z],
  };
}

/** Superfícies 3D visíveis sob `ndc`, ordenadas da mais próxima à mais distante, pulando elementos rejeitados. */
export function coletarSuperficies3d(
  root: THREE.Object3D,
  camera: THREE.Camera,
  ndc: { x: number; y: number },
  normalizarId: (id: Id) => Id = (id) => id,
  aceitar?: (id: Id) => boolean,
): Superficie3dHit[] {
  return pickSuperficies3d(root, camera, ndc, normalizarId, aceitar);
}

function posicoesDeSegmentos(segs: readonly SegmentoPrevia3DVisual[]): number[] {
  const out: number[] = [];
  for (const s of segs) {
    out.push(s.a[0], s.a[1], s.a[2], s.b[0], s.b[1], s.b[2]);
  }
  return out;
}

function posicoesDeCruzes(pts: readonly (readonly [number, number, number])[]): number[] {
  const out: number[] = [];
  const d = CRUZ_TAMANHO_M;
  for (const [x, y, z] of pts) {
    out.push(x - d, y, z, x + d, y, z);
    out.push(x, y - d, z, x, y + d, z);
    out.push(x, y, z - d, x, y, z + d);
  }
  return out;
}

const ANEL_LADOS = 16;

function baseOrtogonal(n: readonly [number, number, number]): { u: [number, number, number]; v: [number, number, number]; nn: [number, number, number] } {
  const len = Math.hypot(n[0], n[1], n[2]) || 1;
  const nn: [number, number, number] = [n[0] / len, n[1] / len, n[2] / len];
  const ref: [number, number, number] = Math.abs(nn[2]) < 0.85 ? [0, 0, 1] : [1, 0, 0];
  let ux = nn[1] * ref[2] - nn[2] * ref[1];
  let uy = nn[2] * ref[0] - nn[0] * ref[2];
  let uz = nn[0] * ref[1] - nn[1] * ref[0];
  const ul = Math.hypot(ux, uy, uz) || 1;
  ux /= ul; uy /= ul; uz /= ul;
  const vx = nn[1] * uz - nn[2] * uy;
  const vy = nn[2] * ux - nn[0] * uz;
  const vz = nn[0] * uy - nn[1] * ux;
  return { u: [ux, uy, uz], v: [vx, vy, vz], nn };
}

function posicoesDeAnel3d(c: readonly [number, number, number], normal: readonly [number, number, number] | undefined, raio: number, comSeta: boolean): number[] {
  const { u, v, nn } = baseOrtogonal(normal ?? [0, 0, 1]);
  const out: number[] = [];
  for (let i = 0; i < ANEL_LADOS; i++) {
    const t0 = (2 * Math.PI * i) / ANEL_LADOS;
    const t1 = (2 * Math.PI * (i + 1)) / ANEL_LADOS;
    const c0 = Math.cos(t0), s0 = Math.sin(t0);
    const c1 = Math.cos(t1), s1 = Math.sin(t1);
    out.push(
      c[0] + (u[0] * c0 + v[0] * s0) * raio, c[1] + (u[1] * c0 + v[1] * s0) * raio, c[2] + (u[2] * c0 + v[2] * s0) * raio,
      c[0] + (u[0] * c1 + v[0] * s1) * raio, c[1] + (u[1] * c1 + v[1] * s1) * raio, c[2] + (u[2] * c1 + v[2] * s1) * raio,
    );
  }
  if (comSeta) {
    const seta = 0.09;
    out.push(c[0], c[1], c[2], c[0] + nn[0] * seta, c[1] + nn[1] * seta, c[2] + nn[2] * seta);
  }
  return out;
}

export class PreviaTresD {
  readonly grupo = new THREE.Group();
  private assinatura = '';
  private geos: THREE.BufferGeometry[] = [];
  private readonly matValida = new THREE.LineBasicMaterial({ color: COR_VALIDA, depthTest: false, depthWrite: false, toneMapped: false });
  private readonly matInvalida = new THREE.LineBasicMaterial({ color: COR_INVALIDA, depthTest: false, depthWrite: false, toneMapped: false });
  private readonly matEixos = {
    x: new THREE.LineBasicMaterial({ color: COR_EIXO.x, depthTest: false, depthWrite: false, toneMapped: false }),
    y: new THREE.LineBasicMaterial({ color: COR_EIXO.y, depthTest: false, depthWrite: false, toneMapped: false }),
    z: new THREE.LineBasicMaterial({ color: COR_EIXO.z, depthTest: false, depthWrite: false, toneMapped: false }),
  };
  private readonly matEixosFinos = {
    x: new THREE.LineBasicMaterial({ color: COR_EIXO.x, transparent: true, opacity: 0.55, depthTest: false, depthWrite: false, toneMapped: false }),
    y: new THREE.LineBasicMaterial({ color: COR_EIXO.y, transparent: true, opacity: 0.55, depthTest: false, depthWrite: false, toneMapped: false }),
    z: new THREE.LineBasicMaterial({ color: COR_EIXO.z, transparent: true, opacity: 0.55, depthTest: false, depthWrite: false, toneMapped: false }),
  };
  private readonly matGrade = new THREE.LineBasicMaterial({ color: COR_GRADE, transparent: true, opacity: 0.4, depthTest: false, depthWrite: false, toneMapped: false });
  private readonly matTracejada = new THREE.LineDashedMaterial({
    color: COR_GUIA,
    dashSize: 0.08,
    gapSize: 0.04,
    depthTest: false,
    depthWrite: false,
    toneMapped: false,
  });

  constructor(raiz: THREE.Object3D) {
    this.grupo.userData = { ghost: true, semPick: true };
    this.grupo.renderOrder = RENDER_ORDER_PREVIA;
    raiz.add(this.grupo);
  }

  atualizar(segs: readonly SegmentoPrevia3DVisual[]): void {
    const chave = segs.map((s) => `${s.a.map((v) => v.toFixed(4)).join(',')}>${s.b.map((v) => v.toFixed(4)).join(',')}${s.dashed ? 'd' : ''}${s.invalid ? 'x' : ''}${s.portKind ?? ''}${s.eixo ?? ''}${s.fina ? 'f' : ''}${s.grade ? 'g' : ''}${s.point ? '@' + s.point.map((v) => v.toFixed(4)).join(',') : ''}`).join('|'); // units-ok: chave interna de cache
    if (chave === this.assinatura) return;
    this.assinatura = chave;
    this.limparMalhas();
    if (!segs.length) return;

    const grade = segs.filter((s) => s.grade && !s.portKind);
    const eixos = segs.filter((s) => s.eixo && !s.grade && !s.portKind && !s.fina);
    const eixosFinos = segs.filter((s) => s.eixo && !s.grade && !s.portKind && s.fina);
    const linhas = segs.filter((s) => !s.portKind && !s.grade && !s.eixo);
    const solidos = linhas.filter((s) => !s.invalid && !s.dashed);
    const tracejados = linhas.filter((s) => !s.invalid && s.dashed);
    const invalidos = linhas.filter((s) => s.invalid);
    const ptsValidos = linhas.filter((s) => s.point && !s.invalid).map((s) => s.point!);
    const ptsInvalidos = linhas.filter((s) => s.point && s.invalid).map((s) => s.point!);
    const portasLivres = segs.filter((s) => s.portKind === 'livre');
    const portasAtivas = segs.filter((s) => s.portKind === 'ativa');

    this.adicionarLinhas(posicoesDeSegmentos(grade), this.matGrade, false);
    for (const e of ['x', 'y', 'z'] as const) {
      this.adicionarLinhas(posicoesDeSegmentos(eixos.filter((s) => s.eixo === e)), this.matEixos[e], false);
      this.adicionarLinhas(posicoesDeSegmentos(eixosFinos.filter((s) => s.eixo === e)), this.matEixosFinos[e], false);
    }
    this.adicionarLinhas(posicoesDeSegmentos(solidos), this.matValida, false);
    this.adicionarLinhas(posicoesDeSegmentos(tracejados), this.matTracejada, true);
    this.adicionarLinhas(posicoesDeSegmentos(invalidos), this.matInvalida, false);
    this.adicionarLinhas(posicoesDeCruzes(ptsValidos), this.matValida, false);
    this.adicionarLinhas(posicoesDeCruzes(ptsInvalidos), this.matInvalida, false);
    this.adicionarLinhas(portasLivres.flatMap((s) => posicoesDeAnel3d(s.point ?? s.a, s.normal, RAIO_PORTA_LIVRE_3D, false)), this.matTracejada, false);
    this.adicionarLinhas(portasAtivas.flatMap((s) => [...posicoesDeAnel3d(s.point ?? s.a, s.normal, RAIO_PORTA_ATIVA_3D, true), ...posicoesDeAnel3d(s.point ?? s.a, s.normal, RAIO_PORTA_ATIVA_3D * 0.5, false)]), this.matValida, false);
  }

  private adicionarLinhas(pos: number[], mat: THREE.Material, tracejado: boolean): void {
    if (!pos.length) return;
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    const lines = new THREE.LineSegments(geo, mat);
    if (tracejado) lines.computeLineDistances();
    lines.userData = { ghost: true, semPick: true };
    lines.renderOrder = RENDER_ORDER_PREVIA;
    this.grupo.add(lines);
    this.geos.push(geo);
  }

  private limparMalhas(): void {
    this.grupo.clear();
    for (const g of this.geos) g.dispose();
    this.geos = [];
  }

  destruir(): void {
    this.limparMalhas();
    this.grupo.removeFromParent();
    this.matValida.dispose();
    this.matInvalida.dispose();
    this.matTracejada.dispose();
    this.matGrade.dispose();
    for (const m of Object.values(this.matEixos)) m.dispose();
    for (const m of Object.values(this.matEixosFinos)) m.dispose();
  }
}
