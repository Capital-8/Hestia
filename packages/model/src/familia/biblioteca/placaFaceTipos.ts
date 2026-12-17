/*
 * Tipos da face das placas de sinalização de emergência (ficha preventivo placas).
 * A face é um desenho plano em mm, com origem no canto inferior esquerdo, formado só por polígonos
 * (os furos são contornos internos do mesmo polígono, preenchidos com a regra par-ímpar).
 */

export type PontoFace = [number, number];

export interface FormaFace {
  pontos: PontoFace[];
  furos?: PontoFace[][];
  cor: string;
}

export interface FacePlaca {
  largura: number;
  altura: number;
  corFundo: string;
  formas: FormaFace[];
}

export type ModoFace = 'figura' | 'texto' | 'figura_texto';

export type TecnologiaFace = 'fotoluminescente' | 'iluminada';

export const CONTEUDOS_PLACA = [
  'saida_direita',
  'saida_diag_sup_dir',
  'saida_cima',
  'saida_diag_sup_esq',
  'saida_esquerda',
  'saida_diag_inf_esq',
  'saida_baixo',
  'saida_diag_inf_dir',
  'saida_escada_subindo',
  'saida_escada_descendo',
  'extintor',
  'mangotinho',
  'abrigo_hidrante',
  'alarme_sonoro',
  'acionador_alarme',
  'telefone_emergencia',
  'proibido_fumar',
  'proibido_elevador_incendio',
  'risco_choque_eletrico',
] as const;

export type ConteudoPlaca = (typeof CONTEUDOS_PLACA)[number];
