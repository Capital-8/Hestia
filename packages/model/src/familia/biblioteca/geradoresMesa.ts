import type { Familia, Parametro, Peca } from '../tipos.ts';
import type { Perfil } from '../tiposCorpo.ts';
import { bloco, contornoElipse, contornoOval, nova } from './novosApoio.ts';
import { cilindro, pernaConica } from './geradoresFormas.ts';
import { acabamento, alca, OPCOES_ESTRUTURA, calc, comVeio, MADEIRA, medida, opcao, veio } from './geradoresApoio.ts';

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
    acabamento('acab', 'Acabamento do tampo', MADEIRA),
    opcao('acabPes', 'Material das pernas', MADEIRA, OPCOES_ESTRUTURA),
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
    calc('raioTampo', 'Raio do tampo', 'borda == "arredondada" ? max(raioQuina, 1) : 1'),
  ];
}

function pecas(): Peca[] {
  const borda = { tipo: 'retangulo' as const, raioCanto: 'raioTampo' };
  const E = 'acabPes';
  return [
    bloco('tampoRet', 'Tampo retangular', '0', '0', 'hB', 'L', 'P', 'espT', 'acab', {
      papel: 'tampo', quando: 'formato == "retangular" && borda != "chanfrada"', contorno: borda, veio: 'a',
    }),
    bloco('tampoRed', 'Tampo redondo', '0', '0', 'hB', 'L', 'P', 'espT', 'acab', {
      papel: 'tampo', quando: 'formato == "redondo" && borda != "chanfrada"', contorno: contornoElipse('L', 'P'), veio: 'a',
    }),
    bloco('tampoOval', 'Tampo oval', '0', '0', 'hB', 'L', 'P', 'espT', 'acab', {
      papel: 'tampo', quando: 'formato == "oval" && borda != "chanfrada"', contorno: contornoOval('L', 'P'), veio: 'a',
    }),
    bloco('pe1', 'Pé frontal esquerdo', 'lx1', 'ly1', '0', 'eP', 'eP', 'hB', E, { quando: 'pernas == "retas" && posicao != "central"' }),
    bloco('pe2', 'Pé frontal direito', 'lx2', 'ly1', '0', 'eP', 'eP', 'hB', E, { quando: 'pernas == "retas" && posicao != "central"' }),
    bloco('pe3', 'Pé traseiro esquerdo', 'lx1', 'ly2', '0', 'eP', 'eP', 'hB', E, { quando: 'pernas == "retas" && posicao != "central"' }),
    bloco('pe4', 'Pé traseiro direito', 'lx2', 'ly2', '0', 'eP', 'eP', 'hB', E, { quando: 'pernas == "retas" && posicao != "central"' }),
    bloco('travessa', 'Travessa de apoio', 'lx1 + eP', 'ly1 + eP', 'hB - 80', 'lx2 - lx1 - eP', '60', '60', E, { quando: 'pernas == "retas" && posicao != "central" && formato == "retangular"' }),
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
  const tubos = pernas.map(([id, nome, x, y]) => pernaConica(id.replace('pernaT', 'pernaM'), nome.replace('torneado', 'de metal'), x, y, '0', 'eP', '32', 'hB', 'acabPes', {
    quando: 'pernas == "metal" && posicao != "central"',
  }));
  const chanfro = '14';
  const ponteiras = [['1', 'lx1', 'ly1'], ['2', 'lx2', 'ly1'], ['3', 'lx1', 'ly2'], ['4', 'lx2', 'ly2']].map(([n, x, y]) =>
    cilindro(`ponteira${n}`, `Ponteira da perna ${n}`, `${x} + eP / 2`, `${y} + eP / 2`, '0', 'eP * 0.92', '8', '3', 'acabPes', { quando: 'pernas == "retas" && posicao != "central"' }));
  return [
    ...ponteiras,
    {
      id: 'saiaTampo', nome: 'Saia do tampo retangular', papel: 'corpo' as const,
      forma: { tipo: 'extrusao' as const, perfil: { tipo: 'retangulo' as const, largura: 'L - 2 * ix - 40', altura: 'P - 2 * iy - 40', raioCanto: '6' }, comprimento: '70', arredondarArestas: '3' },
      quadro: { origem: ['L / 2', 'P / 2', 'hB - 70'] as [string, string, string] },
      material: 'acabPes', quando: 'formato == "retangular" && pernas != "metal" && posicao != "central"',
    },
    // Tampo de borda chanfrada: o mesmo tampo, como corpo com o chanfro nas arestas.
    {
      id: 'tampoChanfrado', nome: 'Tampo chanfrado', papel: 'corpo' as const,
      forma: { tipo: 'extrusao' as const, perfil: { tipo: 'retangulo' as const, largura: 'L', altura: 'P', raioCanto: '1' }, comprimento: 'espT', chanfrarArestas: chanfro },
      quadro: { origem: ['L / 2', 'P / 2', 'hB'] as [string, string, string] },
      material: 'acab', quando: 'formato == "retangular" && borda == "chanfrada"',
    },
    {
      id: 'tampoChanfradoRedondo', nome: 'Tampo redondo chanfrado', papel: 'corpo' as const,
      forma: { tipo: 'extrusao' as const, perfil: { tipo: 'circulo' as const, diametro: 'min(L, P)', segmentos: '48' }, comprimento: 'espT', chanfrarArestas: chanfro },
      quadro: { origem: ['L / 2', 'P / 2', 'hB'] as [string, string, string] },
      material: 'acab', quando: 'formato == "redondo" && borda == "chanfrada"',
    },
    {
      id: 'tampoChanfradoOval', nome: 'Tampo oval chanfrado', papel: 'corpo' as const,
      forma: { tipo: 'extrusao' as const, perfil: { tipo: 'poligono' as const, pontos: (contornoOval('L', 'P') as { pontos: Array<[string, string]> }).pontos }, comprimento: 'espT', chanfrarArestas: chanfro },
      quadro: { origem: ['0', '0', 'hB'] as [string, string, string] },
      material: 'acab', quando: 'formato == "oval" && borda == "chanfrada"',
    },
    // Base central (mesa de coluna): disco de apoio e coluna redonda.
    cilindro('baseCentralDisco', 'Base central', 'L / 2', 'P / 2', '0', 'min(500, min(L, P) * 0.45)', '35', '10', 'acabPes', { quando: 'posicao == "central"' }),
    cilindro('colunaCentralCorpo', 'Coluna central', 'L / 2', 'P / 2', '30', 'min(180, min(L, P) * 0.18)', 'hB - 30', '6', 'acabPes', { quando: 'posicao == "central"' }),
    cilindro('colunaCentralTopo', 'Apoio sob o tampo', 'L / 2', 'P / 2', 'hB - 40', 'min(420, min(L, P) * 0.4)', '40', '8', 'acabPes', { quando: 'posicao == "central"' }),
    ...tubos,
    ...pernas.map(([id, nome, x, y]) => ({
      id, nome, papel: 'corpo' as const,
      forma: { tipo: 'revolucao' as const, perfil, angulo: '360', segmentos: '24' },
      quadro: { origem: [x, y, '0'] as [string, string, string] },
      material: 'acabPes',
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
