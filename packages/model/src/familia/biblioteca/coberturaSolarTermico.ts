import type { Familia, Parametro } from '../tipos.ts';
import type { Ligacao } from '../tiposLigacao.ts';
import { familiaAparelho, ligacaoDe } from './coberturaApoio.ts';
import { COM_TE, ELETRODUTO, PONTA_DRENO, PONTA_RESPIRO, Z_BAIXO, Z_CIMA, Z_NIVEL, Z_RETORNO, corposBoilerSolar, simbolosBoilerSolar } from './coberturaSolarTermicoBoiler.ts';
import { PONTA_FRIA, PONTA_QUENTE, corposColetorSolar, simbolosColetorSolar } from './coberturaSolarTermicoColetor.ts';
import { INOX } from './eletroFormas.ts';
import { booleano, comprimento, enumerado, inteiro } from './novosApoio.ts';

/*
 * Aquecimento solar de água: coletor de placa plana em bateria e reservatório térmico (boiler). Medidas dos tipos tiradas de manual
 * de fabricante brasileiro; o que foi estimado leva CONFERIR. Os dois trabalham em circuito: o reservatório manda água fria para a
 * flauta de baixo e recebe a quente da flauta de cima.
 */

/** Circuito dos coletores: aceita tubo de água fria ou quente, porque os dois trechos usam tubo próprio para água quente. */
const CIRCUITO: Partial<Ligacao> = { aceita: ['agua_fria', 'agua_quente'] };

const numero = (id: string, nome: string, padrao: number, min: number, max: number, passo: number): Parametro =>
  ({ id, nome, tipo: 'numero', escopo: 'tipo', padrao, min, max, passo, grupo: 'Tipo' });

// ───────────────────────── coletor ─────────────────────────

export const FAMILIA_COLETOR_SOLAR: Familia = familiaAparelho({
  id: 'fam_coletor_solar',
  nome: 'Coletor solar de placa plana',
  categoria: 'equipamento',
  disciplina: 'hidrossanitario',
  descricao: 'Coletor solar para água de banho: caixa de alumínio com vidro, aletas pretas e grade de cobre com flautas de 22 mm. Bateria de 1 a 5 coletores lado a lado com luva de união; água fria entra embaixo de um lado, quente sai em cima do lado oposto, com tampão nas outras pontas. Sobre o telhado, com ganchos e trilhos, ou na laje, com suporte triangular. Instale voltado para o norte, com inclinação igual à latitude mais 10°. CONFERIR fixação e carga de vento no manual do fabricante.',
  hospedagem: 'nivel',
  parametros: [
    comprimento('L', 'Largura da caixa (um coletor)', 1000, 900, 1200, 5),
    comprimento('P', 'Comprimento da caixa (subindo a água)', 1460, 900, 2100, 5),
    comprimento('A', 'Espessura da caixa', 58, 50, 110, 1),
    inteiro('qtd', 'Coletores na bateria', 2, 1, 5),
    inteiro('nTubos', 'Tubos de subida por coletor', 8, 6, 12, 'tipo'),
    enumerado('montagem', 'Montagem', 'telhado', [['telhado', 'Telhado, paralelo à água'], ['laje', 'Laje, com suporte triangular']]),
    enumerado('entrada', 'Lado da entrada de água fria', 'direita', [['direita', 'Direita'], ['esquerda', 'Esquerda']]),
    { id: 'incl', nome: 'Inclinação', tipo: 'angulo', escopo: 'instancia', padrao: 30, min: 10, max: 45, passo: 1, grupo: 'Dimensões' },
    comprimento('hInst', 'Altura da borda de baixo (telha ou laje)', 0, 0, 30000, 10),
  ],
  corpos: corposColetorSolar(),
  ligacoes: [
    ligacaoDe('entrada_fria', 'Entrada de água fria (vem do reservatório)', 'agua_fria', 'Circuito solar', 'entrada', PONTA_FRIA, ['entrada == "direita" ? 1 : 0 - 1', '0', '0'], '22', CIRCUITO),
    ligacaoDe('saida_quente', 'Saída de água quente (volta ao reservatório)', 'agua_quente', 'Circuito solar', 'saida', PONTA_QUENTE, ['entrada == "direita" ? 0 - 1 : 1', '0', '0'], '22', CIRCUITO),
  ],
  simbolos: simbolosColetorSolar(),
  ifc: { classe: 'IFCSOLARDEVICE', tipoPredefinido: 'SOLARCOLLECTOR' },
  verificacoes: [
    { id: 'inclinacaoColetor', severidade: 'aviso', condicao: 'incl < 17 || incl > 40', mensagem: 'Inclinação fora da faixa usual de 17° a 40° (latitude mais 10°).' },
  ],
  tipos: [
    { id: 'm100', nome: 'Coletor 1,0 m² (1000 × 960)', valores: { L: 1000, P: 960, A: 58, nTubos: 8 } }, // units-ok: área nominal de catálogo
    { id: 'm150', nome: 'Coletor 1,5 m² (1000 × 1460)', valores: { L: 1000, P: 1460, A: 58, nTubos: 8 } }, // units-ok: área nominal de catálogo
    { id: 'm200', nome: 'Coletor 2,0 m² (1000 × 1960)', valores: { L: 1000, P: 1960, A: 58, nTubos: 8 } }, // units-ok: área nominal de catálogo
  ],
  tipoPadrao: 'm150',
});

// ───────────────────────── boiler ─────────────────────────

const FRENTE: [string, string, string] = ['1', '0', '0'];
const TRAS: [string, string, string] = ['-1', '0', '0'];

export const FAMILIA_BOILER_SOLAR: Familia = familiaAparelho({
  id: 'fam_boiler_solar',
  nome: 'Boiler (reservatório térmico solar)',
  categoria: 'reservatorio',
  disciplina: 'hidrossanitario',
  descricao: 'Reservatório térmico horizontal do aquecimento solar: capa de alumínio ou inox, calotas de polímero, dois pés com cinta e bocas de 1". Atrás, a entrada de água fria e o retorno dos coletores; na frente, a saída para consumo, a resistência elétrica com termostato e a saída para os coletores. O respiro sai do tê na boca de consumo; na linha de nível ele tem boca própria. Dreno com registro na entrada fria (opcional). Fica abaixo do fundo da caixa d\'água e acima dos coletores. CONFERIR cotas no manual do fabricante.',
  hospedagem: 'nivel',
  parametros: [
    comprimento('L', 'Comprimento total', 1285, 800, 2400, 5),
    comprimento('P', 'Diâmetro', 700, 550, 880, 5),
    comprimento('A', 'Altura com os pés', 736, 586, 940, 1),
    { ...comprimento('ponta', 'Avanço de cada topo (calota e bocas)', 107.5, 95, 130, 0.5), escopo: 'tipo' },
    { ...comprimento('recuo', 'Da calota até o pé', 250, 120, 400, 5), escopo: 'tipo' },
    numero('volumeUtil', 'Volume (L)', 300, 100, 1000, 50),
    numero('potencia', 'Potência da resistência (W)', 3000, 1000, 6000, 100),
    numero('tensao', 'Tensão da resistência (V)', 220, 127, 380, 1),
    enumerado('acab', 'Capa externa', 'comp_aluminio', [['comp_aluminio', 'Alumínio'], [INOX, 'Inox']]),
    enumerado('linha', 'Linha', 'padrao', [['padrao', 'Padrão (abaixo da caixa d\'água)'], ['nivel', 'Nível (boca própria de respiro)']]),
    { ...booleano('teRespiro', 'Tê do respiro na saída de consumo', true), escopo: 'instancia' },
    { ...booleano('dreno', 'Dreno com registro na entrada fria', true), escopo: 'instancia' },
    enumerado('apoio', 'Apoio', 'piso', [['piso', 'Direto na laje ou base'], ['cavalete', 'Cavalete de aço']]),
    comprimento('hInst', 'Altura de instalação (piso → pés)', 0, 0, 30000, 10),
  ],
  corpos: corposBoilerSolar(),
  ligacoes: [
    ligacaoDe('entrada_fria', 'Entrada de água fria', 'agua_fria', 'Água fria', 'entrada', [`dreno ? -52 : 0`, 'P / 2', Z_BAIXO], TRAS, '32'),
    ligacaoDe('retorno_coletor', 'Retorno de água quente dos coletores', 'agua_quente', 'Circuito solar', 'entrada', ['0', 'P / 2', Z_RETORNO], TRAS, '28', CIRCUITO),
    ligacaoDe('saida_consumo', 'Saída de água quente para consumo', 'agua_quente', 'Água quente', 'saida', [`${COM_TE} ? L + 52 : L`, 'P / 2', `linha == "nivel" ? ${Z_NIVEL} : ${Z_CIMA}`], FRENTE, '28'),
    ligacaoDe('saida_coletor', 'Saída de água fria para os coletores', 'agua_fria', 'Circuito solar', 'saida', ['L', 'P / 2', Z_BAIXO], FRENTE, '28', CIRCUITO),
    ligacaoDe('respiro', 'Respiro (tê da saída de consumo)', 'agua_quente', 'Respiro', 'saida', PONTA_RESPIRO, ['0', '0', '1'], '28', { quando: COM_TE }),
    ligacaoDe('respiro_nivel', 'Respiro (boca de cima)', 'agua_quente', 'Respiro', 'saida', ['L', 'P / 2', Z_CIMA], FRENTE, '28', { quando: 'linha == "nivel"' }),
    ligacaoDe('dreno', 'Dreno', 'pluvial', 'Limpeza', 'saida', PONTA_DRENO, ['0', '-1', '0'], '25', { quando: 'dreno' }),
    ligacaoDe('eletroduto', 'Eletroduto da resistência elétrica', 'eletroduto', 'Eletrodutos', 'entrada', ELETRODUTO, ['0', '0', '-1'], '25'),
    // O ponto de força fica 20 mm para dentro da ponta do eletroduto.
    ligacaoDe('eletrica', 'Alimentação da resistência elétrica', 'eletrica_forca', 'Elétrica', 'entrada', [ELETRODUTO[0], ELETRODUTO[1], `${ELETRODUTO[2]} + 20`], ['0', '0', '-1'], '6', { propriedades: { potencia: 'potencia', tensao: 'tensao' } }),
  ],
  simbolos: simbolosBoilerSolar(),
  ifc: { classe: 'IFCTANK', tipoPredefinido: 'STORAGE' },
  verificacoes: [
    { id: 'alturaDoPe', severidade: 'erro', condicao: 'A < P + 16', mensagem: 'A altura com os pés precisa passar do diâmetro em 16 mm ou mais (36 mm no catálogo).' },
    { id: 'cavaleteBaixo', severidade: 'aviso', condicao: 'apoio == "cavalete" && hInst < 200', mensagem: 'O cavalete só aparece com altura de instalação de 200 mm ou mais.' },
  ],
  tipos: [
    { id: 'l200', nome: 'Boiler 200 L (Ø700 × 970)', valores: { L: 970, P: 700, A: 736, ponta: 110, recuo: 130, volumeUtil: 200 } },
    { id: 'l300', nome: 'Boiler 300 L (Ø700 × 1285)', valores: { L: 1285, P: 700, A: 736, ponta: 107.5, recuo: 250, volumeUtil: 300 } },
    { id: 'l400', nome: 'Boiler 400 L (Ø700 × 1600)', valores: { L: 1600, P: 700, A: 736, ponta: 110, recuo: 340, volumeUtil: 400 } },
    { id: 'l500', nome: 'Boiler 500 L (Ø700 × 1910)', valores: { L: 1910, P: 700, A: 736, ponta: 105, recuo: 340, volumeUtil: 500 } },
  ],
  tipoPadrao: 'l300',
});

export const SOLAR_TERMICO: Familia[] = [FAMILIA_COLETOR_SOLAR, FAMILIA_BOILER_SOLAR];
