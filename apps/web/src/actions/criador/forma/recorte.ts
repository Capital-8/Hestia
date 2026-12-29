/**
 * Recortes que seguem a superfície do corpo: o contorno (numa vista do móvel ou traçado numa foto) é projetado na
 * casca, a malha é refinada até ele, e a região vira vão, peça (vidro, lente, refletor) ou friso.
 */

import { ActionError } from '@hestia/action-api';
import { escalar, soma, unitario, vetorial, vezes, type V2, type V3 } from './linear.ts';
import { inserirContorno } from './inserir.ts';
import { cruzamentos, normalDaFace, normaisDosVertices, type Triangulos } from './malha3d.ts';

/** Projeção usada pelo recorte: ponto 3D → 2D da vista, raio de volta e direção até quem olha. */
export interface Projecao {
  projetar(p: V3): V2 | null;
  raio(q: V2): { origem: V3; direcao: V3 };
  paraOlho(p: V3): V3;
  /** Tamanho de 1 unidade 2D em mm, perto da região. */
  mmPorUnidade: number;
}

/** Projeção paralela ao eixo, olhando do lado `+` ou `-`. Coordenadas 2D: x→[y,z], y→[x,z], z→[x,y]. */
export function projecaoDoEixo(eixo: 'x' | 'y' | 'z', lado: 1 | -1): Projecao {
  const [a, b, f] = eixo === 'x' ? [1, 2, 0] : eixo === 'y' ? [0, 2, 1] : [0, 1, 2];
  const olho: V3 = [0, 0, 0];
  olho[f!] = lado;
  return {
    projetar: (p) => [p[a!]!, p[b!]!],
    raio(q) {
      const origem: V3 = [0, 0, 0];
      origem[a!] = q[0];
      origem[b!] = q[1];
      origem[f!] = lado * 1e6;
      return { origem, direcao: vezes(olho, -1) };
    },
    paraOlho: () => olho,
    mmPorUnidade: 1,
  };
}

/** Projeção paralela numa direção qualquer (`direcao` = para onde se olha); 2D = [direita, cima] da vista. */
export function projecaoDe(direcao: V3): Projecao {
  const d = unitario(direcao);
  const olho = vezes(d, -1);
  const lado = vetorial(d, [0, 0, 1]);
  const direita: V3 = Math.hypot(...lado) < 1e-9 ? [1, 0, 0] : unitario(lado);
  const cima = vetorial(direita, d);
  return {
    projetar: (p) => [escalar(p, direita), escalar(p, cima)],
    raio: (q) => ({ origem: soma(soma(vezes(direita, q[0]), vezes(cima, q[1])), vezes(olho, 1e6)), direcao: d }),
    paraOlho: () => olho,
    mmPorUnidade: 1,
  };
}

export function dentro(q: V2, poligono: readonly V2[]): boolean {
  let d = false;
  for (let i = 0, j = poligono.length - 1; i < poligono.length; j = i++) {
    const [a, b] = [poligono[i]!, poligono[j]!];
    if (a[1] > q[1] !== b[1] > q[1] && q[0] < ((b[0] - a[0]) * (q[1] - a[1])) / (b[1] - a[1]) + a[0]) d = !d;
  }
  return d;
}

/**
 * Só os triângulos da superfície que, vistos pela projeção, podem estar sob o ponto `q`: um raio por ali não acerta os outros.
 * Sem isso, cada face testada percorria a superfície inteira.
 */
export function indiceProjetado(base: Triangulos, pr: Projecao): (q: V2) => Triangulos {
  // Inserir o contorno e escolher as faces usam o mesmo índice; a superfície de base não muda entre um e outro.
  let daProjecao = indices.get(base);
  if (!daProjecao) indices.set(base, (daProjecao = new WeakMap()));
  let pronto = daProjecao.get(pr);
  if (!pronto) daProjecao.set(pr, (pronto = montarIndice(base, pr)));
  return pronto;
}

const indices = new WeakMap<Triangulos, WeakMap<Projecao, (q: V2) => Triangulos>>();

function montarIndice(base: Triangulos, pr: Projecao): (q: V2) => Triangulos {
  const P = base.p.map((v) => pr.projetar(v));
  const pontos = P.filter((v): v is V2 => v !== null);
  // Sem espalhar a lista nos argumentos: uma superfície de muitos corpos estoura a pilha.
  let [u0, v0, u1, v1] = [Infinity, Infinity, -Infinity, -Infinity];
  for (const [u, v] of pontos) [u0, v0, u1, v1] = [Math.min(u0, u), Math.min(v0, v), Math.max(u1, u), Math.max(v1, v)];
  const passo = Math.max(u1 - u0, v1 - v0, 1) / 64;
  const celula = (u: number, o: number): number => Math.floor((u - o) / passo);
  // Chave numérica e a lista de cada casa montada uma vez: este índice é refeito a cada recorte.
  const casas = new Map<number, Triangulos['t']>();
  const sempre: Triangulos['t'] = [];
  for (const f of base.t) {
    const [a, b, c] = [P[f[0]], P[f[1]], P[f[2]]];
    if (!a || !b || !c) {
      sempre.push(f);
      continue;
    }
    const i1 = celula(Math.max(a[0], b[0], c[0]), u0);
    const [j0, j1] = [celula(Math.min(a[1], b[1], c[1]), v0), celula(Math.max(a[1], b[1], c[1]), v0)];
    for (let i = celula(Math.min(a[0], b[0], c[0]), u0); i <= i1; i++) {
      for (let j = j0; j <= j1; j++) {
        const k = i * 100_000 + j;
        const l = casas.get(k);
        if (l) l.push(f);
        else casas.set(k, [f]);
      }
    }
  }
  const prontas = new Map<number, Triangulos>();
  return (q) => {
    const k = celula(q[0], u0) * 100_000 + celula(q[1], v0);
    let m = prontas.get(k);
    if (!m) prontas.set(k, (m = { p: base.p, t: [...(casas.get(k) ?? []), ...sempre] }));
    return m;
  };
}

/** Abaixo deste cosseno a face está de perfil para a vista: não se corta nem se escolhe. */
export const RASANTE = 0.05;

/**
 * Cruzamento a menos disto (mm) é o próprio corpo fazendo uma dobra ou um lábio, não outra parte dele tapando: a face
 * meio escondida por ele continua no recorte (tirada, deixava dentes).
 */
const DOBRA = 150;

export function semNadaNaFrente(m: Triangulos, c: V3, olho: V3): boolean {
  return cruzamentos(m, soma(c, vezes(olho, 2)), olho).every((h) => h.t < DOBRA);
}

/** A face está na região: centro dentro do contorno, virada para quem olha e sem nada na frente. */
function naRegiao(m: Triangulos, sob: (q: V2) => Triangulos, f: readonly number[], poligono: readonly V2[], pr: Projecao): boolean {
  const c = vezes(soma(soma(m.p[f[0]!]!, m.p[f[1]!]!), m.p[f[2]!]!), 1 / 3);
  const q = pr.projetar(c);
  if (!q || !dentro(q, poligono)) return false;
  const n = unitario(normalDaFace(m, f));
  const olho = pr.paraOlho(c);
  return escalar(n, olho) >= RASANTE && semNadaNaFrente(sob(q), c, olho);
}

/** Insere o contorno na malha. Depois, `faces` diz quem está dentro. */
export function preparar(m: Triangulos, base: Triangulos, poligono: readonly V2[], pr: Projecao): void {
  if (poligono.length < 3) throw new ActionError('invalid_params', 'o contorno do recorte precisa de ao menos 3 pontos');
  inserirContorno(m, poligono, pr, indiceProjetado(base, pr));
}

/** Faces dentro do contorno, do lado que a projeção vê. */
export function faces(m: Triangulos, base: Triangulos, poligono: readonly V2[], pr: Projecao): Set<number> {
  const escolhidas = new Set<number>();
  const sob = indiceProjetado(base, pr);
  m.t.forEach((f, i) => {
    if (naRegiao(m, sob, f, poligono, pr)) escolhidas.add(i);
  });
  return semSoltas(m, escolhidas);
}

/** Tira os retalhos soltos (face rasante que caiu dentro do contorno longe do resto): fica o que tem área que conte. */
function semSoltas(m: Triangulos, escolhidas: Set<number>): Set<number> {
  const porVertice = new Map<number, number[]>();
  for (const i of escolhidas) for (const v of m.t[i]!) (porVertice.get(v) ?? porVertice.set(v, []).get(v)!).push(i);
  const vistas = new Set<number>();
  const grupos: { faces: number[]; area: number }[] = [];
  for (const inicio of escolhidas) {
    if (vistas.has(inicio)) continue;
    const grupo = { faces: [] as number[], area: 0 };
    const fila = [inicio];
    vistas.add(inicio);
    while (fila.length) {
      const i = fila.pop()!;
      grupo.faces.push(i);
      grupo.area += Math.hypot(...normalDaFace(m, m.t[i]!)) / 2;
      for (const v of m.t[i]!) {
        for (const j of porVertice.get(v)!) {
          if (!vistas.has(j)) {
            vistas.add(j);
            fila.push(j);
          }
        }
      }
    }
    grupos.push(grupo);
  }
  const maior = Math.max(0, ...grupos.map((g) => g.area));
  return new Set(grupos.filter((g) => g.area >= maior * 0.08).flatMap((g) => g.faces));
}

/** As faces que encostam nas dadas, sem serem delas: a aba que fica presa por baixo da parede do corpo. */
export function comAba(m: Triangulos, escolhidas: ReadonlySet<number>): Set<number> {
  const vertices = new Set<number>();
  for (const i of escolhidas) for (const v of m.t[i]!) vertices.add(v);
  return new Set(m.t.flatMap((f, i) => (!escolhidas.has(i) && f.some((v) => vertices.has(v)) ? [i] : [])));
}

/** Pontos do contorno assentados na superfície e afastados `saliencia` mm pela normal. */
export function sobreSuperficie(base: Triangulos, linha: readonly V2[], pr: Projecao, saliencia: number): V3[] {
  const sob = indiceProjetado(base, pr);
  return linha.flatMap((q) => {
    const r = pr.raio(q);
    const hit = cruzamentos(sob(q), r.origem, r.direcao)[0];
    return hit ? [soma(hit.ponto, vezes(hit.normal, saliencia))] : [];
  });
}

/** Arestas na borda do conjunto de faces, no sentido em que a face as percorre. */
export function bordas(m: Triangulos, conjunto: ReadonlySet<number>): [number, number][] {
  const arestas = new Map<string, [number, number] | null>();
  for (const i of conjunto) {
    const f = m.t[i]!;
    for (let k = 0; k < 3; k++) {
      const [a, b] = [f[k]!, f[(k + 1) % 3]!];
      const chave = a < b ? `${a}-${b}` : `${b}-${a}`;
      arestas.set(chave, arestas.has(chave) ? null : [a, b]);
    }
  }
  return [...arestas.values()].filter((e): e is [number, number] => e !== null);
}

/** A aba entra por baixo da pele a esta profundidade (mm), dentro da parede do corpo. */
export const PROFUNDIDADE_DA_ABA = 3;

/** Peça fechada: as faces dadas em `saliencia`, a cópia `espessura` mm para dentro e a borda ligando as duas. */
export function casca(m: Triangulos, conjunto: ReadonlySet<number>, saliencia: number, espessura: number, normais = normaisDosVertices(m), aba?: ReadonlySet<number>): Triangulos {
  const fora = new Map<number, number>();
  const dentro_ = new Map<number, number>();
  const p: V3[] = [];
  // Vértice só da aba fica por baixo da pele: prende a peça sem aparecer em volta do vão.
  const visiveis = new Set([...conjunto].filter((i) => !aba?.has(i)).flatMap((i) => m.t[i]!));
  const em = (mapa: Map<number, number>, v: number, d: number): number => {
    let i = mapa.get(v);
    if (i === undefined) mapa.set(v, (i = p.push(soma(m.p[v]!, vezes(normais[v]!, aba && !visiveis.has(v) ? d - saliencia - PROFUNDIDADE_DA_ABA : d))) - 1));
    return i;
  };
  const t: Triangulos['t'] = [];
  for (const i of conjunto) {
    const f = m.t[i]!;
    t.push(f.map((v) => em(fora, v, saliencia)) as [number, number, number]);
    t.push([...f].reverse().map((v) => em(dentro_, v, saliencia - espessura)) as [number, number, number]);
  }
  for (const [a, b] of bordas(m, conjunto)) {
    const [af, bf, ad, bd] = [fora.get(a)!, fora.get(b)!, dentro_.get(a)!, dentro_.get(b)!];
    t.push([bf, af, ad], [bf, ad, bd]);
  }
  return { p, t };
}

