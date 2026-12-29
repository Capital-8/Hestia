import { chaveAresta, mapaDeArestas, type MalhaControle } from './malhaEditavel.ts';

/*
 * Seleção por laço e por anel (etapa C, parte 4). Funções puras sobre a malha de controle, no estilo dos modeladores de
 * malha: o LAÇO de arestas atravessa os vértices de valência 4 em linha reta; o ANEL de arestas e a FAIXA de faces
 * atravessam quadriláteros pelas arestas opostas. Param em n-gonos, em borda ou ao voltar ao começo.
 */

function arestasDaFace(f: readonly number[]): Array<[number, number]> {
  return f.map((v, i) => [v, f[(i + 1) % f.length]!]);
}

/** Faces (índices) que contêm a aresta `a`-`b`. */
function facesDaAresta(m: MalhaControle, a: number, b: number): number[] {
  const out: number[] = [];
  m.faces.forEach((f, fi) => {
    for (const [x, y] of arestasDaFace(f)) if ((x === a && y === b) || (x === b && y === a)) out.push(fi);
  });
  return out;
}

/** Faixa de quadriláteros que atravessa `aresta` ("a-b") a partir da face `inicial`. */
function faixa(m: MalhaControle, inicial: number, aresta: string): { faces: number[]; arestas: string[] } {
  const faces: number[] = [];
  const arestas = new Set<string>();
  const vistas = new Set<number>();
  const andar = (inicioFace: number, inicioAresta: string): void => {
    let fi = inicioFace;
    let chave = inicioAresta;
    while (!vistas.has(fi)) {
      const f = m.faces[fi]!;
      if (f.length !== 4) return;
      vistas.add(fi);
      faces.push(fi);
      arestas.add(chave);
      const es = arestasDaFace(f);
      const i = es.findIndex(([x, y]) => chaveAresta(x, y) === chave);
      if (i < 0) return;
      const [ox, oy] = es[(i + 2) % 4]!;
      const oposta = chaveAresta(ox, oy);
      arestas.add(oposta);
      const vizinha = facesDaAresta(m, ox, oy).find((g) => g !== fi);
      if (vizinha === undefined) return;
      fi = vizinha;
      chave = oposta;
    }
  };
  andar(inicial, aresta);
  // Sentido contrário: atravessa a própria aresta inicial.
  const [a, b] = aresta.split('-').map(Number) as [number, number];
  const lado = facesDaAresta(m, a, b).find((g) => g !== inicial);
  if (lado !== undefined) andar(lado, aresta);
  return { faces, arestas: [...arestas] };
}

/** Anel de arestas: as arestas paralelas atravessadas a partir de `aresta` ("a-b"). */
export function anelDeArestas(m: MalhaControle, aresta: string): string[] {
  const [a, b] = aresta.split('-').map(Number) as [number, number];
  const f = facesDaAresta(m, a, b).find((g) => m.faces[g]!.length === 4);
  return f === undefined ? [aresta] : faixa(m, f, aresta).arestas;
}

/** Faixa de faces que contém `face`, atravessada pela aresta `aresta` da face (ou pela primeira, se ausente). */
export function faixaDeFaces(m: MalhaControle, face: number, aresta?: string): number[] {
  const f = m.faces[face];
  if (f === undefined || f.length !== 4) return [face];
  const es = arestasDaFace(f).map(([x, y]) => chaveAresta(x, y));
  const e = aresta !== undefined && es.includes(aresta) ? aresta : es[0]!;
  return faixa(m, face, e).faces;
}

/** Laço de arestas: de `aresta` ("a-b") para os dois lados, atravessando vértices de 4 arestas em linha reta. */
export function lacoDeArestas(m: MalhaControle, aresta: string): string[] {
  const existentes = mapaDeArestas(m);
  if (!existentes.has(aresta)) return [];
  const vizinhos = new Map<number, Set<number>>();
  for (const info of existentes.values()) {
    (vizinhos.get(info.a) ?? vizinhos.set(info.a, new Set()).get(info.a)!).add(info.b);
    (vizinhos.get(info.b) ?? vizinhos.set(info.b, new Set()).get(info.b)!).add(info.a);
  }
  /** Próximo vértice ao passar por `por` vindo de `de`; `null` se não há continuação única em linha. */
  const seguir = (de: number, por: number): number | null => {
    const comuns = new Set<number>();
    for (const f of m.faces) {
      const i = f.indexOf(por);
      if (i < 0) continue;
      const ant = f[(i + f.length - 1) % f.length]!;
      const prox = f[(i + 1) % f.length]!;
      if (ant === de) comuns.add(prox);
      else if (prox === de) comuns.add(ant);
    }
    const cand = [...(vizinhos.get(por) ?? [])].filter((c) => c !== de && !comuns.has(c));
    return (vizinhos.get(por)?.size ?? 0) === 4 && cand.length === 1 ? cand[0]! : null;
  };
  const saida = new Set<string>([aresta]);
  const [a, b] = aresta.split('-').map(Number) as [number, number];
  for (const [de0, por0] of [[a, b], [b, a]] as Array<[number, number]>) {
    let de = de0;
    let por = por0;
    for (let n = 0; n < 10000; n++) {
      const prox = seguir(de, por);
      if (prox === null) break;
      const k = chaveAresta(por, prox);
      if (saida.has(k)) break;
      saida.add(k);
      de = por;
      por = prox;
    }
  }
  return [...saida];
}
