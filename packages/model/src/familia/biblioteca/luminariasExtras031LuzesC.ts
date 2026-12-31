import type { Familia } from '../tipos.ts';
import { parametroHInst, parametrosComuns, parametrosFotometria } from './luminariasApoio.ts';
import { comprimento, derivado, inteiro } from './novosApoio.ts';
import {
  ALUMINIO,
  BRANCO,
  CINZA,
  COBRE,
  DIFUSOR,
  METAL,
  PRETO,
  blocoX,
  blocoY,
  blocoZ,
  cilindroX,
  cilindroY,
  cilindroZ,
  corpoEm,
  familiaExtra,
  ligacaoEletroduto,
  ligacaoForca,
  linhasRadiais,
  mascaraCirculo,
  mascaraRetangulo,
  simboloPlanta,
  tipoLuminaria,
} from './luminariasExtras031Apoio.ts';

/*
 * Luminárias extras (ficha elet-luz-extras): 9. arandela externa, 10. emergência de embutir, 11. ventilador de teto, 12. trilho eletrificado.
 */

// ───────────────────────── 9. arandela externa ─────────────────────────

const ARANDELA_EXTERNA: Familia = familiaExtra({
  id: 'fam_luminaria_arandela_externa',
  nome: 'Arandela externa',
  descricao:
    'Arandela externa de parede com corpo arredondado em tartaruga, difusor branco opaco frontal, grade de proteção metálica, chapa de fixação e entradas de força/eletroduto pela parede. CONFERIR dimensões e fotometria.',
  hospedagem: 'parede',
  parametros: [
    ...parametrosComuns(),
    comprimento('L', 'Largura', 260, 100, 600, 1),
    comprimento('A', 'Altura', 200, 100, 600, 1),
    comprimento('P', 'Profundidade', 110, 60, 300, 1),
    parametroHInst(2000, 4000),
    comprimento('E', 'Espessura do difusor', 5, 1, 20, 1),
    ...parametrosFotometria(15, 1200, 4000),
  ],
  corpos: [
    blocoY('chapa', 'Chapa de fixação', 'generico', 'L * 0.72', 'A * 0.72', '8', 'L / 2', '-8', 'hInst + A / 2', CINZA, {}, 'min(L, A) * 0.12'),
    blocoY('corpo', 'Corpo arredondado', 'corpo', 'L', 'A', 'max(8, P - 8 - E)', 'L / 2', 'E - P', 'hInst + A / 2', BRANCO, {}, 'min(L, A) * 0.42'),
    blocoY('difusor', 'Difusor frontal', 'visor', 'L - 16', 'A - 16', 'E', 'L / 2', '0 - P', 'hInst + A / 2', DIFUSOR, {}, 'min(L, A) * 0.36'),
    // Grade 1 mm à frente do difusor: as duas faces no mesmo plano piscavam no 3D.
    blocoY('gradeH', 'Barra horizontal da grade', 'generico', 'L * 0.88', '6', 'min(4, E)', 'L / 2', '0 - P - 1', 'hInst + A / 2', METAL),
    blocoY('gradeV', 'Barras verticais da grade', 'generico', '6', 'A * 0.82', 'min(4, E)', 'i == 1 ? L * 0.35 : L * 0.65', '0 - P - 1', 'hInst + A / 2', METAL, { repetir: '2' }),
    cilindroY('prensas', 'Entradas na parede', 'generico', '16', '6', 'L / 2', '-6', 'i == 1 ? hInst + A / 2 : hInst + A * 0.25', PRETO, { repetir: '2' }),
  ],
  ligacoes: [
    ligacaoForca(['L / 2', '0', 'hInst + A / 2'], ['0', '1', '0']),
    ligacaoEletroduto('eletroduto', 'Entrada de eletroduto: parede', ['L / 2', '0', 'hInst + A * 0.25'], ['0', '1', '0']),
  ],
  tipos: [
    tipoLuminaria('padrao', 'Arandela externa padrão', { L: 260, A: 200, P: 110, hInst: 2000, E: 5, potencia: 15, fluxoLuminoso: 1200, temperaturaCor: 4000 }),
  ],
  tipoPadrao: 'padrao',
  simbolos: [
    simboloPlanta('Arandela externa (planta)', [
      mascaraRetangulo('0', '0 - P', 'L', '0'),
      { tipo: 'linha', de: ['L * 0.3', '0'], ate: ['L * 0.7', '0'] },
      { tipo: 'linha', de: ['L / 2', '0'], ate: ['L / 2', '0 - P * 0.45'] },
      { tipo: 'circulo', centro: ['L / 2', '0 - P * 0.5'], raio: 'min(L, P) * 0.25' },
      { tipo: 'linha', de: ['L / 2 - min(L, P) * 0.17', '0 - P * 0.5 - min(L, P) * 0.17'], ate: ['L / 2 + min(L, P) * 0.17', '0 - P * 0.5 + min(L, P) * 0.17'] },
      { tipo: 'linha', de: ['L / 2 - min(L, P) * 0.17', '0 - P * 0.5 + min(L, P) * 0.17'], ate: ['L / 2 + min(L, P) * 0.17', '0 - P * 0.5 - min(L, P) * 0.17'] },
    ]),
  ],
  luz: {
    tipo: 'spot',
    cor: { modo: 'kelvin', kelvin: 4000 },
    fluxoLm: 1200,
    conesGraus: { interno: 60, externo: 140 },
    projetaSombra: true,
    lampadaVisivel: true,
    posicaoLocalMm: { x: 130, y: -115, z: 2100 },
    direcaoLocal: { x: 0, y: -1, z: 0 },
  },
});

// ───────────────────────── 10. emergência de embutir ─────────────────────────

const EMERGENCIA_EMBUTIR: Familia = familiaExtra({
  id: 'fam_luminaria_emergencia_embutir',
  nome: 'Luminária de emergência de embutir',
  descricao:
    'Luminária de emergência de embutir no forro, com aro branco, caixa acima do forro, dois faróis circulares de difusor branco opaco e entradas de eletroduto no topo. CONFERIR dimensões e fotometria.',
  hospedagem: 'nivel',
  montagemTeto: { modo: 'embutida', espessuraMm: 8 },
  parametros: [
    ...parametrosComuns(),
    comprimento('L', 'Largura', 300, 100, 800, 1),
    comprimento('A', 'Altura', 80, 30, 300, 1),
    comprimento('P', 'Profundidade', 160, 80, 500, 1),
    comprimento('E', 'Espessura do difusor', 6, 1, 20, 1),
    derivado('hAro', 'Altura do aro', 'min(16, A * 0.25)'),
    derivado('Dfarol', 'Diâmetro do farol', 'max(30, min(P - 48, 100))'),
    ...parametrosFotometria(10, 900, 4000),
  ],
  corpos: [
    corpoEm(
      'aro',
      'Aro da luminária de emergência',
      'corpo',
      { tipo: 'extrusao', perfil: { tipo: 'retanguloOco', largura: 'L', altura: 'P', espessura: '14' }, comprimento: 'hAro' },
      ['L / 2', 'P / 2', '0'],
      BRANCO,
    ),
    blocoZ('corpo', 'Caixa da emergência', 'corpo', 'L - 20', 'P - 20', 'A - hAro', 'L / 2', 'P / 2', 'hAro', CINZA),
    cilindroZ('farois', 'Faróis de emergência', 'visor', 'Dfarol', 'E', 'i == 1 ? L * 0.3 : L * 0.7', 'P / 2', '0', DIFUSOR, { repetir: '2' }),
    cilindroZ('prensas', 'Entradas no topo', 'generico', '14', 'min(8, max(2, A - E))', 'i == 1 ? L / 2 : L * 0.25', 'P / 2', 'A - min(8, max(2, A - E))', PRETO, { repetir: '2' }),
  ],
  ligacoes: [
    ligacaoForca(['L / 2', 'P / 2', 'A'], ['0', '0', '1']),
    ligacaoEletroduto('eletroduto', 'Entrada de eletroduto: topo', ['L * 0.25', 'P / 2', 'A'], ['0', '0', '1']),
  ],
  tipos: [
    tipoLuminaria('padrao', 'Emergência de embutir 300 × 160', { L: 300, A: 80, P: 160, E: 6, potencia: 10, fluxoLuminoso: 900, temperaturaCor: 4000 }),
  ],
  tipoPadrao: 'padrao',
  simbolos: [
    simboloPlanta('Emergência de embutir (planta)', [
      mascaraRetangulo(),
      mascaraRetangulo('14', '14', 'L - 14', 'P - 14', true),
      { tipo: 'circulo', centro: ['L * 0.3', 'P / 2'], raio: 'Dfarol / 2' },
      { tipo: 'circulo', centro: ['L * 0.7', 'P / 2'], raio: 'Dfarol / 2' },
      { tipo: 'linha', de: ['L * 0.3', 'P / 2 - Dfarol / 4'], ate: ['L * 0.3', 'P / 2 + Dfarol / 4'] },
      { tipo: 'linha', de: ['L * 0.7', 'P / 2 - Dfarol / 4'], ate: ['L * 0.7', 'P / 2 + Dfarol / 4'] },
    ]),
  ],
  luz: {
    tipo: 'area',
    forma: 'retangulo',
    cor: { modo: 'kelvin', kelvin: 4000 },
    fluxoLm: 900,
    tamanhoMm: { largura: 300, altura: 160 },
    projetaSombra: true,
    lampadaVisivel: true,
    posicaoLocalMm: { x: 150, y: 80, z: -5 },
    direcaoLocal: { x: 0, y: 0, z: -1 },
  },
});

// ───────────────────────── 11. ventilador de teto com luminária ─────────────────────────

const VENTILADOR_TETO: Familia = familiaExtra({
  id: 'fam_luminaria_ventilador_teto',
  nome: 'Ventilador de teto com luminária',
  descricao:
    'Ventilador de teto com luminária integrada, hélices de 3 ou 4 pás, motor central, haste, canopla junto ao forro e difusor branco opaco na base. Ponto de força e eletroduto no topo. CONFERIR dimensões e fotometria.',
  hospedagem: 'nivel',
  montagemTeto: { modo: 'pendurada' },
  parametros: [
    ...parametrosComuns(),
    comprimento('L', 'Diâmetro das hélices', 1200, 600, 2000, 1),
    comprimento('A', 'Altura total', 420, 200, 1200, 1),
    comprimento('P', 'Profundidade', 1200, 600, 2000, 1),
    comprimento('E', 'Espessura do difusor', 4, 1, 20, 1),
    inteiro('nPas', 'Número de pás', 3, 3, 4, 'tipo'),
    derivado('Dmot', 'Diâmetro do motor', 'min(min(L, P) * 0.22, 240)'),
    derivado('Dluz', 'Diâmetro da luminária', 'min(min(L, P) * 0.38, 320)'),
    derivado('hCanop', 'Altura da canopla', 'min(35, max(12, A * 0.08))'),
    derivado('hMotor', 'Altura do motor', 'min(150, max(40, A * 0.28))'),
    derivado('hLuz', 'Altura do corpo da luminária', 'min(90, max(24, A * 0.18))'),
    derivado('hHaste', 'Altura da haste', 'max(20, A - hLuz - hMotor - hCanop)'),
    derivado('tHub', 'Raio do cubo da pá', 'max(Dmot / 2, 40)'),
    derivado('tTip', 'Raio da ponta da pá', 'max(tHub + 10, min(L, P) / 2 - 2)'),
    derivado('tChord', 'Largura da pá', 'max(20, min(160, min(L, P) * 0.12))'),
    derivado('tBlade', 'Espessura da pá', 'max(8, min(24, A * 0.04))'),
    derivado('zBlade', 'Cota das pás', 'hLuz + hMotor * 0.45'),
    ...parametrosFotometria(60, 2500, 4000),
  ],
  corpos: [
    cilindroZ('difusor', 'Difusor da luminária', 'visor', 'max(40, Dluz - 16)', 'E', 'L / 2', 'P / 2', '0', DIFUSOR),
    cilindroZ('luzCorpo', 'Corpo da luminária', 'corpo', 'Dluz', 'max(10, hLuz - E)', 'L / 2', 'P / 2', 'E', BRANCO),
    cilindroZ('motor', 'Motor do ventilador', 'corpo', 'Dmot', 'hMotor', 'L / 2', 'P / 2', 'hLuz', ALUMINIO),
    cilindroZ('haste', 'Haste de suspensão', 'generico', 'max(14, min(Dmot * 0.18, 30))', 'hHaste', 'L / 2', 'P / 2', 'hLuz + hMotor', METAL),
    cilindroZ('canopla', 'Canopla de teto', 'corpo', 'max(60, min(Dluz * 0.5, 160))', 'hCanop', 'L / 2', 'P / 2', 'A - hCanop', BRANCO),
    corpoEm(
      'pas',
      'Hélices',
      'corpo',
      {
        tipo: 'extrusao',
        perfil: {
          tipo: 'poligono',
          pontos: [
            ['tHub', '-tChord / 2'],
            ['tTip', '-tChord / 2'],
            ['tTip', 'tChord / 2'],
            ['tHub', 'tChord / 2'],
          ],
        },
        comprimento: 'tBlade',
      },
      ['L / 2', 'P / 2', 'zBlade'],
      BRANCO,
      { repetir: 'nPas' },
      ['0', '0', '(i - 1) * 360 / nPas'],
    ),
    cilindroZ('prensas', 'Entradas no topo', 'generico', '16', 'min(8, hCanop)', 'i == 1 ? L / 2 : L / 2 + 15', 'P / 2', 'A - min(8, hCanop)', PRETO, { repetir: '2' }),
  ],
  ligacoes: [
    ligacaoForca(['L / 2', 'P / 2', 'A'], ['0', '0', '1']),
    ligacaoEletroduto('eletroduto', 'Entrada de eletroduto: topo', ['L / 2 + 15', 'P / 2', 'A'], ['0', '0', '1']),
  ],
  tipos: [
    tipoLuminaria('pas3', 'Ventilador 3 pás com luminária', { L: 1200, A: 420, P: 1200, E: 4, nPas: 3, potencia: 60, fluxoLuminoso: 2500, temperaturaCor: 4000 }),
    tipoLuminaria('pas4', 'Ventilador 4 pás com luminária', { L: 1200, A: 420, P: 1200, E: 4, nPas: 4, potencia: 60, fluxoLuminoso: 2500, temperaturaCor: 4000 }),
  ],
  tipoPadrao: 'pas3',
  simbolos: [
    simboloPlanta(
      'Ventilador de teto 3 pás (planta)',
      [
        mascaraCirculo('L / 2', 'P / 2', 'min(L, P) * 0.48'),
        { tipo: 'circulo', centro: ['L / 2', 'P / 2'], raio: 'Dluz / 2' },
        ...linhasRadiais('L / 2', 'P / 2', 'min(L, P) * 0.16', 'min(L, P) * 0.44', [0, 120, 240]),
      ],
      'nPas == 3',
      'planta3',
    ),
    simboloPlanta(
      'Ventilador de teto 4 pás (planta)',
      [
        mascaraCirculo('L / 2', 'P / 2', 'min(L, P) * 0.48'),
        { tipo: 'circulo', centro: ['L / 2', 'P / 2'], raio: 'Dluz / 2' },
        ...linhasRadiais('L / 2', 'P / 2', 'min(L, P) * 0.16', 'min(L, P) * 0.44', [0, 90, 180, 270]),
      ],
      'nPas == 4',
      'planta4',
    ),
  ],
  luz: {
    tipo: 'area',
    forma: 'disco',
    cor: { modo: 'kelvin', kelvin: 4000 },
    fluxoLm: 2500,
    tamanhoMm: { largura: 300, altura: 300 },
    projetaSombra: true,
    lampadaVisivel: true,
    posicaoLocalMm: { x: 600, y: 600, z: -5 },
    direcaoLocal: { x: 0, y: 0, z: -1 },
  },
});

// ───────────────────────── 12. trilho eletrificado ─────────────────────────

const TRILHO_ELETRIFICADO: Familia = familiaExtra({
  id: 'fam_luminaria_trilho_eletrificado',
  nome: 'Trilho eletrificado',
  descricao:
    'Trecho de trilho eletrificado de 1 m, com perfil canaleta branco, condutor interno, conector de alimentação em uma extremidade e passagem/entrada de eletroduto no topo e na outra extremidade. Sem fonte de luz própria. CONFERIR dimensões.',
  hospedagem: 'nivel',
  montagemTeto: { modo: 'sobreposta' },
  parametros: [
    ...parametrosComuns(),
    comprimento('L', 'Comprimento', 1000, 200, 3000, 1),
    comprimento('A', 'Altura', 20, 8, 80, 1),
    comprimento('P', 'Largura', 36, 15, 100, 1),
    derivado('hCond', 'Altura do condutor', 'min(4, A * 0.25)'),
    derivado('wCond', 'Largura do condutor', 'max(2, P - 14)'),
    derivado('wCon', 'Largura do conector', 'max(24, min(60, L * 0.12))'),
    derivado('hCon', 'Altura do conector', 'max(8, A * 0.8)'),
    ...parametrosFotometria(0, 0, 4000),
  ],
  corpos: [
    corpoEm(
      'perfil',
      'Perfil do trilho',
      'corpo',
      {
        tipo: 'extrusao',
        perfil: { tipo: 'retanguloOco', largura: 'A', altura: 'P', espessura: 'min(3, P * 0.12)' },
        comprimento: 'L',
      },
      ['0', 'P / 2', 'A / 2'],
      BRANCO,
      {},
      ['0', '90', '0'],
    ),
    blocoX('condutor', 'Condutor interno', 'generico', 'hCond', 'wCond', 'max(20, L - 8)', '4', 'P / 2', 'hCond / 2', COBRE),
    blocoZ('conector', 'Conector de alimentação', 'generico', 'wCon', 'min(P - 4, P * 0.8)', 'hCon', 'wCon / 2', 'P / 2', '(A - hCon) / 2', CINZA),
    cilindroX('prensasLado', 'Entradas nas extremidades', 'generico', '14', '8', 'i == 1 ? 0 : L - 8', 'P / 2', 'A / 2', PRETO, { repetir: '2' }),
    cilindroZ('prensaTopo', 'Entrada de eletroduto no topo', 'generico', '14', 'min(6, max(2, A * 0.3))', 'L / 2', 'P / 2', 'A - min(6, max(2, A * 0.3))', PRETO),
  ],
  ligacoes: [
    ligacaoForca(['0', 'P / 2', 'A / 2'], ['-1', '0', '0']),
    ligacaoEletroduto('eletroduto_dir', 'Saída de eletroduto: extremidade direita', ['L', 'P / 2', 'A / 2'], ['1', '0', '0']),
    ligacaoEletroduto('eletroduto', 'Entrada de eletroduto: topo', ['L / 2', 'P / 2', 'A'], ['0', '0', '1']),
  ],
  tipos: [
    tipoLuminaria('trilho1000', 'Trilho eletrificado 1 m', { L: 1000, A: 20, P: 36, potencia: 0, fluxoLuminoso: 0, temperaturaCor: 4000 }),
  ],
  tipoPadrao: 'trilho1000',
  simbolos: [
    simboloPlanta('Trilho eletrificado (planta)', [
      mascaraRetangulo(),
      { tipo: 'linha', de: ['0', 'P / 2'], ate: ['L', 'P / 2'] },
      { tipo: 'linha', de: ['0', 'P * 0.35'], ate: ['wCon', 'P * 0.35'] },
      { tipo: 'linha', de: ['0', 'P * 0.65'], ate: ['wCon', 'P * 0.65'] },
      { tipo: 'linha', de: ['wCon', 'P * 0.35'], ate: ['wCon', 'P * 0.65'] },
    ]),
  ],
});


/** Luminárias extras 9 a 12 (arandela externa, emergência de embutir, ventilador de teto e trilho eletrificado). */
export const LUMINARIAS_EXTRAS_031_C: Familia[] = [
  ARANDELA_EXTERNA,
  EMERGENCIA_EMBUTIR,
  VENTILADOR_TETO,
  TRILHO_ELETRIFICADO,
];
