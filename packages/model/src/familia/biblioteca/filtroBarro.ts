import type { Familia } from '../tipos.ts';
import type { Corpo, Ponto2, Ponto3 } from '../tiposCorpo.ts';
import { corpo } from './mepCorposComum.ts';
import { bloco, booleano, comprimento, derivado, enumerado, inteiro, nova } from './novosApoio.ts';

/*
 * Filtro de barro de duas câmaras, torneado: reservatório de cima com as velas, reservatório de baixo com a torneira e pé numa peça
 * só, tampa com pegador e faixas vermelhas esmaltadas.
 *
 * Referência: Cerâmica Stéfani, São João Tradicional. Da ficha (loja autorizada): 4 L = 450 × Ø 220 mm com 1 vela, 6 L = 580 × Ø 240
 * com 1, 8 L = 620 × Ø 260 com 2 e 10 L = 660 × Ø 280 com 3. Vela de Ø 65 × 135 mm (loja Leroy Merlin). O perfil torneado foi
 * medido na silhueta da foto do produto de 8 L e vale em proporção para os outros tamanhos. Espessura da cerâmica, interior,
 * encaixe entre as câmaras e medidas da torneira são ESTIMATIVA. O volume em litros é o da ficha, não um cálculo.
 *
 * Perfil em frações: raio sobre o diâmetro (`D`) e altura sobre a altura total (`A`). Medidas em mm; a torneira fica na frente.
 */

/** Não há barro natural no catálogo: o marrom-avermelhado do PVC é o tom mais próximo da cerâmica. */
const BARRO = 'comp_pvc_marrom';
const ESMALTE = 'comp_vermelho_incendio';
const TRACO = 'comp_preto_fosco';
const VELA = 'comp_offwhite';

const XC = 'L / 2';
const YC = '(P - D / 2)';
/** Em corte falta o quarto da frente à direita, de 280° a 360°, sem tocar na torneira (270°). */
const GIRO = 'corte ? 280 : 360';

type Par = readonly [number, number];
const pts = (lista: readonly Par[]): Ponto2[] => lista.map(([r, z]) => [`D * ${r}`, `A * ${z}`]);

function torneado(id: string, nome: string, pontos: Ponto2[], material: string, segmentos = '96'): Corpo {
  return corpo(id, nome, 'corpo', { tipo: 'revolucao', perfil: { tipo: 'poligono', pontos }, angulo: GIRO, segmentos }, [XC, YC, '0'], material);
}

const BAIXO: readonly Par[] = [
  // por fora, do chão para cima: pé, garganta e bojo
  [0.385, 0], [0.3985, 0.002], [0.4, 0.012], [0.3995, 0.02], [0.3969, 0.0284], [0.3916, 0.0388], [0.3846, 0.0493], [0.375, 0.0597], [0.3619, 0.07], [0.3392, 0.0806], [0.308, 0.0895], [0.285, 0.0965], [0.277, 0.104],
  [0.279, 0.112], [0.299, 0.1224], [0.3435, 0.1328], [0.3767, 0.1433], [0.3995, 0.1537], [0.417, 0.1642], [0.4309, 0.1746], [0.4406, 0.185], [0.4458, 0.1955], [0.4493, 0.206], [0.4519, 0.2269], [0.4563, 0.2687],
  [0.4607, 0.331], [0.4659, 0.394], [0.4712, 0.4567], [0.4755, 0.509], [0.477, 0.536], [0.474, 0.5395],
  // por dentro da câmara
  [0.428, 0.5395], [0.425, 0.536], [0.424, 0.49], [0.414, 0.33], [0.405, 0.235], [0.396, 0.205], [0.372, 0.182], [0.325, 0.165], [0.25, 0.156], [0, 0.154],
  // oco do pé
  [0, 0.118], [0.225, 0.116], [0.243, 0.108], [0.248, 0.094], [0.262, 0.08], [0.3, 0.064], [0.335, 0.046], [0.352, 0.026], [0.354, 0],
];

const CIMA: readonly Par[] = [
  // espiga que entra na câmara de baixo e apoio na borda
  [0, 0.5195], [0.405, 0.5195], [0.412, 0.523], [0.415, 0.5405], [0.477, 0.5405], [0.481, 0.544],
  [0.484, 0.561], [0.486, 0.58], [0.4895, 0.6134], [0.493, 0.6866], [0.4965, 0.77], [0.497, 0.8], [0.4956, 0.8224], [0.4939, 0.8537], [0.4921, 0.8746], [0.4878, 0.8851], [0.4799, 0.8955],
  [0.4659, 0.906], [0.4449, 0.9164], [0.4135, 0.9269], [0.38, 0.9335], [0.34, 0.9362], [0.325, 0.935], [0.32, 0.93],
  // por dentro
  [0.325, 0.9225], [0.38, 0.91], [0.415, 0.897], [0.434, 0.88], [0.442, 0.855], [0.443, 0.78], [0.437, 0.61], [0.425, 0.575], [0.395, 0.556], [0.35, 0.5485], [0, 0.547],
];

const TAMPA: readonly Par[] = [
  [0, 0.926], [0.3, 0.926], [0.307, 0.929], [0.309, 0.9372], [0.366, 0.9372], [0.3715, 0.9395], [0.3715, 0.9435], [0.368, 0.951], [0.359, 0.958], [0.32, 0.9628], [0.235, 0.9682], [0.14, 0.9722], [0.08, 0.974],
  [0.0715, 0.9765], [0.0705, 0.984], [0.0725, 0.992], [0.07, 0.997], [0.058, 0.9995], [0, 1],
];

/** Faixa esmaltada de meia-cana: raio do corpo e quanto salta, de `z0` a `z1`; o filete preto vai logo acima ou abaixo. */
function faixa(id: string, nome: string, r0: number, r1: number, z0: number, z1: number, salto: number, filete: number | null): Corpo[] {
  const r = (k: number): number => r0 + (r1 - r0) * k;
  const perfil = [0, 0.08, 0.25, 0.5, 0.75, 0.92, 1].map((k): Ponto2 => [`D * ${r(k).toFixed(4)} + ${(salto * Math.sqrt(Math.max(0, 1 - (2 * k - 1) ** 2))).toFixed(3)}`, `A * ${(z0 + (z1 - z0) * k).toFixed(5)}`]); // units-ok: fração da medida
  const corpos = [torneado(id, nome, [[`D * ${r0} - 3`, `A * ${z0}`], ...perfil, [`D * ${r1} - 3`, `A * ${z1}`]], ESMALTE)];
  if (filete !== null) {
    const rf = filete > z1 ? r1 : r0;
    corpos.push({ ...torneado(`${id}Filete`, 'Filete preto', [[`D * ${rf} - 2`, `A * ${filete} - 0.7`], [`D * ${rf} + 0.35`, `A * ${filete} - 0.7`], [`D * ${rf} + 0.35`, `A * ${filete} + 0.7`], [`D * ${rf} - 2`, `A * ${filete} + 0.7`]], TRACO), detalhe3d: ['fino'] });
  }
  return corpos;
}

// ───────────────────────── velas (só em corte) ─────────────────────────

const ANG = '(nVelas == 2 ? 360 * i / 2 : 360 * i / 3 + 30)';
const XV = `${XC} + rV * cos(${ANG})`;
const YV = `${YC} + rV * sin(${ANG})`;
const Z_VELA = 'A * 0.547';

function velas(): Corpo[] {
  const peca = (id: string, nome: string, pontos: Ponto2[], material: string, segmentos = '40'): Corpo => ({
    ...corpo(id, nome, 'generico', { tipo: 'revolucao', perfil: { tipo: 'poligono', pontos }, angulo: '360', segmentos }, [XV, YV, Z_VELA], material),
    repetir: 'nVelas', quando: 'corte',
  });
  return [
    peca('baseVela', 'Base plástica da vela', [['0', '0.1'], ['30', '0.1'], ['33', '1'], ['34', '3'], ['34', '11'], ['33', '12'], ['0', '12']], 'comp_pvc_branco_fosco'),
    peca('vela', 'Vela de cerâmica', [['0', '11'], ['32.5', '11'], ['32.5', '104'], ['31.6', '112'], ['28.6', '120'], ['23.6', '127'], ['16.4', '132'], ['8', '134.5'], ['0', '135']], VELA),
    peca('roscaVela', 'Rosca e porca da vela', [['0', '-A * 0.0275 - 22'], ['5', '-A * 0.0275 - 22'], ['5', '-A * 0.0275 - 9'], ['14', '-A * 0.0275 - 9'], ['15', '-A * 0.0275 - 8'], ['15', '-A * 0.0275 - 0.2'], ['5', '-A * 0.0275 - 0.2'], ['5', '1'], ['0', '1']], 'comp_pvc_branco_fosco', '20'),
  ];
}

// ───────────────────────── torneira ─────────────────────────

/** Altura do eixo, raio do bojo ali e eixo vertical do corpo da torneira (28 mm à frente do barro). */
const ZT = 'A * 0.235';
const Y_BOJO = `(${YC} - D * 0.453)`;
const YT = `(${Y_BOJO} - 28)`;
const PARA_FRENTE: Ponto3 = ['90', '0', '0'];

function torneira(): Corpo[] {
  const g = (id: string, nome: string, pontos: Ponto2[], origem: Ponto3, rotacao?: Ponto3, material = 'matTorneira'): Corpo =>
    corpo(id, nome, 'conexao', { tipo: 'revolucao', perfil: { tipo: 'poligono', pontos }, angulo: '360', segmentos: '36' }, origem, material, rotacao);
  return [
    g('vedacao', 'Arruela de vedação', [['0', '-2'], ['18', '-2'], ['18', '1.6'], ['17.4', '2.2'], ['0', '2.2']], [XC, Y_BOJO, ZT], PARA_FRENTE, TRACO),
    g('flange', 'Flange da torneira', [['0', '2'], ['16', '2'], ['16', '4'], ['15', '5'], ['8.5', '6'], ['8', '8'], ['8', '24'], ['0', '24']], [XC, Y_BOJO, ZT], PARA_FRENTE),
    g('porcaInterna', 'Porca interna', [['0', '-D * 0.05 - 14'], ['7.5', '-D * 0.05 - 14'], ['7.5', '-D * 0.05 - 9'], ['15', '-D * 0.05 - 9'], ['15', '-D * 0.05 + 2'], ['7.5', '-D * 0.05 + 2'], ['7.5', '3'], ['0', '3']], [XC, Y_BOJO, ZT], PARA_FRENTE),
    g('corpoTorneira', 'Corpo da torneira', [['0', '-34'], ['4.6', '-34'], ['4.6', '-35'], ['6.2', '-35'], ['6.8', '-34.4'], ['9.3', '-13'], ['9.9', '-10.5'], ['11', '-8'], ['11.6', '2'], ['13.2', '3'], ['13.6', '4'], ['13.6', '10.5'], ['12.6', '11.6'], ['6', '12.6'], ['4.4', '13.4'], ['4.4', '20'], ['0', '20']], [XC, YT, ZT]),
    corpo('alavanca', 'Alavanca da torneira', 'conexao', {
      tipo: 'extrusao', perfil: { tipo: 'poligono', pontos: [['-7.5', '0'], ['7.5', '0'], ['12', '27'], ['-12', '27']], raioCanto: '2' }, comprimento: '6', arredondarArestas: '1.4',
    }, [XC, `${YT} + 3`, `${ZT} + 14.5`], 'matTorneira', ['98', '0', '0']),
  ];
}

const CORPOS: Corpo[] = [
  torneado('camaraBaixo', 'Reservatório de baixo com pé', pts(BAIXO), BARRO),
  torneado('camaraCima', 'Reservatório de cima', pts(CIMA), BARRO),
  torneado('tampa', 'Tampa com pegador', pts(TAMPA), BARRO),
  ...faixa('faixaPe', 'Faixa vermelha do pé', 0.3975, 0.3985, 0.0015, 0.0165, 1, 0.0195),
  ...faixa('faixaBojo', 'Faixa vermelha do bojo', 0.4589, 0.4604, 0.307, 0.3235, 1.3, 0.3265),
  ...faixa('faixaJuntaBaixo', 'Faixa vermelha da junta, embaixo', 0.476, 0.476, 0.511, 0.5375, 4, 0.5085),
  ...faixa('faixaJuntaCima', 'Faixa vermelha da junta, em cima', 0.481, 0.484, 0.5425, 0.5635, 3.4, 0.5665),
  ...faixa('faixaOmbro', 'Faixa vermelha do ombro', 0.4968, 0.4968, 0.793, 0.811, 0.7, 0.814),
  ...velas(),
  ...torneira(),
];

const PROJECAO = 46;

export const FAMILIA_FILTRO_BARRO: Familia = {
  ...nova({
    id: 'fam_filtro_barro',
    nome: 'Filtro de barro',
    categoria: 'equipamento',
    disciplina: 'arquitetura',
    descricao: 'Filtro de água de barro com duas câmaras torneadas, tampa, torneira e velas de cerâmica. Não tem ponto de água: a água é posta por cima. A opção em corte mostra a câmara de cima com as velas. Vai sobre bancada ou móvel: suba a peça até a altura do apoio. A largura é o diâmetro do barro.',
    parametros: [
      comprimento('L', 'Diâmetro', 260, 200, 300, 5),
      comprimento('P', 'Profundidade com a torneira', 294, 237, 335, 1),
      comprimento('A', 'Altura', 620, 400, 700, 5),
      inteiro('nVelas', 'Velas', 2, 1, 3),
      enumerado('matTorneira', 'Torneira', BARRO, [[BARRO, 'Plástico marrom'], ['comp_cromado', 'Metal cromado'], ['comp_latao', 'Metal latão']]),
      booleano('corte', 'Mostrar em corte', false),
      derivado('D', 'Diâmetro do barro', `min(L, (P - ${PROJECAO}) / 0.953)`),
      derivado('rV', 'Distância das velas ao centro', 'nVelas == 1 ? 0 : (nVelas == 2 ? D * 0.2 : D * 0.22)'),
    ],
    pecas: [{ ...bloco('nominal', 'Caixa nominal', 'L / 2 - D / 2', `P - D * 0.953 - ${PROJECAO}`, '0', 'D', `D * 0.953 + ${PROJECAO}`, 'A', BARRO), detalhe3d: ['grosso'] }],
    tipos: [
      { id: 'l4', nome: 'Filtro de barro 4 litros', valores: { L: 220, P: 256, A: 450, nVelas: 1 } },
      { id: 'l6', nome: 'Filtro de barro 6 litros', valores: { L: 240, P: 275, A: 580, nVelas: 1 } },
      { id: 'l8', nome: 'Filtro de barro 8 litros', valores: { L: 260, P: 294, A: 620, nVelas: 2 } },
      { id: 'l10', nome: 'Filtro de barro 10 litros', valores: { L: 280, P: 313, A: 660, nVelas: 3 } },
    ],
    tipoPadrao: 'l8',
    ifc: { classe: 'IFCFURNITURE' },
  }),
  corpos: CORPOS,
  corposSubstituemPecas3d: true,
  simbolos: [{
    id: 'planta', nome: 'Planta', vistas: ['planta'], plano: 'xy', substituiGeometria: true,
    primitivos: [
      { tipo: 'mascara', pontos: [[`${XC} - 9`, `${YT} - 12`], [`${XC} + 9`, `${YT} - 12`], [`${XC} + 9`, `${YC} - D * 0.498`], [`${XC} - 9`, `${YC} - D * 0.498`]], borda: true },
      { tipo: 'mascara', pontos: Array.from({ length: 48 }, (_, k): Ponto2 => [`${XC} + D / 2 * cos(${7.5 * k})`, `${YC} + D / 2 * sin(${7.5 * k})`]), borda: true },
      { tipo: 'circulo', centro: [XC, YC], raio: 'D * 0.37' },
      { tipo: 'circulo', centro: [XC, YC], raio: 'D * 0.07' },
    ],
  }],
};

export const FILTROS_BARRO: readonly Familia[] = [FAMILIA_FILTRO_BARRO];
