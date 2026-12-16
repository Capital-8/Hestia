import * as THREE from 'three';

/*
 * Realces do EDITOR DE MALHA no visualizador da família (etapa C): arestas da malha de controle, pontos dos vértices e o que
 * está selecionado. Só desenha: quem escolhe o elemento sob o ponteiro e quem grava é o app (apps/web, `useEditorMalha`).
 * Tudo em metros no sistema da família, sem teste de profundidade, para a gaiola aparecer por cima do sólido.
 */

export interface DadosEditorMalha {
  /** x,y,z de cada vértice de controle (m, família). */
  pontos: readonly number[];
  faces: readonly (readonly number[])[];
  modo: 'vertice' | 'aresta' | 'face';
  /** Vértices, arestas ("a-b") e faces selecionados, já como texto. */
  selecionados: readonly string[];
}

const COR_ARESTA = 0x3b82f6;
const COR_SELECAO = 0xff9f1a;

function chave(a: number, b: number): string {
  return a < b ? `${a}-${b}` : `${b}-${a}`;
}

export class EditorMalhaNaCena {
  readonly grupo = new THREE.Group();
  private readonly agendar: () => void;
  private objetos: Array<THREE.Object3D & { geometry?: THREE.BufferGeometry; material?: THREE.Material | THREE.Material[] }> = [];

  constructor(agendar: () => void) {
    this.agendar = agendar;
    this.grupo.renderOrder = 999;
  }

  /** Mostra a gaiola (ou esconde, com `null`). Recria os objetos: a malha de controle é pequena. */
  definir(dados: DadosEditorMalha | null): void {
    this.limpar();
    if (dados !== null && dados.pontos.length >= 9) this.montar(dados);
    this.agendar();
  }

  private adicionar(o: THREE.Object3D & { geometry?: THREE.BufferGeometry; material?: THREE.Material | THREE.Material[] }): void {
    o.renderOrder = 999;
    this.objetos.push(o);
    this.grupo.add(o);
  }

  private montar(d: DadosEditorMalha): void {
    const sel = new Set(d.selecionados);
    const P = (i: number): [number, number, number] => [d.pontos[i * 3] ?? 0, d.pontos[i * 3 + 1] ?? 0, d.pontos[i * 3 + 2] ?? 0];
    const normais: number[] = [];
    const destacadas: number[] = [];
    const vistas = new Set<string>();
    d.faces.forEach((f, fi) => {
      for (let i = 0; i < f.length; i++) {
        const a = f[i]!;
        const b = f[(i + 1) % f.length]!;
        const k = chave(a, b);
        if (vistas.has(k)) continue;
        vistas.add(k);
        const alvo = d.modo === 'aresta' && sel.has(k) ? destacadas : normais;
        alvo.push(...P(a), ...P(b));
      }
      void fi;
    });
    const linhas = (posicoes: number[], cor: number): void => {
      if (posicoes.length === 0) return;
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(posicoes, 3));
      const l = new THREE.LineSegments(g, new THREE.LineBasicMaterial({ color: cor, depthTest: false, transparent: true }));
      this.adicionar(l);
    };
    linhas(normais, COR_ARESTA);
    linhas(destacadas, COR_SELECAO);

    if (d.modo === 'face') {
      const tri: number[] = [];
      for (const id of d.selecionados) {
        const f = d.faces[Number(id)];
        if (f === undefined) continue;
        for (let i = 1; i + 1 < f.length; i++) tri.push(...P(f[0]!), ...P(f[i]!), ...P(f[i + 1]!));
      }
      if (tri.length > 0) {
        const g = new THREE.BufferGeometry();
        g.setAttribute('position', new THREE.Float32BufferAttribute(tri, 3));
        this.adicionar(new THREE.Mesh(g, new THREE.MeshBasicMaterial({ color: COR_SELECAO, transparent: true, opacity: 0.35, depthTest: false, side: THREE.DoubleSide })));
      }
    }

    const n = Math.floor(d.pontos.length / 3);
    const claros: number[] = [];
    const escolhidos: number[] = [];
    const doModo = new Set<number>();
    if (d.modo === 'vertice') for (const id of d.selecionados) doModo.add(Number(id));
    else if (d.modo === 'aresta') {
      for (const id of d.selecionados) for (const v of id.split('-')) doModo.add(Number(v));
    }
    for (let i = 0; i < n; i++) (doModo.has(i) ? escolhidos : claros).push(...P(i));
    const pontos = (posicoes: number[], cor: number, tamanho: number): void => {
      if (posicoes.length === 0) return;
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(posicoes, 3));
      this.adicionar(new THREE.Points(g, new THREE.PointsMaterial({ color: cor, size: tamanho, sizeAttenuation: false, depthTest: false, transparent: true })));
    };
    pontos(claros, d.modo === 'vertice' ? COR_ARESTA : 0x93c5fd, d.modo === 'vertice' ? 8 : 5);
    pontos(escolhidos, COR_SELECAO, 11);
  }

  private limpar(): void {
    for (const o of this.objetos) {
      this.grupo.remove(o);
      o.geometry?.dispose();
      const m = o.material;
      if (Array.isArray(m)) for (const x of m) x.dispose();
      else m?.dispose();
    }
    this.objetos = [];
  }

  destruir(): void {
    this.limpar();
  }
}
