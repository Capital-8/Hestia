import type { Familia, OpcaoParametro, Parametro, Tipo, Valor } from '../tipos.ts';
import { familiaLuminaria } from './luminariasApoio.ts';
import { comprimento, derivado } from './novosApoio.ts';
import { corposLampadaAvulsa, ligacaoSoquete, simboloLampada, TEMPERATURAS_COR } from './lampadasGeometria.ts';
import {
  MATERIAL_LAMPADA_VIDRO_FOSCO,
  MATERIAL_LAMPADA_VIDRO_LEITOSO,
  MATERIAL_LAMPADA_VIDRO_TRANSPARENTE,
} from './lampadasMateriais.ts';

/*
 * FAMÍLIA Lâmpada (ficha elet-lampada): lâmpada avulsa, inserível sozinha pela Biblioteca e pela paleta de iluminação.
 * Categoria luminaria, disciplina elétrico, IFC IFCLIGHTFIXTURE. Origem no centro da base (z = 0), eixo da lâmpada em +Z;
 * a ligação `soquete` fica na base apontando para fora (−Z). Medidas em mm; potência, fluxo e temperatura são valores
 * típicos de mercado (conferir). A geometria vem de `lampadasGeometria.ts` e os materiais do catálogo único.
 */

const MATERIAIS_VIDRO: ReadonlyArray<readonly [string, string]> = [
  [MATERIAL_LAMPADA_VIDRO_LEITOSO, 'Leitoso'],
  [MATERIAL_LAMPADA_VIDRO_TRANSPARENTE, 'Transparente'],
  [MATERIAL_LAMPADA_VIDRO_FOSCO, 'Fosco'],
];

const BASES_LAMPADA: ReadonlyArray<readonly [string, string]> = [
  ['E27', 'E27'],
  ['E14', 'E14'],
  ['GU10', 'GU10'],
  ['GU5.3', 'GU5.3'],
  ['G13', 'G13'],
];

const FORMATOS: ReadonlyArray<readonly [string, string]> = [
  ['a60_led', 'Bulbo A60 LED'],
  ['a60_filamento', 'Bulbo A60 filamento'],
  ['vela_e14', 'Vela E14'],
  ['globo_g95_e27', 'Globo G95 E27'],
  ['par20_e27', 'Refletor PAR20 E27'],
  ['par30_e27', 'Refletor PAR30 E27'],
  ['par38_e27', 'Refletor PAR38 E27'],
  ['mr16_gu53', 'MR16 GU5.3'],
  ['gu10', 'GU10'],
  ['dicroica', 'Dicroica'],
  ['t8', 'Tubular T8'],
  ['circular', 'Circular'],
  ['compacta_espiral_e27', 'Compacta espiral E27'],
  ['mini_bulbo', 'Mini bulbo'],
  ['fita_led_12v', 'Módulo 12 V'],
];

function enumLampada(id: string, nome: string, padrao: Valor, opcoes: ReadonlyArray<readonly [string | number, string]>, grupo = 'Lâmpada'): Parametro {
  return {
    id,
    nome,
    tipo: 'enum',
    escopo: 'tipo',
    padrao,
    grupo,
    opcoes: opcoes.map(([valor, rotulo]): OpcaoParametro => ({ valor, rotulo })),
  };
}

const PARAMETROS_LAMPADA: Parametro[] = [
  comprimento('L', 'Diâmetro / largura', 60, 1, 3000, 1),
  comprimento('A', 'Comprimento / altura', 108, 1, 3000, 1),
  comprimento('P', 'Profundidade', 60, 1, 3000, 1),
  { id: 'potencia', nome: 'Potência (W)', tipo: 'numero', escopo: 'tipo', padrao: 9, min: 0, max: 500, passo: 1, grupo: 'Elétrica' },
  { id: 'fluxoLuminoso', nome: 'Fluxo luminoso (lm)', tipo: 'numero', escopo: 'tipo', padrao: 806, min: 0, max: 20000, passo: 10, grupo: 'Fotometria' },
  enumLampada(
    'temperaturaCor',
    'Temperatura de cor (K)',
    3000,
    TEMPERATURAS_COR.map((k) => [k, `${k} K`] as const),
    'Fotometria',
  ),
  enumLampada('base', 'Base', 'E27', BASES_LAMPADA),
  enumLampada('corVidro', 'Cor do vidro', MATERIAL_LAMPADA_VIDRO_LEITOSO, MATERIAIS_VIDRO),
  { id: 'dimerizavel', nome: 'Dimerizável', tipo: 'booleano', escopo: 'tipo', padrao: true, grupo: 'Lâmpada' },
  enumLampada('formato', 'Formato da lâmpada', 'a60_led', FORMATOS),
  derivado('DB', 'Diâmetro da base', 'base == "E14" ? 14 : (base == "GU10" ? 28 : (base == "GU5.3" ? 35 : (base == "G13" ? 30 : 27)))'),
  derivado('HB', 'Altura da base', 'base == "E14" ? 20 : (base == "GU10" ? 6 : (base == "GU5.3" ? 6 : (base == "G13" ? 18 : 28)))'),
];

interface DadosTipoLampada {
  id: string;
  nome: string;
  L: number;
  A: number;
  P: number;
  potencia: number;
  fluxo: number;
  temperatura: number;
  base: string;
  vidro: string;
  formato: string;
  dimerizavel?: boolean;
}

function tipoLampada(d: DadosTipoLampada): Tipo {
  return {
    id: d.id,
    nome: d.nome,
    valores: {
      L: d.L,
      A: d.A,
      P: d.P,
      potencia: d.potencia,
      fluxoLuminoso: d.fluxo,
      temperaturaCor: d.temperatura,
      base: d.base,
      corVidro: d.vidro,
      dimerizavel: d.dimerizavel ?? true,
      formato: d.formato,
    },
  };
}

const TIPOS_LAMPADA: Tipo[] = [
  tipoLampada({ id: 'a60_led', nome: 'Bulbo A60 E27 (LED, 9 W)', L: 60, A: 108, P: 60, potencia: 9, fluxo: 806, temperatura: 3000, base: 'E27', vidro: MATERIAL_LAMPADA_VIDRO_LEITOSO, formato: 'a60_led' }),
  tipoLampada({ id: 'a60_filamento', nome: 'Bulbo A60 E27 filamento (vidro transparente)', L: 60, A: 105, P: 60, potencia: 4, fluxo: 470, temperatura: 2700, base: 'E27', vidro: MATERIAL_LAMPADA_VIDRO_TRANSPARENTE, formato: 'a60_filamento' }),
  tipoLampada({ id: 'vela_e14', nome: 'Vela E14', L: 35, A: 100, P: 35, potencia: 4, fluxo: 400, temperatura: 3000, base: 'E14', vidro: MATERIAL_LAMPADA_VIDRO_LEITOSO, formato: 'vela_e14' }),
  tipoLampada({ id: 'globo_g95_e27', nome: 'Globo G95 E27', L: 95, A: 135, P: 95, potencia: 9, fluxo: 806, temperatura: 3000, base: 'E27', vidro: MATERIAL_LAMPADA_VIDRO_LEITOSO, formato: 'globo_g95_e27' }),
  tipoLampada({ id: 'par20_e27', nome: 'Refletor PAR20 E27', L: 64, A: 85, P: 64, potencia: 6, fluxo: 480, temperatura: 3000, base: 'E27', vidro: MATERIAL_LAMPADA_VIDRO_TRANSPARENTE, formato: 'par20_e27' }),
  tipoLampada({ id: 'par30_e27', nome: 'Refletor PAR30 E27', L: 95, A: 100, P: 95, potencia: 9, fluxo: 750, temperatura: 3000, base: 'E27', vidro: MATERIAL_LAMPADA_VIDRO_TRANSPARENTE, formato: 'par30_e27' }),
  tipoLampada({ id: 'par38_e27', nome: 'Refletor PAR38 E27', L: 121, A: 135, P: 121, potencia: 13, fluxo: 1100, temperatura: 3000, base: 'E27', vidro: MATERIAL_LAMPADA_VIDRO_TRANSPARENTE, formato: 'par38_e27' }),
  tipoLampada({ id: 'mr16_gu53', nome: 'MR16 GU5.3 (pinos finos)', L: 50, A: 53, P: 50, potencia: 5, fluxo: 400, temperatura: 3000, base: 'GU5.3', vidro: MATERIAL_LAMPADA_VIDRO_TRANSPARENTE, formato: 'mr16_gu53' }),
  tipoLampada({ id: 'gu10', nome: 'GU10 (2 pinos)', L: 50, A: 53, P: 50, potencia: 5, fluxo: 450, temperatura: 3000, base: 'GU10', vidro: MATERIAL_LAMPADA_VIDRO_LEITOSO, formato: 'gu10' }),
  tipoLampada({ id: 'dicroica', nome: 'Dicroica', L: 50, A: 58, P: 50, potencia: 5, fluxo: 400, temperatura: 3000, base: 'GU10', vidro: MATERIAL_LAMPADA_VIDRO_TRANSPARENTE, formato: 'dicroica' }),
  tipoLampada({ id: 't8_600', nome: 'Tubular T8 600 mm (LED, 2 pinos)', L: 26, A: 600, P: 26, potencia: 9, fluxo: 900, temperatura: 4000, base: 'G13', vidro: MATERIAL_LAMPADA_VIDRO_LEITOSO, formato: 't8' }),
  tipoLampada({ id: 't8_1200', nome: 'Tubular T8 1200 mm (LED, 2 pinos)', L: 26, A: 1200, P: 26, potencia: 18, fluxo: 1800, temperatura: 3000, base: 'G13', vidro: MATERIAL_LAMPADA_VIDRO_LEITOSO, formato: 't8' }),
  tipoLampada({ id: 't8_1500', nome: 'Tubular T8 1500 mm (LED, 2 pinos)', L: 26, A: 1500, P: 26, potencia: 24, fluxo: 2400, temperatura: 4000, base: 'G13', vidro: MATERIAL_LAMPADA_VIDRO_LEITOSO, formato: 't8' }),
  tipoLampada({ id: 'circular', nome: 'Circular', L: 150, A: 65, P: 150, potencia: 12, fluxo: 1000, temperatura: 4000, base: 'E27', vidro: MATERIAL_LAMPADA_VIDRO_LEITOSO, formato: 'circular' }),
  tipoLampada({ id: 'compacta_espiral_e27', nome: 'Compacta espiral E27', L: 50, A: 130, P: 50, potencia: 15, fluxo: 1200, temperatura: 3000, base: 'E27', vidro: MATERIAL_LAMPADA_VIDRO_LEITOSO, formato: 'compacta_espiral_e27' }),
  tipoLampada({ id: 'mini_bulbo', nome: 'Mini bulbo', L: 45, A: 63, P: 45, potencia: 4, fluxo: 400, temperatura: 3000, base: 'E14', vidro: MATERIAL_LAMPADA_VIDRO_LEITOSO, formato: 'mini_bulbo' }),
  tipoLampada({ id: 'fita_led_12v', nome: 'Fita/módulo 12 V (trecho 100 mm)', L: 100, A: 5, P: 10, potencia: 4.8, fluxo: 400, temperatura: 4000, base: 'E27', vidro: MATERIAL_LAMPADA_VIDRO_LEITOSO, formato: 'fita_led_12v' }),
];

export const ID_LAMPADA = 'fam_lampada';

export const FAMILIA_LAMPADA: Familia = {
  ...familiaLuminaria({
    id: ID_LAMPADA,
    nome: 'Lâmpada',
    descricao:
      'Lâmpada avulsa: bulbo, vela, globo, refletor, spot com pinos, tubular, circular, compacta, mini bulbo e módulo de 12 V. Origem no centro da base, eixo em Z para cima; parâmetros de potência, fluxo, temperatura de cor, base, cor do vidro e dimerização. O encaixe é o soquete (base); solta sobre a superfície apontada (teto, parede, mesa ou chão) quando não há soquete próximo. CONFERIR valores típicos de mercado.',
    hospedagem: 'nivel',
    parametros: PARAMETROS_LAMPADA,
    corpos: corposLampadaAvulsa(),
    ligacoes: ligacaoSoquete(),
    tipos: TIPOS_LAMPADA,
    simbolos: [simboloLampada()],
  }),
  origem: 'centro',
};

/** Lâmpadas avulsas (ficha elet-lampada), registradas à parte de LUMINARIAS para manter os ids existentes. */
export const LAMPADAS: Familia[] = [FAMILIA_LAMPADA];
