import type { Familia } from '../tipos.ts';
import type { Corpo, Perfil, SecaoForma } from '../tiposCorpo.ts';
import type { Primitivo2D, Simbolo2D } from '../tiposRepresentacao.ts';
import { CE, corpo, CR } from './mepCorposComum.ts';
import { simboloComMascara } from './mepCorposLoucas.ts';
import { bloco, comprimento, derivado, enumerado, nova } from './novosApoio.ts';

/*
 * Cuba de apoio de louça para bancada de banheiro ou lavabo. A louça é uma casca de parede fina (colagem de barbotina): por
 * fora sobe do pé até a borda, por dentro desce até o fundo, onde a válvula fica embutida num furo.
 * O corpo é a forma externa por seções menos a cavidade por seções; tudo segue L, P, A e a espessura `e`.
 *
 * Medidas externas de fichas da Deca lidas em 31/12/2026: redonda 403 × 404 × 140 (L.12040), retangular 403 × 304 × 140
 * (L.13040) e quadrada 400 × 400 × 130 (L.11040). ESTIMATIVAS (conferir): a oval 500 × 380 × 135, a espessura da parede,
 * o pé estreito em que ela apoia, o desenho das curvas e a válvula de 1 1/4" com tampa de clique.
 */

/** Círculo unitário em 32 pontos (dado fixo), um quadrante por linha; o corpo usa um sim, um não, e a curva suave passa por eles. */
const CIRCULO: ReadonlyArray<readonly [string, string]> = [
  ['1', '0'], ['0.98079', '0.19509'], ['0.92388', '0.38268'], ['0.83147', '0.55557'], ['0.70711', '0.70711'], ['0.55557', '0.83147'], ['0.38268', '0.92388'], ['0.19509', '0.98079'],
  ['0', '1'], ['-0.19509', '0.98079'], ['-0.38268', '0.92388'], ['-0.55557', '0.83147'], ['-0.70711', '0.70711'], ['-0.83147', '0.55557'], ['-0.92388', '0.38268'], ['-0.98079', '0.19509'],
  ['-1', '0'], ['-0.98079', '-0.19509'], ['-0.92388', '-0.38268'], ['-0.83147', '-0.55557'], ['-0.70711', '-0.70711'], ['-0.55557', '-0.83147'], ['-0.38268', '-0.92388'], ['-0.19509', '-0.98079'],
  ['0', '-1'], ['0.19509', '-0.98079'], ['0.38268', '-0.92388'], ['0.55557', '-0.83147'], ['0.70711', '-0.70711'], ['0.83147', '-0.55557'], ['0.92388', '-0.38268'], ['0.98079', '-0.19509'],
];

function elipse(rx: string, ry: string): Perfil {
  return { tipo: 'contorno', externo: { tipo: 'pontos', pontos: CIRCULO.filter((_, k) => k % 2 === 0).map(([c, s]) => [`(${rx}) * ${c}`, `(${ry}) * ${s}`]) } };
}

/** Uma cota da louça (dado fixo): fração da altura, fração da meia medida e, por dentro, o recuo em espessuras de parede. */
type Cota = readonly [altura: string, fracao: string, recuo?: string];

const FORA_OVAL: readonly Cota[] = [
  ['0', '0.54'], ['0.035', '0.5978'], ['0.09', '0.6717'], ['0.17', '0.7566'], ['0.28', '0.8381'], ['0.42', '0.9074'], ['0.62', '0.9624'], ['0.86', '0.9972'],
];
const FORA_RET: readonly Cota[] = [
  ['0', '0.72'], ['0.035', '0.7717'], ['0.09', '0.8279'], ['0.17', '0.8797'], ['0.28', '0.9211'], ['0.42', '0.9496'], ['0.62', '0.9718'], ['0.86', '0.9972'],
];
const DENTRO_OVAL: readonly Cota[] = [
  ['0', '0.3', '0'], ['0.013', '0.4492', '0'], ['0.036', '0.5675', '0'], ['0.08', '0.654', '0'], ['0.15', '0.7388', '0.0798'], ['0.26', '0.8286', '0.4741'], ['0.44', '0.9263', '0.9098'], ['0.7', '0.9862', '1'],
];
const DENTRO_RET: readonly Cota[] = [
  ['0', '0.4', '0'], ['0.013', '0.5775', '0'], ['0.036', '0.7115', '0'], ['0.08', '0.7997', '0'], ['0.15', '0.8553', '0.1268'], ['0.26', '0.9017', '0.5754'], ['0.44', '0.9497', '0.9333'], ['0.7', '0.9861', '1'],
];

/** Seção pronta: posição em Z, fração da medida e recuo em mm. */
type Secao = readonly [z: string, fracao: string, recuo: string];
const porFora = (cotas: readonly Cota[]): Secao[] => [
  ...cotas.map(([t, f]): Secao => [`A * ${t}`, f, '0']),
  ['A - e * 0.45', '1', '0'], ['A - e * 0.18', '1', 'e * 0.08'], ['A - e * 0.04', '1', 'e * 0.24'], ['A', '1', 'e * 0.45'],
];
/** Por dentro, do fundo `zF` até a borda, que abre no topo para dar o canto redondo do lado de dentro. */
const porDentro = (cotas: readonly Cota[]): Secao[] => [
  ...cotas.map(([t, f, r]): Secao => [`zF + (A - zF) * ${t}`, f, `e * ${r}`]),
  ['A - e * 0.55', '1', 'e'], ['A - e * 0.25', '1', 'e * 0.92'], ['A - e * 0.06', '1', 'e * 0.75'], ['A + 0.5', '1', 'e * 0.5'],
];

const naOval = (secoes: readonly Secao[]): SecaoForma[] => secoes.map(([posicao, f, r]) => ({ posicao, perfil: elipse(`L / 2 * ${f} - ${r}`, `P / 2 * ${f} - ${r}`) }));
const naRetangular = (secoes: readonly Secao[], raio: string): SecaoForma[] =>
  secoes.map(([posicao, f, r]) => ({ posicao, perfil: { tipo: 'retangulo', largura: `L * ${f} - 2 * ${r}`, altura: `P * ${f} - 2 * ${r}`, raioCanto: `max(12, ${raio} - ${r})` } }));

const RAIO = 'min(L, P) * 0.17';
const OVAL = 'forma == "oval"';
const RET = 'forma == "retangular"';
const C: [string, string] = ['L / 2', 'P / 2'];

function louca(id: string, quando: string, fora: SecaoForma[], dentro: SecaoForma[]): Corpo[] {
  return [
    { ...corpo(id, 'Louça da cuba', 'corpo', { tipo: 'secoes', secoes: fora, suave: false }, [...C, '0'], CE), furar: ['furoValvula'], quando },
    { ...corpo(`${id}Vazio`, 'Cavidade da cuba', 'generico', { tipo: 'secoes', secoes: dentro, suave: false }, [...C, '0'], CE, undefined, true), quando },
  ];
}

const corpos: Corpo[] = [
  ...louca('loucaOval', OVAL, naOval(porFora(FORA_OVAL)), naOval(porDentro(DENTRO_OVAL))),
  ...louca('loucaRet', RET, naRetangular(porFora(FORA_RET), RAIO), naRetangular(porDentro(DENTRO_RET), RAIO)),
  // Válvula de clique embutida no furo do fundo: aro e tampa rentes à louça. O colarinho é da própria louça e abre o furo nela.
  corpo('furoValvula', 'Colarinho do furo da válvula', 'corpo', { tipo: 'extrusao', perfil: { tipo: 'anel', diametroExterno: '68', diametroInterno: '64', segmentos: '48' }, comprimento: 'zF + 1' }, [...C, '0'], CE),
  corpo('valvulaAro', 'Aro da válvula', 'conexao', {
    tipo: 'revolucao', angulo: '360', segmentos: '48',
    perfil: { tipo: 'poligono', pontos: [['0', '0'], ['31.9', '0'], ['31.9', '4.4'], ['31.2', '4.9'], ['26', '3.4'], ['24', '1.5'], ['0', '1.5']] },
  }, [...C, 'zF - 5'], CR),
  corpo('valvulaTampa', 'Tampa da válvula', 'tampa', {
    tipo: 'revolucao', angulo: '360', segmentos: '48',
    perfil: { tipo: 'poligono', pontos: [['0', '0'], ['22', '0'], ['22.6', '0.7'], ['22', '1.6'], ['18', '2.5'], ['10', '3.1'], ['0', '3.3']] },
  }, [...C, 'zF - 3.45'], CR),
];

// ───────────────────────── planta ─────────────────────────

const anelOval = (f: string, r: string): [string, string][] => CIRCULO.map(([c, s]) => [`L / 2 + (L / 2 * ${f} - ${r}) * ${c}`, `P / 2 + (P / 2 * ${f} - ${r}) * ${s}`]);

/** Retângulo de cantos redondos: cada quadrante do círculo vai para o canto dele. */
const anelRet = (f: string, r: string, raio: string): [string, string][] =>
  CIRCULO.map(([c, s], k) => {
    const sx = k < 8 || k >= 24 ? '1' : '-1';
    const sy = k < 16 ? '1' : '-1';
    return [`L / 2 + ${sx} * (L / 2 * ${f} - (${r}) - (${raio})) + (${raio}) * ${c}`, `P / 2 + ${sy} * (P / 2 * ${f} - (${r}) - (${raio})) + (${raio}) * ${s}`];
  });

const valvulaPlanta: Primitivo2D[] = [{ tipo: 'circulo', centro: C, raio: '32' }, { tipo: 'circulo', centro: C, raio: '22' }];

const simbolos: Simbolo2D[] = [
  { ...simboloComMascara(anelOval('1', '0'), [{ tipo: 'polilinha', pontos: anelOval('1', 'e'), fechada: true }, ...valvulaPlanta]), quando: OVAL },
  { ...simboloComMascara(anelRet('1', '0', RAIO), [{ tipo: 'polilinha', pontos: anelRet('1', 'e', `max(12, ${RAIO} - e)`), fechada: true }, ...valvulaPlanta]), id: 'planta_ret', quando: RET },
];

export const FAMILIA_CUBA_APOIO: Familia = {
  ...nova({
    id: 'fam_cuba_apoio',
    nome: 'Cuba de apoio',
    categoria: 'loucas',
    disciplina: 'hidrossanitario',
    descricao: 'Cuba de louça para apoiar sobre a bancada, redonda, oval, quadrada ou retangular, com parede fina, borda arredondada, pé estreito e válvula de clique cromada. A saída de esgoto desce pelo tampo; a torneira é colocada à parte.',
    etiqueta: 'louca',
    parametros: [
      enumerado('forma', 'Forma', 'oval', [['oval', 'Redonda ou oval'], ['retangular', 'Quadrada ou retangular']]),
      comprimento('L', 'Largura', 400, 300, 600, 5),
      comprimento('P', 'Profundidade', 400, 260, 500, 5),
      comprimento('A', 'Altura', 140, 90, 200, 5),
      comprimento('e', 'Espessura da parede', 9, 6, 14, 1), // CONFERIR: estimativa
      derivado('zF', 'Altura do fundo por dentro', 'e + 7'),
    ],
    pecas: [{ ...bloco('nominal', 'Caixa nominal', '0', '0', '0', 'L', 'P', 'A', CE), detalhe3d: ['grosso'] }],
    tipos: [
      { id: 'redonda40', nome: 'Redonda Ø 400 × 140', valores: { forma: 'oval', L: 400, P: 400, A: 140 } },
      { id: 'redonda35', nome: 'Redonda Ø 350 × 130', valores: { forma: 'oval', L: 350, P: 350, A: 130 } },
      { id: 'oval50', nome: 'Oval 500 × 380 × 135', valores: { forma: 'oval', L: 500, P: 380, A: 135 } },
      { id: 'quadrada40', nome: 'Quadrada 400 × 400 × 130', valores: { forma: 'retangular', L: 400, P: 400, A: 130 } },
      { id: 'retangular40', nome: 'Retangular 400 × 300 × 140', valores: { forma: 'retangular', L: 400, P: 300, A: 140 } },
    ],
    tipoPadrao: 'redonda40',
  }),
  corpos,
  corposSubstituemPecas3d: true,
  ligacoes: [
    { id: 'esgoto', nome: 'Saída de esgoto', dominio: 'esgoto', sistema: 'Esgoto primário', secao: 'redonda', posicao: ['L / 2', 'P / 2', '0'], direcao: ['0', '0', '-1'], diametro: '40', fluxo: 'saida' },
  ],
  simbolos,
  ifc: { classe: 'IFCSANITARYTERMINAL' },
};

/** Cubas de apoio (louça). */
export const CUBAS_APOIO: Familia[] = [FAMILIA_CUBA_APOIO];
