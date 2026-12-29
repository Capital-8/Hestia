import type { Lang } from '../../editor/i18n.ts';

/** Nomes comuns do terceiro grupo de espécies, nos idiomas da interface. */
type NomesPorIdioma = Readonly<Record<Lang, string>>;

function n(pt: string, en: string, es: string, de: string, fr: string, it: string, pl: string): NomesPorIdioma {
  return { pt, en, es, de, fr, it, pl };
}

export const NOMES_VEGETACAO_NOVAS: Readonly<Record<string, NomesPorIdioma>> = {
  araucaria: n('Araucária (pinheiro-do-paraná)', 'Araucaria (candelabra tree)', 'Araucaria (pino candelabro)', 'Araukarie (Kandelaberbaum)', 'Araucaria (arbre candélabre)', 'Araucaria (pino candelabro)', 'Araukaria wąskolistna'),
  flamboyant: n('Flamboyant', 'Flamboyant (royal poinciana)', 'Flamboyán', 'Flammenbaum', 'Flamboyant', 'Albero di fuoco', 'Wianowłostka królewska'),
  sibipiruna: n('Sibipiruna', 'Sibipiruna', 'Sibipiruna', 'Sibipiruna', 'Sibipiruna', 'Sibipiruna', 'Sibipiruna'),
  jacaranda_mimoso: n('Jacarandá-mimoso', 'Jacaranda', 'Jacarandá', 'Palisanderbaum', 'Jacaranda', 'Jacaranda', 'Żakaranda mimozolistna'),
  carvalho: n('Carvalho', 'Oak', 'Roble', 'Eiche', 'Chêne', 'Quercia', 'Dąb'),
  eucalipto: n('Eucalipto', 'Eucalyptus', 'Eucalipto', 'Eukalyptus', 'Eucalyptus', 'Eucalipto', 'Eukaliptus'),
  mangueira: n('Mangueira', 'Mango tree', 'Mango', 'Mangobaum', 'Manguier', 'Mango', 'Mangowiec'),
  salgueiro_chorao: n('Salgueiro-chorão', 'Weeping willow', 'Sauce llorón', 'Trauerweide', 'Saule pleureur', 'Salice piangente', 'Wierzba płacząca'),
  oliveira: n('Oliveira', 'Olive tree', 'Olivo', 'Olivenbaum', 'Olivier', 'Olivo', 'Oliwka'),
  manaca_da_serra: n('Manacá-da-serra', 'Glory tree', 'Manacá de la sierra', 'Prinzessinnenbaum', 'Arbre de gloire', 'Manacá', 'Manaka'),
  reseda: n('Resedá', 'Crape myrtle', 'Árbol de Júpiter', 'Kreppmyrte', 'Lilas d’été', 'Mirto crespo', 'Lagerstremia'),
  jasmim_manga: n('Jasmim-manga', 'Frangipani', 'Frangipani', 'Frangipani', 'Frangipanier', 'Frangipani', 'Plumeria'),
  pitangueira: n('Pitangueira', 'Pitanga (ribbed cherry)', 'Pitanga', 'Kirschmyrte', 'Cerisier à côtes', 'Pitanga', 'Goździkowiec (pitanga)'),
  pau_brasil: n('Pau-brasil (jovem)', 'Pau-brasil (young)', 'Pau-brasil (joven)', 'Pau-brasil (jung)', 'Pau-brasil (jeune)', 'Pau-brasil (giovane)', 'Pau-brasil (młody)'),
  cipreste_colunar: n('Cipreste colunar', 'Columnar cypress', 'Ciprés columnar', 'Säulenzypresse', 'Cyprès colonnaire', 'Cipresso colonnare', 'Cyprys kolumnowy'),
  pinheiro_conico: n('Pinheiro cônico', 'Conical pine', 'Pino cónico', 'Kegelkiefer', 'Pin conique', 'Pino conico', 'Sosna stożkowa'),
  bordo_vermelho: n('Bordo de folha vermelha', 'Red-leaf maple', 'Arce de hoja roja', 'Roter Ahorn', 'Érable à feuilles rouges', 'Acero rosso', 'Klon czerwonolistny'),
  coqueiro: n('Coqueiro', 'Coconut palm', 'Cocotero', 'Kokospalme', 'Cocotier', 'Palma da cocco', 'Palma kokosowa'),
};
