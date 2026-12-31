import type { Aninhado, Familia, Parametro } from '../tipos.ts';
import type { Corpo } from '../tiposCorpo.ts';
import { FAMILIA_APARADOR } from './aparador.ts';
import { FAMILIA_CADEIRA } from './cadeiras.ts';
import { comChanfro, corposDoAninhado, simbolosDoAninhado } from './corposAninhados.ts';
import { acabamento, comCorposNo3d, MADEIRA, opcao, OPCOES_ESTRUTURA, TECIDO } from './geradoresApoio.ts';
import { FAMILIA_MESA_CENTRO } from './mesasApoio.ts';
import { MAD_BASE } from './mesasBases.ts';
import { FAMILIA_MESA_JANTAR } from './mesasJantar.ts';
import { ACAB_TAMPO, parametroAcabTampo } from './mesasTampo.ts';
import { comprimento, derivado, enumerado, inteiro, nova, TIPOS_TAMPO } from './novosApoio.ts';

export { FAMILIA_APARADOR };

/*
 * Conjuntos aninhados da Biblioteca (e o aparador, em `aparador.ts`). `fam_conjunto_centro` agrupa 2 ou 3 mesas de centro de alturas decrescentes;
 * `fam_mesa_cadeiras` coloca uma mesa de jantar com até 8 cadeiras espaçadas automaticamente nas duas faces compridas (cada cadeira
 * com 450 mm de largura e folga mínima de 20 mm; as que não cabem são omitidas). Cada peça interna segue o próprio `Aninhado`
 * com `repetir` e vai para a lista de corte; o 3D e a planta usam os corpos e o símbolo da peça de dentro, copiados como dados
 * por `corposAninhados.ts`. Medidas em mm.
 */

const madeiras = (nome: string): Parametro => opcao(MAD_BASE, nome, MADEIRA, OPCOES_ESTRUTURA);

/** Deixa de fora os corpos que só aparecem em opções (formato ou base) que o conjunto não oferece. */
const semOpcoes = (...opcoes: string[]) => (c: Corpo): boolean => !opcoes.some((o) => c.quando?.includes(`"${o}"`));

const MESAS_CENTRO = [1, 2, 3].map((k): Aninhado => ({
  id: `mesa${k}`,
  nome: `Mesa ${k}`,
  familiaId: 'fam_mesa_centro',
  valores: { L: 'w', A: `A - ${(k - 1) * 50}`, P: `P - ${(k - 1) * 60}`, formato: '"ret"', tipoTampo: 'tipoTampo', base: 'base', [MAD_BASE]: MAD_BASE, [ACAB_TAMPO]: ACAB_TAMPO },
  origem: [`${k - 1} * (w + 60)`, '0', '0'],
  ...(k === 3 ? { quando: 'nMesas >= 3' } : {}),
}));

const CONJUNTO_CENTRO: Familia = nova({
  id: 'fam_conjunto_centro',
  nome: 'Conjunto de mesas de centro',
  categoria: 'mobiliario',
  descricao: 'Conjunto de 2 ou 3 mesas de centro lado a lado, de alturas decrescentes (cada uma 50 mm mais baixa), com o mesmo tampo e a mesma base. Cada mesa é uma Mesa de centro aninhada.',
  parametros: [
    comprimento('L', 'Largura total', 1400, 1100, 2200),
    comprimento('A', 'Altura da maior mesa', 450, 400, 550),
    comprimento('P', 'Profundidade da maior mesa', 600, 500, 900),
    inteiro('nMesas', 'Número de mesas', 2, 2, 3),
    enumerado('tipoTampo', 'Tipo de tampo', 'madeira', TIPOS_TAMPO),
    enumerado('base', 'Base', 'pes4', [['pes4', '4 pés'], ['prateleira', '4 pés com prateleira'], ['laterais', 'Laterais em painel']]),
    madeiras('Acabamento da base'),
    parametroAcabTampo(),
    derivado('w', 'Largura de cada mesa', '(L - (nMesas - 1) * 60) / nMesas'),
  ],
  pecas: [],
  aninhados: MESAS_CENTRO,
  corpos: MESAS_CENTRO.flatMap((a) => corposDoAninhado(a, FAMILIA_MESA_CENTRO, semOpcoes('redonda', 'pedestal'))),
  tipos: [
    { id: 'duas', nome: 'Conjunto de 2 mesas (1400 × 600)', valores: { L: 1400, A: 450, P: 600, nMesas: 2 } },
    { id: 'tres', nome: 'Conjunto de 3 mesas (1800 × 600)', valores: { L: 1800, A: 450, P: 600, nMesas: 3 } },
    { id: 'tres_compacto', nome: 'Conjunto de 3 mesas compacto (1200 × 500)', valores: { L: 1200, A: 420, P: 500, nMesas: 3 } },
  ],
  tipoPadrao: 'duas',
});

export const FAMILIA_CONJUNTO_CENTRO: Familia = comCorposNo3d({
  ...CONJUNTO_CENTRO,
  simbolos: MESAS_CENTRO.flatMap((a) => simbolosDoAninhado(a, { ...FAMILIA_MESA_CENTRO, simbolos: FAMILIA_MESA_CENTRO.simbolos?.filter((s) => s.id === 'planta_ret') })),
});

/** Cadeiras por face: o limite de 8 dividido nos dois lados. */
const POR_FACE = 4;

const MESA_JANTAR: Aninhado = {
  id: 'mesa', nome: 'Mesa', familiaId: 'fam_mesa_jantar',
  valores: { L: 'L', A: 'A', P: 'P', tipoTampo: 'tipoTampo', base: 'base', [MAD_BASE]: MAD_BASE, [ACAB_TAMPO]: ACAB_TAMPO },
  origem: ['0', '510', '0'],
};

const VALORES_CADEIRA = { L: '450', P: '460', A: '900', assento: 'assento', [MAD_BASE]: MAD_BASE, acab: 'acab' };

const CADEIRAS: Aninhado[] = [
  {
    id: 'cadF', nome: 'Cadeira frontal', familiaId: 'fam_cadeira', valores: VALORES_CADEIRA,
    origem: ['(i - 1) * pF + (pF - 450) / 2 + 450', '460', '0'], rotacao: '180', repetir: 'nF', quando: 'nF > 0',
  },
  {
    id: 'cadT', nome: 'Cadeira traseira', familiaId: 'fam_cadeira', valores: VALORES_CADEIRA,
    origem: ['(i - 1) * pT + (pT - 450) / 2', '510 + P + 50', '0'], repetir: 'nT', quando: 'nT > 0',
  },
];

/** Pernas, saias e travessas vão com chanfro, para a mesa de 8 lugares não pesar no 3D; o tampo e o assento seguem boleados. */
const leve = (f: Familia): Familia => ({ ...f, corpos: f.corpos?.map((c) => (/^(tampo|assento)/.test(c.id) ? c : comChanfro(c))) });

const MESA_CADEIRAS: Familia = nova({
  id: 'fam_mesa_cadeiras',
  nome: 'Mesa com cadeiras',
  categoria: 'mobiliario',
  descricao: 'Mesa de jantar retangular com 2 a 8 cadeiras de jantar, distribuídas nas duas faces compridas com espaçamento automático. A profundidade total é a da mesa mais 2 × 510 mm de cadeiras (460 mm cada, mais 50 mm de folga).',
  parametros: [
    comprimento('L', 'Comprimento da mesa', 1600, 1200, 2800),
    comprimento('A', 'Altura da mesa', 750, 700, 800),
    comprimento('P', 'Profundidade da mesa', 900, 700, 1100),
    inteiro('cadeiras', 'Número de cadeiras', 4, 2, 8),
    enumerado('tipoTampo', 'Tipo de tampo', 'madeira', TIPOS_TAMPO),
    enumerado('base', 'Base', 'pes4', [['pes4', '4 pés'], ['cavalete', 'Cavalete'], ['trapezio', 'Trapézio']]),
    madeiras('Madeira da base e das cadeiras'),
    parametroAcabTampo(),
    enumerado('assento', 'Assento das cadeiras', 'madeira', [['madeira', 'Madeira'], ['estofado', 'Estofado']]),
    acabamento('acab', 'Estofado (tecido ou couro)', TECIDO),
    derivado('nF', 'Cadeiras na face frontal', 'min(ceil(cadeiras / 2), floor(L / 470))'),
    derivado('nT', 'Cadeiras na face traseira', 'min(floor(cadeiras / 2), floor(L / 470))'),
    derivado('pF', 'Passo na face frontal', 'L / max(nF, 1)'),
    derivado('pT', 'Passo na face traseira', 'L / max(nT, 1)'),
  ],
  pecas: [],
  aninhados: [MESA_JANTAR, ...CADEIRAS],
  corpos: [
    ...corposDoAninhado(MESA_JANTAR, leve(FAMILIA_MESA_JANTAR), semOpcoes('pedestal', 'cruz')),
    ...CADEIRAS.flatMap((a) => corposDoAninhado(a, leve(FAMILIA_CADEIRA))),
  ],
  tipos: [
    { id: 'mesa4', nome: 'Mesa 1,60 m com 4 cadeiras', valores: { L: 1600, P: 900, cadeiras: 4 } },
    { id: 'mesa6', nome: 'Mesa 2,00 m com 6 cadeiras', valores: { L: 2000, P: 1000, cadeiras: 6 } },
    { id: 'mesa8', nome: 'Mesa 2,40 m com 8 cadeiras', valores: { L: 2400, P: 1000, cadeiras: 8 } },
  ],
  tipoPadrao: 'mesa4',
});

/** A mesa vem por último: o contorno dela fica por cima das cadeiras. */
export const FAMILIA_MESA_CADEIRAS: Familia = comCorposNo3d({
  ...MESA_CADEIRAS,
  simbolos: [...CADEIRAS.flatMap((a) => simbolosDoAninhado(a, FAMILIA_CADEIRA, POR_FACE)), ...simbolosDoAninhado(MESA_JANTAR, FAMILIA_MESA_JANTAR)],
});

export const CONJUNTOS: Familia[] = [FAMILIA_CONJUNTO_CENTRO, FAMILIA_MESA_CADEIRAS, FAMILIA_APARADOR];
