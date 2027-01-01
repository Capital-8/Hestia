import type { Familia, Tipo } from '../tipos.ts';
import type { Corpo } from '../tiposCorpo.ts';
import type { Primitivo2D, Simbolo2D } from '../tiposRepresentacao.ts';
import { derivado } from './geralApoio.ts';
import { opcao } from './geradoresApoio.ts';
import { corpo } from './mepCorposComum.ts';
import { simboloPlantaMovel } from './moveisSimbolos.ts';
import { bloco, comprimento, enumerado, nova } from './novosApoio.ts';
import { CRIANCA_ANDANDO, CRIANCA_PARADO } from './pessoasCrianca.gerado.ts';
import type { FiguraEscala, ParteFigura } from './pessoasFaces.gerado.ts';
import { HOMEM_ANDANDO, HOMEM_PARADO } from './pessoasHomem.gerado.ts';
import { MULHER_ANDANDO, MULHER_PARADO } from './pessoasMulher.gerado.ts';
import {
  PLANTA_CRIANCA_ANDANDO, PLANTA_CRIANCA_PARADO, PLANTA_HOMEM_ANDANDO, PLANTA_HOMEM_PARADO, PLANTA_MULHER_ANDANDO, PLANTA_MULHER_PARADO, type PlantaFigura,
} from './pessoasPlanta.gerado.ts';

/*
 * Figuras humanas de ESCALA (homem, mulher e criança), paradas e andando, para dar tamanho a fachada, corte, planta e imagem. São
 * genéricas: sem olhos nem boca, só o volume do rosto, sempre vestidas. Não entram na obra: a peça nominal é uma só e a lista mostra
 * "Figura de escala (não entra na obra)". Tudo é proporcional à altura A, medida do chão ao topo do cabelo, com calçado.
 *
 * Cada parte (cabeça, cabelo, braços e mãos, pernas, camiseta ou vestido, calça ou bermuda, tênis, solado e cadarço) é uma malha
 * de controle própria que o motor só arredonda; as partes entram umas nas outras nas juntas, como a roupa veste o corpo.
 *
 * REFERÊNCIA (lida em 01/01/2027):
 * - IBGE, POF 2008-2009, antropometria, tabela 4: altura mediana de 173,0 cm (homens) e 161,1 cm (mulheres) de 20 a 24 anos;
 *   124,9 cm (meninos) e 123,3 cm (meninas) aos 7 anos. A altura padrão soma uns 2 cm do solado.
 * - Tabela antropométrica do Ergonomics Center (NC State), percentil 50, usada em proporção da estatura: ombro a 82 % da altura,
 *   cotovelo a 62 %, largura nos ombros 50,9 cm (homens) e 45,0 cm (mulheres), quadril 34,4 e 35,3 cm, cabeça 20,0 × 15,4 cm,
 *   mão de 19,3 cm e pé de 27,1 cm (homens).
 * - Proporção em cabeças: 7,5 no adulto e 6 na criança de 7 a 9 anos.
 * - Passo médio de 79 cm (homens) e 66 cm (mulheres) e base de 7 a 8 cm entre os pés, da Universidade de Oklahoma.
 * ESTIMATIVAS: postura, caimento e dobras da roupa, medidas do calçado e do cabelo, larguras da criança e o passo desenhado, mais
 * curto que a média para a figura ficar em caminhada tranquila.
 */

const PARADO = 'pose == "parado"';
const ANDANDO = 'pose == "andando"';

const PELES: ReadonlyArray<readonly [string, string]> = [['comp_pele_clara', 'Clara'], ['comp_pele_media', 'Média'], ['comp_pele_escura', 'Escura']];
const CABELOS: ReadonlyArray<readonly [string, string]> = [['comp_cabelo_preto', 'Preto'], ['comp_cabelo_castanho', 'Castanho'], ['comp_cabelo_grisalho', 'Grisalho']];
const ROUPAS: ReadonlyArray<readonly [string, string]> = [
  ['comp_roupa_branca', 'Branca'], ['comp_roupa_cinza', 'Cinza'], ['comp_roupa_preta', 'Preta'], ['comp_roupa_bege', 'Bege'],
  ['comp_roupa_verde', 'Verde'], ['comp_roupa_mostarda', 'Mostarda'], ['comp_roupa_azul', 'Azul-clara'], ['comp_roupa_jeans', 'Jeans'],
];

/** Parte da figura: parâmetro (ou material fixo) que dá a cor e nível de arredondamento da gaiola. */
const PARTES: Readonly<Record<ParteFigura, { cor: string; subdivisao: number }>> = {
  cabeca: { cor: 'pele', subdivisao: 1 },
  cabelo: { cor: 'cabelo', subdivisao: 2 },
  bracos: { cor: 'pele', subdivisao: 1 },
  pernas: { cor: 'pele', subdivisao: 2 },
  blusa: { cor: 'blusa', subdivisao: 1 },
  calca: { cor: 'calca', subdivisao: 1 },
  tenis: { cor: 'tenis', subdivisao: 1 },
  sola: { cor: 'comp_roupa_branca', subdivisao: 1 },
  cadarco: { cor: 'comp_roupa_branca', subdivisao: 1 },
};
const NOMES: Readonly<Record<ParteFigura, string>> = {
  cabeca: 'Cabeça, pescoço e orelhas', cabelo: 'Cabelo', bracos: 'Braços e mãos', pernas: 'Pernas', blusa: 'Camiseta', calca: 'Calça',
  tenis: 'Tênis', sola: 'Solado', cadarco: 'Cadarço',
};
const ORDEM: readonly ParteFigura[] = ['cabeca', 'cabelo', 'bracos', 'pernas', 'blusa', 'calca', 'tenis', 'sola', 'cadarco'];

const daAltura = (fracao: number): string => `A * ${fracao}`;

interface Pose {
  sufixo: string;
  quando: string;
  figura: FiguraEscala;
  planta: PlantaFigura;
  nomes?: Partial<Record<ParteFigura, string>>;
}

function corposDaPose({ sufixo, quando, figura, nomes }: Pose): Corpo[] {
  return ORDEM.flatMap((id): Corpo[] => {
    const parte = figura.partes[id];
    if (parte === undefined) return [];
    const [largura, profundidade, altura] = parte.tamanho;
    const [x, y, z] = parte.posicao;
    const { cor, subdivisao } = PARTES[id];
    return [{
      ...corpo(`${id}${sufixo}`, nomes?.[id] ?? NOMES[id], 'corpo', {
        tipo: 'malhaEditavel', largura: daAltura(largura), profundidade: daAltura(profundidade), altura: daAltura(altura),
        vertices: parte.malha.vertices, faces: parte.malha.faces, subdivisao,
      }, [daAltura(x), daAltura(y), daAltura(z)], cor),
      quando,
    }];
  });
}

/** Planta: pernas, pés e braços que aparecem, ombros em elipse e cabeça em círculo. */
function plantaDaPose({ sufixo, quando, planta }: Pose): Simbolo2D {
  const [cx, cy, rx, ry, giro] = planta.ombros;
  const ombros = Array.from({ length: 36 }, (_, k): [string, string] => {
    const a = k * 10;
    return [
      `A * (${cx} + ${rx} * cos(${a}) * cos(${giro}) - ${ry} * sin(${a}) * sin(${giro}))`,
      `A * (${cy} + ${rx} * cos(${a}) * sin(${giro}) + ${ry} * sin(${a}) * cos(${giro}))`,
    ];
  });
  const membros = planta.membros.map((pontos): Primitivo2D => ({ tipo: 'polilinha', pontos: pontos.map(([x, y]) => [daAltura(x), daAltura(y)]) }));
  const [hx, hy, hr] = planta.cabeca;
  const cabeca: Primitivo2D = { tipo: 'circulo', centro: [daAltura(hx), daAltura(hy)], raio: daAltura(hr) };
  return { ...simboloPlantaMovel(ombros, [...membros, cabeca], quando), id: `planta${sufixo}` };
}

interface DadosPessoa {
  id: string;
  nome: string;
  descricao: string;
  altura: [padrao: number, minimo: number, maximo: number];
  parado: Omit<Pose, 'sufixo' | 'quando'>;
  andando: Omit<Pose, 'sufixo' | 'quando'>;
  blusa: string;
  calca: string;
  cores: { pele: string; cabelo: string; blusa: string; calca: string; tenis: string };
  tipos: Tipo[];
}

function pessoa(d: DadosPessoa): Familia {
  const poses: Pose[] = [{ sufixo: '', quando: PARADO, ...d.parado }, { sufixo: '_andando', quando: ANDANDO, ...d.andando }];
  const [p, a] = [d.parado.figura.caixa, d.andando.figura.caixa];
  const medida = (k: 0 | 1 | 2): string => `A * (${PARADO} ? ${p[k]} : ${a[k]})`;
  const tipos = d.tipos.map((t): Tipo => {
    const caixa = t.valores.pose === 'andando' ? a : p;
    const altura = Number(t.valores.A);
    return { ...t, valores: { ...t.valores, L: Math.round(altura * caixa[0]), P: Math.round(altura * caixa[1]) } };
  });
  const faixa = (id: 'L' | 'P'): [number, number] => {
    const v = tipos.map((t) => Number(t.valores[id]));
    return [Math.min(...v), Math.max(...v)];
  };
  return {
    ...nova({
      id: d.id,
      nome: d.nome,
      categoria: 'decoracao',
      descricao: d.descricao,
      parametros: [
        enumerado('pose', 'Pose', 'parado', [['parado', 'Em pé'], ['andando', 'Andando']]),
        comprimento('A', 'Altura da pessoa em pé, com calçado', d.altura[0], d.altura[1], d.altura[2], 10),
        comprimento('L', 'Largura no tipo (o desenho segue a altura)', tipos[0]!.valores.L as number, ...faixa('L'), 1),
        comprimento('P', 'Profundidade no tipo (o desenho segue a altura e a pose)', tipos[0]!.valores.P as number, ...faixa('P'), 1),
        derivado('Lf', 'Largura da figura', medida(0)),
        derivado('Pf', 'Profundidade da figura', medida(1)),
        derivado('H', 'Altura da figura na pose', medida(2)),
        opcao('pele', 'Cor da pele', d.cores.pele, PELES),
        opcao('cabelo', 'Cor do cabelo', d.cores.cabelo, CABELOS),
        opcao('blusa', d.blusa, d.cores.blusa, ROUPAS),
        opcao('calca', d.calca, d.cores.calca, ROUPAS),
        opcao('tenis', 'Cor do tênis', d.cores.tenis, ROUPAS),
      ],
      pecas: [{ ...bloco('figura', 'Figura de escala (não entra na obra)', '0', '0', '0', 'Lf', 'Pf', 'H', 'blusa'), detalhe3d: ['grosso'] }],
      conectores: [],
      tipos,
      tipoPadrao: 'parado',
    }),
    corpos: poses.flatMap(corposDaPose),
    corposSubstituemPecas3d: true,
    simbolos: poses.map(plantaDaPose),
    ifc: { classe: 'IFCBUILDINGELEMENTPROXY' },
  };
}

export const FAMILIA_PESSOA_HOMEM: Familia = pessoa({
  id: 'fam_pessoa_homem',
  nome: 'Pessoa: homem (escala)',
  descricao: 'Figura de homem adulto para dar escala a fachadas, cortes, plantas e imagens, em pé ou andando, de camiseta, calça e tênis. Rosto sem feições. Não entra na obra nem no orçamento.',
  altura: [1750, 1550, 2000],
  parado: { figura: HOMEM_PARADO, planta: PLANTA_HOMEM_PARADO },
  andando: { figura: HOMEM_ANDANDO, planta: PLANTA_HOMEM_ANDANDO },
  blusa: 'Cor da camiseta',
  calca: 'Cor da calça',
  cores: { pele: 'comp_pele_media', cabelo: 'comp_cabelo_preto', blusa: 'comp_roupa_azul', calca: 'comp_roupa_jeans', tenis: 'comp_roupa_cinza' },
  tipos: [
    { id: 'parado', nome: 'Em pé, 1,75 m', valores: { pose: 'parado', A: 1750 } },
    { id: 'andando', nome: 'Andando, 1,75 m', valores: { pose: 'andando', A: 1750, pele: 'comp_pele_escura', blusa: 'comp_roupa_branca', calca: 'comp_roupa_bege' } },
    { id: 'parado_grisalho', nome: 'Em pé, grisalho, 1,70 m', valores: { pose: 'parado', A: 1700, pele: 'comp_pele_clara', cabelo: 'comp_cabelo_grisalho', blusa: 'comp_roupa_verde', calca: 'comp_roupa_bege', tenis: 'comp_roupa_preta' } },
  ],
});

export const FAMILIA_PESSOA_MULHER: Familia = pessoa({
  id: 'fam_pessoa_mulher',
  nome: 'Pessoa: mulher (escala)',
  descricao: 'Figura de mulher adulta para dar escala a fachadas, cortes, plantas e imagens: em pé, de vestido na altura do joelho, ou andando, de camiseta e calça. Rosto sem feições. Não entra na obra nem no orçamento.',
  altura: [1630, 1450, 1850],
  parado: { figura: MULHER_PARADO, planta: PLANTA_MULHER_PARADO, nomes: { blusa: 'Vestido' } },
  andando: { figura: MULHER_ANDANDO, planta: PLANTA_MULHER_ANDANDO },
  blusa: 'Cor do vestido ou da camiseta',
  calca: 'Cor da calça (andando)',
  cores: { pele: 'comp_pele_media', cabelo: 'comp_cabelo_preto', blusa: 'comp_roupa_mostarda', calca: 'comp_roupa_jeans', tenis: 'comp_roupa_bege' },
  tipos: [
    { id: 'parado', nome: 'Em pé, de vestido, 1,63 m', valores: { pose: 'parado', A: 1630 } },
    { id: 'andando', nome: 'Andando, de calça, 1,63 m', valores: { pose: 'andando', A: 1630, pele: 'comp_pele_clara', cabelo: 'comp_cabelo_castanho', blusa: 'comp_roupa_verde', tenis: 'comp_roupa_cinza' } },
    { id: 'parado_grisalho', nome: 'Em pé, grisalha, 1,58 m', valores: { pose: 'parado', A: 1580, pele: 'comp_pele_escura', cabelo: 'comp_cabelo_grisalho', blusa: 'comp_roupa_azul', tenis: 'comp_roupa_branca' } },
  ],
});

export const FAMILIA_PESSOA_CRIANCA: Familia = pessoa({
  id: 'fam_pessoa_crianca',
  nome: 'Pessoa: criança (escala)',
  descricao: 'Figura de criança de 6 a 8 anos para dar escala a fachadas, cortes, plantas e imagens, em pé ou andando, de camiseta, bermuda e tênis. Rosto sem feições. Não entra na obra nem no orçamento.',
  altura: [1260, 1100, 1450],
  parado: { figura: CRIANCA_PARADO, planta: PLANTA_CRIANCA_PARADO, nomes: { calca: 'Bermuda' } },
  andando: { figura: CRIANCA_ANDANDO, planta: PLANTA_CRIANCA_ANDANDO, nomes: { calca: 'Bermuda' } },
  blusa: 'Cor da camiseta',
  calca: 'Cor da bermuda',
  cores: { pele: 'comp_pele_media', cabelo: 'comp_cabelo_castanho', blusa: 'comp_roupa_verde', calca: 'comp_roupa_jeans', tenis: 'comp_roupa_cinza' },
  tipos: [
    { id: 'parado', nome: 'Em pé, 1,26 m', valores: { pose: 'parado', A: 1260 } },
    { id: 'andando', nome: 'Andando, 1,26 m', valores: { pose: 'andando', A: 1260, pele: 'comp_pele_clara', blusa: 'comp_roupa_mostarda' } },
  ],
});

/** Figuras humanas de escala: homem, mulher e criança. */
export const PESSOAS: readonly Familia[] = [FAMILIA_PESSOA_HOMEM, FAMILIA_PESSOA_MULHER, FAMILIA_PESSOA_CRIANCA];
