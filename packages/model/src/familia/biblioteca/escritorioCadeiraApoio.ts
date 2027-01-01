import type { Corpo, Perfil, Ponto3, SecaoForma } from '../tiposCorpo.ts';

/*
 * Apoio da cadeira de escritório: curva do encosto, seções macias e colocação dos corpos. Só dados e fórmulas (mm).
 * Nomes derivados usados aqui (ver `escritorioCadeira.ts`): cx, yc = eixo da coluna; hA = topo do assento; yE = frente do
 * encosto na altura do assento; yS = borda da frente do assento.
 */

type Ex = string;
export type ExtraCorpo = Partial<Omit<Corpo, 'id' | 'nome' | 'forma' | 'quadro'>>;
export const PRETO = 'comp_preto_fosco';
export const ACO_PRETO = 'comp_aco_preto_fosco';
export const CROMADO = 'comp_cromado';

const r4 = (v: number): number => Math.round(v * 1e4) / 1e4 + 0;

/** Recuo do encosto na cota `z`: reclina 5° e avança 12 mm na lombar, a 200 mm do assento. */
export const recuoEm = (z: Ex): Ex => `(0.09 * (${z} - hA) + 12 * cos(0.9 * min(${z} - hA, 400)))`;

/** Largura relativa do encosto em `t` (0 embaixo, 1 no alto): mais estreito embaixo, cheio no ombro. */
export const larguraEm = (t: Ex): Ex => `(0.86 + 0.46 * (${t}) - 0.4 * (${t}) * (${t}))`;

/** Seção macia de meia largura `w` e meia espessura `e`; `arco` traz as pontas para a frente (-v) e `tras` esquadra a face de trás. */
export function secaoMacia(w: Ex, e: Ex, arco: Ex, tras = 2.6, n = 32, quina = 6): Perfil {
  const pontos: Array<[Ex, Ex]> = [];
  for (let k = 0; k < n; k++) {
    const a = (2 * Math.PI * k) / n;
    const c = Math.cos(a);
    const s = Math.sin(a);
    const u = Math.sign(c) * Math.abs(c) ** (2 / quina);
    const v = Math.sign(s) * Math.abs(s) ** (2 / (s < 0 ? tras : 2.6));
    pontos.push([`${r4(u)} * ${w}`, `${r4(v)} * ${e} - ${r4(u * u)} * ${arco}`]);
  }
  return { tipo: 'poligono', pontos };
}

/** Posições (%) e fatores de largura e espessura que arredondam as quinas de um painel macio nas duas pontas. */
export const QUINAS: ReadonlyArray<readonly [number, number, number]> = [[0, 0.79, 0.36], [3, 0.925, 0.76], [11, 1, 1], [89, 1, 1], [97, 0.925, 0.76], [100, 0.79, 0.36]];

/** Quinas mais simples da casca de trás, que fica escondida atrás da espuma. */
export const QUINAS_CASCA: typeof QUINAS = [[0, 0.8, 0.4], [9, 1, 1], [91, 1, 1], [100, 0.8, 0.4]];

export function corpo(id: string, nome: string, forma: Corpo['forma'], origem: Ponto3, material: string, rotacao?: Ponto3, extra: ExtraCorpo = {}): Corpo {
  return { id, nome, papel: 'corpo', forma, quadro: { origem, ...(rotacao ? { rotacao } : {}) }, material, ...extra };
}

/** Barra ou tubo ao longo de pontos da família. */
export function barra(id: string, nome: string, perfil: Perfil, pontos: Ponto3[], raios: Ex[] | 'suave', material: string, extra: ExtraCorpo = {}): Corpo {
  const caminho = raios === 'suave' ? { pontos, suave: true, segmentosPorCurva: '3' } : { pontos, raios, segmentosPorCurva: '6' };
  return corpo(id, nome, { tipo: 'varredura', perfil, caminho }, ['0', '0', '0'], material, undefined, extra);
}

/**
 * Painel do encosto entre as cotas `z0` e `z0 + h`, com o miolo `fundo` mm atrás da frente do encosto. `arco` traz os lados para a
 * frente; acima da lombar a curva começa para trás e o sinal dele inverte.
 */
export function painelCurvo(id: string, nome: string, z0: Ex, h: Ex, w: Ex, e: Ex, fundo: Ex, arco: Ex, afina: boolean, quinas: typeof QUINAS, material: string, extra: ExtraCorpo = {}): Corpo {
  // O segundo ponto, 40 mm acima, fixa para que lado a curva começa (e com isso o lado do arco), em qualquer altura.
  const pontos = ['2', '40', `0.34 * ${h}`, `0.67 * ${h}`, `${h} - 3`].map((d): Ponto3 => {
    const z = `(${z0} + ${d})`;
    return ['cx', `yE + ${recuoEm(z)} + ${fundo}`, z];
  });
  const secoes = quinas.map(([p, fw, fe]): SecaoForma => ({
    posicao: String(p), perfil: secaoMacia(`${w} * ${fw}${afina ? ` * ${larguraEm(String(p / 100))}` : ''}`, `${e} * ${fe}`, `${arco} * ${fw * fw}`),
  }));
  return corpo(id, nome, { tipo: 'secoes', secoes, caminho: { pontos, suave: true, segmentosPorCurva: '2' } }, ['0', '0', '0'], material, undefined, extra);
}
