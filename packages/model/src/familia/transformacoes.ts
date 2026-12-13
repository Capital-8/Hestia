import type { Expr } from './tipos.ts';

/*
 * DEFORMADORES, MATRIZ e ESPELHO paramétricos do móvel (0.2.9, etapa B do modelador).
 * Só TIPOS e constantes: nada aqui avalia fórmula. As operações valem para a peça de chapa (`Peca`) e para o corpo
 * (`Corpo`), sempre como campos OPCIONAIS: arquivo antigo abre igual e o que não tem o campo continua sendo uma peça/corpo
 * sem deformação, sem repetição em matriz e sem espelho.
 *
 * Unidades do TEXTO da família: MILÍMETROS e GRAUS, como no resto (a resolução devolve metros e radianos).
 * `matriz` e `repetir` são alternativas: a matriz já dá o número de cópias e deixa `i`/`n` valer nas fórmulas.
 * O espelho é uma cópia DERIVADA: o resolver refaz a geometria a cada mudança de parâmetro, então editar um lado e o outro
 * acompanhar é consequência do modelo (não há cópia gravada para sincronizar).
 */

/** Eixos locais da família (X largura, Y profundidade, Z altura). */
export type EixoGeometrico = 'x' | 'y' | 'z';

export interface DeformadorCurvar {
  tipo: 'curvar';
  /** Eixo ao longo do qual a peça dobra; o ângulo cresce de 0 no início até `angulo` no fim. */
  eixo: EixoGeometrico;
  /** Ângulo total da dobra, em graus. */
  angulo: Expr;
  /** Direção para onde a dobra "cai" (perpendicular a `eixo`); ausente = eixo vertical ou X, conforme o caso. */
  para?: EixoGeometrico;
}

export interface DeformadorAfunilar {
  tipo: 'afunilar';
  /** Eixo ao longo do qual a seção afina. */
  eixo: EixoGeometrico;
  /** Escala da seção no fim do eixo (1 = não afina; 0,5 = metade da seção). */
  escala: Expr;
}

export interface DeformadorTorcer {
  tipo: 'torcer';
  /** Eixo do giro; a rotação cresce de 0 no início até `angulo` no fim. */
  eixo: EixoGeometrico;
  /** Ângulo total da torção, em graus. */
  angulo: Expr;
}

export interface DeformadorInflar {
  tipo: 'inflar';
  /** Deslocamento ao longo das normais, em mm (negativo afunda). */
  distancia: Expr;
}

export interface DeformadorGrade {
  tipo: 'grade';
  /**
   * Divisões da grade de controle (padrão 3×3×3): números inteiros de 2 a 8. Os pontos de controle ficam no volume da
   * caixa da peça/corpo e `pontos` guarda o DESLOCAMENTO de cada um, em mm.
   */
  divisoes?: [Expr, Expr, Expr];
  /** Deslocamentos (mm) dos pontos de controle, na ordem x mais rápido. Ausente = grade neutra. */
  pontos?: Array<[Expr, Expr, Expr]>;
}

/** Um passo da pilha de deformação. A ordem dos itens é a ordem de aplicação. */
export type Deformador = DeformadorCurvar | DeformadorAfunilar | DeformadorTorcer | DeformadorInflar | DeformadorGrade;

export interface MatrizLinear {
  tipo: 'linear';
  /** Número de cópias, contando a original. Fórmula sem `i`/`n`. */
  quantidade: Expr;
  /** Passo (mm) entre cópias, por eixo. */
  passo: [Expr, Expr, Expr];
}

export interface MatrizCircular {
  tipo: 'circular';
  /** Número de cópias, contando a original. */
  quantidade: Expr;
  /** Eixo do giro (perpendicular ao plano da matriz). */
  eixo: EixoGeometrico;
  /** Ângulo total (graus) distribuído entre as cópias; ausente = 360. */
  angulo?: Expr;
  /** Centro (mm) do giro no sistema da família; ausente = origem. */
  centro?: [Expr, Expr, Expr];
}

export interface MatrizCurva {
  tipo: 'curva';
  /** Número de cópias, contando a original. */
  quantidade: Expr;
  /** Caminho (mm) por onde as cópias se distribuem; pelo menos 2 pontos. */
  pontos: Array<[Expr, Expr, Expr]>;
  /** Gira cada cópia para acompanhar a tangente do caminho. */
  alinhar?: boolean;
}

/** Repetição paramétrica (ripas, pés, puxadores). Substitui `repetir` quando presente. */
export type Matriz = MatrizLinear | MatrizCircular | MatrizCurva;

/**
 * Espelho por plano perpendicular a `eixo`, na coordenada `posicao` (mm; ausente = 0). `vivo` é o padrão e documenta que a
 * cópia é derivada: qualquer mudança no original (ou nos parâmetros) reflete na cópia na próxima resolução.
 */
export interface Espelho {
  eixo: EixoGeometrico;
  posicao?: Expr;
  vivo?: boolean;
}

export const LIMITES_TRANSFORMACAO = {
  /** Deformadores por peça/corpo. */
  deformadores: 16,
  /** Divisão máxima de cada eixo da grade FFD. */
  divisaoGrade: 8,
  /** Pontos de controle de uma grade (teto absoluto). */
  pontosGrade: 8 * 8 * 8,
  /** Cópias de uma matriz (mesmo teto do `repetir`). */
  copias: 64,
  /** Pontos de um caminho de matriz. */
  pontosCaminho: 64,
} as const;

/** Tipos de deformador, na ordem em que a interface os apresenta. */
export const TIPOS_DEFORMADOR: readonly Deformador['tipo'][] = ['curvar', 'afunilar', 'torcer', 'inflar', 'grade'];

/** Tipos de matriz, na ordem em que a interface os apresenta. */
export const TIPOS_MATRIZ: readonly Matriz['tipo'][] = ['linear', 'circular', 'curva'];

/** Deformador padrão de cada tipo (fórmulas de texto, para a interface e os testes). */
export function criarDeformadorPadrao(tipo: Deformador['tipo']): Deformador {
  switch (tipo) {
    case 'curvar': return { tipo, eixo: 'z', angulo: '15', para: 'x' };
    case 'afunilar': return { tipo, eixo: 'z', escala: '0.8' };
    case 'torcer': return { tipo, eixo: 'z', angulo: '15' };
    case 'inflar': return { tipo, distancia: '10' };
    case 'grade': {
      const pontos: Array<[Expr, Expr, Expr]> = [];
      for (let i = 0; i < 27; i++) pontos.push(['0', '0', '0']);
      return { tipo, divisoes: ['3', '3', '3'], pontos };
    }
  }
}

/** Matriz padrão de cada tipo. */
export function criarMatrizPadrao(tipo: Matriz['tipo']): Matriz {
  switch (tipo) {
    case 'linear': return { tipo, quantidade: '3', passo: ['100', '0', '0'] };
    case 'circular': return { tipo, quantidade: '6', eixo: 'z', angulo: '360', centro: ['0', '0', '0'] };
    case 'curva': return { tipo, quantidade: '4', pontos: [['0', '0', '0'], ['300', '0', '0']], alinhar: true };
  }
}

/** Espelho padrão por eixo: o plano passa no meio da família (L/2, P/2 ou A/2). */
export function criarEspelhoPadrao(eixo: EixoGeometrico): Espelho {
  const centro = eixo === 'x' ? 'L/2' : eixo === 'y' ? 'P/2' : 'A/2';
  return { eixo, posicao: centro, vivo: true };
}
