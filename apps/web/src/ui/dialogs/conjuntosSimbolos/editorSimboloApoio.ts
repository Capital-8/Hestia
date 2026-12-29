import {
  CORES_SIMBOLO, PASSO_GRADE_PADRAO_MM, SITUACOES_SIMBOLO,
  type CorSimbolo, type PrimitivoDesenhoSimbolo, type SituacaoSimbolo,
} from '@hestia/model';
import type { Dict, Lang } from '../../../editor/i18n.ts';

/*
 * Apoio da interface do editor de símbolos: tipos das ferramentas, rótulos traduzíveis, opções de cor/situação e
 * conversões de texto/formatação de medidas. Sem JSX e sem estado.
 */

export type FerramentaAtiva =
  | 'selecionar' | 'linha' | 'polilinha' | 'retangulo' | 'circulo' | 'arco'
  | 'elipse' | 'poligono' | 'texto' | 'hachura'
  | 'ancora-insercao' | 'ancora-ligacao' | 'ancora-etiqueta';

export const FERRAMENTAS_BARRA: readonly { id: FerramentaAtiva; chave: keyof Dict }[] = [
  { id: 'selecionar', chave: 'es_ferr_selecionar' },
  { id: 'linha', chave: 'es_ferr_linha' },
  { id: 'polilinha', chave: 'es_ferr_polilinha' },
  { id: 'retangulo', chave: 'es_ferr_retangulo' },
  { id: 'circulo', chave: 'es_ferr_circulo' },
  { id: 'arco', chave: 'es_ferr_arco' },
  { id: 'elipse', chave: 'es_ferr_elipse' },
  { id: 'poligono', chave: 'es_ferr_poligono' },
  { id: 'texto', chave: 'es_ferr_texto' },
  { id: 'hachura', chave: 'es_ferr_hachura' },
  { id: 'ancora-insercao', chave: 'es_ferr_ancora_insercao' },
  { id: 'ancora-ligacao', chave: 'es_ferr_ancora_ligacao' },
  { id: 'ancora-etiqueta', chave: 'es_ferr_ancora_etiqueta' },
];

export const ROTULO_FERRAMENTA: Readonly<Record<FerramentaAtiva, keyof Dict>> = Object.fromEntries(
  FERRAMENTAS_BARRA.map((f) => [f.id, f.chave]),
) as Record<FerramentaAtiva, keyof Dict>;

export const ROTULO_COR: Readonly<Record<CorSimbolo, keyof Dict>> = {
  tinta: 'es_cor_tinta',
  'meio-tom': 'es_cor_meio_tom',
  'vermelho-preventivo': 'es_cor_vermelho',
  destaque: 'es_cor_destaque',
  fundo: 'es_cor_fundo',
};

export const ROTULO_SITUACAO: Readonly<Record<SituacaoSimbolo, keyof Dict>> = {
  teto: 'es_situacao_teto',
  parede: 'es_situacao_parede',
  piso: 'es_situacao_piso',
  emergencia: 'es_situacao_emergencia',
  'um-tecla': 'es_situacao_um',
  'duas-teclas': 'es_situacao_duas',
  'tres-teclas': 'es_situacao_tres',
};

export const ROTULO_PRIMITIVO: Readonly<Record<PrimitivoDesenhoSimbolo['tipo'], keyof Dict>> = {
  linha: 'es_ferr_linha',
  polilinha: 'es_ferr_polilinha',
  retangulo: 'es_ferr_retangulo',
  circulo: 'es_ferr_circulo',
  arco: 'es_ferr_arco',
  elipse: 'es_ferr_elipse',
  poligono: 'es_ferr_poligono',
  texto: 'es_ferr_texto',
  preenchimento: 'es_preenchimento',
  hachura: 'es_ferr_hachura',
};

export interface SnapAtivo {
  grade: boolean;
  ortogonal: boolean;
  ponto: boolean;
  passoMm: number;
}

export const SNAP_INICIAL: SnapAtivo = { grade: true, ortogonal: false, ponto: true, passoMm: PASSO_GRADE_PADRAO_MM };

export const OPCOES_COR = CORES_SIMBOLO.map((c) => ({ valor: c, chave: ROTULO_COR[c] }));
export const OPCOES_SITUACAO = SITUACOES_SIMBOLO.map((s) => ({ valor: s, chave: ROTULO_SITUACAO[s] }));

/** Número curto para campo (mm/graus), sem notação científica. */
export function numeroCurto(v: number): number {
  const x = Math.round(v * 1000) / 1000;
  return Number.isFinite(x) ? x : 0;
}

/** Nome do arquivo exportado: sem barras nem caracteres de controle. */
export function nomeArquivoSimbolo(nome: string, ext: string): string {
  const base = nome.trim().replace(/[^\p{L}\p{N}_-]+/gu, '-').replace(/^-+|-+$/g, '') || 'simbolo';
  return `${base}.${ext}`;
}

/** Chave de tradução do erro de importação. */
export function chaveErroImportacao(erro: string): keyof Dict {
  switch (erro) {
    case 'tamanho': return 'es_erro_tamanho';
    case 'proibido': return 'es_erro_proibido';
    case 'formato': return 'es_erro_formato';
    case 'versao': return 'es_erro_versao';
    case 'json': return 'es_erro_json';
    default: return 'es_erro_conteudo';
  }
}

export type { Lang };
