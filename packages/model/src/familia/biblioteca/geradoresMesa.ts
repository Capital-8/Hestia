import type { Familia, Parametro, Peca } from '../tipos.ts';
import type { Perfil } from '../tiposCorpo.ts';
import { bloco, contornoElipse, contornoOval, nova } from './novosApoio.ts';
import { caixa, cilindro, pernaConica, pernaQuadrada } from './geradoresFormas.ts';
import { acabamento, alca, comCorposNo3d, OPCOES_ESTRUTURA, calc, comVeio, MADEIRA, medida, opcao, veio } from './geradoresApoio.ts';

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
    calc('hAv', 'Altura do avental', 'pernas == "metal" ? 50 : 100'),
    calc('eAv', 'Espessura do avental', 'pernas == "metal" ? 20 : 22'),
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
    bloco('pe1', 'Pé frontal esquerdo', 'lx1', 'ly1', '0', 'eP', 'eP', 'hB', E, { quando: 'posicao != "central"' }),
    bloco('pe2', 'Pé frontal direito', 'lx2', 'ly1', '0', 'eP', 'eP', 'hB', E, { quando: 'posicao != \"central\"' }),
    bloco('pe3', 'Pé traseiro esquerdo', 'lx1', 'ly2', '0', 'eP', 'eP', 'hB', E, { quando: 'posicao != \"central\"' }),
    bloco('pe4', 'Pé traseiro direito', 'lx2', 'ly2', '0', 'eP', 'eP', 'hB', E, { quando: 'posicao != \"central\"' }),
    // Avental (saia) sob o tampo, encaixado entre as pernas, rente à face de fora e no topo (encosta no tampo).
    bloco('aventalF', 'Avental frontal', 'lx1 + eP', 'ly1', 'hB - hAv', 'lx2 - lx1 - eP', 'eAv', 'hAv', E, { quando: 'posicao != "central"' }),
    bloco('aventalT', 'Avental traseiro', 'lx1 + eP', 'ly2 + eP - eAv', 'hB - hAv', 'lx2 - lx1 - eP', 'eAv', 'hAv', E, { quando: 'posicao != "central"' }),
    bloco('aventalE', 'Avental lateral esquerdo', 'lx1', 'ly1 + eP', 'hB - hAv', 'eAv', 'ly2 - ly1 - eP', 'hAv', E, { quando: 'posicao != "central"' }),
    bloco('aventalD', 'Avental lateral direito', 'lx2 + eP - eAv', 'ly1 + eP', 'hB - hAv', 'eAv', 'ly2 - ly1 - eP', 'hAv', E, { quando: 'posicao != "central"' }),
  ];
}

function corpos(): Familia['corpos'] {
  const hT = 'hB - 90';
  const perfil: Perfil = {
    tipo: 'poligono',
    pontos: [
      ['1', '0'], ['14', '0'], ['18', '20'], ['15', '60'], ['21', '110'], ['17', '190'], ['17', 'hB - 300'], ['24', 'hB - 250'],
      ['20', 'hB - 210'], ['28', 'hB - 150'], ['30', 'hB - 110'], ['30', hT], ['1', hT],
    ],
  };
  const pernas = [
    ['1', 'frontal esquerdo', 'lx1 + eP / 2', 'ly1 + eP / 2'],
    ['2', 'frontal direito', 'lx2 + eP / 2', 'ly1 + eP / 2'],
    ['3', 'traseiro esquerdo', 'lx1 + eP / 2', 'ly2 + eP / 2'],
    ['4', 'traseiro direito', 'lx2 + eP / 2', 'ly2 + eP / 2'],
  ] as const;
  const naoCentral = 'posicao != "central"';
  const out: NonNullable<Familia['corpos']> = [];
  for (const [n, nome, x, y] of pernas) {
    out.push(pernaQuadrada(`pernaR${n}`, `Perna ${nome} afunilada`, x, y, '0', 'eP', 'eP * 0.7', 'hB', 'acabPes', { quando: `pernas == "retas" && ${naoCentral}` }));
    out.push(pernaConica(`pernaM${n}`, `Perna de metal ${nome}`, x, y, '0', 'eP', '32', 'hB', 'acabPes', { quando: `pernas == "metal" && ${naoCentral}` }));
    out.push({
      id: `pernaT${n}`, nome: `Perna torneada ${nome}`, papel: 'corpo',
      forma: { tipo: 'revolucao', perfil, angulo: '360', segmentos: '28' },
      quadro: { origem: [x, y, '0'] }, material: 'acabPes', quando: `pernas == "torneadas" && ${naoCentral}`,
    });
    out.push(caixa(`blocoT${n}`, `Bloco quadrado da perna ${nome}`, x, y, hT, 'eP', 'eP', '90', '2', '2', 'acabPes', { quando: `pernas == "torneadas" && ${naoCentral}` }));
  }
  const av = (id: string, nome: string, x: string, y: string, dx: string, dy: string): Familia['corpos'] extends infer U ? NonNullable<U>[number] : never =>
    caixa(id, nome, `(${x}) + (${dx}) / 2`, `(${y}) + (${dy}) / 2`, 'hB - hAv', dx, dy, 'hAv', '1', '1.5', 'acabPes', { quando: naoCentral });
  out.push(
    av('aventalFCorpo', 'Avental frontal', 'lx1 + eP', 'ly1', 'lx2 - lx1 - eP', 'eAv'),
    av('aventalTCorpo', 'Avental traseiro', 'lx1 + eP', 'ly2 + eP - eAv', 'lx2 - lx1 - eP', 'eAv'),
    av('aventalECorpo', 'Avental lateral esquerdo', 'lx1', 'ly1 + eP', 'eAv', 'ly2 - ly1 - eP'),
    av('aventalDCorpo', 'Avental lateral direito', 'lx2 + eP - eAv', 'ly1 + eP', 'eAv', 'ly2 - ly1 - eP'),
  );
  // Tampo: um corpo por formato; a borda reta tem só um filete, a arredondada um raio maior e a chanfrada o chanfro.
  const aresta = 'borda == "arredondada" ? min(10, espT / 2 - 1) : 1.5';
  const chanfro = '14';
  const comum = (q: string): { quando: string } => ({ quando: q });
  out.push(
    {
      id: 'tampoRetCorpo', nome: 'Tampo retangular', papel: 'corpo',
      forma: { tipo: 'extrusao', perfil: { tipo: 'retangulo', largura: 'L', altura: 'P', raioCanto: 'clamp(raioTampo, 1, min(L, P) / 2 - 1)' }, comprimento: 'espT', arredondarArestas: `clamp(${aresta}, 0, espT / 2 - 1)` },
      quadro: { origem: ['L / 2', 'P / 2', 'hB'] }, material: 'acab', ...comum('formato == "retangular" && borda != "chanfrada"'),
    },
    {
      id: 'tampoRedCorpo', nome: 'Tampo redondo', papel: 'corpo',
      forma: { tipo: 'extrusao', perfil: { tipo: 'poligono', pontos: (contornoElipse('L', 'P', 64) as { pontos: Array<[string, string]> }).pontos }, comprimento: 'espT', arredondarArestas: `clamp(${aresta}, 0, espT / 2 - 1)` },
      quadro: { origem: ['0', '0', 'hB'] }, material: 'acab', ...comum('formato == "redondo" && borda != "chanfrada"'),
    },
    {
      id: 'tampoOvalCorpo', nome: 'Tampo oval', papel: 'corpo',
      forma: { tipo: 'extrusao', perfil: { tipo: 'poligono', pontos: (contornoOval('L', 'P') as { pontos: Array<[string, string]> }).pontos }, comprimento: 'espT', arredondarArestas: `clamp(${aresta}, 0, espT / 2 - 1)` },
      quadro: { origem: ['0', '0', 'hB'] }, material: 'acab', ...comum('formato == "oval" && borda != "chanfrada"'),
    },
    {
      id: 'tampoChanfrado', nome: 'Tampo chanfrado', papel: 'corpo',
      forma: { tipo: 'extrusao', perfil: { tipo: 'retangulo', largura: 'L', altura: 'P', raioCanto: '1' }, comprimento: 'espT', chanfrarArestas: chanfro },
      quadro: { origem: ['L / 2', 'P / 2', 'hB'] }, material: 'acab', ...comum('formato == "retangular" && borda == "chanfrada"'),
    },
    {
      id: 'tampoChanfradoRedondo', nome: 'Tampo redondo chanfrado', papel: 'corpo',
      forma: { tipo: 'extrusao', perfil: { tipo: 'poligono', pontos: (contornoElipse('L', 'P', 64) as { pontos: Array<[string, string]> }).pontos }, comprimento: 'espT', chanfrarArestas: chanfro },
      quadro: { origem: ['0', '0', 'hB'] }, material: 'acab', ...comum('formato == "redondo" && borda == "chanfrada"'),
    },
    {
      id: 'tampoChanfradoOval', nome: 'Tampo oval chanfrado', papel: 'corpo',
      forma: { tipo: 'extrusao', perfil: { tipo: 'poligono', pontos: (contornoOval('L', 'P') as { pontos: Array<[string, string]> }).pontos }, comprimento: 'espT', chanfrarArestas: chanfro },
      quadro: { origem: ['0', '0', 'hB'] }, material: 'acab', ...comum('formato == "oval" && borda == "chanfrada"'),
    },
    // Base central (mesa de coluna): sapata, coluna e prato sob o tampo, uma peça em cima da outra.
    cilindro('baseCentralDisco', 'Base central', 'L / 2', 'P / 2', '0', 'min(500, min(L, P) * 0.45)', '35', '10', 'acabPes', { quando: 'posicao == "central"' }),
    cilindro('colunaCentralCorpo', 'Coluna central', 'L / 2', 'P / 2', '35', 'min(180, min(L, P) * 0.18)', 'hB - 75', '0', 'acabPes', { quando: 'posicao == "central"' }),
    cilindro('colunaCentralTopo', 'Apoio sob o tampo', 'L / 2', 'P / 2', 'hB - 40', 'min(420, min(L, P) * 0.4)', '40', '8', 'acabPes', { quando: 'posicao == "central"' }),
  );
  return out;
}

export const FAMILIA_GERADOR_MESA: Familia = comCorposNo3d(nova({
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
}));

export const GERADORES_MESA: Familia[] = [FAMILIA_GERADOR_MESA];
