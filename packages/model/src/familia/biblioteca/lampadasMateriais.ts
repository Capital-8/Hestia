import type { DefinicaoMaterialUnico } from '../../catalogoMateriaisUnico.ts';

/*
 * Materiais das lâmpadas avulsas, na biblioteca única do projeto (sem cor solta). O vidro leitoso e o fosco são
 * OPACOS (opacidade 1); o transparente reutiliza o vidro incolor do catálogo. As temperaturas de cor têm material
 * emissivo próprio, para o brilho da lâmpada acompanhar o K escolhido. Valores típicos de mercado (conferir).
 */

export const MATERIAL_LAMPADA_VIDRO_LEITOSO = 'comp_lampada_vidro_leitoso';
export const MATERIAL_LAMPADA_VIDRO_FOSCO = 'comp_lampada_vidro_fosco';
export const MATERIAL_LAMPADA_VIDRO_TRANSPARENTE = 'comp_vidro_incolor';
export const MATERIAL_LAMPADA_BASE = 'comp_cromado';
export const MATERIAL_LAMPADA_CAP = 'comp_branco_eletrico';
/** Bojo translúcido branco (ficha elet-soquete3): deixa a lâmpada visível dentro do corpo/difusor. */
export const MATERIAL_BOJO_TRANSLUCIDO = 'comp_bojo_translucido';

/** Material emissivo da lâmpada acesa para cada temperatura de cor (K) da família. */
export const MATERIAIS_LAMPADA_ACESA: Readonly<Record<number, string>> = {
  2700: 'comp_lampada_acesa_2700',
  3000: 'comp_lampada_acesa_3000',
  4000: 'comp_lampada_acesa_4000',
  6500: 'comp_lampada_acesa_6500',
};

export const MATERIAIS_LAMPADA: readonly DefinicaoMaterialUnico[] = [
  {
    id: MATERIAL_BOJO_TRANSLUCIDO,
    apelidos: ['mat_bojo_translucido'],
    nomes: {
      pt: 'Bojo translúcido branco (luminária)',
      en: 'Translucent white dome (luminaire)',
      es: 'Cúpula blanca translúcida (luminaria)',
      de: 'Weißes lichtdurchlässiges Gehäuse (Leuchte)',
      fr: 'Dôme blanc translucide (luminaire)',
      it: 'Cupola bianca traslucida (lampada)',
      pl: 'Biały półprzezroczysty klosz (oprawa)',
    },
    fonte: 'instalacao',
    grupoInstalacao: 'plastico',
    hachura: 'solid',
    categoria: 'glass',
    cor: '#f7f7f2',
    gloss: 0.5,
    opacidade: 0.4,
    rugosidade: 0.3,
    tipo: 'vidro',
  },
  {
    id: MATERIAL_LAMPADA_VIDRO_LEITOSO,
    apelidos: ['mat_lampada_leitoso'],
    nomes: { pt: 'Vidro leitoso branco (lâmpada)', en: 'Milky white glass (lamp)', es: 'Vidrio lechoso blanco (lámpara)' },
    fonte: 'instalacao',
    grupoInstalacao: 'mineral',
    hachura: 'solid',
    categoria: 'glass',
    cor: '#f7f7f2',
    gloss: 0.55,
    opacidade: 1,
    rugosidade: 0.28,
  },
  {
    id: MATERIAL_LAMPADA_VIDRO_FOSCO,
    apelidos: ['mat_lampada_fosco'],
    nomes: { pt: 'Vidro fosco branco (lâmpada)', en: 'Frosted white glass (lamp)', es: 'Vidrio esmerilado blanco (lámpara)' },
    fonte: 'instalacao',
    grupoInstalacao: 'mineral',
    hachura: 'solid',
    categoria: 'glass',
    cor: '#eceeea',
    gloss: 0.38,
    opacidade: 1,
    rugosidade: 0.5,
  },
  {
    id: 'comp_lampada_acesa_2700',
    apelidos: ['mat_lampada_acesa_2700'],
    nomes: { pt: 'Lâmpada acesa 2700 K', en: 'Lit lamp 2700 K', es: 'Lámpara encendida 2700 K' },
    fonte: 'instalacao',
    grupoInstalacao: 'mineral',
    hachura: 'solid',
    categoria: 'glass',
    cor: '#fff1d6',
    gloss: 0.35,
    opacidade: 1,
    rugosidade: 0.32,
    tipo: 'emissivo',
    emissivo: { cor: '#ffb65c', forca: 2 },
  },
  {
    id: 'comp_lampada_acesa_3000',
    apelidos: ['mat_lampada_acesa_3000'],
    nomes: { pt: 'Lâmpada acesa 3000 K', en: 'Lit lamp 3000 K', es: 'Lámpara encendida 3000 K' },
    fonte: 'instalacao',
    grupoInstalacao: 'mineral',
    hachura: 'solid',
    categoria: 'glass',
    cor: '#fff4e1',
    gloss: 0.35,
    opacidade: 1,
    rugosidade: 0.32,
    tipo: 'emissivo',
    emissivo: { cor: '#ffd28f', forca: 2 },
  },
  {
    id: 'comp_lampada_acesa_4000',
    apelidos: ['mat_lampada_acesa_4000'],
    nomes: { pt: 'Lâmpada acesa 4000 K', en: 'Lit lamp 4000 K', es: 'Lámpara encendida 4000 K' },
    fonte: 'instalacao',
    grupoInstalacao: 'mineral',
    hachura: 'solid',
    categoria: 'glass',
    cor: '#fbfbf6',
    gloss: 0.35,
    opacidade: 1,
    rugosidade: 0.32,
    tipo: 'emissivo',
    emissivo: { cor: '#fff0d6', forca: 2 },
  },
  {
    id: 'comp_lampada_acesa_6500',
    apelidos: ['mat_lampada_acesa_6500'],
    nomes: { pt: 'Lâmpada acesa 6500 K', en: 'Lit lamp 6500 K', es: 'Lámpara encendida 6500 K' },
    fonte: 'instalacao',
    grupoInstalacao: 'mineral',
    hachura: 'solid',
    categoria: 'glass',
    cor: '#f2f7ff',
    gloss: 0.35,
    opacidade: 1,
    rugosidade: 0.32,
    tipo: 'emissivo',
    emissivo: { cor: '#d9e9ff', forca: 2 },
  },
];

/** Cor e brilho do material da lâmpada (testes e catálogo). */
export const LAMPADA_MATERIAIS_COR: Readonly<Record<string, string>> = {
  [MATERIAL_LAMPADA_VIDRO_LEITOSO]: '#f7f7f2',
  [MATERIAL_LAMPADA_VIDRO_FOSCO]: '#eceeea',
  [MATERIAL_LAMPADA_VIDRO_TRANSPARENTE]: '#cfe6ea',
  'comp_lampada_acesa_2700': '#fff1d6',
  'comp_lampada_acesa_3000': '#fff4e1',
  'comp_lampada_acesa_4000': '#fbfbf6',
  'comp_lampada_acesa_6500': '#f2f7ff',
};
