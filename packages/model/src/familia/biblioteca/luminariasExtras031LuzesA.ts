import type { Familia } from '../tipos.ts';
import { ligacaoSoquete, parametroHInst, parametrosComuns, parametrosFotometria, simboloLinear } from './luminariasApoio.ts';
import { comprimento, derivado, enumerado, inteiro } from './novosApoio.ts';
import {
  ALUMINIO,
  BRANCO,
  CINZA,
  DIFUSOR,
  METAL,
  PRETO,
  PRISMATICO,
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
  mascaraRetangulo,
  simboloPlanta,
  tipoLuminaria,
} from './luminariasExtras031Apoio.ts';

/*
 * Luminárias extras (ficha elet-luz-extras): 1. calha T8, 2. forro modular, 3. refletor LED externo, 4. fita LED.
 */

// ───────────────────────── 1. calha T8 de sobrepor ─────────────────────────

const CALHA_T8: Familia = familiaExtra({
  id: 'fam_luminaria_calha_t8',
  nome: 'Calha T8 de sobrepor',
  descricao:
    'Calha de sobrepor para lâmpadas tubulares T8, em versões de 1 ou 2 lâmpadas e comprimento de 600 ou 1200 mm. Corpo branco junto ao forro, tubos com difusor branco opaco, bocais nas pontas, entradas de eletroduto no topo e nas duas extremidades. CONFERIR dimensões e fotometria.',
  hospedagem: 'nivel',
  montagemTeto: { modo: 'sobreposta' },
  parametros: [
    ...parametrosComuns(),
    comprimento('L', 'Comprimento', 1200, 300, 2400, 1),
    comprimento('A', 'Altura', 70, 50, 200, 1),
    comprimento('P', 'Largura', 160, 80, 400, 1),
    inteiro('nLampadas', 'Número de lâmpadas', 2, 1, 2),
    ...parametrosFotometria(36, 3600, 4000),
  ],
  corpos: [
    blocoX('corpo', 'Corpo da calha', 'corpo', 'A * 0.30', 'P - 4', 'L', '0', 'P / 2', 'A * 0.85', BRANCO),
    blocoZ('tampas', 'Tampas laterais', 'corpo', '18', 'P - 4', 'A', 'i == 1 ? 9 : L - 9', 'P / 2', '0', BRANCO, { repetir: '2' }),
    cilindroX('tubos', 'Tubos T8', 'visor', '26', 'max(20, L - 40)', '20', 'P / 2 + (i - (nLampadas + 1) / 2) * 50', 'A * 0.43', DIFUSOR, { repetir: 'nLampadas' }),
    cilindroX('bocaisEsq', 'Bocais esquerdos', 'generico', '30', '16', '2', 'P / 2 + (i - (nLampadas + 1) / 2) * 50', 'A * 0.43', CINZA, { repetir: 'nLampadas' }),
    cilindroX('bocaisDir', 'Bocais direitos', 'generico', '30', '16', 'L - 18', 'P / 2 + (i - (nLampadas + 1) / 2) * 50', 'A * 0.43', CINZA, { repetir: 'nLampadas' }),
    cilindroZ('prensaForca', 'Entrada de força no topo', 'generico', '16', 'min(6, A * 0.1)', 'L / 2', 'P / 2', 'A - min(6, A * 0.1)', PRETO),
    cilindroX('prensaEsq', 'Entrada de eletroduto esquerda', 'generico', '14', '8', '0', 'P / 2', 'A / 2', PRETO),
    cilindroX('prensaDir', 'Entrada de eletroduto direita', 'generico', '14', '8', 'L - 8', 'P / 2', 'A / 2', PRETO),
  ],
  ligacoes: [
    ligacaoForca(['L / 2', 'P / 2', 'A'], ['0', '0', '1']),
    ligacaoEletroduto('eletroduto', 'Entrada de eletroduto: extremidade esquerda', ['0', 'P / 2', 'A / 2'], ['-1', '0', '0']),
    ligacaoEletroduto('eletroduto_dir', 'Entrada de eletroduto: extremidade direita', ['L', 'P / 2', 'A / 2'], ['1', '0', '0']),
    // Soquetes G13 nas duas pontas, no eixo dos tubos (A × 0,43): a T8 encaixa deitada ao longo da calha. As bocas
    // externas apontam para fora das extremidades; o tubo cresce para dentro da calha (ver encaixeSoquete).
    ligacaoSoquete(['0', 'P / 2 - (nLampadas == 2 ? 25 : 0)', 'A * 0.43'], ['-1', '0', '0'], '30'),
    { ...ligacaoSoquete(['L', 'P / 2 - (nLampadas == 2 ? 25 : 0)', 'A * 0.43'], ['1', '0', '0'], '30'), id: 'soquete_dir', nome: 'Soquete: ponta direita' },
    {
      ...ligacaoSoquete(['0', 'P / 2 + 25', 'A * 0.43'], ['-1', '0', '0'], '30'),
      id: 'soquete2',
      nome: 'Soquete: ponta esquerda (2ª lâmpada)',
      quando: 'nLampadas == 2',
    },
    {
      ...ligacaoSoquete(['L', 'P / 2 + 25', 'A * 0.43'], ['1', '0', '0'], '30'),
      id: 'soquete2_dir',
      nome: 'Soquete: ponta direita (2ª lâmpada)',
      quando: 'nLampadas == 2',
    },
  ],
  tipos: [
    tipoLuminaria('t8_1x600', 'T8 1 × 600 (1 lâmpada)', { L: 600, A: 70, P: 120, nLampadas: 1, potencia: 18, fluxoLuminoso: 1800, temperaturaCor: 4000 }),
    tipoLuminaria('t8_1x1200', 'T8 1 × 1200 (1 lâmpada)', { L: 1200, A: 70, P: 120, nLampadas: 1, potencia: 36, fluxoLuminoso: 3600, temperaturaCor: 4000 }),
    tipoLuminaria('t8_2x600', 'T8 2 × 600 (2 lâmpadas)', { L: 600, A: 70, P: 160, nLampadas: 2, potencia: 36, fluxoLuminoso: 3600, temperaturaCor: 4000 }),
    tipoLuminaria('t8_2x1200', 'T8 2 × 1200 (2 lâmpadas)', { L: 1200, A: 70, P: 160, nLampadas: 2, potencia: 72, fluxoLuminoso: 7200, temperaturaCor: 4000 }),
  ],
  tipoPadrao: 't8_1x1200',
  simbolos: [
    simboloPlanta('Calha T8 (planta)', [
      mascaraRetangulo(),
      { tipo: 'linha', de: ['L * 0.08', 'P / 2'], ate: ['L * 0.92', 'P / 2'] },
      { tipo: 'linha', de: ['L * 0.1', '0'], ate: ['L * 0.1', 'P'] },
      { tipo: 'linha', de: ['L * 0.9', '0'], ate: ['L * 0.9', 'P'] },
      { tipo: 'circulo', centro: ['L / 2', 'P / 2'], raio: 'min(L, P) * 0.16' },
    ]),
  ],
  luz: {
    tipo: 'area',
    forma: 'linha',
    cor: { modo: 'kelvin', kelvin: 4000 },
    fluxoLm: 3600,
    tamanhoMm: { largura: 1200 },
    projetaSombra: true,
    lampadaVisivel: true,
    posicaoLocalMm: { x: 600, y: 80, z: -5 },
    direcaoLocal: { x: 0, y: 0, z: -1 },
  },
});

// ───────────────────────── 2. forro modular 600 × 600 ─────────────────────────

const FORRO_MODULAR: Familia = familiaExtra({
  id: 'fam_luminaria_forro_modular',
  nome: 'Luminária de forro modular',
  descricao:
    'Luminária de embutir em forro modular de 600 × 600 mm, com aro branco, caixa metálica, difusor prismático branco, quatro tubos T8 e aletas longitudinais. Driver interno e entradas de eletroduto no topo. CONFERIR dimensões e fotometria.',
  hospedagem: 'nivel',
  origem: 'centro',
  // Sem vão de forro maior que o corpo: fica com o topo rente à face inferior do forro (11 cm abaixo dela), sem atravessar o forro.
  montagemTeto: { modo: 'sobreposta' },
  parametros: [
    ...parametrosComuns(),
    comprimento('L', 'Largura', 600, 300, 1200, 1),
    comprimento('A', 'Altura', 110, 60, 300, 1),
    comprimento('P', 'Profundidade', 600, 300, 1200, 1),
    comprimento('E', 'Espessura do difusor', 4, 1, 15, 1),
    derivado('hDriver', 'Altura do driver', 'max(6, min(22, A * 0.18))'),
    derivado('compDriver', 'Comprimento do driver', 'min(140, max(40, L * 0.22))'),
    ...parametrosFotometria(72, 7200, 4000),
  ],
  corpos: [
    corpoEm(
      'aro',
      'Aro do forro modular',
      'corpo',
      { tipo: 'extrusao', perfil: { tipo: 'retanguloOco', largura: 'L', altura: 'P', espessura: '18' }, comprimento: '18' },
      ['L / 2', 'P / 2', '0'],
      BRANCO,
    ),
    blocoZ('caixa', 'Caixa do forro modular', 'corpo', 'L - 36', 'P - 36', 'A - 18', 'L / 2', 'P / 2', '18', BRANCO),
    blocoZ('difusor', 'Difusor prismático', 'visor', 'L - 44', 'P - 44', 'E', 'L / 2', 'P / 2', '0', PRISMATICO),
    blocoX('aletas', 'Aletas longitudinais', 'generico', '10', '5', 'max(40, L - 60)', '30', 'P * i / 4', 'E + 5', ALUMINIO, { repetir: '3' }),
    cilindroX('tubos', 'Tubos T8', 'visor', '26', 'max(20, L - 40)', '20', 'P * (i - 0.5) / 4', 'A * 0.55', DIFUSOR, { repetir: '4' }),
    cilindroX('bocaisEsq', 'Bocais esquerdos', 'generico', '30', '16', '0', 'P * (i - 0.5) / 4', 'A * 0.55', CINZA, { repetir: '4' }),
    cilindroX('bocaisDir', 'Bocais direitos', 'generico', '30', '16', 'L - 18', 'P * (i - 0.5) / 4', 'A * 0.55', CINZA, { repetir: '4' }),
    blocoX('driver', 'Driver interno', 'generico', 'hDriver', 'min(P - 20, 80)', 'compDriver', 'min(80, L * 0.1)', 'P / 2', 'A - hDriver / 2', PRETO),
    cilindroZ('prensas', 'Entradas de eletroduto no topo', 'generico', '14', 'max(4, min(8, A - 20))', 'i == 1 ? L / 2 : L * 0.25', 'i == 1 ? P / 2 : P * 0.25', 'A - max(4, min(8, A - 20))', PRETO, { repetir: '2' }),
  ],
  ligacoes: [
    ligacaoForca(['L / 2', 'P / 2', 'A'], ['0', '0', '1']),
    ligacaoEletroduto('eletroduto', 'Entrada de eletroduto: topo', ['L * 0.25', 'P * 0.25', 'A'], ['0', '0', '1']),
    // Bocais G13 nas duas pontas de cada uma das 4 fileiras de tubos (y = P × 1/8, 3/8, 5/8, 7/8; eixo em A × 0,55):
    // a T8 entra deitada na fileira mais próxima e cresce para dentro a partir daquela ponta.
    ligacaoSoquete(['0', 'P * 0.125', 'A * 0.55'], ['-1', '0', '0'], '30'),
    { ...ligacaoSoquete(['L', 'P * 0.125', 'A * 0.55'], ['1', '0', '0'], '30'), id: 'soquete_dir', nome: 'Soquete: ponta direita' },
    { ...ligacaoSoquete(['0', 'P * 0.375', 'A * 0.55'], ['-1', '0', '0'], '30'), id: 'soquete2', nome: 'Soquete: 2ª fileira (esquerda)' },
    { ...ligacaoSoquete(['L', 'P * 0.375', 'A * 0.55'], ['1', '0', '0'], '30'), id: 'soquete2_dir', nome: 'Soquete: 2ª fileira (direita)' },
    { ...ligacaoSoquete(['0', 'P * 0.625', 'A * 0.55'], ['-1', '0', '0'], '30'), id: 'soquete3', nome: 'Soquete: 3ª fileira (esquerda)' },
    { ...ligacaoSoquete(['L', 'P * 0.625', 'A * 0.55'], ['1', '0', '0'], '30'), id: 'soquete3_dir', nome: 'Soquete: 3ª fileira (direita)' },
    { ...ligacaoSoquete(['0', 'P * 0.875', 'A * 0.55'], ['-1', '0', '0'], '30'), id: 'soquete4', nome: 'Soquete: 4ª fileira (esquerda)' },
    { ...ligacaoSoquete(['L', 'P * 0.875', 'A * 0.55'], ['1', '0', '0'], '30'), id: 'soquete4_dir', nome: 'Soquete: 4ª fileira (direita)' },
  ],
  tipos: [
    tipoLuminaria('mod600', 'Forro modular 600 × 600 (4 tubos)', { L: 600, A: 110, P: 600, E: 4, potencia: 72, fluxoLuminoso: 7200, temperaturaCor: 4000 }),
  ],
  tipoPadrao: 'mod600',
  simbolos: [
    simboloPlanta('Forro modular (planta)', [
      mascaraRetangulo(),
      mascaraRetangulo('20', '20', 'L - 20', 'P - 20', true),
      { tipo: 'linha', de: ['L / 2', '20'], ate: ['L / 2', 'P - 20'] },
      { tipo: 'linha', de: ['20', 'P / 2'], ate: ['L - 20', 'P / 2'] },
    ]),
  ],
  luz: {
    tipo: 'area',
    forma: 'retangulo',
    cor: { modo: 'kelvin', kelvin: 4000 },
    fluxoLm: 7200,
    tamanhoMm: { largura: 600, altura: 600 },
    projetaSombra: true,
    lampadaVisivel: true,
    posicaoLocalMm: { x: 300, y: 300, z: -5 },
    direcaoLocal: { x: 0, y: 0, z: -1 },
  },
});

// ───────────────────────── 3. refletor LED externo ─────────────────────────

const REFLETOR_EXTERNO: Familia = familiaExtra({
  id: 'fam_luminaria_refletor_led_externo',
  nome: 'Refletor LED externo',
  descricao:
    'Refletor externo de corpo retangular com alça lateral, braço articulado na placa de parede, lente difusora branca frontal e potência de 10 a 200 W. Entradas de força e eletroduto pela placa de parede. CONFERIR dimensões e fotometria.',
  hospedagem: 'parede',
  parametros: [
    ...parametrosComuns(),
    comprimento('L', 'Largura', 280, 120, 500, 1),
    comprimento('A', 'Altura total', 260, 120, 500, 1),
    comprimento('P', 'Profundidade', 150, 80, 300, 1),
    parametroHInst(2000, 4000),
    comprimento('E', 'Espessura do difusor', 3, 1, 20, 1),
    derivado('headDepth', 'Profundidade da cabeça', 'max(40, min(P * 0.6, P - 20))'),
    derivado('headH', 'Altura da cabeça', 'max(60, min(A * 0.62, A - 24))'),
    ...parametrosFotometria(100, 9500, 5000),
  ],
  corpos: [
    blocoZ('placaParede', 'Placa de fixação na parede', 'generico', 'min(L * 0.45, 120)', '8', 'A', 'L / 2', '-4', 'hInst', METAL),
    blocoY('corpo', 'Cabeça do refletor', 'corpo', 'L * 0.92', 'headH', 'max(20, headDepth - E)', 'L / 2', 'E - P', 'hInst + A / 2', ALUMINIO),
    blocoY('lente', 'Lente difusora frontal', 'visor', 'max(20, L * 0.92 - 16)', 'max(20, headH - 16)', 'E', 'L / 2', '0 - P', 'hInst + A / 2', DIFUSOR),
    blocoZ('alcaBase', 'Barra da alça', 'generico', 'L * 0.86', 'min(P * 0.35, 60)', '12', 'L / 2', 'headDepth * 0.5 - P', 'hInst + max(0, (A - headH) / 2 - 16)', METAL),
    blocoZ('alcaLat', 'Braços laterais da alça', 'generico', '12', 'min(P * 0.3, 50)', 'min(A, headH + 20)', 'i == 1 ? 6 : L - 6', 'headDepth * 0.5 - P', 'hInst + max(0, (A - (headH + 20)) / 2)', METAL, { repetir: '2' }),
    blocoY('braco', 'Braço articulado', 'generico', 'max(20, min(L * 0.22, 70))', 'max(20, min(A * 0.28, 70))', 'max(10, P - 8 - headDepth)', 'L / 2', 'headDepth - P', 'hInst + A / 2', METAL),
    cilindroY('prensas', 'Entradas na placa de parede', 'generico', '16', '6', 'L / 2', '-6', 'i == 1 ? hInst + A / 2 : hInst + A * 0.25', PRETO, { repetir: '2' }),
  ],
  ligacoes: [
    ligacaoForca(['L / 2', '0', 'hInst + A / 2'], ['0', '1', '0']),
    ligacaoEletroduto('eletroduto', 'Entrada de eletroduto: parede', ['L / 2', '0', 'hInst + A * 0.25'], ['0', '1', '0']),
  ],
  tipos: [
    tipoLuminaria('ref10', 'Refletor 10 W', { L: 160, A: 200, P: 120, hInst: 2000, potencia: 10, fluxoLuminoso: 1000, temperaturaCor: 5000 }),
    tipoLuminaria('ref30', 'Refletor 30 W', { L: 190, A: 220, P: 130, hInst: 2000, potencia: 30, fluxoLuminoso: 2850, temperaturaCor: 5000 }),
    tipoLuminaria('ref50', 'Refletor 50 W', { L: 220, A: 240, P: 140, hInst: 2000, potencia: 50, fluxoLuminoso: 4750, temperaturaCor: 5000 }),
    tipoLuminaria('ref100', 'Refletor 100 W', { L: 280, A: 260, P: 150, hInst: 2000, potencia: 100, fluxoLuminoso: 9500, temperaturaCor: 5000 }),
    tipoLuminaria('ref150', 'Refletor 150 W', { L: 320, A: 280, P: 170, hInst: 2000, potencia: 150, fluxoLuminoso: 14250, temperaturaCor: 5000 }),
    tipoLuminaria('ref200', 'Refletor 200 W', { L: 360, A: 300, P: 190, hInst: 2000, potencia: 200, fluxoLuminoso: 19000, temperaturaCor: 5000 }),
  ],
  tipoPadrao: 'ref100',
  simbolos: [
    simboloPlanta('Refletor externo (planta)', [
      mascaraRetangulo('0', '0 - P', 'L', '0'),
      mascaraRetangulo('L * 0.08', '0 - P * 0.96', 'L * 0.92', '0 - P * 0.52', true),
      { tipo: 'linha', de: ['L * 0.12', '0 - P * 0.74'], ate: ['L * 0.42', '0 - P * 0.74'] },
      { tipo: 'linha', de: ['L * 0.58', '0 - P * 0.74'], ate: ['L * 0.88', '0 - P * 0.74'] },
      { tipo: 'linha', de: ['L / 2', '0 - P * 0.52'], ate: ['L / 2', '0 - P * 0.10'] },
    ]),
  ],
  luz: {
    tipo: 'spot',
    cor: { modo: 'kelvin', kelvin: 5000 },
    fluxoLm: 9500,
    conesGraus: { interno: 25, externo: 60 },
    projetaSombra: true,
    lampadaVisivel: true,
    posicaoLocalMm: { x: 140, y: -155, z: 2130 },
    direcaoLocal: { x: 0, y: -1, z: 0 },
  },
});

// ───────────────────────── 4. fita LED com perfil e driver ─────────────────────────

const FITA_PERFIL: Familia = familiaExtra({
  id: 'fam_luminaria_fita_led_perfil',
  nome: 'Fita LED com perfil de alumínio',
  descricao:
    'Trecho linear de 1 m de fita LED em perfil de alumínio com difusor branco opaco, abas para embutir ou corpo para sobrepor e driver interno. Alimentação e passagem nas extremidades. CONFERIR dimensões e fotometria.',
  hospedagem: 'nivel',
  montagemTeto: { modo: 'sobreposta' },
  parametros: [
    ...parametrosComuns(),
    comprimento('L', 'Comprimento', 1000, 100, 3000, 1),
    comprimento('A', 'Altura', 18, 16, 100, 1),
    comprimento('P', 'Largura', 30, 12, 120, 1),
    comprimento('E', 'Espessura do difusor', 4, 1, 12, 1),
    enumerado('instalacao', 'Instalação', 'sobreposto', [['sobreposto', 'Sobreposto'], ['embutido', 'Embutido']]),
    derivado('hDriver', 'Altura do driver', 'max(2, min(12, A - E - 2))'),
    derivado('compDriver', 'Comprimento do driver', 'min(140, L * 0.25)'),
    ...parametrosFotometria(12, 1200, 4000),
  ],
  corpos: [
    blocoX('perfil', 'Perfil de alumínio', 'corpo', 'A - E', 'P', 'L', '0', 'P / 2', 'E + (A - E) / 2', ALUMINIO),
    blocoX('difusor', 'Difusor linear', 'visor', 'E', 'P - 8', 'max(20, L - 8)', '4', 'P / 2', 'E / 2', DIFUSOR),
    blocoX('abas', 'Abas do perfil embutido', 'generico', 'E', '6', 'L', '0', 'i == 1 ? 3 : P - 3', 'E / 2', ALUMINIO, { quando: 'instalacao == "embutido"', repetir: '2' }),
    blocoX('driver', 'Driver interno', 'generico', 'hDriver', 'max(6, min(P - 12, 24))', 'compDriver', 'min(120, L * 0.12)', 'P / 2', 'E + (A - E) / 2', PRETO),
    cilindroX('prensas', 'Entradas nas extremidades', 'generico', '10', '8', 'i == 1 ? 0 : L - 8', 'P / 2', 'A / 2', PRETO, { repetir: '2' }),
  ],
  ligacoes: [
    ligacaoForca(['0', 'P / 2', 'A / 2'], ['-1', '0', '0']),
    ligacaoEletroduto('eletroduto', 'Passagem de eletroduto: extremidade direita', ['L', 'P / 2', 'A / 2'], ['1', '0', '0']),
  ],
  tipos: [
    tipoLuminaria('sobreposto', 'Fita LED 1000 mm sobreposta', { L: 1000, A: 18, P: 30, E: 4, instalacao: 'sobreposto', potencia: 12, fluxoLuminoso: 1200, temperaturaCor: 4000 }),
    tipoLuminaria('embutido', 'Fita LED 1000 mm embutida', { L: 1000, A: 18, P: 30, E: 4, instalacao: 'embutido', potencia: 12, fluxoLuminoso: 1200, temperaturaCor: 4000 }),
  ],
  tipoPadrao: 'sobreposto',
  simbolos: [simboloLinear()],
  luz: {
    tipo: 'area',
    forma: 'linha',
    cor: { modo: 'kelvin', kelvin: 4000 },
    fluxoLm: 1200,
    tamanhoMm: { largura: 1000 },
    projetaSombra: false,
    lampadaVisivel: true,
    posicaoLocalMm: { x: 500, y: 15, z: -5 },
    direcaoLocal: { x: 0, y: 0, z: -1 },
  },
});


/** Luminárias extras 1 a 4 (calha T8, forro modular, refletor externo e fita LED). */
export const LUMINARIAS_EXTRAS_031_A: Familia[] = [
  CALHA_T8,
  FORRO_MODULAR,
  REFLETOR_EXTERNO,
  FITA_PERFIL,
];
