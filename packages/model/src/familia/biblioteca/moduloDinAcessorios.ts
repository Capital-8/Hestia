import type { Corpo, Ponto3 } from '../tiposCorpo.ts';
import { MATERIAL_MODULO_DIN } from './moduloDinMateriais.ts';

const MEDIO_FINO: ('medio' | 'fino')[] = ['medio', 'fino'];
const FACE: Ponto3 = ['-90', '0', '0'];

function corpo(
  id: string,
  nome: string,
  papel: Corpo['papel'],
  forma: Corpo['forma'],
  origem: Ponto3,
  material: string,
  rotacao?: Ponto3,
  extras?: Pick<Corpo, 'quando' | 'repetir'>,
): Corpo {
  return {
    id,
    nome,
    papel,
    forma,
    quadro: { origem, ...(rotacao ? { rotacao } : {}) },
    material,
    ...(extras?.quando !== undefined ? { quando: extras.quando } : {}),
    ...(extras?.repetir !== undefined ? { repetir: extras.repetir } : {}),
    detalhe3d: MEDIO_FINO,
  };
}

/**
 * Acessórios do interior do quadro (só aparecem com porta aberta ou `mostrarInterior`): rasgos dos trilhos DIN, barramento
 * pente de cobre atrás dos módulos, faixas e fendas dos barramentos de neutro/terra e terminais de fase coloridos pelo
 * parâmetro `fase`. Todas as fórmulas usam os parâmetros já declarados pela família.
 */
export interface OpcoesDeslocamentoInteriorDin {
  /** Deslocamento em Y (montagem embutir/sobrepor) aplicado às fórmulas de origem. */
  y?: (expr: string) => string;
  /** Deslocamento em Z (altura de instalação) aplicado às fórmulas de origem. */
  z?: (expr: string) => string;
}

export function corposExtrasInteriorDin(profExpr: string, deslocamento: OpcoesDeslocamentoInteriorDin = {}): Corpo[] {
  const INTERIOR = '(mostrarInterior || anguloPorta > 0)';
  const yTrilho = `max(12, (${profExpr}) - 16)`;
  const yBarra = `max(8, (${profExpr}) - 24)`;
  const yTerminal = `max(4, (${profExpr}) - 27)`;
  const y = deslocamento.y ?? ((expr: string): string => expr);
  const z = deslocamento.z ?? ((expr: string): string => expr);
  const saida: Corpo[] = [];

  for (const trilho of [1, 2] as const) {
    const zTrilho = trilho === 1 ? 'A - 70' : 'A - 190';
    saida.push(corpo(
      `rasgosTrilho${trilho}`,
      `Rasgos longos do trilho DIN ${trilho}`,
      'perfil',
      { tipo: 'extrusao', perfil: { tipo: 'retangulo', largura: 'max(16, L - 64)', altura: '3.6' }, comprimento: '0.8' },
      ['L / 2', y(`(${yTrilho}) - 0.8`), z(`(${zTrilho}) + (i == 1 ? 9 : -9)`)],
      MATERIAL_MODULO_DIN.trilhoRasgo,
      FACE,
      { repetir: '2', quando: trilho === 1 ? INTERIOR : `${INTERIOR} && trilhos > 1` },
    ));
  }

  saida.push(corpo(
    'barramentoPente1', 'Barramento pente de cobre do primeiro trilho', 'perfil',
    { tipo: 'extrusao', perfil: { tipo: 'retangulo', largura: 'max(40, L - 56)', altura: '7', raioCanto: '1' }, comprimento: '4.5' },
    ['L / 2', y(`max(10, (${profExpr}) - 14)`), z('A - 36')], MATERIAL_MODULO_DIN.pente, FACE,
    { quando: INTERIOR },
  ));
  saida.push(corpo(
    'barramentoPente2', 'Barramento pente de cobre do segundo trilho', 'perfil',
    { tipo: 'extrusao', perfil: { tipo: 'retangulo', largura: 'max(40, L - 56)', altura: '7', raioCanto: '1' }, comprimento: '4.5' },
    ['L / 2', y(`max(10, (${profExpr}) - 14)`), z('A - 155')], MATERIAL_MODULO_DIN.pente, FACE,
    { quando: `${INTERIOR} && trilhos > 1` },
  ));

  saida.push(corpo(
    'barramentoTerraFaixas', 'Faixas amarelas listradas do barramento de terra', 'generico',
    { tipo: 'extrusao', perfil: { tipo: 'retangulo', largura: 'barraLargura / (3 * nTerminais)', altura: '10' }, comprimento: '0.8' },
    ['xBarraTerra - barraLargura / 2 + i * barraLargura / nTerminais', y(`(${yBarra}) - 0.8`), z('zBarramento')],
    MATERIAL_MODULO_DIN.barraTerraFaixa, FACE,
    { repetir: 'max(0, nTerminais - 1)', quando: INTERIOR },
  ));

  for (const [id, nome, xBarra] of [
    ['parafusosNeutro', 'Fenda dos parafusos do barramento de neutro', 'xBarraNeutro'],
    ['parafusosTerra', 'Fenda dos parafusos do barramento de terra', 'xBarraTerra'],
  ] as const) {
    saida.push(corpo(
      id, nome, 'generico',
      { tipo: 'extrusao', perfil: { tipo: 'retangulo', largura: '2.4', altura: '2.4' }, comprimento: '0.5' },
      [`${xBarra} - barraLargura / 2 + (i - 0.5) * barraLargura / nTerminais`, y(`(${yTerminal}) - 0.5`), z('zBarramento')],
      MATERIAL_MODULO_DIN.fendaBorne, FACE,
      { repetir: 'nTerminais', quando: INTERIOR },
    ));
  }

  const fases: ReadonlyArray<readonly [string, string]> = [
    ['R', MATERIAL_MODULO_DIN.faseR],
    ['S_branco', MATERIAL_MODULO_DIN.faseSBranco],
    ['S_preto', MATERIAL_MODULO_DIN.faseSPreto],
    ['T_marrom', MATERIAL_MODULO_DIN.faseTMarrom],
    ['T_azul', MATERIAL_MODULO_DIN.faseTAzul],
  ];
  for (const [valor, material] of fases) {
    saida.push(corpo(
      `terminalFase_${valor}`, `Terminais de fase (${valor})`, 'generico',
      { tipo: 'extrusao', perfil: { tipo: 'circulo', diametro: '6', segmentos: '8' }, comprimento: '7' },
      ['L / 2 + (i - 2) * 12', y(yTerminal), z('zBarramento')],
      material, FACE,
      { repetir: '3', quando: `${INTERIOR} && fase == "${valor}"` },
    ));
  }

  return saida;
}
