/**
 * Casa vitrine ESTRUTURAL: carrega a casa vitrine pronta (`modelos/casa-vitrine.hestia.json`) e acrescenta, por comandos do
 * modelo (ProjectStore), a disciplina de estrutura em concreto: pilares, vigas, sapatas, blocos sobre estacas, estacas e
 * armadura simples por tipo/elemento (apresentação, sem cálculo), mais as plantas de formas e as pranchas de detalhamento.
 * Reproduzível: o mesmo script gera sempre o mesmo projeto. A casa vitrine original não é alterada.
 *
 *   npx vite-node tools/vitrine/estrutura-vitrine.mts -- [saida.hestia.json]
 *
 * Coordenadas do lote: x leste, y norte, rua em y = 0. Níveis: lv_0 Térreo 0,00 | lv_1 Superior +3,10 | lv_2 Cobertura +6,35 |
 * lv_3 Cobertura do estar +7,25. Cotas estruturais: fundo de viga baldrame −0,15; topo das sapatas e blocos −0,60;
 * topo estrutural da laje do superior +3,05, da laje da loggia +3,04, das coberturas +6,285 / +7,185.
 *
 * Decisão de projeto (sem cálculo): malha de pilares nas interseções das paredes, vãos de 3 a 6 m; as vigas seguem as
 * paredes e as bordas das lajes; a loggia em balanço de 3,9 m é sustentada por três vigas de balanço engastadas em
 * pilares recuados (na linha da fachada norte, 4 m para trás da borda livre) e travadas por uma viga de bordo.
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import {
  footingPolygon,
  type ElementTag,
  atribuicoesDeMarcasTabelaFerros,
  projectSheets,
  sheetOf,
  sheetDimsMm,
  sheetInnerBox,
  type Sheet,
  makeBeam,
  view3dOf,
  columnElevationSpan,
  makeColumn,
  makeFooting,
  makePile,
  migrateProject,
  ProjectStore,
  serializeProject,
  type ArmaduraDef,
  type BeamType,
  type Column,
  type ColumnType,
  type Command,
  type FootingType,
  type PileType,
  type Project,
  type SlabType,
} from '@hestia/model';

import { criarPranchaDetalhamento } from '../../apps/web/src/editor/pranchaDetalhamento.ts';
import { colocarTabelaFerrosNaPrancha } from '../../apps/web/src/editor/tabelaFerrosSheet.ts';
import { levelBox, pilhaDoPilar } from '@hestia/render';
import { newSheet } from '../../apps/web/src/editor/sheetActions.ts';
import { insertViewsWithMode } from '../../apps/web/src/editor/sheetInsertPreview.ts';
import { atualizarListaDesenhos, gerarFolhasArquitetura } from './folhas-arquitetura.mts';

export const T = 'lv_0';
export const S = 'lv_1';
export const C = 'lv_2';
export const CE = 'lv_3';

type V2 = [number, number];

// ------------------------------------------------------------------ armaduras (simples, só para detalhar)
const A = (a: ArmaduraDef): ArmaduraDef => a;
const estribo = (bitolaMm: number, cm: number, extra: Partial<ArmaduraDef> = {}): ArmaduraDef => A({ papel: 'estribo', bitolaMm, espacamentoCm: cm, ...extra });
const ARM_P20x40: ArmaduraDef[] = [A({ papel: 'longitudinal', bitolaMm: 12.5, quantidade: 6 }), estribo(5, 15)];
const ARM_P30x30: ArmaduraDef[] = [A({ papel: 'longitudinal', bitolaMm: 12.5, quantidade: 8 }), estribo(6.3, 15, { zonas: [{ de: 0, ate: 0.6, espacamentoCm: 10 }] })];
const ARM_PR30: ArmaduraDef[] = [A({ papel: 'longitudinal', bitolaMm: 12.5, quantidade: 6 }), estribo(6.3, 15)];

const longSup = (bitolaMm: number, quantidade: number, extra: Partial<ArmaduraDef> = {}): ArmaduraDef => A({ papel: 'longitudinal', face: 'superior', bitolaMm, quantidade, ganchoInicio: 90, ganchoFim: 90, ...extra });
const longInf = (bitolaMm: number, quantidade: number, extra: Partial<ArmaduraDef> = {}): ArmaduraDef => A({ papel: 'longitudinal', face: 'inferior', bitolaMm, quantidade, ganchoInicio: 90, ganchoFim: 90, ...extra });
const ARM_V15x40: ArmaduraDef[] = [longSup(10, 2), longInf(12.5, 2), estribo(5, 15)];
const ARM_V20x45: ArmaduraDef[] = [longSup(12.5, 2), longInf(12.5, 3), estribo(5, 15)];
const ARM_V20x50: ArmaduraDef[] = [longSup(12.5, 2), longInf(12.5, 3), A({ papel: 'pele', face: 'laterais', bitolaMm: 6.3, espacamentoCm: 20 }), estribo(5, 15)];
const ARM_V30x45: ArmaduraDef[] = [longSup(16, 3), longInf(16, 4), estribo(6.3, 15)];
const ARM_V20x60: ArmaduraDef[] = [longSup(16, 3), longSup(12.5, 2, { camada: 1, inicioParcial: 0, fimParcial: 0.6 }), longInf(12.5, 2), A({ papel: 'pele', face: 'laterais', bitolaMm: 6.3, espacamentoCm: 20 }), estribo(6.3, 12)];
const ARM_V20x70: ArmaduraDef[] = [longSup(12.5, 2), longInf(16, 3), longInf(12.5, 2, { camada: 1, inicioParcial: 0.15, fimParcial: 0.85 }), A({ papel: 'pele', face: 'laterais', bitolaMm: 6.3, espacamentoCm: 20 }), estribo(6.3, 15)];
const ARM_V30x44: ArmaduraDef[] = [longSup(16, 3), longInf(20, 4), longInf(16, 2, { camada: 1, inicioParcial: 0.1, fimParcial: 0.9 }), estribo(8, 12, { zonas: [{ de: 0, ate: 1.8, espacamentoCm: 8 }, { de: 7.4, ate: 9.2, espacamentoCm: 8 }] })];

const MALHA = (direcao: 'x' | 'y', face: 'inferior' | 'superior', bitolaMm: number, cm: number): ArmaduraDef => A({ papel: 'malha', direcao, face, bitolaMm, espacamentoCm: cm });
const ARM_LAJE: ArmaduraDef[] = [MALHA('x', 'inferior', 8, 15), MALHA('y', 'inferior', 6.3, 20), MALHA('x', 'superior', 6.3, 20), MALHA('y', 'superior', 6.3, 20)];
const ARM_LAJE_BALANCO: ArmaduraDef[] = [MALHA('x', 'inferior', 8, 15), MALHA('y', 'inferior', 8, 15), MALHA('x', 'superior', 10, 12), MALHA('y', 'superior', 10, 12)];
const ARRANQUE: ArmaduraDef = A({ papel: 'arranque', bitolaMm: 10, quantidade: 4, arranqueIgualPilar: true });
const ARM_SAPATA: ArmaduraDef[] = [MALHA('x', 'inferior', 10, 15), MALHA('y', 'inferior', 10, 15), ARRANQUE];
const ARM_BLOCO: ArmaduraDef[] = [
  // Tirante inferior entre as estacas (armadura principal do bloco) e distribuição na outra direção.
  A({ papel: 'malha', direcao: 'x', face: 'inferior', bitolaMm: 16, quantidade: 5, gancho: 90 }),
  A({ papel: 'malha', direcao: 'y', face: 'inferior', bitolaMm: 10, quantidade: 4, gancho: 90 }),
  A({ papel: 'estribo', bitolaMm: 8, quantidade: 2, gancho: 135 }),
  A({ papel: 'estriboVertical', direcao: 'x', bitolaMm: 8, quantidade: 2, gancho: 135 }),
  A({ papel: 'estriboVertical', direcao: 'y', bitolaMm: 8, quantidade: 2, gancho: 135 }),
  // Arranque do pilar dentro do bloco (mesmas barras do pilar, com gancho no fundo).
  ARRANQUE,
];

// ------------------------------------------------------------------ malha de pilares (x, y, seção, tipo de fundação)
type Secao = '20x40' | '30x30' | 'round';
type Fund = 'sapata100' | 'sapata150' | 'bloco2' | 'bloco3' | 'estaca';
/** Orientação da maior dimensão: 'y' para paredes que correm ao longo de y, 'x' para as que correm ao longo de x. */
interface PilarDef { id: string; at: V2; secao: Secao; fund: Fund; dir: 'x' | 'y'; alto?: boolean; sobe: boolean; nota: string }
const PILARES: PilarDef[] = [
  { id: 'C01', at: [1.5, 6.2], secao: '30x30', fund: 'bloco2', dir: 'y', sobe: true, nota: 'canto sudoeste da garagem; apoia a viga de transição do portão' },
  { id: 'C02', at: [10.7, 6.2], secao: '30x30', fund: 'bloco2', dir: 'y', sobe: true, nota: 'canto sudeste da garagem; apoia a viga de transição do portão' },
  { id: 'C03', at: [14.3, 6.2], secao: '20x40', fund: 'sapata100', dir: 'y', sobe: true, nota: 'fachada sul do bloco leste; apoia o balanço de 1,2 m do superior' },
  { id: 'C04', at: [18.5, 6.2], secao: '30x30', fund: 'sapata150', dir: 'y', sobe: true, nota: 'canto sudeste' },
  { id: 'C05', at: [1.5, 12.2], secao: '20x40', fund: 'sapata100', dir: 'y', sobe: true, nota: 'parede oeste × fundo da garagem' },
  { id: 'C06', at: [6.1, 12.2], secao: '20x40', fund: 'sapata100', dir: 'x', sobe: true, nota: 'meio do fundo da garagem' },
  { id: 'C07', at: [10.7, 12.2], secao: '30x30', fund: 'sapata150', dir: 'y', sobe: true, nota: 'encontro das paredes centrais' },
  { id: 'C08', at: [14.3, 12.2], secao: '20x40', fund: 'sapata100', dir: 'y', sobe: true, nota: 'parede do hall × parede leste' },
  { id: 'C09', at: [18.5, 12.2], secao: '20x40', fund: 'sapata100', dir: 'y', sobe: true, nota: 'parede leste' },
  { id: 'C10', at: [1.5, 16.4], secao: '20x40', fund: 'sapata100', dir: 'y', sobe: true, nota: 'parede oeste (entre as janelas)' },
  { id: 'C11', at: [4.7, 16.4], secao: '20x40', fund: 'sapata100', dir: 'y', sobe: true, nota: 'parede interna do estúdio' },
  { id: 'C12', at: [10.7, 16.4], secao: '30x30', fund: 'sapata150', dir: 'y', alto: true, sobe: true, nota: 'canto do vazio do estar; contínuo até a cobertura alta' },
  { id: 'C13', at: [18.5, 16.4], secao: '30x30', fund: 'sapata150', dir: 'y', alto: true, sobe: true, nota: 'canto do vazio do estar; contínuo até a cobertura alta' },
  { id: 'C14', at: [1.5, 22.0], secao: '30x30', fund: 'bloco2', dir: 'y', sobe: true, nota: 'raiz da viga de balanço oeste' },
  { id: 'C15', at: [4.95, 22.0], secao: '30x30', fund: 'sapata150', dir: 'y', sobe: true, nota: 'raiz da viga de balanço central (entre as portas de correr)' },
  { id: 'C16', at: [10.7, 22.0], secao: '30x30', fund: 'bloco3', dir: 'y', alto: true, sobe: true, nota: 'raiz da viga de balanço leste e canto do estar' },
  { id: 'C17', at: [12.0, 22.0], secao: 'round', fund: 'estaca', dir: 'y', alto: true, sobe: true, nota: 'pele de vidro do estar, alinhado a um montante' },
  { id: 'C18', at: [17.2, 22.0], secao: 'round', fund: 'estaca', dir: 'y', alto: true, sobe: true, nota: 'pele de vidro do estar, alinhado a um montante' },
  { id: 'C19', at: [18.5, 22.0], secao: '30x30', fund: 'bloco2', dir: 'y', alto: true, sobe: true, nota: 'canto nordeste do estar, junto ao deck e ao spa' },
];
/** Pilares do lance do superior que não nascem no solo (fachada sul do bloco leste, sobre a ponta do balanço de 1,2 m). */
const PILARES_SUPERIOR_EXTRA: PilarDef[] = [
  { id: 'U01', at: [14.3, 5.0], secao: '20x40', fund: 'sapata100', dir: 'y', sobe: true, nota: 'fachada sul do superior, sobre a ponta do balanço' },
  { id: 'U02', at: [18.5, 5.0], secao: '20x40', fund: 'sapata100', dir: 'y', sobe: true, nota: 'canto sudeste do superior, sobre a ponta do balanço' },
];

const TIPO_PILAR: Record<Secao, string> = { '20x40': 'ct_conc_20x40', '30x30': 'ct_conc_30x30', round: 'ct_round_30' };

// ------------------------------------------------------------------ vigas (a → b, tipo, nível, deslocamento do topo)
interface VigaDef { id: string; tipo: string; nivel: string; a: V2; b: V2; nota: string; arm?: ArmaduraDef[] }
const ZB = -0.15; // baldrame
const ZS = -0.05; // laje do superior
const ZC = -0.065; // coberturas
const vg = (id: string, tipo: string, nivel: string, a: V2, b: V2, nota: string, arm?: ArmaduraDef[]): VigaDef => ({ id, tipo, nivel, a, b, nota, ...(arm ? { arm } : {}) });
const VIGAS_BALDRAME: VigaDef[] = [
  vg('B01', 'bt_conc_15x40', T, [1.5, 6.2], [18.5, 6.2], 'baldrame sul, de ponta a ponta'),
  vg('B02', 'bt_conc_15x40', T, [1.5, 12.2], [18.5, 12.2], 'baldrame do fundo da garagem e do hall'),
  vg('B03', 'bt_conc_15x40', T, [1.5, 22.0], [18.5, 22.0], 'baldrame norte, sob a pele de vidro'),
  vg('B04', 'bt_conc_15x40', T, [1.5, 6.2], [1.5, 22.0], 'baldrame oeste'),
  vg('B05', 'bt_conc_15x40', T, [18.5, 6.2], [18.5, 22.0], 'baldrame leste'),
  vg('B06', 'bt_conc_15x40', T, [10.7, 6.2], [10.7, 22.0], 'baldrame central'),
  vg('B07', 'bt_conc_15x40', T, [14.3, 6.2], [14.3, 12.2], 'baldrame do hall'),
  vg('B08', 'bt_conc_15x40', T, [1.5, 16.4], [10.7, 16.4], 'baldrame do estúdio'),
  vg('B09', 'bt_conc_15x40', T, [1.5, 22.0], [1.5, 26.0], 'baldrame da empena de pedra do terraço'),
];
const VIGAS_SUPERIOR: VigaDef[] = [
  vg('S01', 'bt_conc_30x44', S, [1.5, 6.2], [10.7, 6.2], 'viga de transição sobre o portão (vão livre de 8,4 m)', ARM_V30x44),
  vg('S02', 'bt_conc_20x45', S, [10.7, 6.2], [18.5, 6.2], 'borda sul do bloco leste (2 vãos)'),
  vg('S03', 'bt_conc_20x45', S, [18.5, 5.0], [18.5, 16.4], 'borda leste, 2 vãos e balanço de 1,2 m'),
  vg('S04', 'bt_conc_20x45', S, [14.3, 5.0], [14.3, 12.2], 'balanço sul de 1,2 m e vão de 6 m'),
  vg('S05', 'bt_conc_20x45', S, [12.1, 5.0], [18.5, 5.0], 'borda livre sul do bloco leste'),
  vg('S06', 'bt_conc_20x45', S, [1.5, 12.2], [10.7, 12.2], 'fundo da garagem, 2 vãos de 4,6 m'),
  vg('S07', 'bt_conc_20x45', S, [10.7, 12.2], [18.5, 12.2], 'parede do hall, 2 vãos'),
  vg('S08', 'bt_conc_20x45', S, [1.5, 6.2], [1.5, 22.0], 'borda oeste, 3 vãos'),
  vg('S09', 'bt_conc_20x45', S, [10.7, 6.2], [10.7, 16.4], 'eixo central, 2 vãos'),
  vg('S10', 'bt_conc_20x50', S, [10.7, 16.4], [10.7, 22.0], 'borda do vazio do estar'),
  vg('S11', 'bt_conc_20x45', S, [1.5, 16.4], [10.7, 16.4], 'parede do estúdio, 2 vãos'),
  vg('S12', 'bt_conc_15x40', S, [4.7, 12.2], [4.7, 22.0], 'parede interna do estúdio'),
  vg('S13', 'bt_conc_30x45', S, [1.5, 22.0], [10.7, 22.0], 'fachada norte do superior, 2 vãos; apoia as raízes dos balanços'),
  vg('S14', 'bt_conc_20x60', S, [1.5, 22.0], [1.5, 26.0], 'viga de balanço oeste (3,9 m), engastada em C14', ARM_V20x60),
  vg('S15', 'bt_conc_20x60', S, [4.95, 22.0], [4.95, 26.0], 'viga de balanço central (3,9 m), engastada em C15', ARM_V20x60),
  vg('S16', 'bt_conc_20x60', S, [10.7, 22.0], [10.7, 26.0], 'viga de balanço leste (3,9 m), engastada em C16', ARM_V20x60),
  vg('S17', 'bt_conc_20x45', S, [1.5, 26.0], [10.7, 26.0], 'viga de bordo da loggia, trava as pontas dos balanços'),
  vg('S18', 'bt_conc_20x70', S, [10.7, 16.4], [18.5, 16.4], 'borda do vazio do estar (vão de 7,8 m)'),
  vg('S19', 'bt_conc_15x40', S, [6.1, 6.2], [6.1, 12.2], 'parede interna sobre a garagem'),
];
const VIGAS_COBERTURA: VigaDef[] = [
  vg('R01', 'bt_conc_20x50', C, [1.5, 6.2], [10.7, 6.2], 'borda sul da cobertura sobre as portas de correr'),
  vg('R02', 'bt_conc_20x50', C, [18.5, 5.0], [18.5, 16.4], 'borda leste, 2 vãos e balanço de 1,2 m'),
  vg('R03', 'bt_conc_20x50', C, [1.5, 12.2], [18.5, 12.2], 'eixo transversal, 4 vãos'),
  vg('R04', 'bt_conc_20x50', C, [1.5, 6.2], [1.5, 22.0], 'borda oeste, 3 vãos'),
  vg('R05', 'bt_conc_20x50', C, [10.7, 6.2], [10.7, 22.0], 'eixo central, 3 vãos'),
  vg('R06', 'bt_conc_20x50', C, [1.5, 16.4], [10.7, 16.4], 'parede do estúdio, 2 vãos'),
  vg('R07', 'bt_conc_20x50', C, [1.5, 22.0], [10.7, 22.0], 'borda norte, 2 vãos'),
  vg('R08', 'bt_conc_20x60', C, [1.5, 22.0], [1.5, 26.0], 'balanço da cobertura da loggia, oeste', ARM_V20x60),
  vg('R09', 'bt_conc_20x60', C, [4.95, 22.0], [4.95, 26.0], 'balanço da cobertura da loggia, central', ARM_V20x60),
  vg('R10', 'bt_conc_20x60', C, [10.7, 22.0], [10.7, 26.0], 'balanço da cobertura da loggia, leste', ARM_V20x60),
  vg('R11', 'bt_conc_20x45', C, [1.5, 26.0], [10.7, 26.0], 'viga de bordo da cobertura da loggia'),
  vg('R12', 'bt_conc_15x40', C, [4.7, 12.2], [4.7, 22.0], 'apoio intermediário'),
  vg('R13', 'bt_conc_15x40', C, [6.1, 6.2], [6.1, 12.2], 'apoio intermediário'),
  vg('R14', 'bt_conc_20x50', C, [14.3, 5.0], [14.3, 12.2], 'eixo do bloco leste (balanço de 1,2 m + vão de 6 m)'),
  vg('R15', 'bt_conc_20x50', C, [14.3, 5.0], [18.5, 5.0], 'borda livre sul do bloco leste'),
  vg('E01', 'bt_conc_20x70', CE, [10.7, 16.4], [18.5, 16.4], 'borda sul da cobertura alta do estar (vão de 7,8 m)'),
  vg('E02', 'bt_conc_20x50', CE, [10.7, 22.0], [18.5, 22.0], 'borda norte da cobertura alta, 3 vãos'),
  vg('E03', 'bt_conc_20x50', CE, [10.7, 16.4], [10.7, 22.0], 'borda oeste da cobertura alta'),
  vg('E04', 'bt_conc_20x50', CE, [18.5, 16.4], [18.5, 22.0], 'borda leste da cobertura alta'),
];

// ------------------------------------------------------------------ geração
export interface ResultadoEstrutura {
  project: Project;
  falhas: string[];
  pilares: string[];
  vigas: string[];
  sapatas: string[];
  blocos: string[];
  estacas: string[];
  lajes: string[];
}

/** Gera a estrutura sobre uma cópia do projeto da vitrine (por comandos). Não toca em pranchas. */
export function gerarEstrutura(base: Project): ResultadoEstrutura {
  const store = new ProjectStore(base);
  const falhas: string[] = [];
  const exec = (c: Command, rotulo = ''): boolean => {
    try {
      store.exec(c);
      return true;
    } catch (e) {
      falhas.push(`${c.type} ${rotulo}: ${(e as Error).message}`);
      return false;
    }
  };

  // tipos de pilar (os existentes ganham armadura)
  const tp = store.project.columnTypes!;
  const colArm: Record<string, ArmaduraDef[]> = { ct_conc_20x40: ARM_P20x40, ct_conc_30x30: ARM_P30x30, ct_round_30: ARM_PR30 };
  for (const [id, arm] of Object.entries(colArm)) {
    const t0 = tp[id]!;
    exec({ type: 'upsertColumnType', columnType: { ...t0, armadura: arm } as ColumnType }, id);
  }
  // tipos de viga
  const bt = store.project.beamTypes!;
  const baseViga = bt['bt_conc_15x40']!;
  const defVigas: Array<[string, string, string, number, number, ArmaduraDef[]]> = [
    ['bt_conc_15x40', 'Viga Concreto 15×40 cm', 'VG-01', 0.15, 0.4, ARM_V15x40],
    ['bt_conc_20x45', 'Viga Concreto 20×45 cm', 'VG-03', 0.2, 0.45, ARM_V20x45],
    ['bt_conc_20x50', 'Viga Concreto 20×50 cm', 'VG-02', 0.2, 0.5, ARM_V20x50],
    ['bt_conc_30x45', 'Viga Concreto 30×45 cm', 'VG-04', 0.3, 0.45, ARM_V30x45],
    ['bt_conc_20x60', 'Viga de balanço 20×60 cm', 'VG-05', 0.2, 0.6, ARM_V20x60],
    ['bt_conc_20x70', 'Viga Concreto 20×70 cm', 'VG-06', 0.2, 0.7, ARM_V20x70],
    ['bt_conc_30x44', 'Viga de transição 30×44 cm', 'VG-07', 0.3, 0.44, ARM_V30x44],
  ];
  for (const [id, name, code, width, depth, armadura] of defVigas) {
    const t0 = bt[id] ?? baseViga;
    exec({ type: 'upsertBeamType', beamType: { ...t0, id, name, code, description: name, width, depth, armadura } as BeamType }, id);
  }
  // estacas
  const pt = (id: string, nome: string, raio: number, arm: ArmaduraDef[]): PileType => ({ id, name: nome, code: id.toUpperCase().slice(0, 8), description: nome, radiusM: raio, materialId: 'mat_concreto', cost: 180, secaoArmadura: 'circular', recobrimentoMm: 30, armadura: arm });
  exec({ type: 'upsertPileType', pileType: pt('pt_v_40', 'Estaca escavada Ø40', 0.2, [A({ papel: 'longitudinal', bitolaMm: 12.5, quantidade: 6 }), estribo(6.3, 20)]) }, 'estaca');
  // sapatas e blocos
  const ft = store.project.footingTypes!;
  const sapata = (id: string, nome: string, lado: number, esp: number): FootingType => ({ ...ft['ft_iso_150x150']!, id, name: nome, code: id.toUpperCase().slice(0, 8), description: nome, shape: 'retangular', width: lado, length: lado, thickness: esp, armadura: ARM_SAPATA });
  exec({ type: 'upsertFootingType', footingType: sapata('ft_v_s100', 'Sapata isolada 100×100×40', 1.0, 0.4) }, 's100');
  exec({ type: 'upsertFootingType', footingType: sapata('ft_v_s150', 'Sapata isolada 150×150×50', 1.5, 0.5) }, 's150');
  const bloco = (id: string, nome: string, w: number, l: number, piles: Array<[number, number]>): FootingType => ({
    ...ft['ft_bloco_80x80']!, id, name: nome, code: id.toUpperCase().slice(0, 8), description: nome, shape: 'blocoEstaca', width: w, length: l, thickness: 0.7,
    piles: piles.map(([x, y]) => ({ pileTypeId: 'pt_v_40', x, y, penetracaoM: 0.1, trechoAbaixoM: 8 })), armadura: ARM_BLOCO,
  });
  exec({ type: 'upsertFootingType', footingType: bloco('ft_v_bloco2', 'Bloco sobre 2 estacas Ø40', 1.5, 0.7, [[-0.45, 0], [0.45, 0]]) }, 'bloco2');
  exec({ type: 'upsertFootingType', footingType: bloco('ft_v_bloco3', 'Bloco sobre 3 estacas Ø40', 1.5, 1.4, [[-0.5, -0.4], [0.5, -0.4], [0, 0.45]]) }, 'bloco3');
  // lajes: tipos estruturais com malha
  const estruturais: Array<[string, ArmaduraDef[]]> = [['ls_v_piso_sup', ARM_LAJE], ['ls_v_balanco', ARM_LAJE_BALANCO], ['ls_v_cobertura', ARM_LAJE], ['ls_v_acesso', ARM_LAJE]];
  for (const [id, arm] of estruturais) {
    const t0 = store.project.slabTypes[id]!;
    exec({ type: 'upsertSlabType', slabType: { ...t0, estrutural: true, armadura: arm } as SlabType }, id);
  }

  const pilares: string[] = [];
  const vigas: string[] = [];
  const sapatas: string[] = [];
  const blocos: string[] = [];
  const estacas: string[] = [];

  // pilares e fundação
  const lanca = (p: PilarDef, lance: 'inf' | 'sup'): void => {
    const rot = p.dir === 'x' ? Math.PI / 2 : 0;
    const typeId = TIPO_PILAR[p.secao];
    const tall = p.alto === true;
    const id = lance === 'sup' ? `P-${p.id}-S` : `P-${p.id}`;
    const dados =
      lance === 'inf'
        ? { levelId: T, baseOffset: -0.6, topLevelId: tall ? CE : S, topOffset: tall ? ZC : ZS }
        : { levelId: S, baseOffset: ZS, topLevelId: C, topOffset: ZC };
    const col = makeColumn({ id, typeId, levelId: dados.levelId, at: { x: p.at[0], y: p.at[1] }, rotation: rot, baseOffset: dados.baseOffset, topLevelId: dados.topLevelId, topOffset: dados.topOffset, comments: p.nota, estrutural: true });
    if (exec({ type: 'addColumn', column: col }, id)) pilares.push(id);
  };
  for (const p of PILARES) lanca(p, 'inf');
  for (const p of PILARES) if (p.sobe && !p.alto) lanca(p, 'sup');
  for (const p of PILARES_SUPERIOR_EXTRA) lanca(p, 'sup');

  for (const p of PILARES) {
    const colId = `P-${p.id}`;
    const at = { x: p.at[0], y: p.at[1] };
    if (p.fund === 'sapata100' || p.fund === 'sapata150') {
      const id = `F-${p.id}`;
      if (exec({ type: 'addFooting', footing: makeFooting({ id, typeId: p.fund === 'sapata100' ? 'ft_v_s100' : 'ft_v_s150', levelId: T, at, heightOffset: -0.6, columnId: colId, estrutural: true }) }, id)) sapatas.push(id);
    } else if (p.fund === 'bloco2' || p.fund === 'bloco3') {
      const id = `F-${p.id}`;
      if (exec({ type: 'addFooting', footing: makeFooting({ id, typeId: p.fund === 'bloco2' ? 'ft_v_bloco2' : 'ft_v_bloco3', levelId: T, at, heightOffset: -0.6, columnId: colId, estrutural: true }) }, id)) blocos.push(id);
    } else {
      const id = `E-${p.id}`;
      if (exec({ type: 'addPile', pile: makePile({ id, typeId: 'pt_v_40', levelId: T, at, length: 8, topOffset: -0.6, estrutural: true }) }, id)) estacas.push(id);
    }
  }

  // vigas
  const zDoNivel = (n: string): number => (n === T ? ZB : n === S ? ZS : ZC);
  for (const v of [...VIGAS_BALDRAME, ...VIGAS_SUPERIOR, ...VIGAS_COBERTURA]) {
    const id = `V-${v.id}`;
    const beam = makeBeam({ id, typeId: v.tipo, levelId: v.nivel, a: { x: v.a[0], y: v.a[1] }, b: { x: v.b[0], y: v.b[1] }, zOffset: zDoNivel(v.nivel), comments: v.nota, estrutural: true });
    if (exec({ type: 'addBeam', beam }, id)) vigas.push(id);
    // ferragem própria nas vigas especiais (a instância sobrepõe o tipo)
    if (v.arm && v.nivel !== undefined) exec({ type: 'setElementArmadura', ids: [id], armadura: v.arm }, `${id} armadura`);
  }

  // lajes: instâncias estruturais
  const lajes = Object.values(store.project.elements).filter((e) => e.kind === 'slab' && store.project.slabTypes[(e as { typeId: string }).typeId]?.estrutural === true).map((e) => e.id).sort();
  if (lajes.length > 0) exec({ type: 'updateElements', ids: lajes, patch: { estrutural: true } as never }, 'lajes estruturais');

  // passeio de acesso: a borda norte da laje alinha no eixo da baldrame sul (y = 6,2); os pisos internos, que na casa vitrine
  // começam em y = 5,9, recuam junto para não contar o concreto duas vezes sobre a laje
  for (const id of ['L-ACESSO', 'F-GARAGEM', 'F-SOCIAL']) {
    const e = store.project.elements[id];
    if (e?.kind !== 'slab' && e?.kind !== 'floor') continue;
    exec({ type: 'updateElements', ids: [id], patch: { boundary: e.boundary.map((q) => (q.y === 5.9 ? { ...q, y: 6.2 } : q)) } as never }, `apoio do passeio de acesso: ${id}`);
  }

  // marcas estruturais (P, V, S, B, E, LJ), na ordem de lançamento
  const marcas = atribuicoesDeMarcasTabelaFerros(store.project);
  if (marcas.length > 0) exec({ type: 'setMarcasEstruturais', assignments: marcas }, 'marcas');

  // plantas de formas (disciplina de estrutura)
  const plantas: Array<[string, string, string]> = [['pv_est_fund', T, 'Fundação e baldrames'], ['pv_est_sup', S, 'Formas do pavimento superior'], ['pv_est_cob', C, 'Formas da cobertura']];
  for (const [id, levelId, name] of plantas) {
    const ocultas = ['wall', 'door', 'window', 'roof', 'component', 'room', 'plumbingFixture', 'electricalFixture', 'mechanicalEquipment', 'stair', 'railing', 'vegetacao', 'pool', 'ramp', 'site', 'lot', 'floor', 'ceiling', 'brise', 'mass', 'slab'];
    exec({ type: 'addPlanView', plan: { id, levelId, name, discipline: 'estrutura', hidden: { categories: ocultas } } as never }, id);
    exec({ type: 'setPlanGraphics', planId: id, patch: { scale: 50 } as never }, `${id} escala`);
  }
  // camada estrutural das plantas de formas: marca de cada peça (pilar que chega, viga com a seção, laje, sapata) como
  // etiqueta da vista, em tamanho de obra, e as cotas entre eixos de cada vão; as marcas de corte saem da planta
  const etiqueta = (id: string, name: string, format: string, shape: 'rect' | 'circle' | 'none', textMm: number): void => {
    exec({ type: 'upsertTagFamily', family: { id, name, format, shape, textMm, fill: true } } as Command, `família ${name}`);
  };
  etiqueta('tagfam_est_peca', 'Estrutura — marca', '{mark}', 'rect', 3);
  etiqueta('tagfam_est_viga', 'Estrutura — viga', '{mark} {width}×{height}', 'none', 2.5);
  const cortes = store.project.views.map((v) => v.id);
  for (const [id, levelId] of plantas) {
    const plan = (store.project.planViews ?? []).find((x) => x.id === id);
    if (!plan) continue;
    const separadores = (store.project.levels.find((l) => l.id === levelId)!.roomSeparators ?? []).map((r) => r.id);
    exec({ type: 'updatePlanView', id, patch: { hidden: { ...plan.hidden, elements: [...cortes, ...separadores] } } } as Command, `${id} sem cortes`);
    // os pilares que a planta desenha (os que chegam de baixo e os que nascem no nível), sempre com a marca do
    // primeiro lance, que é o nome do pilar no detalhamento
    const lugar = (q: { x: number; y: number }): string => `${q.x.toFixed(2)};${q.y.toFixed(2)}`;
    const elevacao = store.project.levels.find((l) => l.id === levelId)!.elevation;
    const porLugar = new Map<string, Column>();
    for (const e of Object.values(store.project.elements)) {
      if (e.kind !== 'column') continue;
      const { z0, z1 } = columnElevationSpan(store.project, e);
      const chega = e.levelId !== levelId && z0 < elevacao - 0.01 && z1 >= elevacao - 0.75;
      if (chega || (e.levelId === levelId && !porLugar.has(lugar(e.at)))) porLugar.set(lugar(e.at), e);
    }
    const pilaresDaPlanta = [...porLugar.values()];
    for (const e of Object.values(store.project.elements)) {
      let at: { x: number; y: number } | null = null;
      let hostId = e.id;
      if (e.kind === 'column' && pilaresDaPlanta.includes(e)) {
        at = { x: e.at.x + 0.3, y: e.at.y + 0.28 };
        hostId = pilhaDoPilar(store.project, e)[0]!.coluna.id;
      }
      else if (e.kind === 'footing' && e.levelId === levelId) at = { x: e.at.x - 0.45, y: e.at.y - 0.4 };
      else if (e.kind === 'beam' && e.levelId === levelId) {
        // a marca vai no meio do maior trecho livre entre os pilares que a viga cruza, para não cair sobre eles
        const comp = Math.hypot(e.b.x - e.a.x, e.b.y - e.a.y);
        const u = { x: (e.b.x - e.a.x) / comp, y: (e.b.y - e.a.y) / comp };
        const cortes = [0, comp];
        for (const c of Object.values(store.project.elements)) {
          if (c.kind !== 'column') continue;
          const t = (c.at.x - e.a.x) * u.x + (c.at.y - e.a.y) * u.y;
          const fora = Math.abs((c.at.x - e.a.x) * u.y - (c.at.y - e.a.y) * u.x);
          if (fora < 0.4 && t > 0.3 && t < comp - 0.3) cortes.push(t);
        }
        cortes.sort((a, b) => a - b);
        let meio = comp / 2;
        let maior = 0;
        for (let k = 1; k < cortes.length; k++) {
          if (cortes[k]! - cortes[k - 1]! > maior + 0.01) {
            maior = cortes[k]! - cortes[k - 1]!;
            meio = (cortes[k]! + cortes[k - 1]!) / 2;
          }
        }
        const m = { x: e.a.x + u.x * meio, y: e.a.y + u.y * meio };
        const horizontal = Math.abs(u.x) >= Math.abs(u.y);
        at = horizontal ? { x: m.x, y: m.y + 0.24 } : { x: m.x - 0.24, y: m.y };
      } else if (e.kind === 'slab' && e.levelId === levelId && e.boundary.length > 0 && store.project.slabTypes[e.typeId]?.estrutural === true && !lajeForaDaPlanta(store.project, e, levelId)) {
        at = { x: e.boundary.reduce((a, q) => a + q.x, 0) / e.boundary.length, y: e.boundary.reduce((a, q) => a + q.y, 0) / e.boundary.length };
      }
      if (!at) continue;
      const item: ElementTag = { id: `tag_${id}_${e.id}`, hostId, at, property: 'mark', familyId: e.kind === 'beam' ? 'tagfam_est_viga' : 'tagfam_est_peca', orientation: e.kind === 'beam' && Math.abs(e.b.x - e.a.x) < Math.abs(e.b.y - e.a.y) ? 'vertical' : 'horizontal', leader: false };
      exec({ type: 'addTag', levelId, planId: id, item } as Command, `marca ${e.id} em ${id}`);
    }
    // eixos: onde há pilar ou ponta de viga; uma cota por vão embaixo e à esquerda, e a total por fora
    const pontos: { x: number; y: number }[] = [];
    for (const e of Object.values(store.project.elements)) {
      if (e.kind === 'column' && pilaresDaPlanta.includes(e)) pontos.push(e.at);
      else if (e.kind === 'beam' && e.levelId === levelId) pontos.push(e.a, e.b);
      else if (e.kind === 'footing' && e.levelId === levelId) pontos.push(e.at);
    }
    if (pontos.length === 0) continue;
    const eixos = (v: number[]): number[] => v.sort((a, b) => a - b).filter((x, i, l) => i === 0 || x - l[i - 1]! > 0.4);
    const xs = eixos(pontos.map((q) => q.x));
    const ys = eixos(pontos.map((q) => q.y));
    // cotas rentes à obra, para a planta em 1:50 caber na A2 com a margem de encadernação
    const x0 = xs[0]! - 0.8;
    const y0 = ys[0]! - 1.0;
    const cota = (nome: string, a: { x: number; y: number }, b: { x: number; y: number }, offset: number, mode: 'horizontal' | 'vertical'): void => {
      const dimension = { id: `cota_${id}_${nome}`, a, b, offset, mode, unit: 'cm', showUnit: false, precision: 0, textHeight: 2.5 };
      exec({ type: 'addDimension', levelId, planId: id, dimension } as Command, `cota ${nome} em ${id}`);
    };
    for (let i = 1; i < xs.length; i++) cota(`x${i}`, { x: xs[i - 1]!, y: y0 }, { x: xs[i]!, y: y0 }, 0, 'horizontal');
    for (let i = 1; i < ys.length; i++) cota(`y${i}`, { x: x0, y: ys[i - 1]! }, { x: x0, y: ys[i]! }, 0, 'vertical');
    cota('xt', { x: xs[0]!, y: y0 - 0.5 }, { x: xs.at(-1)!, y: y0 - 0.5 }, 0, 'horizontal');
    cota('yt', { x: x0 - 0.35, y: ys[0]! }, { x: x0 - 0.35, y: ys.at(-1)! }, 0, 'vertical');
  }
  // vista 3D salva só com a disciplina de estrutura (arquitetura oculta) e outra com tudo
  const v3 = view3dOf(store.project);
  exec({ type: 'addView3d', view: { id: 'v3d_estrutura', name: '3D — Estrutura isolada', discipline: 'estrutura', camera: { azimuth: -40, elevation: 28, distance: 48, target: { x: 10, y: 15, z: 1.5 }, ortho: false }, settings: { ...v3, discipline: 'estrutura' }, tones: { arquitetura: 'hidden', hidrossanitario: 'hidden', eletrico: 'hidden', hvac: 'hidden' } } } as Command, 'vista 3D estrutura');
  exec({ type: 'addView3d', view: { id: 'v3d_portico', name: '3D — Pórtico (sem lajes)', discipline: 'estrutura', camera: { azimuth: -40, elevation: 28, distance: 48, target: { x: 10, y: 15, z: 1.5 }, ortho: false }, settings: { ...v3, discipline: 'estrutura', hidden: { categories: ['slab', 'site', 'lot'] } }, tones: { arquitetura: 'hidden', hidrossanitario: 'hidden', eletrico: 'hidden', hvac: 'hidden' } } } as Command, 'vista 3D pórtico');
  exec({ type: 'addView3d', view: { id: 'v3d_arq_estrutura', name: '3D — Arquitetura + estrutura', camera: { azimuth: -40, elevation: 28, distance: 48, target: { x: 10, y: 15, z: 1.5 }, ortho: false }, settings: { ...v3 }, tones: { estrutura: 'normal', arquitetura: 'halftone' } } } as Command, 'vista 3D arq+estrutura');
  exec({ type: 'setProjectName', name: 'Casa Vitrine — projeto estrutural' } as Command, 'nome');
  // As peças estruturais longas entram no detalhamento em 1:50 (cortes gerais) e as lajes em 1:100 (cortes das
  // lajes) para caberem nas folhas A1 sem perder o desenho de cada peça.
  exec({ type: 'setEscalasDetalhamento', escalas: { corte: 50 } } as Command, 'escalas de detalhamento');
  const lajesIds = Object.values(store.project.elements).filter((e) => e.kind === 'slab').map((e) => e.id);
  exec({ type: 'setEscalasDetalhamentoElemento', ids: lajesIds, escalas: { desenhos: { 'corte-A': 100, 'corte-B': 100 } } }, 'escalas dos cortes das lajes');

  return { project: store.project, falhas, pilares, vigas, sapatas, blocos, estacas, lajes };
}

// ------------------------------------------------------------------ pranchas (pelo mesmo caminho do app)
export interface PranchaCriada { id: string; numero: string; nome: string; vistas: number }

const HOJE = new Date(2026, 11, 21);

/** Quadro (mm de papel em 1:50) que mostra a obra do nível e as cotas da planta; `centro` = onde cai o centro do nível. */
/** Laje solta, fora da malha de vigas do nível (passeio de acesso): a marca dela ficaria no vazio da planta. */
function lajeForaDaPlanta(p: Project, laje: { boundary: { x: number; y: number }[] }, levelId: string): boolean {
  const pontos = Object.values(p.elements).flatMap((e) => (e.kind === 'beam' && e.levelId === levelId ? [e.a, e.b] : []));
  if (pontos.length === 0) return false;
  const cx = laje.boundary.reduce((s, q) => s + q.x, 0) / laje.boundary.length;
  const cy = laje.boundary.reduce((s, q) => s + q.y, 0) / laje.boundary.length;
  return cx < Math.min(...pontos.map((q) => q.x)) - 0.3 || cx > Math.max(...pontos.map((q) => q.x)) + 0.3 || cy < Math.min(...pontos.map((q) => q.y)) - 0.3 || cy > Math.max(...pontos.map((q) => q.y)) + 0.3;
}

function quadroDaPlanta(p: Project, levelId: string, planId: string): { w: number; h: number; centro: { x: number; y: number } } {
  // o que a planta mostra: estrutura e paredes do nível (o beiral do telhado não conta)
  const pontos: { x: number; y: number }[] = [];
  const elevacao = p.levels.find((l) => l.id === levelId)!.elevation;
  for (const e of Object.values(p.elements)) {
    if (e.kind === 'column' && e.levelId !== levelId) {
      // o pilar que chega de baixo também é desenhado na planta: sem ele o quadro cortava a última fila
      const { z0, z1 } = columnElevationSpan(p, e);
      if (z0 < elevacao - 0.01 && z1 >= elevacao - 0.75) pontos.push(e.at, { x: e.at.x + 0.65, y: e.at.y + 0.4 });
    }
    if (!('levelId' in e) || e.levelId !== levelId) continue;
    if (e.kind === 'beam') pontos.push(e.a, e.b);
    else if (e.kind === 'column') pontos.push(e.at, { x: e.at.x + 0.65, y: e.at.y + 0.4 }); // a marca fica acima e à direita
    else if (e.kind === 'footing') pontos.push(...footingPolygon(e, p.footingTypes![e.typeId]!));
    // a laje não é desenhada na forma: só a marca dela, no centro
    else if (e.kind === 'slab' && e.boundary.length > 0 && !lajeForaDaPlanta(p, e, levelId)) pontos.push({ x: e.boundary.reduce((s, q) => s + q.x, 0) / e.boundary.length, y: e.boundary.reduce((s, q) => s + q.y, 0) / e.boundary.length - 0.3 });
  }
  for (const d of (p.planViews ?? []).find((v) => v.id === planId)?.annotations?.dimensions ?? []) {
    pontos.push({ x: d.a.x - 0.25, y: d.a.y - 0.4 }, d.b);
  }
  const xs = pontos.map((q) => q.x);
  const ys = pontos.map((q) => q.y);
  const minX = Math.min(...xs) - 0.05;
  const minY = Math.min(...ys) - 0.15;
  const nivel = levelBox(p, levelId)!;
  return {
    w: (Math.max(...xs) + 0.05 - minX) * 20,
    h: (Math.max(...ys) + 0.15 - minY) * 20,
    centro: { x: ((nivel.minX + nivel.maxX) / 2 - minX) * 20, y: ((nivel.minY + nivel.maxY) / 2 - minY) * 20 },
  };
}

/** Acrescenta as plantas de formas e as pranchas de detalhamento à estrutura, usando as funções do app. */
export function gerarPranchas(base: Project): { project: Project; pranchas: PranchaCriada[]; falhas: string[] } {
  const store = new ProjectStore(base);
  const falhas: string[] = [];
  const pranchas: PranchaCriada[] = [];
  const registra = (id: string, numero: string, nome: string): void => {
    const sh = sheetOf(store.project, id);
    if (!sh) return;
    store.exec({ type: 'updateSheet', id, patch: { number: numero, name: nome, discipline: 'Estrutura' } } as never);
    pranchas.push({ id, numero, nome, vistas: sheetOf(store.project, id)!.viewports.length });
  };
  const tenta = (rotulo: string, f: () => void): void => {
    try {
      f();
    } catch (e) {
      falhas.push(`${rotulo}: ${(e as Error).message}`);
    }
  };
  const folha = (numero: string, nome: string, size: Sheet['size'], orientation: Sheet['orientation']): string => {
    const sh = { ...newSheet(store.project, HOJE), number: numero, name: nome, size, orientation, discipline: 'Estrutura' };
    store.exec({ type: 'addSheet', sheet: sh });
    return sh.id;
  };

  // Folhas de arquitetura A-00 a A-08 regeradas pela mesma função do modelo só de arquitetura (substitui as antigas).
  // As medidas arquitetônicas usam a borda dos pisos da arquitetura (y = 5,9); o recuo estrutural para o baldrame
  // (y = 6,2) é reposto logo depois, para as plantas de formas e os detalhes da estrutura.
  tenta('folhas de arquitetura A-00 a A-08', () => {
    const recuo = ['L-ACESSO', 'F-GARAGEM', 'F-SOCIAL'] as const;
    const originais = recuo.map((id) => [id, structuredClone(store.project.elements[id])] as const);
    for (const [id, e] of originais) {
      if (e?.kind !== 'slab' && e?.kind !== 'floor') continue;
      const boundary = e.boundary.map((q) => (q.y === 6.2 ? { ...q, y: 5.9 } : q));
      store.exec({ type: 'updateElements', ids: [id], patch: { boundary } } as never);
    }
    gerarFolhasArquitetura(store, { estrutura: true });
    for (const [id, e] of originais) {
      if (e?.kind !== 'slab' && e?.kind !== 'floor') continue;
      store.exec({ type: 'updateElements', ids: [id], patch: { boundary: e.boundary } } as never);
    }
  });

  // plantas de formas: fundação, superior e cobertura
  const plantas: Array<[string, string, string, string]> = [
    ['E-101', 'Fundação e baldrames', T, 'pv_est_fund'],
    ['E-102', 'Formas do pavimento superior', S, 'pv_est_sup'],
    ['E-103', 'Formas da cobertura', C, 'pv_est_cob'],
  ];
  for (const [numero, nome, levelId, planId] of plantas) {
    tenta(nome, () => {
      // a planta entra em 1:50 com o quadro abrindo até as cotas, na menor folha em que isso cabe
      const quadro = quadroDaPlanta(store.project, levelId, planId);
      console.log('quadro', numero, Math.round(quadro.w), Math.round(quadro.h));
      const size = quadro.w <= 385 && quadro.h <= 525 ? 'A2' : 'A1';
      const id = folha(numero, nome, size, 'portrait');
      insertViewsWithMode(store, id, [{ kind: 'plan', levelId, planId }], 'auto');
      const vp = sheetOf(store.project, id)!.viewports[0]!;
      const dims = sheetDimsMm(sheetOf(store.project, id)!);
      const util = sheetInnerBox(sheetOf(store.project, id)!);
      const at = { x: (util.x0 + util.x1 - quadro.w) / 2, y: (dims.h - quadro.h) / 2 + 12 };
      store.exec({ type: 'updateViewport', sheetId: id, id: vp.id, patch: { at, size: { w: quadro.w, h: quadro.h }, scale: 50, anchor: { x: at.x + quadro.centro.x, y: at.y + quadro.centro.y } } } as Command);
      pranchas.push({ id, numero, nome, vistas: sheetOf(store.project, id)!.viewports.length });
    });
  }

  // detalhamento de TODAS as peças da casa pela prancha automática do app: folhas por tipo e pavimento (fundação,
  // pilares, vigas e lajes), numeradas em sequência a partir de E-201
  tenta('detalhamento por tipo e pavimento', () => {
    const r = criarPranchaDetalhamento(store, { today: HOJE });
    r.sheetIds.forEach((id, i) => registra(id, `E-${201 + i}`, sheetOf(store.project, id)!.name));
  });

  // tabela de ferros do projeto em blocos lado a lado, em quantas folhas forem precisas; resumo de aço e pesos
  tenta('tabela de ferros', () => {
    const id = folha('E-301', 'Tabela de ferros do projeto', 'A1', 'landscape');
    const r = colocarTabelaFerrosNaPrancha(store, id);
    r.sheetIds.forEach((sheetId, i) => registra(sheetId, `E-${301 + i}`, 'Tabela de ferros do projeto'));
  });
  tenta('resumo de aço e pesos', () => {
    const numero = `E-${301 + pranchas.filter((x) => x.numero.startsWith('E-3')).length}`;
    const id = folha(numero, 'Resumo de aço e tabela de pesos', 'A3', 'landscape');
    insertViewsWithMode(store, id, [{ kind: 'scheduleTable', table: 'resumoAco' }, { kind: 'scheduleTable', table: 'tabelaPesos' }], 'natural');
    // os dois quadros lado a lado, alinhados pelo topo da área útil (o modo natural os deixa soltos na folha)
    const util = sheetInnerBox(sheetOf(store.project, id)!);
    let x = util.x0;
    for (const v of sheetOf(store.project, id)!.viewports) {
      store.exec({ type: 'updateViewport', sheetId: id, id: v.id, patch: { at: { x, y: util.y1 - v.size.h }, label: { show: false } } });
      x += v.size.w + 8;
    }
    pranchas.push({ id, numero, nome: 'Resumo de aço e tabela de pesos', vistas: sheetOf(store.project, id)!.viewports.length });
  });

  atualizarListaDesenhos(store);
  void projectSheets;
  return { project: store.project, pranchas, falhas };
}

export function carregarVitrineBase(raiz = process.cwd()): Project {
  return migrateProject(JSON.parse(readFileSync(`${raiz}/modelos/casa-vitrine.hestia.json`, 'utf8')));
}

export function gravarProjeto(p: Project, saida: string): void {
  mkdirSync(dirname(saida), { recursive: true });
  writeFileSync(saida, serializeProject(p, 1));
}

const ehPrincipal = !process.env.VITEST;
if (ehPrincipal) {
  const saida = process.argv.slice(2).filter((a) => a !== '--')[0] ?? `${process.cwd()}/modelos/casa-vitrine-estrutural.hestia.json`;
  const r = gerarEstrutura(carregarVitrineBase());
  if (r.falhas.length > 0) throw new Error(`etapa gerarEstrutura falhou:\n  ${r.falhas.join('\n  ')}`);
  const pr = gerarPranchas(r.project);
  if (pr.falhas.length > 0) throw new Error(`etapa gerarPranchas falhou:\n  ${pr.falhas.join('\n  ')}`);
  gravarProjeto(pr.project, saida);
  console.log(`pranchas: ${pr.pranchas.map((x) => `${x.numero} ${x.nome} (${x.vistas})`).join(' | ')}`);
  console.log(`gravado ${saida}`);
  console.log(`pilares ${r.pilares.length} | vigas ${r.vigas.length} | sapatas ${r.sapatas.length} | blocos ${r.blocos.length} | estacas ${r.estacas.length} | lajes ${r.lajes.length}`);
}
