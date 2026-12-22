import type { EspecieVegetacao } from './catalogoTipos.ts';

const T = 'texturas-vegetacao/';

interface Dados {
  id: string;
  cientifico: string;
  grupo?: 'arvores' | 'palmeiras';
  /** Altura padrão, mínima, máxima e diâmetro de copa (m). */
  h: number;
  min: number;
  max: number;
  copa: number;
  tronco: number;
  folha: string;
  casca: string;
  flor?: string;
  capitel?: string;
  subsup?: number;
  rug?: number;
  corte?: number;
  vento?: number;
  cascaTint?: string;
  cor: string;
  simbolo?: EspecieVegetacao['simbolo2d'];
}

function especie(d: Dados): EspecieVegetacao {
  return {
    id: d.id,
    grupo: d.grupo ?? 'arvores',
    nomeCientifico: d.cientifico,
    alturaPadraoM: d.h,
    diametroCopaM: d.copa,
    alturaMinM: d.min,
    alturaMaxM: d.max,
    troncoDiametroM: d.tronco,
    subsuperficieFolha: d.subsup ?? 0.68,
    rugosidadeFolha: d.rug ?? 0.45,
    alphaCutoff: d.corte ?? 0.36,
    pesoVento: d.vento ?? 0.8,
    razaoFlores: d.flor ? 0.6 : 0,
    texturaFolha: `${T}folha_${d.folha}.png`,
    texturaFolhaNormal: `${T}folha_${d.folha}_normal.png`,
    texturaFolhaRoughness: `${T}folha_${d.folha}_roughness.png`,
    ...(d.flor
      ? {
          texturaFlor: `${T}flor_${d.flor}.png`,
          texturaFlorNormal: `${T}flor_${d.flor}_normal.png`,
          texturaFlorRoughness: `${T}flor_${d.flor}_roughness.png`,
        }
      : {}),
    texturaCasca: `${T}tronco_${d.casca}.jpg`,
    texturaCascaNormal: `${T}tronco_${d.casca}_normal.png`,
    texturaCascaRoughness: `${T}tronco_${d.casca}_roughness.jpg`,
    ...(d.capitel ? { texturaCapitel: `${T}${d.capitel}.jpg`, texturaCapitelRoughness: `${T}${d.capitel}_roughness.jpg` } : {}),
    corFolhaTint: '#ffffff',
    ...(d.flor ? { corFlorTint: '#ffffff' } : {}),
    corCascaTint: d.cascaTint ?? '#ffffff',
    corSimbolo2d: d.cor,
    simbolo2d: d.simbolo ?? 'copa_irregular',
    ifcTipo: 'IfcGeographicElement',
  };
}

/** Terceiro grupo: as árvores mais usadas em projeto, a araucária e o coqueiro. */
export const ESPECIES_GRUPO_C: readonly EspecieVegetacao[] = [
  especie({ id: 'araucaria', cientifico: 'Araucaria angustifolia', h: 18, min: 8, max: 35, copa: 13, tronco: 0.7, folha: 'araucaria_copa', casca: 'araucaria_cinza', subsup: 0.2, rug: 0.8, corte: 0.34, vento: 0.45, cor: '#2f5d3a', simbolo: 'araucaria' }),
  especie({ id: 'flamboyant', cientifico: 'Delonix regia', h: 9, min: 4, max: 15, copa: 12, tronco: 0.55, folha: 'flamboyant', flor: 'flamboyant', casca: 'liso', cor: '#d5481f' }),
  especie({ id: 'sibipiruna', cientifico: 'Cenostigma pluviosum', h: 11, min: 5, max: 18, copa: 10, tronco: 0.5, folha: 'sibipiruna', flor: 'sibipiruna', casca: 'rugoso', cor: '#7f9a2e' }),
  especie({ id: 'jacaranda_mimoso', cientifico: 'Jacaranda mimosifolia', h: 10, min: 5, max: 15, copa: 8.5, tronco: 0.42, folha: 'jacaranda', flor: 'jacaranda', casca: 'rugoso', cascaTint: '#f4ece0', cor: '#8272c4' }),
  especie({ id: 'carvalho', cientifico: 'Quercus robur', h: 15, min: 6, max: 30, copa: 25, tronco: 1.5, folha: 'carvalho_copa', casca: 'rugoso', subsup: 0.36, rug: 0.86, vento: 0.6, cor: '#4c7a2c' }),
  especie({ id: 'eucalipto', cientifico: 'Eucalyptus globulus', h: 20, min: 8, max: 40, copa: 7, tronco: 0.48, folha: 'eucalipto', casca: 'eucalipto', vento: 0.95, cor: '#6f9478' }),
  especie({ id: 'mangueira', cientifico: 'Mangifera indica', h: 11, min: 4, max: 22, copa: 11, tronco: 0.7, folha: 'mangueira', casca: 'rugoso', capitel: 'manga_casca', subsup: 0.28, rug: 0.78, vento: 0.6, cascaTint: '#d8cfc4', cor: '#2f6428' }),
  especie({ id: 'salgueiro_chorao', cientifico: 'Salix babylonica', h: 9, min: 4, max: 18, copa: 9, tronco: 0.55, folha: 'chorao', casca: 'rugoso', vento: 1.15, cor: '#7f9c3c', simbolo: 'pendente' }),
  especie({ id: 'oliveira', cientifico: 'Olea europaea', h: 5, min: 2, max: 10, copa: 4.8, tronco: 0.46, folha: 'oliveira', casca: 'oliveira', subsup: 0.05, rug: 0.85, vento: 0.7, cor: '#7f9078' }),
  especie({ id: 'manaca_da_serra', cientifico: 'Pleroma mutabile', h: 6, min: 2.5, max: 10, copa: 4.2, tronco: 0.2, folha: 'manaca', flor: 'manaca', casca: 'liso', cascaTint: '#d9cbbb', subsup: 0.35, rug: 0.75, cor: '#b455a8' }),
  especie({ id: 'reseda', cientifico: 'Lagerstroemia indica', h: 4.5, min: 2, max: 8, copa: 3.6, tronco: 0.2, folha: 'reseda', flor: 'reseda', casca: 'mosqueado', subsup: 0.35, rug: 0.75, cor: '#d0468c' }),
  especie({ id: 'jasmim_manga', cientifico: 'Plumeria rubra', h: 4.5, min: 2, max: 8, copa: 4.4, tronco: 0.3, folha: 'jasmim_manga', flor: 'jasmim_manga', casca: 'liso', rug: 0.34, vento: 0.5, cor: '#e8b93c' }),
  especie({ id: 'pitangueira', cientifico: 'Eugenia uniflora', h: 4, min: 1.5, max: 8, copa: 3.6, tronco: 0.18, folha: 'pitangueira', flor: 'pitanga', casca: 'mosqueado', rug: 0.28, cor: '#4d7f2a' }),
  especie({ id: 'pau_brasil', cientifico: 'Paubrasilia echinata', h: 6, min: 2.5, max: 15, copa: 4.5, tronco: 0.22, folha: 'pau_brasil', flor: 'pau_brasil', casca: 'espinhos', rug: 0.36, cor: '#35702f' }),
  especie({ id: 'cipreste_colunar', cientifico: 'Cupressus sempervirens', h: 9, min: 3, max: 20, copa: 1.7, tronco: 0.26, folha: 'cipreste', casca: 'rugoso', subsup: 0.35, rug: 0.6, vento: 0.55, cor: '#2e5034', simbolo: 'coluna' }),
  especie({ id: 'pinheiro_conico', cientifico: 'Picea abies', h: 10, min: 3, max: 30, copa: 5, tronco: 0.36, folha: 'pinheiro', casca: 'araucaria', cascaTint: '#f6e6da', subsup: 0.4, rug: 0.5, vento: 0.6, cor: '#3a6646', simbolo: 'conifera' }),
  especie({ id: 'bordo_vermelho', cientifico: 'Acer palmatum', h: 5.5, min: 2, max: 10, copa: 5.5, tronco: 0.26, folha: 'bordo', casca: 'liso', cascaTint: '#c9bcae', subsup: 0.2, vento: 0.9, cor: '#b0302a' }),
  especie({ id: 'coqueiro', cientifico: 'Cocos nucifera', grupo: 'palmeiras', h: 11, min: 4, max: 25, copa: 8, tronco: 0.34, folha: 'coqueiro', casca: 'coqueiro', capitel: 'coco_verde', rug: 0.34, vento: 1.0, cor: '#5c8a2e', simbolo: 'palmeira' }),
];

/** Ids das espécies deste grupo, para as listas de escolha. */
export const ESPECIES_NOVAS: readonly string[] = ESPECIES_GRUPO_C.map((e) => e.id);
