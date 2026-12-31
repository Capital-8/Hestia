import type { Familia } from '../tipos.ts';
import { bloco, chapa, chapaZ, comprimento, derivado, FITA_PVC, inteiro, nova, placaX } from './novosApoio.ts';

/* Closet aberto montado como na marcenaria. Medidas em mm; montagem PROPOSTA do Hestia, a validar com o marceneiro. */

const F = { fita: { n: FITA_PVC }, veio: 'b' as const };
const CORPO = chapa('corpo', 'Chapa do corpo', 'mdf18', ['mdf15', 'mdf18', 'mdf25']);
const ESP = derivado('esp', 'Espessura do corpo', 'corpo.esp');

export const FAMILIA_CLOSET_ABERTO: Familia = nova({
  id: 'fam_closet_aberto',
  nome: 'Closet aberto',
  categoria: 'marcenaria',
  descricao: 'Closet aberto sem portas: vãos alternados com cabideiro e com prateleiras, laterais, divisórias, base e topo em chapa. Sem fundo, para encostar na parede.',
  parametros: [
    comprimento('L', 'Largura', 2400, 900, 3600),
    comprimento('A', 'Altura', 2400, 2000, 2700),
    comprimento('P', 'Profundidade', 550, 400, 650),
    inteiro('vaos', 'Número de vãos', 4, 2, 4),
    inteiro('prat', 'Prateleiras por vão de prateleiras', 4, 1, 6),
    comprimento('hCab', 'Altura do cabideiro', 1800, 1000, 2100),
    CORPO,
    ESP,
    derivado('wv', 'Largura de cada vão', '(L - (vaos + 1) * esp) / vaos'),
    derivado('zCab', 'Cota do cabideiro', 'min(hCab, A - esp - 100)'),
    derivado('nRod', 'Vãos com cabideiro', 'ceil(vaos / 2)'),
    derivado('nPv', 'Vãos com prateleiras', 'floor(vaos / 2)'),
    derivado('vaoPrat', 'Altura útil das prateleiras', 'A - 2 * esp - prat * esp'),
  ],
  pecas: [
    placaX('latE', 'Lateral esquerda', 'lateral', '0', '0', '0', 'P', 'A', 'esp', 'corpo', F),
    placaX('latD', 'Lateral direita', 'lateral', 'L - esp', '0', '0', 'P', 'A', 'esp', 'corpo', F),
    placaX('divisoria', 'Divisória', 'divisoria', 'esp + i * wv + (i - 1) * esp', '0', 'esp', 'P', 'A - 2 * esp', 'esp', 'corpo', { ...F, repetir: 'vaos - 1' }),
    chapaZ('base', 'Base', 'base', 'esp', '0', '0', 'L - 2 * esp', 'P', 'esp', 'corpo', F),
    chapaZ('topo', 'Topo', 'topo', 'esp', '0', 'A - esp', 'L - 2 * esp', 'P', 'esp', 'corpo', F),
    bloco('cabideiro', 'Cabideiro', 'esp + 2 * (i - 1) * (wv + esp)', 'P / 2 - 15', 'zCab', 'wv', '30', '30', 'mat_metal', { repetir: 'nRod' }),
    chapaZ('prateleira', 'Prateleira', 'prateleira', 'esp + (2 * floor((i - 1) / prat) + 1) * (wv + esp)', '0',
      'esp + (i - floor((i - 1) / prat) * prat) * vaoPrat / (prat + 1) + (i - floor((i - 1) / prat) * prat - 1) * esp', 'wv', 'P', 'esp', 'corpo', { ...F, repetir: 'nPv * prat' }),
  ],
  ferragens: [
    { id: 'cavilha', nome: 'Cavilha 8 × 30', quantidade: '24' },
    { id: 'minifix', nome: 'Parafuso minifix', quantidade: '16' },
    { id: 'pino', nome: 'Pino de prateleira', quantidade: 'nPv * prat * 4' },
  ],
  tipos: [
    { id: 'closet240', nome: 'Closet 2,40 m (4 vãos)', valores: { L: 2400, vaos: 4 } },
    { id: 'closet180', nome: 'Closet 1,80 m (3 vãos)', valores: { L: 1800, vaos: 3 } },
    { id: 'closet120', nome: 'Closet 1,20 m (2 vãos)', valores: { L: 1200, vaos: 2, prat: 3 } },
  ],
  tipoPadrao: 'closet240',
});
