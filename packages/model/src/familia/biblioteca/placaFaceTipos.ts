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

export const MODOS_FACE = ['figura', 'texto', 'figura_texto'] as const;
export type ModoFace = (typeof MODOS_FACE)[number];

export const TECNOLOGIAS_FACE = ['fotoluminescente', 'iluminada'] as const;
export type TecnologiaFace = (typeof TECNOLOGIAS_FACE)[number];

export const FACES_PLACA = ['simples', 'dupla'] as const;
export type FaceDaPlaca = (typeof FACES_PLACA)[number];

export const MONTAGENS_PLACA = ['parede', 'sobre_porta', 'bandeira', 'suspensa'] as const;
export type MontagemPlaca = (typeof MONTAGENS_PLACA)[number];

/** Como a placa aparece na planta: face rebatida no plano (padrão) ou símbolo com código. */
export const MODOS_PLANTA_PLACA = ['deitada', 'codigo'] as const;
export type ModoPlantaPlaca = (typeof MODOS_PLANTA_PLACA)[number];

/** Direção da seta derivada do conteúdo da placa (a seta faz parte da combinação e do quantitativo). */
export type SetaPlaca =
  | 'direita' | 'diag_sup_dir' | 'cima' | 'diag_sup_esq'
  | 'esquerda' | 'diag_inf_esq' | 'baixo' | 'diag_inf_dir'
  | 'escada_subindo' | 'escada_descendo'
  | 'escada_subindo_esq' | 'escada_descendo_esq'
  | null;

export const CONTEUDOS_PLACA = [
  'saida_sem_seta',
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
  'saida_escada_subindo_esq',
  'saida_escada_descendo_esq',
  'extintor',
  'mangotinho',
  'abrigo_hidrante',
  'hidrante',
  'alarme_sonoro',
  'acionador_alarme',
  'telefone_emergencia',
  'proibido_fumar',
  'proibido_elevador_incendio',
  'risco_choque_eletrico',
] as const;

export type ConteudoPlaca = (typeof CONTEUDOS_PLACA)[number];

/**
 * Conteúdos de face das famílias de sinalização do plano de emergência ("você está aqui" e "ponto de encontro").
 * Ficam fora de `CONTEUDOS_PLACA` porque essas famílias não escolhem conteúdo: a face é fixa pela própria família.
 */
export const CONTEUDOS_FACE_EMERGENCIA = ['voce_aqui', 'ponto_encontro'] as const;
export type ConteudoFaceEmergencia = (typeof CONTEUDOS_FACE_EMERGENCIA)[number];

/** Conteúdo aceito pela face das placas: os da biblioteca mais os dois marcadores do plano de emergência. */
export type ConteudoFace = ConteudoPlaca | ConteudoFaceEmergencia;
