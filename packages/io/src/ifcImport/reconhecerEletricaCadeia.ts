import { add3, applyMat, composeMat, dot3, len3, mul3, sub3, type IfcFile, type Pt3 } from './ifc.ts';
import type { StepEntity } from './step.ts';
import { extrusoesDoItem, type ExtrusaoReta, type SegmentoReta } from './reconhecerEletricaGeometriaMalha.ts';
import { placementDoProduto } from './reconhecerEletricaGeometriaLimites.ts';

/*
 * Conduto com joelhos ou curva: o produto do arquivo é uma cadeia de cilindros (extrusões de perfil circular), com uma
 * esfera em cada joelho. A cadeia vira trechos retos consecutivos; eixo, raio e vértices saem do arquivo. Nada é adivinhado:
 * cadeia ramificada, com vão, com raios diferentes ou com quina viva sem esfera continua genérica. Única exceção ao vão: o
 * que fica DENTRO do corpo de um quadro (o toco além da face por onde o conduto entra) sai, e o trecho termina na face.
 */

/** Pontas e centros de esfera a até esta distância são o mesmo vértice (m). */
const TOL_VERTICE = 0.001;
/** Diferença de diâmetro aceita entre os cilindros de uma cadeia (m). */
const TOL_DIAMETRO = 0.0001;
/** Desvio máximo do eixo original ao juntar as fatias de uma curva (m). */
export const DESVIO_MAXIMO_CURVA_M = 0.005;
/** Deflexão máxima (graus) entre duas fatias sem esfera para serem a mesma curva; acima disso é quina viva. */
const DEFLEXAO_MAXIMA_CURVA = 30;
/** Fração máxima de comprimento que a simplificação pode tirar do produto. */
const PERDA_MAXIMA_COMPRIMENTO = 0.01;
/** Teto de cilindros por produto (a busca de vértices é quadrática). */
const MAXIMO_CILINDROS = 200;

export interface CadeiaDeConduto {
  /** Trechos na ordem do percurso: o fim de um é o início do seguinte. */
  trechos: SegmentoReta[];
  /** Soma dos comprimentos dos cilindros do arquivo (m). */
  comprimentoOriginal: number;
  /** Maior distância de um vértice do arquivo ao trecho que o substituiu (m); zero sem curva. */
  desvio: number;
}

const distancia = (a: Pt3, b: Pt3): number => len3(sub3(a, b));

function distanciaAoSegmento(p: Pt3, a: Pt3, b: Pt3): number {
  const d = sub3(b, a);
  const L2 = dot3(d, d);
  const t = L2 > 0 ? Math.max(0, Math.min(1, dot3(sub3(p, a), d) / L2)) : 0;
  return distancia(p, add3(a, mul3(d, t)));
}

/** Simplificação por desvio máximo (mantém as duas pontas); devolve os índices mantidos. */
function simplificar(v: readonly Pt3[], i: number, j: number, manter: Set<number>): void {
  let pior = -1;
  let dist = DESVIO_MAXIMO_CURVA_M;
  for (let k = i + 1; k < j; k++) {
    const d = distanciaAoSegmento(v[k]!, v[i]!, v[j]!);
    if (d > dist) { dist = d; pior = k; }
  }
  if (pior < 0) return;
  manter.add(pior);
  simplificar(v, i, pior, manter);
  simplificar(v, pior, j, manter);
}

function lerItens(f: IfcFile, e: StepEntity): { cilindros: ExtrusaoReta[]; esferas: Pt3[] } | null {
  const shape = f.ent(e, 6);
  if (!shape) return null;
  const mat = placementDoProduto(f, e);
  const cilindros: ExtrusaoReta[] = [];
  const esferas: Pt3[] = [];
  for (const rep of f.list(shape, 2)) {
    if (f.text(rep, 1).toUpperCase() !== 'BODY') continue;
    for (const item of f.list(rep, 3)) {
      if (item.type === 'IFCSPHERE') {
        esferas.push(applyMat(composeMat(mat, f.axisPlacement(item.args[0])), { x: 0, y: 0, z: 0 }));
      } else if (item.type === 'IFCEXTRUDEDAREASOLID' && f.ent(item, 0)?.type === 'IFCCIRCLEPROFILEDEF') {
        if (!extrusoesDoItem(f, item, mat, cilindros) || cilindros.length > MAXIMO_CILINDROS) return null;
      } else return null;
    }
  }
  return cilindros.length >= 2 ? { cilindros, esferas } : null;
}

/** Caixa (m, no mundo) do corpo de um quadro no arquivo. */
export interface CorpoDeQuadro {
  min: Pt3;
  max: Pt3;
}

const noCorpo = (p: Pt3, q: CorpoDeQuadro): boolean =>
  (['x', 'y', 'z'] as const).every((k) => p[k] >= q.min[k] - TOL_VERTICE && p[k] <= q.max[k] + TOL_VERTICE);

/**
 * Cadeia partida em dois pedaços, um inteiro dentro de um quadro e o outro começando na face ou dentro dele: devolve os
 * cilindros de fora. Nos demais casos devolve todos (e o vão continua recusando o produto).
 */
function semTocoNoQuadro(cilindros: ExtrusaoReta[], quadros: readonly CorpoDeQuadro[]): ExtrusaoReta[] {
  const toca = (a: ExtrusaoReta, b: ExtrusaoReta): boolean =>
    [a.a, a.b].some((p) => distancia(p, b.a) <= TOL_VERTICE || distancia(p, b.b) <= TOL_VERTICE);
  const pedacos: ExtrusaoReta[][] = [];
  for (const c of cilindros) {
    const ligados = pedacos.filter((p) => p.some((x) => toca(x, c)));
    for (const l of ligados) pedacos.splice(pedacos.indexOf(l), 1);
    pedacos.push([...ligados.flat(), c]);
  }
  if (pedacos.length !== 2) return cilindros;
  for (const q of quadros) {
    const dentro = pedacos.findIndex((p) => p.every((c) => noCorpo(c.a, q) && noCorpo(c.b, q)));
    if (dentro < 0) continue;
    const fora = pedacos[1 - dentro]!;
    if (fora.some((c) => noCorpo(c.a, q) || noCorpo(c.b, q))) return fora;
  }
  return cilindros;
}

/** Cadeia de trechos retos do produto, ou `null` quando a geometria não a sustenta. */
export function cadeiaDoConduto(f: IfcFile, e: StepEntity, quadros: readonly CorpoDeQuadro[] = []): CadeiaDeConduto | null {
  const itens = lerItens(f, e);
  if (!itens) return null;
  const cilindros = semTocoNoQuadro(itens.cilindros, quadros);
  // A esfera do toco que saiu sai junto.
  const esferas = cilindros === itens.cilindros ? itens.esferas
    : itens.esferas.filter((s) => cilindros.some((c) => distancia(s, c.a) <= TOL_VERTICE || distancia(s, c.b) <= TOL_VERTICE));
  const diametro = cilindros[0]!.diametro;
  if (cilindros.some((c) => Math.abs(c.diametro - diametro) > TOL_DIAMETRO)) return null;

  const nos: Pt3[] = [];
  const vizinhos: number[][] = [];
  const no = (p: Pt3): number => {
    const k = nos.findIndex((q) => distancia(p, q) <= TOL_VERTICE);
    if (k >= 0) return k;
    vizinhos.push([]);
    return nos.push(p) - 1;
  };
  let arestas = 0;
  for (const c of cilindros) {
    const a = no(c.a), b = no(c.b);
    if (a === b) continue; // fatia menor que a tolerância: não muda o percurso
    arestas++;
    vizinhos[a]!.push(b);
    vizinhos[b]!.push(a);
  }
  const pontas = nos.map((_, i) => i).filter((i) => vizinhos[i]!.length === 1);
  if (pontas.length !== 2 || vizinhos.some((v) => v.length > 2)) return null;
  // Ordem estável: começa pela ponta de menor (x, y, z).
  const [p0, p1] = pontas as [number, number];
  const inicio = [nos[p0]!.x - nos[p1]!.x, nos[p0]!.y - nos[p1]!.y, nos[p0]!.z - nos[p1]!.z].find((d) => Math.abs(d) > TOL_VERTICE) ?? 0;
  const ordem = [inicio <= 0 ? p0 : p1];
  for (let anterior = -1; ordem.length <= nos.length;) {
    const atual = ordem[ordem.length - 1]!;
    const proximo = vizinhos[atual]!.find((i) => i !== anterior);
    if (proximo === undefined) break;
    anterior = atual;
    ordem.push(proximo);
  }
  if (ordem.length !== nos.length || ordem.length !== arestas + 1) return null; // vão ou laço

  const v = ordem.map((i) => nos[i]!);
  if (esferas.some((c) => !v.some((p) => distancia(p, c) <= TOL_VERTICE))) return null;
  const fixos = [0];
  for (let i = 1; i < v.length - 1; i++) {
    if (esferas.some((c) => distancia(v[i]!, c) <= TOL_VERTICE)) { fixos.push(i); continue; }
    const u = sub3(v[i]!, v[i - 1]!), w = sub3(v[i + 1]!, v[i]!);
    const cos = dot3(u, w) / (len3(u) * len3(w));
    if ((Math.acos(Math.max(-1, Math.min(1, cos))) * 180) / Math.PI > DEFLEXAO_MAXIMA_CURVA) return null;
  }
  fixos.push(v.length - 1);
  const manter = new Set(fixos);
  for (let k = 0; k + 1 < fixos.length; k++) simplificar(v, fixos[k]!, fixos[k + 1]!, manter);
  const idx = [...manter].sort((a, b) => a - b);
  const trechos: SegmentoReta[] = [];
  let desvio = 0;
  for (let k = 0; k + 1 < idx.length; k++) {
    const a = v[idx[k]!]!, b = v[idx[k + 1]!]!;
    for (let m = idx[k]! + 1; m < idx[k + 1]!; m++) desvio = Math.max(desvio, distanciaAoSegmento(v[m]!, a, b));
    trechos.push({ a, b, diametro, comprimento: distancia(a, b) });
  }
  const comprimentoOriginal = cilindros.reduce((s, c) => s + distancia(c.a, c.b), 0);
  // Curva muito curta e fechada: cabe no desvio, mas o comprimento mudaria; continua genérica.
  if (comprimentoOriginal - trechos.reduce((s, t) => s + t.comprimento, 0) > comprimentoOriginal * PERDA_MAXIMA_COMPRIMENTO) return null;
  return { trechos, comprimentoOriginal, desvio };
}
