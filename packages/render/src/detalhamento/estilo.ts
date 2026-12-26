/**
 * Estilo único do detalhamento estrutural (só apresentação): corpo de texto, espessuras de linha em mm de papel, cores
 * (com variante monocromática) e formatação de números. Todo desenho do gerador (viga agora; pilar, sapata etc. nas
 * próximas fases) lê as medidas daqui: nenhuma espessura, corpo de texto ou decimal literal fora deste arquivo.
 */

import type { Lang } from '../i18n.ts';

/** Perfil de cor: `mono` = tinta preta única (prancha/PDF); `cor` = uma cor por papel (tela). */
export type PerfilCor = 'mono' | 'cor';

/** Papéis de traço do detalhamento; também servem de `role` dos traços e definem a ordem das camadas. */
export type PapelTraco =
  | 'contorno-concreto'
  | 'estribo'
  | 'estribo-corte'
  | 'barra-interna'
  | 'barra-pele'
  | 'eixo'
  | 'barra'
  /** Família de armadura com cor própria: arranque da fundação (a continuidade/transpasse usa o papel 'barra'). */
  | 'barra-arranque'
  /** Armadura negativa da viga (sobre apoio) e tirante do bloco: famílias com cor própria. */
  | 'barra-negativa'
  | 'barra-tirante'
  /** Barra desdobrada junto do corte (mesma cor da barra, traço mais fino). */
  | 'barra-desdobrada'
  | 'forma'
  | 'cota'
  | 'lider'
  | 'simbolo-corte'
  | 'titulo'
  | 'tabela';

/** Da camada de baixo para a de cima: o concreto vem antes das barras, e cotas/chamadas por último. */
export const ORDEM_CAMADAS: readonly PapelTraco[] = [
  'contorno-concreto',
  'eixo',
  'estribo',
  'estribo-corte',
  'barra-pele',
  'barra-interna',
  'barra',
  'barra-arranque',
  'barra-negativa',
  'barra-tirante',
  'barra-desdobrada',
  'forma',
  'tabela',
  'cota',
  'lider',
  'simbolo-corte',
  'titulo',
];

export const ESTILO_DESENHO_DETALHAMENTO = {
  /** Corpo do texto em mm de papel: um só para chamadas e cotas (>= 2,0 mm); título 1,6 vez maior. */
  texto: { corpoMm: 3.4, tituloMm: 7, subtituloMm: 4.6, notaMm: 2.8 },
  /** Espessura de cada papel de linha, em mm de papel (a barra é sempre mais grossa que o contorno do concreto). */
  linhaMm: {
    'contorno-concreto': 0.25,
    estribo: 0.22,
    'estribo-corte': 0.3,
    'barra-interna': 0.3,
    'barra-pele': 0.25,
    eixo: 0.13,
    barra: 0.7,
    'barra-arranque': 0.7,
    'barra-negativa': 0.7,
    'barra-tirante': 0.7,
    'barra-desdobrada': 0.45,
    forma: 0.5,
    cota: 0.13,
    lider: 0.13,
    'simbolo-corte': 0.3,
    titulo: 0.25,
    tabela: 0.18,
  } satisfies Record<PapelTraco, number>,
  /** Eixo traço-ponto (mm de papel): traço, vão, ponto, vão. */
  tracoPontoMm: { traco: 6, vao: 1.4, ponto: 0.5 },
  /** Marca de cota (barra inclinada) e dimensões fixas dos símbolos, em mm de papel. */
  simbolo: { tiqueCotaMm: 1.3, setaMm: 1.8, marcaCorteMm: 4.5, ancoragemMm: 1.2, pontoMinMm: 0.65, barraSecaoMinMm: 0.4, rupturaMm: 1.6, extensaoCotaMm: 1.2 },
  /** Casas decimais: cotas e comprimentos em cm inteiros, sem unidade; bitola com 1 casa e ponto decimal. */
  decimais: { cotaCm: 0, bitola: 1 },
  /** Fator médio de largura de um caractere em relação ao corpo (para estimar caixas de texto). */
  larguraCaractere: 0.56,
} as const;

/** Cores por papel; o concreto é sempre claro e sólido (nunca hachura). */
export interface PaletaDetalhe {
  papel: string;
  concreto: string;
  contorno: string;
  barra: string;
  barraInterna: string;
  estribo: string;
  estriboCorte: string;
  pele: string;
  cota: string;
  texto: string;
  eixo: string;
  lider: string;
  /** Cor do título do elemento e das vistas. */
  titulo: string;
  /** Barra que vem de outro lance/elemento (continuação): contorno só, sem preenchimento. */
  continuacao: string;
  /** Arranque da fundação (a continuidade/transpasse tem a cor da barra do pilar). */
  arranque: string;
  /** Negativa da viga e tirante do bloco. */
  negativa: string;
  tirante: string;
}

const TINTA = '#111111';

export const PALETAS: Record<PerfilCor, PaletaDetalhe> = {
  mono: {
    papel: '#ffffff',
    concreto: '#e2e2e2',
    contorno: TINTA,
    barra: TINTA,
    barraInterna: TINTA,
    estribo: '#6b6b6b',
    estriboCorte: TINTA,
    pele: TINTA,
    cota: TINTA,
    texto: TINTA,
    eixo: '#444444',
    lider: TINTA,
    titulo: TINTA,
    continuacao: '#6b6b6b',
    arranque: TINTA,
    negativa: TINTA,
    tirante: TINTA,
  },
  cor: {
    papel: '#ffffff',
    concreto: '#a8a8a8',
    contorno: '#1d3fd6',
    barra: '#e0b800',
    barraInterna: '#e0b800',
    estribo: '#1d4ed8',
    estriboCorte: '#1d4ed8',
    pele: '#e0b800',
    cota: '#111111',
    texto: '#111111',
    eixo: '#6b7280',
    lider: '#374151',
    titulo: '#0a9b2a',
    continuacao: '#6b7280',
    arranque: '#b4452a',
    negativa: '#0f8f8a',
    tirante: '#7c3aed',
  },
};

export function corDoPapel(p: PaletaDetalhe, papel: PapelTraco): string {
  switch (papel) {
    case 'contorno-concreto':
      return p.contorno;
    case 'tabela':
    case 'simbolo-corte':
      return p.texto;
    case 'titulo':
      return p.titulo;
    case 'estribo':
      return p.estribo;
    case 'estribo-corte':
      return p.estriboCorte;
    case 'barra-interna':
      return p.barraInterna;
    case 'barra-pele':
      return p.pele;
    case 'barra':
    case 'forma':
    case 'barra-desdobrada':
      return p.barra;
    case 'barra-arranque':
      return p.arranque;
    case 'barra-negativa':
      return p.negativa;
    case 'barra-tirante':
      return p.tirante;
    case 'eixo':
      return p.eixo;
    case 'cota':
      return p.cota;
    case 'lider':
      return p.lider;
  }
}

/** Metros reais (ou qualquer unidade de 1 m) para cm inteiros, o formato das cotas ("609", "29"). */
export const cmDe = (m: number): number => Math.round(m * 100 + 1e-9);

/** Texto de cota em cm, sem unidade e sem separador decimal. */
export const textoCota = (m: number): string => String(cmDe(m));

/** Símbolo decimal do idioma: vírgula, exceto em inglês (o mesmo critério das chamadas da tabela de ferros). */
export const simboloDecimal = (lang?: Lang): ',' | '.' => (lang === 'en' ? '.' : ',');

/** Cota de trecho em cm: inteiro, ou com meio centímetro no símbolo decimal do idioma. */
export const textoTrecho = (cm: number, lang?: Lang): string => (Number.isInteger(cm) ? String(cm) : cm.toFixed(1).replace('.', simboloDecimal(lang))); // units-ok: cotas e bitolas de ferragem em cm/mm por convenção; separador do idioma

/** Número com `casas` casas fixas e o símbolo decimal do idioma. */
export const numeroNoIdioma = (v: number, casas: number, lang?: Lang): string => {
  const t = Number.isFinite(v) ? v.toFixed(casas) : (0).toFixed(casas); // units-ok: cotas e bitolas de ferragem em cm/mm por convenção; separador do idioma
  return simboloDecimal(lang) === ',' ? t.replace('.', ',') : t; // units-ok: cotas e bitolas de ferragem em cm/mm por convenção; separador do idioma
};

/** Bitola com 1 casa ("ø10.0" ou "ø10,0" conforme o idioma), igual ao da chamada de barra da tabela de ferros. */
export const textoBitola = (bitolaMm: number, lang?: Lang): string => `ø${numeroNoIdioma(bitolaMm, ESTILO_DESENHO_DETALHAMENTO.decimais.bitola, lang)}`;

/** Espaçamento em cm: inteiro quando fecha, senão até 2 casas sem zeros à direita. */
export const textoEspacamento = (cm: number, lang?: Lang): string => {
  const t = Math.abs(cm - Math.round(cm)) < 0.005 ? String(Math.round(cm)) : String(Math.round(cm * 100) / 100);
  return simboloDecimal(lang) === ',' ? t.replace('.', ',') : t; // units-ok: cotas e bitolas de ferragem em cm/mm por convenção; separador do idioma
};

/** Altura x largura da seção em cm inteiros ("15 x 60", largura primeiro, como nas folhas de projeto). */
export const textoSecao = (larguraM: number, alturaM: number): string => `${cmDe(larguraM)} x ${cmDe(alturaM)}`;

/** Largura estimada de um texto, em mm de papel. */
export const larguraTextoMm = (texto: string, corpoMm: number): number => {
  let max = 0;
  for (const linha of texto.split('\n')) max = Math.max(max, linha.length);
  return max * corpoMm * ESTILO_DESENHO_DETALHAMENTO.larguraCaractere;
};

/** Cota de forma desdobrada em cm sem unidade: inteiro quando fecha, senão 1 casa ("9.5"), nunca arredondada. */
export const textoCotaMm = (mm: number, lang?: Lang): string => {
  const cm = mm / 10;
  return Math.abs(cm - Math.round(cm)) < 0.05 ? String(Math.round(cm)) : numeroNoIdioma(cm, 1, lang);
};
