import type { Familia } from '@hestia/model';
import type { LigacaoResolvida } from './corposTipos.ts';
import type { PontoSegmento } from './orientarSegmento.ts';
import { alinhamentoDaReducao, direcaoDoDeslocamento, type AlinhamentoExcentrica } from './alinhamentoExcentrica.ts';
import { resolverFamiliaEmCache } from './resolver.ts';
import { dnNominalDaPorta } from './ligacoesEncaixe.ts';

/*
 * Posicionamento de conexões de tubo (extraído de `conexoesAutomaticas.ts` na ficha B2 para desfazer o import circular com
 * `resolvedorNo.ts`): tipos da decisão de conexão e `posicionarConexao`, que orienta a instância da peça no ponto de encontro e
 * calcula os recuos (bolsa). Funções puras e determinísticas. Unidades: pontos em metros, DN em mm, ângulos em graus nas regras e
 * em radianos na orientação.
 */

/** Ids das famílias de conexão de um domínio (CONTRATO §7: constantes por domínio no engine, até a regra ir para a família). */
export interface RegrasConexao {
  tubo: string;
  curva90: string;
  curva45: string;
  te: string;
  juncao45: string;
  luva: string;
  reducao: string;
  tampao: string;
  /** Registro (ficha M30): id de família; ausente ou vazio = o tipo não oferece. Só o catálogo e a lista de peças do tipo leem; o encontro de trechos não usa. */
  registro?: string;
  /** Válvula (ficha M30): como `registro`. */
  valvula?: string;
}

export type TipoConexao = 'luva' | 'curva90' | 'curva45' | 'reducao' | 'te' | 'juncao45';

/** Seção de duto (mm): largura L e altura A; no duto redondo as duas valem o diâmetro externo. */
export interface SecaoDuto {
  L: number;
  A: number;
}

/**
 * Conexão escolhida. `direcoes` são as direções unitárias, saindo do ponto de encontro, de cada trecho que chega nela e
 * `diametros` (mm) os DN na mesma ordem: encontro = [trecho A, trecho B]; derivação = [principal rumo a `a`, principal rumo a `b`, ramal].
 */
export interface ConexaoEncontro {
  tipo: TipoConexao;
  familiaId: string;
  direcoes: [number, number, number][];
  diametros: number[];
  /**
   * Só na redução excêntrica (ficha B6b): de que lado fica a geratriz comum das duas bocas. Ausente = o do tipo de tubulação que usa a
   * família (`tiposTubulacao.ts`), senão 'fundo'. Ver a convenção de sinal em `alinhamentoExcentrica.ts`.
   */
  alinhamento?: AlinhamentoExcentrica;
  /** Duto: valores de seção (L, A e, na redução retangular, L2, A2) que a peça resolve, aditivo. */
  valores?: Record<string, number>;
  /** Duto: seção de cada direção de `direcoes` (na mesma ordem), para casar as bocas maior/menor da peça, aditivo. */
  secoes?: SecaoDuto[];
}

/** Tolerância angular das regras (graus): a mesma de ≈ 2,5° da compatibilidade de ligações. */
export const TOLERANCIA_ANGULO = 2.5;
/** Tolerância (mm) para considerar dois DN iguais. */
const TOLERANCIA_DN = 0.5;

type V3 = [number, number, number];

const dot = (u: V3, v: V3): number => u[0] * v[0] + u[1] * v[1] + u[2] * v[2];
const cross = (u: V3, v: V3): V3 => [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
const norma = (u: V3): number => Math.hypot(u[0], u[1], u[2]);

function unitario(u: V3): V3 | null {
  const n = norma(u);
  return n < 1e-12 ? null : [u[0] / n, u[1] / n, u[2] / n];
}

const iguais = (x: number, y: number): boolean => Math.abs(x - y) <= TOLERANCIA_DN;


/** Instância da conexão: orientação no modelo (`Rz(rotation)·Ry(inclinacao[0])·Rz(inclinacao[1])`), valores e ligação usada em cada trecho. */
export interface PosicaoConexao {
  x: number;
  y: number;
  z: number;
  rotation: number;
  inclinacao: [number, number];
  values: Record<string, number>;
  /** Para cada direção de `ConexaoEncontro.direcoes`, o id da ligação da família de conexão que a atende. */
  ligacoes: string[];
  /**
   * Quanto cada trecho recua (m) do ponto de encontro para a ponta dele ficar DENTRO da bolsa na profundidade do catálogo: a distância
   * do centro até a ligação menos a profundidade da bolsa (ponta lisa: a própria distância). 0 quando a ligação não declara encaixe
   * (famílias antigas): o trecho vai até o ponto, como sempre foi.
   */
  recuos: number[];
  /**
   * Os mesmos recuos (m) COM sinal (ficha F1): negativo quando a ponta do tubo entra além do ponto de encontro (luva de redução
   * soldável, cuja origem fica na boca grande). `recuos` é este valor limitado a 0.
   */
  recuosComSinal: number[];
  /**
   * Redução excêntrica (ficha B6b): deslocamento (m, mundo) do EIXO de cada trecho em relação ao eixo do trecho de MAIOR DN, na ordem de
   * `ligacoes`. O ponto de encontro dado a `posicionarConexao` fica no eixo do maior; o do menor passa por `ponto + deslocamentos[k]`. Zeros
   * em toda conexão que não é redução excêntrica. O valor vem da posição da ligação menor no catálogo (Dx = (De - Db) / 2), nunca de constante.
   */
  deslocamentos: [number, number, number][];
  /** Tipo da família escolhido para o par de bitolas (só nas famílias de bitola composta, sem `DN`). */
  typeId?: string;
}

type M3 = [V3, V3, V3];

/** Matriz cujas colunas são `e1`, `e2`, `e3`. */
function colunas(e1: V3, e2: V3, e3: V3): M3 {
  return [[e1[0], e2[0], e3[0]], [e1[1], e2[1], e3[1]], [e1[2], e2[2], e3[2]]];
}

/** Base ortonormal a partir de dois vetores unitários não paralelos; null se forem paralelos. */
function base(u: V3, v: V3): M3 | null {
  const e3 = unitario(cross(u, v));
  if (!e3 || norma(cross(u, v)) < 1e-3) return null;
  const e2 = cross(e3, u);
  return colunas(u, e2, e3);
}

/** Rotação de arco mínimo que leva `d` a `u` (unitários). */
function arcoMinimo(d: V3, u: V3): M3 {
  const c = dot(d, u);
  let eixo = cross(d, u);
  if (c < -0.999999) eixo = cross(d, Math.abs(d[0]) < 0.9 ? [1, 0, 0] : [0, 1, 0]);
  const e = unitario(eixo);
  if (!e) return [[1, 0, 0], [0, 1, 0], [0, 0, 1]];
  const ang = c < -0.999999 ? Math.PI : Math.acos(Math.max(-1, Math.min(1, c)));
  const s = Math.sin(ang);
  const k = 1 - Math.cos(ang);
  const co = Math.cos(ang);
  return [
    [co + e[0] * e[0] * k, e[0] * e[1] * k - e[2] * s, e[0] * e[2] * k + e[1] * s],
    [e[1] * e[0] * k + e[2] * s, co + e[1] * e[1] * k, e[1] * e[2] * k - e[0] * s],
    [e[2] * e[0] * k - e[1] * s, e[2] * e[1] * k + e[0] * s, co + e[2] * e[2] * k],
  ];
}

const aplica = (m: M3, v: V3): V3 => [dot(m[0], v), dot(m[1], v), dot(m[2], v)];

/** Rotação que leva as direções locais `d` às do mundo `u` (mesma ordem); null se não há rotação que sirva todas. */
function rotacaoQueAlinha(d: V3[], u: V3[]): M3 | null {
  const d0 = d[0];
  const u0 = u[0];
  if (!d0 || !u0) return null;
  let r: M3 | null = null;
  for (let j = 1; j < d.length && r === null; j++) {
    const dj = d[j];
    const uj = u[j];
    const bd = dj && base(d0, dj);
    const bu = uj && base(u0, uj);
    if (bd && bu) r = multiplica(bu, transposta(bd));
  }
  r ??= arcoMinimo(d0, u0);
  for (let k = 0; k < d.length; k++) {
    const dk = d[k];
    const uk = u[k];
    if (!dk || !uk || dot(aplica(r, dk), uk) < 0.999) return null;
  }
  return r;
}

function transposta(m: M3): M3 {
  return [[m[0][0], m[1][0], m[2][0]], [m[0][1], m[1][1], m[2][1]], [m[0][2], m[1][2], m[2][2]]];
}

function multiplica(a: M3, b: M3): M3 {
  const t = transposta(b);
  return [0, 1, 2].map((i) => [0, 1, 2].map((j) => dot(a[i] as V3, t[j] as V3))) as M3;
}


/** Rotação de `ang` (rad) em torno do eixo unitário `e` (Rodrigues). */
function rotacaoEmTorno(e: V3, ang: number): M3 {
  const s = Math.sin(ang);
  const c = Math.cos(ang);
  const k = 1 - c;
  return [
    [c + e[0] * e[0] * k, e[0] * e[1] * k - e[2] * s, e[0] * e[2] * k + e[1] * s],
    [e[1] * e[0] * k + e[2] * s, c + e[1] * e[1] * k, e[1] * e[2] * k - e[0] * s],
    [e[2] * e[0] * k - e[1] * s, e[2] * e[1] * k + e[0] * s, c + e[2] * e[2] * k],
  ];
}

/** Parte de `v` perpendicular a `d` (unitário). */
const perpendicular = (v: V3, d: V3): V3 => { const k = dot(v, d); return [v[0] - k * d[0], v[1] - k * d[1], v[2] - k * d[2]]; };

/** Resultado da excentricidade de uma redução: a rotação já girada para o alinhamento, os deslocamentos de eixo (mundo) e o lateral da ligação de referência (local). */
interface Excentrica {
  r: M3;
  deslocamentos: V3[];
  lateralRef: V3;
}

/**
 * Redução excêntrica (ficha B6b): se a ligação MENOR da família tem o eixo deslocado em relação ao da MAIOR (Dx do catálogo, lido da posição das
 * ligações), gira a instância em torno do eixo comum até o deslocamento cair no lado do `alinhamento`. `null` se os eixos coincidem (luva de
 * redução concêntrica) ou se a conexão não tem duas bocas.
 */
function excentrica(lista: LigacaoResolvida[], conexao: ConexaoEncontro, r: M3): Excentrica | null {
  if (conexao.tipo !== 'reducao' || lista.length !== 2) return null;
  const iRef = (conexao.diametros[1] ?? 0) > (conexao.diametros[0] ?? 0) ? 1 : 0;
  const iOut = 1 - iRef;
  const ref = lista[iRef];
  const out = lista[iOut];
  const uRef = conexao.direcoes[iRef];
  if (!ref || !out || !uRef) return null;
  const dRef = ref.direcao as V3;
  const dOut = out.direcao as V3;
  const rel: V3 = [out.posicao[0] - ref.posicao[0], out.posicao[1] - ref.posicao[1], out.posicao[2] - ref.posicao[2]];
  const lateral = perpendicular(rel, dOut);
  const lateralRef = perpendicular(ref.posicao as V3, dRef);
  if (norma(lateral) < 1e-9) return null;
  const u = unitario(uRef);
  if (!u) return null;
  const alvo = direcaoDoDeslocamento(u, conexao.alinhamento ?? alinhamentoDaReducao(conexao.familiaId));
  const atual = perpendicular(aplica(r, lateral), u);
  const ang = Math.atan2(dot(u, cross(atual, alvo)), dot(atual, alvo));
  const r2 = multiplica(rotacaoEmTorno(u, ang), r);
  const w = aplica(r2, lateral);
  return { r: r2, deslocamentos: lista.map((_, k) => (k === iOut ? w : ([0, 0, 0] as V3))), lateralRef };
}

/** Decompõe `R = Rz(rotation)·Ry(i0)·Rz(i1)` (convenção do modelo). */
function decompor(r: M3): { rotation: number; inclinacao: [number, number] } {
  const c = Math.max(-1, Math.min(1, r[2][2]));
  // |sin i0| vem das duas entradas que deveriam ser zero só quando i0 = 0 ou π. Perto da singularidade o `acos` deixa resíduo e a
  // conta de `atan2` com zeros de sinal trocado devolvia giro π com rotação 0 (uma peça girada 180°), em vez do giro real.
  const s = Math.hypot(r[0][2], r[1][2]);
  if (s > 1e-9) return { rotation: Math.atan2(r[1][2], r[0][2]), inclinacao: [Math.atan2(s, c), Math.atan2(r[2][1], -r[2][0])] };
  const i0 = c > 0 ? 0 : Math.PI;
  const rotation = c > 0 ? Math.atan2(r[1][0], r[0][0]) : Math.atan2(-r[1][0], -r[0][0]);
  return { rotation, inclinacao: [i0, 0] };
}

/** Permutações de `0..n-1` em ordem fixa (n pequeno: 2 ou 3). */
function permutacoes(n: number): number[][] {
  if (n <= 1) return [[0]];
  const saida: number[][] = [];
  for (const p of permutacoes(n - 1)) for (let i = 0; i <= p.length; i++) saida.push([...p.slice(0, i), n - 1, ...p.slice(i)]);
  return saida;
}

/** Valores `DN`/`DN2` (mm) que a família declara: redução usa maior e menor; tê e junção usam o principal e o ramal. */
function valoresDaConexao(familia: Familia, c: ConexaoEncontro): Record<string, number> {
  const ids = new Set(familia.parametros.map((p) => p.id));
  const maior = Math.max(...c.diametros);
  const menor = Math.min(...c.diametros);
  const ehTe = c.tipo === 'te' || c.tipo === 'juncao45';
  const dn = c.tipo === 'reducao' ? maior : (c.diametros[0] ?? maior);
  const dn2 = c.tipo === 'reducao' ? menor : ehTe ? (c.diametros[2] ?? dn) : dn;
  const valores: Record<string, number> = { ...(c.valores ?? {}) };
  if (ids.has('DN')) valores.DN = dn;
  if (ids.has('DN2')) valores.DN2 = dn2;
  return valores;
}

/** Família de bitola composta: tem `COD` (código do produto) e não tem `DN`; a bitola é o par (maior, menor). */
const ehBitolaComposta = (familia: Familia): boolean => !familia.parametros.some((p) => p.id === 'DN') && familia.parametros.some((p) => p.id === 'COD');

/** Par (maior, menor) do nome de um tipo, tipo `DN 100 x 75` ou `100x75`; `null` se o nome não tem o par. */
function paresDoNome(nome: string): [number, number] | null {
  const m = /(\d+(?:[.,]\d+)?)\s*x\s*(\d+(?:[.,]\d+)?)/i.exec(nome);
  return m?.[1] !== undefined && m[2] !== undefined ? [Number(m[1].replace(',', '.')), Number(m[2].replace(',', '.'))] : null;
}

/** Tipo de bitola composta cujo par é o da conexão (maior e menor dos DN), com o código; `null` se o catálogo não tem o par. */
function tipoDoPar(familia: Familia, c: ConexaoEncontro): { typeId: string; codigo: number } | null {
  const maior = Math.max(...c.diametros);
  const menor = Math.min(...c.diametros);
  for (const t of familia.tipos) {
    const cod = t.valores.COD;
    const par = paresDoNome(t.nome);
    if (typeof cod === 'number' && par && iguais(par[0], maior) && iguais(par[1], menor)) return { typeId: t.id, codigo: cod };
  }
  return null;
}

/**
 * Nas ligações de bitola composta, a ponta de maior diâmetro vai no trecho de maior DN (e a de menor, no de menor). Com trechos
 * colineares as duas permutações geométricas servem; esta ordem escolhe a certa. DN iguais não impõem ordem.
 */
function ordemConsistente(lista: LigacaoResolvida[], dns: number[]): boolean {
  for (let i = 0; i < lista.length; i++) {
    for (let j = i + 1; j < lista.length; j++) {
      const di = dns[i] ?? 0;
      const dj = dns[j] ?? 0;
      if (iguais(di, dj)) continue;
      const li = lista[i]?.diametro ?? 0;
      const lj = lista[j]?.diametro ?? 0;
      if (Math.sign(li - lj) !== Math.sign(di - dj)) return false;
    }
  }
  return true;
}

/** Centro do vértice de uma curva cujas duas ligações não estão na origem (ex.: ponto A em (0,0,0) e B em (Rc,0,Rc)). */
function centroDaCurva(lista: readonly LigacaoResolvida[]): V3 {
  const l0 = lista[0];
  const l1 = lista[1];
  if (!l0 || !l1) return [0, 0, 0];
  const d0 = unitario(l0.direcao as V3);
  const d1 = unitario(l1.direcao as V3);
  if (!d0 || !d1) return [0, 0, 0];
  const c = dot(d0, d1);
  const denom = 1 - c * c;
  if (denom < 1e-4) return [0, 0, 0];
  const p0 = l0.posicao as V3;
  const p1 = l1.posicao as V3;
  const w: V3 = [p0[0] - p1[0], p0[1] - p1[1], p0[2] - p1[2]];
  const s0 = (dot(w, d0) - c * dot(w, d1)) / denom;
  const s1 = (c * dot(w, d0) - dot(w, d1)) / denom;
  if (s0 <= 0 || s1 <= 0) return [0, 0, 0];
  const q0: V3 = [p0[0] - s0 * d0[0], p0[1] - s0 * d0[1], p0[2] - s0 * d0[2]];
  const q1: V3 = [p1[0] - s1 * d1[0], p1[1] - s1 * d1[1], p1[2] - s1 * d1[2]];
  if (norma([q0[0] - q1[0], q0[1] - q1[1], q0[2] - q1[2]]) > 1e-4) return [0, 0, 0];
  return q0;
}

/** A permutação de portas `lista` casa com as seções das direções? (ordenação de área: a boca maior vai no trecho maior). */
function secaoConsistente(lista: readonly LigacaoResolvida[], conexao: ConexaoEncontro): boolean {
  const secoes = conexao.secoes;
  if (!secoes || secoes.length !== lista.length) return true;
  const areaDirecao = secoes.map((s) => s.L * s.A);
  const areaPorta = lista.map((l) => (l.secao === 'retangular' ? l.largura * l.altura : l.diametro * l.diametro));
  for (let i = 0; i < lista.length; i++) {
    for (let j = i + 1; j < lista.length; j++) {
      const dd = (areaDirecao[i] ?? 0) - (areaDirecao[j] ?? 0);
      if (Math.abs(dd) <= 1e-12) continue;
      const pp = (areaPorta[i] ?? 0) - (areaPorta[j] ?? 0);
      if (Math.abs(pp) <= 1e-15 || Math.sign(dd) !== Math.sign(pp)) return false;
    }
  }
  return true;
}

/**
 * Posiciona a instância de `familia` no `ponto` (m) de modo que cada ligação dela aponte na direção do trecho que chega.
 * Casa as ligações da família com as direções por permutação (primeiro exigindo o DN igual, depois sem exigir); devolve `null`
 * se a família não tem as ligações necessárias ou a geometria não casa. A origem da conexão fica no ponto de encontro (luva de duas bocas: o centro entre elas).
 * Família de bitola composta (sem `DN`, com `COD`): o tipo é o do par de bitolas da conexão; sem tipo para o par, `null`.
 */
export function posicionarConexao(familia: Familia, ponto: PontoSegmento, conexao: ConexaoEncontro): PosicaoConexao | null {
  const composta = ehBitolaComposta(familia);
  const tipo = composta ? tipoDoPar(familia, conexao) : null;
  if (composta && tipo === null) return null;
  const values = { ...valoresDaConexao(familia, conexao), ...(tipo ? { COD: tipo.codigo } : {}) };
  const ehDuto = familia.categoria === 'duto';
  // Duto: a seção vem da conexão (L/A); o L=1000 genérico é só para as famílias de tubo, onde L não é a seção da curva.
  const resolvida = resolverFamiliaEmCache(familia, { ...(tipo ? { tipoId: tipo.typeId } : {}), valores: ehDuto ? { ...values } : { ...values, L: 1000 } });
  const ligs: LigacaoResolvida[] = resolvida.ligacoes ?? [];
  const n = conexao.direcoes.length;
  if (ligs.length !== n) return null;
  const criterios: Array<'dn' | 'secao' | 'ordem' | 'livre'> = composta ? ['ordem', 'livre'] : ehDuto ? ['secao', 'dn', 'livre'] : ['dn', 'livre'];
  // Calha e leito (U aberto em +Y local nas curvas e tês): trocar quais bocas vão em quais direções gira a peça em torno do eixo
  // do trecho e vira o aberto para baixo ou para cima. Entre as poses que servem, prefere a que deixa o aberto para cima.
  const abertoParaCima = ligs[0]?.dominio === 'eletrocalha' && (conexao.tipo === 'curva90' || conexao.tipo === 'curva45' || conexao.tipo === 'te');
  for (const criterio of criterios) {
    let reserva: PosicaoConexao | null = null;
    for (const perm of permutacoes(n)) {
      const escolhidas = perm.map((i) => ligs[i]);
      if (escolhidas.some((l) => l === undefined)) continue;
      const lista = escolhidas as LigacaoResolvida[];
      if (criterio === 'dn' && lista.some((l, k) => {
        const nominal = dnNominalDaPorta(resolvida, l);
        return !iguais(nominal ?? l.diametro * 1000, conexao.diametros[k] ?? 0);
      })) continue;
      if (criterio === 'ordem' && !ordemConsistente(lista, conexao.diametros)) continue;
      if (criterio === 'secao' && !secaoConsistente(lista, conexao)) continue;
      const locais = lista.map((l) => l.direcao as V3);
      const r0 = rotacaoQueAlinha(locais, conexao.direcoes);
      if (!r0) continue;
      // Redução excêntrica (B6b): gira a instância em torno do eixo comum até o eixo do trecho menor cair no lado do alinhamento.
      const ex = excentrica(lista, conexao, r0);
      const r = ex?.r ?? r0;
      const o = decompor(r);
      // Luva de duas ligações (ficha C3): a origem da família fica numa boca, então o CENTRO entre as bocas é que vai ao ponto de encontro.
      // Curva com vértice deslocado da origem (ex.: fam_esgoto_curva90/curva45): o VÉRTICE entre os dois braços é que vai ao ponto de encontro.
      const ehCurva = conexao.tipo === 'curva90' || conexao.tipo === 'curva45';
      const centro: V3 =
        lista.length === 2 && conexao.tipo === 'luva'
          ? ([0, 1, 2].map((k) => ((lista[0]?.posicao[k] ?? 0) + (lista[1]?.posicao[k] ?? 0)) / 2) as V3)
          : lista.length === 2 && ehCurva
            ? centroDaCurva(lista)
            : [0, 0, 0];
      const deslocado = aplica(r, centro);
      // O ponto de encontro fica no eixo do trecho maior: tira o lateral da ligação de referência (zero nas reduções do catálogo, cuja origem é a boca grande).
      const lateralRef = ex ? aplica(r, ex.lateralRef) : ([0, 0, 0] as V3);
      // Redução: recuo AXIAL (a ligação menor está fora do eixo) e COM sinal; o resto segue a distância ao centro, limitada a 0.
      const ehRed = conexao.tipo === 'reducao';
      const curvaDeslocada = ehCurva && norma(centro) > 1e-6;
      const recuosComSinal = lista.map((l) => {
        const rel: V3 = [l.posicao[0] - centro[0], l.posicao[1] - centro[1], l.posicao[2] - centro[2]];
        if (l.encaixe === undefined) {
          // Duto sem bolsa: a ponta do trecho para na boca da peça (a distância do ponto de referência à porta).
          if (ehDuto) return ehRed ? dot(rel, l.direcao as V3) : norma(rel);
          return curvaDeslocada ? norma(rel) : 0;
        }
        const distancia = ehRed ? dot(rel, l.direcao as V3) : norma(rel);
        return distancia - (l.encaixe.tipo === 'bolsa' ? l.encaixe.profundidade : 0);
      });
      // Redução: a ponta do tubo entra na bolsa grande da luva de redução soldável (recuo negativo); nas demais peças o recuo vai de 0 para cima.
      const recuos = ehRed ? recuosComSinal : recuosComSinal.map((v) => Math.max(0, v));
      const deslocamentos = (ex?.deslocamentos ?? lista.map((): V3 => [0, 0, 0])).map((v): [number, number, number] => [v[0], v[1], v[2]]);
      const posicao: PosicaoConexao = { x: ponto[0] - deslocado[0] - lateralRef[0], y: ponto[1] - deslocado[1] - lateralRef[1], z: ponto[2] - deslocado[2] - lateralRef[2], rotation: o.rotation, inclinacao: o.inclinacao, values, ligacoes: lista.map((l) => l.id), recuos, recuosComSinal, deslocamentos, ...(tipo ? { typeId: tipo.typeId } : {}) };
      if (abertoParaCima && aplica(r, [0, 1, 0])[2] < -1e-6) {
        reserva ??= posicao;
        continue;
      }
      return posicao;
    }
    if (reserva) return reserva;
  }
  return null;
}
