import type { Familia } from '../tipos.ts';
import type { Primitivo2D, Simbolo2D } from '../tiposRepresentacao.ts';
import { corposDoCarro, type RefCarro } from './carrosApoio.ts';
import { MALHAS_CARRO, type DadosCarro, type NomeCarro } from './carrosMalha.gerado.ts';
import { opcao } from './geradoresApoio.ts';
import { simboloPlantaMovel } from './moveisSimbolos.ts';
import { bloco, comprimento, nova } from './novosApoio.ts';

/*
 * Três carros de passeio em tamanhos prontos (compacto, sedã médio e utilitário), para garagem, vaga, fachada e imagem de média
 * distância. Desenho próprio e genérico: sem marca, logotipo, grafismo nem modelo reconhecível. Frente em y = 0, rodas no chão.
 * O tamanho não estica: esticar um carro deforma arcos e rodas, então L, P e A só têm ajuste fino.
 *
 * MEDIDAS DE REFERÊNCIA (páginas lidas em 01/01/2027):
 * - compacto: fichacompleta.com.br, VW Polo 2021 a 2026: 4057 a 4074 × 1751 × 1468 a 1471 mm, entre-eixos 2565, bitolas 1524 e 1501,
 *   pneus 185/65 R15 (Ø 622), vão livre 149;
 * - sedã: toyotacomunica.com.br, ficha do Corolla 2024: 4630 mm, entre-eixos 2700, pneus 205/55 R16 (Ø 632), vão livre 148;
 * - utilitário: hyundai.com.br, catálogo do Creta Comfort 2024: 4300 × 1790 × 1635 mm, entre-eixos 2610, pneus 205/65 R16 (Ø 673),
 *   ângulos de entrada e saída de 28° e 21°;
 * - largura com os espelhos: mini.co.uk, Countryman: 1843 sem espelhos e 2069 com eles (+ 226), com balanços de 868 e 884.
 *
 * ESTIMATIVAS: largura (1780) e altura (1455) do sedã, usuais na categoria mas não lidas na ficha; divisão dos balanços; largura com
 * espelhos de cada carro; forma da carroceria, janelas, faróis, lanternas, grades e rodas. O interior não existe: o vidro é escuro.
 */

const CORES: ReadonlyArray<readonly [string, string]> = [
  ['comp_pintura_prata', 'Prata'], ['comp_pintura_branca', 'Branca'], ['comp_pintura_preta', 'Preta'],
  ['comp_pintura_cinza', 'Cinza'], ['comp_pintura_vermelha', 'Vermelha'], ['comp_pintura_azul', 'Azul'],
];
const RODAS: ReadonlyArray<readonly [string, string]> = [['comp_aluminio', 'Alumínio'], ['comp_grafite', 'Grafite'], ['comp_aco_preto_fosco', 'Preta']];

interface DadosFamilia { id: string; nome: string; nomeCurto: string; malha: NomeCarro; ref: RefCarro; corpoLargo: string; descricao: string; cores: ReadonlyArray<readonly [string, string, string]> }

/** Planta: a lata vista de cima (com máscara), espelhos, capô, vidros e porta-malas, na mesma proporção dos corpos. */
function simboloDoCarro(m: DadosCarro, ref: RefCarro): Simbolo2D {
  const n = (v: number): string => String(Math.round(v * 1e5) / 1e5);
  const ponto = ([x, y]: readonly [number, number], s = 1): [string, string] => [`L / 2 + L * (${n((s * x) / ref.L)})`, `P * ${n(Math.min(Math.max(y / ref.P, 0), 1))}`];
  const [contorno, ...tracos] = m.planta;
  const internos = tracos.flatMap((t) => (t.par ? [1, -1] : [1]).map((s): Primitivo2D => (
    { tipo: 'polilinha', pontos: t.pontos.map((p) => ponto(p, s)), ...(t.fechado ? { fechada: true } : {}) })));
  return simboloPlantaMovel(contorno!.pontos.map((p) => ponto(p)), internos);
}

function carro(d: DadosFamilia): Familia {
  const { L, P, A } = d.ref;
  return {
    ...nova({
      id: d.id, nome: d.nome, categoria: 'equipamento', descricao: d.descricao,
      parametros: [
        opcao('cor', 'Cor da pintura', d.cores[0]![2], CORES),
        opcao('corRoda', 'Cor das rodas', 'comp_aluminio', RODAS),
        comprimento('L', `Largura com os espelhos (carroceria ${d.corpoLargo} m)`, L, L - 30, L + 30, 5),
        comprimento('P', 'Comprimento', P, P - 60, P + 60, 10),
        comprimento('A', 'Altura', A, A - 20, A + 20, 5),
      ],
      pecas: [{ ...bloco('carro', `${d.nome} (comprado pronto)`, '0', '0', '0', 'L', 'P', 'A', 'cor'), detalhe3d: ['grosso'] }],
      conectores: [],
      tipos: d.cores.map(([id, nome, cor]) => ({ id, nome: `${d.nomeCurto} ${nome}`, valores: { cor } })),
      tipoPadrao: d.cores[0]![0],
    }),
    corpos: corposDoCarro(MALHAS_CARRO[d.malha], d.ref),
    corposSubstituemPecas3d: true,
    simbolos: [simboloDoCarro(MALHAS_CARRO[d.malha], d.ref)],
    ifc: { classe: 'IFCBUILDINGELEMENTPROXY' },
  };
}

export const FAMILIA_CARRO_COMPACTO = carro({
  id: 'fam_carro_compacto', nome: 'Carro compacto', nomeCurto: 'Compacto', malha: 'compacto', corpoLargo: '1,75',
  ref: { L: 1990, P: 4070, A: 1470, eixoF: 830, eixoT: 3395, raio: 311, larguraPneu: 185, aro: 192, faceRoda: 866 },
  descricao: 'Carro de passeio compacto de cinco portas, comprado pronto, para garagem, vaga e fachada. Sem marca; muda a cor da pintura e das rodas. O tamanho é pronto: L, P e A só têm ajuste fino.',
  cores: [['vermelho', 'vermelho', 'comp_pintura_vermelha'], ['branco', 'branco', 'comp_pintura_branca'], ['prata', 'prata', 'comp_pintura_prata']],
});

export const FAMILIA_CARRO_SEDA = carro({
  id: 'fam_carro_seda', nome: 'Carro sedã médio', nomeCurto: 'Sedã', malha: 'seda', corpoLargo: '1,78',
  ref: { L: 2015, P: 4630, A: 1455, eixoF: 930, eixoT: 3630, raio: 316, larguraPneu: 205, aro: 205, faceRoda: 880 },
  descricao: 'Carro sedã médio de quatro portas com porta-malas saliente, comprado pronto, para garagem, vaga e fachada. Sem marca; muda a cor da pintura e das rodas. O tamanho é pronto: L, P e A só têm ajuste fino.',
  cores: [['prata', 'prata', 'comp_pintura_prata'], ['preto', 'preto', 'comp_pintura_preta'], ['branco', 'branco', 'comp_pintura_branca']],
});

export const FAMILIA_CARRO_UTILITARIO = carro({
  id: 'fam_carro_utilitario', nome: 'Carro utilitário (SUV)', nomeCurto: 'Utilitário', malha: 'utilitario', corpoLargo: '1,79',
  ref: { L: 2030, P: 4300, A: 1635, eixoF: 840, eixoT: 3450, raio: 336, larguraPneu: 205, aro: 207, faceRoda: 882 },
  descricao: 'Utilitário esportivo compacto de cinco portas, mais alto, com molduras pretas nos arcos e trilhos no teto, comprado pronto, para garagem, vaga e fachada. Sem marca; muda a cor da pintura e das rodas. O tamanho é pronto: L, P e A só têm ajuste fino.',
  cores: [['azul', 'azul', 'comp_pintura_azul'], ['branco', 'branco', 'comp_pintura_branca'], ['cinza', 'cinza', 'comp_pintura_cinza']],
});

export const CARROS: readonly Familia[] = [FAMILIA_CARRO_COMPACTO, FAMILIA_CARRO_SEDA, FAMILIA_CARRO_UTILITARIO];
