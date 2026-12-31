import { FAMILIA_FORMATO, FAMILIA_VERSAO, type Familia, type Peca, type Usinagem } from '../tipos.ts';
import type { Corpo } from '../tiposCorpo.ts';
import { conectoresDe } from './conectores.ts';
import { chapa, comprimento, derivado, FITA_PVC } from './geralApoio.ts';
import { emPe, FERRAGENS, lateral, METAL } from './marcenariaKit.ts';
import { enumerado } from './novosApoio.ts';

/*
 * Prateleira de MDF 25 mm com o suporte que a segura de verdade: pinos de aço escondidos na borda da parede, mão francesa de
 * barra chata ou quadro de sarrafos. `zFixacao` é a cota da face de baixo da chapa; tudo o que é suporte visível fica abaixo dela.
 *
 * Vão entre apoios ≤ 700 mm para 25 mm de MDF: practicaldiy.com. Pino a cada 600 mm no máximo, 100 mm das pontas, com até 150 mm
 * dentro da chapa, e as medidas da mão francesa e do sarrafo são prática de marcenaria, estimativa: conferir com o fabricante a carga
 * por pino em prateleira funda.
 */

const INVISIVEL = 'tipoSup == 1';
const MAO = 'tipoSup == 2';
const SARRAFO = 'tipoSup == 3';
/** Eixo do suporte `i` (de 1 a `nSup`) ao longo da largura. */
const xSup = (i: string | number): string => `recuo + (${i} - 1) * (L - 2 * recuo) / (nSup - 1)`;
const X_SUP = xSup('i');

/** Mão francesa em L: barra chata dobrada, com a perna na parede e o braço sob a prateleira. */
const MAO_FRANCESA: Peca = {
  id: 'maoFrancesa', nome: 'Mão francesa de barra chata', papel: 'generica', eixo: 'x', origem: [`${X_SUP} - 15`, 'P - braco', 'zPrat - perna'], tamanho: ['braco', 'perna'], espessura: '30',
  contorno: {
    tipo: 'poligono',
    pontos: [['braco - barra', '0'], ['braco', '0'], ['braco', 'perna'], ['0', 'perna'], ['0', 'perna - barra'], ['braco - barra', 'perna - barra']],
  },
  material: METAL, veio: 'livre', grupo: FERRAGENS, repetir: 'nSup', quando: MAO,
};

/**
 * Furos da borda da parede, no meio da espessura: 12 mm para o pino (5 mm mais fundo que ele) e um rebaixo de 20 × 3 mm para a
 * chapinha ficar rente. Até 5 pinos (`nSup` na largura máxima de 2400 mm).
 */
const FUROS: Usinagem[] = [1, 2, 3, 4, 5].flatMap((k): Usinagem[] => {
  const base = { tipo: 'furo' as const, face: 'n' as const, posicao: [xSup(k), 'esp / 2'] as [string, string], quando: `${INVISIVEL} && nSup >= ${k}` };
  return [{ id: `furoPino${k}`, ...base, diametro: '12', profundidade: 'pino + 5' }, { id: `rebaixo${k}`, ...base, diametro: '20', profundidade: '3' }];
});

/** Pino e chapinha dentro da prateleira: só aparecem com a chapa transparente ou escondida (na lista entra o furo da borda). */
const PINOS: Corpo[] = [
  {
    id: 'pinoAco', nome: 'Pino de aço 12 mm', papel: 'generico', forma: { tipo: 'extrusao', perfil: { tipo: 'circulo', diametro: '12', segmentos: '16' }, comprimento: 'pino - 3' },
    quadro: { origem: [X_SUP, 'P - 3', 'zPrat + esp / 2'], rotacao: ['90', '0', '0'] }, material: METAL, repetir: 'nSup', quando: INVISIVEL, grupo: FERRAGENS,
  },
  {
    id: 'chapinha', nome: 'Chapinha redonda do pino', papel: 'generico', forma: { tipo: 'extrusao', perfil: { tipo: 'circulo', diametro: '20', segmentos: '24' }, comprimento: '3' },
    quadro: { origem: [X_SUP, 'P', 'zPrat + esp / 2'], rotacao: ['90', '0', '0'] }, material: METAL, repetir: 'nSup', quando: INVISIVEL, grupo: FERRAGENS,
  },
];

export const FAMILIA_PRATELEIRA: Familia = {
  formato: FAMILIA_FORMATO,
  versao: FAMILIA_VERSAO,
  id: 'fam_prateleira',
  nome: 'Prateleira suspensa',
  categoria: 'marcenaria',
  descricao: 'Prateleira de chapa fixada na parede a uma cota escolhida, com suporte invisível de pino, mão francesa ou sarrafo, disponível em três larguras.',
  unidade: 'mm',
  hospedagem: 'parede',
  origem: 'canto',
  parametros: [
    comprimento('L', 'Largura', 800, 250, 2400),
    comprimento('A', 'Altura máxima de fixação', 2400, 250, 3000),
    comprimento('P', 'Profundidade', 250, 150, 750),
    comprimento('zFixacao', 'Cota da fixação', 1200, 300, 2400),
    enumerado('suporte', 'Suporte', 'invisivel', [['invisivel', 'Invisível (pino na parede)'], ['mao_francesa', 'Mão francesa'], ['sarrafo', 'Sarrafo na parede']]),
    chapa('prateleiraChapa', 'Chapa da prateleira', 'mdf25', ['mdf25']),
    derivado('esp', 'Espessura da prateleira', 'prateleiraChapa.esp'),
    derivado('zPrat', 'Cota da prateleira', 'clamp(zFixacao, 0, A)'),
    derivado('tipoSup', 'Suporte (1 pino, 2 mão francesa, 3 sarrafo)', 'suporte == "invisivel" ? 1 : (suporte == "mao_francesa" ? 2 : 3)'),
    derivado('recuo', 'Distância do suporte até a ponta', 'min(100, floor(L / 4))'),
    derivado('nSup', 'Número de pinos ou mãos francesas', 'max(2, ceil((L - 2 * recuo) / 600) + 1)'),
    derivado('pino', 'Comprimento do pino dentro da chapa', 'min(150, P - 50)'),
    derivado('braco', 'Braço da mão francesa', 'floor(P * 0.8)'),
    derivado('perna', 'Perna da mão francesa', 'min(200, floor(P * 0.6))'),
    derivado('barra', 'Espessura da barra chata', 'P > 400 ? 8 : 5'),
    derivado('nSar', 'Número de sarrafos laterais', 'max(2, ceil((L - esp) / 700) + 1)'),
    derivado('pSar', 'Comprimento do sarrafo lateral', 'P - esp - 30'),
  ],
  planos: [],
  pecas: [
    {
      id: 'prateleira', nome: 'Prateleira', papel: 'prateleira', eixo: 'z', origem: ['0', '0', 'zPrat'], tamanho: ['L', 'P'], espessura: 'esp', material: 'prateleiraChapa',
      fita: { s: FITA_PVC, l: FITA_PVC, o: FITA_PVC }, veio: 'a',
      usinagens: FUROS,
    },
    MAO_FRANCESA,
    emPe('sarrafo', 'Sarrafo da parede', 'travessa', '0', 'P - esp', 'zPrat - 50', 'L', '50', { material: 'prateleiraChapa', fita: { s: FITA_PVC, l: FITA_PVC, o: FITA_PVC }, quando: SARRAFO }),
    lateral('sarrafoLat', 'Sarrafo lateral', '(i - 1) * (L - esp) / (nSar - 1)', '30', 'zPrat - 50', 'pSar', '50', {
      papel: 'travessa', material: 'prateleiraChapa', veio: 'a', fita: { s: FITA_PVC, o: FITA_PVC }, repetir: 'nSar', quando: SARRAFO,
      contorno: { tipo: 'poligono', pontos: [['30', '0'], ['pSar', '0'], ['pSar', '50'], ['0', '50'], ['0', '30']] },
    }),
  ],
  corpos: PINOS,
  aninhados: [],
  ferragens: [
    { id: 'pino', nome: 'Pino de aço 12 mm com chapinha (suporte invisível)', quantidade: 'nSup', quando: INVISIVEL },
    { id: 'cavilha', nome: 'Cavilha 8 × 30', quantidade: 'nSar * 2', quando: SARRAFO },
  ],
  conectores: conectoresDe('painel'),
  tipos: [
    { id: 'prat600', nome: 'Prateleira 600', valores: { L: 600 } },
    { id: 'prat800', nome: 'Prateleira 800', valores: { L: 800 } },
    { id: 'prat1000', nome: 'Prateleira 1000', valores: { L: 1000 } },
  ],
  tipoPadrao: 'prat800',
};
