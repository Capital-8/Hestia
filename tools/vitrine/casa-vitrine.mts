/* eslint-disable @typescript-eslint/no-explicit-any -- script de apoio: lê campos de comandos e elementos sem estreitar o tipo */
/**
 * Casa vitrine 0.3.0: residência de alto padrão em 2 pavimentos, montada por comandos do modelo (ProjectStore), sem
 * passar pela interface. Reproduzível: o mesmo script gera sempre o mesmo projeto.
 *
 *   npx vite-node tools/vitrine/casa-vitrine.mts -- [saida.hestia.json]
 *
 * Coordenadas do LOTE (20 × 40 m): x cresce para LESTE, y cresce para o NORTE; a rua fica em y = 0 (lado sul).
 * Paredes por eixo; a face externa fica à esquerda de a→b (paredes externas no sentido horário).
 * Níveis: Térreo 0,00 | Pavimento superior +3,10 | Cobertura +6,35 (topo da laje de cobertura; a caixa do estar sobe a +7,25).
 * Rodada 2: três materiais (pedra na base, madeira no volume superior, branco nas lajes e planos), volume superior em
 * balanço de 3,9 m sobre o terraço gourmet, cobertura espessa com a caixa do estar mais alta (lanternim), marquise de
 * entrada, vergas alinhadas a 2,60 m, portas junto ao canto com a dobradiça na parede, paisagismo em níveis.
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import {
  BIBLIOTECA_BASE,
  BIBLIOTECA_MEP,
  ProjectStore,
  createEmptyProject,
  makeCeiling,
  makeFloor,
  makeGuardaCorpo,
  materialDoCatalogoUnico,
  makeLot,
  makePool,
  makeRoom,
  makeSlab,
  makeStair,
  makeTerrain,
  makeTerrainRegion,
  makeWall,
  definirCorrimaoDoVidro,
  tiposGuardaCorpo,
  serializeProject,
  type Command,
  type FloorType,
  type Layer,
  type OpeningType,
  type SlabType,
  type WallType,
} from '@hestia/model';
import { elementoDeContornoSobPonto } from '@hestia/tools';

const SAIDA = process.argv.slice(2).filter((a) => a !== '--')[0] ?? `${process.env.HOME}/Área de trabalho/casa-vitrine-029/casa-vitrine.hestia.json`;

type V = { x: number; y: number };
const P = (x: number, y: number): V => ({ x, y });
const rect = (x0: number, y0: number, x1: number, y1: number): V[] => [P(x0, y0), P(x1, y0), P(x1, y1), P(x0, y1)];

const store = new ProjectStore(createEmptyProject('Casa Vitrine — residência de alto padrão', 'pt'));
const falhas: string[] = [];
function exec(c: Command, rotulo = ''): boolean {
  try {
    store.exec(c);
    return true;
  } catch (e) {
    falhas.push(`${c.type} ${rotulo}: ${(e as Error).message}`);
    return false;
  }
}

// ------------------------------------------------------------------ níveis
const T = 'lv_0';
const S = 'lv_1';
const C = 'lv_2';
const CE = 'lv_3'; // cobertura alta da caixa do estar (lanternim)
const VR = { top: 2.3, cut: 1.2, bottom: 0, depth: 0, direction: 'down' as const };
exec({ type: 'upsertLevel', level: { id: T, name: 'Térreo', elevation: 0, viewRange: VR } });
exec({ type: 'upsertLevel', level: { id: S, name: 'Pavimento superior', elevation: 3.1, viewRange: VR } });
exec({ type: 'upsertLevel', level: { id: C, name: 'Cobertura', elevation: 6.35, viewRange: VR } });
exec({ type: 'upsertLevel', level: { id: CE, name: 'Cobertura do estar', elevation: 6.35 + 0.9, viewRange: VR } });

// ------------------------------------------------------------------ tipos de parede (espessuras de obra: 20 externas, 15 internas)
const camada = (fn: Layer['function'], materialId: string, thickness: number, wraps = false): Layer => ({ function: fn, materialId, thickness, wraps });
function tipoParede(id: string, name: string, externa: Layer[], nucleo: Layer, interna: Layer[], description: string): WallType {
  return {
    id, name, code: id.replace('wt_v_', 'PV-').toUpperCase(), description,
    layers: [...externa, nucleo, ...interna], wrapInserts: 'both', wrapEnds: 'none', strips: [], cost: 0,
    thermalU: null, acousticRw: null, fireRating: null, manufacturer: '',
  };
}
const internoPintado = [camada('substrate', 'mat_reboco', 0.028, true), camada('finish2', 'mat_branco_gelo', 0.002, true)];
const WALL_TYPES: WallType[] = [
  tipoParede('wt_v_ext_branca', 'Externa 20 — reboco pintado branco', [camada('finish1', 'mat_branco_gelo', 0.002, true), camada('substrate', 'mat_reboco', 0.028, true)], camada('structure', 'mat_bloco14', 0.14), internoPintado, 'Bloco cerâmico 14 com reboco e pintura nas duas faces; 20 cm acabada.'),
  tipoParede('wt_v_ext_concreto', 'Externa 20 — concreto aparente', [camada('finish1', 'mat_concreto_aparente', 0.03)], camada('structure', 'mat_concreto_armado', 0.14), internoPintado, 'Parede de concreto armado com face externa aparente (fôrma de tábua); 20 cm.'),
  tipoParede('wt_v_ext_pedra', 'Externa 20 — pedra natural', [camada('finish1', 'mat_pedra_fachada', 0.03), camada('substrate', 'mat_argamassa', 0.02)], camada('structure', 'mat_bloco14', 0.12), internoPintado, 'Bloco 14 revestido de pedra natural em filetes na face externa; 20 cm.'),
  tipoParede('wt_v_ext_madeira', 'Externa 20 — painel de madeira', [camada('finish1', 'mat_madeira_fachada', 0.025), camada('substrate', 'mat_argamassa', 0.015)], camada('structure', 'mat_bloco14', 0.13), internoPintado, 'Bloco 14 com painel ripado de madeira na face externa; 20 cm.'),
  tipoParede('wt_v_int15', 'Interna 15 — reboco pintado', [camada('finish2', 'mat_branco_gelo', 0.002, true), camada('substrate', 'mat_reboco', 0.023, true)], camada('structure', 'mat_bloco9', 0.1), [camada('substrate', 'mat_reboco', 0.023, true), camada('finish2', 'mat_branco_gelo', 0.002, true)], 'Bloco cerâmico com reboco e pintura; 15 cm acabada.'),
];
for (const w of WALL_TYPES) exec({ type: 'upsertWallType', wallType: w }, w.id);

// Parede cortina da fachada norte do estar (pé-direito duplo): montantes pretos, módulos de ~1,30 m, travessa na linha da laje.
exec({ type: 'upsertMullionType', mullionType: { id: 'mul_v_preto', name: 'Montante alumínio preto 50 × 120', code: 'M-P50', profile: { shape: 'rect', width: 0.05, depth: 0.12 }, materialId: 'mat_aluminio_preto' } } as Command);
const perfisFinos = { mullionBorder: { width: 0.05, depth: 0.12, materialId: 'mat_cinza_chumbo' }, mullionInterior: { width: 0.04, depth: 0.12, materialId: 'mat_cinza_chumbo' }, transomBorder: { width: 0.05, depth: 0.12, materialId: 'mat_cinza_chumbo' }, transomInterior: { width: 0.04, depth: 0.12, materialId: 'mat_cinza_chumbo' } };
const mont = { interiorVertical: 'mul_v_preto', interiorHorizontal: 'mul_v_preto', borderStart: 'mul_v_preto', borderEnd: 'mul_v_preto', borderBottom: 'mul_v_preto', borderTop: 'mul_v_preto', corner: 'mul_v_preto', joinPriority: 'vertical' as const };
const CORTINA: WallType = {
  id: 'wt_v_cortina', name: 'Pele de vidro — módulo 1,30 m, perfis grafite', code: 'PV-CT', description: 'Pele de vidro do estar com pé-direito duplo: módulo regular, uma travessa alinhada à laje do superior (+3,10).',
  layers: [{ function: 'structure', materialId: 'mat_cinza_chumbo', thickness: 0.12, wraps: false }],
  family: 'curtain',
  curtain: {
    depth: 0.12,
    u: { mode: 'maxDistance', distance: 1.3 },
    v: { mode: 'manual', positions: [], anchor: 'start' },
    regularModule: 1.3,
    mainTransomLevelId: 'lv_1',
    mullions: mont,
    profiles: perfisFinos,
    defaultPanelTypeId: 'pnl_vidro_duplo_24',
  },
  wrapInserts: 'none', wrapEnds: 'none', strips: [], cost: 0, thermalU: null, acousticRw: null, fireRating: null, manufacturer: '',
} as WallType;
const CORTINA_LAN: WallType = {
  ...CORTINA, id: 'wt_v_cortina_lan', name: 'Faixa de vidro do lanternim — vidro estrutural', code: 'PV-CL', description: 'Faixa de vidro do lanternim, módulo 1,30 m, vidro estrutural (sem travessa).',
  curtain: { ...(CORTINA as any).curtain, mainTransomLevelId: null, structuralGlazing: true },
} as WallType;
exec({ type: 'upsertWallType', wallType: CORTINA }, 'cortina');
exec({ type: 'upsertWallType', wallType: CORTINA_LAN }, 'cortina lanternim');

// ------------------------------------------------------------------ lajes, pisos
const SLAB_TYPES: SlabType[] = [
  { id: 'ls_v_piso_sup', name: 'Laje 15 + piso de madeira', code: 'LV-1', description: 'Piso de madeira 2 cm, contrapiso 3 cm, laje maciça 15 cm (20 cm no total).', cost: 0,
    layers: [camada('finish1', 'mat_piso_madeira', 0.02), camada('substrate', 'mat_argamassa', 0.03), camada('structure', 'mat_concreto_armado', 0.145), camada('finish2', 'mat_branco_gelo', 0.005)] },
  { id: 'ls_v_balanco', name: 'Laje em balanço 20 com deck de cumaru', code: 'LV-2', description: 'Laje em balanço impermeabilizada da loggia da suíte máster: deck de cumaru 3 cm, impermeabilização e regularização 3 cm, estrutura 13,5 cm e face inferior branca. Mesma face de baixo da laje do superior (20 cm no total), topo na mesma cota onde as paredes apoiam.', cost: 0,
    layers: [camada('finish1', 'mat_cumaru', 0.03), camada('membrane', 'mat_argamassa', 0.01), camada('substrate', 'mat_argamassa', 0.02), camada('structure', 'mat_concreto_armado', 0.135), camada('finish2', 'mat_branco_gelo', 0.005)] },
  { id: 'ls_v_cobertura', name: 'Laje de cobertura 35 impermeabilizada, testeira branca', code: 'LV-3', description: 'Proteção de brita, impermeabilização, laje de 28 cm e face inferior branca: testeira de 35 cm marcando o beiral.', cost: 0,
    layers: [camada('finish1', 'mat_brita', 0.04), camada('substrate', 'mat_argamassa', 0.025), camada('structure', 'mat_concreto_armado', 0.28), camada('finish2', 'mat_branco_gelo', 0.005)] },
  { id: 'ls_v_marquise', name: 'Marquise 15 branca', code: 'LV-5', description: 'Laje em balanço da marquise de entrada, branca.', cost: 0,
    layers: [camada('finish1', 'mat_branco_gelo', 0.01), camada('structure', 'mat_concreto_armado', 0.13), camada('finish2', 'mat_branco_gelo', 0.01)] },
  { id: 'ls_v_acesso', name: 'Rampa de acesso em concreto', code: 'LV-6', description: 'Piso de concreto desempenado da garagem e da entrada, com caimento até a rua.', cost: 0,
    layers: [camada('finish1', 'mat_concreto_aparente', 0.02), camada('structure', 'mat_concreto', 0.12)] },
  { id: 'ls_v_claraboia', name: 'Claraboia de vidro', code: 'LV-4', description: 'Vidro laminado sobre o rasgo da laje de cobertura.', cost: 0,
    layers: [camada('finish1', 'mat_vidro', 0.03)] },
];
for (const s of SLAB_TYPES) exec({ type: 'upsertSlabType', slabType: s }, s.id);
const FLOOR_TYPES: FloorType[] = [
  { id: 'ft_v_porcelanato', name: 'Piso de pedra clara (quartzo) sobre contrapiso', code: 'PV-1', description: '', cost: 0, layers: [camada('finish1', 'mat_quartzo_branco', 0.01), camada('substrate', 'mat_argamassa', 0.04), camada('structure', 'mat_concreto', 0.1)] },
  { id: 'ft_v_concreto', name: 'Concreto polido (garagem)', code: 'PV-2', description: '', cost: 0, layers: [camada('finish1', 'mat_concreto_aparente', 0.02), camada('structure', 'mat_concreto', 0.12)] },
  { id: 'ft_v_pedra', name: 'Pedra natural (varanda)', code: 'PV-3', description: '', cost: 0, layers: [camada('finish1', 'mat_pedra', 0.03), camada('substrate', 'mat_argamassa', 0.03), camada('structure', 'mat_concreto', 0.1)] },
  { id: 'ft_v_deck', name: 'Deck de madeira (cumaru)', code: 'PV-4', description: '', cost: 0, layers: [camada('finish1', 'mat_cumaru', 0.03), camada('substrate', 'mat_madeira', 0.05), camada('structure', 'mat_concreto', 0.1)] },
];
for (const f of FLOOR_TYPES) exec({ type: 'upsertFloorType', floorType: f }, f.id);

// ------------------------------------------------------------------ tipos de abertura (comerciais; caixilho preto)
const catalogo = store.project.openingTypes;
function clonaPreto(baseId: string, id: string, patch: Partial<OpeningType> = {}): string {
  const base = catalogo[baseId];
  if (!base) { falhas.push(`tipo de abertura base ${baseId} inexistente`); return baseId; }
  const t = { ...base, ...patch, id, frameMaterialId: patch.frameMaterialId ?? 'mat_aluminio_preto' } as OpeningType & { composition?: unknown; nominalRef?: unknown };
  // A composição do catálogo fixa a folha nominal (ex.: 1,70 × 2,10): ao mudar a medida ela venceria. Sem ela, o tipo segue
  // width/height/leaves (registrado em verificacao.md como problema do programa).
  if (patch.width !== undefined || patch.height !== undefined) { delete t.composition; delete t.nominalRef; }
  exec({ type: 'upsertOpeningType', openingType: t }, id);
  return id;
}
// Vergas alinhadas a 2,60 m nos dois pavimentos: portas com 2,60 m de altura e peitoril das janelas = 2,60 − altura.
const VERGA = 2.6;
const janela = (base: string, id: string, nome: string, w: number, h: number): string => clonaPreto(base, id, { name: `${nome} ${Math.round(w * 100)} × ${Math.round(h * 100)} (alumínio preto)`, width: w, height: h, sill: +(VERGA - h).toFixed(2) });
const porta = (base: string, id: string, nome: string, w: number, extra: Partial<OpeningType> = {}): string => clonaPreto(base, id, { name: `${nome} ${Math.round(w * 100)} × 260`, width: w, height: VERGA, frameMaterialId: 'mat_laca_branca', ...extra });
const OT = {
  portao: clonaPreto('ot_pg300', 'ot_v_portao_840', { name: 'Portão seccionado 840 × 260, painéis de alumínio grafite com frisos', width: 8.4, height: VERGA, leaves: 1, leafStyle: 'panel', leafMaterialId: 'mat_cinza_chumbo' }),
  pivo: clonaPreto('ot_ppiv_150x270', 'ot_v_pivo_150x260', { name: 'Porta pivotante 150 × 260 em ripas de freijó', height: VERGA, leafStyle: 'boards', leafMaterialId: 'mat_freijo' }),
  correr480: clonaPreto('ot_pcorrer4_320x210_min', 'ot_v_correr_480x260', { name: 'Porta de correr 4 folhas 480 × 260 (alumínio preto)', width: 4.8, height: VERGA, leaves: 4, leafStyle: 'fullglass' }),
  correr400: clonaPreto('ot_pcorrer4_320x210_min', 'ot_v_correr_400x260', { name: 'Porta de correr 4 folhas 400 × 260 (alumínio preto)', width: 4.0, height: VERGA, leaves: 4, leafStyle: 'fullglass' }),
  ctCorrer: clonaPreto('ot_cortina_pcorrer_vidro_240x240', 'ot_v_ct_correr_250x260', { name: 'Porta de correr de vidro da pele (2 módulos) 250 × 260', width: 2.5, height: VERGA, leaves: 2, leafStyle: 'fullglass' }),
  correr320: clonaPreto('ot_pcorrer4_320x210_min', 'ot_v_correr_320x260', { name: 'Porta de correr 320 × 260 (alumínio preto)', width: 3.2, height: VERGA, leaves: 2, leafStyle: 'glass' }),
  correr280: clonaPreto('ot_pcorrer4_320x210_min', 'ot_v_correr_280x260', { name: 'Porta de correr 280 × 260 (alumínio preto)', width: 2.8, height: VERGA, leaves: 2, leafStyle: 'fullglass' }),
  correr240: clonaPreto('ot_pcorrer3_240x210', 'ot_v_correr_240x260', { name: 'Porta de correr 240 × 260 (alumínio preto)', width: 2.4, height: VERGA, leafStyle: 'fullglass' }),
  j240: janela('ot_jc4_240x120', 'ot_v_j240x150', 'Janela de correr 4 folhas', 2.4, 1.5),
  j200: janela('ot_jc4_200x120', 'ot_v_j200x150', 'Janela de correr 4 folhas', 2.0, 1.5),
  j150: janela('ot_jc2_150x120', 'ot_v_j150x120', 'Janela de correr 2 folhas', 1.5, 1.2),
  j120: janela('ot_jc2_120x100', 'ot_v_j120x100', 'Janela de correr 2 folhas', 1.2, 1.0),
  maxim: janela('ot_jm_80x60', 'ot_v_jm80x60', 'Janela maxim-ar', 0.8, 0.6),
  fita: janela('ot_jfita3_180x60', 'ot_v_fita180x60', 'Janela maxim-ar em fita', 1.8, 0.6),
  vertical: janela('ot_jpiso_200x260', 'ot_v_jv90x200', 'Janela vertical fixa', 0.9, 2.0),
  rasgo: clonaPreto('ot_jpiso_200x260', 'ot_v_rasgo60x540', { name: 'Rasgo vertical fixo 60 × 540 (alumínio preto) — detalhe', width: 0.6, height: 5.4, sill: 0.3 }),
  rasgoEsc: clonaPreto('ot_jpiso_200x260', 'ot_v_rasgo60x220', { name: 'Rasgo vertical fixo 60 × 220 (alumínio preto) — detalhe', width: 0.6, height: 2.2, sill: 0.3 }),
  p80: porta('ot_p80', 'ot_v_p80', 'Porta de giro laqueada branca', 0.8),
  p90: porta('ot_p90', 'ot_v_p90', 'Porta de giro laqueada branca', 0.9),
  embutir: porta('ot_pembutir80', 'ot_v_pemb80', 'Porta de embutir laqueada branca', 0.8),
  vao: porta('ot_vao90', 'ot_v_vao90', 'Vão livre', 0.9),
  pmaster: porta('ot_ppiv100', 'ot_v_ppiv100', 'Porta pivotante em freijó', 1.0, { frameMaterialId: 'mat_aluminio_preto', leafMaterialId: 'mat_freijo' }),
  servico: porta('ot_pvenez_80', 'ot_v_pvenez80', 'Porta veneziana de alumínio preto', 0.8, { frameMaterialId: 'mat_aluminio_preto' }),
};

// ------------------------------------------------------------------ paredes
type OptsW = { topo?: string | null; altura?: number; noAttach?: boolean; topOffset?: number; base?: number };
const paredes: Command[] = [];
function W(id: string, nivel: string, a: [number, number], b: [number, number], typeId: string, o: OptsW = {}): void {
  const topo = o.topo === undefined ? (nivel === T ? S : C) : o.topo;
  const base = topo ? { topLevelId: topo, topOffset: o.topOffset ?? 0, attachTopToFloor: !o.noAttach } : { topLevelId: null, height: o.altura ?? 2.8 };
  paredes.push({ type: 'addWall', wall: makeWall({ id, typeId, levelId: nivel, a: P(...a), b: P(...b), baseOffset: o.base ?? 0, ...base }) });
}
// Três materiais: PEDRA na base (térreo), MADEIRA no volume superior, BRANCO nos planos (lajes, testeiras, empena do estar).
const BR = 'wt_v_ext_branca', PE = 'wt_v_ext_pedra', MA = 'wt_v_ext_madeira', IN = 'wt_v_int15';
/** Diferença de cota entre a cobertura geral (+6,35) e a da caixa do estar (+7,25). */
const TETO_VARANDA = 3.1 - 0.2; // face de baixo da laje da loggia (alinhada à do superior)

// Térreo — externas (sentido horário): base de pedra; a caixa do estar (vidro + empena branca) sobe até a cobertura alta
W('T-O1', T, [1.5, 6.0], [1.5, 12.2], PE);
W('T-O2', T, [1.5, 12.2], [1.5, 22.0], PE);
W('T-N1', T, [1.5, 22.0], [10.7, 22.0], PE);
W('T-N2', T, [10.7, 22.0], [18.5, 22.0], 'wt_v_cortina', { topo: CE });
W('T-L3', T, [18.5, 22.0], [18.5, 16.4], BR, { topo: CE });
W('T-L2', T, [18.5, 16.4], [18.5, 12.2], PE);
W('T-L1', T, [18.5, 12.2], [18.5, 6.0], PE);
W('T-S3', T, [18.5, 6.0], [14.3, 6.0], PE);
W('T-S2', T, [14.3, 6.0], [10.7, 6.0], PE);
W('T-S1', T, [10.7, 6.0], [1.5, 6.0], PE);
// Térreo — internas
W('T-I1', T, [10.7, 6.0], [10.7, 12.2], IN);
W('T-I2', T, [1.5, 12.2], [10.7, 12.2], IN);
W('T-I3', T, [4.7, 12.2], [4.7, 17.2], IN);
W('T-I4', T, [1.5, 17.2], [4.7, 17.2], IN);
W('T-I5', T, [14.3, 6.0], [14.3, 12.2], IN);
W('T-I6', T, [14.3, 10.0], [18.5, 10.0], IN);
W('T-I7', T, [16.0, 10.0], [16.0, 12.2], IN); // antecâmara (oeste) | lavabo (leste)
W('T-I8', T, [14.3, 12.2], [18.5, 12.2], IN);
// Terraço gourmet: empena de pedra a oeste (sol da tarde, vizinho e churrasqueira), apoio do volume em balanço
W('T-VO', T, [1.5, 22.0], [1.5, 26.0], PE);
// Muro de arrimo de pedra sob a borda da piscina (o jardim fica ~1 m abaixo do deck)


// Superior — volume de madeira de 17 × 21 m; avança 1,0 m sobre a rua e 3,9 m sobre o terraço gourmet (loggia da máster)
W('S-O0', S, [1.5, 4.9], [1.5, 6.4], MA); // começa na borda da laje (y 4,9): o guarda-corpo da varanda encosta na face real da parede
W('S-O1', S, [1.5, 6.4], [1.5, 26.0], MA);
W('S-N1', S, [1.5, 22.0], [10.7, 22.0], MA);
W('S-L1', S, [18.5, 16.4], [18.5, 5.0], MA);
W('S-S4', S, [18.5, 5.0], [12.1, 5.0], MA);
W('S-X12', S, [12.1, 5.0], [12.1, 12.2], MA);
W('S-S1', S, [12.1, 6.4], [1.5, 6.4], MA);
// Superior — internas (rodada 4: fluxo circulação → QUARTO → closet → banho; corredor de 1,20 m entre eixos)
// Suítes 2 e 3: quarto ao sul; ao norte, banho (2,40 m) e hall do quarto com armário de correr (aberto para o quarto).
W('S-I1', S, [6.1, 6.4], [6.1, 12.8], IN);
W('S-I2a', S, [1.5, 10.0], [3.9, 10.0], IN);
W('S-I2b', S, [8.3, 10.0], [10.7, 10.0], IN);
W('S-I3', S, [3.9, 10.0], [3.9, 12.8], IN);
W('S-I4', S, [8.3, 10.0], [8.3, 12.8], IN);
W('S-I5', S, [10.7, 6.4], [10.7, 12.8], IN);
W('S-I8', S, [1.5, 12.8], [10.7, 12.8], IN);
// Suíte 4: quarto ao sul; ao norte, hall do quarto (x 12,1–13,5), closet e banho
W('S-I6', S, [13.5, 9.0], [18.5, 9.0], IN);
W('S-I6b', S, [13.5, 9.0], [13.5, 12.2], IN);
W('S-I7', S, [15.8, 9.0], [15.8, 12.2], IN);
W('S-I9', S, [12.1, 12.2], [18.5, 12.2], IN);
// Circulação íntima y 12,8–14,0; estúdio a oeste; suíte máster: hall do quarto (x 8,4–10,7), closet, banho e quarto junto ao vidro
W('S-I10', S, [4.7, 14.15], [10.7, 14.15], IN);
W('S-I11', S, [4.7, 12.8], [4.7, 22.0], IN);
W('S-I12', S, [1.5, 16.4], [4.7, 16.4], IN);
W('S-I13', S, [10.7, 14.15], [10.7, 22.0], IN);
W('S-I14', S, [4.7, 17.6], [8.4, 17.6], IN);
W('S-I15', S, [8.4, 14.15], [8.4, 17.6], IN);
// Lanternim: faixa de vidro entre a cobertura geral e a cobertura alta do estar (luz do sul e saída do ar quente)
W('C-LAN-S', C, [10.7, 16.4], [18.5, 16.4], 'wt_v_cortina_lan', { topo: CE });
W('C-LAN-O', C, [10.7, 22.0], [10.7, 16.4], 'wt_v_cortina_lan', { topo: CE });

// ------------------------------------------------------------------ aberturas (offset = centro do vão a partir de a)
// Portas de giro: a ~15 cm do canto, com a DOBRADIÇA do lado do canto (folha aberta rente à parede). flipHand = dobradiça em b;
// flipFacing = folha abre para a direita de a→b. A porta externa de serviço abre para fora.
const aberturas: Command[] = [];
let nAb = 0;
function A(host: string, typeId: string, offset: number, mark = '', o: { flipFacing?: boolean; flipHand?: boolean; sill?: number } = {}): void {
  const kind = store.project.openingTypes[typeId]?.kind ?? 'door';
  aberturas.push({ type: 'addOpening', opening: { id: `AB-${++nAb}`, kind, typeId, hostId: host, offset, flipHand: o.flipHand ?? false, flipFacing: o.flipFacing ?? false, sillOverride: o.sill ?? null, mark } });
}
// Térreo
A('T-S1', OT.portao, 4.6, 'PG-01', { flipFacing: true }); // trilhos do seccionado para dentro da garagem
A('T-S2', OT.pivo, 1.4, 'PE-01');
A('T-S3', OT.j240, 2.1, 'J-01');
A('T-L1', OT.j150, 4.2, 'J-02');
A('T-L1', OT.maxim, 1.1, 'J-03');
A('T-L2', OT.j200, 2.5, 'J-04');
A('T-L3', OT.rasgo, 3.2, 'J-05');
A('T-N1', OT.correr240, 1.9, 'PC-01');
A('T-N1', OT.correr480, 6.2, 'PC-02');
A('T-O2', OT.servico, 0.625, 'P-01'); // abre para fora (lado esquerdo de a→b = oeste), dobradiça no canto da garagem
A('T-O2', OT.j120, 3.4, 'J-06');
A('T-O2', OT.j200, 7.4, 'J-07');
A('T-I2', OT.p80, 0.65, 'P-02');
A('T-I4', OT.p80, 2.575, 'P-03', { flipFacing: true, flipHand: true });
A('T-I5', OT.p90, 3.325, 'P-04', { flipFacing: true, flipHand: true });
A('T-I5', OT.p90, 5.525, 'P-05', { flipFacing: true, flipHand: true }); // hall → vestíbulo
A('T-I7', OT.p80, 0.625, 'P-06', { flipFacing: true }); // vestíbulo → lavabo, fora do eixo do hall
// Superior
A('S-S1', OT.correr240, 8.5, 'PC-03');
A('S-S1', OT.correr240, 3.5, 'PC-04');
A('S-S1', OT.rasgoEsc, 0.7, 'J-08');
A('S-S4', OT.vertical, 1.3, 'J-09');
A('S-S4', OT.vertical, 3.2, 'J-09');
A('S-S4', OT.vertical, 5.1, 'J-09');
A('S-L1', OT.j120, 5.9, 'J-11');
A('S-L1', OT.j240, 2.5, 'J-12');
A('S-O1', OT.j120, 5.0, 'J-13');
A('S-O1', OT.j150, 8.2, 'J-14');
A('S-O1', OT.j150, 12.9, 'J-15');
A('S-N1', OT.j150, 1.6, 'J-16');
A('S-N1', OT.correr400, 6.2, 'PC-05');
// Entradas dos quartos pela circulação (portas de 0,90 m, dobradiça junto à parede do hall do quarto)
A('S-I8', OT.p90, 3.925, 'P-07', { flipFacing: true, flipHand: true });
A('S-I8', OT.p90, 5.275, 'P-08', { flipFacing: true });
A('S-I9', OT.p90, 0.7, 'P-13', { flipFacing: true });
A('S-I10', OT.pmaster, 5.275, 'P-16', { flipHand: true });
A('S-I11', OT.p90, 0.675, 'P-20'); // estúdio
// Quarto → banho (suítes 2 e 3: banho pelo quarto; o armário fica no hall do quarto)
A('S-I2a', OT.p80, 1.775, 'P-11', { flipHand: true });
A('S-I2b', OT.p80, 0.625, 'P-12');
// Suíte 4 e máster: quarto → closet → banho
A('S-I6', OT.p80, 0.625, 'P-14');
A('S-I7', OT.p80, 0.625, 'P-15', { flipFacing: true });
A('S-I14', OT.p80, 3.075, 'P-17', { flipFacing: true, flipHand: true });
A('S-I11', OT.p80, 4.2, 'P-18');

// ------------------------------------------------------------------ lajes
const lajes: Command[] = [];
// Laje do pavimento superior pela face externa das paredes; vazio do estar (pé-direito duplo) e furo da escada.
// O furo termina EXATAMENTE na linha do último espelho (y 12,20): a chegada fica rente à borda da laje.
lajes.push({ type: 'addSlab', slab: makeSlab({
  id: 'L-SUP', typeId: 'ls_v_piso_sup', levelId: S,
  boundary: [P(1.4, 4.9), P(18.6, 4.9), P(18.6, 16.4), P(10.8, 16.4), P(10.8, 22.1), P(1.4, 22.1)],
  holes: [rect(10.775, 7.0, 12.0, 12.2)],
}) });
// Loggia da suíte máster: laje em balanço de 3,9 m sobre o terraço gourmet. Topo na cota do pavimento (onde a parede apoia) e face de baixo alinhada à da laje do superior; o deck é camada do tipo.
lajes.push({ type: 'addSlab', slab: makeSlab({ id: 'L-SACADA', typeId: 'ls_v_balanco', levelId: S, boundary: rect(1.4, 22.1, 10.8, 26.0) }) });
// Cobertura geral (+6,35, testeira de 35 cm, beirais de 0,6 a 1,1 m) e cobertura alta da caixa do estar (+7,25).
// O vidro do lanternim (eixo y 16,4 e x 10,7; 12 cm) apoia inteiro na cobertura baixa (que avança até y 16,5) e encosta inteiro na face de
// baixo da cobertura alta (que recua até y 16,3 e x 10,6). A alta fica em nível próprio (+7,25): as duas lajes se sobrepõem em planta
// só na faixa do vidro, em níveis diferentes, e as paredes anexam o topo sem altura digitada.
const LAN_Y1 = 16.5;
const rasgoEscada = rect(10.85, 7.4, 11.95, 11.9);
const rasgoBanho3 = rect(8.8, 10.3, 10.2, 11.7);
lajes.push({ type: 'addSlab', slab: makeSlab({ id: 'L-COB', typeId: 'ls_v_cobertura', levelId: C, boundary: [P(0.6, 3.9), P(19.4, 3.9), P(19.4, LAN_Y1), P(10.8, LAN_Y1), P(10.8, 26.6), P(0.6, 26.6)], holes: [rasgoEscada, rasgoBanho3] }) });
lajes.push({ type: 'addSlab', slab: makeSlab({ id: 'L-COB-ESTAR', typeId: 'ls_v_cobertura', levelId: CE, boundary: rect(10.6, 16.3, 19.6, 23.6) }) });
lajes.push({ type: 'addSlab', slab: makeSlab({ id: 'L-CLAR1', typeId: 'ls_v_claraboia', levelId: C, heightOffset: 0.03, boundary: rasgoEscada }) });
lajes.push({ type: 'addSlab', slab: makeSlab({ id: 'L-CLAR2', typeId: 'ls_v_claraboia', levelId: C, heightOffset: 0.03, boundary: rasgoBanho3 }) });
// Marquise de entrada: face inferior na linha das vergas (2,60), avança 2,9 m sobre a calçada.
// (lançada no nível superior, 35 cm abaixo dele: no térreo o aviso de sobreposição com a rampa ignora a diferença de cota)
// Marquise removida (laje solta na fachada). lajes.push({ type: 'addSlab', slab: makeSlab({ id: 'L-MARQUISE', typeId: 'ls_v_marquise', levelId: S, heightOffset: VERGA + 0.15 - 3.1, boundary: rect(11.0, 2.9, 16.8, 4.9) }) });
// Acesso: rampa de concreto da rua (+0,45) até a casa (0,00), 7,6 %.
lajes.push({ type: 'addSlab', slab: makeSlab({ id: 'L-ACESSO', typeId: 'ls_v_acesso', levelId: T, boundary: rect(1.4, 0.0, 14.2, 5.9), slope: { origin: P(0, 5.9), dir: P(0, -1), percent: 7.6 } }) });

// Pisos do térreo e paisagismo em níveis (deck 0,00; solário −0,45 com dois degraus; jardim −1,05 além do arrimo)
// Piscina de alto padrão (rodada 4: menor): raia de 10,5 × 3,2 m (contorno com a borda) junto ao arrimo, prainha e escada larga
// na ponta oeste, banco submerso no lado sul e spa elevado no canto sudeste transbordando para a raia.
const RAIA = { x0: 7.8, x1: 18.3, y0: 28.0, y1: 31.2, borda: 0.3 };
const SPA = { x0: 16.1, x1: 18.3, y0: 25.8, y1: 28.0, parede: 0.2 };
lajes.push({ type: 'addFloor', floor: makeFloor({ id: 'F-SOCIAL', typeId: 'ft_v_porcelanato', levelId: T, boundary: [P(1.4, 12.2), P(10.7, 12.2), P(10.7, 5.9), P(18.6, 5.9), P(18.6, 22.1), P(1.4, 22.1)] }) });
lajes.push({ type: 'addFloor', floor: makeFloor({ id: 'F-GARAGEM', typeId: 'ft_v_concreto', levelId: T, boundary: rect(1.4, 5.9, 10.7, 12.2) }) });
lajes.push({ type: 'addFloor', floor: makeFloor({ id: 'F-VARANDA', typeId: 'ft_v_pedra', levelId: T, boundary: rect(1.4, 22.1, 10.8, 26.0) }) });
// Deck 0,00 contornando raia e spa (recorte em L)
// Deck 0,00 contornando raia e spa; a oeste da raia fica o gramado (plataforma −0,15) e o solário rebaixado
lajes.push({ type: 'addFloor', floor: makeFloor({ id: 'F-DECK', typeId: 'ft_v_deck', levelId: T, boundary: [P(10.8, 22.1), P(18.6, 22.1), P(18.6, 31.4), P(SPA.x1, 31.4), P(SPA.x1, SPA.y0), P(SPA.x0, SPA.y0), P(SPA.x0, RAIA.y0), P(RAIA.x0, RAIA.y0), P(RAIA.x0, 27.0), P(4.6, 27.0), P(4.6, 26.0), P(10.8, 26.0)] }) });
// Solário rebaixado a −0,45 junto à empena oeste, com dois degraus
lajes.push({ type: 'addFloor', floor: makeFloor({ id: 'F-DEGRAU-1', typeId: 'ft_v_deck', levelId: T, heightOffset: -0.15, boundary: rect(1.4, 26.0, 4.6, 26.35) }) });
lajes.push({ type: 'addFloor', floor: makeFloor({ id: 'F-DEGRAU-2', typeId: 'ft_v_deck', levelId: T, heightOffset: -0.3, boundary: rect(1.4, 26.35, 4.6, 26.7) }) });
lajes.push({ type: 'addFloor', floor: makeFloor({ id: 'F-SOLARIO', typeId: 'ft_v_deck', levelId: T, heightOffset: -0.45, boundary: rect(1.4, 26.7, 4.6, 31.4) }) });

// ------------------------------------------------------------------ escada (reta, 18 espelhos de 17,2 cm, pisos de 29 cm, 1,15 m)
// O último espelho (linha 18) coincide com a borda do furo da laje (y 12,20): chegada rente ao piso do superior.
const ESC = { x0: 10.8, x1: 11.95, piso: 0.29, n: 18, chegada: 12.2 };
const yR = (i: number): number => ESC.chegada - (ESC.n - 1 - i) * ESC.piso;
const escada: Command = {
  type: 'addStair',
  stair: makeStair({
    id: 'ESC-01', typeId: 'stt_monolitica', levelId: T, topLevelId: S, openingMode: 'none', openingMargin: 0, mark: 'ESC-01',
    components: [{
      id: 'ESC-01-l1', kind: 'run',
      boundaryLeft: [{ a: P(ESC.x0, yR(0)), b: P(ESC.x0, yR(ESC.n - 1)), sag: 0 }],
      boundaryRight: [{ a: P(ESC.x1, yR(0)), b: P(ESC.x1, yR(ESC.n - 1)), sag: 0 }],
      risers: Array.from({ length: ESC.n }, (_, i) => ({ a: P(ESC.x0, yR(i)), b: P(ESC.x1, yR(i)), sag: 0 })),
      path: [], generatedBy: 'straight',
    }],
  }),
};

// ------------------------------------------------------------------ guarda-corpos (vidro sem corrimão aparente)
// Guarda-corpos de vidro SEM corrimão do catálogo: perfil U embutido no piso (sacada, varanda, vazio) e pinças na escada.
const gcs: Command[] = [];
function GC(id: string, nivel: string, typeId: string, pts: Array<[number, number]>, uso: 'varanda' | 'borda-laje' | 'mezanino' | 'livre', cotaBase = 0): void {
  gcs.push({ type: 'addGuardaCorpo', guardaCorpo: makeGuardaCorpo({ id, levelId: nivel, typeId, cotaBase, hospedeiro: { tipo: 'manual', uso, caminho: pts.map(([x, y]) => ({ x, y, dz: 0 })), fechado: false, ladoDeslocamento: 'centro' } }) } as unknown as Command);
}
GC('GC-SACADA', S, 'gct_vidro_perfil_u', [[1.6, 25.95], [10.75, 25.95], [10.75, 22.1]] /* encosta na face da fachada */, 'varanda');
GC('GC-VARANDA', S, 'gct_vidro_perfil_u', [[1.6, 4.95], [12.0, 4.95]], 'varanda');
GC('GC-VAZIO', S, 'gct_vidro_perfil_u', [[10.775, 16.385], [18.4, 16.385]], 'mezanino'); // sobre a borda da laje (16,40), de face a face das paredes (S-I13 a oeste, S-L1 a leste)
// Guarda-corpo da escada (lado aberto para o hall)
// Tipo próprio: vidro com pinças e corrimão de cumaru 6 × 4 cm em cima (mesma madeira da fachada), pontas estendidas 30 cm.
{
  const base = tiposGuardaCorpo('pt').find((t) => t.id === 'gct_vidro_pincas')!;
  const t = definirCorrimaoDoVidro(base, 'tubular');
  t.corrimaos[0] = { ...t.corrimaos[0]!, nome: 'Corrimão de cumaru', perfil: { forma: 'retangular', largura: 0.06, altura: 0.04 }, materialId: 'mat_cumaru' };
  exec({ type: 'upsertTipoGuardaCorpo', tipo: { ...t, id: 'gct_v_escada_cumaru', name: 'Vidro com pinças e corrimão de cumaru', code: 'GC-EC', description: 'Vidro laminado 10 mm em pinças, corrimão de cumaru 6 × 4 cm.' } } as unknown as Command, 'tipo guarda-corpo da escada');
}
gcs.push({ type: 'addGuardaCorpo', guardaCorpo: makeGuardaCorpo({ id: 'GC-ESCADA', levelId: T, typeId: 'gct_v_escada_cumaru', hospedeiro: { tipo: 'escada', escadaId: 'ESC-01', lados: { esquerdo: { lance: false, patamar: false }, direito: { lance: true, patamar: false } }, posicaoBase: 'degrau' } }) } as unknown as Command);

// ------------------------------------------------------------------ piscina de alto padrão + spa (elementos piscina do programa)
const tiposPiscina = store.project.poolTypes as any;
// Pastilha de vidro verde-água OPACA (revestimento cerâmico, não vidro): fundo, paredes, degraus e banco da piscina e do spa.
exec({ type: 'upsertMaterial', material: {
  id: 'mat_v_pastilha_verde', name: 'Pastilha verde-água (revestimento opaco)', color: '#4fb0a5', hatch: 'none', gloss: 0.82, opacity: 1, cost: 380, unit: 'm2', category: 'ceramic',
  aparencia: { cor: '#4fb0a5', rugosidade: 0.18, metal: 0, opacidade: 1, relevoTipo: 'normal', relevoMapa: 'basica:Tiles093', rugosidadeMapa: 'basica:Tiles093' },
} } as unknown as Command, 'pastilha verde-água');
exec({ type: 'upsertPoolType', poolType: { ...tiposPiscina.pool_prainha, id: 'pool_v_raia', name: 'Raia 10,5 × 3,2 com prainha — pastilha verde-água, borda de pedra clara', code: 'PIS-RA', edgeMaterialId: 'mat_quartzo_branco', edgeWidth: RAIA.borda, floorMaterialId: 'mat_v_pastilha_verde', wallMaterialId: 'mat_v_pastilha_verde', depth: 1.4, waterDrop: 0.06 } } as unknown as Command, 'tipo raia');
exec({ type: 'upsertPoolType', poolType: { ...tiposPiscina.pool_spa, id: 'pool_v_spa', name: 'Spa elevado — pastilha verde-água, borda de pedra clara', code: 'PIS-SP', edgeMaterialId: 'mat_quartzo_branco', edgeWidth: SPA.parede, floorMaterialId: 'mat_v_pastilha_verde', wallMaterialId: 'mat_v_pastilha_verde', depth: 0.8, waterDrop: 0.07 } } as unknown as Command, 'tipo spa');
const piscinas: Command[] = [
  { type: 'addPool', pool: makePool({ id: 'PIS-01', levelId: T, typeId: 'pool_v_raia', shape: 'rect', mark: 'PIS-01',
    params: { width: RAIA.x1 - RAIA.x0, length: RAIA.y1 - RAIA.y0, center: P((RAIA.x0 + RAIA.x1) / 2, (RAIA.y0 + RAIA.y1) / 2), rotation: 0 },
    infiniteSides: ['far'], trough: { width: 0.3, drop: 0.3 },
    internals: [
      { id: 'prainha', kind: 'beach', width: 2.6, length: 2.4, depth: 0.25, side: 'left', offset: 0 },
      { id: 'escada', kind: 'steps', width: 1.8, length: 0.3, depth: 0.29, steps: 4, side: 'near', offset: -2.6 },
      { id: 'banco', kind: 'bench', width: 3.0, length: 0.45, depth: 0.45, side: 'near', offset: 0.4 },
    ] }) } as unknown as Command,
  { type: 'addPool', pool: makePool({ id: 'PIS-02', levelId: T, typeId: 'pool_v_spa', shape: 'rect', mark: 'SPA-01',
    params: { width: SPA.x1 - SPA.x0, length: SPA.y1 - SPA.y0, center: P((SPA.x0 + SPA.x1) / 2, (SPA.y0 + SPA.y1) / 2), rotation: 0 },
    spaLink: { hostId: 'PIS-01', side: 'near', offset: ((SPA.x0 + SPA.x1) - (RAIA.x0 + RAIA.x1)) / 2, raise: 0.3, overflow: true },
    internals: [{ id: 'banco-spa', kind: 'bench', width: 1.6, length: 0.45, depth: 0.4, side: 'near' }] }) } as unknown as Command,
];

// ------------------------------------------------------------------ terreno (declive de 1,8 m da rua para o fundo) e plataforma da casa
for (const id of ['mat_grama', 'mat_terra', 'mat_brita']) exec({ type: 'upsertMaterial', material: materialDoCatalogoUnico(id, 'pt')! } as Command, id);
const TIPO_TERRENO_VITRINE = {
  id: 'tntype_vitrine', name: 'Terreno natural — grama sobre terra', superficieMaterialId: 'mat_grama', soloMaterialId: 'mat_terra',
  intervaloCurvas: 0.5, mestraCada: 2, curvaCor: '#8a6a3a', curvaPeso: 1, mestraPeso: 1.6, rotularCurvas: false, rotularCada: 1,
};
const terreno: Command[] = [
  { type: 'upsertTerrainType', tipo: TIPO_TERRENO_VITRINE } as unknown as Command,
  { type: 'addLot', lot: makeLot({ id: 'LOTE-01', levelId: T, name: 'Lote 20 × 40', contorno: rect(0, 0, 20, 40), lados: [{ papel: 'frente', recuo: 5 }, { papel: 'lateral', recuo: 1.5 }, { papel: 'fundo', recuo: 3 }, { papel: 'lateral', recuo: 1.5 }] }) } as unknown as Command,
  { type: 'addTerrain', terrain: makeTerrain({ id: 'TER-01', levelId: T, name: 'Terreno natural', tipoId: 'tntype_vitrine', pontos: [-2, -2, 0.45, 22, -2, 0.45, 22, 42, -1.4, -2, 42, -1.4, 10, 20, -0.5], intervaloCurvas: 0.5, mestraCada: 2, espessuraBase: 0.6, materialId: 'mat_grama' }) } as unknown as Command,
  { type: 'addTerrainRegion', regiao: makeTerrainRegion({ id: 'TER-PLAT', levelId: T, terrenoId: 'TER-01', name: 'Plataforma da casa', papel: 'plataforma', materialId: 'mat_grama', contorno: rect(0.5, 5.6, 19.5, 31.8), cota: -0.15, taludeCorte: 1, taludeAterro: 2 }) } as unknown as Command,
  // Recuo frontal: plano inclinado que acompanha a rampa (sobe 7,6 % até a rua), para o acesso não afundar no terreno
  { type: 'addTerrainRegion', regiao: makeTerrainRegion({ id: 'TER-FRENTE', levelId: T, terrenoId: 'TER-01', name: 'Recuo frontal', papel: 'plataforma', materialId: 'mat_grama', contorno: rect(0.5, 0.0, 19.5, 5.55), cota: 0.19, inclinacao: 0.076, direcao: -Math.PI / 2, taludeCorte: 1, taludeAterro: 2 }) } as unknown as Command,
  { type: 'addTerrainRegion', regiao: makeTerrainRegion({ id: 'TER-BRITA-O', levelId: T, terrenoId: 'TER-01', name: 'Corredor lateral oeste (brita)', papel: 'subdivisao', materialId: 'mat_brita', contorno: rect(0.05, 6.0, 1.35, 22.0) }) } as unknown as Command,
  { type: 'addTerrainRegion', regiao: makeTerrainRegion({ id: 'TER-BRITA-L', levelId: T, terrenoId: 'TER-01', name: 'Corredor lateral leste (brita)', papel: 'subdivisao', materialId: 'mat_brita', contorno: rect(18.65, 6.0, 19.95, 22.0) }) } as unknown as Command,
  { type: 'addTerrainRegion', regiao: makeTerrainRegion({ id: 'TER-JARDIM', levelId: T, terrenoId: 'TER-01', name: 'Jardim inferior', papel: 'plataforma', materialId: 'mat_grama', contorno: rect(0.5, 34.0, 19.5, 39.5), cota: -1.1, inclinacao: 0.01, direcao: Math.PI / 2, taludeCorte: 1, taludeAterro: 2 }) } as unknown as Command,
];

// ------------------------------------------------------------------ ambientes e linhas de separação
const ambientes: Command[] = [];
let nR = 0;
function R(nivel: string, nome: string, x: number, y: number, pe: number): void {
  nR++;
  ambientes.push({ type: 'addRoom', room: makeRoom({ id: `AMB-${nR}`, levelId: nivel, name: nome, number: `${nivel === T ? 0 : 1}${String(nR).padStart(2, '0')}`, point: P(x, y), ceilingHeight: pe }) });
}
R(T, 'Garagem', 6.0, 9.0, 2.9);
R(T, 'Hall de entrada', 13.1, 8.0, 2.9);
R(T, 'Escritório', 16.4, 8.0, 2.9);
R(T, 'Antecâmara', 15.15, 11.1, 2.9);
R(T, 'Lavabo', 17.25, 11.1, 2.9);
R(T, 'Lavanderia', 3.1, 14.7, 2.9);
R(T, 'Jantar', 7.7, 14.7, 2.9);
R(T, 'Cozinha gourmet', 6.0, 19.6, 2.9);
R(T, 'Estar (pé-direito duplo)', 14.6, 18.0, 6.9);
R(S, 'Suíte 2', 3.8, 8.2, 2.85);
R(S, 'Banho suíte 2', 2.7, 11.4, 2.85);
R(S, 'Suíte 3', 8.4, 8.2, 2.85);
R(S, 'Banho suíte 3', 9.5, 11.4, 2.85);
R(S, 'Suíte 4', 15.3, 7.0, 2.85);
R(S, 'Circulação da suíte 4', 12.8, 10.6, 2.85);
R(S, 'Closet suíte 4', 14.6, 10.6, 2.85);
R(S, 'Banho suíte 4', 17.15, 10.6, 2.85);
R(S, 'Sala íntima', 16.0, 14.0, 2.85);
R(S, 'Circulação íntima', 8.0, 13.5, 2.85);
R(S, 'Estúdio (escritório)', 3.1, 14.6, 2.85);
R(S, 'Suíte máster', 7.7, 19.8, 2.85);
R(S, 'Circulação da suíte máster', 9.55, 15.9, 2.85);
R(S, 'Closet máster', 6.55, 15.8, 2.85);
R(S, 'Banho máster', 3.1, 19.2, 2.85);
const separadores: Array<[string, [number, number], [number, number]]> = [
  [T, [4.7, 17.2], [10.7, 17.2]],
  [T, [10.7, 12.2], [10.7, 22.0]],
  [T, [10.7, 12.2], [14.3, 12.2]],
  [S, [10.7, 16.4], [18.5, 16.4]],
  [S, [12.1, 9.0], [13.5, 9.0]], // hall de entrada da suíte 4 | quarto
  [S, [8.4, 17.6], [10.7, 17.6]], // hall de entrada da suíte máster | quarto
  [S, [13.5, 12.2], [13.5, 16.4]], // circulação íntima continua até a porta da suíte 4; sala íntima a leste
];
const seps: Command[] = separadores.map(([nivel, a, b], i) => ({ type: 'addRoomSeparator', levelId: nivel, separator: { id: `SEP-${i + 1}`, a: P(...a), b: P(...b) } }) as unknown as Command);

// ------------------------------------------------------------------ forros de gesso (onde há forro; o estar duplo mostra a laje)
const forros: Command[] = [{ type: 'upsertCeilingType', ceilingType: { ...store.project.ceilingTypes.ct_gesso!, id: 'ct_v_gesso', name: 'Forro de gesso com estrutura 100 mm', layers: store.project.ceilingTypes.ct_gesso!.layers.map((l, i, t) => ({ ...l, thickness: i === 0 ? 0.1 - t.slice(1).reduce((q, r) => q + r.thickness, 0) : l.thickness })) } } as Command];
// Ids fixos, iguais aos do arquivo publicado (FO-3..FO-5 sumiram ao unir os forros do térreo social).
function F(id: string, nivel: string, r: V[], h: number): void {
  forros.push({ type: 'addCeiling', ceiling: makeCeiling({ id, typeId: 'ct_v_gesso', levelId: nivel, boundary: r, heightOffset: h + 0.1 }) /* topo = face de baixo + 100 mm */ } as Command);
}
// Placa + estrutura metálica (100 mm): face de baixo a 2,80 m e topo encostado na laje (2,90 m), sem fresta nas bordas
// voltadas para o vazio; os spots ficam embutidos na espessura. Nas bordas do vazio o forro recua 10 cm da laje.
const FORRO = 2.8;
// Térreo social integrado (hall, jantar, cozinha e estar íntimo, sem parede entre eles): um forro único, sem fresta
F('FO-1', T, [P(1.6, 17.275), P(4.775, 17.275), P(4.775, 12.275), P(10.7, 12.275), P(10.7, 12.2), P(12.1, 12.2), P(12.1, 6.9), P(10.8, 6.9), P(10.8, 6.1), P(14.225, 6.1), P(14.225, 12.2), P(18.4, 12.2), P(18.4, 16.3), P(10.7, 16.3), P(10.7, 21.9), P(1.6, 21.9)], FORRO); // sem cobrir a escada
F('FO-2', T, rect(14.375, 6.1, 18.4, 9.925), FORRO); // escritório
F('FO-6', S, rect(4.775, 17.675, 10.625, 21.925), FORRO); // suíte máster
F('FO-7', S, rect(4.775, 14.225, 8.325, 17.525), FORRO); // closet máster
F('FO-8', S, rect(1.575, 12.875, 4.625, 16.325), FORRO); // estúdio
F('FO-9', S, rect(1.575, 6.475, 6.025, 9.925), FORRO); // suíte 2
F('FO-10', S, rect(6.175, 6.475, 10.625, 9.925), FORRO); // suíte 3
F('FO-11', S, rect(12.175, 5.075, 18.425, 8.925), FORRO); // suíte 4
F('FO-12', S, rect(13.575, 12.275, 18.425, 16.3), FORRO); // sala íntima

// ------------------------------------------------------------------ móveis da biblioteca
const familias = new Map([...BIBLIOTECA_BASE, ...BIBLIOTECA_MEP].map((f) => [f.id, f]));
const usadas = new Set<string>();
const moveis: Command[] = [];
let nM = 0;
type Frente = 'N' | 'S' | 'L' | 'O';
const ROT: Record<Frente, number> = { S: 0, N: Math.PI, L: Math.PI / 2, O: -Math.PI / 2 };
/** Peça com centro (cx, cy), frente voltada para `frente`; L e P em metros (largura e profundidade da família). */
function M(nivel: string, familyId: string, cx: number, cy: number, frente: Frente, L: number, Pm: number, values: Record<string, number | string | boolean> = {}, z = 0, extra: Record<string, unknown> = {}): void {
  if (!familias.has(familyId)) { falhas.push(`família ${familyId} não existe na biblioteca`); return; }
  usadas.add(familyId);
  const th = ROT[frente];
  const c = Math.cos(th), s = Math.sin(th);
  // origem local (0,0) = centro − R·(L/2, P/2)
  const x = cx - (c * L / 2 - s * Pm / 2);
  const y = cy - (s * L / 2 + c * Pm / 2);
  moveis.push({ type: 'addComponent', component: { id: `MV-${++nM}`, kind: 'component', familyId, typeId: null, levelId: nivel, x, y, z, rotation: th, mirrored: false, values: { L: Math.round(L * 1000), P: Math.round(Pm * 1000), ...values }, mark: '', ...extra } } as unknown as Command);
}
// Rodada 4: mobiliário completo por cômodo (frente = lado para onde a peça "olha"; costas na parede).
// Rodada 5: só peças reais da biblioteca (banheira, ducha, box, churrasqueira, adega, cabideiro, gaveteiro, sapateira, espreguiçadeira).
// --- Térreo
// Hall: aparador na parede do escritório
M(T, 'fam_aparador', 14.015, 7.6, 'O', 1.6, 0.42);
// Escritório
M(T, 'fam_mesa_escritorio_l', 17.4, 7.3, 'O', 1.6, 1.4);
M(T, 'fam_cadeira_bracos', 16.3, 7.3, 'L', 0.58, 0.54);
M(T, 'fam_estante', 14.525, 7.4, 'L', 1.6, 0.3);
M(T, 'fam_poltrona', 16.1, 9.45, 'S', 0.8, 0.85);
// Antecâmara e lavabo (louças fora do eixo da porta)
M(T, 'fam_aparador', 15.75, 11.7, 'O', 0.8, 0.35);
M(T, 'fam_bancada_cuba', 17.6, 10.325, 'N', 1.0, 0.5);
M(T, 'fam_espelho_moldura', 17.6, 10.095, 'N', 0.6, 0.04, {}, 1.0);
M(T, 'fam_vaso_sanitario', 18.0, 11.785, 'S', 0.37, 0.68);
// Lavanderia: tanque, máquina, armário
M(T, 'fam_base_pia', 1.9, 14.6, 'L', 1.2, 0.6);
M(T, 'fam_maquina_lavar', 2.0, 16.8, 'S', 0.6, 0.6);
M(T, 'fam_armario_lavanderia', 2.9, 16.925, 'S', 1.0, 0.4);
// Estar: zona de TV sob a sala íntima e estar de pé-direito duplo voltado para a piscina
M(T, 'fam_painel_ripado_rack', 16.4, 12.465, 'N', 3.2, 0.38);
M(T, 'fam_sofa', 16.4, 15.0, 'S', 2.8, 0.95);
M(T, 'fam_mesa_centro', 16.4, 13.95, 'S', 1.2, 0.6);
M(T, 'fam_sofa_l', 13.4, 19.2, 'L', 2.8, 1.7);
M(T, 'fam_poltrona', 17.3, 18.4, 'O', 0.85, 0.85);
M(T, 'fam_poltrona', 17.3, 19.8, 'O', 0.85, 0.85);
M(T, 'fam_mesa_centro', 15.4, 19.1, 'S', 1.2, 0.7);
// Jantar (8 lugares), pendentes e aparador
M(T, 'fam_mesa_jantar', 7.7, 14.9, 'S', 2.4, 1.0);
for (const dx of [-0.8, 0, 0.8]) {
  M(T, 'fam_cadeira', 7.7 + dx, 14.9 - 0.8, 'N', 0.48, 0.5);
  M(T, 'fam_cadeira', 7.7 + dx, 14.9 + 0.8, 'S', 0.48, 0.5);
  M(T, 'fam_luz_pendente', 7.7 + dx, 14.9, 'S', 0.3, 0.3, { A: 1250 }, 1.65);
}
M(T, 'fam_cadeira', 7.7 - 1.5, 14.9, 'L', 0.48, 0.5);
M(T, 'fam_cadeira', 7.7 + 1.5, 14.9, 'O', 0.48, 0.5);
M(T, 'fam_aparador', 7.7, 12.485, 'N', 2.0, 0.42);
// Cozinha gourmet: torres na parede da lavanderia, pia e gavetas sob a janela oeste, ilha com cooktop
M(T, 'fam_geladeira', 2.0, 17.65, 'N', 0.8, 0.7);
M(T, 'fam_torre_forno', 2.7, 17.6, 'N', 0.6, 0.6);
M(T, 'fam_paneleiro', 3.3, 17.6, 'N', 0.6, 0.6);
M(T, 'fam_base_pia', 1.9, 19.4, 'L', 1.2, 0.6);
M(T, 'fam_base_gavetas', 1.9, 20.6, 'L', 1.2, 0.6);
M(T, 'fam_ilha_gourmet', 6.4, 19.3, 'S', 3.0, 1.1);
for (const dx of [-0.9, 0, 0.9]) {
  M(T, 'fam_banqueta', 6.4 + dx, 20.25, 'S', 0.4, 0.4);
  M(T, 'fam_luz_pendente', 6.4 + dx, 19.3, 'S', 0.3, 0.3, { A: 1150 }, 1.75);
}
// Varanda gourmet: bancada ENCOSTADA na empena de pedra da casa (pia, adega/frigobar, churrasqueira); mesa entre a bancada e a piscina
M(T, 'fam_base_pia', 1.9, 22.8, 'L', 1.2, 0.6);
M(T, 'fam_adega_sob_bancada', 1.875, 23.75, 'L', 0.6, 0.55);
M(T, 'fam_churrasqueira_bancada', 1.92, 24.75, 'L', 1.2, 0.6, { restricaoTopo: 'ateCobertura', acimaCobertura: 600 }, 0, { topLevelId: C, topOffset: 0.6 }); // a chaminé atravessa a loggia e sai acima da cobertura
M(T, 'fam_mesa_jantar', 6.3, 24.2, 'S', 2.2, 0.9, { tipoTampo: 'madeira' });
for (const dx of [-0.75, 0, 0.75]) {
  M(T, 'fam_cadeira', 6.3 + dx, 24.2 - 0.75, 'N', 0.48, 0.5);
  M(T, 'fam_cadeira', 6.3 + dx, 24.2 + 0.75, 'S', 0.48, 0.5);
}
// --- Superior
// Suíte 2: cama centrada na parede oeste, criados, painel de TV em frente, escrivaninha junto à varanda; closet e banho
M(S, 'fam_cama', 2.6, 8.2, 'L', 1.6, 2.0);
M(S, 'fam_criado_mudo', 1.8, 7.15, 'L', 0.5, 0.4);
M(S, 'fam_criado_mudo', 1.8, 9.25, 'L', 0.5, 0.4);
M(S, 'fam_painel_tv', 5.875, 8.2, 'O', 1.8, 0.3, {}, 0.4);
M(S, 'fam_escrivaninha', 5.3, 6.75, 'N', 1.0, 0.5);
M(S, 'fam_cadeira', 5.3, 7.25, 'S', 0.45, 0.46);
M(S, 'fam_roupeiro_correr', 4.3, 11.4, 'L', 2.4, 0.65); // armário no hall do quarto
M(S, 'fam_box_reto', 2.5, 11.5, 'L', 2.65, 0.04); // box: ducha a oeste (x 1,6–2,5)
M(S, 'fam_ducha_teto', 1.8, 11.4, 'L', 0.25, 0.4);
M(S, 'fam_vaso_sanitario', 3.485, 12.385, 'S', 0.37, 0.68);
M(S, 'fam_bancada_cuba', 3.575, 11.5, 'O', 0.9, 0.5);
// Suíte 3 (espelhada)
M(S, 'fam_cama', 9.625, 8.2, 'O', 1.6, 2.0);
M(S, 'fam_criado_mudo', 10.425, 7.15, 'O', 0.5, 0.4);
M(S, 'fam_criado_mudo', 10.425, 9.25, 'O', 0.5, 0.4);
M(S, 'fam_painel_tv', 6.325, 8.2, 'L', 1.8, 0.3, {}, 0.4);
M(S, 'fam_escrivaninha', 6.9, 6.75, 'N', 1.0, 0.5);
M(S, 'fam_cadeira', 6.9, 7.25, 'S', 0.45, 0.46);
M(S, 'fam_roupeiro_correr', 7.9, 11.4, 'O', 2.4, 0.65);
M(S, 'fam_box_reto', 9.7, 11.5, 'O', 2.65, 0.04); // box: ducha a leste (x 9,7–10,6)
M(S, 'fam_ducha_teto', 10.425, 11.4, 'O', 0.25, 0.4);
M(S, 'fam_vaso_sanitario', 8.715, 12.385, 'S', 0.37, 0.68);
M(S, 'fam_bancada_cuba', 8.625, 11.5, 'L', 0.9, 0.5);
// Suíte 4: cama na parede leste (fora do eixo da porta), TV na parede oeste, escrivaninha, poltrona; closet e banho
M(S, 'fam_cama', 17.4, 7.0, 'O', 1.6, 2.0);
M(S, 'fam_criado_mudo', 18.2, 5.9, 'O', 0.5, 0.4);
M(S, 'fam_criado_mudo', 18.2, 8.1, 'O', 0.5, 0.4);
M(S, 'fam_painel_tv', 12.35, 7.0, 'L', 1.8, 0.3, {}, 0.4);
M(S, 'fam_escrivaninha', 15.0, 8.675, 'S', 1.0, 0.5);
M(S, 'fam_cadeira', 15.0, 8.15, 'N', 0.45, 0.46);
M(S, 'fam_poltrona', 13.7, 5.55, 'N', 0.8, 0.85);
M(S, 'fam_roupeiro_correr', 14.65, 11.8, 'S', 2.0, 0.65);
M(S, 'fam_closet_gaveteiro', 15.475, 10.6, 'O', 0.6, 0.5);
M(S, 'fam_closet_sapateira', 15.555, 11.18, 'O', 0.55, 0.34);
M(S, 'fam_bancada_cuba', 17.9, 9.325, 'N', 1.0, 0.5);
M(S, 'fam_vaso_sanitario', 18.085, 10.6, 'O', 0.37, 0.68);
M(S, 'fam_box_reto', 17.1, 11.2, 'S', 2.55, 0.04);
M(S, 'fam_ducha_teto', 17.1, 11.925, 'S', 0.25, 0.4);
// Sala íntima
M(S, 'fam_painel_ripado_rack', 16.0, 12.465, 'N', 2.6, 0.38);
M(S, 'fam_sofa', 16.0, 15.2, 'S', 2.4, 0.9);
M(S, 'fam_mesa_centro', 16.0, 13.95, 'S', 1.0, 0.5);
M(S, 'fam_poltrona', 17.9, 14.4, 'O', 0.8, 0.85);
// Estúdio
M(S, 'fam_mesa_escritorio', 1.95, 14.6, 'L', 1.4, 0.7);
M(S, 'fam_cadeira_bracos', 2.6, 14.6, 'O', 0.58, 0.54);
M(S, 'fam_estante', 2.6, 13.025, 'N', 1.6, 0.3);
M(S, 'fam_poltrona', 3.9, 15.85, 'O', 0.8, 0.85);
// Closet máster: armário com cabideiro e prateleiras, gaveteiro em ilha, estante de sapatos
M(S, 'fam_closet_cabideiro', 5.35, 14.5, 'N', 1.0, 0.55);
M(S, 'fam_closet_cabideiro', 6.35, 14.5, 'N', 1.0, 0.55);
M(S, 'fam_closet_gaveteiro', 7.15, 14.475, 'N', 0.6, 0.5);
M(S, 'fam_closet_sapateira', 7.85, 14.395, 'N', 0.8, 0.34);
M(S, 'fam_comoda', 6.4, 16.0, 'S', 1.2, 0.5);
M(S, 'fam_closet_cabideiro', 8.05, 16.0, 'O', 1.0, 0.55);
// Banho máster: ducha de canto, banheira (bloco provisório), vaso, bancada dupla
M(S, 'fam_box_vidro', 2.05, 16.925, 'N', 0.9, 0.9);
M(S, 'fam_ducha_teto', 1.8, 16.925, 'L', 0.25, 0.4);
M(S, 'fam_banheira_apoio', 2.1, 19.15, 'S', 0.75, 1.7);
M(S, 'fam_vaso_sanitario', 4.285, 18.6, 'O', 0.37, 0.68);
M(S, 'fam_bancada_cuba', 3.1, 21.625, 'S', 1.8, 0.55);
// Suíte máster: cama voltada para a vista, criados, TV em frente, poltrona, escrivaninha no hall do quarto
M(S, 'fam_cama', 5.825, 19.7, 'L', 1.93, 2.1);
M(S, 'fam_criado_mudo', 5.0, 18.2, 'L', 0.55, 0.45);
M(S, 'fam_criado_mudo', 5.0, 21.2, 'L', 0.55, 0.45);
M(S, 'fam_painel_tv', 10.475, 19.7, 'O', 1.8, 0.3, {}, 0.4);
M(S, 'fam_poltrona', 10.1, 18.3, 'O', 0.8, 0.85);
M(S, 'fam_mesa_lateral', 10.2, 21.2, 'S', 0.45, 0.45);
M(S, 'fam_escrivaninha', 8.725, 15.6, 'L', 1.2, 0.5);
M(S, 'fam_cadeira', 9.25, 15.6, 'O', 0.45, 0.46);
// Prainha e solário: espreguiçadeiras (na prainha, sobre o piso raso a −0,31)
M(T, 'fam_espreguicadeira_prainha', 9.3, 28.95, 'L', 0.65, 1.8, {}, -0.31);
M(T, 'fam_espreguicadeira_prainha', 9.3, 30.05, 'L', 0.65, 1.8, {}, -0.31);
M(T, 'fam_espreguicadeira', 2.3, 29.2, 'N', 0.7, 1.95, {}, -0.45);
M(T, 'fam_espreguicadeira', 3.5, 29.2, 'N', 0.7, 1.95, {}, -0.45);
// Loggia
M(S, 'fam_poltrona', 3.0, 24.6, 'N', 0.8, 0.85);
M(S, 'fam_poltrona', 4.2, 24.6, 'N', 0.8, 0.85);
M(S, 'fam_mesa_lateral', 3.6, 25.3, 'S', 0.45, 0.45);

// ------------------------------------------------------------------ luminárias (posição = centro da peça; z = face de baixo sobre o nível)
const spots = (nivel: string, pts: Array<[number, number]>): void => { for (const [x, y] of pts) M(nivel, 'fam_luz_spot_embutir', x, y, 'S', 0.09, 0.09, {}, FORRO - 0.005); };
const plafons = (nivel: string, pts: Array<[number, number]>, teto = 2.9): void => { for (const [x, y] of pts) M(nivel, 'fam_luz_plafon', x, y, 'S', 0.4, 0.4, {}, teto - 0.08); };
spots(T, [[13.1, 7.0], [13.1, 9.0], [13.1, 11.0]]); // hall
spots(T, [[15.4, 7.0], [17.4, 7.0], [15.4, 9.0], [17.4, 9.0]]); // escritório
spots(T, [[5.6, 13.3], [9.8, 13.3], [5.6, 16.4], [9.8, 16.4]]); // jantar (os pendentes iluminam a mesa)
spots(T, [[2.8, 18.5], [2.8, 20.6], [9.6, 18.5], [9.6, 20.6]]); // cozinha
spots(T, [[12.0, 13.4], [12.0, 15.4], [14.4, 13.4], [14.4, 15.4], [17.4, 13.4], [17.4, 15.4]]); // estar íntimo
plafons(T, [[15.15, 11.1], [17.0, 11.1]]); // antecâmara e lavabo
for (const [x, y] of [[4.2, 9.0], [7.9, 9.0], [3.1, 14.7]] as Array<[number, number]>) M(T, 'fam_luz_painel_led', x, y, 'S', 0.6, 0.6, {}, 2.87); // garagem e lavanderia
// Estar de pé-direito duplo: três pendentes em alturas diferentes presos à laje (6,90) e luminária de piso junto ao sofá
for (const [x, y, a] of [[14.2, 18.6, 1.6], [15.0, 19.5, 2.0], [15.8, 18.7, 1.8]] as Array<[number, number, number]>) M(T, 'fam_luz_pendente', x, y, 'S', 0.3, 0.3, { A: a * 1000 }, 6.9 - a);
M(T, 'fam_luz_piso', 12.2, 21.2, 'S', 0.35, 0.35);
// Escada: arandelas na parede oeste, acompanhando a subida
M(T, 'fam_luz_arandela', 10.735, 8.4, 'L', 0.12, 0.08, {}, 2.5);
M(T, 'fam_luz_arandela', 10.735, 10.8, 'L', 0.12, 0.08, {}, 4.2);
spots(S, [[2.6, 7.3], [2.6, 9.1], [4.9, 7.3], [4.9, 9.1]]); // suíte 2
spots(S, [[7.3, 7.3], [7.3, 9.1], [9.6, 7.3], [9.6, 9.1]]); // suíte 3
spots(S, [[13.6, 6.0], [13.6, 8.0], [16.4, 6.0], [16.4, 8.0]]); // suíte 4
spots(S, [[6.0, 18.8], [6.0, 20.8], [9.2, 18.8], [9.2, 20.8]]); // suíte máster
spots(S, [[5.8, 15.3], [7.3, 15.3], [6.5, 16.9]]); // closet máster
spots(S, [[2.4, 14.6], [3.9, 14.6]]); // estúdio
spots(S, [[14.6, 13.4], [17.4, 13.4], [14.6, 15.4], [17.4, 15.4]]); // sala íntima
plafons(S, [[2.9, 11.0], [8.4, 12.2], [17.1, 10.4], [3.1, 19.2], [14.6, 10.6]]); // banhos e closet da suíte 4
plafons(S, [[6.2, 13.5], [9.5, 13.5], [12.8, 10.6], [9.55, 16.0]]); // circulações e mezanino
plafons(T, [[3.6, 24.1], [6.3, 24.1], [9.0, 24.1]], TETO_VARANDA); // varanda gourmet
plafons(S, [[3.6, 24.1], [8.2, 24.1]]); // loggia da suíte máster
// (sem marquise: sem plafon externo na entrada)

// ------------------------------------------------------------------ aplica (ordem: paredes, lajes, aberturas, resto)
for (const c of paredes) exec(c, (c as any).wall.id);
for (const c of lajes) exec(c, (c as any).slab?.id ?? (c as any).floor?.id);
for (const c of aberturas) exec(c, `${(c as any).opening.id} em ${(c as any).opening.hostId}`);
exec(escada, 'escada');
for (const c of gcs) exec(c, (c as any).guardaCorpo.id);
for (const c of piscinas) exec(c, (c as any).pool.id);
for (const c of terreno) exec(c, 'terreno');
// Plataforma "Por elemento" sobre a piscina (a mesma função da ferramenta): o terreno se ajusta à caixa e à calha
{
  const el = elementoDeContornoSobPonto(store.project, T, P((RAIA.x0 + RAIA.x1) / 2, (RAIA.y0 + RAIA.y1) / 2), 0.02);
  if (!el) falhas.push('Plataforma por elemento: piscina não encontrada');
  else exec({ type: 'addTerrainRegion', regiao: makeTerrainRegion({ id: 'TER-PISCINA', levelId: T, terrenoId: 'TER-01', name: 'Plataforma da piscina (por elemento)', papel: 'plataforma', materialId: 'mat_terra', contorno: el.contorno, cota: el.faceInferior, taludeCorte: 0, taludeAterro: 0 }) } as unknown as Command, 'plataforma da piscina');
  // Solário rebaixado e seus degraus: plataforma "Por elemento" (o terreno desce até a face inferior de cada piso)
  for (const [id, pt] of [['TER-SOLARIO', P(3.0, 29.0)], ['TER-DEGRAU-2', P(3.0, 26.52)], ['TER-DEGRAU-1', P(3.0, 26.17)]] as Array<[string, V]>) {
    const e = elementoDeContornoSobPonto(store.project, T, pt, 0.02);
    if (!e) { falhas.push(`Plataforma por elemento: ${id} sem piso`); continue; }
    exec({ type: 'addTerrainRegion', regiao: makeTerrainRegion({ id, levelId: T, terrenoId: 'TER-01', name: `Plataforma do ${id === 'TER-SOLARIO' ? 'solário' : 'degrau'} (por elemento)`, papel: 'plataforma', materialId: 'mat_terra', contorno: e.contorno, cota: e.faceInferior, taludeCorte: 0, taludeAterro: 0 }) } as unknown as Command, id);
  }
}
for (const c of seps) exec(c, 'separador');
for (const c of ambientes) exec(c, (c as any).room.name);
for (const c of forros) exec(c, 'forro');
for (const id of usadas) exec({ type: 'upsertFamily', family: familias.get(id)! } as unknown as Command, id);
for (const c of moveis) exec(c, `${(c as any).component.id} ${(c as any).component.familyId}`);
// Porta de correr na pele de vidro do estar: ocupa 2 módulos inteiros no eixo da piscina, sem travessa na altura da porta
exec({ type: 'setCellOpening', wallId: 'T-N2', i: 2, j: 0, openingTypeId: OT.ctCorrer, flipHand: false, flipFacing: false, mark: 'PC-06', fit: 'cell', fundir: true }, 'porta na pele de vidro');
exec({ type: 'setView3D', patch: { showLevels: false } } as Command, 'vista 3D');
// Corte AA pela piscina, spa, deck e terreno (olha para leste)
exec({ type: 'addView', view: { id: 'V-AA', name: 'Corte AA — piscina e terreno', kind: 'section', a: P(12.6, 38.0), b: P(12.6, 18.0), depth: 8 } } as Command, 'corte AA');
exec({ type: 'setProjectName', name: 'Casa Vitrine — residência de alto padrão' } as Command, 'nome');

const p = store.project;
mkdirSync(dirname(SAIDA), { recursive: true });
writeFileSync(SAIDA, serializeProject(p, 1));
const cont: Record<string, number> = {};
for (const e of Object.values(p.elements)) cont[e.kind] = (cont[e.kind] ?? 0) + 1;
console.log(`gravado ${SAIDA}`);
console.log(`elementos: ${JSON.stringify(cont)}`);
console.log(falhas.length ? `FALHAS (${falhas.length}):\n  ${falhas.join('\n  ')}` : 'sem falhas de comando');
