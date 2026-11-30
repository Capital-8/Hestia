import type { PecaResolvida } from '@hestia/engine';
import type { AlvoAlcasPeca, EixoAlca } from './alcasPeca.ts';

/*
 * Alças globais do móvel inteiro (E11): quando nenhuma peça, espaço ou parte da fachada está selecionada na camada
 * Caixa, exibe 6 setas de dimensão envolventes para ajustar Largura (L), Profundidade (P) ou Altura (A) no 3D.
 */

export interface CaixaMovel {
  min: [number, number, number];
  max: [number, number, number];
}

export type MedidaMovel = 'L' | 'P' | 'A';

const MIN_MEDIDA_MM = 200;
const MAX_MEDIDA_MM = 4000;
const PASSO_PADRAO_MM = 10;

/** Calcula o envolvente `[min, max]` em metros das peças sólidas (ou de todas, se só houver vazias). */
export function caixaDoMovel(pecas: readonly PecaResolvida[]): CaixaMovel | null {
  const candidatas = pecas.filter((p) => !p.vazio);
  const lista = candidatas.length > 0 ? candidatas : pecas;
  if (lista.length === 0) return null;

  let x0 = Infinity;
  let y0 = Infinity;
  let z0 = Infinity;
  let x1 = -Infinity;
  let y1 = -Infinity;
  let z1 = -Infinity;

  for (const p of lista) {
    const ox = p.origem[0] ?? 0;
    const oy = p.origem[1] ?? 0;
    const oz = p.origem[2] ?? 0;
    const ex = Math.max(0, p.extensao[0] ?? 0);
    const ey = Math.max(0, p.extensao[1] ?? 0);
    const ez = Math.max(0, p.extensao[2] ?? 0);
    if (ox < x0) x0 = ox;
    if (oy < y0) y0 = oy;
    if (oz < z0) z0 = oz;
    if (ox + ex > x1) x1 = ox + ex;
    if (oy + ey > y1) y1 = oy + ey;
    if (oz + ez > z1) z1 = oz + ez;
  }

  if (!Number.isFinite(x0) || x1 - x0 <= 1e-4 || y1 - y0 <= 1e-4 || z1 - z0 <= 1e-4) {
    return null;
  }
  return { min: [x0, y0, z0], max: [x1, y1, z1] };
}

/** Constrói o alvo para `VisualizadorFamilia.definirAlcasPeca` a partir da caixa do móvel. */
export function alvosDeAlcaDoMovel(caixa: CaixaMovel | null): AlvoAlcasPeca | null {
  if (caixa === null) return null;
  return { min: caixa.min, max: caixa.max, moverEixo: null };
}

/** Mapeia o eixo do mundo 3D (`0` = X, `1` = Y, `2` = Z) ao parâmetro final do móvel. */
export function parametroDaAlcaDoMovel(eixo: EixoAlca): MedidaMovel {
  if (eixo === 0) return 'L';
  if (eixo === 1) return 'P';
  return 'A';
}

export interface OpcoesMedidaMovel {
  shift: boolean;
  alt: boolean;
  min?: number;
  max?: number;
}

/** Nova medida total (mm) durante o arraste: grade 10 mm, Shift 1 mm, Alt livre, limitada a `[200, 4000]`. */
export function novaMedidaDoMovel(atualMm: number, deltaMm: number, opts: OpcoesMedidaMovel): number {
  const min = opts.min ?? MIN_MEDIDA_MM;
  const max = opts.max ?? MAX_MEDIDA_MM;
  const bruta = atualMm + deltaMm;
  let valor: number;
  if (opts.alt) {
    valor = Math.round(bruta * 10) / 10;
  } else {
    const passo = opts.shift ? 1 : PASSO_PADRAO_MM;
    valor = Math.round(bruta / passo) * passo;
  }
  return Math.min(max, Math.max(min, valor));
}
