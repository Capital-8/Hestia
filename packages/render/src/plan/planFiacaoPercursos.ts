import { eixoDoTrecho, tipoDoNoEletrico, type FiacaoDoProjeto } from '@hestia/engine';
import { isComponent, type Component, type Id, type Project } from '@hestia/model';

/*
 * Percursos de eletroduto na planta: peças ligadas diretamente entre si (sem caixa ou quadro no meio) que levam os mesmos
 * condutores formam um percurso, e o percurso recebe UMA chamada, não uma por pedaço de tubo.
 */

export interface Percurso {
  trechoIds: Id[];
  /** Segmentos em planta (m), na ordem de caminhada a partir de uma ponta. */
  segmentos: [number, number, number, number][];
  /** Ponto de referência quando o percurso é só vertical (m). */
  ponto: [number, number];
  /** Caixas, quadros e pontos nas pontas do percurso. */
  nos: Id[];
}

export function percursosDoNivel(p: Project, levelId: Id, hidden: ReadonlySet<Id> | undefined, fiacao: FiacaoDoProjeto): Percurso[] {
  const pecas = new Map<Id, Component>();
  const conteudo = new Map<Id, string>();
  // Eletroduto vazio também entra: ele não tem chamada, mas pode ter um diâmetro diferente para escrever.
  for (const id of Object.keys(p.elements).sort()) {
    const e = p.elements[id];
    if (!isComponent(e) || e.levelId !== levelId || hidden?.has(id)) continue;
    const tipo = tipoDoNoEletrico(p, e);
    if (!fiacao.trechos[id] && tipo !== 'eletroduto' && tipo !== 'eletrocalha') continue;
    pecas.set(id, e);
    conteudo.set(id, (fiacao.trechos[id]?.condutores ?? []).map((c) => c.id).sort().join());
  }
  const vizinhos = (id: Id): Id[] =>
    Object.values(pecas.get(id)!.ligacoes ?? {})
      .map((l) => l.componenteId)
      .filter((v) => v !== id && conteudo.get(v) === conteudo.get(id))
      .sort();
  const adj = new Map<Id, Set<Id>>();
  for (const id of pecas.keys()) adj.set(id, new Set());
  for (const id of pecas.keys()) {
    for (const v of vizinhos(id)) {
      adj.get(id)!.add(v);
      adj.get(v)!.add(id);
    }
  }
  const vistos = new Set<Id>();
  const out: Percurso[] = [];
  // Começa pelas pontas (grau até 1) para a caminhada sair em ordem; o que sobrar (anel) entra depois.
  const ordem = [...pecas.keys()].sort((a, b) => Number(adj.get(a)!.size > 1) - Number(adj.get(b)!.size > 1) || a.localeCompare(b));
  for (const inicio of ordem) {
    if (vistos.has(inicio)) continue;
    const pilha = [inicio];
    const trechoIds: Id[] = [];
    const segmentos: Percurso['segmentos'] = [];
    let ponto: [number, number] | null = null;
    vistos.add(inicio);
    while (pilha.length > 0) {
      const id = pilha.pop()!;
      trechoIds.push(id);
      const e = pecas.get(id)!;
      const eixo = eixoDoTrecho(p, e);
      const [a, b] = eixo ?? [[e.x, e.y, 0], [e.x, e.y, 0]];
      ponto ??= [a[0], a[1]];
      if (Math.hypot(b[0] - a[0], b[1] - a[1]) > 1e-4) segmentos.push([a[0], a[1], b[0], b[1]]);
      for (const v of [...adj.get(id)!].sort().reverse()) {
        if (vistos.has(v)) continue;
        vistos.add(v);
        pilha.push(v);
      }
    }
    const dentro = new Set(trechoIds);
    const nos = trechoIds.flatMap((id) => Object.values(pecas.get(id)!.ligacoes ?? {}).map((l) => l.componenteId)).filter((id) => !dentro.has(id) && !pecas.has(id));
    out.push({ trechoIds, segmentos, ponto: ponto ?? [0, 0], nos: [...new Set(nos)] });
  }
  return out;
}

/** Comprimento (m) em planta do percurso. */
export const comprimentoDoPercurso = (r: Percurso): number => r.segmentos.reduce((s, q) => s + Math.hypot(q[2] - q[0], q[3] - q[1]), 0);

/** Ponto do percurso na fração `t` (0..1) do comprimento. */
export function pontoNoPercurso(r: Percurso, t: number): [number, number] {
  let resto = comprimentoDoPercurso(r) * t;
  for (const [ax, ay, bx, by] of r.segmentos) {
    const l = Math.hypot(bx - ax, by - ay);
    if (resto <= l) return [ax + ((bx - ax) * resto) / l, ay + ((by - ay) * resto) / l];
    resto -= l;
  }
  return r.ponto;
}

type Segmento = Percurso['segmentos'][number];

/** Quanto do percurso precisa aparecer fora dos símbolos (mm de papel) para merecer chamada ou diâmetro. */
const MIN_A_MOSTRA_MM = 2;
const PASSO_MM = 0.5;

/**
 * O percurso se vê na planta? Subidas, descidas e desvios que ficam todos sob uma caixa, um ponto ou o quadro não têm linha
 * desenhada, e uma chamada apontando para eles cairia no vazio. `k` leva metros a mm de papel.
 */
export function apareceNaPlanta(r: Percurso, k: number, simbolos: readonly { x0: number; y0: number; x1: number; y1: number }[]): boolean {
  let mm = 0;
  for (const [ax, ay, bx, by] of r.segmentos) {
    const n = Math.ceil((Math.hypot(bx - ax, by - ay) * k) / PASSO_MM);
    for (let i = 0; i < n; i++) {
      const t = (i + 0.5) / n;
      const [x, y] = [(ax + (bx - ax) * t) * k, (ay + (by - ay) * t) * k];
      if (simbolos.some((s) => x >= s.x0 && x <= s.x1 && y >= s.y0 && y <= s.y1)) continue;
      mm += (Math.hypot(bx - ax, by - ay) * k) / n;
      if (mm >= MIN_A_MOSTRA_MM) return true;
    }
  }
  return false;
}

/** Acima disto (m) um percurso juntado deixaria trecho longe demais da sua chamada. */
const MAX_JUNTO_M = 9;

/** Quanto (m) de `b` corre sobre `a` (mesma reta, a menos de um palmo). */
function emComum(a: Segmento, b: Segmento): number {
  const [dx, dy] = [a[2] - a[0], a[3] - a[1]];
  const l = Math.hypot(dx, dy);
  if (l < 1e-6 || Math.abs(dx * (b[3] - b[1]) - dy * (b[2] - b[0])) > 0.03 * l * Math.hypot(b[2] - b[0], b[3] - b[1])) return 0;
  const fora = (x: number, y: number): number => Math.abs(dx * (y - a[1]) - dy * (x - a[0])) / l;
  const ao = (x: number, y: number): number => ((x - a[0]) * dx + (y - a[1]) * dy) / l;
  const [t0, t1] = [ao(b[0], b[1]), ao(b[2], b[3])].sort((x, y) => x - y) as [number, number];
  return fora(b[0], b[1]) < 0.12 ? Math.max(0, Math.min(l, t1) - Math.max(0, t0)) : 0;
}

/** Fração do percurso mais curto que precisa estar sob o outro (metade ou mais) para os dois se lerem como um só. */
const COBERTO = 0.5;

/** O mais curto corre ao menos metade sobre o outro: um trecho comum no meio de dois caminhos diferentes não basta. */
function sobrepostos(a: Percurso, b: Percurso): boolean {
  const [curto, longo] = comprimentoDoPercurso(a) <= comprimentoDoPercurso(b) ? [a, b] : [b, a];
  const total = comprimentoDoPercurso(curto);
  const coberto = curto.segmentos.reduce((s, q) => s + Math.max(0, ...longo.segmentos.map((o) => emComum(o, q))), 0);
  return total > 0.4 && coberto >= COBERTO * total;
}

/** Sentido em que o percurso sai da caixa em `(x, y)`, pelo segmento que chega a ela. */
function saida(r: Percurso, x: number, y: number): [number, number] | null {
  let melhor: [number, number] | null = null;
  let perto = 0.25;
  for (const [ax, ay, bx, by] of r.segmentos) {
    for (const [px, py, qx, qy] of [[ax, ay, bx, by], [bx, by, ax, ay]] as const) {
      const d = Math.hypot(px - x, py - y);
      const l = Math.hypot(qx - px, qy - py);
      if (d < perto && l > 1e-6) [perto, melhor] = [d, [(qx - px) / l, (qy - py) / l]];
    }
  }
  return melhor;
}

/**
 * Junta o que na planta se lê como um percurso só: eletrodutos de mesmo conteúdo que correm um sobre o outro, ou que
 * seguem em linha reta através de uma caixa onde não há derivação. Só esses ficam sem chamada própria.
 */
export function juntarRepetidos<T extends { r: Percurso; chave: string }>(itens: readonly T[], posicaoDoNo: (id: Id) => [number, number] | null): T[] {
  // Quantos percursos chegam em cada caixa: com três ou mais há derivação, e cada lado diz os seus fios.
  const grau = new Map<Id, number>();
  for (const { r } of itens) for (const id of r.nos) grau.set(id, (grau.get(id) ?? 0) + 1);
  const out: T[] = [];
  for (const item of [...itens].sort((a, b) => a.r.trechoIds[0]!.localeCompare(b.r.trechoIds[0]!))) {
    const par = out.find((o) => {
      if (o.chave !== item.chave || comprimentoDoPercurso(o.r) + comprimentoDoPercurso(item.r) > MAX_JUNTO_M) return false;
      if (sobrepostos(o.r, item.r)) return true;
      return o.r.nos.some((id) => {
        const q = item.r.nos.includes(id) && grau.get(id) === 2 ? posicaoDoNo(id) : null;
        if (!q) return false;
        const [a, b] = [saida(o.r, ...q), saida(item.r, ...q)];
        return a !== null && b !== null && a[0] * b[0] + a[1] * b[1] < -0.97;
      });
    });
    if (!par) {
      out.push({ ...item });
      continue;
    }
    par.r = { ...par.r, trechoIds: [...par.r.trechoIds, ...item.r.trechoIds], segmentos: [...par.r.segmentos, ...item.r.segmentos], nos: [...new Set([...par.r.nos, ...item.r.nos])] };
  }
  return out;
}
