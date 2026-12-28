import type { Lang } from '../i18n.ts';

/** Palavras que levam ao botão Penas na busca de comandos (separadas por "|"). */
export const BUSCA_PENAS: Record<Lang, string> = {
  pt: 'penas|pena|espessura|espessuras de linha|linha|estilos de linha|conjuntos de penas',
  en: 'pens|pen|line weight|lineweight|line|line styles|pen sets|thickness',
  es: 'plumas|pluma|grosor|grosor de líneas|línea|estilos de línea|conjuntos de plumas',
  de: 'Stifte|Stift|Linienstärke|Strichstärke|Linie|Linienstile|Stiftsätze',
  fr: 'plumes|plume|épaisseur|épaisseurs de ligne|ligne|styles de ligne|jeux de plumes',
  it: 'penne|penna|spessore|spessori linea|linea|stili di linea|set di penne',
  pl: 'pióra|pióro|grubość|grubości linii|linia|style linii|zestawy piór',
};
