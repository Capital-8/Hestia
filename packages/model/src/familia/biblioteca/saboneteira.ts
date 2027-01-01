import type { Familia } from '../tipos.ts';
import type { Corpo, Ponto2, Ponto3 } from '../tiposCorpo.ts';
import { ACAB_METAL, acabamentoMetal, canoplaDisco, DISCO, girado, TUBO, tubo } from './cabideBanheiro.ts';
import { corpo } from './mepCorposComum.ts';
import { bloco, booleano, comprimento, derivado, enumerado, nova } from './novosApoio.ts';
import { FAMILIA_DISPENSER_SABONETE } from './saboneteiraDispenser.ts';

/*
 * Saboneteira de parede para sabonete em barra, na mesma linha da papeleira e do cabide.
 *
 * Modelo de duas hastes: Deca, linha Disco, 2010.C.DSC (146 × 105 × 44 mm, canoplas de 44 mm a 102 mm entre eixos). Tubo em U com
 * cantos em meia-esquadria e prato de resina com abas apoiadas nas hastes e três rasgos de escoamento. As cotas são da ficha do
 * fabricante; o perfil do prato e os rasgos foram tirados na escala do desenho da ficha.
 *
 * Modelo de prato de vidro: Lorenzetti, linha Loren Luna C41 (128 × 125 × 71 mm, metal e vidro; medidas da loja Telhanorte), com
 * o disco liso da Loren Round C60. Disco deslocado para a esquerda, haste que desce e passa por baixo do vidro, botão que prende
 * o vidro e rebaixo fosco. Diâmetro do disco, espessura do vidro, haste e rebaixo são ESTIMATIVA pela foto.
 *
 * Medidas em mm; a PAREDE fica em y = P e a base da peça em `hInst`.
 */

const PARA_FRENTE: Ponto3 = ['90', '0', '0'];
const VIDRO = 'mat_vidro_incolor';
const FOSCO = 'comp_lampada_vidro_fosco';
const R = TUBO / 2;
const se = (quando: string, corpos: Corpo[]): Corpo[] => corpos.map((c) => ({ ...c, quando: c.quando === undefined ? quando : `${quando} && ${c.quando}` }));

// ───────────────────────── duas hastes ─────────────────────────

const HASTES = 'modelo == "hastes"';
const COM_VIDRO = 'modelo == "vidro"';
const Z1 = '(hInst + dC / 2)';
/** Distância da borda ao eixo da haste, à face de fora e à face de dentro da parede do prato. */
const XB = '(dC / 2)';
const XO = `${XB} + 6.5`;
const XI = `${XB} + 12.3`;
const Y_PRATO = `(${TUBO} + 0.2)`;
const C_PRATO = `(P - ${TUBO} - 13.2)`;
/** Alturas do prato em relação ao eixo das hastes. */
const ZT = 11.3;
const ZL = 5;
const ZF = -9;
const ZI = -14.2;

const secaoPrato = (): Ponto2[] => {
  const lado = (x: string): string => `L - (${x})`;
  const e: Ponto2[] = [[`${XB} - ${R}`, `${ZL}`], [`${XB} - ${R}`, `${ZT}`], [XI, `${ZT}`], [XI, `${ZF}`]];
  const baixo: Ponto2[] = [[XO, `${ZI}`], [XO, `${ZL}`]];
  const espelha = (p: Ponto2): Ponto2 => [lado(p[0]), p[1]];
  return [...baixo, ...e, ...[...e].reverse().map(espelha), ...[...baixo].reverse().map(espelha)].reverse();
};

const sabonete = (x: string, y: string, z: string, w: string, d: string): Corpo => ({
  ...corpo('sabonete', 'Sabonete', 'generico', { tipo: 'extrusao', perfil: { tipo: 'retangulo', largura: w, altura: d, raioCanto: `(${d}) * 0.42` }, comprimento: '22', arredondarArestas: '7' }, [x, y, z], 'comp_offwhite'),
  quando: 'sabao',
});

const CORPOS_HASTES: Corpo[] = [
  ...canoplaDisco('canoplaE', XB, Z1, 'dC'),
  ...canoplaDisco('canoplaD', `L - ${XB}`, Z1, 'dC'),
  tubo('suporte', 'Suporte de tubo em U', [[XB, `P - ${DISCO - 1}`, Z1], [XB, `${R}`, Z1], [`L - ${XB}`, `${R}`, Z1], [`L - ${XB}`, `P - ${DISCO - 1}`, Z1]], `${TUBO}`),
  corpo('pratoHastes', 'Prato de encaixe', 'corpo', { tipo: 'extrusao', perfil: { tipo: 'poligono', pontos: secaoPrato(), raioCanto: '1.2' }, comprimento: C_PRATO, arredondarArestas: '0.6' }, ['0', `${Y_PRATO} + ${C_PRATO}`, Z1], 'prato', PARA_FRENTE),
  {
    ...corpo('rasgo', 'Rasgo de escoamento', 'generico', { tipo: 'extrusao', perfil: { tipo: 'retangulo', largura: `L - 2 * (${XI}) - 14`, altura: '4.6', raioCanto: '2.2' }, comprimento: '9.05' }, ['L / 2', `${Y_PRATO} + ${C_PRATO} * i / 4`, `${Z1} - 18`], 'prato', undefined, true),
    repetir: '3',
  },
  sabonete('L / 2', `${Y_PRATO} + ${C_PRATO} / 2`, `${Z1} ${ZF} + 0.2`, `min(80, L - 2 * (${XI}) - 7)`, `min(50, ${C_PRATO} * 0.62)`),
];

// O vazio corta todo sólido que toca: o rasgo e o rebaixo param antes do sabonete, e o fundo fosco fica logo abaixo do rebaixo.

// ───────────────────────── prato de vidro ─────────────────────────

/** Borda de trás do vidro, eixo do disco e da haste, altura e espessura do vidro. */
const YV = '(P - 19)';
const XD = '(L * 0.25)';
const ESP_DISCO = 17;
const HASTE_V = 8.6;
const ZV = HASTE_V + 0.2;
const ESP_V = 8;
const Y_BOTAO = `${YV} * 0.62`;
const XR = 'L * 0.57';
const YR = `${YV} * 0.45`;
const DR = '(min(L, P) * 0.5)';

/** Vidro: elipse da largura toda, cortada reta junto à parede (a corda fica a 48° do eixo). */
const contornoVidro = (): Ponto2[] => {
  const pontos: Ponto2[] = [];
  for (let k = 0; k <= 46; k++) {
    const a = ((132 + 6 * k) * Math.PI) / 180;
    pontos.push([`L * ${(0.5 + 0.5 * Math.cos(a)).toFixed(5)}`, `${YV} * ${((1 + Math.sin(a)) / 1.74314).toFixed(5)}`]); // units-ok: fração da medida
  }
  return pontos;
};

const CORPOS_VIDRO: Corpo[] = [
  girado('disco', 'Canopla de parede', [['0', '0'], ['dV / 2 - 0.5', '0'], ['dV / 2', '0.5'], ['dV / 2', `${ESP_DISCO - 1.6}`], ['dV / 2 - 0.5', `${ESP_DISCO - 0.5}`], ['dV / 2 - 1.6', `${ESP_DISCO}`], ['0', `${ESP_DISCO}`]], [XD, 'P', 'hInst + H - dV / 2'], PARA_FRENTE, ACAB_METAL, '64'),
  tubo('hasteVidro', 'Haste do prato', [[XD, 'P - 9', 'hInst + H - dV + 4'], [XD, 'P - 9', `hInst + ${HASTE_V / 2}`], [XD, `${Y_BOTAO} - 14`, `hInst + ${HASTE_V / 2}`]], `${HASTE_V}`, ['9']),
  girado('pontaHaste', 'Ponta da haste', [['0', '0'], [`${HASTE_V / 2}`, '0'], [`${HASTE_V / 2 - 0.4}`, '1.6'], ['2.8', '3.1'], ['1.4', '3.8'], ['0', '4']], [XD, `${Y_BOTAO} - 13.9`, `hInst + ${HASTE_V / 2}`], PARA_FRENTE, ACAB_METAL, '32'),
  corpo('pratoVidro', 'Prato de vidro', 'corpo', { tipo: 'extrusao', perfil: { tipo: 'poligono', pontos: contornoVidro() }, comprimento: `${ESP_V}`, arredondarArestas: '1' }, ['0', '0', `hInst + ${ZV}`], VIDRO),
  corpo('rebaixo', 'Rebaixo do vidro', 'generico', { tipo: 'extrusao', perfil: { tipo: 'circulo', diametro: DR, segmentos: '56' }, comprimento: '2.25' }, [XR, YR, `hInst + ${ZV + ESP_V - 2.2}`], VIDRO, undefined, true),
  corpo('fundoFosco', 'Fundo fosco do rebaixo', 'corpo', { tipo: 'extrusao', perfil: { tipo: 'circulo', diametro: `${DR} - 0.6`, segmentos: '56' }, comprimento: '0.6' }, [XR, YR, `hInst + ${ZV + ESP_V - 2.9}`], 'comp_lampada_vidro_leitoso'),
  girado('botao', 'Botão que prende o vidro', [['0', '0'], ['10', '0'], ['10.5', '0.5'], ['10.5', '2.6'], ['9.8', '3.3'], ['0', '3.6']], [XD, Y_BOTAO, `hInst + ${ZV + ESP_V}`], undefined, ACAB_METAL, '40'),
  sabonete(XR, YR, `hInst + ${ZV + ESP_V + 0.2}`, `${DR} * 1.06`, `${DR} * 0.7`),
];

const MODELO_SABONETE = (c: Corpo, sufixo: string): Corpo => (c.id === 'sabonete' ? { ...c, id: `sabonete${sufixo}` } : c);

export const FAMILIA_SABONETEIRA: Familia = {
  ...nova({
    id: 'fam_saboneteira',
    nome: 'Saboneteira de parede',
    categoria: 'loucas',
    disciplina: 'arquitetura',
    descricao: 'Saboneteira de parede para sabonete em barra, com suporte de metal: prato encaixado em duas hastes ou prato de vidro preso por uma haste. No modelo de duas hastes a altura vai só até 50 mm, a da canopla. O sabonete é opcional. A parede fica em y = P; a altura de instalação é a da base da peça.',
    hospedagem: 'parede',
    etiqueta: 'louca',
    parametros: [
      comprimento('L', 'Largura', 146, 120, 200, 1),
      comprimento('P', 'Profundidade', 105, 95, 150, 1),
      comprimento('A', 'Altura', 44, 40, 100, 1),
      comprimento('hInst', 'Altura de instalação', 1050, 300, 1500, 10),
      enumerado('modelo', 'Modelo', 'hastes', [['hastes', 'Duas hastes com prato'], ['vidro', 'Prato de vidro']]),
      enumerado('prato', 'Prato do modelo de hastes', FOSCO, [[FOSCO, 'Resina translúcida'], ['comp_branco', 'Louça ou resina branca'], ['comp_inox_escovado', 'Metal escovado'], ['comp_preto_fosco', 'Resina preta']]),
      acabamentoMetal(),
      booleano('sabao', 'Mostrar o sabonete', true),
      derivado('dC', 'Diâmetro das canoplas', 'min(A, 50)'),
      derivado('H', 'Altura da peça', `${HASTES} ? dC : max(A, 62)`),
      derivado('dV', 'Diâmetro do disco do prato de vidro', 'min(46, H * 0.65)'),
    ],
    pecas: [{ ...bloco('nominal', 'Caixa nominal', '0', '0', 'hInst', 'L', 'P', 'H', ACAB_METAL), detalhe3d: ['grosso'] }],
    tipos: [
      { id: 'hastes', nome: 'Saboneteira de duas hastes 146', valores: { L: 146, P: 105, A: 44, modelo: 'hastes' } },
      { id: 'vidro', nome: 'Saboneteira com prato de vidro 128', valores: { L: 128, P: 125, A: 71, modelo: 'vidro' } },
    ],
    tipoPadrao: 'hastes',
    ifc: { classe: 'IFCFURNITURE' },
  }),
  corpos: [...se(HASTES, CORPOS_HASTES).map((c) => MODELO_SABONETE(c, 'Hastes')), ...se(COM_VIDRO, CORPOS_VIDRO).map((c) => MODELO_SABONETE(c, 'Vidro'))],
  corposSubstituemPecas3d: true,
  simbolos: [{
    id: 'planta', nome: 'Planta', vistas: ['planta'], plano: 'xy', substituiGeometria: true, quando: HASTES,
    primitivos: [
      { tipo: 'mascara', pontos: [[`${XB} - ${R}`, '0'], [`L - ${XB} + ${R}`, '0'], [`L - ${XB} + ${R}`, `P - ${DISCO}`], [`${XB} - ${R}`, `P - ${DISCO}`]], borda: true },
      { tipo: 'polilinha', pontos: [[XI, `P - ${DISCO}`], [XI, `${TUBO}`], [`L - (${XI})`, `${TUBO}`], [`L - (${XI})`, `P - ${DISCO}`]] },
      ...['0', 'L - dC'].map((x) => ({ tipo: 'mascara' as const, pontos: [[x, `P - ${DISCO}`], [`${x} + dC`, `P - ${DISCO}`], [`${x} + dC`, 'P'], [x, 'P']] as Ponto2[], borda: true })),
    ],
  }, {
    id: 'plantaVidro', nome: 'Planta do prato de vidro', vistas: ['planta'], plano: 'xy', substituiGeometria: true, quando: COM_VIDRO,
    primitivos: [
      { tipo: 'mascara', pontos: contornoVidro(), borda: true },
      { tipo: 'circulo', centro: [XR, YR], raio: `${DR} / 2` },
      { tipo: 'circulo', centro: [XD, Y_BOTAO], raio: '10.5' },
      { tipo: 'mascara', pontos: [[`${XD} - dV / 2`, `P - ${ESP_DISCO}`], [`${XD} + dV / 2`, `P - ${ESP_DISCO}`], [`${XD} + dV / 2`, 'P'], [`${XD} - dV / 2`, 'P']], borda: true },
    ],
  }],
};

export const SABONETEIRAS: readonly Familia[] = [FAMILIA_SABONETEIRA, FAMILIA_DISPENSER_SABONETE];
