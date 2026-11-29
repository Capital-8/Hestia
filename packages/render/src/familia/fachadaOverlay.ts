import * as THREE from 'three';
import { COR_SEL_VAO, criarBlocoVisual, descartarBlocoVisual, type BlocoVisual } from './vaosOverlayApoio.ts';

/*
 * Desenho da FACHADA no 3D (frentes por área): as linhas da grade (bordas, faces das prateleiras e divisórias, cortes),
 * o fantasma do retângulo que está sendo desenhado, o realce da parte selecionada e a guia do corte sob o mouse. Tudo em
 * placas finas no plano da frente, sem entrar no picking. As coordenadas chegam em mm (x da esquerda, z do início da grade).
 */

export interface RetanguloFachadaMm {
  x0: number;
  x1: number;
  z0: number;
  z1: number;
}

export interface GradeFachada {
  xs: readonly number[];
  zs: readonly number[];
  /** Posições (mm) dos cortes da fachada, destacados das faces das prateleiras e divisórias. */
  cortesX: readonly number[];
  cortesZ: readonly number[];
}

const COR_LINHA = 0x64748b;
const COR_CORTE = 0xf97316;
const COR_FANTASMA_OK = 0x16a34a;
const COR_FANTASMA_ERRO = 0xef4444;
const COR_GUIA = 0xf97316;
/** Afastamento (m) à frente do plano da fachada, para não brigar com a profundidade das portas. */
const AFASTAMENTO_M = 0.004;
const ESPESSURA_M = 0.002;
const GROSSURA_GUIA_M = 0.004;

/** Ponto (mm) em que o raio cruza o plano da fachada y = `yM` (metros); `null` se o raio é paralelo ou aponta para longe. */
export function pontoNoPlanoDaFachada(raio: THREE.Ray, yM: number): { xMm: number; zMm: number } | null {
  const plano = new THREE.Plane(new THREE.Vector3(0, 1, 0), -yM);
  const alvo = new THREE.Vector3();
  if (raio.intersectPlane(plano, alvo) === null) return null;
  return { xMm: alvo.x * 1000, zMm: alvo.z * 1000 };
}

export class FachadaOverlay {
  readonly grupo = new THREE.Group();
  private readonly linhas: THREE.LineSegments;
  private readonly linhasCortes: THREE.LineSegments;
  private readonly matLinha = new THREE.LineBasicMaterial({ color: COR_LINHA, transparent: true, opacity: 0.7, depthTest: false });
  private readonly matCorte = new THREE.LineBasicMaterial({ color: COR_CORTE, transparent: true, opacity: 0.95, depthTest: false });
  private readonly fantasma: BlocoVisual;
  private readonly parteSel: BlocoVisual;
  private readonly guia: BlocoVisual;
  private grade: GradeFachada | null = null;
  private gradeVisivel = false;
  private espessuraCorpoM = 0.018;

  constructor(geoCaixa: THREE.BufferGeometry, geoArestas: THREE.EdgesGeometry) {
    this.grupo.name = 'fachada_overlay';
    this.linhas = new THREE.LineSegments(new THREE.BufferGeometry(), this.matLinha);
    this.linhasCortes = new THREE.LineSegments(new THREE.BufferGeometry(), this.matCorte);
    this.linhas.renderOrder = 20;
    this.linhasCortes.renderOrder = 21;
    this.fantasma = criarBlocoVisual(geoCaixa, geoArestas, 'fachada_fantasma', COR_FANTASMA_OK, 0.38, COR_FANTASMA_OK, 0.95);
    this.parteSel = criarBlocoVisual(geoCaixa, geoArestas, 'fachada_parte_sel', COR_SEL_VAO, 0.3, COR_SEL_VAO, 1);
    this.guia = criarBlocoVisual(geoCaixa, geoArestas, 'fachada_guia', COR_GUIA, 0.85, COR_GUIA, 1);
    this.grupo.add(this.linhas, this.linhasCortes, this.fantasma.grupo, this.parteSel.grupo, this.guia.grupo);
    this.linhas.visible = false;
    this.linhasCortes.visible = false;
  }

  /** Espessura do corpo (mm): define quanto as placas ficam à frente da porta (que ocupa y de −esp a 0). */
  definirEspessura(mm: number): void {
    this.espessuraCorpoM = Math.max(0.004, mm / 1000);
    this.reconstruirLinhas();
  }

  private get y(): number {
    return -this.espessuraCorpoM - AFASTAMENTO_M;
  }

  /** Mostra ou esconde as linhas da grade (só nas ferramentas da fachada). */
  definirGradeVisivel(visivel: boolean): void {
    this.gradeVisivel = visivel;
    this.linhas.visible = visivel && this.grade !== null;
    this.linhasCortes.visible = visivel && this.grade !== null;
  }

  definirGrade(grade: GradeFachada | null): void {
    this.grade = grade;
    this.reconstruirLinhas();
    this.definirGradeVisivel(this.gradeVisivel);
  }

  private reconstruirLinhas(): void {
    const g = this.grade;
    this.linhas.geometry.dispose();
    this.linhasCortes.geometry.dispose();
    if (g === null || g.xs.length < 2 || g.zs.length < 2) {
      this.linhas.geometry = new THREE.BufferGeometry();
      this.linhasCortes.geometry = new THREE.BufferGeometry();
      return;
    }
    const x0 = g.xs[0]! / 1000;
    const x1 = g.xs[g.xs.length - 1]! / 1000;
    const z0 = g.zs[0]! / 1000;
    const z1 = g.zs[g.zs.length - 1]! / 1000;
    const y = this.y;
    const eh = (lista: readonly number[], v: number): boolean => lista.some((c) => Math.abs(c - v) < 0.5);
    const comuns: number[] = [];
    const cortes: number[] = [];
    for (const x of g.xs) (eh(g.cortesX, x) ? cortes : comuns).push(x / 1000, y, z0, x / 1000, y, z1);
    for (const z of g.zs) (eh(g.cortesZ, z) ? cortes : comuns).push(x0, y, z / 1000, x1, y, z / 1000);
    this.linhas.geometry = new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(comuns, 3));
    this.linhasCortes.geometry = new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(cortes, 3));
  }

  private placa(bloco: BlocoVisual, r: RetanguloFachadaMm, cor: number | null): void {
    bloco.grupo.position.set((r.x0 + r.x1) / 2000, this.y, (r.z0 + r.z1) / 2000);
    bloco.grupo.scale.set(Math.max(1e-4, (r.x1 - r.x0) / 1000), ESPESSURA_M, Math.max(1e-4, (r.z1 - r.z0) / 1000));
    if (cor !== null) {
      bloco.material.color.setHex(cor);
      bloco.materialArestas.color.setHex(cor);
    }
    bloco.grupo.visible = true;
  }

  /** Retângulo que o usuário está desenhando; verde quando vale, vermelho quando não. `null` esconde. */
  definirFantasma(r: RetanguloFachadaMm | null, valido = true): void {
    if (r === null) this.fantasma.grupo.visible = false;
    else this.placa(this.fantasma, r, valido ? COR_FANTASMA_OK : COR_FANTASMA_ERRO);
  }

  /** Realce da parte da fachada selecionada. */
  definirParteSelecionada(r: RetanguloFachadaMm | null): void {
    if (r === null) this.parteSel.grupo.visible = false;
    else this.placa(this.parteSel, r, null);
  }

  /** Guia do corte sob o mouse: linha vertical (`x`) ou horizontal (`z`) em `posMm` ao longo da frente. */
  definirGuia(eixo: 'x' | 'z' | null, posMm: number | null): void {
    const g = this.grade;
    if (eixo === null || posMm === null || g === null || g.xs.length < 2 || g.zs.length < 2) {
      this.guia.grupo.visible = false;
      return;
    }
    const xa = g.xs[0]!;
    const xb = g.xs[g.xs.length - 1]!;
    const za = g.zs[0]!;
    const zb = g.zs[g.zs.length - 1]!;
    const meia = (GROSSURA_GUIA_M * 1000) / 2;
    const r = eixo === 'x'
      ? { x0: posMm - meia, x1: posMm + meia, z0: za, z1: zb }
      : { x0: xa, x1: xb, z0: posMm - meia, z1: posMm + meia };
    this.placa(this.guia, r, null);
  }

  destruir(): void {
    this.linhas.geometry.dispose();
    this.linhasCortes.geometry.dispose();
    this.matLinha.dispose();
    this.matCorte.dispose();
    descartarBlocoVisual(this.fantasma);
    descartarBlocoVisual(this.parteSel);
    descartarBlocoVisual(this.guia);
    this.grupo.clear();
  }
}
