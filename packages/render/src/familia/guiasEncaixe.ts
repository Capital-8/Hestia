import * as THREE from 'three';

/*
 * Guias visuais do encaixe do arrasto de módulo aninhado (D1e). Cada guia é o contorno da face do encaixe (um retângulo
 * no plano perpendicular ao eixo, na posição final da aresta), sobre a caixa do módulo que está sendo arrastado. Linha
 * cheia para 'encosta' e tracejada para 'alinha'. Sem depth test: a guia aparece por cima das peças. Tudo em metros
 * (o chamador converte de mm com `mmParaMetros`). Não é lido de volta: só mostra o que o arrasto decidiu.
 */

export type EixoGuia = 0 | 1 | 2;
export type Segmento = [[number, number, number], [number, number, number]];

export interface GuiaVisual {
  eixo: EixoGuia;
  tipo: 'encosta' | 'alinha';
  /** Coordenada final da face no eixo, em metros. */
  posicaoM: number;
}

export interface CaixaVisual {
  min: readonly [number, number, number];
  max: readonly [number, number, number];
}

/** Cor de destaque do app (`--accent` no tema claro). */
const COR_GUIA = 0x0078d4;
const RENDER_ORDER_GUIA = 40;
const TRACO_M = 0.025;
const ESPACO_M = 0.015;

/** Os dois eixos do plano de cada eixo, em ordem cíclica (X → Y, Z; Y → Z, X; Z → X, Y). */
const PLANO_DO_EIXO: Readonly<Record<EixoGuia, readonly [EixoGuia, EixoGuia]>> = {
  0: [1, 2],
  1: [2, 0],
  2: [0, 1],
};

/** Conversão mm → m (divisão direta, sem `-0`). */
export function mmParaMetros(mm: number): number {
  const m = mm / 1000;
  return m === 0 ? 0 : m;
}

/** A guia 'alinha' é tracejada; a 'encosta' é linha cheia. */
export function ehTracejada(tipo: GuiaVisual['tipo']): boolean {
  return tipo === 'alinha';
}

/**
 * Quatro arestas do contorno da face: o retângulo no plano perpendicular a `eixo` em `posicaoM`, cobrindo a caixa nos
 * outros dois eixos. Cada aresta é um par de pontos (início, fim), em metros.
 */
export function arestasDaGuia(eixo: EixoGuia, posicaoM: number, caixa: CaixaVisual): Segmento[] {
  const [a, b] = PLANO_DO_EIXO[eixo];
  const ponto = (u: number, v: number): [number, number, number] => {
    const p: [number, number, number] = [0, 0, 0];
    p[eixo] = posicaoM;
    p[a] = u;
    p[b] = v;
    return p;
  };
  const q0 = ponto(caixa.min[a], caixa.min[b]);
  const q1 = ponto(caixa.max[a], caixa.min[b]);
  const q2 = ponto(caixa.max[a], caixa.max[b]);
  const q3 = ponto(caixa.min[a], caixa.max[b]);
  return [
    [q0, q1],
    [q1, q2],
    [q2, q3],
    [q3, q0],
  ];
}

/** Guias do encaixe no visualizador: `definirGuias` troca as guias atuais; `limpar` as remove (sem liberar o grupo). */
export class GuiasEncaixe {
  private readonly grupo = new THREE.Group();
  private readonly materialSolido = new THREE.LineBasicMaterial({
    color: COR_GUIA,
    depthTest: false,
    depthWrite: false,
    toneMapped: false,
  });
  private readonly materialTracejado = new THREE.LineDashedMaterial({
    color: COR_GUIA,
    dashSize: TRACO_M,
    gapSize: ESPACO_M,
    depthTest: false,
    depthWrite: false,
    toneMapped: false,
  });
  private geometrias: THREE.BufferGeometry[] = [];
  private destruido = false;

  constructor(raiz: THREE.Object3D) {
    this.grupo.visible = false;
    this.grupo.userData = { semPick: true };
    raiz.add(this.grupo);
  }

  /** Mostra as guias sobre a caixa (metros). Caixa null ou lista vazia esconde tudo. */
  definirGuias(guias: readonly GuiaVisual[], caixa: CaixaVisual | null): void {
    if (this.destruido) return;
    this.limpar();
    if (caixa === null) return;
    for (const guia of guias) {
      const geometria = new THREE.BufferGeometry();
      const pontos = arestasDaGuia(guia.eixo, guia.posicaoM, caixa).flatMap(([p, q]) => [...p, ...q]);
      geometria.setAttribute('position', new THREE.Float32BufferAttribute(pontos, 3));
      this.geometrias.push(geometria);
      const tracejada = ehTracejada(guia.tipo);
      const linhas = new THREE.LineSegments(geometria, tracejada ? this.materialTracejado : this.materialSolido);
      if (tracejada) linhas.computeLineDistances();
      linhas.renderOrder = RENDER_ORDER_GUIA;
      linhas.userData = { semPick: true };
      this.grupo.add(linhas);
    }
    this.grupo.visible = guias.length > 0;
  }

  /** Remove as guias e libera as geometrias delas (os materiais são compartilhados e ficam até `destruir`). */
  limpar(): void {
    for (const geometria of this.geometrias) geometria.dispose();
    this.geometrias = [];
    this.grupo.clear();
    this.grupo.visible = false;
  }

  destruir(): void {
    if (this.destruido) return;
    this.limpar();
    this.destruido = true;
    this.grupo.removeFromParent();
    this.materialSolido.dispose();
    this.materialTracejado.dispose();
  }
}
