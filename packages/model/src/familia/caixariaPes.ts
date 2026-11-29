import type { RodapeCaixa } from './tiposCaixaria.ts';

/*
 * Regra dos pés comuns do módulo de caixaria (ficha M-C1). Puro: sem fórmulas do usuário, só aritmética em mm.
 * Quantidade: 4 cantos + 2 pés por estação intermediária na LARGURA (nx = ceil(L / passoLargura) - 1; cada estação põe um
 * pé na linha da frente e um na do fundo) + 2 por estação na PROFUNDIDADE (nz = floor(P / passoProfundidade); cada estação
 * põe um pé na coluna esquerda e um na direita). Total = 4 + 2·nx + 2·nz. Em 800 × 560 são 4; em 800 × 600 são 6.
 * Posições: canto mínimo do bloco quadrado de `lado` mm no plano XY da família (origem no canto da família).
 */

export interface ConfigPes {
  /** Distância da face externa do módulo até a face externa do pé (mm). */
  afastamento: number;
  /** Largura máxima entre pés na direção X (mm). Acima dela entra uma estação intermediária. */
  passoLargura: number;
  /** Profundidade máxima entre pés na direção Y (mm). Acima dela entra uma estação intermediária. */
  passoProfundidade: number;
  /** Lado do bloco quadrado do pé (mm). */
  lado: number;
}

export const CONFIG_PES_PADRAO: Readonly<ConfigPes> = Object.freeze({
  afastamento: 50,
  passoLargura: 800,
  passoProfundidade: 600,
  lado: 40,
});

export interface PosicaoPe {
  /** Canto mínimo do bloco (mm). */
  x: number;
  /** Canto mínimo do bloco (mm). */
  y: number;
}

const positivo = (v: unknown, padrao: number): number =>
  typeof v === 'number' && Number.isFinite(v) && v > 0 ? v : padrao;

/** Configuração do rodapé: campos opcionais (`pes*`) aplicados sobre o padrão; ausentes ou inválidos valem o padrão. */
export function configDePes(rodape: RodapeCaixa): ConfigPes {
  return {
    afastamento: positivo(rodape.pesAfastamento, CONFIG_PES_PADRAO.afastamento),
    passoLargura: positivo(rodape.pesPassoLargura, CONFIG_PES_PADRAO.passoLargura),
    passoProfundidade: positivo(rodape.pesPassoProfundidade, CONFIG_PES_PADRAO.passoProfundidade),
    lado: positivo(rodape.pesLado, CONFIG_PES_PADRAO.lado),
  };
}

/** Estações intermediárias ao longo da largura (`nx`) e da profundidade (`nz`). */
function estacoes(L: number, P: number, cfg: ConfigPes): { nx: number; nz: number } {
  return {
    nx: Math.max(0, Math.ceil(L / cfg.passoLargura) - 1),
    nz: Math.max(0, Math.floor(P / cfg.passoProfundidade)),
  };
}

/** Número de pés do módulo de largura `L` e profundidade `P` (mm). */
export function quantidadeDePes(L: number, P: number, cfg: ConfigPes = CONFIG_PES_PADRAO): number {
  const { nx, nz } = estacoes(L, P, cfg);
  return 4 + 2 * nx + 2 * nz;
}

/**
 * Posições dos pés (canto mínimo, mm). Ordem: 4 cantos (E-F, D-F, E-T, D-T); depois as estações da largura (k crescente,
 * frente e depois fundo); depois as da profundidade (k crescente, esquerda e depois direita).
 * E = esquerda, D = direita, F = frente (y = 0), T = fundo (y = P).
 */
export function calcularPes(L: number, P: number, cfg: ConfigPes = CONFIG_PES_PADRAO): PosicaoPe[] {
  const { afastamento: a, lado: d } = cfg;
  const { nx, nz } = estacoes(L, P, cfg);
  const xE = a;
  const xD = L - a - d;
  const yF = a;
  const yT = P - a - d;
  const pecas: PosicaoPe[] = [
    { x: xE, y: yF },
    { x: xD, y: yF },
    { x: xE, y: yT },
    { x: xD, y: yT },
  ];
  const cxE = xE + d / 2;
  const cxD = xD + d / 2;
  const cyF = yF + d / 2;
  const cyT = yT + d / 2;
  for (let k = 1; k <= nx; k++) {
    const x = cxE + (k * (cxD - cxE)) / (nx + 1) - d / 2;
    pecas.push({ x, y: yF }, { x, y: yT });
  }
  for (let k = 1; k <= nz; k++) {
    const y = cyF + (k * (cyT - cyF)) / (nz + 1) - d / 2;
    pecas.push({ x: xE, y }, { x: xD, y });
  }
  return pecas;
}

/** Número formatado para a linguagem de fórmulas (sem notação científica). */
const txt = (n: number): string => String(Math.round(n * 1e6) / 1e6);

/** Expressão da família (com `L` e `P`) que resulta em `quantidadeDePes` para a mesma configuração. */
export function expressaoQuantidadePes(cfg: ConfigPes = CONFIG_PES_PADRAO): string {
  return `4 + 2 * (ceil(L / ${txt(cfg.passoLargura)}) - 1) + 2 * floor(P / ${txt(cfg.passoProfundidade)})`;
}

/**
 * Passos máximos entre pés (mm) que dão exatamente `quantidade` pés (par, de 4 a 32) no módulo `L` × `P`. As estações
 * extras vão para a largura e a profundidade em proporção às medidas (o lado maior ganha mais). `null` quando a medida
 * não permite essa quantidade (módulo curto demais para tantas estações).
 */
export function passosParaQuantidadeDePes(
  L: number,
  P: number,
  quantidade: number,
  base: ConfigPes = CONFIG_PES_PADRAO,
): { passoLargura: number; passoProfundidade: number } | null {
  if (!Number.isInteger(quantidade) || quantidade < 4 || quantidade > 32 || quantidade % 2 !== 0) return null;
  if (!(L > 0) || !(P > 0)) return null;
  const extras = (quantidade - 4) / 2;
  const nx = Math.round((extras * L) / (L + P));
  const nz = extras - nx;
  const passoLargura = nx === 0 ? Math.ceil(L) : Math.ceil(L / (nx + 1));
  const passoProfundidade = nz === 0 ? Math.floor(P) + 1 : Math.floor(P / nz);
  const cfg: ConfigPes = { ...base, passoLargura, passoProfundidade };
  return quantidadeDePes(L, P, cfg) === quantidade ? { passoLargura, passoProfundidade } : null;
}
