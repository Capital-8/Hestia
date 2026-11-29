import { fantasmaDaFrente, folhaDoVaoNaGrade, frenteDosMarcados, type FolhaVao } from '@hestia/model';
import * as THREE from 'three';
import type { VaoResolvido } from './tiposVisualizador.ts';
import {
  COR_FANTASMA_FRENTE,
  COR_FANTASMA_FRENTE_ARESTA,
  COR_SEL_VAO,
  criarBlocoVisual,
  descartarBlocoVisual,
  type BlocoVisual,
} from './vaosOverlayApoio.ts';

/*
 * Marcas do modo Frente (F3D-3): realce azul translúcido de cada vão marcado e o fantasma da frente que cobre TODOS
 * eles. O fantasma é cinza quando os marcados formam retângulo e vermelho quando não formam (mostra a caixa dos
 * marcados). Fica fora do picking: não interfere no clique.
 */

const COR_FANTASMA_INVALIDO = 0xef4444;
const COR_FANTASMA_INVALIDO_ARESTA = 0xb91c1c;
const COR_HOVER_FRENTE = 0xcbd5e1;
const COR_HOVER_FRENTE_ARESTA = 0x94a3b8;
const ESPESSURA_FANTASMA_M = 0.002;

type GradeMm = { xs: number[]; zs: number[] };

/** Vãos folha de `vaos` como células da grade (mm), para a área da frente. */
function folhasDaGrade(vaos: readonly VaoResolvido[], grade: GradeMm): FolhaVao[] {
  const folhas: FolhaVao[] = [];
  for (const vao of vaos) {
    if (!vao.folha) continue;
    const folha = folhaDoVaoNaGrade(
      {
        id: vao.id,
        x0: vao.min[0] * 1000,
        x1: vao.max[0] * 1000,
        z0: vao.min[2] * 1000,
        z1: vao.max[2] * 1000,
      },
      grade,
    );
    if (folha !== null) folhas.push(folha);
  }
  return folhas;
}

/** Posiciona o bloco sobre a caixa do vão (mesma geometria do realce de hover e de seleção). */
function posicionarEmCaixa(
  bloco: BlocoVisual,
  min: readonly [number, number, number],
  max: readonly [number, number, number],
): void {
  bloco.grupo.position.set((min[0] + max[0]) / 2, (min[1] + max[1]) / 2, (min[2] + max[2]) / 2);
  bloco.grupo.scale.set(
    Math.max(1e-4, max[0] - min[0]),
    Math.max(1e-4, max[1] - min[1]),
    Math.max(1e-4, max[2] - min[2]),
  );
}

/** Põe a placa fina do fantasma no plano `y` (metros), com o retângulo x0..x1 e z0..z1 (metros). */
function posicionarPlaca(
  bloco: BlocoVisual,
  retangulo: { x0: number; x1: number; z0: number; z1: number },
  y: number,
  cor: number,
  corArestas: number,
): void {
  bloco.grupo.position.set((retangulo.x0 + retangulo.x1) / 2, y, (retangulo.z0 + retangulo.z1) / 2);
  bloco.grupo.scale.set(
    Math.max(1e-4, retangulo.x1 - retangulo.x0),
    ESPESSURA_FANTASMA_M,
    Math.max(1e-4, retangulo.z1 - retangulo.z0),
  );
  bloco.material.color.setHex(cor);
  bloco.materialArestas.color.setHex(corArestas);
  bloco.grupo.visible = true;
}

/** Realces dos vãos marcados e o fantasma da frente que os cobre (modo Frente no 3D). */
export class MarcasFrenteOverlay {
  readonly grupo = new THREE.Group();
  private readonly geoCaixa: THREE.BufferGeometry;
  private readonly geoArestas: THREE.EdgesGeometry;
  private readonly realces = new Map<string, BlocoVisual>();
  private readonly fantasma: BlocoVisual;
  private readonly hover: BlocoVisual;

  constructor(geoCaixa: THREE.BufferGeometry, geoArestas: THREE.EdgesGeometry) {
    this.geoCaixa = geoCaixa;
    this.geoArestas = geoArestas;
    this.grupo.name = 'frente_marcados';
    this.fantasma = criarBlocoVisual(geoCaixa, geoArestas, 'frente_marcados_fantasma', COR_FANTASMA_FRENTE, 0.4, COR_FANTASMA_FRENTE_ARESTA, 0.9);
    this.hover = criarBlocoVisual(geoCaixa, geoArestas, 'frente_hover', COR_HOVER_FRENTE, 0.4, COR_HOVER_FRENTE_ARESTA, 0.9);
    this.grupo.add(this.fantasma.grupo, this.hover.grupo);
  }

  /**
   * Fantasma da frente do vão sob o cursor (cinza claro). Aparece só enquanto esse vão NÃO está marcado: sem marcação
   * é o único fantasma do modo Frente; com marcação, some sobre os vãos já marcados (que ficam em azul).
   */
  atualizarHover(
    vao: VaoResolvido,
    vaos: readonly VaoResolvido[],
    marcados: readonly string[],
    grade: GradeMm | null,
    espessuraMm: number,
    baseY: number | null,
  ): void {
    if (grade === null || marcados.includes(vao.id)) {
      this.hover.grupo.visible = false;
      return;
    }
    const area = frenteDosMarcados([vao.id], folhasDaGrade(vaos, grade));
    const fantasma = typeof area === 'string' ? null : fantasmaDaFrente(area, grade, espessuraMm);
    if (fantasma === null || typeof fantasma === 'string') {
      this.hover.grupo.visible = false;
      return;
    }
    const y = (baseY ?? vao.min[1]) - 0.002;
    posicionarPlaca(
      this.hover,
      { x0: fantasma.x0 / 1000, x1: fantasma.x1 / 1000, z0: fantasma.z0 / 1000, z1: fantasma.z1 / 1000 },
      y,
      COR_HOVER_FRENTE,
      COR_HOVER_FRENTE_ARESTA,
    );
  }

  /** Esconde o fantasma do vão sob o cursor (o cursor saiu dos vãos). */
  esconderHover(): void {
    this.hover.grupo.visible = false;
  }

  /**
   * Atualiza realces e fantasma para `marcados` (ids na ordem da marcação). `grade` nula esconde o fantasma. `baseY` é
   * o plano da face da caixa em metros; sem ele, o fantasma usa o piso do primeiro vão marcado.
   */
  atualizar(
    vaos: readonly VaoResolvido[],
    marcados: readonly string[],
    grade: GradeMm | null,
    espessuraMm: number,
    baseY: number | null,
  ): void {
    const porId = new Map(vaos.map((vao) => [vao.id, vao]));
    const presentes = marcados.flatMap((id) => {
      const vao = porId.get(id);
      return vao === undefined ? [] : [vao];
    });
    this.atualizarRealces(presentes);
    if (grade === null || presentes.length === 0) {
      this.fantasma.grupo.visible = false;
      return;
    }

    const y = (baseY ?? presentes[0]!.min[1]) - 0.002;
    const area = frenteDosMarcados(marcados, folhasDaGrade(vaos, grade));
    const fantasma = typeof area === 'string' ? null : fantasmaDaFrente(area, grade, espessuraMm);
    if (fantasma !== null && typeof fantasma !== 'string') {
      posicionarPlaca(
        this.fantasma,
        { x0: fantasma.x0 / 1000, x1: fantasma.x1 / 1000, z0: fantasma.z0 / 1000, z1: fantasma.z1 / 1000 },
        y,
        COR_FANTASMA_FRENTE,
        COR_FANTASMA_FRENTE_ARESTA,
      );
      return;
    }
    // Marcados que não formam retângulo: a caixa de todos aparece em vermelho.
    posicionarPlaca(
      this.fantasma,
      {
        x0: Math.min(...presentes.map((vao) => vao.min[0])),
        x1: Math.max(...presentes.map((vao) => vao.max[0])),
        z0: Math.min(...presentes.map((vao) => vao.min[2])),
        z1: Math.max(...presentes.map((vao) => vao.max[2])),
      },
      y,
      COR_FANTASMA_INVALIDO,
      COR_FANTASMA_INVALIDO_ARESTA,
    );
  }

  /** Libera os materiais dos realces e do fantasma (chamado na destruição do overlay). */
  descartar(): void {
    for (const bloco of this.realces.values()) descartarBlocoVisual(bloco);
    this.realces.clear();
    descartarBlocoVisual(this.fantasma);
    descartarBlocoVisual(this.hover);
    this.grupo.clear();
  }

  private atualizarRealces(presentes: readonly VaoResolvido[]): void {
    const ids = new Set(presentes.map((vao) => vao.id));
    for (const [id, bloco] of this.realces) {
      if (ids.has(id)) continue;
      this.grupo.remove(bloco.grupo);
      descartarBlocoVisual(bloco);
      this.realces.delete(id);
    }
    for (const vao of presentes) {
      let bloco = this.realces.get(vao.id);
      if (bloco === undefined) {
        bloco = criarBlocoVisual(this.geoCaixa, this.geoArestas, 'vao_marcado', COR_SEL_VAO, 0.22, COR_SEL_VAO, 0.9);
        this.realces.set(vao.id, bloco);
        this.grupo.add(bloco.grupo);
      }
      posicionarEmCaixa(bloco, vao.min, vao.max);
      bloco.grupo.visible = true;
    }
  }
}
