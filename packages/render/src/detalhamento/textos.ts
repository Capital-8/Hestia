import type { Lang } from '../i18n.ts';

/** Textos fixos dos desenhos de detalhamento nos 7 idiomas (o idioma chega por parâmetro, como no resto do pacote). */
const TEXTOS = {
  escala: { pt: 'ESC', en: 'SCALE', es: 'ESC', de: 'M', fr: 'ECH', it: 'SCALA', pl: 'SKALA' },
  semEscala: { pt: 'S/ESC', en: 'NTS', es: 'S/ESC', de: 'OHNE M', fr: 'SANS ECH', it: 'S/SCALA', pl: 'BEZ SKALI' },
  corte: { pt: 'CORTE', en: 'SECTION', es: 'CORTE', de: 'SCHNITT', fr: 'COUPE', it: 'SEZIONE', pl: 'PRZEKRÓJ' },
  pele: { pt: 'PELE', en: 'SIDE', es: 'PIEL', de: 'SEITE', fr: 'PEAU', it: 'PARETE', pl: 'BOCZNE' },
  cotasCm: { pt: 'COTAS EM CM', en: 'DIMENSIONS IN CM', es: 'COTAS EN CM', de: 'MASSE IN CM', fr: 'COTES EN CM', it: 'QUOTE IN CM', pl: 'WYMIARY W CM' },
  ganchos: { pt: 'DETALHE DE GANCHOS', en: 'HOOK DETAIL', es: 'DETALLE DE GANCHOS', de: 'HAKENDETAIL', fr: 'DETAIL DES CROCHETS', it: 'DETTAGLIO DEI GANCI', pl: 'SZCZEGÓŁ HAKÓW' },
  ganchoEstribo: { pt: 'só estribo', en: 'stirrup only', es: 'solo estribo', de: 'nur Bügel', fr: 'étrier seulement', it: 'solo staffa', pl: 'tylko strzemię' },
  ganchoLaje: { pt: 'só laje', en: 'slab only', es: 'solo losa', de: 'nur Platte', fr: 'dalle seulement', it: 'solo solaio', pl: 'tylko płyta' },
  bitolaCol: { pt: 'ø (mm)', en: 'ø (mm)', es: 'ø (mm)', de: 'ø (mm)', fr: 'ø (mm)', it: 'ø (mm)', pl: 'ø (mm)' },
  simbologia: { pt: 'TABELA DE SIMBOLOGIA PARA ARMAÇÃO', en: 'REINFORCEMENT SYMBOL TABLE', es: 'TABLA DE SIMBOLOGÍA DE ARMADURA', de: 'ZEICHENERKLÄRUNG BEWEHRUNG', fr: 'TABLEAU DE SYMBOLES DES ARMATURES', it: 'TABELLA SIMBOLOGIA ARMATURE', pl: 'TABELA OZNACZEŃ ZBROJENIA' },
  quantidade: { pt: 'QUANTIDADE', en: 'QUANTITY', es: 'CANTIDAD', de: 'ANZAHL', fr: 'QUANTITÉ', it: 'QUANTITÀ', pl: 'ILOŚĆ' },
  numero: { pt: 'NÚMERO', en: 'NUMBER', es: 'NÚMERO', de: 'NUMMER', fr: 'NUMÉRO', it: 'NUMERO', pl: 'NUMER' },
  bitola: { pt: 'BITOLA', en: 'DIAMETER', es: 'DIÁMETRO', de: 'DURCHMESSER', fr: 'DIAMÈTRE', it: 'DIAMETRO', pl: 'ŚREDNICA' },
  espacamento: { pt: 'ESPAÇAMENTO', en: 'SPACING', es: 'SEPARACIÓN', de: 'ABSTAND', fr: 'ESPACEMENT', it: 'PASSO', pl: 'ROZSTAW' },
  comprimento: { pt: 'COMPRIMENTO', en: 'LENGTH', es: 'LONGITUD', de: 'LÄNGE', fr: 'LONGUEUR', it: 'LUNGHEZZA', pl: 'DŁUGOŚĆ' },
  usoLongitudinal: { pt: 'ARMADURAS LONGITUDINAIS', en: 'LONGITUDINAL BARS', es: 'ARMADURAS LONGITUDINALES', de: 'LÄNGSBEWEHRUNG', fr: 'ARMATURES LONGITUDINALES', it: 'ARMATURE LONGITUDINALI', pl: 'ZBROJENIE PODŁUŻNE' },
  usoEspacada: { pt: 'ESTRIBOS E BARRAS IGUALMENTE ESPAÇADOS', en: 'STIRRUPS AND EVENLY SPACED BARS', es: 'ESTRIBOS Y BARRAS IGUALMENTE SEPARADOS', de: 'BÜGEL UND GLEICHMÄSSIG VERTEILTE STÄBE', fr: 'ÉTRIERS ET BARRES ÉQUIDISTANTES', it: 'STAFFE E BARRE EQUIDISTANTI', pl: 'STRZEMIONA I PRĘTY W RÓWNYCH ODSTĘPACH' },
  usoResumida: { pt: 'INDICAÇÃO RESUMIDA', en: 'SHORT REFERENCE', es: 'INDICACIÓN RESUMIDA', de: 'KURZBEZEICHNUNG', fr: 'INDICATION ABRÉGÉE', it: 'INDICAZIONE SINTETICA', pl: 'OZNACZENIE SKRÓCONE' },
} as const;

export type ChaveTexto = keyof typeof TEXTOS;

/** Texto fixo do detalhamento no idioma pedido (idioma desconhecido cai em português). */
export function tx(lang: Lang | undefined, chave: ChaveTexto): string {
  const t = TEXTOS[chave] as Record<Lang, string>;
  return t[lang ?? 'pt'] ?? t.pt;
}

/** Texto de escala impresso: `ESC 1:50`. */
export const textoEscalaImpresso = (lang: Lang | undefined, escala: number): string => `${tx(lang, 'escala')} 1:${escala}`;
