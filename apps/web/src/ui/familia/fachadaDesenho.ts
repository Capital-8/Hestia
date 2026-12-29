import {
  ESPESSURA_PADRAO,
  FOLGA_FRENTES_PADRAO,
  snapCorteFachada,
  type OrigemSnapCorte,
  type RetanguloMm,
} from '@hestia/model';

/*
 * Funções puras do gesto de desenhar na fachada (Desenhar porta e Dividir frente): do ponto do ponteiro (mm no plano da
 * frente) ao retângulo ou corte com snap, e às cotas mostradas durante o arraste. Sem tela, sem estado.
 */

export interface GradeFachadaMm {
  xs: readonly number[];
  zs: readonly number[];
}

export interface PontoMm {
  xMm: number;
  zMm: number;
}

export interface OpcoesGesto {
  /** Alt desliga o encaixe. */
  snap: boolean;
  /** Shift usa grade de 1 mm. */
  fino: boolean;
}

const OPCOES: OpcoesGesto = { snap: true, fino: false };

const passo = (o: OpcoesGesto): { snap: boolean; grade: number } => ({ snap: o.snap, grade: o.fino ? 1 : 10 });

/**
 * Margem (mm) em que uma borda do retângulo de desenho gruda na borda externa da frente: cobre a chapa da lateral
 * mais a folga padrão, para que começar o arrasto dentro ou fora dela dê o mesmo retângulo e a mesma sobreposição.
 */
const MARGEM_BORDA_DESENHO_MM = ESPESSURA_PADRAO + FOLGA_FRENTES_PADRAO;

function snapEixoDoDesenho(brutoMm: number, linhas: readonly number[], o: OpcoesGesto) {
  const r = snapCorteFachada(brutoMm, linhas, passo(o));
  if (o.snap === false || o.fino || r.origem === 'livre' || r.origem === 'borda' || linhas.length === 0) return r;
  const inicio = linhas[0]!;
  const fim = linhas[linhas.length - 1]!;
  if (r.valorMm - inicio <= MARGEM_BORDA_DESENHO_MM) return { valorMm: inicio, origem: 'borda' as const };
  if (fim - r.valorMm <= MARGEM_BORDA_DESENHO_MM) return { valorMm: fim, origem: 'borda' as const };
  return r;
}

/** Ponto com snap nos dois eixos (faces das prateleiras e divisórias, bordas, cortes e grade de 10 mm). */
export function pontoComSnap(p: PontoMm, g: GradeFachadaMm, o: OpcoesGesto = OPCOES): { xMm: number; zMm: number; origemX: OrigemSnapCorte; origemZ: OrigemSnapCorte } {
  const x = snapEixoDoDesenho(p.xMm, g.xs, o);
  const z = snapEixoDoDesenho(p.zMm, g.zs, o);
  return { xMm: x.valorMm, zMm: z.valorMm, origemX: x.origem, origemZ: z.origem };
}

/** Posição (mm) de um corte no eixo, com snap nas linhas da grade e na grade de 10 mm. */
export function posicaoDoCorte(eixo: 'x' | 'z', p: PontoMm, g: GradeFachadaMm, o: OpcoesGesto = OPCOES): number {
  const r = snapCorteFachada(eixo === 'x' ? p.xMm : p.zMm, eixo === 'x' ? g.xs : g.zs, passo(o));
  return r.valorMm;
}

/** Retângulo (mm) entre dois pontos do ponteiro, com snap nos dois cantos. */
export function retanguloDoArrasto(a: PontoMm, b: PontoMm, g: GradeFachadaMm, o: OpcoesGesto = OPCOES): RetanguloMm {
  const pa = pontoComSnap(a, g, o);
  const pb = pontoComSnap(b, g, o);
  return {
    x0: Math.min(pa.xMm, pb.xMm),
    x1: Math.max(pa.xMm, pb.xMm),
    z0: Math.min(pa.zMm, pb.zMm),
    z1: Math.max(pa.zMm, pb.zMm),
  };
}

export interface CotasRetangulo {
  larguraMm: number;
  alturaMm: number;
  /** Distância (mm) da esquerda do móvel e da base (início da grade) até o canto de baixo à esquerda. */
  daEsquerdaMm: number;
  daBaseMm: number;
  /** Distância (mm) do canto de cima à direita até a borda de cima e a da direita. */
  doTopoMm: number;
  daDireitaMm: number;
}

const r1 = (v: number): number => Math.round(v * 10) / 10;

export function cotasDoRetangulo(r: RetanguloMm, g: GradeFachadaMm): CotasRetangulo {
  const x0 = g.xs[0] ?? 0;
  const x1 = g.xs[g.xs.length - 1] ?? 0;
  const z0 = g.zs[0] ?? 0;
  const z1 = g.zs[g.zs.length - 1] ?? 0;
  return {
    larguraMm: r1(r.x1 - r.x0),
    alturaMm: r1(r.z1 - r.z0),
    daEsquerdaMm: r1(r.x0 - x0),
    daBaseMm: r1(r.z0 - z0),
    doTopoMm: r1(z1 - r.z1),
    daDireitaMm: r1(x1 - r.x1),
  };
}

/** Cota do corte (mm): posição a partir da esquerda (x) ou da base (z) e as distâncias até as linhas vizinhas da grade. */
export function cotaDoCorte(
  eixo: 'x' | 'z',
  posMm: number,
  g: GradeFachadaMm,
): { posMm: number; antesMm: number; depoisMm: number } {
  const linhas = eixo === 'x' ? g.xs : g.zs;
  const ini = linhas[0] ?? 0;
  const fim = linhas[linhas.length - 1] ?? 0;
  const antes = Math.max(ini, ...linhas.filter((l) => l < posMm - 0.5));
  const depois = Math.min(fim, ...linhas.filter((l) => l > posMm + 0.5));
  return { posMm: r1(posMm - ini), antesMm: r1(posMm - antes), depoisMm: r1(depois - posMm) };
}

/** Corte mais próximo (dentro de `toleranciaMm`) de `posMm` entre `cortes`; `null` se nenhum. */
export function corteSobPonteiro<T extends { posMm: number }>(cortes: readonly T[], posMm: number, toleranciaMm = 15): T | null {
  let melhor: T | null = null;
  let dist = Infinity;
  for (const c of cortes) {
    const d = Math.abs(c.posMm - posMm);
    if (d <= toleranciaMm && d < dist) {
      melhor = c;
      dist = d;
    }
  }
  return melhor;
}

/** O arraste foi um clique (menos de `limitePx` de movimento na tela)? */
export function foiClique(a: { x: number; y: number }, b: { x: number; y: number }, limitePx = 4): boolean {
  return Math.hypot(a.x - b.x, a.y - b.y) <= limitePx;
}
