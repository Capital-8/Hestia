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
  secao: { pt: 'SEÇÃO', en: 'SECTION', es: 'SECCIÓN', de: 'QUERSCHNITT', fr: 'SECTION', it: 'SEZIONE', pl: 'PRZEKRÓJ' },
  planta: { pt: 'PLANTA', en: 'PLAN', es: 'PLANTA', de: 'GRUNDRISS', fr: 'PLAN', it: 'PIANTA', pl: 'RZUT' },
  vistaH: { pt: 'VISTA H', en: 'VIEW H', es: 'VISTA H', de: 'ANSICHT H', fr: 'VUE H', it: 'VISTA H', pl: 'WIDOK H' },
  vistaB: { pt: 'VISTA B', en: 'VIEW B', es: 'VISTA B', de: 'ANSICHT B', fr: 'VUE B', it: 'VISTA B', pl: 'WIDOK B' },
  vista: { pt: 'VISTA', en: 'ELEVATION', es: 'VISTA', de: 'ANSICHT', fr: 'ÉLÉVATION', it: 'PROSPETTO', pl: 'WIDOK' },
  topo: { pt: 'TOPO', en: 'TOP', es: 'TOPE', de: 'OBERKANTE', fr: 'SOMMET', it: 'SOMMITÀ', pl: 'GÓRA' },
  base: { pt: 'BASE', en: 'BASE', es: 'BASE', de: 'BASIS', fr: 'BASE', it: 'BASE', pl: 'PODSTAWA' },
  arrasamento: { pt: 'ARRASAMENTO', en: 'CUT-OFF LEVEL', es: 'ARRASE', de: 'KAPPUNGSHÖHE', fr: 'RECÉPAGE', it: 'SCAPITOZZATURA', pl: 'POZIOM ŚCINKI' },
  ponta: { pt: 'PONTA', en: 'TIP', es: 'PUNTA', de: 'SPITZE', fr: 'POINTE', it: 'PUNTA', pl: 'KONIEC' },
  estaca: { pt: 'ESTACA', en: 'PILE', es: 'PILOTE', de: 'PFAHL', fr: 'PIEU', it: 'PALO', pl: 'PAL' },
  cobrimento: { pt: 'COBRIMENTO', en: 'COVER', es: 'RECUBRIMIENTO', de: 'ÜBERDECKUNG', fr: 'ENROBAGE', it: 'COPRIFERRO', pl: 'OTULINA' },
  armacaoPositiva: { pt: 'ARMAÇÃO POSITIVA', en: 'POSITIVE REINFORCEMENT', es: 'ARMADURA POSITIVA', de: 'FELDBEWEHRUNG', fr: 'ARMATURE POSITIVE', it: 'ARMATURA POSITIVA', pl: 'ZBROJENIE DOLNE' },
  armacaoNegativa: { pt: 'ARMAÇÃO NEGATIVA', en: 'NEGATIVE REINFORCEMENT', es: 'ARMADURA NEGATIVA', de: 'STÜTZBEWEHRUNG', fr: 'ARMATURE NÉGATIVE', it: 'ARMATURA NEGATIVA', pl: 'ZBROJENIE GÓRNE' },
  direcaoX: { pt: 'DIREÇÃO X', en: 'X DIRECTION', es: 'DIRECCIÓN X', de: 'X-RICHTUNG', fr: 'DIRECTION X', it: 'DIREZIONE X', pl: 'KIERUNEK X' },
  direcaoY: { pt: 'DIREÇÃO Y', en: 'Y DIRECTION', es: 'DIRECCIÓN Y', de: 'Y-RICHTUNG', fr: 'DIRECTION Y', it: 'DIREZIONE Y', pl: 'KIERUNEK Y' },
  estribos: { pt: '(ESTRIBOS)', en: '(STIRRUPS)', es: '(ESTRIBOS)', de: '(BÜGEL)', fr: '(ÉTRIERS)', it: '(STAFFE)', pl: '(STRZEMIONA)' },
  costelas: { pt: '(COSTELAS)', en: '(SIDE BARS)', es: '(COSTILLAS)', de: '(SEITENBEWEHRUNG)', fr: '(ARMATURES DE PEAU)', it: '(BARRE DI PARETE)', pl: '(PRĘTY BOCZNE)' },
  nivel: { pt: 'NÍVEL', en: 'LEVEL', es: 'NIVEL', de: 'NIVEAU', fr: 'NIVEAU', it: 'LIVELLO', pl: 'POZIOM' },
  resumoAco: { pt: 'RESUMO DE AÇO', en: 'STEEL SUMMARY', es: 'RESUMEN DE ACERO', de: 'STAHLÜBERSICHT', fr: 'RÉSUMÉ DE L\'ACIER', it: 'RIEPILOGO ACCIAIO', pl: 'ZESTAWIENIE STALI' },
  pesoTotal: { pt: 'PESO TOTAL', en: 'TOTAL WEIGHT', es: 'PESO TOTAL', de: 'GESAMTGEWICHT', fr: 'POIDS TOTAL', it: 'PESO TOTALE', pl: 'MASA CAŁKOWITA' },
  total: { pt: 'TOTAL', en: 'TOTAL', es: 'TOTAL', de: 'SUMME', fr: 'TOTAL', it: 'TOTALE', pl: 'SUMA' },
  formaCol: { pt: 'FORMA', en: 'SHAPE', es: 'FORMA', de: 'FORM', fr: 'FORME', it: 'FORMA', pl: 'KSZTAŁT' },
  posicaoCol: { pt: 'POS', en: 'POS', es: 'POS', de: 'POS', fr: 'POS', it: 'POS', pl: 'POZ' },
  quantCol: { pt: 'QUANT', en: 'QTY', es: 'CANT', de: 'ANZ', fr: 'QTÉ', it: 'QTÀ', pl: 'ILOŚ' },
  compUnitCol: { pt: 'C. UNIT', en: 'UNIT L', es: 'L. UNIT', de: 'EINZEL L', fr: 'L. UNIT', it: 'L. UNIT', pl: 'DŁ. JEDN' },
  compTotalCol: { pt: 'C. TOTAL', en: 'TOTAL L', es: 'L. TOTAL', de: 'GESAMT L', fr: 'L. TOTALE', it: 'L. TOT', pl: 'DŁ. CAŁK' },
  pesoCol: { pt: 'PESO', en: 'WEIGHT', es: 'PESO', de: 'GEWICHT', fr: 'POIDS', it: 'PESO', pl: 'MASA' },
  laje: { pt: 'LAJE', en: 'SLAB', es: 'LOSA', de: 'PLATTE', fr: 'DALLE', it: 'SOLAIO', pl: 'PŁYTA' },
  espessura: { pt: 'h', en: 'h', es: 'h', de: 'd', fr: 'e', it: 'h', pl: 'h' },
  principal: { pt: 'ARMADURA PRINCIPAL', en: 'MAIN REINFORCEMENT', es: 'ARMADURA PRINCIPAL', de: 'HAUPTBEWEHRUNG', fr: 'ARMATURE PRINCIPALE', it: 'ARMATURA PRINCIPALE', pl: 'ZBROJENIE GŁÓWNE' },
  continuidade: { pt: 'DETALHE DE CONTINUIDADE', en: 'CONTINUITY DETAIL', es: 'DETALLE DE CONTINUIDAD', de: 'ANSCHLUSSDETAIL', fr: 'DÉTAIL DE CONTINUITÉ', it: 'DETTAGLIO DI CONTINUITÀ', pl: 'SZCZEGÓŁ CIĄGŁOŚCI' },
  volumeConcreto: { pt: 'VOLUME DE CONCRETO', en: 'CONCRETE VOLUME', es: 'VOLUMEN DE HORMIGÓN', de: 'BETONVOLUMEN', fr: 'VOLUME DE BÉTON', it: 'VOLUME DI CALCESTRUZZO', pl: 'OBJĘTOŚĆ BETONU' },
  espiral: { pt: 'PASSO', en: 'PITCH', es: 'PASO', de: 'GANGHÖHE', fr: 'PAS', it: 'PASSO', pl: 'SKOK' },
  verticais: { pt: 'FV', en: 'VB', es: 'AV', de: 'VB', fr: 'AV', it: 'AV', pl: 'PP' },
  horizontais: { pt: 'FH', en: 'HB', es: 'AH', de: 'HB', fr: 'AH', it: 'AH', pl: 'PH' },
  areaForma: { pt: 'ÁREA DE FORMA', en: 'FORMWORK AREA', es: 'ÁREA DE ENCOFRADO', de: 'SCHALUNGSFLÄCHE', fr: 'SURFACE DE COFFRAGE', it: 'AREA DI CASSERO', pl: 'POWIERZCHNIA SZALUNKU' },
  lance: { pt: 'LANCE', en: 'STORY', es: 'TRAMO', de: 'ABSCHNITT', fr: 'TRAVÉE', it: 'TRATTO', pl: 'ODCINEK' },
  armadura: { pt: 'ARMADURA', en: 'REINFORCEMENT', es: 'ARMADURA', de: 'BEWEHRUNG', fr: 'ARMATURE', it: 'ARMATURA', pl: 'ZBROJENIE' },
  vistaFrontal: { pt: 'VISTA FRONTAL', en: 'FRONT VIEW', es: 'VISTA FRONTAL', de: 'VORDERANSICHT', fr: 'VUE DE FACE', it: 'VISTA FRONTALE', pl: 'WIDOK Z PRZODU' },
  viga: { pt: 'Viga', en: 'Beam', es: 'Viga', de: 'Balken', fr: 'Poutre', it: 'Trave', pl: 'Belka' },
  eixoViga: { pt: 'eixo da viga', en: 'beam axis', es: 'eje de la viga', de: 'Balkenachse', fr: 'axe de la poutre', it: 'asse della trave', pl: 'oś belki' },
  apoio: { pt: 'apoio', en: 'support', es: 'apoyo', de: 'Auflager', fr: 'appui', it: 'appoggio', pl: 'podpora' },
  continuidadeNegativa: { pt: 'CONTINUIDADE DA ARMADURA NEGATIVA', en: 'NEGATIVE REINFORCEMENT AT THE SUPPORT', es: 'CONTINUIDAD DE LA ARMADURA NEGATIVA', de: 'DURCHLAUFENDE OBERE BEWEHRUNG', fr: 'CONTINUITÉ DE L\'ARMATURE SUPÉRIEURE', it: 'CONTINUITÀ DELL\'ARMATURA SUPERIORE', pl: 'CIĄGŁOŚĆ ZBROJENIA GÓRNEGO' },
  lancesTitulo: { pt: 'Lances', en: 'Stories', es: 'Tramos', de: 'Abschnitte', fr: 'Travées', it: 'Tratti', pl: 'Odcinki' },
  famPilar: { pt: 'Pilar', en: 'Column', es: 'Pilar', de: 'Stütze', fr: 'Poteau', it: 'Pilastro', pl: 'Słup' },
  famArranque: { pt: 'Arranque', en: 'Starter bars', es: 'Arranque', de: 'Anschlusseisen', fr: 'Attente', it: 'Ripresa', pl: 'Wypusty' },
  famEstribo: { pt: 'Estribo', en: 'Stirrup', es: 'Estribo', de: 'Bügel', fr: 'Cadre', it: 'Staffa', pl: 'Strzemię' },
  lanceTitulo: { pt: 'Lance', en: 'Story', es: 'Tramo', de: 'Abschnitt', fr: 'Travée', it: 'Tratto', pl: 'Odcinek' },
  aco: { pt: 'AÇO', en: 'STEEL', es: 'ACERO', de: 'STAHL', fr: 'ACIER', it: 'ACCIAIO', pl: 'STAL' },
} as const;

export type ChaveTexto = keyof typeof TEXTOS;

/** Texto fixo do detalhamento no idioma pedido (idioma desconhecido cai em português). */
export function tx(lang: Lang | undefined, chave: ChaveTexto): string {
  const t = TEXTOS[chave] as Record<Lang, string>;
  return t[lang ?? 'pt'] ?? t.pt;
}

/** Texto de escala impresso: `ESC 1:50`. */
export const textoEscalaImpresso = (lang: Lang | undefined, escala: number): string => `${tx(lang, 'escala')} 1:${escala}`;
