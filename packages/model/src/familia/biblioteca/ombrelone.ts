import type { Familia, Peca } from '../tipos.ts';
import type { Corpo, FormaCorpo, Perfil, Ponto2 } from '../tiposCorpo.ts';
import type { Simbolo2D } from '../tiposRepresentacao.ts';
import { opcao } from './geradoresApoio.ts';
import { corpo } from './mepCorposComum.ts';
import { bloco, booleano, comprimento, derivado, enumerado, nova } from './novosApoio.ts';
import { type Copa, copaEmPlanta, coroa, e, ESTRUTURA, HASTE, METAL, OCT, parametrosCopa, PLASTICO, QUAD, TECIDO, tecido, varetas } from './ombreloneComum.ts';
import { FAMILIA_OMBRELONE_LATERAL } from './ombreloneLateral.ts';
import { FECHADO_OCT, FECHADO_QUAD } from './ombreloneMalha.gerado.ts';

/*
 * Ombrelone central (item comprado pronto): base pesada com tubo e manopla, haste, carretel de baixo que sobe por corda e polia
 * ou por manivela, coroa de cima, oito varetas com as ripas de apoio em par, copa de tecido com respiro e ponteira.
 *
 * REFERÊNCIA (páginas lidas em 01/01/2027; a proporção e a montagem seguem o primeiro desenho):
 * - wupa.com.br, Classic Garden, ficha com desenho cotado e fotos da coroa: Ø 3300, altura 2730, livre até a ponta 2060, haste
 *   Ø 48, varetas de madeira em forquilhas de aço, apoio a cerca de 47 % da vareta, pino de trava; fechado, a ponta fica a 960.
 * - casasbahia.com.br, kit de madeira de 3 m: haste Ø 38, oito varetas, altura 2780, base de concreto de 500 × 500 × 390 e 30 kg.
 * - ronchetti.com.br, quadrado de madeira: 2,0 m (alt. 2500, haste 36), 2,5 m (alt. 2500, haste 48), 3,0 m (alt. 2900, haste 48).
 * - madeiramadeira.com.br, Tahiti de alumínio: Ø 3000, altura 2550, manivela na haste.
 * ESTIMATIVA (conferir): seção das varetas, respiro, curva do tecido entre varetas, carretéis, manivela e caimento do pano fechado.
 */

const ABERTO = 'estado == "aberto"';
const FECHADO = 'estado == "fechado"';
const CX = 'L / 2';
const CY = 'P / 2';
const copa: Copa = { cx: CX, cy: CY, vareta: '18', r0: 56, quando: ABERTO };

const revolucao = (pontos: Ponto2[], segmentos = '32'): FormaCorpo => ({ tipo: 'revolucao', angulo: '360', segmentos, perfil: { tipo: 'poligono', pontos } });
const se = (c: Corpo, quando: string): Corpo => ({ ...c, quando });
const redondo = (diametro: string, segmentos = '28'): Perfil => ({ tipo: 'circulo', diametro, segmentos });

const base: Corpo[] = [
  se(corpo('baseRedonda', 'Base redonda de granilite', 'corpo', revolucao([
    ['0', '0'], ['base / 2 - 12', '0'], ['base / 2', '10'], ['base / 2', '42'], ['base / 2 - 6', '56'], ['base / 2 - 24', '68'], ['base / 2 - 70', '76'], ['60', '84'], ['0', '85'],
  ], '56'), [CX, CY, '0'], 'comp_concreto'), 'tipoBase == "redonda"'),
  se(corpo('baseQuadrada', 'Base quadrada de concreto', 'corpo', {
    tipo: 'extrusao', perfil: { tipo: 'retangulo', largura: 'base', altura: 'base', raioCanto: '28' }, comprimento: '80', arredondarArestas: '9',
  }, [CX, CY, '0'], 'comp_concreto'), 'tipoBase == "quadrada"'),
  corpo('baseFlange', 'Flange do tubo da base', 'conexao', revolucao([['0', '-4'], ['62', '-4'], ['62', '4'], ['58', '6'], ['dTubo / 2 + 4', '7'], ['dTubo / 2', '12'], ['0', '12']]), [CX, CY, '81'], METAL),
  corpo('baseParafusos', 'Parafusos da flange', 'conexao', revolucao([['0', '0'], ['7', '0'], ['7', '3'], ['5', '5.5'], ['0', '6']], '12'), [`${CX} + 49 * cos(45 + 90 * i)`, `${CY} + 49 * sin(45 + 90 * i)`, '86'], METAL),
  corpo('baseTubo', 'Tubo da base', 'tubo', { tipo: 'extrusao', perfil: { tipo: 'anel', diametroExterno: 'dTubo', diametroInterno: 'mastro + 2', segmentos: '32' }, comprimento: '310' }, [CX, CY, '85'], METAL),
  corpo('baseAnel', 'Bucha do tubo', 'conexao', { tipo: 'revolucao', angulo: '360', segmentos: '32', perfil: { tipo: 'poligono', pontos: [['0', '0'], ['dTubo / 2 + 3', '0'], ['dTubo / 2 + 3', '26'], ['dTubo / 2', '32'], ['mastro / 2 + 1', '34'], ['0', '34']] } }, [CX, CY, '372'], PLASTICO),
  // Manopla: parafuso que aperta a haste, com cabo de plástico de cinco pontas.
  corpo('manoplaParafuso', 'Parafuso da manopla', 'conexao', { tipo: 'extrusao', perfil: redondo('10', '14'), comprimento: '40' }, [`${CX} + mastro / 2`, CY, '330'], METAL, ['0', '90', '0']),
  corpo('manoplaPorca', 'Porca soldada', 'conexao', { tipo: 'extrusao', perfil: { tipo: 'poligono', pontos: [['12', '0'], ['6', '10.4'], ['-6', '10.4'], ['-12', '0'], ['-6', '-10.4'], ['6', '-10.4']] }, comprimento: '10' }, [`${CX} + dTubo / 2 - 2`, CY, '330'], METAL, ['0', '90', '0']),
  corpo('manoplaCabo', 'Manopla de aperto', 'conexao', {
    tipo: 'extrusao', comprimento: '24', arredondarArestas: '5',
    perfil: { tipo: 'contorno', externo: { tipo: 'pontos', pontos: Array.from({ length: 10 }, (_, k): Ponto2 => {
      const r = k % 2 === 0 ? 27 : 20;
      return [String(Math.round(r * Math.cos((k * Math.PI) / 5) * 100) / 100), String(Math.round(r * Math.sin((k * Math.PI) / 5) * 100) / 100)];
    }) } },
  }, [`${CX} + dTubo / 2 + 20`, CY, '330'], PLASTICO, ['0', '90', '0']),
].map((c): Corpo => (c.id === 'baseParafusos' ? { ...c, repetir: '4' } : c));

const haste: Corpo[] = [
  { ...corpo('hasteCorpo', 'Haste', 'tubo', { tipo: 'extrusao', perfil: redondo('mastro', '36'), comprimento: 'zCoroa - 80' }, [CX, CY, '90'], HASTE), variarVeio: 'cruzado' },
  // Luva da emenda: a haste vem em duas partes.
  corpo('hasteLuva', 'Luva de emenda da haste', 'conexao', revolucao([['0', '0'], ['mastro / 2 + 2', '0'], ['mastro / 2 + 2.5', '3'], ['mastro / 2 + 2.5', '77'], ['mastro / 2 + 2', '80'], ['0', '80']]), [CX, CY, 'zEmenda'], METAL),
  corpo('ponteira', 'Ponteira', 'conexao', revolucao([
    ['0', '-22'], ['38', '-22'], ['40', '-19'], ['36', '-15'], ['20', '-11'], ['13', '-3'], ['12', '5'], ['17', '12'], ['25', '22'], ['28', '33'], ['26', '44'], ['18', '54'], ['8', '60'], ['0', '61'],
  ], '28'), [CX, CY, 'A - 61'], ESTRUTURA),
];

const mecanismo: Corpo[] = [
  ...coroa('coroaCima', 'Coroa de cima', copa, 'zCoroa - 22', ESTRUTURA),
  ...coroa('carretel', 'Carretel de baixo', copa, 'zCarretel', ESTRUTURA),
  // Trava por pino, com a argola, logo abaixo do carretel.
  se(corpo('pino', 'Pino de trava', 'conexao', { tipo: 'extrusao', perfil: redondo('7', '10'), comprimento: 'mastro + 44' }, [`${CX} - mastro / 2 - 16`, CY, 'zCarretel - 46'], METAL, ['0', '90', '0']), e(ABERTO, 'abertura == "polia"')),
  se(corpo('pinoArgola', 'Argola do pino', 'conexao', { tipo: 'revolucao', perfil: redondo('3.5', '8'), angulo: '360', segmentos: '20', afastamento: '11' }, [`${CX} + mastro / 2 + 38`, CY, 'zCarretel - 46'], METAL, ['90', '0', '0']), e(ABERTO, 'abertura == "polia"')),
  // Corda da polia: dois ramos entre as coroas e a ponta que desce até o gancho.
  se({ ...corpo('cordaRamo', 'Corda da polia', 'generico', { tipo: 'extrusao', perfil: redondo('6', '8'), comprimento: 'zCoroa - zCarretel - 50' }, [`${CX} + (i == 1 ? 1 : -1) * (mastro / 2 + 6)`, CY, 'zCarretel + 10'], 'comp_offwhite'), repetir: '2' }, e(ABERTO, 'abertura == "polia"')),
  se(corpo('cordaPonta', 'Ponta da corda', 'generico', {
    tipo: 'varredura', perfil: redondo('6', '8'),
    caminho: { suave: true, segmentosPorCurva: '5', pontos: [
      ['0', '-4', 'zCarretel - 20'], ['0', '-9', 'zCarretel - 120'], ['0', '-5', '1420'], ['0', '-9', '1300'], ['12', '-13', '1200'], ['20', '-11', '1130'], ['9', '-12', '1085'], ['-6', '-12', '1130'], ['-3', '-14', '1215'], ['2', '-16', '1290'],
    ] },
  }, [CX, `${CY} - mastro / 2`, '0'], 'comp_offwhite'), e(ABERTO, 'abertura == "polia"')),
  se(corpo('gancho', 'Gancho da corda', 'conexao', { tipo: 'extrusao', perfil: { tipo: 'retangulo', largura: '14', altura: '16', raioCanto: '5' }, comprimento: '96', arredondarArestas: '4' }, [CX, `${CY} - mastro / 2 - 6`, '1252'], METAL), 'abertura == "polia"'),
  // Manivela: caixa presa na haste, eixo, braço e punho.
  se(corpo('manivelaCaixa', 'Caixa da manivela', 'conexao', { tipo: 'extrusao', perfil: { tipo: 'retangulo', largura: 'mastro + 16', altura: 'mastro + 24', raioCanto: 'mastro / 2' }, comprimento: '120', arredondarArestas: '7' }, [CX, `${CY} - 4`, '1180'], PLASTICO), 'abertura == "manivela"'),
  se(corpo('manivelaBraco', 'Manivela', 'conexao', {
    tipo: 'varredura', perfil: redondo('11', '12'),
    caminho: { pontos: [['0', '0', '0'], ['0', '-34', '0'], ['0', '-44', '-105'], ['0', '-54', '-105']], raios: ['8', '8'], segmentosPorCurva: '5' },
  }, [CX, `${CY} - mastro / 2 - 12`, '1242'], METAL), 'abertura == "manivela"'),
  se(corpo('manivelaPunho', 'Punho da manivela', 'conexao', revolucao([['0', '0'], ['9', '0'], ['12', '8'], ['13', '32'], ['10', '58'], ['6', '62'], ['0', '63']], '20'), [CX, `${CY} - mastro / 2 - 62`, '1137'], PLASTICO, ['90', '0', '0']), 'abertura == "manivela"'),
];

const malhaFechada = (id: string, m: typeof FECHADO_OCT, quando: string): Corpo => ({
  ...corpo(id, 'Copa fechada', 'estofado', { tipo: 'malhaEditavel', largura: '320', profundidade: '320', altura: 'rMax * 0.985', vertices: m.vertices, faces: m.faces, vincos: m.vincos, subdivisao: 1 },
    [`${CX} - 160`, `${CY} - 160`, 'zCoroa + 12 - rMax * 0.985'], TECIDO), quando: e(FECHADO, quando),
});
/** Comprimento de cada vareta: na quadrada, as quatro dos cantos são mais longas. */
const rFechada = `(${QUAD} && i - 2 * floor(i / 2) == 1 ? rMax * 0.7071 : rMax)`;
const fechado: Corpo[] = [
  malhaFechada('fechadoOct', FECHADO_OCT, OCT),
  malhaFechada('fechadoQuad', FECHADO_QUAD, QUAD),
  se(corpo('fitaAmarrar', 'Fita de amarrar', 'estofado', { tipo: 'revolucao', angulo: '360', segmentos: '40', afastamento: '70', perfil: { tipo: 'retangulo', largura: '4', altura: '34', raioCanto: '1.5' } }, [CX, CY, 'zCoroa + 12 - rMax * 0.985 * (forma == "quadrado" ? 0.527 : 0.601) - 17'], TECIDO), FECHADO),
  { ...corpo('varetaFechada', 'Vareta fechada', 'generico', { tipo: 'extrusao', perfil: { tipo: 'retangulo', largura: '24', altura: '18', raioCanto: '3' }, comprimento: `${rFechada} - 40`, chanfrarArestas: '2' },
    [`${CX} + (mastro / 2 + 12) * cos(45 * (i - 1))`, `${CY} + (mastro / 2 + 12) * sin(45 * (i - 1))`, `zCoroa - ${rFechada}`], ESTRUTURA, ['0', '0', '45 * (i - 1)']), repetir: '8', quando: FECHADO, variarVeio: 'cruzado' },
  se(corpo('carretelFechado', 'Carretel de baixo', 'conexao', revolucao([['0', '0'], ['34', '0'], ['39', '6'], ['39', '40'], ['34', '46'], ['0', '46']]), [CX, CY, 'zCoroa - rMax * (forma == "quadrado" ? 0.69 : 0.97)'], ESTRUTURA), FECHADO),
];

const nominal: Peca = {
  ...bloco('nominal', 'Ombrelone central (comprado pronto)', `${ABERTO} ? 0 : (L - base) / 2`, `${ABERTO} ? 0 : (P - base) / 2`, '0', `${ABERTO} ? L : base`, `${ABERTO} ? P : base`, 'A', TECIDO),
};

const quadradoPlanta = (m: string): Array<[string, string]> => [[`${CX} - ${m}`, `${CY} - ${m}`], [`${CX} + ${m}`, `${CY} - ${m}`], [`${CX} + ${m}`, `${CY} + ${m}`], [`${CX} - ${m}`, `${CY} + ${m}`]];
/** Planta: copa tracejada, sem máscara (a mesa fica embaixo), base em linha cheia e haste no meio. */
const planta = (id: string, aberto: boolean, redonda: boolean): Simbolo2D => ({
  id, nome: 'Planta', vistas: ['planta'], plano: 'xy', substituiGeometria: true,
  quando: e(aberto ? ABERTO : FECHADO, `tipoBase == "${redonda ? 'redonda' : 'quadrada'}"`),
  primitivos: [
    ...(aberto ? copaEmPlanta(CX, CY) : [{ tipo: 'circulo' as const, centro: [CX, CY] as Ponto2, raio: '110', tracejado: true }]),
    redonda ? { tipo: 'circulo', centro: [CX, CY], raio: 'base / 2' } : { tipo: 'polilinha', pontos: quadradoPlanta('base / 2'), fechada: true },
    { tipo: 'circulo', centro: [CX, CY], raio: 'dTubo / 2' },
  ],
});

export const FAMILIA_OMBRELONE: Familia = {
  ...nova({
    id: 'fam_ombrelone',
    nome: 'Ombrelone central',
    categoria: 'decoracao',
    descricao: 'Ombrelone de haste central, redondo de oito gomos ou quadrado, com varetas de madeira ou alumínio, respiro no alto da copa, abertura por corda e polia ou por manivela e base de concreto ou granilite com tubo e manopla. Aberto ou fechado. Item comprado pronto.',
    parametros: [
      comprimento('L', 'Largura da copa', 3000, 1800, 4000, 50),
      comprimento('P', 'Profundidade da copa', 3000, 1800, 4000, 50),
      comprimento('A', 'Altura total', 2700, 2300, 3200, 10),
      enumerado('estado', 'Estado', 'aberto', [['aberto', 'Aberto'], ['fechado', 'Fechado']]),
      ...parametrosCopa('L', 'P', 'A - 100'),
      booleano('aba', 'Aba na borda da copa', false),
      enumerado('abertura', 'Abertura', 'polia', [['polia', 'Corda, polia e pino'], ['manivela', 'Manivela']]),
      opcao(ESTRUTURA, 'Varetas e coroas', 'comp_carvalho', [['comp_carvalho', 'Madeira clara'], ['comp_freijo', 'Madeira castanha'], ['comp_branco', 'Alumínio branco'], ['comp_grafite', 'Alumínio grafite']]),
      opcao(HASTE, 'Haste', 'comp_carvalho', [['comp_carvalho', 'Madeira clara'], ['comp_freijo', 'Madeira castanha'], ['comp_aluminio', 'Alumínio polido'], ['comp_branco', 'Alumínio branco'], ['comp_grafite', 'Alumínio grafite']]),
      comprimento('mastro', 'Diâmetro da haste', 48, 36, 60, 1),
      enumerado('tipoBase', 'Base', 'redonda', [['redonda', 'Redonda de granilite'], ['quadrada', 'Quadrada de concreto']]),
      comprimento('base', 'Tamanho da base', 500, 400, 700, 10),
      derivado('dTubo', 'Diâmetro do tubo da base', 'mastro + 9'),
      derivado('zEmenda', 'Altura da emenda da haste', 'min(A * 0.56, zPonta - 260)'),
      derivado('rMax', 'Comprimento da vareta mais longa', 'max(L, P) / 2 * (forma == "quadrado" ? 1.41421 : 1)'),
    ],
    pecas: [nominal],
    conectores: [],
    tipos: [
      { id: 'redondo300', nome: 'Redondo Ø 3,0 m, madeira', valores: {} },
      { id: 'redondo240', nome: 'Redondo Ø 2,4 m, madeira, com aba', valores: { L: 2400, P: 2400, A: 2400, mastro: 38, base: 450, aba: true, tecido: 'comp_roupa_azul' } },
      { id: 'quadrado250', nome: 'Quadrado 2,5 × 2,5 m, madeira', valores: { L: 2500, P: 2500, A: 2600, forma: 'quadrado', estrutura: 'comp_freijo', haste: 'comp_freijo', tipoBase: 'quadrada', tecido: 'comp_tecido_linho' } },
      { id: 'aluminio300', nome: 'Redondo Ø 3,0 m, alumínio com manivela', valores: { A: 2550, mastro: 38, abertura: 'manivela', estrutura: 'comp_grafite', haste: 'comp_grafite', tecido: 'comp_roupa_cinza', tipoBase: 'quadrada' } },
      { id: 'fechado300', nome: 'Redondo Ø 3,0 m, madeira, fechado', valores: { estado: 'fechado' } },
    ],
    tipoPadrao: 'redondo300',
  }),
  corpos: [...base, ...haste, ...mecanismo, ...varetas(copa), ...tecido(copa, 'aba'), ...fechado],
  corposSubstituemPecas3d: true,
  simbolos: [planta('plantaAR', true, true), planta('plantaAQ', true, false), planta('plantaFR', false, true), planta('plantaFQ', false, false)],
  ifc: { classe: 'IFCBUILDINGELEMENTPROXY' },
};

/** Ombrelones de quintal e piscina. */
export const OMBRELONES: readonly Familia[] = [FAMILIA_OMBRELONE, FAMILIA_OMBRELONE_LATERAL];
