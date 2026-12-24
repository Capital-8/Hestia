import type { Lang } from '../i18n.ts';
/** Textos fixos dos desenhos de detalhamento nos 7 idiomas (o idioma chega por parâmetro, como no resto do pacote). */
declare const TEXTOS: {
    readonly escala: {
        readonly pt: "ESC";
        readonly en: "SCALE";
        readonly es: "ESC";
        readonly de: "M";
        readonly fr: "ECH";
        readonly it: "SCALA";
        readonly pl: "SKALA";
    };
    readonly semEscala: {
        readonly pt: "S/ESC";
        readonly en: "NTS";
        readonly es: "S/ESC";
        readonly de: "OHNE M";
        readonly fr: "SANS ECH";
        readonly it: "S/SCALA";
        readonly pl: "BEZ SKALI";
    };
    readonly corte: {
        readonly pt: "CORTE";
        readonly en: "SECTION";
        readonly es: "CORTE";
        readonly de: "SCHNITT";
        readonly fr: "COUPE";
        readonly it: "SEZIONE";
        readonly pl: "PRZEKRÓJ";
    };
    readonly pele: {
        readonly pt: "PELE";
        readonly en: "SIDE";
        readonly es: "PIEL";
        readonly de: "SEITE";
        readonly fr: "PEAU";
        readonly it: "PARETE";
        readonly pl: "BOCZNE";
    };
    readonly cotasCm: {
        readonly pt: "COTAS EM CM";
        readonly en: "DIMENSIONS IN CM";
        readonly es: "COTAS EN CM";
        readonly de: "MASSE IN CM";
        readonly fr: "COTES EN CM";
        readonly it: "QUOTE IN CM";
        readonly pl: "WYMIARY W CM";
    };
    readonly ganchos: {
        readonly pt: "DETALHE DE GANCHOS";
        readonly en: "HOOK DETAIL";
        readonly es: "DETALLE DE GANCHOS";
        readonly de: "HAKENDETAIL";
        readonly fr: "DETAIL DES CROCHETS";
        readonly it: "DETTAGLIO DEI GANCI";
        readonly pl: "SZCZEGÓŁ HAKÓW";
    };
    readonly ganchoEstribo: {
        readonly pt: "estribo retangular";
        readonly en: "rectangular stirrup";
        readonly es: "estribo rectangular";
        readonly de: "Rechteckbügel";
        readonly fr: "étrier rectangulaire";
        readonly it: "staffa rettangolare";
        readonly pl: "strzemię prostokątne";
    };
    readonly ganchoEstriboCircular: {
        readonly pt: "também estribo circular";
        readonly en: "also circular stirrup";
        readonly es: "también estribo circular";
        readonly de: "auch Kreisbügel";
        readonly fr: "aussi étrier circulaire";
        readonly it: "anche staffa circolare";
        readonly pl: "także strzemię okrągłe";
    };
    readonly ganchoLaje: {
        readonly pt: "só laje";
        readonly en: "slab only";
        readonly es: "solo losa";
        readonly de: "nur Platte";
        readonly fr: "dalle seulement";
        readonly it: "solo solaio";
        readonly pl: "tylko płyta";
    };
    readonly ganchoTrechoReto: {
        readonly pt: "a, b, c: trecho reto após a curva";
        readonly en: "a, b, c: straight length after the bend";
        readonly es: "a, b, c: tramo recto después de la curva";
        readonly de: "a, b, c: gerades Stück nach der Biegung";
        readonly fr: "a, b, c : partie droite après la courbure";
        readonly it: "a, b, c: tratto retto dopo la curva";
        readonly pl: "a, b, c: odcinek prosty za gięciem";
    };
    readonly bitolaCol: {
        readonly pt: "ø (mm)";
        readonly en: "ø (mm)";
        readonly es: "ø (mm)";
        readonly de: "ø (mm)";
        readonly fr: "ø (mm)";
        readonly it: "ø (mm)";
        readonly pl: "ø (mm)";
    };
    readonly simbologia: {
        readonly pt: "TABELA DE SIMBOLOGIA PARA ARMAÇÃO";
        readonly en: "REINFORCEMENT SYMBOL TABLE";
        readonly es: "TABLA DE SIMBOLOGÍA DE ARMADURA";
        readonly de: "ZEICHENERKLÄRUNG BEWEHRUNG";
        readonly fr: "TABLEAU DE SYMBOLES DES ARMATURES";
        readonly it: "TABELLA SIMBOLOGIA ARMATURE";
        readonly pl: "TABELA OZNACZEŃ ZBROJENIA";
    };
    readonly quantidade: {
        readonly pt: "QUANTIDADE";
        readonly en: "QUANTITY";
        readonly es: "CANTIDAD";
        readonly de: "ANZAHL";
        readonly fr: "QUANTITÉ";
        readonly it: "QUANTITÀ";
        readonly pl: "ILOŚĆ";
    };
    readonly numero: {
        readonly pt: "NÚMERO";
        readonly en: "NUMBER";
        readonly es: "NÚMERO";
        readonly de: "NUMMER";
        readonly fr: "NUMÉRO";
        readonly it: "NUMERO";
        readonly pl: "NUMER";
    };
    readonly bitola: {
        readonly pt: "BITOLA";
        readonly en: "DIAMETER";
        readonly es: "DIÁMETRO";
        readonly de: "DURCHMESSER";
        readonly fr: "DIAMÈTRE";
        readonly it: "DIAMETRO";
        readonly pl: "ŚREDNICA";
    };
    readonly espacamento: {
        readonly pt: "ESPAÇAMENTO";
        readonly en: "SPACING";
        readonly es: "SEPARACIÓN";
        readonly de: "ABSTAND";
        readonly fr: "ESPACEMENT";
        readonly it: "PASSO";
        readonly pl: "ROZSTAW";
    };
    readonly comprimento: {
        readonly pt: "COMPRIMENTO";
        readonly en: "LENGTH";
        readonly es: "LONGITUD";
        readonly de: "LÄNGE";
        readonly fr: "LONGUEUR";
        readonly it: "LUNGHEZZA";
        readonly pl: "DŁUGOŚĆ";
    };
    readonly usoLongitudinal: {
        readonly pt: "ARMADURAS LONGITUDINAIS";
        readonly en: "LONGITUDINAL BARS";
        readonly es: "ARMADURAS LONGITUDINALES";
        readonly de: "LÄNGSBEWEHRUNG";
        readonly fr: "ARMATURES LONGITUDINALES";
        readonly it: "ARMATURE LONGITUDINALI";
        readonly pl: "ZBROJENIE PODŁUŻNE";
    };
    readonly usoEspacada: {
        readonly pt: "ESTRIBOS E BARRAS IGUALMENTE ESPAÇADOS";
        readonly en: "STIRRUPS AND EVENLY SPACED BARS";
        readonly es: "ESTRIBOS Y BARRAS IGUALMENTE SEPARADOS";
        readonly de: "BÜGEL UND GLEICHMÄSSIG VERTEILTE STÄBE";
        readonly fr: "ÉTRIERS ET BARRES ÉQUIDISTANTES";
        readonly it: "STAFFE E BARRE EQUIDISTANTI";
        readonly pl: "STRZEMIONA I PRĘTY W RÓWNYCH ODSTĘPACH";
    };
    readonly usoResumida: {
        readonly pt: "INDICAÇÃO RESUMIDA";
        readonly en: "SHORT REFERENCE";
        readonly es: "INDICACIÓN RESUMIDA";
        readonly de: "KURZBEZEICHNUNG";
        readonly fr: "INDICATION ABRÉGÉE";
        readonly it: "INDICAZIONE SINTETICA";
        readonly pl: "OZNACZENIE SKRÓCONE";
    };
    readonly secao: {
        readonly pt: "SEÇÃO";
        readonly en: "SECTION";
        readonly es: "SECCIÓN";
        readonly de: "QUERSCHNITT";
        readonly fr: "SECTION";
        readonly it: "SEZIONE";
        readonly pl: "PRZEKRÓJ";
    };
    readonly planta: {
        readonly pt: "PLANTA";
        readonly en: "PLAN";
        readonly es: "PLANTA";
        readonly de: "GRUNDRISS";
        readonly fr: "PLAN";
        readonly it: "PIANTA";
        readonly pl: "RZUT";
    };
    readonly vistaH: {
        readonly pt: "VISTA H";
        readonly en: "VIEW H";
        readonly es: "VISTA H";
        readonly de: "ANSICHT H";
        readonly fr: "VUE H";
        readonly it: "VISTA H";
        readonly pl: "WIDOK H";
    };
    readonly vistaB: {
        readonly pt: "VISTA B";
        readonly en: "VIEW B";
        readonly es: "VISTA B";
        readonly de: "ANSICHT B";
        readonly fr: "VUE B";
        readonly it: "VISTA B";
        readonly pl: "WIDOK B";
    };
    readonly vista: {
        readonly pt: "VISTA";
        readonly en: "ELEVATION";
        readonly es: "VISTA";
        readonly de: "ANSICHT";
        readonly fr: "ÉLÉVATION";
        readonly it: "PROSPETTO";
        readonly pl: "WIDOK";
    };
    readonly topo: {
        readonly pt: "TOPO";
        readonly en: "TOP";
        readonly es: "TOPE";
        readonly de: "OBERKANTE";
        readonly fr: "SOMMET";
        readonly it: "SOMMITÀ";
        readonly pl: "GÓRA";
    };
    readonly base: {
        readonly pt: "BASE";
        readonly en: "BASE";
        readonly es: "BASE";
        readonly de: "BASIS";
        readonly fr: "BASE";
        readonly it: "BASE";
        readonly pl: "PODSTAWA";
    };
    readonly topoFundacao: {
        readonly pt: "TOPO DA FUNDAÇÃO";
        readonly en: "TOP OF FOUNDATION";
        readonly es: "TOPE DE LA FUNDACIÓN";
        readonly de: "OBERKANTE FUNDAMENT";
        readonly fr: "DESSUS DE FONDATION";
        readonly it: "SOMMITÀ FONDAZIONE";
        readonly pl: "WIERZCH FUNDAMENTU";
    };
    readonly arrasamento: {
        readonly pt: "ARRASAMENTO";
        readonly en: "CUT-OFF LEVEL";
        readonly es: "ARRASE";
        readonly de: "KAPPUNGSHÖHE";
        readonly fr: "RECÉPAGE";
        readonly it: "SCAPITOZZATURA";
        readonly pl: "POZIOM ŚCINKI";
    };
    readonly ponta: {
        readonly pt: "PONTA";
        readonly en: "TIP";
        readonly es: "PUNTA";
        readonly de: "SPITZE";
        readonly fr: "POINTE";
        readonly it: "PUNTA";
        readonly pl: "KONIEC";
    };
    readonly estaca: {
        readonly pt: "ESTACA";
        readonly en: "PILE";
        readonly es: "PILOTE";
        readonly de: "PFAHL";
        readonly fr: "PIEU";
        readonly it: "PALO";
        readonly pl: "PAL";
    };
    readonly cobrimento: {
        readonly pt: "COBRIMENTO";
        readonly en: "COVER";
        readonly es: "RECUBRIMIENTO";
        readonly de: "ÜBERDECKUNG";
        readonly fr: "ENROBAGE";
        readonly it: "COPRIFERRO";
        readonly pl: "OTULINA";
    };
    readonly armacaoPositiva: {
        readonly pt: "ARMAÇÃO POSITIVA";
        readonly en: "POSITIVE REINFORCEMENT";
        readonly es: "ARMADURA POSITIVA";
        readonly de: "FELDBEWEHRUNG";
        readonly fr: "ARMATURE POSITIVE";
        readonly it: "ARMATURA POSITIVA";
        readonly pl: "ZBROJENIE DOLNE";
    };
    readonly armacaoNegativa: {
        readonly pt: "ARMAÇÃO NEGATIVA";
        readonly en: "NEGATIVE REINFORCEMENT";
        readonly es: "ARMADURA NEGATIVA";
        readonly de: "STÜTZBEWEHRUNG";
        readonly fr: "ARMATURE NÉGATIVE";
        readonly it: "ARMATURA NEGATIVA";
        readonly pl: "ZBROJENIE GÓRNE";
    };
    readonly direcao: {
        readonly pt: "DIREÇÃO";
        readonly en: "DIRECTION";
        readonly es: "DIRECCIÓN";
        readonly de: "RICHTUNG";
        readonly fr: "DIRECTION";
        readonly it: "DIREZIONE";
        readonly pl: "KIERUNEK";
    };
    readonly direcaoX: {
        readonly pt: "DIREÇÃO X";
        readonly en: "X DIRECTION";
        readonly es: "DIRECCIÓN X";
        readonly de: "X-RICHTUNG";
        readonly fr: "DIRECTION X";
        readonly it: "DIREZIONE X";
        readonly pl: "KIERUNEK X";
    };
    readonly direcaoY: {
        readonly pt: "DIREÇÃO Y";
        readonly en: "Y DIRECTION";
        readonly es: "DIRECCIÓN Y";
        readonly de: "Y-RICHTUNG";
        readonly fr: "DIRECTION Y";
        readonly it: "DIREZIONE Y";
        readonly pl: "KIERUNEK Y";
    };
    readonly estribos: {
        readonly pt: "(ESTRIBOS)";
        readonly en: "(STIRRUPS)";
        readonly es: "(ESTRIBOS)";
        readonly de: "(BÜGEL)";
        readonly fr: "(ÉTRIERS)";
        readonly it: "(STAFFE)";
        readonly pl: "(STRZEMIONA)";
    };
    readonly costelas: {
        readonly pt: "(COSTELAS)";
        readonly en: "(SIDE BARS)";
        readonly es: "(COSTILLAS)";
        readonly de: "(SEITENBEWEHRUNG)";
        readonly fr: "(ARMATURES DE PEAU)";
        readonly it: "(BARRE DI PARETE)";
        readonly pl: "(PRĘTY BOCZNE)";
    };
    readonly nivel: {
        readonly pt: "NÍVEL";
        readonly en: "LEVEL";
        readonly es: "NIVEL";
        readonly de: "NIVEAU";
        readonly fr: "NIVEAU";
        readonly it: "LIVELLO";
        readonly pl: "POZIOM";
    };
    readonly resumoAco: {
        readonly pt: "RESUMO DE AÇO";
        readonly en: "STEEL SUMMARY";
        readonly es: "RESUMEN DE ACERO";
        readonly de: "STAHLÜBERSICHT";
        readonly fr: "RÉSUMÉ DE L'ACIER";
        readonly it: "RIEPILOGO ACCIAIO";
        readonly pl: "ZESTAWIENIE STALI";
    };
    readonly pesoTotal: {
        readonly pt: "PESO TOTAL";
        readonly en: "TOTAL WEIGHT";
        readonly es: "PESO TOTAL";
        readonly de: "GESAMTGEWICHT";
        readonly fr: "POIDS TOTAL";
        readonly it: "PESO TOTALE";
        readonly pl: "MASA CAŁKOWITA";
    };
    readonly total: {
        readonly pt: "TOTAL";
        readonly en: "TOTAL";
        readonly es: "TOTAL";
        readonly de: "SUMME";
        readonly fr: "TOTAL";
        readonly it: "TOTALE";
        readonly pl: "SUMA";
    };
    readonly formaCol: {
        readonly pt: "FORMA";
        readonly en: "SHAPE";
        readonly es: "FORMA";
        readonly de: "FORM";
        readonly fr: "FORME";
        readonly it: "FORMA";
        readonly pl: "KSZTAŁT";
    };
    readonly posicaoCol: {
        readonly pt: "POS";
        readonly en: "POS";
        readonly es: "POS";
        readonly de: "POS";
        readonly fr: "POS";
        readonly it: "POS";
        readonly pl: "POZ";
    };
    readonly quantCol: {
        readonly pt: "QUANT";
        readonly en: "QTY";
        readonly es: "CANT";
        readonly de: "ANZ";
        readonly fr: "QTÉ";
        readonly it: "QTÀ";
        readonly pl: "ILOŚ";
    };
    readonly compUnitCol: {
        readonly pt: "C. UNIT";
        readonly en: "UNIT L";
        readonly es: "L. UNIT";
        readonly de: "EINZEL L";
        readonly fr: "L. UNIT";
        readonly it: "L. UNIT";
        readonly pl: "DŁ. JEDN";
    };
    readonly compTotalCol: {
        readonly pt: "C. TOTAL";
        readonly en: "TOTAL L";
        readonly es: "L. TOTAL";
        readonly de: "GESAMT L";
        readonly fr: "L. TOTALE";
        readonly it: "L. TOT";
        readonly pl: "DŁ. CAŁK";
    };
    readonly pesoCol: {
        readonly pt: "PESO";
        readonly en: "WEIGHT";
        readonly es: "PESO";
        readonly de: "GEWICHT";
        readonly fr: "POIDS";
        readonly it: "PESO";
        readonly pl: "MASA";
    };
    readonly laje: {
        readonly pt: "LAJE";
        readonly en: "SLAB";
        readonly es: "LOSA";
        readonly de: "PLATTE";
        readonly fr: "DALLE";
        readonly it: "SOLAIO";
        readonly pl: "PŁYTA";
    };
    readonly espessura: {
        readonly pt: "h";
        readonly en: "h";
        readonly es: "h";
        readonly de: "d";
        readonly fr: "e";
        readonly it: "h";
        readonly pl: "h";
    };
    readonly emenda: {
        readonly pt: "emenda";
        readonly en: "lap";
        readonly es: "empalme";
        readonly de: "Stoß";
        readonly fr: "recouvr.";
        readonly it: "giunzione";
        readonly pl: "zakład";
    };
    readonly principal: {
        readonly pt: "ARMADURA PRINCIPAL";
        readonly en: "MAIN REINFORCEMENT";
        readonly es: "ARMADURA PRINCIPAL";
        readonly de: "HAUPTBEWEHRUNG";
        readonly fr: "ARMATURE PRINCIPALE";
        readonly it: "ARMATURA PRINCIPALE";
        readonly pl: "ZBROJENIE GŁÓWNE";
    };
    readonly continuidade: {
        readonly pt: "DETALHE DE CONTINUIDADE";
        readonly en: "CONTINUITY DETAIL";
        readonly es: "DETALLE DE CONTINUIDAD";
        readonly de: "ANSCHLUSSDETAIL";
        readonly fr: "DÉTAIL DE CONTINUITÉ";
        readonly it: "DETTAGLIO DI CONTINUITÀ";
        readonly pl: "SZCZEGÓŁ CIĄGŁOŚCI";
    };
    readonly volumeConcreto: {
        readonly pt: "VOLUME DE CONCRETO";
        readonly en: "CONCRETE VOLUME";
        readonly es: "VOLUMEN DE HORMIGÓN";
        readonly de: "BETONVOLUMEN";
        readonly fr: "VOLUME DE BÉTON";
        readonly it: "VOLUME DI CALCESTRUZZO";
        readonly pl: "OBJĘTOŚĆ BETONU";
    };
    readonly espiral: {
        readonly pt: "PASSO";
        readonly en: "PITCH";
        readonly es: "PASO";
        readonly de: "GANGHÖHE";
        readonly fr: "PAS";
        readonly it: "PASSO";
        readonly pl: "SKOK";
    };
    readonly verticais: {
        readonly pt: "FV";
        readonly en: "VB";
        readonly es: "AV";
        readonly de: "VB";
        readonly fr: "AV";
        readonly it: "AV";
        readonly pl: "PP";
    };
    readonly horizontais: {
        readonly pt: "FH";
        readonly en: "HB";
        readonly es: "AH";
        readonly de: "HB";
        readonly fr: "AH";
        readonly it: "AH";
        readonly pl: "PH";
    };
    readonly areaForma: {
        readonly pt: "ÁREA DE FORMA";
        readonly en: "FORMWORK AREA";
        readonly es: "ÁREA DE ENCOFRADO";
        readonly de: "SCHALUNGSFLÄCHE";
        readonly fr: "SURFACE DE COFFRAGE";
        readonly it: "AREA DI CASSERO";
        readonly pl: "POWIERZCHNIA SZALUNKU";
    };
    readonly lance: {
        readonly pt: "LANCE";
        readonly en: "STORY";
        readonly es: "TRAMO";
        readonly de: "ABSCHNITT";
        readonly fr: "TRAVÉE";
        readonly it: "TRATTO";
        readonly pl: "ODCINEK";
    };
    readonly armadura: {
        readonly pt: "ARMADURA";
        readonly en: "REINFORCEMENT";
        readonly es: "ARMADURA";
        readonly de: "BEWEHRUNG";
        readonly fr: "ARMATURE";
        readonly it: "ARMATURA";
        readonly pl: "ZBROJENIE";
    };
    readonly vistaFrontal: {
        readonly pt: "VISTA FRONTAL";
        readonly en: "FRONT VIEW";
        readonly es: "VISTA FRONTAL";
        readonly de: "VORDERANSICHT";
        readonly fr: "VUE DE FACE";
        readonly it: "VISTA FRONTALE";
        readonly pl: "WIDOK Z PRZODU";
    };
    readonly viga: {
        readonly pt: "Viga";
        readonly en: "Beam";
        readonly es: "Viga";
        readonly de: "Balken";
        readonly fr: "Poutre";
        readonly it: "Trave";
        readonly pl: "Belka";
    };
    readonly eixoViga: {
        readonly pt: "eixo da viga";
        readonly en: "beam axis";
        readonly es: "eje de la viga";
        readonly de: "Balkenachse";
        readonly fr: "axe de la poutre";
        readonly it: "asse della trave";
        readonly pl: "oś belki";
    };
    readonly apoio: {
        readonly pt: "apoio";
        readonly en: "support";
        readonly es: "apoyo";
        readonly de: "Auflager";
        readonly fr: "appui";
        readonly it: "appoggio";
        readonly pl: "podpora";
    };
    readonly patamar: {
        readonly pt: "patamar";
        readonly en: "landing";
        readonly es: "descanso";
        readonly de: "Podest";
        readonly fr: "palier";
        readonly it: "pianerottolo";
        readonly pl: "podest";
    };
    readonly barraSuperior: {
        readonly pt: "barra superior";
        readonly en: "top bar";
        readonly es: "barra superior";
        readonly de: "obere Bewehrung";
        readonly fr: "barre supérieure";
        readonly it: "barra superiore";
        readonly pl: "pręt górny";
    };
    readonly barraInferior: {
        readonly pt: "barra inferior";
        readonly en: "bottom bar";
        readonly es: "barra inferior";
        readonly de: "untere Bewehrung";
        readonly fr: "barre inférieure";
        readonly it: "barra inferiore";
        readonly pl: "pręt dolny";
    };
    readonly continuidadeNegativa: {
        readonly pt: "CONTINUIDADE DA ARMADURA NEGATIVA";
        readonly en: "NEGATIVE REINFORCEMENT AT THE SUPPORT";
        readonly es: "CONTINUIDAD DE LA ARMADURA NEGATIVA";
        readonly de: "DURCHLAUFENDE OBERE BEWEHRUNG";
        readonly fr: "CONTINUITÉ DE L'ARMATURE SUPÉRIEURE";
        readonly it: "CONTINUITÀ DELL'ARMATURA SUPERIORE";
        readonly pl: "CIĄGŁOŚĆ ZBROJENIA GÓRNEGO";
    };
    readonly lancesTitulo: {
        readonly pt: "Lances";
        readonly en: "Stories";
        readonly es: "Tramos";
        readonly de: "Abschnitte";
        readonly fr: "Travées";
        readonly it: "Tratti";
        readonly pl: "Odcinki";
    };
    readonly famPositiva: {
        readonly pt: "Positiva";
        readonly en: "Positive";
        readonly es: "Positiva";
        readonly de: "Feldbewehrung";
        readonly fr: "Positive";
        readonly it: "Positiva";
        readonly pl: "Dolna";
    };
    readonly famSuperior: {
        readonly pt: "Superior";
        readonly en: "Top";
        readonly es: "Superior";
        readonly de: "Oben";
        readonly fr: "Supérieure";
        readonly it: "Superiore";
        readonly pl: "Górna";
    };
    readonly famLongitudinal: {
        readonly pt: "Longitudinal";
        readonly en: "Longitudinal";
        readonly es: "Longitudinal";
        readonly de: "Längsbewehrung";
        readonly fr: "Longitudinal";
        readonly it: "Longitudinale";
        readonly pl: "Podłużne";
    };
    readonly grupoFundacao: {
        readonly pt: "Fundação";
        readonly en: "Foundation";
        readonly es: "Cimentación";
        readonly de: "Gründung";
        readonly fr: "Fondations";
        readonly it: "Fondazioni";
        readonly pl: "Fundamenty";
    };
    readonly grupoPilares: {
        readonly pt: "Pilares";
        readonly en: "Columns";
        readonly es: "Pilares";
        readonly de: "Stützen";
        readonly fr: "Poteaux";
        readonly it: "Pilastri";
        readonly pl: "Słupy";
    };
    readonly grupoVigas: {
        readonly pt: "Vigas";
        readonly en: "Beams";
        readonly es: "Vigas";
        readonly de: "Balken";
        readonly fr: "Poutres";
        readonly it: "Travi";
        readonly pl: "Belki";
    };
    readonly grupoLajes: {
        readonly pt: "Lajes";
        readonly en: "Slabs";
        readonly es: "Losas";
        readonly de: "Platten";
        readonly fr: "Dalles";
        readonly it: "Solai";
        readonly pl: "Płyty";
    };
    readonly grupoEscadas: {
        readonly pt: "Escadas";
        readonly en: "Stairs";
        readonly es: "Escaleras";
        readonly de: "Treppen";
        readonly fr: "Escaliers";
        readonly it: "Scale";
        readonly pl: "Schody";
    };
    readonly vao: {
        readonly pt: "VÃO";
        readonly en: "OPENING";
        readonly es: "HUECO";
        readonly de: "AUSSPARUNG";
        readonly fr: "TRÉMIE";
        readonly it: "VANO";
        readonly pl: "OTWÓR";
    };
    readonly somaDePecas: {
        readonly pt: "soma de {n} peças";
        readonly en: "total of {n} members";
        readonly es: "suma de {n} piezas";
        readonly de: "Summe aus {n} Bauteilen";
        readonly fr: "somme de {n} éléments";
        readonly it: "somma di {n} elementi";
        readonly pl: "suma {n} elementów";
    };
    readonly umaPeca: {
        readonly pt: "1 peça";
        readonly en: "1 member";
        readonly es: "1 pieza";
        readonly de: "1 Bauteil";
        readonly fr: "1 élément";
        readonly it: "1 elemento";
        readonly pl: "1 element";
    };
    readonly abrevSup: {
        readonly pt: "sup.";
        readonly en: "top";
        readonly es: "sup.";
        readonly de: "oben";
        readonly fr: "sup.";
        readonly it: "sup.";
        readonly pl: "góra";
    };
    readonly abrevInf: {
        readonly pt: "inf.";
        readonly en: "bot.";
        readonly es: "inf.";
        readonly de: "unten";
        readonly fr: "inf.";
        readonly it: "inf.";
        readonly pl: "dół";
    };
    readonly positivaENegativa: {
        readonly pt: "positiva e negativa";
        readonly en: "bottom and top";
        readonly es: "positiva y negativa";
        readonly de: "Feld- und Stützbewehrung";
        readonly fr: "positive et chapeaux";
        readonly it: "positiva e negativa";
        readonly pl: "dolna i górna";
    };
    readonly famNegativa: {
        readonly pt: "Negativa";
        readonly en: "Negative";
        readonly es: "Negativa";
        readonly de: "Stützbewehrung";
        readonly fr: "Chapeau";
        readonly it: "Negativa";
        readonly pl: "Górna nad podporą";
    };
    readonly estacasDoBloco: {
        readonly pt: "Estacas do bloco";
        readonly en: "Cap piles";
        readonly es: "Pilotes del encepado";
        readonly de: "Pfähle des Pfahlkopfs";
        readonly fr: "Pieux de la semelle";
        readonly it: "Pali del plinto";
        readonly pl: "Pale oczepu";
    };
    readonly famEstacas: {
        readonly pt: "Estacas";
        readonly en: "Piles";
        readonly es: "Pilotes";
        readonly de: "Pfähle";
        readonly fr: "Pieux";
        readonly it: "Pali";
        readonly pl: "Pale";
    };
    readonly famTirante: {
        readonly pt: "Tirante";
        readonly en: "Tie";
        readonly es: "Tirante";
        readonly de: "Zugband";
        readonly fr: "Tirant";
        readonly it: "Tirante";
        readonly pl: "Ściąg";
    };
    readonly famPilar: {
        readonly pt: "Pilar";
        readonly en: "Column";
        readonly es: "Pilar";
        readonly de: "Stütze";
        readonly fr: "Poteau";
        readonly it: "Pilastro";
        readonly pl: "Słup";
    };
    readonly famArranque: {
        readonly pt: "Arranque";
        readonly en: "Starter bars";
        readonly es: "Arranque";
        readonly de: "Anschlusseisen";
        readonly fr: "Attente";
        readonly it: "Ripresa";
        readonly pl: "Wypusty";
    };
    readonly famEstribo: {
        readonly pt: "Estribo";
        readonly en: "Stirrup";
        readonly es: "Estribo";
        readonly de: "Bügel";
        readonly fr: "Cadre";
        readonly it: "Staffa";
        readonly pl: "Strzemię";
    };
    readonly lanceTitulo: {
        readonly pt: "Lance";
        readonly en: "Story";
        readonly es: "Tramo";
        readonly de: "Abschnitt";
        readonly fr: "Travée";
        readonly it: "Tratto";
        readonly pl: "Odcinek";
    };
    readonly aco: {
        readonly pt: "AÇO";
        readonly en: "STEEL";
        readonly es: "ACERO";
        readonly de: "STAHL";
        readonly fr: "ACIER";
        readonly it: "ACCIAIO";
        readonly pl: "STAL";
    };
};
export type ChaveTexto = keyof typeof TEXTOS;
/** Texto fixo do detalhamento no idioma pedido (idioma desconhecido cai em português). */
export declare function tx(lang: Lang | undefined, chave: ChaveTexto): string;
/** Texto de escala impresso: `ESC 1:50`. */
export declare const textoEscalaImpresso: (lang: Lang | undefined, escala: number) => string;
export {};
