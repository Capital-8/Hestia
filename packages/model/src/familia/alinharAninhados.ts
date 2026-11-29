/*
 * Alinhar e distribuir caixas dos módulos aninhados do editor de famílias. Funções puras, no sistema local da família
 * (mm): x = largura (esquerda = mínimo, direita = máximo), y = profundidade (frente = mínimo, fundo = máximo),
 * z = altura (base = mínimo, topo = máximo). Não tocam em DOM, React nem engine: devolvem deslocamentos por id,
 * que o chamador aplica com `transladar`.
 */

export interface CaixaMm {
  id: string;
  min: [number, number, number];
  max: [number, number, number];
}

export type ModoAlinhar = 'esquerda' | 'direita' | 'centro_x' | 'frente' | 'fundo' | 'centro_y' | 'base' | 'topo' | 'centro_z';
export type ReferenciaAlinhar = 'conjunto' | 'primeiro' | 'ultimo';
export type Deslocamento = [number, number, number];
export type ModoDistribuir = 'espacos_iguais' | 'gap_fixo';

type Eixo = 0 | 1 | 2;
type Lado = 'min' | 'max' | 'centro';

const EIXO_DO_MODO: Readonly<Record<ModoAlinhar, { eixo: Eixo; lado: Lado }>> = {
  esquerda: { eixo: 0, lado: 'min' },
  direita: { eixo: 0, lado: 'max' },
  centro_x: { eixo: 0, lado: 'centro' },
  frente: { eixo: 1, lado: 'min' },
  fundo: { eixo: 1, lado: 'max' },
  centro_y: { eixo: 1, lado: 'centro' },
  base: { eixo: 2, lado: 'min' },
  topo: { eixo: 2, lado: 'max' },
  centro_z: { eixo: 2, lado: 'centro' },
};

const EIXO_DE_LETRA: Readonly<Record<'x' | 'y' | 'z', Eixo>> = { x: 0, y: 1, z: 2 };
const REFERENCIAS: readonly ReferenciaAlinhar[] = ['conjunto', 'primeiro', 'ultimo'];

/** Normaliza `-0` para `0` (`-0 === 0` é verdadeiro, então o retorno é sempre o zero positivo). */
const semMenosZero = (v: number): number => (v === 0 ? 0 : v);

const vetorNo = (eixo: Eixo, d: number): Deslocamento => {
  const v: Deslocamento = [0, 0, 0];
  v[eixo] = semMenosZero(d);
  return v;
};

const tresFinitos = (v: unknown): v is [number, number, number] =>
  Array.isArray(v) && v.length === 3 && v.every((n) => typeof n === 'number' && Number.isFinite(n));

const minNaoMaior = (a: Deslocamento, b: Deslocamento): boolean => a[0] <= b[0] && a[1] <= b[1] && a[2] <= b[2];

/** Recusa caixa com número não finito ou `min > max`, e ids repetidos. */
function validarCaixas(caixas: readonly CaixaMm[]): void {
  const ids = new Set<string>();
  for (const c of caixas) {
    const ok = tresFinitos(c.min) && tresFinitos(c.max) && minNaoMaior(c.min, c.max);
    if (!ok) throw new Error('caixa inválida');
    if (ids.has(c.id)) throw new Error('ids repetidos');
    ids.add(c.id);
  }
}

/** Ponto de referência de um intervalo: a aresta pedida ou o centro. */
function pontoDo(min: number, max: number, lado: Lado): number {
  if (lado === 'min') return min;
  if (lado === 'max') return max;
  return (min + max) / 2;
}

/**
 * Alinha as caixas a um alvo calculado sobre a referência (`conjunto` = união de todas; `primeiro`/`ultimo` = só a
 * primeira/última da lista). Cada caixa recebe deslocamento só no eixo do modo. Devolve um deslocamento por id.
 */
export function alinharCaixas(
  caixas: readonly CaixaMm[],
  modo: ModoAlinhar,
  referencia: ReferenciaAlinhar = 'conjunto',
): Record<string, Deslocamento> {
  const cfg = EIXO_DO_MODO[modo];
  if (cfg === undefined) throw new Error('modo inválido');
  if (!REFERENCIAS.includes(referencia)) throw new Error('referência inválida');
  validarCaixas(caixas);
  const out: Record<string, Deslocamento> = {};
  if (caixas.length === 0) return out;

  const { eixo, lado } = cfg;
  const refs =
    referencia === 'primeiro' ? caixas.slice(0, 1) : referencia === 'ultimo' ? caixas.slice(-1) : caixas;
  const uMin = refs.reduce((m, c) => Math.min(m, c.min[eixo]), Number.POSITIVE_INFINITY);
  const uMax = refs.reduce((m, c) => Math.max(m, c.max[eixo]), Number.NEGATIVE_INFINITY);
  const alvo = pontoDo(uMin, uMax, lado);

  for (const c of caixas) {
    out[c.id] = vetorNo(eixo, alvo - pontoDo(c.min[eixo], c.max[eixo], lado));
  }
  return out;
}

/**
 * Distribui as caixas no eixo, em ordem de `min` (empate: id). `espacos_iguais` mantém a primeira e a última e iguala
 * os vazios; `gap_fixo` mantém a primeira e encadeia as demais com o `gap` dado (pode ser negativo). Com menos de 2
 * caixas, ou menos de 3 em `espacos_iguais`, todos os deslocamentos são zero.
 */
export function distribuirCaixas(
  caixas: readonly CaixaMm[],
  eixo: 'x' | 'y' | 'z',
  modo: ModoDistribuir,
  gap?: number,
): Record<string, Deslocamento> {
  if (modo === 'gap_fixo' && (typeof gap !== 'number' || !Number.isFinite(gap))) throw new Error('gap inválido');
  validarCaixas(caixas);
  const out: Record<string, Deslocamento> = {};
  for (const c of caixas) out[c.id] = [0, 0, 0];
  if (caixas.length < 2 || (modo === 'espacos_iguais' && caixas.length < 3)) return out;

  const e = EIXO_DE_LETRA[eixo];
  const ord = [...caixas].sort((p, q) => p.min[e] - q.min[e] || (p.id < q.id ? -1 : p.id > q.id ? 1 : 0));
  const tam = (c: CaixaMm): number => c.max[e] - c.min[e];
  const primeira = ord[0];
  const ultima = ord[ord.length - 1];
  if (primeira === undefined || ultima === undefined) return out;

  const folga =
    modo === 'gap_fixo'
      ? (gap as number)
      : (ultima.max[e] - primeira.min[e] - ord.reduce((s, c) => s + tam(c), 0)) / (ord.length - 1);

  let fim = primeira.max[e];
  for (const c of ord.slice(1)) {
    const novoMin = fim + folga;
    out[c.id] = vetorNo(e, novoMin - c.min[e]);
    fim = novoMin + tam(c);
  }
  return out;
}

/** Caixa deslocada por `d` (mm); o id é mantido. */
export function transladar(c: CaixaMm, d: Deslocamento): CaixaMm {
  return {
    id: c.id,
    min: [c.min[0] + d[0], c.min[1] + d[1], c.min[2] + d[2]],
    max: [c.max[0] + d[0], c.max[1] + d[1], c.max[2] + d[2]],
  };
}
