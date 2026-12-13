import type { Familia, Parametro, Peca } from '../tipos.ts';
import type { Perfil } from '../tiposCorpo.ts';
import { bloco, contornoElipse, contornoOval, nova } from './novosApoio.ts';
import { acabamento, alca, calc, comVeio, medida, opcao, veio } from './geradoresApoio.ts';

/*
 * Gerador de MESA (0.2.9): tampo retangular/redondo/oval, borda reta/arredondada/chanfrada, pernas retas/torneadas/metal
 * e posição das pernas (canto, recuada, central). A mesa redonda/oval usa o contorno poligonal já existente; as pernas
 * torneadas são revoluções. As alças ajustam o raio das quinas.
 */

const FORMATOS: ReadonlyArray<readonly [string, string]> = [['retangular', 'Retangular'], ['redondo', 'Redondo'], ['oval', 'Oval']];
const BORDAS: ReadonlyArray<readonly [string, string]> = [['reta', 'Reta'], ['arredondada', 'Arredondada'], ['chanfrada', 'Chanfrada']];
const PERNAS: ReadonlyArray<readonly [string, string]> = [['retas', 'Retas'], ['torneadas', 'Torneadas'], ['metal', 'Metal']];
const POSICOES: ReadonlyArray<readonly [string, string]> = [['canto', 'Nos cantos'], ['recuada', 'Recuadas'], ['central', 'Central']];

function parametros(): Parametro[] {
  return [
    medida('L', 'Largura', 1600, 600, 3000),
    medida('A', 'Altura', 750, 400, 1100),
    medida('P', 'Profundidade', 900, 600, 1600),
    opcao('formato', 'Formato do tampo', 'retangular', FORMATOS),
    opcao('borda', 'Borda', 'arredondada', BORDAS),
    opcao('pernas', 'Pernas', 'retas', PERNAS),
    opcao('posicao', 'Posição das pernas', 'canto', POSICOES),
    acabamento(),
    veio(),
    medida('raioQuina', 'Raio das quinas', 45, 0, 150, 5),
    calc('espT', 'Espessura do tampo', 'formato == "retangular" ? 30 : 25'),
    calc('hB', 'Altura da base', 'A - espT'),
    calc('eP', 'Espessura da perna', 'pernas == "metal" ? 40 : 60'),
    calc('ix', 'Recuo X', 'posicao == "recuada" ? min(220, L * 0.12) : 50'),
    calc('iy', 'Recuo Y', 'posicao == "recuada" ? min(180, P * 0.12) : 50'),
    calc('lx1', 'Pé esquerdo X', 'formato == "retangular" ? ix : L / 2 - L * 0.28'),
    calc('lx2', 'Pé direito X', 'formato == "retangular" ? L - ix - eP : L / 2 + L * 0.28 - eP'),
    calc('ly1', 'Pé frontal Y', 'formato == "retangular" ? iy : P / 2 - P * 0.28'),
    calc('ly2', 'Pé traseiro Y', 'formato == "retangular" ? P - iy - eP : P / 2 + P * 0.28 - eP'),
    calc('raioTampo', 'Raio do tampo', 'borda == "arredondada" ? raioQuina : (borda == "chanfrada" ? 18 : 0)'),
  ];
}

function pecas(): Peca[] {
  const borda = { tipo: 'retangulo' as const, raioCanto: 'raioTampo' };
  return [
    bloco('tampoRet', 'Tampo retangular', '0', '0', 'hB', 'L', 'P', 'espT', 'acab', {
      papel: 'tampo', quando: 'formato == "retangular"', contorno: borda, veio: 'a',
    }),
    bloco('tampoRed', 'Tampo redondo', '0', '0', 'hB', 'L', 'P', 'espT', 'acab', {
      papel: 'tampo', quando: 'formato == "redondo"', contorno: contornoElipse('L', 'P'), veio: 'a',
    }),
    bloco('tampoOval', 'Tampo oval', '0', '0', 'hB', 'L', 'P', 'espT', 'acab', {
      papel: 'tampo', quando: 'formato == "oval"', contorno: contornoOval('L', 'P'), veio: 'a',
    }),
    bloco('pe1', 'Pé frontal esquerdo', 'lx1', 'ly1', '0', 'eP', 'eP', 'hB', 'acab', { quando: 'pernas != "torneadas" && posicao != "central"' }),
    bloco('pe2', 'Pé frontal direito', 'lx2', 'ly1', '0', 'eP', 'eP', 'hB', 'acab', { quando: 'pernas != "torneadas" && posicao != "central"' }),
    bloco('pe3', 'Pé traseiro esquerdo', 'lx1', 'ly2', '0', 'eP', 'eP', 'hB', 'acab', { quando: 'pernas != "torneadas" && posicao != "central"' }),
    bloco('pe4', 'Pé traseiro direito', 'lx2', 'ly2', '0', 'eP', 'eP', 'hB', 'acab', { quando: 'pernas != "torneadas" && posicao != "central"' }),
    bloco('baseCentral', 'Sapata central', 'L / 2 - 180', 'P / 2 - 180', '0', '360', '360', '40', 'acab', { quando: 'posicao == "central"' }),
    bloco('colunaCentral', 'Coluna central', 'L / 2 - 80', 'P / 2 - 80', '40', '160', '160', 'hB - 40', 'acab', { quando: 'posicao == "central"', contorno: { tipo: 'retangulo', raioCanto: '40' } }),
    bloco('travessa', 'Travessa de apoio', 'lx1 + eP', 'ly1 + eP', 'hB - 80', 'lx2 - lx1 - eP', '60', '60', 'acab', { quando: 'pernas == "retas" && posicao != "central"' }),
  ];
}

function corpos(): Familia['corpos'] {
  const perfil: Perfil = {
    tipo: 'poligono',
    pontos: [['1', '0'], ['40', '0'], ['40', '80'], ['26', '140'], ['40', '200'], ['40', 'hB - 40'], ['30', 'hB - 20'], ['34', 'hB'], ['1', 'hB']],
  };
  const pernas = [
    ['pernaT1', 'Pé torneado frontal esquerdo', 'lx1 + eP / 2', 'ly1 + eP / 2'],
    ['pernaT2', 'Pé torneado frontal direito', 'lx2 + eP / 2', 'ly1 + eP / 2'],
    ['pernaT3', 'Pé torneado traseiro esquerdo', 'lx1 + eP / 2', 'ly2 + eP / 2'],
    ['pernaT4', 'Pé torneado traseiro direito', 'lx2 + eP / 2', 'ly2 + eP / 2'],
  ] as const;
  return [
    {
      id: 'saiaTampo', nome: 'Saia do tampo retangular', papel: 'corpo' as const,
      forma: { tipo: 'extrusao' as const, perfil: { tipo: 'retangulo' as const, largura: 'L - 80', altura: 'P - 80', raioCanto: 'min(40, max(4, raioTampo))' }, comprimento: '30', arredondarArestas: '4' },
      quadro: { origem: ['L / 2', 'P / 2', 'hB - 30'] as [string, string, string] },
      material: 'acab', quando: 'formato == "retangular"',
    },
    {
      id: 'saiaTampoRedondo', nome: 'Saia do tampo redondo', papel: 'corpo' as const,
      forma: { tipo: 'extrusao' as const, perfil: { tipo: 'circulo' as const, diametro: 'min(L, P) - 80', segmentos: '32' }, comprimento: '30', arredondarArestas: '4' },
      quadro: { origem: ['L / 2', 'P / 2', 'hB - 30'] as [string, string, string] },
      material: 'acab', quando: 'formato == "redondo"',
    },
    {
      id: 'saiaTampoOval', nome: 'Saia do tampo oval', papel: 'corpo' as const,
      forma: { tipo: 'extrusao' as const, perfil: { tipo: 'circulo' as const, diametro: 'min(L, P) - 80', segmentos: '32' }, comprimento: '30', arredondarArestas: '4' },
      quadro: { origem: ['L / 2', 'P / 2', 'hB - 30'] as [string, string, string] },
      material: 'acab', quando: 'formato == "oval"',
    },
    ...pernas.map(([id, nome, x, y]) => ({
      id, nome, papel: 'corpo' as const,
      forma: { tipo: 'revolucao' as const, perfil, angulo: '360', segmentos: '24' },
      quadro: { origem: [x, y, '0'] as [string, string, string] },
      material: 'acab',
      quando: 'pernas == "torneadas" && posicao != "central"',
    })),
  ];
}

export const FAMILIA_GERADOR_MESA: Familia = nova({
  id: 'fam_gerador_mesa',
  nome: 'Mesa (gerador)',
  categoria: 'mobiliario',
  descricao: 'Mesa paramétrica de jantar, apoio ou escritório: tampo retangular, redondo ou oval, borda reta/arredondada/chanfrada, pernas retas/torneadas/metal nos cantos, recuadas ou central. As opções refazem a mesa; a alça ajusta o raio das quinas.',
  parametros: parametros(),
  pecas: pecas().map((p) => comVeio(p)),
  corpos: corpos(),
  alcas: [alca('alcaQuinaMesa', 'raioQuina', ['L', '0', 'hB + espT'], 'x', 1000, { sentido: -1, passo: 5, quando: 'borda == "arredondada"' })],
  ferragens: [{ id: 'cavilha', nome: 'Cavilha 8 × 30', quantidade: '8' }, { id: 'minifix', nome: 'Parafuso minifix', quantidade: '4' }],
  tipos: [
    { id: 'mesa_jantar', nome: 'Jantar retangular 1,60 × 0,90', valores: { L: 1600, P: 900, A: 750 } },
    { id: 'mesa6', nome: 'Jantar 6 lugares 2,00 × 1,00', valores: { L: 2000, P: 1000 } },
    { id: 'mesa_redonda', nome: 'Redonda Ø 1,20', valores: { L: 1200, P: 1200, formato: 'redondo' } },
    { id: 'mesa_oval', nome: 'Oval 1,80 × 1,00', valores: { L: 1800, P: 1000, formato: 'oval' } },
    { id: 'mesa_torneada', nome: 'Mesa de pernas torneadas', valores: { L: 1600, P: 900, pernas: 'torneadas' } },
    { id: 'mesa_central', nome: 'Mesa de coluna central', valores: { L: 1200, P: 1200, formato: 'redondo', posicao: 'central' } },
    { id: 'mesa_metal', nome: 'Mesa de pernas de metal', valores: { L: 1400, P: 800, pernas: 'metal', borda: 'reta' } },
  ],
  tipoPadrao: 'mesa_jantar',
});

export const GERADORES_MESA: Familia[] = [FAMILIA_GERADOR_MESA];
