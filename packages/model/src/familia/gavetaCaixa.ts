import { FITA_CAIXARIA, addAfim, afim, formatarAfim, subAfim, type Afim } from './caixariaAfim.ts';
import type { Peca } from './tipos.ts';

/*
 * CAIXA DE GAVETA (E4, 0.2.7): a regra de dimensionar e gerar a caixa (laterais, frente interna, traseira e fundo) e a
 * corrediça, UMA SÓ para a gaveta por espaço (`caixariaPreenchimentos.ts`), a gaveta da fachada (`gavetaPlano.ts`) e a
 * gaveta interna sem frente. Tudo em fórmulas (`Afim` em L, A, P e `esp`) para acompanhar a medida final do móvel.
 *
 * Regras de dimensionamento (mm):
 * - Folga lateral da corrediça: 13 mm de cada lado (a corrediça telescópica ocupa cerca de 12,7 mm). Largura da caixa
 *   (entre as faces de fora das laterais) = largura interna do vão - 26; traseira e fundo = largura da caixa - 2 x esp.
 * - Com frente (fachada ou espaço): caixa 40 mm mais baixa que a frente; base da caixa 20 mm acima da base da frente;
 *   fundo 28 mm acima da base da frente. Interna (sem frente): caixa 20 mm mais baixa que o espaço dela; base 10 mm acima;
 *   fundo 18 mm acima.
 * - Profundidade útil = profundidade do vão (já sem o fundo do móvel) - 50 mm (traseira e gancho da corrediça).
 * - Corrediça: o maior comprimento de mercado (250 a 550, de 50 em 50) que cabe na profundidade útil; a caixa tem a
 *   profundidade da corrediça. Útil menor que 250 mm: nenhuma corrediça cabe (a conferência avisa).
 * - Gaveta por espaço (legado): profundidade `min(500, útil)`, como sempre foi; projetos antigos abrem iguais.
 */

/** Folga (mm) de cada lado entre o vão e as laterais da caixa, para a corrediça. */
export const FOLGA_LATERAL_CORREDICA_MM = 13;
/** Profundidade (mm) tirada do vão para a traseira e o gancho da corrediça. */
export const FOLGA_TRASEIRA_GAVETA_MM = 50;
/** Profundidade máxima (mm) da caixa da gaveta por espaço antiga. */
export const PROFUNDIDADE_LEGADA_MAX_MM = 500;
/** Comprimentos de corrediça telescópica de mercado (mm). */
export const COMPRIMENTOS_CORREDICA_MM: readonly number[] = [250, 300, 350, 400, 450, 500, 550];
/** Menor altura (mm) de caixa que ainda vale gerar. */
export const ALTURA_MINIMA_CAIXA_MM = 60;
/** Menor largura (mm) da traseira da caixa que ainda vale gerar. */
export const LARGURA_MINIMA_CAIXA_MM = 100;
/** Altura (mm) da frente interna baixa da gaveta interna. */
export const ALTURA_FRENTE_INTERNA_BAIXA_MM = 100;
/** Recuo padrão (mm) da gaveta interna em relação à frente do espaço (folga para a porta e a dobradiça). */
export const RECUO_GAVETA_INTERNA_PADRAO_MM = 20;
/** Maior recuo (mm) aceito para a gaveta interna. */
export const RECUO_GAVETA_INTERNA_MAX_MM = 200;
/** Folga (mm) que a caixa deixa abaixo de uma prateleira ao reduzir a altura. */
export const FOLGA_ABAIXO_PRATELEIRA_MM = 2;

/** Alturas da caixa em relação ao espaço da frente (ou do espaço, na gaveta interna). */
export interface RegraCaixaGaveta {
  /** Quanto a base da caixa fica acima da base da frente (mm). */
  baseCaixaMm: number;
  /** Quanto a caixa é mais baixa que a frente (mm). */
  descontoAlturaMm: number;
  /** Quanto o fundo fica acima da base da frente (mm). */
  baseFundoMm: number;
}

export const REGRA_GAVETA_COM_FRENTE: RegraCaixaGaveta = { baseCaixaMm: 20, descontoAlturaMm: 40, baseFundoMm: 28 };
export const REGRA_GAVETA_INTERNA: RegraCaixaGaveta = { baseCaixaMm: 10, descontoAlturaMm: 20, baseFundoMm: 18 };

/** Maior comprimento de corrediça (mm) que cabe em `profundidadeUtilMm`; `null` se nem a menor cabe. */
export function corredicaParaProfundidade(profundidadeUtilMm: number): number | null {
  let escolhida: number | null = null;
  for (const c of COMPRIMENTOS_CORREDICA_MM) if (c <= profundidadeUtilMm + 1e-9) escolhida = c;
  return escolhida;
}

export interface EntradaDimensoesGaveta {
  /** Largura interna (mm) do espaço entre as laterais ou divisórias que ficam atrás da frente. */
  larguraVaoMm: number;
  /** Altura (mm) da frente (ou do espaço, na gaveta interna). */
  alturaFrenteMm: number;
  /** Profundidade (mm) do vão, da face onde a caixa começa até o fundo do móvel. */
  profundidadeVaoMm: number;
  /** Espessura (mm) das chapas da caixa. */
  espMm: number;
  regra?: RegraCaixaGaveta;
  /** Limite (mm) da altura da caixa (para fugir de uma prateleira); ausente = a altura normal. */
  alturaMaxMm?: number;
}

export interface DimensoesGaveta {
  larguraInternaMm: number;
  /** Largura da caixa entre as faces de fora das laterais. */
  larguraExternaCaixaMm: number;
  /** Largura da traseira e do fundo. */
  larguraCaixaMm: number;
  alturaCaixaMm: number;
  profundidadeUtilMm: number;
  /** Corrediça escolhida (mm) ou `null` se nenhuma cabe. */
  corredicaMm: number | null;
  /** Profundidade da caixa: a da corrediça (250 a 550). */
  profundidadeCaixaMm: number;
}

/** Dimensões (mm) da caixa para um vão. Mesma regra das fórmulas geradas por `pecasDaGaveta` e `profCaixaPorCorredica`. */
export function dimensoesDaGaveta(e: EntradaDimensoesGaveta): DimensoesGaveta {
  const regra = e.regra ?? REGRA_GAVETA_COM_FRENTE;
  const util = e.profundidadeVaoMm - FOLGA_TRASEIRA_GAVETA_MM;
  const corredica = corredicaParaProfundidade(util);
  const normal = e.alturaFrenteMm - regra.descontoAlturaMm;
  const larguraExterna = e.larguraVaoMm - 2 * FOLGA_LATERAL_CORREDICA_MM;
  return {
    larguraInternaMm: e.larguraVaoMm,
    larguraExternaCaixaMm: larguraExterna,
    larguraCaixaMm: larguraExterna - 2 * e.espMm,
    alturaCaixaMm: e.alturaMaxMm !== undefined ? Math.min(normal, e.alturaMaxMm) : normal,
    profundidadeUtilMm: util,
    corredicaMm: corredica,
    profundidadeCaixaMm: Math.min(550, Math.max(250, Math.floor(util / 50) * 50)),
  };
}

/** Profundidade útil (fórmula em P): do início da caixa `y0` até o fundo `y1` do vão, menos a folga traseira. */
export const profUtilAfim = (y0: Afim, y1: Afim): Afim => subAfim(subAfim(y1, y0), afim(0, 0, FOLGA_TRASEIRA_GAVETA_MM));

/** Profundidade da caixa da gaveta por espaço antiga: `min(500, útil)`. */
export const profCaixaLegado = (util: Afim): string => `min(${PROFUNDIDADE_LEGADA_MAX_MM}, ${formatarAfim(util, 'P')})`;

/** Profundidade da caixa pela corrediça: o maior comprimento de 50 em 50 que cabe, entre 250 e 550 mm. */
export const profCaixaPorCorredica = (util: Afim): string => `clamp(floor((${formatarAfim(util, 'P')}) / 50) * 50, 250, 550)`;

/** Textos e ids (já únicos) das peças de uma gaveta. A frente interna só existe se `frenteInterna` e `caixa.frenteInternaH` vêm. */
export interface NomesPecasGaveta {
  frente?: string;
  latE: string;
  latD: string;
  frenteInterna?: string;
  tras: string;
  fundo: string;
}

/** Frente (fachada) da gaveta por espaço, como já era: posições e tamanho em fórmulas. */
export interface FrenteDaGaveta {
  x: string;
  y: string;
  z: string;
  w: string;
  h: string;
}

export interface EntradaPecasGaveta {
  ids: NomesPecasGaveta;
  nomes: NomesPecasGaveta;
  grupo: string;
  /** Repetição da fórmula (gaveta por espaço com N iguais). */
  repetir?: string;
  /** Frente de fachada da gaveta; ausente = só a caixa. */
  frente?: FrenteDaGaveta;
  /** Gaveta sem frente de fachada na frente da caixa: a ponta da frente das laterais aparece e leva fita. */
  pontaAVista?: boolean;
  caixa: {
    /** Faces internas (L) do espaço entre as laterais ou divisórias. */
    x0: Afim;
    x1: Afim;
    /** Onde a caixa começa na profundidade (P). */
    y0: Afim;
    /** Profundidade da caixa (fórmula). */
    profCaixa: string;
    /** Base da caixa, altura da caixa e base do fundo (fórmulas em A). */
    z: string;
    h: string;
    zFundo: string;
    /** Altura (fórmula em A) da frente interna da caixa; ausente = sem frente interna. */
    frenteInternaH?: string;
  };
}

const ehZero = (a: Afim): boolean => a.kD === 0 && a.kE === 0 && a.kC === 0;

/**
 * Peças de UMA gaveta: frente de fachada (opcional), laterais, frente interna (opcional), traseira e fundo. É a rotina única
 * da caixa: a gaveta por espaço, a da fachada e a interna chamam esta função com as medidas do vão em fórmulas.
 */
export function pecasDaGaveta(e: EntradaPecasGaveta): Peca[] {
  const { ids, nomes, grupo, caixa: c } = e;
  const rep = e.repetir !== undefined ? { repetir: e.repetir } : {};
  const fita4 = { n: FITA_CAIXARIA, s: FITA_CAIXARIA, l: FITA_CAIXARIA, o: FITA_CAIXARIA };
  const xLatE = formatarAfim(addAfim(c.x0, afim(0, 0, FOLGA_LATERAL_CORREDICA_MM)), 'L');
  const xLatD = formatarAfim(subAfim(c.x1, afim(0, 1, FOLGA_LATERAL_CORREDICA_MM)), 'L');
  const xTras = formatarAfim(addAfim(c.x0, afim(0, 1, FOLGA_LATERAL_CORREDICA_MM)), 'L');
  const wCaixa = formatarAfim(subAfim(subAfim(c.x1, c.x0), afim(0, 2, 2 * FOLGA_LATERAL_CORREDICA_MM)), 'L');
  const yStr = formatarAfim(c.y0, 'P');
  const profMenosEsp = `${c.profCaixa} - esp`;
  const yTras = ehZero(c.y0) ? profMenosEsp : `${yStr} + ${profMenosEsp}`;
  const pecas: Peca[] = [];

  if (e.frente !== undefined && ids.frente !== undefined && nomes.frente !== undefined) {
    const f = e.frente;
    pecas.push({ id: ids.frente, nome: nomes.frente, papel: 'frente_gaveta', eixo: 'y', origem: [f.x, f.y, f.z], tamanho: [f.w, f.h], espessura: '18', material: 'mat_porta', fita: fita4, veio: 'a', ...rep, grupo });
  }
  const fitaLateral = e.pontaAVista === true ? { n: FITA_CAIXARIA, o: FITA_CAIXARIA } : { n: FITA_CAIXARIA };
  const lateral = (id: string, nome: string, x: string): Peca => ({
    id, nome, papel: 'lateral', eixo: 'x', origem: [x, yStr, c.z], tamanho: [c.profCaixa, c.h], espessura: 'esp', material: 'corpo', fita: fitaLateral, veio: 'a', ...rep, grupo,
  });
  pecas.push(lateral(ids.latE, nomes.latE, xLatE), lateral(ids.latD, nomes.latD, xLatD));
  if (c.frenteInternaH !== undefined && ids.frenteInterna !== undefined && nomes.frenteInterna !== undefined) {
    pecas.push({ id: ids.frenteInterna, nome: nomes.frenteInterna, papel: 'painel', eixo: 'y', origem: [xTras, yStr, c.z], tamanho: [wCaixa, c.frenteInternaH], espessura: 'esp', material: 'corpo', fita: { n: FITA_CAIXARIA }, veio: 'a', ...rep, grupo });
  }
  // Com frente interna, o fundo fica entre ela e a traseira (não atravessa a frente interna); sem ela, vai até a frente.
  const comFrenteInterna = c.frenteInternaH !== undefined && ids.frenteInterna !== undefined;
  const yFundo = comFrenteInterna ? (ehZero(c.y0) ? 'esp' : `${yStr} + esp`) : yStr;
  const profFundo = comFrenteInterna ? `${c.profCaixa} - 2 * esp` : profMenosEsp;
  pecas.push(
    { id: ids.tras, nome: nomes.tras, papel: 'painel', eixo: 'y', origem: [xTras, yTras, c.z], tamanho: [wCaixa, c.h], espessura: 'esp', material: 'corpo', fita: { n: FITA_CAIXARIA }, veio: 'a', ...rep, grupo },
    { id: ids.fundo, nome: nomes.fundo, papel: 'fundo', eixo: 'z', origem: [xTras, yFundo, c.zFundo], tamanho: [wCaixa, profFundo], espessura: '6', material: 'mat_fundo', veio: 'livre', ...rep, grupo },
  );
  return pecas;
}
