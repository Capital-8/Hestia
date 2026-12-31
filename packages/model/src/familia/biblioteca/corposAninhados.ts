import type { Aninhado, Expr, Familia, Valor } from '../tipos.ts';
import type { Corpo, Ponto2, Ponto3 } from '../tiposCorpo.ts';
import type { Primitivo2D, Simbolo2D } from '../tiposRepresentacao.ts';

/*
 * Forma 3D e símbolo de planta das famílias que são só um conjunto de outras (mesa com cadeiras, conjunto de centro). O motor
 * leva para o conjunto as peças das famílias aninhadas, mas não os corpos nem os símbolos; aqui eles viram dados do conjunto, na
 * posição de cada cópia, com as fórmulas reescritas nos parâmetros do conjunto. Só troca texto de fórmula: nenhuma medida é
 * calculada aqui. Aceita cópias a 0° e a 180° de famílias cujos corpos usam `quadro`, `forma`, `repetir` e `quando`.
 */

/** Troca os identificadores livres de uma fórmula pelas fórmulas do mapa, sem mexer em textos entre aspas. */
function trocarIdentificadores(formula: Expr, mapa: ReadonlyMap<string, string>): Expr {
  return formula.replace(/"[^"]*"|[A-Za-z_][A-Za-z0-9_]*/g, (t) => (t.startsWith('"') ? t : mapa.get(t) ?? t));
}

const literal = (v: Valor): string => (typeof v === 'string' ? `"${v}"` : String(v));
const entreParenteses = (e: string): string => (/^([\d.]+|"[^"]*"|\w+)$/.test(e) ? e : `(${e})`);

/** Valor de cada parâmetro da família de dentro, escrito nos parâmetros do conjunto (e no `i` da cópia, se houver). */
function mapaDosParametros(filha: Familia, valores: Record<string, Expr>): Map<string, string> {
  const doTipo = filha.tipos.find((t) => t.id === filha.tipoPadrao)?.valores ?? {};
  const mapa = new Map<string, string>();
  for (const p of filha.parametros) {
    if (p.formula === undefined) mapa.set(p.id, entreParenteses(valores[p.id] ?? literal(doTipo[p.id] ?? p.padrao)));
  }
  // Os calculados vêm em ordem de dependência nas famílias da Biblioteca.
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

const sinal = (a: Aninhado): '+' | '-' => (a.rotacao === '180' ? '-' : '+');
const eE = (...qs: Array<string | undefined>): { quando?: Expr } => {
  const q = qs.filter((x) => x !== undefined);
  return q.length === 0 ? {} : { quando: q.length === 1 ? q[0]! : q.map((x) => `(${x})`).join(' && ') };
};

function posicionar(quadro: Corpo['quadro'], a: Aninhado): Corpo['quadro'] {
  const [x, y, z] = quadro.origem;
  const s = sinal(a);
  const origem: Ponto3 = [`${a.origem[0]} ${s} (${x})`, `${a.origem[1]} ${s} (${y})`, `${a.origem[2]} + ${z}`];
  const [rx, ry, rz] = quadro.rotacao ?? ['0', '0', '0'];
  if (s === '-') return { origem, rotacao: [rx, ry, `${rz} + 180`] };
  return { origem, ...(quadro.rotacao === undefined ? {} : { rotacao: quadro.rotacao }) };
}

/**
 * Corpos de uma família aninhada. As cópias do conjunto (`a.repetir`) usam o `repetir` do próprio corpo, então 8 cadeiras custam
 * os corpos de duas; o corpo que já se repete dentro da filha (número fixo, como as réguas do encosto) vira um corpo por vez,
 * para o `i` ficar livre. `usar` deixa de fora o que o conjunto não oferece.
 */
export function corposDoAninhado(a: Aninhado, filha: Familia, usar: (c: Corpo) => boolean = () => true): Corpo[] {
  const base = mapaDosParametros(filha, a.valores);
  return (filha.corpos ?? []).filter(usar).flatMap((c): Corpo[] => {
    const { quadro, forma, repetir, quando, material, estofado, ...resto } = c;
    const desdobrar = a.repetir !== undefined && repetir !== undefined;
    const vezes = desdobrar ? Number(repetir) : 1;
    return Array.from({ length: vezes }, (_, k): Corpo => {
      const mapa = desdobrar ? new Map([...base, ['i', String(k + 1)], ['n', String(vezes)]]) : base;
      const daCopia = a.repetir ?? (repetir === undefined ? undefined : trocarIdentificadores(repetir, mapa));
      return {
        ...resto,
        id: `${a.id}_${c.id}${desdobrar ? `_${k + 1}` : ''}`,
        nome: `${a.nome}: ${c.nome}${desdobrar ? ` ${k + 1}` : ''}`,
        forma: reescrever(forma, mapa),
        quadro: posicionar(reescrever(quadro, mapa), a),
        ...(estofado === undefined ? {} : { estofado: reescrever(estofado, mapa) }),
        ...(material === undefined ? {} : { material: mapa.get(material)?.replaceAll('"', '') ?? material }),
        ...(daCopia === undefined ? {} : { repetir: daCopia }),
        ...eE(a.quando, quando === undefined ? undefined : trocarIdentificadores(quando, mapa)),
      };
    });
  });
}

/**
 * Peça de madeira com chanfro no lugar da quina arredondada, no mesmo tamanho: a 2 ou 4 mm a diferença não se vê e a malha cai a
 * um décimo. Serve aos conjuntos com muitas peças.
 */
export function comChanfro(c: Corpo): Corpo {
  const f = c.forma;
  if (f.tipo !== 'extrusao' || (f.perfil.tipo !== 'retangulo' && f.perfil.tipo !== 'poligono') || f.perfil.raioCanto === undefined || f.arredondarArestas === undefined) return c;
  const { raioCanto, ...perfil } = f.perfil;
  const { arredondarArestas, ...forma } = f;
  return { ...c, forma: { ...forma, perfil: { ...perfil, chanfroCanto: raioCanto }, chanfrarArestas: arredondarArestas } };
}

/** Primitivo do símbolo da filha levado à posição da cópia (os móveis só usam contorno, máscara e linha). */
function moverPrimitivo(p: Primitivo2D, em: (q: Ponto2) => Ponto2): Primitivo2D[] {
  if (p.tipo === 'linha') return [{ ...p, de: em(p.de), ate: em(p.ate) }];
  if (p.tipo === 'polilinha' || p.tipo === 'mascara') return [{ ...p, pontos: p.pontos.map(em) }];
  return [];
}

/** Símbolos de planta de uma família aninhada, um por cópia possível (até `maximo`), cada um só quando a cópia existe. */
export function simbolosDoAninhado(a: Aninhado, filha: Familia, maximo = 1): Simbolo2D[] {
  const mapa = mapaDosParametros(filha, a.valores);
  const s = sinal(a);
  return Array.from({ length: maximo }, (_, k) => k + 1).flatMap((n) => {
    const daCopia = new Map([['i', String(n)]]);
    const [ox, oy] = a.origem.map((e) => trocarIdentificadores(e, daCopia)) as Ponto3;
    const em = ([x, y]: Ponto2): Ponto2 => [`${ox} ${s} (${trocarIdentificadores(x, mapa)})`, `${oy} ${s} (${trocarIdentificadores(y, mapa)})`];
    return (filha.simbolos ?? []).map((simbolo): Simbolo2D => ({
      ...simbolo,
      id: `${a.id}${n}_${simbolo.id}`,
      nome: `${a.nome}${maximo > 1 ? ` ${n}` : ''}: ${simbolo.nome}`,
      primitivos: simbolo.primitivos.flatMap((p) => moverPrimitivo(p, em)),
      ...eE(a.quando, a.repetir === undefined ? undefined : `${a.repetir} >= ${n}`, simbolo.quando === undefined ? undefined : trocarIdentificadores(simbolo.quando, mapa)),
    }));
  });
}
