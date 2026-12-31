import type { Familia } from '../tipos.ts';
import { acabamentoEletro, comForma, GRAFITE, PRETO } from './eletroFormas.ts';
import { corposSecadora, simbolosSecadora } from './eletroLavanderia.ts';
import { bloco, comprimento, enumerado, nova, placaY } from './novosApoio.ts';

/*
 * Secadora de roupas de carga frontal, de piso ou presa na parede. L × P × A dos tipos vêm de fichas de modelos vendidos no Brasil.
 * Seca por exaustão, como os modelos de piso consultados: o ar úmido sai por um bocal atrás, ligado a um duto flexível. ESTIMATIVA: o
 * diâmetro do bocal (100 mm) e a forma da porta de cada tipo. Na parede, a altura de instalação é a cota do componente. Medidas em mm.
 */

export const FAMILIA_SECADORA: Familia = comForma(nova({
  id: 'fam_secadora',
  nome: 'Secadora de roupas',
  categoria: 'equipamento',
  ifc: { classe: 'IFCELECTRICAPPLIANCE' },
  descricao: 'Secadora de roupas de carga frontal, de piso ou suspensa na parede: porta redonda de vidro ou cega, painel digital, filtro de fiapos na boca, grade de ar no rodapé e saída de ar quente atrás para duto (exaustão). Nominal 0,60 × 0,655 × 0,85 m.',
  parametros: [
    comprimento('L', 'Largura', 600, 550, 700),
    comprimento('A', 'Altura', 850, 650, 900),
    comprimento('P', 'Profundidade', 655, 500, 750, 5),
    acabamentoEletro(),
    enumerado('porta', 'Porta', 'vidro', [['vidro', 'Vidro fumê'], ['cega', 'Cega']]),
    enumerado('montagem', 'Montagem', 'piso', [['piso', 'No piso, com pés'], ['parede', 'Suspensa na parede']]),
  ],
  pecas: [
    bloco('corpo', 'Corpo', '0', '40', '0', 'L', 'P - 40', 'A', 'mat_eletro'),
    placaY('painel', 'Painel de comandos', 'painel', '0', '20', 'A - 136', 'L', '136', '20', PRETO),
    placaY('frente', 'Frente', 'painel', '0', '20', '0', 'L', 'A - 136', '20', 'mat_eletro'),
    placaY('portaFrente', 'Porta', 'porta', 'L * 0.1', '0', '(A - 136) * 0.18', 'L * 0.8', '(A - 136) * 0.72', '20', GRAFITE),
  ],
  ferragens: [{ id: 'pe', nome: 'Pé regulável', quantidade: 'montagem == "piso" ? 4 : 0' }],
  tipos: [
    { id: 'piso12', nome: 'Secadora de piso 12 kg (600 × 655 × 850)', valores: { L: 600, P: 655, A: 850, porta: 'vidro', montagem: 'piso' } },
    { id: 'piso11', nome: 'Secadora de piso 11 kg (595 × 555 × 840)', valores: { L: 595, P: 555, A: 840, porta: 'vidro', montagem: 'piso' } },
    { id: 'piso10', nome: 'Secadora de piso 10 kg, porta cega (628 × 600 × 824)', valores: { L: 628, P: 600, A: 824, porta: 'cega', montagem: 'piso' } },
    { id: 'parede11', nome: 'Secadora compacta de parede 11 kg (600 × 565 × 680)', valores: { L: 600, P: 565, A: 680, porta: 'cega', montagem: 'parede' } },
  ],
  tipoPadrao: 'piso12',
}), corposSecadora(), simbolosSecadora());

export const SECADORAS: Familia[] = [FAMILIA_SECADORA];
