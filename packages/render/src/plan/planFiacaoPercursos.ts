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
    out.push({ trechoIds, segmentos, ponto: ponto ?? [0, 0] });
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
