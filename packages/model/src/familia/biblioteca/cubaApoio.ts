import type { Familia } from '../tipos.ts';
import type { Corpo } from '../tiposCorpo.ts';
import type { Primitivo2D, Simbolo2D } from '../tiposRepresentacao.ts';
import { derivado } from './geralApoio.ts';
import { CUBA_OVAL_FACES, CUBA_OVAL_VERTICES, CUBA_RET_FACES, CUBA_RET_VERTICES } from './loucasMalha.ts';
import { CE, corpo, CR } from './mepCorposComum.ts';
import { simboloComMascara } from './mepCorposLoucas.ts';
import { bloco, comprimento, enumerado, nova } from './novosApoio.ts';

/*
 * Cuba de apoio de louça para bancada de banheiro ou lavabo. A louça é uma casca de parede fina (colagem de barbotina): por
 * fora sobe do pé até a borda, por dentro desce até o fundo e fecha no furo da válvula.
 * O corpo é uma malha de controle pronta (`loucasMalha.ts`) que estica com L, P e A; não há recorte, então a peça aparece na hora.
 *
 * Produto seguido no desenho, visto em foto e ficha em 31/12/2026: linha Deca Slim (parede quase em pé e borda fina), redonda
 * 403 × 404 × 140 (L.12040), oval 503 × 299 × 140 (L.14050), retangular 403 × 304 × 140 (L.13040) e quadrada 400 × 400 × 130
 * (L.11040). ESTIMATIVAS (conferir): a redonda de 350, a espessura da parede, a curva do fundo e a válvula de 1 1/4" com tampa
 * de clique.
 */

/** Círculo unitário em 32 pontos (dado fixo), um quadrante por linha, para o desenho em planta. */
const CIRCULO: ReadonlyArray<readonly [string, string]> = [
  ['1', '0'], ['0.98079', '0.19509'], ['0.92388', '0.38268'], ['0.83147', '0.55557'], ['0.70711', '0.70711'], ['0.55557', '0.83147'], ['0.38268', '0.92388'], ['0.19509', '0.98079'],
  ['0', '1'], ['-0.19509', '0.98079'], ['-0.38268', '0.92388'], ['-0.55557', '0.83147'], ['-0.70711', '0.70711'], ['-0.83147', '0.55557'], ['-0.92388', '0.38268'], ['-0.98079', '0.19509'],
  ['-1', '0'], ['-0.98079', '-0.19509'], ['-0.92388', '-0.38268'], ['-0.83147', '-0.55557'], ['-0.70711', '-0.70711'], ['-0.55557', '-0.83147'], ['-0.38268', '-0.92388'], ['-0.19509', '-0.98079'],
  ['0', '-1'], ['0.19509', '-0.98079'], ['0.38268', '-0.92388'], ['0.55557', '-0.83147'], ['0.70711', '-0.70711'], ['0.83147', '-0.55557'], ['0.92388', '-0.38268'], ['0.98079', '-0.19509'],
];

const RAIO = 'min(L, P) * 0.17';
const OVAL = 'forma == "oval"';
const RET = 'forma == "retangular"';
const C: [string, string] = ['L / 2', 'P / 2'];
/** Fundo por dentro e diâmetro do aro da válvula (parâmetro derivado; cobre o furo, que cresce junto com a cuba). */
const Z_FUNDO = 'A * 0.1143';
const ARO = 'aroValvula';

/** Louça em malha de controle fechada: por fora, borda, por dentro e furo da válvula, sem recorte. */
const louca = (id: string, quando: string, vertices: number[], faces: number[][]): Corpo => ({
  ...corpo(id, 'Louça da cuba', 'corpo', { tipo: 'malhaEditavel', largura: 'L', profundidade: 'P', altura: 'A', vertices, faces, subdivisao: 2 }, ['0', '0', '0'], CE), quando,
});

const corpos: Corpo[] = [
  louca('loucaOval', OVAL, CUBA_OVAL_VERTICES, CUBA_OVAL_FACES),
  louca('loucaRet', RET, CUBA_RET_VERTICES, CUBA_RET_FACES),
  // Válvula de clique assentada no fundo: aro de borda fina e tampa abaulada.
  corpo('valvulaAro', 'Aro da válvula', 'conexao', {
    tipo: 'revolucao', angulo: '360', segmentos: '48',
    perfil: { tipo: 'poligono', pontos: [['0', '-6'], [`${ARO} / 2 - 1`, '-6'], [`${ARO} / 2`, '0.6'], [`${ARO} / 2 - 0.8`, '1.5'], [`${ARO} / 2 - 3`, '2'], [`${ARO} / 2 - 6`, '1.6'], [`${ARO} / 2 - 7.5`, '0'], ['0', '0']] },
  }, [...C, Z_FUNDO], CR),
  corpo('valvulaTampa', 'Tampa da válvula', 'tampa', {
    tipo: 'revolucao', angulo: '360', segmentos: '48',
    perfil: { tipo: 'poligono', pontos: [['0', '0'], [`${ARO} / 2 - 9`, '0'], [`${ARO} / 2 - 8.6`, '1.6'], [`${ARO} / 2 - 9.4`, '2.8'], [`${ARO} / 2 - 13`, '3.8'], [`${ARO} / 4`, '4.6'], ['0', '4.9']] },
  }, [...C, `${Z_FUNDO} - 0.4`], CR),
];

// ───────────────────────── planta ─────────────────────────

/** Espessura da parede na borda, para o desenho. */
const PAREDE = '9';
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
  { ...simboloComMascara(anelOval('1', '0'), [{ tipo: 'polilinha', pontos: anelOval('1', PAREDE), fechada: true }, ...valvulaPlanta]), quando: OVAL },
  { ...simboloComMascara(anelRet('1', '0', RAIO), [{ tipo: 'polilinha', pontos: anelRet('1', PAREDE, `max(12, ${RAIO} - ${PAREDE})`), fechada: true }, ...valvulaPlanta]), id: 'planta_ret', quando: RET },
];

export const FAMILIA_CUBA_APOIO: Familia = {
  ...nova({
    id: 'fam_cuba_apoio',
    nome: 'Cuba de apoio',
    categoria: 'loucas',
    disciplina: 'hidrossanitario',
    descricao: 'Cuba de louça para apoiar sobre a bancada, redonda, oval, quadrada ou retangular, com parede fina quase em pé, borda arredondada e válvula de clique cromada. A saída de esgoto desce pelo tampo; a torneira é colocada à parte.',
    etiqueta: 'louca',
    parametros: [
      enumerado('forma', 'Forma', 'oval', [['oval', 'Redonda ou oval'], ['retangular', 'Quadrada ou retangular']]),
      comprimento('L', 'Largura', 400, 300, 600, 5),
      comprimento('P', 'Profundidade', 400, 260, 500, 5),
      comprimento('A', 'Altura', 140, 90, 200, 5),
      derivado('aroValvula', 'Diâmetro do aro da válvula', 'max(64, max(L, P) * 0.13)'),
    ],
    pecas: [{ ...bloco('nominal', 'Caixa nominal', '0', '0', '0', 'L', 'P', 'A', CE), detalhe3d: ['grosso'] }],
    tipos: [
      { id: 'redonda40', nome: 'Redonda Ø 400 × 140', valores: { forma: 'oval', L: 400, P: 400, A: 140 } },
      { id: 'redonda35', nome: 'Redonda Ø 350 × 130', valores: { forma: 'oval', L: 350, P: 350, A: 130 } },
      { id: 'oval50', nome: 'Oval 500 × 300 × 140', valores: { forma: 'oval', L: 500, P: 300, A: 140 } },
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
