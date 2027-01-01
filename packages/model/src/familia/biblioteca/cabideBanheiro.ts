import type { Familia, Parametro } from '../tipos.ts';
import type { Corpo, Ponto2, Ponto3 } from '../tiposCorpo.ts';
import type { Primitivo2D } from '../tiposRepresentacao.ts';
import { corpo } from './mepCorposComum.ts';
import { bloco, comprimento, derivado, enumerado, inteiro, nova } from './novosApoio.ts';

/*
 * Cabides de parede para toalha e roupão, em metal cromado, na mesma linha da papeleira (canopla redonda na parede).
 *
 * Cabide simples e duplo: Deca, linha Disco, modelos 2060.C.DSC (57 × 45 × 44 mm) e 2062.C.DSC (100 × 46 mm, canopla de 44 mm,
 * ganchos de 40 mm). Essas medidas e o desenho (canopla em disco, haste e ganchos de tubo com cantos em meia-esquadria) são da
 * ficha do fabricante; a haste de 9,7 mm, a canopla de 10,4 mm e a altura do eixo foram tiradas na escala do desenho da ficha.
 *
 * Cabideiro com vários ganchos: Furkin, "Cabideiro Metal Cromado Parede Quatro Ganchos", 500 mm de largura (medida do anúncio).
 * O anúncio dá 70 mm de altura, que não fecha com a foto: as demais medidas (altura, profundidade, canopla em sino, barra e
 * ganchos em J) são ESTIMATIVA pela proporção da foto.
 *
 * Medidas em mm; a PAREDE fica em y = P e a base da peça em `hInst`.
 */

const PARA_FRENTE: Ponto3 = ['90', '0', '0'];

/** Parâmetro de acabamento: o valor é o id do material, lido direto pelos corpos. */
export const ACAB_METAL = 'acab';
export const acabamentoMetal = (): Parametro =>
  enumerado(ACAB_METAL, 'Acabamento do metal', 'comp_cromado', [['comp_cromado', 'Cromado'], ['comp_inox_escovado', 'Escovado'], ['comp_preto_fosco', 'Preto fosco'], ['comp_laton', 'Dourado']]);

/** Diâmetro do tubo dos cabides e da saboneteira. */
export const TUBO = 9.7;
/** Espessura da canopla em disco. */
export const DISCO = 10.4;

export const girado = (id: string, nome: string, pontos: Ponto2[], origem: Ponto3, rotacao: Ponto3 | undefined, material = ACAB_METAL, segmentos = '48'): Corpo =>
  corpo(id, nome, 'conexao', { tipo: 'revolucao', perfil: { tipo: 'poligono', pontos }, angulo: '360', segmentos }, origem, material, rotacao);

/** Canopla em disco encostada na parede, com a quina da frente quebrada e a luva curta que recebe a haste. */
export function canoplaDisco(id: string, x: string, z: string, diametro: string, espessura = DISCO): Corpo[] {
  const r = `${diametro} / 2`;
  const luva = TUBO / 2 + 0.35;
  return [
    girado(id, 'Canopla de parede', [['0', '0'], [`${r} - 0.5`, '0'], [r, '0.5'], [r, `${espessura - 1.2}`], [`${r} - 0.35`, `${espessura - 0.35}`], [`${r} - 1.2`, `${espessura}`], ['0', `${espessura}`]], [x, 'P', z], PARA_FRENTE, ACAB_METAL, '64'),
    girado(`${id}Luva`, 'Luva da haste', [['0', `${espessura - 1}`], [`${luva}`, `${espessura - 1}`], [`${luva}`, `${espessura + 9.6}`], [`${luva - 0.4}`, `${espessura + 10}`], ['0', `${espessura + 10}`]], [x, 'P', z], PARA_FRENTE, ACAB_METAL, '32'),
  ];
}

/** Tubo por um percurso; sem raio, os cantos ficam em meia-esquadria, como no produto. */
export const tubo = (id: string, nome: string, pontos: Ponto3[], diametro: string, raios?: string[], segmentos = '32'): Corpo =>
  corpo(id, nome, 'tubo', {
    tipo: 'varredura', perfil: { tipo: 'circulo', diametro, segmentos },
    caminho: { pontos, ...(raios ? { raios, segmentosPorCurva: '14' } : {}) },
  }, ['0', '0', '0'], ACAB_METAL);

const linha = (x0: string, y0: string, x1: string, y1: string): Primitivo2D => ({ tipo: 'linha', de: [x0, y0], ate: [x1, y1] });
const retangulo = (x0: string, y0: string, x1: string, y1: string): Primitivo2D => ({ tipo: 'mascara', pontos: [[x0, y0], [x1, y0], [x1, y1], [x0, y1]], borda: true });

// ───────────────────────── simples e duplo ─────────────────────────

const R = TUBO / 2;
const SIMPLES = 'modelo == "simples"';
const DUPLO = 'modelo == "duplo"';
const ZC = '(hInst + dC / 2)';
const TOPO = 'hInst + A';

const CORPOS_CABIDE: Corpo[] = [
  ...canoplaDisco('canopla', 'W / 2', ZC, 'dC'),
  { ...tubo('ganchoSimples', 'Haste com gancho', [['W / 2', `P - ${DISCO - 1}`, ZC], ['W / 2', `${R}`, ZC], ['W / 2', `${R}`, TOPO]], `${TUBO}`), quando: SIMPLES },
  { ...tubo('hasteDuplo', 'Haste', [['W / 2', `P - ${DISCO - 1}`, ZC], ['W / 2', `${R}`, ZC]], `${TUBO}`), quando: DUPLO },
  { ...tubo('ganchoDuplo', 'Barra com dois ganchos', [[`${R}`, `${R}`, TOPO], [`${R}`, `${R}`, ZC], [`W - ${R}`, `${R}`, ZC], [`W - ${R}`, `${R}`, TOPO]], `${TUBO}`), quando: DUPLO },
];

export const FAMILIA_CABIDE_BANHEIRO: Familia = {
  ...nova({
    id: 'fam_cabide_banheiro',
    nome: 'Cabide de banheiro',
    categoria: 'loucas',
    disciplina: 'arquitetura',
    descricao: 'Cabide de parede para toalha e roupão, com um ou dois ganchos de tubo e canopla em disco. No modelo simples a largura é a da canopla. A parede fica em y = P; a altura de instalação é a da base da peça.',
    hospedagem: 'parede',
    etiqueta: 'louca',
    parametros: [
      comprimento('L', 'Largura', 44, 40, 200, 1),
      comprimento('P', 'Profundidade', 45, 38, 80, 1),
      comprimento('A', 'Altura', 57, 54, 90, 1),
      comprimento('hInst', 'Altura de instalação', 1650, 900, 2100, 10),
      enumerado('modelo', 'Modelo', 'simples', [['simples', 'Simples (1 gancho)'], ['duplo', 'Duplo (2 ganchos)']]),
      acabamentoMetal(),
      derivado('dC', 'Diâmetro da canopla', `${SIMPLES} ? min(L, 50) : 44`),
      derivado('W', 'Largura da peça', `${SIMPLES} ? dC : max(L, 60)`),
    ],
    pecas: [{ ...bloco('nominal', 'Caixa nominal', '0', '0', 'hInst', 'W', 'P', 'A', ACAB_METAL), detalhe3d: ['grosso'] }],
    tipos: [
      { id: 'simples', nome: 'Cabide simples', valores: { L: 44, P: 45, A: 57, modelo: 'simples' } },
      { id: 'duplo', nome: 'Cabide duplo 100', valores: { L: 100, P: 46, A: 57, modelo: 'duplo' } },
    ],
    tipoPadrao: 'simples',
    ifc: { classe: 'IFCFURNITURE' },
  }),
  corpos: CORPOS_CABIDE,
  corposSubstituemPecas3d: true,
  simbolos: [{
    id: 'planta', nome: 'Planta', vistas: ['planta'], plano: 'xy', substituiGeometria: true, quando: SIMPLES,
    primitivos: [retangulo('0', `P - ${DISCO}`, 'W', 'P'), linha('W / 2', `P - ${DISCO}`, 'W / 2', `${TUBO}`), { tipo: 'circulo', centro: ['W / 2', `${R}`], raio: `${R}` }],
  }, {
    id: 'plantaDuplo', nome: 'Planta do duplo', vistas: ['planta'], plano: 'xy', substituiGeometria: true, quando: DUPLO,
    primitivos: [
      retangulo('W / 2 - dC / 2', `P - ${DISCO}`, 'W / 2 + dC / 2', 'P'), linha('W / 2', `P - ${DISCO}`, 'W / 2', `${R}`), linha(`${TUBO}`, `${R}`, `W - ${TUBO}`, `${R}`),
      { tipo: 'circulo', centro: [`${R}`, `${R}`], raio: `${R}` }, { tipo: 'circulo', centro: [`W - ${R}`, `${R}`], raio: `${R}` },
    ],
  }],
};

// ───────────────────────── cabideiro com vários ganchos ─────────────────────────

/** Meio vão entre a ponta e o eixo da canopla; raio da canopla em sino; eixo da barra. */
const XS = 32;
const RS = 32;
const YB = '(P - 54)';
const ZB = `(hInst + A - ${RS})`;
/** Raio da curva do gancho em J e raio da bolinha da ponta. */
const RJ = 15;
const BOLA = 5.5;
const XG = `(${XS} + (i - 0.5) * (L - ${2 * XS}) / nGanchos)`;
const YG = `(${YB} - ${2 * RJ})`;

const PERFIL_SINO: Ponto2[] = [
  ['0', '0'], [`${RS}`, '0'], [`${RS}`, '2.4'], ['31.2', '3.6'], ['29.4', '4'], ['29', '5'], ['28.6', '9'], ['27.2', '14'], ['24.6', '19'], ['20.8', '23.5'], ['16.4', '27'], ['13', '30'], ['11.2', '33.5'],
  ['10.6', '37'], ['11.2', '38.6'], ['11.2', '40.6'], ['10', '42'], ['10', '43.6'], ['11.4', '46'], ['12', '50'], ['12', '55'], ['11', '59.4'], ['8.6', '62.6'], ['5', '64.6'], ['0', '65.2'],
];
/** Pontal da barra: anel, pescoço e botão (v cresce para dentro, a partir da ponta). */
const PERFIL_PONTAL: Ponto2[] = [['0', '0'], ['6', '0'], ['8.2', '1'], ['9', '2.8'], ['9', '7.6'], ['8', '9.6'], ['6.2', '11'], ['6.2', '13'], ['7.6', '14'], ['7.6', '17'], ['0', '17']];

const CORPOS_CABIDEIRO: Corpo[] = [
  ...([['E', `${XS}`, 'esquerda'], ['D', `L - ${XS}`, 'direita']] as const).map(([s, x, lado]) => girado(`canopla${s}`, `Canopla ${lado}`, PERFIL_SINO, [x, 'P', ZB], PARA_FRENTE)),
  tubo('barra', 'Barra', [['14', YB, ZB], ['L - 14', YB, ZB]], '10'),
  girado('pontalE', 'Pontal esquerdo', PERFIL_PONTAL, ['0', YB, ZB], ['0', '90', '0'], ACAB_METAL, '32'),
  girado('pontalD', 'Pontal direito', PERFIL_PONTAL, ['L', YB, ZB], ['0', '-90', '0'], ACAB_METAL, '32'),
  {
    ...tubo('gancho', 'Gancho em J', [[XG, YB, `${ZB} - 2`], [XG, YB, 'hInst + 3'], [XG, YG, 'hInst + 3'], [XG, YG, `hInst + ${RJ + 8}`]], '6', [`${RJ - 0.1}`, `${RJ - 0.1}`], '20'),
    repetir: 'nGanchos',
  },
  {
    ...girado('bolinha', 'Ponta esférica do gancho', [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map((k): Ponto2 => {
      const a = (Math.PI * k) / 10 - Math.PI / 2;
      return [`${Math.abs(BOLA * Math.cos(a)).toFixed(3)}`, `${(BOLA * Math.sin(a)).toFixed(3)}`]; // units-ok: perfil literal em mm
    }), [XG, YG, `hInst + ${RJ + 11}`], undefined, ACAB_METAL, '24'),
    repetir: 'nGanchos',
  },
];

export const FAMILIA_CABIDEIRO_GANCHOS: Familia = {
  ...nova({
    id: 'fam_cabideiro_ganchos',
    nome: 'Cabideiro de parede com ganchos',
    categoria: 'loucas',
    disciplina: 'arquitetura',
    descricao: 'Barra de metal entre duas canoplas, com ganchos em J para toalhas e roupões. O número de ganchos é livre e eles se dividem por igual na barra. A parede fica em y = P; a altura de instalação é a da base dos ganchos.',
    hospedagem: 'parede',
    etiqueta: 'louca',
    parametros: [
      comprimento('L', 'Largura', 500, 300, 900, 10),
      comprimento('P', 'Profundidade', 92, 92, 120, 1),
      comprimento('A', 'Altura', 120, 105, 170, 5),
      comprimento('hInst', 'Altura de instalação', 1600, 900, 2100, 10),
      inteiro('nGanchos', 'Ganchos', 4, 2, 8),
      acabamentoMetal(),
    ],
    pecas: [{ ...bloco('nominal', 'Caixa nominal', '0', '0', 'hInst', 'L', 'P', 'A', ACAB_METAL), detalhe3d: ['grosso'] }],
    tipos: [
      { id: 'g4', nome: 'Cabideiro 500 (4 ganchos)', valores: { L: 500, nGanchos: 4 } },
      { id: 'g3', nome: 'Cabideiro 400 (3 ganchos)', valores: { L: 400, nGanchos: 3 } },
      { id: 'g6', nome: 'Cabideiro 700 (6 ganchos)', valores: { L: 700, nGanchos: 6 } },
    ],
    tipoPadrao: 'g4',
    ifc: { classe: 'IFCFURNITURE' },
  }),
  corpos: CORPOS_CABIDEIRO,
  corposSubstituemPecas3d: true,
  simbolos: [{
    id: 'planta', nome: 'Planta', vistas: ['planta'], plano: 'xy', substituiGeometria: true,
    primitivos: [
      ...[`${XS}`, `L - ${XS}`].flatMap((x) => [retangulo(`${x} - ${RS - 6}`, 'P - 6', `${x} + ${RS - 6}`, 'P'), linha(`${x} - 9`, 'P - 6', `${x} - 9`, `${YB} + 5`), linha(`${x} + 9`, 'P - 6', `${x} + 9`, `${YB} + 5`)]),
      retangulo('0', `${YB} - 5`, 'L', `${YB} + 5`),
      ...[1, 2, 3, 4, 5, 6, 7, 8].map((k): Primitivo2D => {
        const x = `(${XS} + (min(${k}, nGanchos) - 0.5) * (L - ${2 * XS}) / nGanchos)`;
        return linha(x, `${YB} - 5`, x, `${YG} - ${BOLA}`);
      }),
    ],
  }],
};

export const CABIDES_BANHEIRO: readonly Familia[] = [FAMILIA_CABIDE_BANHEIRO, FAMILIA_CABIDEIRO_GANCHOS];
