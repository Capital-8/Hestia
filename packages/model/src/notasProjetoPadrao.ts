import type { Project } from './types.ts';

/*
 * Dados padrão das notas de projeto (ficha M70, seções 1 a 6 das notas de projeto).
 * Todo valor é "valor típico de mercado (conferir)" e o usuário o edita na tela "Notas de projeto" (ficha M71).
 * A leitura é por `notaDe`: vale o valor editado no projeto; sem ele, vale o padrão desta tabela.
 * A seção de dimensionamento fica nas tabelas da ficha M66, não aqui.
 */

export interface NotaPadrao {
  chave: string;
  rotulo: string;
  valor: number;
  unidade: 'mm' | 'DN' | '%' | 'm' | 'L' | 'un' | 'VA' | 'V' | 'lx' | 'cm²' | '';
  grupo: string;
  conferir: true;
}

const ALTURAS = 'Alturas de pontos';
const DIAMETROS = 'Diâmetros mínimos por aparelho e por trecho';
const DECLIVIDADES = 'Declividades';
const BARRAS = 'Barras e conexões';
const CIRCUITOS = 'Circuitos';
const INCENDIO = 'Preventivo de incêndio';

/** Grupos na ordem das seções das notas de projeto. */
export const GRUPOS_NOTAS: readonly string[] = [ALTURAS, DIAMETROS, DECLIVIDADES, BARRAS, CIRCUITOS, INCENDIO];

/** Uma linha por chave das seções 1 a 6, na ordem do arquivo de notas. Tratar sempre como somente leitura. */
export const NOTAS_PADRAO: readonly NotaPadrao[] = [
  // CONFERIR: valor típico de mercado (conferir).
  { chave: 'altura.tomadaBaixa', rotulo: 'Tomada baixa', valor: 300, unidade: 'mm', grupo: ALTURAS, conferir: true },
  { chave: 'altura.tomadaMedia', rotulo: 'Tomada média (bancada, cabeceira)', valor: 1100, unidade: 'mm', grupo: ALTURAS, conferir: true },
  { chave: 'altura.tomadaAlta', rotulo: 'Tomada alta', valor: 1700, unidade: 'mm', grupo: ALTURAS, conferir: true },
  { chave: 'altura.tomadaArCondicionado', rotulo: 'Tomada de ar-condicionado', valor: 2200, unidade: 'mm', grupo: ALTURAS, conferir: true },
  { chave: 'altura.interruptor', rotulo: 'Interruptor e ponto de comando', valor: 1100, unidade: 'mm', grupo: ALTURAS, conferir: true },
  { chave: 'altura.pontoTv', rotulo: 'Ponto de TV, dados e telefone (parede)', valor: 300, unidade: 'mm', grupo: ALTURAS, conferir: true },
  { chave: 'altura.quadroCentro', rotulo: 'Quadro de distribuição (centro)', valor: 1500, unidade: 'mm', grupo: ALTURAS, conferir: true },
  { chave: 'altura.arandela', rotulo: 'Arandela de parede', valor: 2000, unidade: 'mm', grupo: ALTURAS, conferir: true },
  { chave: 'altura.aguaLavatorio', rotulo: 'Ponto de água fria do lavatório', valor: 600, unidade: 'mm', grupo: ALTURAS, conferir: true },
  { chave: 'altura.aguaPia', rotulo: 'Ponto de água da pia de cozinha', valor: 650, unidade: 'mm', grupo: ALTURAS, conferir: true },
  { chave: 'altura.aguaTanque', rotulo: 'Ponto de água do tanque', valor: 650, unidade: 'mm', grupo: ALTURAS, conferir: true },
  { chave: 'altura.aguaMaquina', rotulo: 'Ponto de água da máquina de lavar roupa', valor: 600, unidade: 'mm', grupo: ALTURAS, conferir: true },
  { chave: 'altura.aguaChuveiro', rotulo: 'Ponto de água do chuveiro', valor: 2100, unidade: 'mm', grupo: ALTURAS, conferir: true },
  { chave: 'altura.aguaVasoCaixa', rotulo: 'Ponto de água do vaso com caixa acoplada', valor: 250, unidade: 'mm', grupo: ALTURAS, conferir: true },
  { chave: 'altura.torneiraJardim', rotulo: 'Torneira de jardim', valor: 600, unidade: 'mm', grupo: ALTURAS, conferir: true },
  { chave: 'altura.registroGaveta', rotulo: 'Registro de gaveta (geral do ambiente)', valor: 1800, unidade: 'mm', grupo: ALTURAS, conferir: true },
  { chave: 'altura.registroPressao', rotulo: 'Registro de pressão (chuveiro)', valor: 1200, unidade: 'mm', grupo: ALTURAS, conferir: true },
  { chave: 'altura.esgotoLavatorio', rotulo: 'Saída de esgoto do lavatório', valor: 500, unidade: 'mm', grupo: ALTURAS, conferir: true },
  { chave: 'altura.esgotoPia', rotulo: 'Saída de esgoto da pia', valor: 500, unidade: 'mm', grupo: ALTURAS, conferir: true },
  { chave: 'altura.esgotoTanque', rotulo: 'Saída de esgoto do tanque', valor: 500, unidade: 'mm', grupo: ALTURAS, conferir: true },
  { chave: 'altura.esgotoMaquina', rotulo: 'Saída de esgoto da máquina (tubo de espera)', valor: 900, unidade: 'mm', grupo: ALTURAS, conferir: true },

  // CONFERIR: valor típico de mercado (conferir).
  { chave: 'dn.esgoto.vaso', rotulo: 'Esgoto do vaso sanitário', valor: 100, unidade: 'DN', grupo: DIAMETROS, conferir: true },
  { chave: 'dn.esgoto.lavatorio', rotulo: 'Esgoto do lavatório', valor: 40, unidade: 'DN', grupo: DIAMETROS, conferir: true },
  { chave: 'dn.esgoto.pia', rotulo: 'Esgoto da pia de cozinha', valor: 50, unidade: 'DN', grupo: DIAMETROS, conferir: true },
  { chave: 'dn.esgoto.tanque', rotulo: 'Esgoto do tanque', valor: 40, unidade: 'DN', grupo: DIAMETROS, conferir: true },
  { chave: 'dn.esgoto.maquina', rotulo: 'Esgoto da máquina de lavar roupa', valor: 50, unidade: 'DN', grupo: DIAMETROS, conferir: true },
  { chave: 'dn.esgoto.ralo', rotulo: 'Ralo e caixa sifonada (saída)', valor: 50, unidade: 'DN', grupo: DIAMETROS, conferir: true },
  { chave: 'dn.af.ramalAparelho', rotulo: 'Água fria, ramal do aparelho', valor: 20, unidade: 'DN', grupo: DIAMETROS, conferir: true },
  { chave: 'dn.af.subramal', rotulo: 'Água fria, sub-ramal e coluna de ambiente', valor: 25, unidade: 'DN', grupo: DIAMETROS, conferir: true },
  { chave: 'dn.af.barrilete', rotulo: 'Água fria, barrilete e saída do reservatório', valor: 32, unidade: 'DN', grupo: DIAMETROS, conferir: true },
  { chave: 'dn.aq.ramal', rotulo: 'Água quente, ramal', valor: 22, unidade: 'DN', grupo: DIAMETROS, conferir: true },
  { chave: 'dn.gas.ramal', rotulo: 'Gás, ramal de ponto', valor: 15, unidade: 'DN', grupo: DIAMETROS, conferir: true },
  { chave: 'dn.gas.prumada', rotulo: 'Gás, prumada', valor: 25, unidade: 'DN', grupo: DIAMETROS, conferir: true },
  { chave: 'dn.vent.ramal', rotulo: 'Ventilação, ramal', valor: 50, unidade: 'DN', grupo: DIAMETROS, conferir: true },
  { chave: 'dn.vent.coluna', rotulo: 'Ventilação, coluna', valor: 75, unidade: 'DN', grupo: DIAMETROS, conferir: true },
  { chave: 'dn.pluvial.condutor', rotulo: 'Pluvial, condutor vertical', valor: 100, unidade: 'DN', grupo: DIAMETROS, conferir: true },
  { chave: 'dn.pluvial.coletor', rotulo: 'Pluvial, coletor horizontal', valor: 150, unidade: 'DN', grupo: DIAMETROS, conferir: true },
  { chave: 'dn.inc.sprinklerRamal', rotulo: 'Incêndio, ramal de chuveiros automáticos', valor: 25, unidade: 'DN', grupo: DIAMETROS, conferir: true },
  { chave: 'dn.inc.rede', rotulo: 'Incêndio, rede de hidrantes', valor: 65, unidade: 'DN', grupo: DIAMETROS, conferir: true },
  { chave: 'dn.inc.recalque', rotulo: 'Incêndio, recalque', valor: 75, unidade: 'DN', grupo: DIAMETROS, conferir: true },
  { chave: 'dn.eletroduto.leve', rotulo: 'Eletroduto de embutir', valor: 20, unidade: 'DN', grupo: DIAMETROS, conferir: true },
  { chave: 'dn.eletroduto.alimentador', rotulo: 'Eletroduto de alimentador e de laje', valor: 40, unidade: 'DN', grupo: DIAMETROS, conferir: true },

  // CONFERIR: valor típico de mercado (conferir).
  { chave: 'decl.esgoto.ateDn75', rotulo: 'Esgoto, DN até 75', valor: 2, unidade: '%', grupo: DECLIVIDADES, conferir: true },
  { chave: 'decl.esgoto.dn100ouMais', rotulo: 'Esgoto, DN 100 ou mais', valor: 1, unidade: '%', grupo: DECLIVIDADES, conferir: true },
  { chave: 'decl.pluvial', rotulo: 'Pluvial horizontal', valor: 1, unidade: '%', grupo: DECLIVIDADES, conferir: true },
  { chave: 'decl.ventilacao', rotulo: 'Ventilação, ramal (sobe para a coluna)', valor: 1, unidade: '%', grupo: DECLIVIDADES, conferir: true },
  { chave: 'decl.aguaFriaQuenteGas', rotulo: 'Água fria, quente e gás', valor: 0, unidade: '%', grupo: DECLIVIDADES, conferir: true },

  // CONFERIR: valor típico de mercado (conferir).
  { chave: 'barra.comprimentoTubo', rotulo: 'Comprimento de barra de tubo', valor: 6000, unidade: 'mm', grupo: BARRAS, conferir: true },
  { chave: 'conexao.trechoMinimo', rotulo: 'Tubo mínimo entre conexões vizinhas', valor: 10, unidade: 'mm', grupo: BARRAS, conferir: true },
  { chave: 'eletroduto.descontoLaje', rotulo: 'Distância do eixo do eletroduto horizontal abaixo do topo da laje do pavimento (mm)', valor: 100, unidade: 'mm', grupo: BARRAS, conferir: true },
  { chave: 'eletroduto.recobrimentoParede', rotulo: 'Recobrimento do eletroduto embutido na parede (eixo até a face acabada, mm)', valor: 20, unidade: 'mm', grupo: BARRAS, conferir: true },
  { chave: 'eletroduto.maxCurvasEntreCaixas', rotulo: 'Curvas entre caixas de passagem', valor: 3, unidade: 'un', grupo: BARRAS, conferir: true },
  { chave: 'eletroduto.maxTrechoSemCaixa', rotulo: 'Trecho reto máximo sem caixa (mm)', valor: 15000, unidade: 'mm', grupo: BARRAS, conferir: true },
  { chave: 'eletrica.maxCircuitosPorEletroduto', rotulo: 'Circuitos diferentes por eletroduto (verificação, não bloqueia o traçado)', valor: 3, unidade: 'un', grupo: BARRAS, conferir: true },
  { chave: 'eletrica.maxDispositivosCaixa4x2', rotulo: 'Dispositivos por caixa 4x2 (de circuitos iguais ou diferentes)', valor: 3, unidade: 'un', grupo: BARRAS, conferir: true },
  { chave: 'eletrica.maxDispositivosCaixa4x4', rotulo: 'Dispositivos por caixa 4x4', valor: 6, unidade: 'un', grupo: BARRAS, conferir: true },
  { chave: 'eletrica.maxDispositivosCaixaOctogonal', rotulo: 'Dispositivos por caixa octogonal de teto', valor: 1, unidade: 'un', grupo: BARRAS, conferir: true },
  { chave: 'eletrica.maxCircuitosPorCaixaPassagem', rotulo: 'Circuitos por caixa de passagem', valor: 6, unidade: 'un', grupo: BARRAS, conferir: true },
  { chave: 'eletrica.raioAgruparNaCaixa', rotulo: 'Distância (mm) para um dispositivo novo entrar numa caixa já existente na mesma parede', valor: 60, unidade: 'mm', grupo: BARRAS, conferir: true },

  // CONFERIR: valor típico de mercado (conferir).
  { chave: 'circuito.tensaoPadrao', rotulo: 'Tensão do circuito novo (V)', valor: 127, unidade: 'V', grupo: CIRCUITOS, conferir: true },
  { chave: 'circuito.potenciaPontoIluminacao', rotulo: 'Potência de partida do ponto de luz (VA)', valor: 100, unidade: 'VA', grupo: CIRCUITOS, conferir: true },
  { chave: 'circuito.potenciaPontoTug', rotulo: 'Potência de partida da tomada de uso geral (VA)', valor: 100, unidade: 'VA', grupo: CIRCUITOS, conferir: true },
  { chave: 'circuito.potenciaPontoTue', rotulo: 'Potência de partida da tomada de uso específico (VA)', valor: 1000, unidade: 'VA', grupo: CIRCUITOS, conferir: true },
  { chave: 'circuito.maxPontosIluminacao', rotulo: 'Pontos por circuito de iluminação', valor: 10, unidade: 'un', grupo: CIRCUITOS, conferir: true },
  { chave: 'circuito.maxPontosTug', rotulo: 'Pontos por circuito de tomadas de uso geral', valor: 6, unidade: 'un', grupo: CIRCUITOS, conferir: true },
  { chave: 'circuito.maxPontosTue', rotulo: 'Pontos por circuito de uso específico', valor: 1, unidade: 'un', grupo: CIRCUITOS, conferir: true },
  { chave: 'circuito.separarMolhados', rotulo: 'Separar tomadas de cozinha e área de serviço (1 = sim)', valor: 1, unidade: 'un', grupo: CIRCUITOS, conferir: true },

  // CONFERIR: valor típico de mercado (conferir).
  { chave: 'incendio.extintor.raioCaminhamento', rotulo: 'Caminhamento máximo até o extintor (mm)', valor: 20000, unidade: 'mm', grupo: INCENDIO, conferir: true },
  { chave: 'incendio.extintor.alturaAlca', rotulo: 'Altura máxima da alça (mm)', valor: 1600, unidade: 'mm', grupo: INCENDIO, conferir: true },
  { chave: 'incendio.extintor.alturaBase', rotulo: 'Altura mínima da base (mm)', valor: 150, unidade: 'mm', grupo: INCENDIO, conferir: true },
  { chave: 'incendio.hidrante.alturaRegistro', rotulo: 'Altura do registro do abrigo (mm)', valor: 1300, unidade: 'mm', grupo: INCENDIO, conferir: true },
  { chave: 'incendio.hidrante.alcanceMangueira', rotulo: 'Alcance da mangueira (mm)', valor: 30000, unidade: 'mm', grupo: INCENDIO, conferir: true },
  { chave: 'incendio.mangotinho.alcance', rotulo: 'Alcance do mangotinho (mm)', valor: 30000, unidade: 'mm', grupo: INCENDIO, conferir: true },
  { chave: 'incendio.reservaTecnicaL', rotulo: 'Reserva técnica de incêndio no reservatório (L)', valor: 0, unidade: 'L', grupo: INCENDIO, conferir: true },
  { chave: 'incendio.sprinkler.espacamentoMax', rotulo: 'Espaçamento entre chuveiros (mm)', valor: 3000, unidade: 'mm', grupo: INCENDIO, conferir: true },
  { chave: 'incendio.sprinkler.afastamentoParedeMax', rotulo: 'Afastamento máximo da parede (mm)', valor: 1500, unidade: 'mm', grupo: INCENDIO, conferir: true },
  { chave: 'incendio.sprinkler.afastamentoParedeMin', rotulo: 'Afastamento mínimo da parede (mm)', valor: 100, unidade: 'mm', grupo: INCENDIO, conferir: true },
  { chave: 'incendio.sprinkler.distanciaForro', rotulo: 'Distância do bico ao forro (mm)', valor: 150, unidade: 'mm', grupo: INCENDIO, conferir: true },
  { chave: 'incendio.detector.espacamento', rotulo: 'Espaçamento entre detectores (mm)', valor: 8000, unidade: 'mm', grupo: INCENDIO, conferir: true },
  { chave: 'incendio.detector.afastamentoParede', rotulo: 'Afastamento máximo da parede (mm)', valor: 4000, unidade: 'mm', grupo: INCENDIO, conferir: true },
  { chave: 'incendio.acionador.altura', rotulo: 'Altura do acionador manual (mm)', valor: 1200, unidade: 'mm', grupo: INCENDIO, conferir: true },
  { chave: 'incendio.acionador.distanciaSaida', rotulo: 'Distância máxima da saída ao acionador (mm)', valor: 5000, unidade: 'mm', grupo: INCENDIO, conferir: true },
  { chave: 'incendio.avisador.altura', rotulo: 'Altura do avisador sonoro (mm)', valor: 2200, unidade: 'mm', grupo: INCENDIO, conferir: true },
  { chave: 'incendio.central.altura', rotulo: 'Altura da central de alarme (mm)', valor: 1500, unidade: 'mm', grupo: INCENDIO, conferir: true },
  { chave: 'incendio.emergencia.altura', rotulo: 'Altura do bloco de emergência (mm)', valor: 2200, unidade: 'mm', grupo: INCENDIO, conferir: true },
  { chave: 'incendio.emergencia.distanciaMax', rotulo: 'Distância máxima entre blocos (mm)', valor: 15000, unidade: 'mm', grupo: INCENDIO, conferir: true },
  { chave: 'incendio.emergencia.nivelIluminacao', rotulo: 'Nível de iluminação do bloco de emergência (lx)', valor: 5, unidade: 'lx', grupo: INCENDIO, conferir: true },
  { chave: 'incendio.placaSaida.altura', rotulo: 'Altura da placa de saída (mm)', valor: 1800, unidade: 'mm', grupo: INCENDIO, conferir: true },
  { chave: 'incendio.placa.altura', rotulo: 'Altura da base das placas de orientação e equipamentos (mm)', valor: 1800, unidade: 'mm', grupo: INCENDIO, conferir: true },
  { chave: 'incendio.placa.baseMinima', rotulo: 'Altura mínima da base das placas (mm)', valor: 150, unidade: 'mm', grupo: INCENDIO, conferir: true },
  { chave: 'incendio.fuga.distanciaMax', rotulo: 'Distância máxima a percorrer até a saída (mm)', valor: 30000, unidade: 'mm', grupo: INCENDIO, conferir: true },
  { chave: 'incendio.fuga.larguraMinSaida', rotulo: 'Largura mínima da saída (mm)', valor: 1100, unidade: 'mm', grupo: INCENDIO, conferir: true },
  { chave: 'incendio.fuga.larguraMinRota', rotulo: 'Largura mínima da rota (mm)', valor: 1200, unidade: 'mm', grupo: INCENDIO, conferir: true },
  { chave: 'incendio.gas.afastamentoPorta', rotulo: 'Afastamento mínimo do abrigo de gás à porta (mm)', valor: 1500, unidade: 'mm', grupo: INCENDIO, conferir: true },
  { chave: 'incendio.gas.afastamentoJanela', rotulo: 'Afastamento mínimo do abrigo de gás à janela (mm)', valor: 1000, unidade: 'mm', grupo: INCENDIO, conferir: true },
  { chave: 'incendio.gas.afastamentoRalo', rotulo: 'Afastamento mínimo do abrigo de gás ao ralo (mm)', valor: 1500, unidade: 'mm', grupo: INCENDIO, conferir: true },
  { chave: 'incendio.ventilacao.areaMinima', rotulo: 'Área livre mínima de ventilação permanente por ambiente com gás (cm²)', valor: 100, unidade: 'cm²', grupo: INCENDIO, conferir: true },
  { chave: 'incendio.suporteExtintor.alturaMin', rotulo: 'Altura mínima de instalação do extintor apoiado (mm)', valor: 1000, unidade: 'mm', grupo: INCENDIO, conferir: true },
  { chave: 'incendio.suporteExtintor.alturaMax', rotulo: 'Altura máxima de instalação do extintor apoiado (mm)', valor: 1600, unidade: 'mm', grupo: INCENDIO, conferir: true },
];

const POR_CHAVE = new Map(NOTAS_PADRAO.map((n) => [n.chave, n] as const));

/**
 * Valor efetivo da nota: o do projeto quando for um número finito; senão o padrão da tabela.
 * Chave desconhecida devolve `NaN` (não lança): o chamador decide como avisar.
 */
export function notaDe(p: Pick<Project, 'notasProjeto'>, chave: string): number {
  const padrao = POR_CHAVE.get(chave);
  if (padrao === undefined) return NaN;
  const editada = p.notasProjeto?.[chave]?.valor;
  return typeof editada === 'number' && Number.isFinite(editada) ? editada : padrao.valor;
}

/** Selo de conferência da nota editada: `undefined` quando não há nota ou ninguém a conferiu. */
export function notaConferida(
  p: Pick<Project, 'notasProjeto'>,
  chave: string,
): { conferidoPor?: string; conferidoEm?: string } | undefined {
  const nota = p.notasProjeto?.[chave];
  if (nota === undefined) return undefined;
  const selo: { conferidoPor?: string; conferidoEm?: string } = {};
  if (nota.conferidoPor !== undefined) selo.conferidoPor = nota.conferidoPor;
  if (nota.conferidoEm !== undefined) selo.conferidoEm = nota.conferidoEm;
  return Object.keys(selo).length === 0 ? undefined : selo;
}
