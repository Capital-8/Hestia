import type { DefinicaoMaterialUnico } from './catalogoMateriaisUnico.ts';

/*
 * Materiais das peças de garagem, escala humana e quintal: pintura e vidro de veículo, borracha de pneu, e pele, cabelo e roupa das
 * figuras de escala. Cores próprias e lisas, sem textura de terceiros. O vidro é opaco de propósito: o veículo é visto por fora.
 */

type Linha = readonly [id: string, pt: string, en: string, es: string, cor: string, gloss: number, rugosidade: number, metal: number, categoria: string];

const LINHAS: readonly Linha[] = [
  ['comp_pintura_branca', 'Pintura automotiva branca', 'White car paint', 'Pintura automotriz blanca', '#e9ebec', 0.85, 0.22, 0.05, 'paint'],
  ['comp_pintura_prata', 'Pintura automotiva prata', 'Silver car paint', 'Pintura automotriz plata', '#aeb3b8', 0.85, 0.28, 0.45, 'paint'],
  ['comp_pintura_cinza', 'Pintura automotiva cinza', 'Gray car paint', 'Pintura automotriz gris', '#4d5258', 0.85, 0.25, 0.3, 'paint'],
  ['comp_pintura_preta', 'Pintura automotiva preta', 'Black car paint', 'Pintura automotriz negra', '#14161a', 0.9, 0.18, 0.05, 'paint'],
  ['comp_pintura_vermelha', 'Pintura automotiva vermelha', 'Red car paint', 'Pintura automotriz roja', '#9a1c15', 0.85, 0.22, 0.1, 'paint'],
  ['comp_pintura_azul', 'Pintura automotiva azul', 'Blue car paint', 'Pintura automotriz azul', '#1f3f63', 0.85, 0.22, 0.15, 'paint'],
  ['comp_vidro_automotivo', 'Vidro automotivo escurecido (opaco)', 'Tinted car glass (opaque)', 'Vidrio automotriz oscurecido (opaco)', '#171c21', 0.95, 0.06, 0, 'glass'],
  ['comp_borracha_pneu', 'Borracha de pneu', 'Tire rubber', 'Caucho de neumático', '#1d1e20', 0.1, 0.86, 0, 'plastic'],
  ['comp_pele_clara', 'Figura: pele clara', 'Figure: light skin', 'Figura: piel clara', '#d3a587', 0.15, 0.68, 0, 'paint'],
  ['comp_pele_media', 'Figura: pele média', 'Figure: medium skin', 'Figura: piel media', '#a97450', 0.15, 0.68, 0, 'paint'],
  ['comp_pele_escura', 'Figura: pele escura', 'Figure: dark skin', 'Figura: piel oscura', '#623d29', 0.15, 0.66, 0, 'paint'],
  ['comp_cabelo_preto', 'Figura: cabelo preto', 'Figure: black hair', 'Figura: cabello negro', '#1e1a18', 0.2, 0.7, 0, 'paint'],
  ['comp_cabelo_castanho', 'Figura: cabelo castanho', 'Figure: brown hair', 'Figura: cabello castaño', '#4a3222', 0.2, 0.7, 0, 'paint'],
  ['comp_cabelo_grisalho', 'Figura: cabelo grisalho', 'Figure: gray hair', 'Figura: cabello canoso', '#918c85', 0.2, 0.75, 0, 'paint'],
  ['comp_roupa_jeans', 'Figura: jeans', 'Figure: denim', 'Figura: mezclilla', '#35486a', 0.05, 0.94, 0, 'paint'],
  ['comp_roupa_branca', 'Figura: roupa branca', 'Figure: white clothing', 'Figura: ropa blanca', '#e4e1da', 0.05, 0.92, 0, 'paint'],
  ['comp_roupa_cinza', 'Figura: roupa cinza', 'Figure: gray clothing', 'Figura: ropa gris', '#7d8389', 0.05, 0.92, 0, 'paint'],
  ['comp_roupa_preta', 'Figura: roupa preta', 'Figure: black clothing', 'Figura: ropa negra', '#292b2f', 0.05, 0.92, 0, 'paint'],
  ['comp_roupa_bege', 'Figura: roupa bege', 'Figure: beige clothing', 'Figura: ropa beige', '#b7a386', 0.05, 0.92, 0, 'paint'],
  ['comp_roupa_verde', 'Figura: roupa verde', 'Figure: green clothing', 'Figura: ropa verde', '#4f6a55', 0.05, 0.92, 0, 'paint'],
  ['comp_roupa_mostarda', 'Figura: roupa mostarda', 'Figure: mustard clothing', 'Figura: ropa mostaza', '#b5882f', 0.05, 0.92, 0, 'paint'],
  ['comp_roupa_azul', 'Figura: roupa azul-clara', 'Figure: light blue clothing', 'Figura: ropa azul claro', '#86a2bf', 0.05, 0.92, 0, 'paint'],
];

export const MATERIAIS_ESCALA: readonly DefinicaoMaterialUnico[] = LINHAS.map(([id, pt, en, es, cor, gloss, rugosidade, metal, categoria]) => ({
  id, apelidos: [], nomes: { pt, en, es }, fonte: 'instalacao', grupoInstalacao: 'neutro', hachura: 'solid', categoria, cor, gloss, opacidade: 1, rugosidade,
  ...(metal > 0 ? { metal } : {}),
}));
