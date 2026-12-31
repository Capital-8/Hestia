import type { Familia } from '../tipos.ts';
import { corposCondensadora, GAS_CONDENSADORA, simbolosCondensadora, VALVULA } from './climatizacaoCondensadora.ts';
import { comForma } from './eletroFormas.ts';
import { familiaHvac, ligacaoRefrigerante, MATERIAL_SPLIT, parametroCapacidade } from './hvacApoio.ts';
import { bloco, comprimento, enumerado } from './novosApoio.ts';

/*
 * Unidade externa do split (condensadora de descarga frontal). As medidas dos tipos são de fichas técnicas publicadas no Brasil
 * (L × P × A), sem marca. A caixa nominal é só o aparelho: a base fica em hInst, e o que o segura (calços no piso ou mão-francesa
 * na parede) aparece fora dela, como na obra. Hospedagem de nível porque o aparelho precisa de folga atrás para puxar o ar.
 */

export const FAMILIA_SPLIT_CONDENSADORA: Familia = comForma(familiaHvac({
  id: 'fam_split_condensadora',
  nome: 'Split: unidade externa (condensadora)',
  categoria: 'equipamento',
  ifc: 'IFCELECTRICAPPLIANCE',
  descricao: 'Unidade condensadora de split com descarga de ar pela frente: caixa L × P × A com a base em hInst, sobre calços de borracha ou mão-francesa. Válvulas de líquido e gás na lateral direita. Capacidade em BTU/h por tipo. CONFERIR: dimensões, tubulação e afastamentos no manual do fabricante.',
  hospedagem: 'nivel',
  parametros: [
    comprimento('L', 'Largura (com as válvulas)', 790, 600, 1100, 5),
    comprimento('A', 'Altura', 495, 440, 900, 5),
    comprimento('P', 'Profundidade (com os pés e a grade)', 280, 220, 450, 5),
    enumerado('apoio', 'Apoio', 'piso', [['piso', 'Piso, com calços de borracha'], ['mao_francesa', 'Parede, com mão-francesa']]),
    comprimento('hInst', 'Altura de instalação (piso → base)', 80, 0, 6000, 10),
    comprimento('afast', 'Afastamento da parede (mão-francesa)', 100, 50, 400, 10),
    parametroCapacidade(12000),
  ],
  pecas: [bloco('unidade', 'Unidade externa', '0', '0', 'hInst', 'L', 'P', 'A', MATERIAL_SPLIT)],
  ligacoes: [
    ligacaoRefrigerante('liquido', 'Válvula de líquido', ['L', VALVULA.y, VALVULA.zLiquido], ['1', '0', '0'], '6.35'),
    ligacaoRefrigerante('gas', 'Válvula de gás', ['L', VALVULA.y, VALVULA.zGas], ['1', '0', '0'], GAS_CONDENSADORA),
  ],
  verificacoes: [
    { id: 'alturaMaoFrancesa', severidade: 'aviso', condicao: 'apoio == "mao_francesa" && hInst < 400', mensagem: 'Mão-francesa muito baixa: use altura de instalação de 400 mm ou mais.' },
  ],
  tipos: [
    { id: 'btu9000', nome: 'Condensadora 9.000 BTU/h (660 × 240 × 480)', valores: { L: 660, P: 240, A: 480, capacidade: 9000 } },
    { id: 'btu12000', nome: 'Condensadora 12.000 BTU/h (790 × 280 × 495)', valores: { L: 790, P: 280, A: 495, capacidade: 12000 } },
    { id: 'btu18000', nome: 'Condensadora 18.000 BTU/h (835 × 310 × 555)', valores: { L: 835, P: 310, A: 555, capacidade: 18000 } },
    { id: 'btu24000', nome: 'Condensadora 24.000 BTU/h (860 × 310 × 650)', valores: { L: 860, P: 310, A: 650, capacidade: 24000 } },
  ],
  tipoPadrao: 'btu12000',
}), corposCondensadora(), simbolosCondensadora());

export const CONDENSADORAS: Familia[] = [FAMILIA_SPLIT_CONDENSADORA];
