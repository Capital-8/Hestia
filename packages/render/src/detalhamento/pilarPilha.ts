import { columnElevationSpan, isColumn, type Column, type Project } from '@hestia/model';

/**
 * Pilha de pilares: no modelo cada lance é um pilar separado, empilhado na mesma posição (mesmo x, y e rotação, lances
 * consecutivos por nível: o topo de um é a base do seguinte). O detalhamento junta os lances da MESMA pilha numa só
 * composição. Só lê posição e nível; não calcula nada de armadura.
 */
export interface LancePilha {
  coluna: Column;
  z0: number;
  z1: number;
}

const TOL_POSICAO = 0.05;
const TOL_NIVEL = 0.06;
const TOL_ROTACAO = 0.02;

const INDICE = new WeakMap<object, Map<string, LancePilha[]>>();

const mesmaRotacao = (a: number, b: number): boolean => {
  const d = (((a - b) % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2);
  return d <= TOL_ROTACAO || Math.PI * 2 - d <= TOL_ROTACAO;
};

const mesmaPosicao = (a: Column, b: Column): boolean => Math.abs(a.at.x - b.at.x) <= TOL_POSICAO && Math.abs(a.at.y - b.at.y) <= TOL_POSICAO && mesmaRotacao(a.rotation, b.rotation);

function construir(project: Project): Map<string, LancePilha[]> {
  const todos: LancePilha[] = [];
  for (const e of Object.values(project.elements)) {
    if (!e || !isColumn(e)) continue;
    const s = columnElevationSpan(project, e);
    todos.push({ coluna: e, z0: s.z0, z1: s.z1 });
  }
  const celula = (v: number): number => Math.floor(v / 0.1);
  const grade = new Map<string, LancePilha[]>();
  for (const l of todos) {
    const k = `${celula(l.coluna.at.x)},${celula(l.coluna.at.y)}`;
    const g = grade.get(k);
    if (g) g.push(l);
    else grade.set(k, [l]);
  }
  const vizinhos = (l: LancePilha): LancePilha[] => {
    const cx = celula(l.coluna.at.x);
    const cy = celula(l.coluna.at.y);
    const out: LancePilha[] = [];
    for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) for (const o of grade.get(`${cx + i},${cy + j}`) ?? []) if (o !== l && mesmaPosicao(l.coluna, o.coluna)) out.push(o);
    return out;
  };
  const proximo = new Map<LancePilha, LancePilha>();
  const temAnterior = new Set<LancePilha>();
  for (const l of todos) {
    const o = vizinhos(l).find((x) => Math.abs(x.z0 - l.z1) <= TOL_NIVEL && x.z1 > x.z0);
    if (o && !temAnterior.has(o)) {
      proximo.set(l, o);
      temAnterior.add(o);
    }
  }
  const out = new Map<string, LancePilha[]>();
  for (const cabeca of todos) {
    if (temAnterior.has(cabeca)) continue;
    const cadeia: LancePilha[] = [];
    const visto = new Set<LancePilha>();
    let atual: LancePilha | undefined = cabeca;
    while (atual && !visto.has(atual)) {
      visto.add(atual);
      cadeia.push(atual);
      atual = proximo.get(atual);
    }
    for (const l of cadeia) out.set(l.coluna.id, cadeia);
  }
  return out;
}

/** Lances da pilha a que o pilar pertence, do mais baixo ao mais alto; o próprio pilar sozinho quando não há vizinhos. */
export function pilhaDoPilar(project: Project, coluna: Column): readonly LancePilha[] {
  let idx = INDICE.get(project.elements);
  if (!idx) {
    idx = construir(project);
    INDICE.set(project.elements, idx);
  }
  const p = idx.get(coluna.id);
  if (p) return p;
  const s = columnElevationSpan(project, coluna);
  return [{ coluna, z0: s.z0, z1: s.z1 }];
}
