import type { Familia, Parametro, Peca } from '../tipos.ts';
import type { Primitivo2D, Simbolo2D } from '../tiposRepresentacao.ts';
import { ACO_PRETO, PRETO } from './escritorioCadeiraApoio.ts';
import { corposBase, corposColuna, corposMecanismo } from './escritorioCadeiraBase.ts';
import { corposAssento, corposBracos, corposCabeca, corposEncosto } from './escritorioCadeiraCorpos.ts';
import { angulo, calc, comCorposNo3d, medida, opcao, simNao } from './geradoresApoio.ts';
import { bloco, nova, placaY } from './novosApoio.ts';
import { retanguloSuave } from './moveisSimbolos.ts';

/*
 * Cadeira de escritório giratória, item comprado pronto. Medidas lidas em fichas de produto (mm):
 * - Secretária Classic: assento 450 × 420, encosto 380 × 300, espuma 50; Operativa Plus Secretária: base 555, coluna 50, chapa 6,35.
 * - Nagano de tela com braços: largura 610, base 600, assento 490 × 490 a 430-520 do piso, encosto 470 × 670, total 1070-1170.
 * - Presidente Web de tela: 640 × 690, assento 490 × 450, encosto 475 × 590 (820 com o apoio de cabeça de 290 × 155).
 * - Brizza Executiva: rodízio duplo de 55, pino 11, compensado 12, lombar com curso de 40, braço com curso de 70.
 * Estimativa: curvas do encosto e da cascata, seção das patas, desenho do mecanismo, das alavancas e da capa telescópica.
 * O pistão leva tudo junto: a altura total menos o encosto dá a altura do assento, de 420 a 540.
 */

const TECIDOS: ReadonlyArray<readonly [string, string]> = [
  ['comp_tecido_blackout', 'Tecido preto'],
  ['comp_tecido_linho', 'Tecido cinza-claro'],
  ['comp_tecido_la', 'Tecido bege'],
  ['comp_tecido_couro_sintetico', 'Courvin marrom-escuro'],
  ['comp_tecido_couro', 'Couro marrom'],
];
const TELAS: ReadonlyArray<readonly [string, string]> = [[PRETO, 'Preta'], ['comp_pvc_cinza', 'Cinza'], ['comp_pvc_branco', 'Branca'], ['comp_pvc_azul', 'Azul']];
const BASES: ReadonlyArray<readonly [string, string]> = [[PRETO, 'Náilon preto'], ['comp_aluminio', 'Alumínio'], ['comp_cromado', 'Aço cromado']];

const parametros: Parametro[] = [
  medida('L', 'Largura total', 610, 560, 720),
  medida('A', 'Altura total (sobe e desce com o pistão)', 1110, 800, 1400),
  medida('P', 'Profundidade total', 620, 560, 700),
  medida('altEnc', 'Altura do encosto acima do assento', 640, 380, 830),
  medida('largA', 'Largura do assento', 490, 420, 540),
  medida('lE', 'Largura do encosto', 470, 360, 500),
  opcao('encosto', 'Encosto', 'tela', [['tela', 'Tela com moldura'], ['estofado', 'Estofado']]),
  simNao('bracos', 'Braços reguláveis', true),
  medida('altBr', 'Altura do braço acima do assento', 220, 180, 280),
  simNao('cabeca', 'Apoio de cabeça', false),
  simNao('capaCol', 'Capa telescópica na coluna', true),
  angulo('giroBase', 'Giro da base em relação ao assento', 0, -36, 36),
  opcao('acab', 'Revestimento', 'comp_tecido_blackout', TECIDOS),
  opcao('acabTela', 'Cor da tela', PRETO, TELAS),
  opcao('acabBase', 'Base', PRETO, BASES),
  opcao('acabRoda', 'Banda dos rodízios', 'comp_pvc_cinza', [['comp_pvc_cinza', 'PU cinza'], [PRETO, 'Náilon preto']]),
  calc('hA', 'Altura do assento (altura total menos o encosto)', 'clamp(A - altEnc, 420, 540)'),
  calc('hE', 'Encosto até o topo', 'A - hA'),
  calc('cx', 'Eixo da coluna (largura)', 'L / 2'),
  calc('dB', 'Diâmetro da base com rodízios', 'min(L, P)'),
  calc('yc', 'Eixo da coluna (profundidade)', 'dB / 2'),
  calc('zM', 'Topo da coluna', 'hA - 118'),
  calc('hCapa', 'Altura de cada estágio da capa', 'max(70, (hA - 228) / 3 + 12)'),
  calc('yE', 'Frente do encosto na altura do assento', 'P - 0.09 * hE - 12 * cos(0.9 * min(hE, 400)) - (encosto == "estofado" ? 57 : (cabeca ? 40 : 28))'),
  calc('pA', 'Profundidade do assento', 'min(yE - 30, 490)'),
  calc('lA', 'Largura real do assento', 'bracos ? min(largA, L - 112) : largA'),
  calc('zE', 'Começo do encosto', 'hA + (encosto == "tela" ? 45 : 75)'),
  calc('hC', 'Altura do apoio de cabeça', 'clamp(hE * 0.2, 90, 155)'),
  calc('hP', 'Altura do painel do encosto', 'A - zE - (cabeca ? hC + 45 : 0)'),
  calc('dLam', 'Recuo da lâmina do encosto', 'encosto == "tela" ? 64 : 82'),
  calc('dHaste', 'Recuo da haste do apoio de cabeça', 'encosto == "tela" ? 30 : 58'),
  calc('hBr', 'Altura do braço', 'altBr'),
  calc('yB', 'Meio do braço (profundidade)', 'yE - 170'),
];

/** Blocos nominais: medida de compra e caixa; a forma real vem dos corpos. */
const pecas: Peca[] = [
  bloco('base', 'Base de 5 patas com rodízios', '0', '0', '0', 'L', 'P', '116', 'acabBase'),
  bloco('coluna', 'Coluna a gás', 'cx - 33', 'yc - 33', '116', '66', '66', 'zM - 116', ACO_PRETO),
  bloco('mecanismoNominal', 'Mecanismo com alavancas', 'cx - 84', 'yc - 114', 'zM', '168', '228', '46', ACO_PRETO),
  bloco('assento', 'Assento', 'cx - lA / 2', 'yE - pA', 'hA - 72', 'lA', 'pA', '72', 'acab'),
  bloco('haste', 'Lâmina em L do encosto', 'cx - 32', 'yE', 'hA - 72', '64', 'P - yE', 'zE - hA + 72', ACO_PRETO),
  placaY('encostoTela', 'Encosto de tela', 'bloco', 'cx - lE / 2', 'yE - 26', 'zE', 'lE', 'hP', 'P - yE + 26', 'acabTela', { quando: 'encosto == "tela"' }),
  placaY('encostoEstofado', 'Encosto estofado', 'bloco', 'cx - lE / 2', 'yE - 26', 'zE', 'lE', 'hP', 'P - yE + 26', 'acab', { quando: 'encosto == "estofado"' }),
  placaY('apoioCabecaNominal', 'Apoio de cabeça', 'bloco', 'cx - lE * 0.31', 'yE - 26', 'zE + hP', 'lE * 0.62', 'A - zE - hP', 'P - yE + 26', 'acab', { quando: 'cabeca' }),
  bloco('bracoE', 'Braço esquerdo', '0', 'yB - 143', 'hA', '68', '250', 'hBr', PRETO, { quando: 'bracos' }),
  bloco('bracoD', 'Braço direito', 'L - 68', 'yB - 143', 'hA', '68', '250', 'hBr', PRETO, { quando: 'bracos' }),
];

// ───────────────────────── símbolo de planta ─────────────────────────

type P2 = [string, string];
const poli = (pontos: P2[], fechada = false): Primitivo2D => ({ tipo: 'polilinha', pontos, ...(fechada ? { fechada } : {}) });

/** Estrela da base em tracejado: fica embaixo do assento. */
function estrela(): Primitivo2D[] {
  return [
    { tipo: 'circulo', centro: ['cx', 'yc'], raio: '42', tracejado: true },
    ...[0, 1, 2, 3, 4].flatMap((k): Primitivo2D[] => {
      const a = `(giroBase - 90 + ${72 * k})`;
      const em = (r: string, d: number): P2 => [`cx + ${r} * cos(${a}) - ${d} * sin(${a})`, `yc + ${r} * sin(${a}) + ${d} * cos(${a})`];
      return [
        { tipo: 'linha', de: em('40', 17), ate: em('(dB / 2 - 70)', 12), tracejado: true },
        { tipo: 'linha', de: em('40', -17), ate: em('(dB / 2 - 70)', -12), tracejado: true },
        { tipo: 'circulo', centro: em('(dB / 2 - 46)', 0), raio: '25', tracejado: true },
      ];
    }),
  ];
}

/** Arco do encosto visto de cima, a `y` no meio, com meia largura `w`. */
const arcoPlanta = (y: string, w: string): P2[] => Array.from({ length: 13 }, (_, k): P2 => {
  const u = Math.round(((k - 6) / 6) * 1e4) / 1e4;
  return [`cx + ${u} * ${w}`, `${y} - ${Math.round(26 * u * u * 10) / 10}`];
});
const contornoAssento = retanguloSuave('cx - lA / 2', 'yE - pA', 'lA', 'pA', '60');
/** Assento aberto atrás, onde o encosto cobre: vai de um lado ao outro pela frente. */
const assentoAberto: P2[] = [
  ['cx - lE / 2', 'yE - 24'], ['cx - lE / 2 - (lA - lE) * 0.35', 'yE - 27'], ['cx - lA / 2', 'yE - 60'], ...contornoAssento.slice(10),
  ['cx + lA / 2', 'yE - 60'], ['cx + lE / 2 + (lA - lE) * 0.35', 'yE - 27'], ['cx + lE / 2', 'yE - 24'],
];
const parte = (id: string, primitivos: Primitivo2D[], quando?: string): Simbolo2D => ({
  id, nome: 'Planta', vistas: ['planta'], plano: 'xy', substituiGeometria: true, primitivos, ...(quando ? { quando } : {}),
});
const simbolos: Simbolo2D[] = [
  parte('planta', [
    { tipo: 'mascara', pontos: contornoAssento, borda: false },
    ...estrela(),
    poli(assentoAberto),
    poli([...arcoPlanta('yE + 2', 'lE / 2'), ...arcoPlanta('P - 8', 'lE / 2').reverse()], true),
    poli(arcoPlanta('P - 58', 'lE / 2')),
  ]),
  parte('plantaBracos', [poli(retanguloSuave('3', 'yB - 143', '52', '250', '22'), true), poli(retanguloSuave('L - 55', 'yB - 143', '52', '250', '22'), true)], 'bracos'),
  parte('plantaCabeca', [poli([...arcoPlanta('P - 62', 'lE * 0.31'), ...arcoPlanta('P - 22', 'lE * 0.31').reverse()], true)], 'cabeca'),
];

const cadeira = nova({
  id: 'fam_cadeira_escritorio',
  nome: 'Cadeira de escritório giratória',
  categoria: 'mobiliario',
  descricao: 'Cadeira giratória com base de 5 patas e rodízios duplos, coluna a gás, mecanismo com alavancas e assento de espuma com a frente em cascata. Encosto de tela ou estofado, com ou sem braços e apoio de cabeça. A altura total regula o assento de 420 a 540 mm.',
  parametros,
  pecas,
  corpos: [...corposBase(), ...corposColuna(), ...corposMecanismo(), ...corposAssento(), ...corposEncosto(), ...corposCabeca(), ...corposBracos()],
  tipos: [
    { id: 'operacional', nome: 'Operacional de tela com braços', valores: { L: 610, A: 1110, P: 620, altEnc: 640, largA: 490, lE: 470 } },
    { id: 'secretaria', nome: 'Secretária estofada sem braços', valores: { L: 560, A: 860, P: 560, altEnc: 390, largA: 450, lE: 380, encosto: 'estofado', bracos: false, capaCol: false, acabRoda: PRETO } },
    { id: 'executiva', nome: 'Executiva estofada com braços', valores: { L: 620, A: 1040, P: 630, altEnc: 570, largA: 490, lE: 450, encosto: 'estofado' } },
    { id: 'presidente', nome: 'Presidente de tela com apoio de cabeça', valores: { L: 640, A: 1300, P: 690, altEnc: 820, largA: 490, lE: 480, cabeca: true, acabBase: 'comp_aluminio' } },
  ],
  tipoPadrao: 'operacional',
});

/** Cadeira de escritório giratória. */
export const CADEIRAS_ESCRITORIO: Familia[] = [comCorposNo3d({ ...cadeira, simbolos })];
