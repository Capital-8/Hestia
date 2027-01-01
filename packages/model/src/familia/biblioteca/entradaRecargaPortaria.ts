import type { Familia, Parametro } from '../tipos.ts';
import { familiaAparelho, ligacaoDe } from './coberturaApoio.ts';
import { corposCamera, naBase, simbolosCamera } from './entradaPortariaCamera.ts';
import { corposVideoporteiroExterno, corposVideoporteiroInterno, simbolosVideoporteiroExterno, simbolosVideoporteiroInterno } from './entradaPortariaVideoporteiro.ts';
import { PONTA_CONECTOR, QUEDA_ENTRADA, SENTIDO_CONECTOR, X_PRENSA, corposCarregador, simbolosCarregador } from './entradaRecargaCarregador.ts';
import { INOX, PRETO } from './eletroFormas.ts';
import { comprimento, derivado, enumerado, inteiro } from './novosApoio.ts';

/*
 * Recarga do carro elétrico, portaria e vigilância: aparelhos de parede (parede em y = 0, corpo para -Y) ligados à rede elétrica e
 * de dados. As medidas dos tipos são de fichas técnicas e manuais publicados no Brasil, sem marca. Os corpos ficam nos arquivos
 * `entradaRecargaCarregador.ts`, `entradaPortariaVideoporteiro.ts` e `entradaPortariaCamera.ts`.
 */

const numero = (id: string, nome: string, padrao: number, min: number, max: number, passo: number, grupo = 'Elétrica'): Parametro =>
  ({ id, nome, tipo: 'numero', escopo: 'tipo', padrao, min, max, passo, grupo });
const tensao = (padrao: number, opcoes: readonly number[]): Parametro =>
  ({ id: 'tensao', nome: 'Tensão nominal (V)', tipo: 'enum', escopo: 'tipo', padrao, grupo: 'Elétrica', opcoes: opcoes.map((v) => ({ valor: v, rotulo: `${v} V` })) });
const DADOS = 'Rede de dados';
const FORCA = 'Elétrica';
const ELETRODUTOS = 'Eletrodutos';
const CARGA = { potencia: 'potencia', tensao: 'tensao' };

// ───────────────────────── carregador de carro elétrico ─────────────────────────

const NA_PAREDE = { quando: 'montagem == "parede"' };
const NO_PEDESTAL = { quando: 'montagem == "pedestal"' };
const entradaParede = (dx: number): [string, string, string] => [`L / 2 - ${X_PRENSA} + (${dx})`, '0', `zB - ${QUEDA_ENTRADA}`];
const entradaPiso = (dx: number): [string, string, string] => [`L / 2 + (${dx})`, '0 - 75', '0'];

export const FAMILIA_CARREGADOR_VEICULAR: Familia = familiaAparelho({
  id: 'fam_carregador_veicular',
  nome: 'Carregador de carro elétrico (wallbox)',
  categoria: 'dispositivo_eletrico',
  disciplina: 'eletrico',
  descricao: 'Estação de recarga de carro elétrico com cabo fixo e conector Tipo 2: caixa de plástico com barra de LED, leitor de cartão e suporte do conector na frente, cabo enrolado num gancho. Na parede, com a alimentação por eletroduto embaixo do aparelho, ou em pedestal de chapa chumbado no piso. Circuito exclusivo com disjuntor e DR próprios. CONFERIR: bitola, proteção e afastamentos (200 mm dos lados e 300 mm acima e abaixo) no manual do fabricante.',
  hospedagem: 'parede',
  parametros: [
    comprimento('L', 'Largura', 181, 160, 320, 1),
    comprimento('A', 'Altura', 325, 280, 450, 1),
    comprimento('P', 'Profundidade', 87, 70, 160, 1),
    enumerado('montagem', 'Montagem', 'parede', [['parede', 'Parede'], ['pedestal', 'Pedestal no piso']]),
    comprimento('hInst', 'Altura da base do aparelho (parede)', 1100, 850, 1500, 10),
    comprimento('altPed', 'Altura do pedestal', 1350, 1250, 1600, 10),
    enumerado('forma', 'Forma da tampa', 'abaulada', [['abaulada', 'Abaulada'], ['arredondada', 'Pontas arredondadas']], 'tipo'),
    enumerado('conector', 'Conector', 'suporte', [['suporte', 'Guardado no suporte'], ['pendurado', 'Pendurado no gancho']]),
    enumerado('cor', 'Cor da tampa', PRETO, [[PRETO, 'Preto'], ['comp_branco', 'Branco'], ['comp_cinza_quadro', 'Cinza']]),
    comprimento('dVolta', 'Diâmetro das voltas do cabo', 390, 300, 450, 10),
    numero('dCabo', 'Diâmetro do cabo de recarga (mm)', 12, 9, 20, 0.5, 'Bitola'),
    numero('dEletroduto', 'Diâmetro do eletroduto (mm)', 25, 20, 32, 1, 'Bitola'),
    numero('potencia', 'Potência nominal (W)', 7400, 3000, 22000, 100),
    tensao(220, [127, 220, 380]),
    derivado('yF', 'Plano de encosto (Y)', 'montagem == "pedestal" ? 0 - 125 : 0'),
    derivado('zB', 'Base do aparelho (Z)', 'montagem == "pedestal" ? altPed - A : hInst'),
    derivado('gCon', 'Giro do conector', 'conector == "suporte" ? 0 : 0 - 138'),
    derivado('xCon', 'Conector (X)', 'conector == "suporte" ? L / 2 : L / 2 + dVolta / 2 + 46'),
    derivado('yCon', 'Conector (Y)', 'conector == "suporte" ? yF - P - 9 : yF - 130'),
    derivado('zCon', 'Conector (Z)', 'conector == "suporte" ? zB + A * 0.215 : zB - dVolta / 2 - 440'),
  ],
  corpos: corposCarregador(),
  ligacoes: [
    ligacaoDe('eletroduto', 'Eletroduto de alimentação', 'eletroduto', ELETRODUTOS, 'ambos', entradaParede(0), ['0', '1', '0'], 'dEletroduto', NA_PAREDE),
    ligacaoDe('forca', 'Alimentação elétrica', 'eletrica_forca', FORCA, 'entrada', entradaParede(-6), ['0', '1', '0'], 'dCabo', { ...NA_PAREDE, propriedades: CARGA }),
    ligacaoDe('dados', 'Rede de dados', 'eletrica_dados', DADOS, 'ambos', entradaParede(6), ['0', '1', '0'], '6', NA_PAREDE),
    ligacaoDe('eletroduto_piso', 'Eletroduto de alimentação pelo piso', 'eletroduto', ELETRODUTOS, 'ambos', entradaPiso(0), ['0', '0', '-1'], 'dEletroduto', NO_PEDESTAL),
    ligacaoDe('forca_piso', 'Alimentação elétrica pelo piso', 'eletrica_forca', FORCA, 'entrada', entradaPiso(-6), ['0', '0', '-1'], 'dCabo', { ...NO_PEDESTAL, propriedades: CARGA }),
    ligacaoDe('dados_piso', 'Rede de dados pelo piso', 'eletrica_dados', DADOS, 'ambos', entradaPiso(6), ['0', '0', '-1'], '6', NO_PEDESTAL),
    ligacaoDe('saida_veiculo', 'Saída para o veículo (conector Tipo 2)', 'eletrica_forca', FORCA, 'saida', PONTA_CONECTOR, SENTIDO_CONECTOR, 'dCabo', { propriedades: CARGA }),
  ],
  simbolos: simbolosCarregador(),
  ifc: { classe: 'IFCOUTLET', tipoPredefinido: 'POWEROUTLET' },
  tipos: [
    { id: 'mono7_4', nome: 'Monofásico 7,4 kW, 220 V (181 × 325 × 87)', valores: { L: 181, A: 325, P: 87, forma: 'abaulada', dCabo: 12, dEletroduto: 25, potencia: 7400, tensao: 220 } },
    { id: 'mono7_4_conectado', nome: 'Monofásico 7,4 kW com rede de dados (201 × 365 × 99)', valores: { L: 201, A: 365, P: 99, forma: 'arredondada', dCabo: 12, dEletroduto: 25, potencia: 7400, tensao: 220 } },
    { id: 'tri22', nome: 'Trifásico 22 kW, 380 V (226 × 374 × 110)', valores: { L: 226, A: 374, P: 110, forma: 'arredondada', dCabo: 16.5, dEletroduto: 32, potencia: 22000, tensao: 380 } },
  ],
  tipoPadrao: 'mono7_4',
});

// ───────────────────────── videoporteiro ─────────────────────────

/** Ligações no fundo, na altura da caixa 4×2 atrás do aparelho: eletroduto no centro, força e dados ao lado. */
const noFundo = (dx: number, z: string): [string, string, string] => [`L / 2 + (${dx})`, '0', z];
const ligacoesPorteiro = (z: string): Familia['ligacoes'] => [
  ligacaoDe('eletroduto', 'Eletroduto no fundo', 'eletroduto', ELETRODUTOS, 'ambos', noFundo(0, z), ['0', '1', '0'], 'dEletroduto'),
  ligacaoDe('forca', 'Alimentação elétrica', 'eletrica_forca', FORCA, 'entrada', noFundo(-18, z), ['0', '1', '0'], '6', { propriedades: CARGA }),
  ligacaoDe('dados', 'Áudio e vídeo entre os módulos (cabo de rede)', 'eletrica_dados', DADOS, 'ambos', noFundo(18, z), ['0', '1', '0'], '6'),
];
const DUTO_PORTEIRO = numero('dEletroduto', 'Diâmetro do eletroduto (mm)', 25, 16, 32, 1, 'Bitola');

export const FAMILIA_VIDEOPORTEIRO_EXTERNO: Familia = familiaAparelho({
  id: 'fam_videoporteiro_externo',
  nome: 'Videoporteiro: módulo externo',
  categoria: 'dispositivo_eletrico',
  disciplina: 'eletrico',
  descricao: 'Módulo externo de videoporteiro, para o portão ou a porta: câmera, dois LEDs infravermelhos, botão de chamada com anel de luz, alto-falante e microfone, sob uma aba de chuva. Vai sobre a parede ou a caixa 4×2, com a câmera a cerca de 1,60 m do piso, e comanda a fechadura elétrica de 12 V. Fala com o monitor interno por cabo de rede, em eletroduto separado do da força. CONFERIR: fiação e distâncias no manual do fabricante.',
  hospedagem: 'parede',
  parametros: [
    comprimento('L', 'Largura', 107, 80, 160, 1),
    comprimento('A', 'Altura', 160, 130, 260, 1),
    comprimento('P', 'Profundidade (com a aba)', 50, 30, 80, 1),
    comprimento('hInst', 'Altura da base do aparelho', 1490, 800, 1800, 10),
    enumerado('cor', 'Acabamento da frente', INOX, [[INOX, 'Aço escovado'], [PRETO, 'Preto'], ['comp_branco', 'Branco']]),
    DUTO_PORTEIRO,
    numero('potencia', 'Potência em uso (W)', 4, 1, 30, 0.5),
    tensao(127, [12, 127, 220]),
  ],
  corpos: corposVideoporteiroExterno(),
  ligacoes: [
    ...ligacoesPorteiro('hInst + A / 2') ?? [],
    ligacaoDe('fechadura', 'Saída para a fechadura elétrica (12 V)', 'eletrica_forca', FORCA, 'saida', noFundo(0, 'hInst + A / 2 - 22'), ['0', '1', '0'], '5', { propriedades: { tensao: '12' } }),
  ],
  simbolos: simbolosVideoporteiroExterno(),
  ifc: { classe: 'IFCAUDIOVISUALAPPLIANCE', tipoPredefinido: 'CAMERA' },
  tipos: [
    { id: 'aco107', nome: 'Frente de aço escovado (107 × 160 × 50)', valores: { L: 107, A: 160, P: 50, cor: INOX, potencia: 4, tensao: 127 } },
  ],
  tipoPadrao: 'aco107',
});

export const FAMILIA_VIDEOPORTEIRO_INTERNO: Familia = familiaAparelho({
  id: 'fam_videoporteiro_interno',
  nome: 'Videoporteiro: monitor interno',
  categoria: 'dispositivo_eletrico',
  disciplina: 'eletrico',
  descricao: 'Monitor interno de videoporteiro, de parede: viva-voz com tela de 7 polegadas e teclas ao lado, ou tela de 4 polegadas com monofone e cordão espiralado. Tela na altura dos olhos, a cerca de 1,60 m do piso. Alimentação pela rede e cabo de rede até o módulo externo. CONFERIR: fiação e distâncias no manual do fabricante.',
  hospedagem: 'parede',
  parametros: [
    comprimento('L', 'Largura', 239, 180, 320, 1),
    comprimento('A', 'Altura', 113, 100, 240, 1),
    comprimento('P', 'Profundidade', 34, 22, 80, 1),
    comprimento('hInst', 'Altura da base do aparelho', 1540, 800, 1800, 10),
    enumerado('modelo', 'Modelo', 'viva_voz', [['viva_voz', 'Viva-voz, tela larga'], ['monofone', 'Com monofone']], 'tipo'),
    enumerado('cor', 'Cor do gabinete', PRETO, [[PRETO, 'Preto'], ['comp_branco', 'Branco']]),
    DUTO_PORTEIRO,
    numero('potencia', 'Potência em uso (W)', 4, 1, 30, 0.5),
    tensao(127, [12, 127, 220]),
  ],
  corpos: corposVideoporteiroInterno(),
  ligacoes: ligacoesPorteiro('hInst + A * 0.55') ?? [],
  simbolos: simbolosVideoporteiroInterno(),
  ifc: { classe: 'IFCAUDIOVISUALAPPLIANCE', tipoPredefinido: 'DISPLAY' },
  tipos: [
    { id: 'tela7', nome: 'Viva-voz, tela de 7 pol. (239 × 113 × 34)', valores: { L: 239, A: 113, P: 34, hInst: 1540, modelo: 'viva_voz', cor: PRETO, potencia: 4 } },
    { id: 'tela4_monofone', nome: 'Com monofone, tela de 4 pol. (205 × 190 × 35)', valores: { L: 205, A: 190, P: 35, hInst: 1480, modelo: 'monofone', cor: 'comp_branco', potencia: 4 } },
    { id: 'tela4_3_monofone', nome: 'Com monofone, tela de 4,3 pol. (207 × 191 × 61)', valores: { L: 207, A: 191, P: 61, hInst: 1480, modelo: 'monofone', cor: 'comp_branco', potencia: 6.5 } },
  ],
  tipoPadrao: 'tela7',
});

// ───────────────────────── câmera de segurança ─────────────────────────

const PARA_TRAS: [string, string, string] = ['0', 'sin(giroBase)', '0 - cos(giroBase)'];
const angulo = (id: string, nome: string, padrao: number, min: number, max: number): Parametro =>
  ({ id, nome, tipo: 'angulo', escopo: 'instancia', padrao, min, max, passo: 1, grupo: 'Visada' });

export const FAMILIA_CAMERA_SEGURANCA: Familia = familiaAparelho({
  id: 'fam_camera_seguranca',
  nome: 'Câmera de segurança',
  categoria: 'dispositivo_eletrico',
  disciplina: 'eletrico',
  descricao: 'Câmera de segurança IP de uso externo, bullet (corpo com para-sol e articulação na base) ou dome (globo em soquete), com lente atrás de vidro escuro e LEDs infravermelhos em volta. `pan` e `tilt` apontam a câmera. Na parede ou no forro, com o cabo de rede (PoE, que também alimenta) ou a fonte de 12 V entrando pelo fundo da base. CONFERIR: altura, campo de visão e caixa de passagem no manual do fabricante.',
  hospedagem: 'parede',
  parametros: [
    comprimento('L', 'Diâmetro', 70, 60, 130, 1),
    comprimento('A', 'Altura da base', 70, 60, 130, 1),
    comprimento('P', 'Comprimento a partir do apoio', 163, 75, 260, 1),
    enumerado('modelo', 'Modelo', 'bullet', [['bullet', 'Bullet'], ['dome', 'Dome']], 'tipo'),
    enumerado('montagem', 'Montagem', 'parede', [['parede', 'Parede'], ['teto', 'Forro ou laje']]),
    comprimento('hInst', 'Altura do centro da base (ou do forro)', 2700, 1800, 6000, 10),
    angulo('pan', 'Giro para os lados (pan)', 20, -80, 80),
    angulo('tilt', 'Inclinação para baixo (tilt)', 20, 0, 80),
    { id: 'campo', nome: 'Campo de visão horizontal (graus)', tipo: 'numero', escopo: 'tipo', padrao: 86, min: 30, max: 120, passo: 1, grupo: 'Visada' },
    inteiro('nLed', 'LEDs infravermelhos', 2, 2, 24, 'tipo'),
    enumerado('cor', 'Cor do corpo', 'comp_branco', [['comp_branco', 'Branco'], [PRETO, 'Preto']]),
    numero('dEletroduto', 'Diâmetro do eletroduto (mm)', 20, 16, 32, 1, 'Bitola'),
    numero('potencia', 'Potência máxima (W)', 4.2, 1, 30, 0.1),
    derivado('giroBase', 'Giro da base', 'montagem == "teto" ? 180 : 90'),
    derivado('cy', 'Centro da base (Y)', 'montagem == "teto" ? 0 - L / 2 : 0'),
    derivado('braco', 'Distância do apoio ao pivô', 'modelo == "dome" ? P - L * 0.344 : P * 0.277'),
  ],
  corpos: corposCamera(),
  ligacoes: [
    ligacaoDe('eletroduto', 'Eletroduto no fundo da base', 'eletroduto', ELETRODUTOS, 'ambos', naBase('0', '0', '0'), PARA_TRAS, 'dEletroduto'),
    ligacaoDe('dados_poe', 'Cabo de rede com alimentação (PoE)', 'eletrica_dados', DADOS, 'ambos', naBase('6', '0', '0'), PARA_TRAS, '6', { propriedades: { potencia: 'potencia' } }),
    ligacaoDe('forca', 'Alimentação 12 V (sem PoE)', 'eletrica_forca', FORCA, 'entrada', naBase('(0 - 6)', '0', '0'), PARA_TRAS, '5', { propriedades: { potencia: 'potencia', tensao: '12' } }),
  ],
  simbolos: simbolosCamera(),
  ifc: { classe: 'IFCAUDIOVISUALAPPLIANCE', tipoPredefinido: 'CAMERA' },
  verificacoes: [
    { id: 'domeNoForro', severidade: 'aviso', condicao: 'modelo == "dome" && montagem == "teto" && tilt < 40', mensagem: 'No forro, incline a câmera dome 40° ou mais: abaixo disso o soquete encobre a lente.' },
  ],
  tipos: [
    { id: 'bullet70', nome: 'Bullet Ø 70 × 163, lente 3,6 mm', valores: { L: 70, A: 70, P: 163, modelo: 'bullet', montagem: 'parede', campo: 86, nLed: 2, potencia: 4.2, tilt: 20 } },
    { id: 'bullet80', nome: 'Bullet Ø 80 × 199, lente 2,8 mm', valores: { L: 80, A: 80, P: 199, modelo: 'bullet', montagem: 'parede', campo: 99, nLed: 2, potencia: 4, tilt: 20 } },
    { id: 'dome109', nome: 'Dome Ø 109 × 86, lente 2,8 mm', valores: { L: 109, A: 109, P: 86, modelo: 'dome', montagem: 'parede', campo: 101, nLed: 12, potencia: 4.2, tilt: 30 } },
    { id: 'dome109_teto', nome: 'Dome Ø 109 × 86 no forro, lente 2,8 mm', valores: { L: 109, A: 109, P: 86, modelo: 'dome', montagem: 'teto', campo: 101, nLed: 12, potencia: 4.2, tilt: 50 } },
  ],
  tipoPadrao: 'bullet70',
});

export const RECARGA_PORTARIA: Familia[] = [FAMILIA_CARREGADOR_VEICULAR, FAMILIA_VIDEOPORTEIRO_EXTERNO, FAMILIA_VIDEOPORTEIRO_INTERNO, FAMILIA_CAMERA_SEGURANCA];
