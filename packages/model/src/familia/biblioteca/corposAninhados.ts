import type { Aninhado, Expr, Familia, Valor } from '../tipos.ts';
import type { Corpo, Ponto3 } from '../tiposCorpo.ts';

/*
 * Forma 3D das famílias que são só um conjunto de outras (mesa com cadeiras, conjunto de centro). O motor leva para o
 * conjunto as peças das famílias aninhadas, mas não os corpos; aqui os corpos da família de dentro viram corpos do conjunto,
 * já na posição de cada cópia, com as fórmulas reescritas nos parâmetros do conjunto. É só montagem de dados da Biblioteca:
 * nada é calculado ao vivo. Aceita cópias a 0° e a 180°.
 */

/** Troca os identificadores livres de uma fórmula pelas fórmulas do mapa, sem mexer em textos entre aspas. */
export function trocarIdentificadores(formula: Expr, mapa: ReadonlyMap<string, string>): Expr {
  return formula.replace(/"[^"]*"|[A-Za-z_][A-Za-z0-9_]*/g, (t) => (t.startsWith('"') ? t : mapa.get(t) ?? t));
}

const literal = (v: Valor): string => (typeof v === 'string' ? `"${v}"` : String(v));
const entreParenteses = (e: string): string => (/^(-?[\d.]+|"[^"]*"|\w+)$/.test(e) ? e : `(${e})`);

/** Valor de cada parâmetro da família de dentro, escrito nos parâmetros do conjunto. */
function mapaDosParametros(filha: Familia, valores: Record<string, Expr>, indice: number): Map<string, string> {
  const doTipo = filha.tipos.find((t) => t.id === filha.tipoPadrao)?.valores ?? {};
  const mapa = new Map<string, string>();
  const i = new Map([['i', String(indice)]]);
  for (const p of filha.parametros) {
    if (p.formula !== undefined) continue;
    const dado = valores[p.id];
    mapa.set(p.id, dado === undefined ? literal(doTipo[p.id] ?? p.padrao) : entreParenteses(trocarIdentificadores(dado, i)));
  }
  for (const p of filha.parametros) if (p.formula !== undefined) mapa.set(p.id, entreParenteses(trocarIdentificadores(p.formula, mapa)));
  return mapa;
}

/** Campos de texto que são nomes ou opções fixas, e não fórmulas. */
const FIXOS = new Set(['tipo', 'padrao', 'bordas', 'origemArquivo']);

function reescrever<T>(v: T, mapa: ReadonlyMap<string, string>): T {
  if (typeof v === 'string') return trocarIdentificadores(v, mapa) as T;
  if (Array.isArray(v)) return (typeof v[0] === 'number' ? v : v.map((x: unknown) => reescrever(x, mapa))) as T;
  if (v === null || typeof v !== 'object') return v;
  return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, FIXOS.has(k) ? x : reescrever(x, mapa)])) as T;
}

function posicionar(c: Corpo, origem: Ponto3, meiaVolta: boolean): Corpo['quadro'] {
  const [x, y, z] = c.quadro.origem;
  const s = meiaVolta ? '-' : '+';
  const r = c.quadro.rotacao;
  return {
    origem: [`(${origem[0]}) ${s} (${x})`, `(${origem[1]}) ${s} (${y})`, `(${origem[2]}) + (${z})`],
    ...(meiaVolta ? { rotacao: [r?.[0] ?? '0', r?.[1] ?? '0', `(${r?.[2] ?? '0'}) + 180`] as Ponto3 } : r === undefined ? {} : { rotacao: r }),
  };
}

/** Corpos de uma família aninhada, uma cópia para cada repetição possível (até `maximo`). */
export function corposDoAninhado(a: Aninhado, filha: Familia, maximo = 1): Corpo[] {
  const meiaVolta = a.rotacao === '180';
  const out: Corpo[] = [];
  for (let n = 1; n <= maximo; n++) {
    const mapa = mapaDosParametros(filha, a.valores, n);
    const origem = a.origem.map((e) => trocarIdentificadores(e, new Map([['i', String(n)]]))) as Ponto3;
    const condicoes = [a.quando, a.repetir === undefined ? undefined : `${n} <= (${a.repetir})`];
    for (const c of filha.corpos ?? []) {
      const { quadro, forma, repetir, quando, material, ...resto } = c;
      const novo = { quadro: reescrever(quadro, mapa) } as Corpo;
      const q = [...condicoes, quando === undefined ? undefined : trocarIdentificadores(quando, mapa)].filter((x) => x !== undefined);
      const mat = material === undefined ? undefined : mapa.get(material)?.replaceAll('"', '') ?? material;
      out.push({
        ...resto,
        ...(resto.estofado === undefined ? {} : { estofado: reescrever(resto.estofado, mapa) }),
        id: `${a.id}${n}_${c.id}`,
        nome: `${c.nome} (${a.nome.toLowerCase()} ${n})`,
        forma: reescrever(forma, mapa),
        quadro: posicionar(novo, origem, meiaVolta),
        ...(mat === undefined ? {} : { material: mat }),
        ...(repetir === undefined ? {} : { repetir: trocarIdentificadores(repetir, mapa) }),
        ...(q.length === 0 ? {} : { quando: q.map((x) => `(${x})`).join(' && ') }),
      });
    }
  }
  return out;
}
