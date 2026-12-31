import type { Parametro, Peca } from '../tipos.ts';
import { caixaDeGaveta, deitada, emPe, FRENTE_Z, frenteComRecorte, lateral } from './marcenariaKit.ts';

/*
 * Interior comum do guarda-roupa de abrir e do roupeiro de correr: gaveteiro interno (gavetas completas, prateleira por cima e,
 * em vão largo, um nicho de sapatos ao lado), reforço frontal de prateleira longa e a contagem de prateleiras. Medidas em mm.
 *
 * Com fonte (guia do marceneiro Arauco): gaveta de camiseta ~180, nicho de sapato 120 a 200, maleiro 450, camisa e paletó 900 a
 * 1100, casaco 1200, vestido 1400 a 1600, cabideiro ~20 atrás do meio da profundidade, vão interno de closet ≥ 580 e fundo de 6.
 * Tubo 30 × 15 até 1200 (Salice); corrediça 46 × 12,7 (Hettich KA 4532).
 * Prática de marcenaria, ESTIMATIVA a validar com o marceneiro: MDF de 18 até 800 de luz sem reforço, reforço frontal de 45,
 * prateleiras a cada ~340, gaveta única até 620 de vão, eixo do tubo a 75 da chapa de cima.
 *
 * As peças daqui usam parâmetros derivados que a família declara: `zBase`, `yInt` e `pInt` (frente e profundidade do interior),
 * `xG` e `wG` (face e luz do vão da gaveta), `xC` e `wC` (vão inteiro do gaveteiro), `wMeia` (vão da esquerda quando há nicho),
 * `temNicho` e os de `DERIVADOS_GAVETEIRO`.
 */

const calculado = (id: string, nome: string, formula: string): Parametro =>
  ({ id, nome, tipo: 'numero', escopo: 'tipo', padrao: 0, formula, grupo: 'Derivados' });

/** Vão (mm) acima do qual a gaveta divide o espaço com um nicho de sapatos. */
export const VAO_GAVETA_UNICA = 620;
/** Luz (mm) acima da qual a prateleira de 18 mm leva reforço frontal. */
export const LUZ_SEM_REFORCO = 800;
export const ALTURA_REFORCO = '45';

/** Derivados do gaveteiro; `limite` é a cota máxima do topo da prateleira que fica sobre as gavetas. */
export const DERIVADOS_GAVETEIRO = (limite: string): Parametro[] => [
  calculado('hGav', 'Altura da frente da gaveta interna', '180'),
  calculado('nG', 'Gavetas que cabem na altura', `clamp(floor((${limite} - zBase - esp - 3) / (hGav + 3)), 0, nGavetas)`),
  calculado('hBloco', 'Altura do gaveteiro interno', 'nG * (hGav + 3) + 3'),
  calculado('zPratG', 'Cota da prateleira sobre as gavetas', 'zBase + hBloco'),
  calculado('zLivre', 'Início do vão acima das gavetas', 'nG > 0 ? zPratG + esp : zBase'),
  calculado('pCx', 'Profundidade da caixa da gaveta', 'min(500, floor((pInt - 18 - 10) / 50) * 50)'),
  calculado('wNicho', 'Luz do nicho de sapatos', 'wC - esp - wMeia'),
  calculado('hNicho', 'Luz entre prateleiras do nicho', '(hBloco - (nG - 1) * esp) / max(nG, 1)'),
];

/** Gavetas, divisória baixa, nicho de sapatos e a prateleira que fecha o conjunto por cima. */
export function gaveteiroInterno(): Peca[] {
  const z = (m: number): string => `zBase + ${m} + (i - 1) * (hGav + 3)`;
  return [
    // `nGavetas` na fórmula liga o clique na gaveta à escolha da quantidade (`escolhas.ts`).
    frenteComRecorte('frenteGav', 'Frente da gaveta interna', 'xG + 3', 'yInt', z(3), 'wG - 6', 'hGav', 'min(140, wG / 3)', 26, { repetir: 'min(nG, nGavetas)' }),
    ...caixaDeGaveta({ id: 'gav', nome: 'Gaveta', x: 'xG', vao: 'wG', y: 'yInt + 18', prof: 'pCx', z: z(9), alt: 'hGav - 40' }, { repetir: 'nG' }),
    lateral('divGav', 'Divisória do gaveteiro', 'xC + wMeia', 'yInt', 'zBase', 'pInt', 'hBloco', { papel: 'divisoria', quando: 'nG > 0 && temNicho == 1' }),
    deitada('pratSapato', 'Prateleira de sapatos do nicho', 'prateleira', 'xC + wMeia + esp', 'yInt', 'zBase + i * hNicho + (i - 1) * esp', 'wNicho', 'pInt', {
      repetir: 'max(0, nG - 1)', quando: 'temNicho == 1',
    }),
    deitada('pratGav', 'Prateleira sobre as gavetas', 'prateleira', 'xC', 'yInt', 'zPratG', 'wC', 'pInt', { quando: 'nG > 0' }),
  ];
}

/** Sarrafo de 45 mm em pé sob a borda da frente de uma prateleira; `zPrat` é a face de baixo dela. Fita na borda de baixo. */
export function reforcoFrontal(id: string, nome: string, x: string, zPrat: string, larg: string, extra: Partial<Peca> = {}): Peca {
  return emPe(id, nome, 'travessa', x, 'yInt', `${zPrat} - ${ALTURA_REFORCO}`, larg, ALTURA_REFORCO, { fita: FRENTE_Z, ...extra });
}

/** Quantas prateleiras repartem a luz `h` em espaços de ~340 mm. */
export const prateleirasEm = (h: string): string => `max(0, floor((${h} + esp) / (340 + esp)) - 1)`;
