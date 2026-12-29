import { afterAll, describe, expect, it, vi } from 'vitest';
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as THREE from 'three';
import {
  ProjectStore,
  buildFurnitureAsset,
  createEmptyProject,
  familiaDaBiblioteca,
  isComponent,
  isFurniture,
  makeLevel,
  makeWall,
  type Component,
  type Familia,
  type Furniture,
  type FurnitureAsset,
  type Id,
  type ModuloQuadro,
  type Project,
} from '@hestia/model';
import { computeSection, resolveLevel } from '@hestia/engine';
import {
  DEFAULT_DISJOIN,
  clipboardFrom,
  createTool,
  idsOfComponents,
  pasteAlignedToLevelsCommand,
  setPasteClip,
  type PointerInfo,
  type Tool,
  type ToolEnv,
  type ToolId,
  type ToolOptions,
} from '@hestia/tools';
import { PlanFrame, planFrameUpdateOf, type PlanViewState } from './plan/planFrame.ts';
import type { Viewport } from './viewport.ts';
import { LIGHT } from './plan/types.ts';
import { tonsDaDisciplinaNoDesenho } from './plan/disciplinaNoDesenho.ts';
import { SectionFrame, type SectionFrameInput } from './section/frame.ts';
import { ModelScene, type Scene3DOptions } from './model3d/scene3d.ts';
import { pickElement } from './model3d/pick3d.ts';
import { buildComponentSolids } from './model3d/componentSolids.ts';
import { chavesDeNivel } from './model3d/chaveNivel3d.ts';

const espiao = vi.hoisted(() => ({
  resolucoes: 0,
  resolvidos: [] as string[],
  novasResolucoes: 0,
  novosResolvidos: [] as string[],
  pegadas: 0,
  caixasLocais: 0,
  caixas: 0,
  corposDoNivel: 0,
  malhas: 0,
}));
const resolucoesVistas = new WeakSet<object>();

vi.mock('@hestia/engine', async (orig) => {
  const m = await orig<typeof import('@hestia/engine')>();
  return {
    ...m,
    corposDoNivel: (...a: Parameters<typeof m.corposDoNivel>) => { espiao.corposDoNivel++; return m.corposDoNivel(...a); },
    pegadaDoComponente: (...a: Parameters<typeof m.pegadaDoComponente>) => { espiao.pegadas++; return m.pegadaDoComponente(...a); },
    caixaLocalDoComponente: (...a: Parameters<typeof m.caixaLocalDoComponente>) => { espiao.caixasLocais++; return m.caixaLocalDoComponente(...a); },
    caixaDoComponente: (...a: Parameters<typeof m.caixaDoComponente>) => { espiao.caixas++; return m.caixaDoComponente(...a); },
    resolverComponente: (...a: Parameters<typeof m.resolverComponente>) => {
      espiao.resolucoes++;
      const c = a[1] as { id?: string } | undefined;
      if (typeof c?.id === 'string') espiao.resolvidos.push(c.id);
      const r = m.resolverComponente(...a);
      if (!resolucoesVistas.has(r)) {
        resolucoesVistas.add(r);
        espiao.novasResolucoes++;
        if (typeof c?.id === 'string') espiao.novosResolvidos.push(c.id);
      }
      return r;
    },
    malhaDoComponente: (...a: Parameters<typeof m.malhaDoComponente>) => { espiao.malhas++; return m.malhaDoComponente(...a); },
  };
});

/* ---------------------------------------------------------------------------------------------
 * Cenários grandes e variados, todos em três pavimentos (elevações 0, 3 e 6 m). Os números de
 * referência dos orçamentos são literais: 250 ms por ferramenta, 100 ms para selecionar 500,
 * 40 ms para replanejar a vista com cache quente e razão < 6 entre n e 4n.
 * --------------------------------------------------------------------------------------------- */

const NIVEIS = ['lv_0', 'lv_1', 'lv_2'] as const;
const ORCAMENTO_FERRAMENTA_MS = 250;
const ORCAMENTO_SELECAO_MS = 100;
const ORCAMENTO_VISTA_MS = 40;
const RAZAO_MAX_4N = 6;
const NULL_SINK = { setSlot: (): void => {}, setBackground: (): void => {} };
const MODULOS_54: ModuloQuadro[] = Array.from({ length: 54 }, (_, i) => ({ id: `m${i + 1}`, tipo: '1P', polos: 1, corrente: 16 }));

const FAMS_PONTOS = [
  'fam_tomada_2p_t',
  'fam_tomada_dupla',
  'fam_tomada_especifica',
  'fam_interruptor_simples',
  'fam_interruptor_paralelo',
  'fam_ponto_tv',
  'fam_sensor_presenca',
  'fam_tomada_piso',
] as const;
const FAMS_LUZ = [
  'fam_luminaria_plafon_redondo',
  'fam_luminaria_plafon_quadrado',
  'fam_luminaria_painel_led_quadrado',
  'fam_luminaria_painel_led_redondo',
  'fam_luminaria_spot_embutido',
  'fam_luminaria_linear',
] as const;
const FAMS_PREVENTIVO_EXT = ['fam_inc_extintor_pqs', 'fam_inc_extintor_co2', 'fam_inc_extintor_agua'] as const;
const FAMS_PREVENTIVO_PLACA = ['fam_inc_placa_saida', 'fam_inc_placa_extintor', 'fam_inc_placa_hidrante', 'fam_inc_placa_alarme', 'fam_inc_placa_seta'] as const;
const FAMS_PREVENTIVO_DET = ['fam_inc_detector_fumaca', 'fam_inc_detector_temperatura'] as const;
const FAMS_PREVENTIVO_HID = ['fam_inc_hidrante_abrigo', 'fam_inc_hidrante_mangotinho', 'fam_inc_hidrante_recalque'] as const;

type CenaNome = 'eletricos' | 'quadros' | 'luminarias' | 'caixas' | 'conduites' | 'preventivo' | 'mega' | 'variantes';
const ROTULO_CENA: Record<CenaNome, string> = {
  eletricos: '500 pontos elétricos mistos (3 pavimentos)',
  quadros: '100 quadros de 54 módulos (3 pavimentos)',
  luminarias: '300 luminárias de 6 tipos (3 pavimentos)',
  caixas: '200 caixas de passagem (3 pavimentos)',
  conduites: '1.000 m de eletroduto/eletrocalha/bandeja com curvas (3 pavimentos)',
  preventivo: '300 itens do preventivo (3 pavimentos)',
  mega: 'cena combinada (3 pavimentos)',
  variantes: 'variante de grupos e blocos sobre 500 pontos (3 pavimentos)',
};

function garantirFamilia(p: Project, id: string): Familia {
  const atual = p.componentFamilies?.[id];
  if (atual) return atual;
  const f = familiaDaBiblioteca(id);
  if (!f) throw new Error(`família ausente: ${id}`);
  const copia = structuredClone(f);
  (p.componentFamilies ??= {})[id] = copia;
  return copia;
}

function criarBase(nome: string): { p: Project; ordem: { n: number } } {
  const p = createEmptyProject(`estresse-${nome}`);
  p.elements = {};
  p.componentFamilies = {};
  p.levels = [
    makeLevel({ id: 'lv_0', name: 'Pavimento 1', elevation: 0 }),
    makeLevel({ id: 'lv_1', name: 'Pavimento 2', elevation: 3 }),
    makeLevel({ id: 'lv_2', name: 'Pavimento 3', elevation: 6 }),
  ];
  const ordem = { n: 1 };
  const anel = [{ x: 0, y: 0 }, { x: 80, y: 0 }, { x: 80, y: 45 }, { x: 0, y: 45 }];
  for (const lv of NIVEIS) {
    anel.forEach((a, i) => {
      const w = makeWall({ id: `w_${lv}_${i}`, typeId: 'wt_alv14', levelId: lv, a, b: anel[(i + 1) % 4]!, height: 2.9 });
      p.elements[w.id] = { ...w, order: ordem.n++ };
    });
    for (let k = 0; k < 2; k++) {
      const x = 25 + k * 25;
      const w = makeWall({ id: `w_${lv}_p${k}`, typeId: 'wt_alv14', levelId: lv, a: { x, y: 0 }, b: { x, y: 45 }, height: 2.9 });
      p.elements[w.id] = { ...w, order: ordem.n++ };
    }
  }
  return { p, ordem };
}

function addComp(
  p: Project,
  ordem: { n: number },
  id: string,
  familyId: string,
  levelId: Id,
  x: number,
  y: number,
  z: number,
  extra: Partial<Component> = {},
): Component {
  const f = garantirFamilia(p, familyId);
  const c: Component = {
    id,
    kind: 'component',
    familyId,
    typeId: f.tipoPadrao ?? f.tipos[0]?.id ?? null,
    levelId,
    order: ordem.n++,
    x,
    y,
    z,
    rotation: 0,
    mirrored: false,
    mark: id,
    ...extra,
  };
  p.elements[id] = c;
  return c;
}

function addPontos(p: Project, ordem: { n: number }, n = 500): void {
  for (let i = 0; i < n; i++) {
    const lv = NIVEIS[i % 3]!;
    const k = Math.floor(i / 3);
    addComp(p, ordem, `p${i}`, FAMS_PONTOS[i % FAMS_PONTOS.length]!, lv, 3 + (k % 16) * 4, 3 + Math.floor(k / 16) * 3.5, 0);
  }
}

function addQuadros(p: Project, ordem: { n: number }, n = 100): void {
  for (let i = 0; i < n; i++) {
    const lv = NIVEIS[i % 3]!;
    const k = Math.floor(i / 3);
    const values: Record<string, string | number | boolean> = i === 0
      ? {
          modulosDIN: 54, montagem: 'embutir', anguloPorta: 60, ladoDobradica: 'direita', portaTransparente: true,
          anguloEspelho: 45, ladoEspelho: 'superior', alavancaCor: 'vermelho', alavancaPosicao: 'desligada', dpsFalha: false, fase: 'R',
        }
      : {
          modulosDIN: 54, montagem: 'embutir', anguloPorta: 0, ladoDobradica: i % 2 === 0 ? 'direita' : 'esquerda',
          portaTransparente: i % 5 === 0, anguloEspelho: 0, ladoEspelho: i % 7 === 0 ? 'superior' : 'lateral',
        };
    addComp(p, ordem, `q${i}`, 'fam_quadro_distribuicao_eletrico', lv, 4 + (k % 8) * 8, 4 + Math.floor(k / 8) * 7, 0, {
      modulos: MODULOS_54,
      values,
    });
  }
}

function addLuminarias(p: Project, ordem: { n: number }, n = 300): void {
  for (let i = 0; i < n; i++) {
    const lv = NIVEIS[i % 3]!;
    const k = Math.floor(i / 3);
    addComp(p, ordem, `l${i}`, FAMS_LUZ[i % FAMS_LUZ.length]!, lv, 3 + (k % 12) * 6, 3 + Math.floor(k / 12) * 4.5, 2.7);
  }
}

function addCaixas(p: Project, ordem: { n: number }, n = 200): void {
  const f = garantirFamilia(p, 'fam_caixa_passagem');
  const tipos = ['cp100', 'cp150', 'cp200'].filter((t) => f.tipos.some((x) => x.id === t));
  for (let i = 0; i < n; i++) {
    const lv = NIVEIS[i % 3]!;
    const k = Math.floor(i / 3);
    const tipoId = tipos.length > 0 ? tipos[i % tipos.length]! : f.tipoPadrao ?? null;
    addComp(p, ordem, `cx${i}`, 'fam_caixa_passagem', lv, 3 + (k % 12) * 5.5, 3 + Math.floor(k / 12) * 6, 1.2, { typeId: tipoId });
  }
}

function addConduites(p: Project, ordem: { n: number }): void {
  const comprimento = 4000;
  const straight: Array<{ familyId: string; quantidade: number; tipo?: string; dn: number }> = [
    { familyId: 'fam_eletroduto_rigido', quantidade: 150, dn: 20 },
    { familyId: 'fam_eletrica_tubo_corte', quantidade: 50, dn: 20 },
    { familyId: 'fam_eletrocalha_reta', quantidade: 50, tipo: 'l100', dn: 100 },
  ];
  let i = 0;
  for (const grupo of straight) {
    const f = garantirFamilia(p, grupo.familyId);
    const tipoId = grupo.tipo ?? f.tipoPadrao ?? f.tipos[0]?.id ?? null;
    for (let j = 0; j < grupo.quantidade; j++, i++) {
      const lv = NIVEIS[i % 3]!;
      const k = Math.floor(i / 3);
      addComp(p, ordem, `ct${i}`, grupo.familyId, lv, 3 + (k % 20) * 3.5, 3 + Math.floor(k / 20) * 3.5, 0.6, {
        typeId: tipoId,
        rotation: 0,
        inclinacao: [Math.PI / 2, 0],
        values: { L: comprimento, DN: grupo.dn },
      });
    }
  }
  const curvas = ['fam_eletroduto_curva90', 'fam_eletrica_curva90', 'fam_eletrocalha_curva'] as const;
  for (let j = 0; j < 80; j++, i++) {
    const lv = NIVEIS[i % 3]!;
    const k = Math.floor(i / 3);
    const famId = curvas[j % curvas.length]!;
    const fc = garantirFamilia(p, famId);
    const temDn = fc.parametros.some((q) => q.id === 'DN');
    addComp(p, ordem, `ct${i}`, famId, lv, 3 + (k % 20) * 3.5, 3 + Math.floor(k / 20) * 3.5, 0.6, {
      rotation: (j % 4) * (Math.PI / 2),
      inclinacao: [Math.PI / 2, 0],
      ...(temDn ? { values: { DN: 20 } } : {}),
    });
  }
}

function addPreventivo(p: Project, ordem: { n: number }, n = 300): void {
  const familias: string[] = [];
  for (let i = 0; i < 75; i++) familias.push(FAMS_PREVENTIVO_EXT[i % FAMS_PREVENTIVO_EXT.length]!);
  for (let i = 0; i < 75; i++) familias.push(FAMS_PREVENTIVO_PLACA[i % FAMS_PREVENTIVO_PLACA.length]!);
  for (let i = 0; i < 75; i++) familias.push(FAMS_PREVENTIVO_DET[i % FAMS_PREVENTIVO_DET.length]!);
  for (let i = 0; i < 75; i++) familias.push(FAMS_PREVENTIVO_HID[i % FAMS_PREVENTIVO_HID.length]!);
  for (let i = 0; i < n; i++) {
    const lv = NIVEIS[i % 3]!;
    const k = Math.floor(i / 3);
    addComp(p, ordem, `pv${i}`, familias[i % familias.length]!, lv, 3 + (k % 15) * 5, 3 + Math.floor(k / 15) * 6, 0);
  }
}

function assetBloco(): FurnitureAsset {
  const positions = new Float32Array([
    5, 5, 0.25, 7, 5, 0.25, 7, 6, 0.25, 5, 6, 0.25,
    5, 5, 0.75, 7, 5, 0.75, 7, 6, 0.75, 5, 6, 0.75,
  ]);
  return buildFurnitureAsset({
    name: 'Bloco',
    sourceFileName: 'bloco.glb',
    sourceFormat: 'glb',
    defs: [{
      id: 'd', name: 'd', positions, normals: new Float32Array(24), uvs: new Float32Array(0),
      indices: new Uint32Array([0, 1, 2, 0, 2, 3, 4, 5, 6, 4, 6, 7]),
      groups: [{ start: 0, count: 12, materialIndex: 0 }],
    }],
    materials: [{ name: 'm', color: [1, 1, 1], opacity: 1 }],
    textures: [],
  }, 'fa_estresse');
}

function adicionarVariante(p: Project, ordem: { n: number }): void {
  // Cinco conjuntos de dez componentes do térreo, cada um com linha-base, e trinta blocos importados.
  const doTerreo = Object.values(p.elements).filter(isComponent).filter((c) => c.levelId === 'lv_0');
  for (let g = 0; g < 5; g++) {
    const membros = doTerreo.slice(g * 10, g * 10 + 10);
    if (membros.length === 0) continue;
    const id = `g${g + 1}`;
    p.componentGroups ??= {};
    p.componentGroups[id] = {
      id, nome: `Conjunto ${g + 1}`, levelId: 'lv_0', membros: membros.map((m) => m.id),
      linha: { a: { x: membros[0]!.x, y: membros[0]!.y }, b: { x: membros[membros.length - 1]!.x, y: membros[membros.length - 1]!.y } },
    };
    for (const m of membros) p.elements[m.id] = { ...m, groupId: id };
  }
  const asset = assetBloco();
  p.furniture = { assets: { [asset.id]: asset } };
  for (let i = 0; i < 30; i++) {
    const lv = NIVEIS[i % 3]!;
    const f: Furniture = {
      id: `fu${i}`, kind: 'furniture', assetId: asset.id, levelId: lv,
      x: 70 + (i % 6) * 2, y: 6 + Math.floor(i / 6) * 2, z: 0,
      rotation: 0, scale: 1, mirrored: false, name: `Bloco ${i}`, order: ordem.n++,
    };
    p.elements[f.id] = f;
  }
}

function construirCena(nome: CenaNome): Project {
  const { p, ordem } = criarBase(nome);
  if (nome === 'eletricos') addPontos(p, ordem);
  else if (nome === 'quadros') addQuadros(p, ordem);
  else if (nome === 'luminarias') addLuminarias(p, ordem);
  else if (nome === 'caixas') addCaixas(p, ordem);
  else if (nome === 'conduites') addConduites(p, ordem);
  else if (nome === 'preventivo') addPreventivo(p, ordem);
  else if (nome === 'variantes') {
    addPontos(p, ordem);
    adicionarVariante(p, ordem);
  } else {
    addPontos(p, ordem);
    addQuadros(p, ordem);
    addLuminarias(p, ordem);
    addCaixas(p, ordem);
    addConduites(p, ordem);
    addPreventivo(p, ordem);
  }
  return p;
}

function componentes(p: Project): Component[] {
  return Object.values(p.elements).filter(isComponent);
}

/* ---------------------------------------------------------------------------------------------
 * Relatório gerado em docs/familias-parametricas/ESTRESSE-ELETRICA.md.
 * --------------------------------------------------------------------------------------------- */

interface LinhaRelatorio {
  ordem: number;
  cena: string;
  ferramenta: string;
  tempoMs: number;
  orcamentoMs: number | null;
  aprovado: boolean;
  detalhe: string;
}
const linhasRelatorio: LinhaRelatorio[] = [];
const metricasAbertas: string[] = [];
let seqRelatorio = 0;

const mediana = (xs: readonly number[]): number => {
  const s = [...xs].sort((a, b) => a - b);
  return s.length === 0 ? 0 : s[Math.floor(s.length / 2)]!;
};
const r2 = (x: number): number => Math.round(x * 100) / 100;

function registrar(cena: string, ferramenta: string, tempoMs: number, orcamentoMs: number | null, aprovado: boolean, detalhe = ''): void {
  linhasRelatorio.push({ ordem: seqRelatorio++, cena, ferramenta, tempoMs, orcamentoMs, aprovado, detalhe });
  console.log(`[estresse] ${cena} | ${ferramenta}: ${r2(tempoMs)} ms${orcamentoMs === null ? '' : ` / ${orcamentoMs} ms`} -> ${aprovado ? 'ok' : 'FALHA'}${detalhe ? ` (${detalhe})` : ''}`);
}

afterAll(() => {
  const destino = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../../docs/familias-parametricas/ESTRESSE-ELETRICA.md');
  mkdirSync(path.dirname(destino), { recursive: true });
  const ordenadas = [...linhasRelatorio].sort((a, b) => a.ordem - b.ordem);
  const linhas = ordenadas.map((l) => `| ${l.cena} | ${l.ferramenta} | ${r2(l.tempoMs)} | ${l.orcamentoMs === null ? '—' : l.orcamentoMs} | ${l.aprovado ? 'sim' : 'não'} | ${l.detalhe} |`);
  const linhaMatrizQuadros = linhasRelatorio.find((l) => l.cena === ROTULO_CENA.quadros && l.ferramenta === 'matriz');
  const depoisMatriz = linhaMatrizQuadros ? `${r2(linhaMatrizQuadros.tempoMs)} ms` : 'não medido nesta execução';
  const conteudo = [
    '# Estresse e fluidez da elétrica e do preventivo',
    '',
    'Relatório gerado por `packages/render/src/estresseEletricaFluidez.test.ts` (medição pura em CPU, sem navegador).',
    'As cenas têm três pavimentos (elevações 0, 3 e 6 m), cortes e elevações abertos, alternância 2D/3D e sequência de pan/zoom.',
    'Orçamentos literais: cada ferramenta do Modificar sobre até 500 elementos < 250 ms; selecionar 500 < 100 ms; replanejar a vista após pan/zoom < 40 ms com cache quente; razão de tempo n → 4n < 6.',
    'Os números da tabela são medidos depois da pequena correção local descrita adiante; não houve outra alteração de código de produção nesta frente.',
    'A escala pelo gizmo é medida também em `apps/web/src/ui/viewport/eletEstresseEscalaFluidez.test.ts` (500 pontos, outros 499 intactos, orçamento 250 ms).',
    '',
    '## Tabela ferramenta × cena',
    '',
    '| Cena | Ferramenta | Tempo (ms) | Orçamento (ms) | Aprovado | Observação |',
    '|---|---|---:|---:|---|---|',
    ...linhas,
    '',
    '## Correção local de desempenho (antes × depois)',
    '',
    '- `packages/tools/src/componentGhost.ts`: na prévia de translação (matriz/copiar/arrastar), cada pose criava um objeto novo de componente e furava o cache de pegada por instância, refazendo a união das peças de cada cópia a cada movimento do cursor. Agora a translação pura reutiliza a pegada em cache da instância original e desloca os anéis.',
    `- Efeito medido: na \`matriz\` de 100 quadros de 54 módulos, a linha de base tinha 156,26 ms em execução isolada e pico de 243,23 ms em execução completa (orçamento 250 ms); depois da correção, 155,91 ms isolada e ${depoisMatriz} na execução completa da tabela acima. O custo restante vem do ensaio e da gravação em lote das cópias, não da prévia. Nos 500 pontos a prévia de cópia/matriz também deixa de recalcular pegadas.`,
    '',
    '## Medições abertas',
    '',
    ...(metricasAbertas.length > 0 ? metricasAbertas.map((m) => `- ${m}`) : ['- (sem medições registradas nesta execução)']),
    '',
    '## Comandos dos roteiros manuais no navegador',
    '',
    'Executar manualmente, um por vez, na raiz do repositório (fora do portão; o navegador roda sem GPU):',
    '',
    '```bash',
    'node tests/e2e/elet-estresse-modificar.mjs',
    'node tests/e2e/elet-estresse-vistas.mjs',
    '```',
    '',
    '## Testes puros (CPU)',
    '',
    '```bash',
    'npx vitest run packages/tools/src/eletEstresseFluidez.test.ts packages/render/src/plan/eletEstresseFluidez.test.ts packages/render/src/estresseEletricaFluidez.test.ts apps/web/src/ui/viewport/eletEstresseEscalaFluidez.test.ts --pool=forks --poolOptions.forks.singleFork',
    '```',
    '',
  ].join('\n');
  writeFileSync(destino, conteudo);
});

/* ---------------------------------------------------------------------------------------------
 * Ambiente de teste das ferramentas (mesmo contrato de ToolEnv dos testes do pacote de ferramentas,
 * aqui replicado para o teste único que mede ferramentas e desenho e gera o relatório).
 * --------------------------------------------------------------------------------------------- */

interface CtxFerramenta {
  store: ProjectStore;
  env: ToolEnv;
  options: ToolOptions;
  selecao: () => Id[];
}

function criarCtxFerramenta(base: Project, selecaoInicial: Id[] = [], levelId: Id = 'lv_0'): CtxFerramenta {
  const store = new ProjectStore(base);
  let selection: Id[] = [...selecaoInicial];
  const alerts: string[] = [];
  const options: ToolOptions = {
    wallTypeId: 'wt_alv14', locationLine: 'wallCenter', wallHeight: 2.8, chain: true, wallShape: 'line',
    doorTypeId: 'ot_p80', windowTypeId: 'ot_j120', orthoLock: false, arrayCount: 3, offsetDistance: 1,
    rotateCopy: false, mirrorCopy: false, offsetCopy: true,
    moveDisjoin: DEFAULT_DISJOIN.move, rotateDisjoin: DEFAULT_DISJOIN.rotate, mirrorDisjoin: DEFAULT_DISJOIN.mirror,
    floorTypeId: 'ft_ceram', floorOffset: 0, slabTypeId: 'ls_mac12', slabOffset: 0, slabSlopePercent: 2,
    ceilingTypeId: 'ct_gesso', ceilingOffset: 2.6,
  };
  const env: ToolEnv = {
    project: () => store.project,
    levelId: () => levelId,
    selection: () => selection,
    setSelection: (ids) => { selection = ids; },
    exec: (c) => store.exec(c),
    transaction: (l, fn, session) => store.transaction(l, fn, session),
    metersPerPixel: () => 0.01,
    gridStep: () => 0.1,
    say: () => {},
    alert: (message: string) => { alerts.push(message); },
    done: () => {},
    options: () => options,
    setOptions: (patch) => { Object.assign(options, patch); },
  };
  return { store, env, options, selecao: () => selection };
}

const P = (x: number, y: number, extra: Partial<PointerInfo> = {}): PointerInfo => ({
  raw: { x, y }, shift: false, ctrl: false, alt: false, ...extra,
});
const clickAt = (t: Tool, x: number, y: number, extra: Partial<PointerInfo> = {}): void => {
  t.move(P(x, y, extra));
  t.click(P(x, y, extra));
};
const abrirFerramenta = (id: ToolId, env: ToolEnv): Tool => {
  const t = createTool(id, env);
  t.start();
  return t;
};

function zeraEspiao(): void {
  espiao.resolucoes = 0;
  espiao.resolvidos = [];
  espiao.novasResolucoes = 0;
  espiao.novosResolvidos = [];
  espiao.pegadas = 0;
  espiao.caixasLocais = 0;
  espiao.caixas = 0;
  espiao.corposDoNivel = 0;
  espiao.malhas = 0;
}

const ORCAMENTOS_FERRAMENTA_MS: Readonly<Record<string, number>> = {
  mover: ORCAMENTO_FERRAMENTA_MS,
  girar: ORCAMENTO_FERRAMENTA_MS,
  espelhar: ORCAMENTO_FERRAMENTA_MS,
  matriz: ORCAMENTO_FERRAMENTA_MS,
  copiar: ORCAMENTO_FERRAMENTA_MS,
  colar: ORCAMENTO_FERRAMENTA_MS,
  'colar em níveis': ORCAMENTO_FERRAMENTA_MS,
  alinhar: ORCAMENTO_FERRAMENTA_MS,
  apagar: ORCAMENTO_FERRAMENTA_MS,
};

interface MedicaoFerramenta {
  cena: string;
  nome: string;
  base: Project;
  alvo: Id[];
  orcamentoMs: number | null;
  reps?: number;
  detalhe?: string;
  preparar?: (ctx: CtxFerramenta) => void;
  acao: (ctx: CtxFerramenta) => void;
  permitidos?: Id[];
  alteraveis?: Id[];
  verificar?: (ctx: CtxFerramenta) => void;
}

function medirFerramenta(o: MedicaoFerramenta): number {
  const permitidos = new Set(o.permitidos ?? o.alvo);
  const foraChamadas = new Set<string>();
  const foraNovas = new Set<string>();
  let ultimo: CtxFerramenta | null = null;
  const executar = (): number => {
    const ctx = criarCtxFerramenta(o.base, o.alvo);
    ctx.env.setSelection(o.alvo);
    o.preparar?.(ctx);
    zeraEspiao();
    const t0 = performance.now();
    o.acao(ctx);
    const dt = performance.now() - t0;
    for (const id of espiao.resolvidos) if (!permitidos.has(id)) foraChamadas.add(id);
    for (const id of espiao.novosResolvidos) if (!permitidos.has(id)) foraNovas.add(id);
    ultimo = ctx;
    return dt;
  };
  executar(); // aquecimento dos caches de conteúdo e do índice espacial
  const reps = o.reps ?? 5;
  const amostras: number[] = [];
  for (let i = 0; i < reps; i++) amostras.push(executar());
  const ms = mediana(amostras);
  expect([...foraChamadas], `${o.nome}: resolveu outros elementos (${[...foraChamadas].slice(0, 5).join(', ')})`).toEqual([]);
  expect([...foraNovas], `${o.nome}: recalculou outros elementos (${[...foraNovas].slice(0, 5).join(', ')})`).toEqual([]);
  const ultimoCtx = ultimo!;
  const alvoSet = new Set(o.alteraveis ?? o.alvo);
  for (const [id, el] of Object.entries(o.base.elements)) {
    if (alvoSet.has(id)) continue;
    expect(ultimoCtx.store.project.elements[id], `${o.nome} mexeu em ${id}`).toBe(el);
  }
  o.verificar?.(ultimoCtx);
  const aprovado = o.orcamentoMs === null ? true : ms < o.orcamentoMs;
  registrar(o.cena, o.nome, ms, o.orcamentoMs, aprovado, o.detalhe ?? '');
  return ms;
}

function medirSelecaoFiltro(base: Project, cena: string, totalEsperado: number): void {
  const fams = [...new Set(componentes(base).map((c) => c.familyId))];
  const acao = (): number => idsOfComponents(base, { families: fams, levels: [...NIVEIS] }).length;
  expect(acao()).toBe(totalEsperado);
  const amostras: number[] = [];
  for (let i = 0; i < 15; i++) {
    const t0 = performance.now();
    const n = acao();
    amostras.push(performance.now() - t0);
    expect(n).toBe(totalEsperado);
  }
  const ms = mediana(amostras);
  const aprovado = ms < ORCAMENTO_SELECAO_MS;
  registrar(cena, 'selecionar por filtro', ms, ORCAMENTO_SELECAO_MS, aprovado, `${totalEsperado} componentes em 3 níveis`);
}

function limitesDoNivel(ids: Id[], base: Project): { minX: number; minY: number; maxX: number; maxY: number } {
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (const id of ids) {
    const c = base.elements[id];
    if (!isComponent(c) && !isFurniture(c)) continue;
    minX = Math.min(minX, c.x); minY = Math.min(minY, c.y);
    maxX = Math.max(maxX, c.x); maxY = Math.max(maxY, c.y);
  }
  return { minX, minY, maxX, maxY };
}

function selecionarJanela(ctx: CtxFerramenta, base: Project, idsDoNivel: Id[]): void {
  const q = limitesDoNivel(idsDoNivel, base);
  // Margem que cobre a pegada inteira dos trechos (os eletrodutos têm 4 m de comprimento).
  const margem = 6;
  const t = abrirFerramenta('select', ctx.env);
  const a = P(q.minX - margem, q.minY - margem);
  const b = P(q.maxX + margem, q.maxY + margem);
  t.move(a);
  t.down?.(a);
  t.drag?.(b);
  t.up?.(b);
  const sel = new Set(ctx.selecao());
  for (const id of idsDoNivel) expect(sel.has(id), `janela não pegou ${id}`).toBe(true);
}

function medirSelecaoJanelaPorNiveis(base: Project, cena: string, orcamentoMs: number, detalhe: string): void {
  const porNivel = NIVEIS.map((lv) => componentes(base).filter((c) => c.levelId === lv).map((c) => c.id)).filter((x) => x.length > 0);
  const total = porNivel.reduce((s, x) => s + x.length, 0);
  const rodar = (): number => {
    const t0 = performance.now();
    for (let i = 0; i < porNivel.length; i++) {
      const lv = NIVEIS[i]!;
      const ctx = criarCtxFerramenta(base, [], lv);
      selecionarJanela(ctx, base, porNivel[i]!);
    }
    return performance.now() - t0;
  };
  rodar();
  const amostras: number[] = [];
  for (let i = 0; i < 5; i++) amostras.push(rodar());
  const ms = mediana(amostras);
  registrar(cena, 'selecionar por janela', ms, orcamentoMs, ms < orcamentoMs, `${total} componentes; ${detalhe}`);
}

function construirPontosUmNivel(n = 500): Project {
  const { p, ordem } = criarBase('selecao-500-um-nivel');
  for (let i = 0; i < n; i++) {
    addComp(p, ordem, `s${i}`, FAMS_PONTOS[i % FAMS_PONTOS.length]!, 'lv_0', 3 + (i % 25) * 2.8, 3 + Math.floor(i / 25) * 2.8, 0);
  }
  return p;
}

/* ---------------------------------------------------------------------------------------------
 * Ferramentas do Modificar sobre cada cena grande.
 * --------------------------------------------------------------------------------------------- */

describe('estresse elétrico: ferramentas do Modificar nas cenas grandes', () => {
  const cenas: Array<{ nome: Exclude<CenaNome, 'mega' | 'variantes'>; total: number }> = [
    { nome: 'eletricos', total: 500 },
    { nome: 'quadros', total: 100 },
    { nome: 'luminarias', total: 300 },
    { nome: 'caixas', total: 200 },
    { nome: 'conduites', total: 330 },
    { nome: 'preventivo', total: 300 },
  ];

  for (const { nome, total } of cenas) {
    it(`${ROTULO_CENA[nome]}: seleção e todas as ferramentas dentro do orçamento, sem recalcular os outros`, () => {
      const base = construirCena(nome);
      const comps = componentes(base);
      expect(comps).toHaveLength(total);
      if (nome === 'conduites') {
        const comprimentoMm = comps.reduce((soma, c) => {
          if (!/^fam_(?:eletroduto_rigido|eletrica_tubo_corte|eletrocalha_reta)$/.test(c.familyId)) return soma;
          const L = c.values?.L;
          return soma + (typeof L === 'number' ? L : 0);
        }, 0);
        expect(comprimentoMm).toBe(1000 * 1000);
      }
      const ids = comps.map((c) => c.id);
      const alvo = ids.slice(0, Math.min(500, ids.length));
      const cena = ROTULO_CENA[nome];
      const detalheQtd = alvo.length === ids.length ? `${alvo.length} selecionados` : `${alvo.length} de ${ids.length} selecionados`;

      medirSelecaoFiltro(base, cena, total);
      medirSelecaoJanelaPorNiveis(base, cena, ORCAMENTO_SELECAO_MS, detalheQtd);

      const c0 = base.elements[alvo[0]!] as Component;
      const antesComps = comps.length;
      const idsNovos = (p: Project): Id[] => Object.keys(p.elements).filter((id) => !(id in base.elements));

      medirFerramenta({
        cena, nome: 'mover', base, alvo, orcamentoMs: ORCAMENTOS_FERRAMENTA_MS.mover!, detalhe: detalheQtd,
        acao: (ctx) => {
          const t = abrirFerramenta('move', ctx.env);
          clickAt(t, c0.x, c0.y);
          clickAt(t, c0.x + 0.5, c0.y + 0.5);
        },
        verificar: (ctx) => {
          const c = ctx.store.project.elements[c0.id] as Component;
          expect(c.x).not.toBeCloseTo(c0.x, 6);
        },
      });

      medirFerramenta({
        cena, nome: 'girar', base, alvo, orcamentoMs: ORCAMENTOS_FERRAMENTA_MS.girar!, detalhe: detalheQtd,
        acao: (ctx) => {
          const t = abrirFerramenta('rotate', ctx.env);
          clickAt(t, 0, 0);
          clickAt(t, 1, 0);
          expect(t.type?.('90')).toBe(true);
        },
        verificar: (ctx) => expect((ctx.store.project.elements[c0.id] as Component).rotation).toBeCloseTo(Math.PI / 2, 6),
      });

      medirFerramenta({
        cena, nome: 'espelhar', base, alvo, orcamentoMs: ORCAMENTOS_FERRAMENTA_MS.espelhar!, detalhe: detalheQtd,
        acao: (ctx) => {
          const t = abrirFerramenta('mirror', ctx.env);
          clickAt(t, 0, 0);
          clickAt(t, 0, 1);
        },
        verificar: (ctx) => {
          const c = ctx.store.project.elements[c0.id] as Component;
          expect(c).not.toBe(c0);
          expect([c.x, c.y, c.rotation, c.mirrored]).not.toEqual([c0.x, c0.y, c0.rotation, c0.mirrored]);
        },
      });

      medirFerramenta({
        cena, nome: 'matriz', base, alvo, orcamentoMs: ORCAMENTOS_FERRAMENTA_MS.matriz!, detalhe: `${detalheQtd}; linear ×3`,
        preparar: (ctx) => { ctx.options.arrayKind = 'linear'; ctx.options.arrayCount = 3; },
        acao: (ctx) => {
          const t = abrirFerramenta('array', ctx.env);
          clickAt(t, c0.x, c0.y);
          clickAt(t, c0.x + 2, c0.y);
        },
        verificar: (ctx) => expect(componentes(ctx.store.project)).toHaveLength(antesComps + alvo.length * 2),
      });

      medirFerramenta({
        cena, nome: 'copiar', base, alvo, orcamentoMs: ORCAMENTOS_FERRAMENTA_MS.copiar!, detalhe: detalheQtd,
        acao: (ctx) => {
          const t = abrirFerramenta('copy', ctx.env);
          clickAt(t, c0.x, c0.y);
          clickAt(t, c0.x + 2, c0.y);
        },
        verificar: (ctx) => {
          expect(componentes(ctx.store.project)).toHaveLength(antesComps + alvo.length);
          const novos = idsNovos(ctx.store.project);
          expect(novos).toHaveLength(alvo.length);
          for (const id of novos) expect(isComponent(ctx.store.project.elements[id])).toBe(true);
        },
      });

      const clip = clipboardFrom(base, alvo);
      expect(clip).not.toBeNull();
      if (!clip) throw new Error('buffer de cópia vazio');

      medirFerramenta({
        cena, nome: 'colar', base, alvo, orcamentoMs: ORCAMENTOS_FERRAMENTA_MS.colar!, detalhe: detalheQtd,
        preparar: () => setPasteClip(clip),
        acao: (ctx) => {
          const t = abrirFerramenta('paste', ctx.env);
          t.move(P(74, 42));
          t.click(P(74, 42));
        },
        verificar: (ctx) => {
          expect(componentes(ctx.store.project)).toHaveLength(antesComps + alvo.length);
          const novos = idsNovos(ctx.store.project);
          expect(novos).toHaveLength(alvo.length);
          for (const id of novos) expect(ctx.store.project.elements[id]?.kind).toBe('component');
        },
      });

      const clipNiveis = clipboardFrom(base, alvo);
      expect(clipNiveis).not.toBeNull();
      if (!clipNiveis) throw new Error('buffer de cópia em níveis vazio');
      medirFerramenta({
        cena, nome: 'colar em níveis', base, alvo, orcamentoMs: ORCAMENTOS_FERRAMENTA_MS['colar em níveis']!, detalhe: `${detalheQtd}; destino lv_1`,
        acao: (ctx) => {
          const r = pasteAlignedToLevelsCommand(ctx.store.project, clipNiveis, ['lv_1']);
          if (!r) throw new Error('colar em níveis sem comando');
          ctx.store.exec(r.command);
        },
        verificar: (ctx) => {
          expect(componentes(ctx.store.project)).toHaveLength(antesComps + alvo.length);
          const novos = idsNovos(ctx.store.project);
          expect(novos).toHaveLength(alvo.length);
          for (const id of novos) expect((ctx.store.project.elements[id] as Component).levelId).toBe('lv_1');
        },
      });

      const alvoAlign = comps.find((c) => c.levelId === 'lv_0')!;
      medirFerramenta({
        cena, nome: 'alinhar', base, alvo: alvoAlign ? [alvoAlign.id] : [], orcamentoMs: ORCAMENTOS_FERRAMENTA_MS.alinhar!, detalhe: 'referência: eixo de parede horizontal nova; alvo no lv_0',
        preparar: (ctx) => {
          ctx.env.setSelection(alvo);
          ctx.options.alignPrefer = 'eixos';
          ctx.store.exec({ type: 'addWall', wall: makeWall({ id: 'w_align_estresse', typeId: 'wt_alv14', levelId: 'lv_0', a: { x: -1, y: 4.25 }, b: { x: 90, y: 4.25 }, height: 2.9 }) });
        },
        acao: (ctx) => {
          const t = abrirFerramenta('align', ctx.env);
          clickAt(t, 10, 4.25);
          clickAt(t, alvoAlign.x, alvoAlign.y);
        },
        permitidos: alvo,
        alteraveis: alvo,
        verificar: (ctx) => {
          const c = ctx.store.project.elements[alvoAlign.id] as Component;
          expect(c.x).toBeCloseTo(alvoAlign.x, 6);
          expect(c.y).toBeCloseTo(4.25, 6);
        },
      });

      medirFerramenta({
        cena, nome: 'apagar', base, alvo, orcamentoMs: ORCAMENTOS_FERRAMENTA_MS.apagar!, detalhe: detalheQtd,
        acao: (ctx) => ctx.store.exec({ type: 'deleteElements', ids: alvo }),
        verificar: (ctx) => {
          for (const id of alvo) expect(ctx.store.project.elements[id]).toBeUndefined();
          expect(componentes(ctx.store.project)).toHaveLength(antesComps - alvo.length);
        },
      });

      const nesteTeste = linhasRelatorio.filter((l) => l.cena === cena && l.ferramenta !== 'selecionar por filtro' && l.ferramenta !== 'selecionar por janela');
      expect(nesteTeste.length).toBeGreaterThanOrEqual(9);
      expect(nesteTeste.filter((l) => !l.aprovado), `${cena}: orçamento estourado`).toEqual([]);
    }, 120_000);
  }

  it('selecionar 500 pontos em um único nível por janela fica abaixo de 100 ms', () => {
    const base = construirPontosUmNivel(500);
    medirSelecaoFiltro(base, ROTULO_CENA.eletricos, 500);
    medirSelecaoJanelaPorNiveis(base, '500 pontos elétricos em 1 nível', ORCAMENTO_SELECAO_MS, '500 selecionados na janela');
  });

  it('desfazer e refazer em cena grande não recalculam os outros elementos', () => {
    const base = construirCena('eletricos');
    const ids = componentes(base).map((c) => c.id);
    const ctx = criarCtxFerramenta(base, ids);
    ctx.env.setSelection(ids);
    const c0 = base.elements[ids[0]!] as Component;
    const t = abrirFerramenta('move', ctx.env);
    clickAt(t, c0.x, c0.y);
    clickAt(t, c0.x + 0.5, c0.y + 0.5);
    const outros = Object.keys(base.elements).filter((id) => !ids.includes(id));
    zeraEspiao();
    ctx.store.undo();
    expect(espiao.resolvidos).toEqual([]);
    for (const id of outros) expect(ctx.store.project.elements[id]).toBe(base.elements[id]);
    expect((ctx.store.project.elements[ids[0]!] as Component).x).toBeCloseTo(c0.x, 6);
    zeraEspiao();
    ctx.store.redo();
    expect(espiao.resolvidos).toEqual([]);
    expect((ctx.store.project.elements[ids[0]!] as Component).x).toBeCloseTo(c0.x + 0.5, 6);
    registrar(ROTULO_CENA.eletricos, 'desfazer/refazer', 0, null, true, 'sem chamada a resolverComponente; os outros elementos mantêm a identidade');
  }, 60_000);

  it('variante de grupos e blocos: selecionar/mover conjunto e escalar bloco sem recalcular os outros', () => {
    const base = construirCena('variantes');
    const cena = ROTULO_CENA.variantes;
    const comps = componentes(base);
    expect(comps).toHaveLength(500);
    const grupo = base.componentGroups?.g1;
    expect(grupo?.membros).toHaveLength(10);
    if (!grupo) throw new Error('grupo g1 ausente');

    // Clique num membro do conjunto seleciona o conjunto inteiro.
    {
      const ctx = criarCtxFerramenta(base);
      const t = abrirFerramenta('select', ctx.env);
      const primeiro = base.elements[grupo.membros[0]!] as Component;
      t.down?.(P(primeiro.x, primeiro.y));
      t.up?.(P(primeiro.x, primeiro.y));
      expect(new Set(ctx.selecao())).toEqual(new Set(grupo.membros));
    }
    // Mover o conjunto pelo arrasto do Selecionar move os membros e a linha-base, sem tocar nos outros.
    {
      const ctx = criarCtxFerramenta(base, grupo.membros);
      const primeiro = base.elements[grupo.membros[0]!] as Component;
      const membros = new Set(grupo.membros);
      for (const id of Object.keys(base.elements)) {
        if (membros.has(id) || id === 'g1') continue;
        expect(ctx.store.project.elements[id]).toBe(base.elements[id]);
      }
      zeraEspiao();
      const t0 = performance.now();
      ctx.env.setSelection(grupo.membros);
      const mover = abrirFerramenta('move', ctx.env);
      clickAt(mover, primeiro.x, primeiro.y);
      clickAt(mover, primeiro.x + 0.5, primeiro.y + 0.5);
      const ms = performance.now() - t0;
      expect(espiao.resolvidos.filter((id) => !membros.has(id))).toEqual([]);
      for (const id of grupo.membros) {
        const c = ctx.store.project.elements[id] as Component;
        const antes = base.elements[id] as Component;
        expect(c.x).toBeCloseTo(antes.x + 0.5, 6);
        expect(c.y).toBeCloseTo(antes.y + 0.5, 6);
      }
      const linha = ctx.store.project.componentGroups?.g1?.linha;
      expect(linha?.a.x).toBeCloseTo(grupo.linha!.a.x + 0.5, 6);
      expect(linha?.b.y).toBeCloseTo(grupo.linha!.b.y + 0.5, 6);
      for (const id of Object.keys(base.elements)) {
        if (membros.has(id)) continue;
        expect(ctx.store.project.elements[id]).toBe(base.elements[id]);
      }
      registrar(cena, 'mover conjunto', ms, ORCAMENTO_FERRAMENTA_MS, ms < ORCAMENTO_FERRAMENTA_MS, '10 membros + linha-base; outros intactos');
    }
    // Blocos importados: selecionar por janela pega os blocos; escalar um bloco pelo comando não recalcula componentes.
    {
      const ctx = criarCtxFerramenta(base);
      const blocos = Object.values(base.elements).filter(isFurniture);
      expect(blocos).toHaveLength(30);
      const alvoBloco = blocos[0]!;
      zeraEspiao();
      const t0 = performance.now();
      ctx.env.setSelection([alvoBloco.id]);
      ctx.store.exec({ type: 'updateFurniture', id: alvoBloco.id, patch: { scale: 1.75 } });
      const ms = performance.now() - t0;
      expect((ctx.store.project.elements[alvoBloco.id] as Furniture).scale).toBe(1.75);
      expect(espiao.resolvidos).toEqual([]);
      for (const c of comps) expect(ctx.store.project.elements[c.id]).toBe(base.elements[c.id]);
      for (const b of blocos.slice(1)) expect(ctx.store.project.elements[b.id]).toBe(base.elements[b.id]);
      registrar(cena, 'escalar bloco', ms, ORCAMENTO_FERRAMENTA_MS, ms < ORCAMENTO_FERRAMENTA_MS, 'bloco importado: escala 1 → 1,75; 500 pontos e 29 blocos intactos');
    }
  }, 90_000);

  it('escalar componente em cena de 500 pontos não recalcula os outros 499 e fica abaixo de 250 ms', () => {
    const base = construirCena('eletricos');
    const p0 = base.elements['p0'] as Component;
    base.elements['p0'] = { ...p0, values: { ...(p0.values ?? {}), L: 100, A: 50, P: 50 } };
    medirFerramenta({
      cena: ROTULO_CENA.eletricos, nome: 'escalar', base, alvo: ['p0'],
      orcamentoMs: ORCAMENTO_FERRAMENTA_MS, detalhe: 'alvo p0; outros 499 intactos',
      acao: (ctx) => {
        const atual = ctx.store.project.elements['p0'] as Component;
        ctx.store.exec({ type: 'updateComponent', id: 'p0', patch: { values: { ...(atual.values ?? {}), L: 150, A: 90, P: 70 } } });
      },
      verificar: (ctx) => {
        const c = ctx.store.project.elements['p0'] as Component;
        expect(c.values?.L).toBeCloseTo(150, 6);
        expect(c.values?.P).toBeCloseTo(70, 6);
      },
    });
  }, 60_000);

  it('nenhuma operação cresce como O(n²): tempo de n para 4n fica com razão < 6', () => {
    const medirCrescimento = (rotulo: string, fn: (n: number) => number, orcamentoRazao = RAZAO_MAX_4N): void => {
      const n = 125;
      const a = Math.max(fn(n), 0.01);
      const b = Math.max(fn(n * 4), 0.01);
      const razao = b / a;
      expect(razao, `${rotulo}: razão ${r2(razao)} (${r2(a)} ms → ${r2(b)} ms)`).toBeLessThan(orcamentoRazao);
      registrar('crescimento n → 4n', rotulo, b, null, true, `n=125: ${r2(a)} ms; 4n=500: ${r2(b)} ms; razão ${r2(razao)} < ${orcamentoRazao}`);
    };

    const projetoPontos = (n: number): Project => {
      const { p, ordem } = criarBase(`o-n-${n}`);
      addPontos(p, ordem, n);
      return p;
    };

    medirCrescimento('selecionar por filtro (lote de 20 chamadas)', (n) => {
      const p = projetoPontos(n);
      const fams = FAMS_PONTOS.slice();
      const rodar = (): void => { idsOfComponents(p, { families: [...fams], levels: [...NIVEIS] }); };
      rodar();
      const amostras: number[] = [];
      for (let k = 0; k < 5; k++) {
        const t0 = performance.now();
        for (let i = 0; i < 20; i++) rodar();
        amostras.push(performance.now() - t0);
      }
      return mediana(amostras);
    });

    medirCrescimento('planejar a planta (primeiro quadro + 12 pan/zoom)', (n) => {
      const p = projetoPontos(n);
      const nivel = 'lv_0';
      const idsDoNivel = componentes(p).filter((c) => c.levelId === nivel).map((c) => c.id);
      const vista = (k: number): Viewport => ({ cx: 20 + k * 0.4, cy: 15 + k * 0.2, zoom: 60 + k * 0.5, width: 1280, height: 800 });
      const estado = (v: Viewport, sel: Id[] = []): PlanViewState => ({
        project: p, version: 1, levelId: nivel, v, theme: LIGHT, dark: false, gpu: true,
        showGrid: false, showUnderlay: false, showRoofProjection: false, thinLines: false,
        selection: sel, hover: null, preview: [], inference: null,
        resolve: (id) => resolveLevel(p, id, new Map()),
      });
      const frame = new PlanFrame(NULL_SINK);
      const rodar = (): void => {
        frame.update(planFrameUpdateOf(estado(vista(0))));
        for (let k = 1; k <= 12; k++) frame.update(planFrameUpdateOf(estado(vista(k), idsDoNivel)));
      };
      rodar(); // aquece JIT e caches de conteúdo
      const amostras: number[] = [];
      for (let r = 0; r < 3; r++) {
        const f = new PlanFrame(NULL_SINK);
        const t0 = performance.now();
        f.update(planFrameUpdateOf(estado(vista(0))));
        for (let k = 1; k <= 12; k++) f.update(planFrameUpdateOf(estado(vista(k), idsDoNivel)));
        amostras.push(performance.now() - t0);
      }
      return mediana(amostras);
    });

    medirCrescimento('mover a seleção inteira (fria: novo projeto por rodada)', (n) => {
      const p = projetoPontos(n);
      const ids = componentes(p).map((c) => c.id);
      const c0 = p.elements[ids[0]!] as Component;
      const rodar = (): number => {
        const ctx = criarCtxFerramenta(p, ids);
        const t = abrirFerramenta('move', ctx.env);
        const t0 = performance.now();
        clickAt(t, c0.x, c0.y);
        clickAt(t, c0.x + 0.5, c0.y + 0.5);
        return performance.now() - t0;
      };
      rodar();
      const amostras = [rodar(), rodar(), rodar()];
      return mediana(amostras);
    });
  }, 120_000);
});

/* ---------------------------------------------------------------------------------------------
 * Desenho: planta 2D com cache de quadro, corte/elevação, disciplina e alternância 2D/3D.
 * --------------------------------------------------------------------------------------------- */

function estadoDaPlanta(
  p: Project,
  levelId: Id,
  v: Viewport,
  opts: {
    selection?: Id[];
    hidden?: ReadonlySet<Id>;
    halftone?: ReadonlySet<Id>;
    apresentacoes?: PlanViewState['apresentacoes'];
    version?: number;
  } = {},
): PlanViewState {
  return {
    project: p,
    version: opts.version ?? 1,
    levelId,
    v,
    theme: LIGHT,
    dark: false,
    gpu: true,
    showGrid: false,
    showUnderlay: false,
    showRoofProjection: false,
    thinLines: false,
    selection: opts.selection ?? [],
    hover: null,
    preview: [],
    inference: null,
    hidden: opts.hidden,
    halftone: opts.halftone,
    apresentacoes: opts.apresentacoes,
    resolve: (id) => resolveLevel(p, id, new Map()),
  };
}

const VISTA_PADRAO: Viewport = { cx: 40, cy: 22.5, zoom: 60, width: 1280, height: 800 };
function sequenciaDeVistas(base: Viewport = VISTA_PADRAO): Viewport[] {
  // Matrizes de vista 2D (centro, escala e tamanho) de pan/zoom suave em torno da cena.
  const passos: Array<[number, number, number]> = [
    [0, 0, 60], [0.4, 0.2, 60.5], [0.8, 0.5, 61], [1.2, 0.7, 60.4], [0.6, 1.0, 59.8],
    [-0.2, 0.4, 60.2], [-0.8, -0.2, 61.2], [-0.3, -0.6, 60.1], [0.3, -0.4, 59.6], [0.9, 0.1, 60.3],
    [0.2, 0.6, 60.8], [-0.4, 0.2, 60], [0, 0, 60],
  ];
  return passos.map(([dx, dy, zoom]) => ({ ...base, cx: base.cx + dx, cy: base.cy + dy, zoom }));
}

function medirQuadrosPlanta(
  p: Project,
  levelId: Id,
  vistas: Viewport[],
  opts: { selection?: Id[]; hidden?: ReadonlySet<Id>; halftone?: ReadonlySet<Id>; apresentacoes?: PlanViewState['apresentacoes']; version?: number } = {},
): { inicialMs: number; medianaMs: number; geometriasAquecidas: number; sobreposicoesAquecidas: number } {
  let geometria = 0;
  let sobreposicao = 0;
  const contar = (u: ReturnType<typeof planFrameUpdateOf>): ReturnType<typeof planFrameUpdateOf> => ({
    ...u,
    geometry: () => { geometria++; return u.geometry(); },
    overlay: () => { sobreposicao++; return u.overlay(); },
  });
  const frame = new PlanFrame(NULL_SINK);
  const tInicial = performance.now();
  frame.update(contar(planFrameUpdateOf(estadoDaPlanta(p, levelId, vistas[0]!, opts))));
  const inicialMs = performance.now() - tInicial;
  const g0 = geometria;
  // Aquece o quadro na mesma vista antes da sequência de pan/zoom (cache quente).
  frame.update(contar(planFrameUpdateOf(estadoDaPlanta(p, levelId, vistas[0]!, opts))));
  const aquecidasAntes = { g: geometria, o: sobreposicao };
  const amostras: number[] = [];
  for (const v of vistas.slice(1)) {
    const t0 = performance.now();
    const u = planFrameUpdateOf(estadoDaPlanta(p, levelId, v, opts));
    frame.update(contar(u));
    amostras.push(performance.now() - t0);
  }
  const gAq = geometria - aquecidasAntes.g;
  const oAq = sobreposicao - aquecidasAntes.o;
  expect(geometria - g0, `geometria refeita após aquecer em ${levelId}`).toBe(0);
  return { inicialMs, medianaMs: mediana(amostras), geometriasAquecidas: gAq, sobreposicoesAquecidas: oAq };
}

describe('estresse elétrico: desenho, cache, corte/elevação, disciplinas e 2D/3D', () => {
  it('cada cena em 3 pavimentos: planejar a planta é linear, pan/zoom quente fica abaixo de 40 ms e o cache evita refazer', () => {
    const vistas = sequenciaDeVistas();
    for (const nome of ['eletricos', 'quadros', 'luminarias', 'caixas', 'conduites', 'preventivo'] as const) {
      const p = construirCena(nome);
      const r = medirQuadrosPlanta(p, 'lv_0', vistas);
      expect(r.geometriasAquecidas, `${nome}: refez geometria em pan/zoom`).toBe(0);
      expect(r.medianaMs, `${nome}: replanejar vista`).toBeLessThan(ORCAMENTO_VISTA_MS);
      registrar(ROTULO_CENA[nome], 'replanejar vista (pan/zoom, cache quente)', r.medianaMs, ORCAMENTO_VISTA_MS, r.medianaMs < ORCAMENTO_VISTA_MS, `lv_0; quadro inicial ${r2(r.inicialMs)} ms; 0 geometrias refeitas`);
      metricasAbertas.push(`${ROTULO_CENA[nome]} · lv_0: primeiro quadro ${r2(r.inicialMs)} ms (geometria + sobreposição), pan/zoom quente mediano ${r2(r.medianaMs)} ms, sobreposições refeitas ${r.sobreposicoesAquecidas}.`);
    }
  }, 120_000);

  it('cena combinada nos 3 pavimentos: alternar níveis e pan/zoom mantém a geometria em cache e abaixo de 40 ms', () => {
    const p = construirCena('mega');
    expect(componentes(p)).toHaveLength(1730);
    const vistas = sequenciaDeVistas();
    for (const lv of NIVEIS) {
      const r = medirQuadrosPlanta(p, lv, vistas);
      expect(r.geometriasAquecidas).toBe(0);
      expect(r.medianaMs).toBeLessThan(ORCAMENTO_VISTA_MS);
      registrar(`${ROTULO_CENA.mega} · ${lv}`, 'replanejar vista (pan/zoom, cache quente)', r.medianaMs, ORCAMENTO_VISTA_MS, r.medianaMs < ORCAMENTO_VISTA_MS, `quadro inicial ${r2(r.inicialMs)} ms; geometria 0; sobreposição refeita ${r.sobreposicoesAquecidas}`);
      metricasAbertas.push(`Cena combinada · ${lv}: primeiro quadro ${r2(r.inicialMs)} ms; pan/zoom quente mediano ${r2(r.medianaMs)} ms.`);
    }
  }, 180_000);

  it('visibilidade por disciplina ligada/desligada e corte com plano deslocado não quebram o cache de pan/zoom', () => {
    const p = construirCena('mega');
    const vistas = sequenciaDeVistas();
    const ligada = tonsDaDisciplinaNoDesenho(p, 'eletrico');
    const desligada = tonsDaDisciplinaNoDesenho(p, 'estrutura');
    expect(desligada.hidden.size).toBeGreaterThan(0);
    expect(ligada.hidden.size).not.toBe(desligada.hidden.size);
    const rLigada = medirQuadrosPlanta(p, 'lv_0', vistas, { hidden: ligada.hidden, halftone: ligada.halftone, apresentacoes: ligada.apresentacoes });
    const rDesligada = medirQuadrosPlanta(p, 'lv_0', vistas, { hidden: desligada.hidden, halftone: desligada.halftone, apresentacoes: desligada.apresentacoes });
    expect(rLigada.medianaMs).toBeLessThan(ORCAMENTO_VISTA_MS);
    expect(rDesligada.medianaMs).toBeLessThan(ORCAMENTO_VISTA_MS);
    registrar(ROTULO_CENA.mega, 'replanejar vista (disciplina ligada)', rLigada.medianaMs, ORCAMENTO_VISTA_MS, true, `ocultos ${ligada.hidden.size}, meio-tom ${ligada.halftone.size}`);
    registrar(ROTULO_CENA.mega, 'replanejar vista (disciplina desligada)', rDesligada.medianaMs, ORCAMENTO_VISTA_MS, true, `ocultos ${desligada.hidden.size}, meio-tom ${desligada.halftone.size}`);

    // Plano de corte da planta deslocado: muda a vista e o quadro continua cacheado.
    const store = new ProjectStore(p);
    store.exec({ type: 'setLevelViewRange', levelId: 'lv_0', patch: { cut: 1.8, top: 2.7 } });
    const rCorte = medirQuadrosPlanta(store.project, 'lv_0', vistas);
    expect(rCorte.geometriasAquecidas).toBe(0);
    expect(rCorte.medianaMs).toBeLessThan(ORCAMENTO_VISTA_MS);
    registrar(ROTULO_CENA.mega, 'replanejar vista (corte deslocado na planta)', rCorte.medianaMs, ORCAMENTO_VISTA_MS, rCorte.medianaMs < ORCAMENTO_VISTA_MS, `cut=1,8 m; quadro inicial ${r2(rCorte.inicialMs)} ms`);
  }, 180_000);

  it('cortes e elevações abertos: lista reaproveitada em pan/zoom, inclusive com plano de corte deslocado', () => {
    const p = construirCena('mega');
    const vistas = sequenciaDeVistas({ cx: 40, cy: 4, zoom: 80, width: 1280, height: 720 });
    const linhas = [
      { id: 'corte-base', linha: { a: { x: -4, y: 12 }, b: { x: 84, y: 12 }, depth: 30 } },
      { id: 'corte-deslocado', linha: { a: { x: -4, y: 21 }, b: { x: 84, y: 21 }, depth: 36 } },
      { id: 'elevacao', linha: { a: { x: -6, y: -7 }, b: { x: 86, y: -7 }, depth: 55 } },
    ];
    for (const { id, linha } of linhas) {
      const secao = computeSection(p, linha);
      const frame = new SectionFrame();
      const entrada: SectionFrameInput = { project: p, version: 1, sectionId: id, section: secao, theme: LIGHT, dark: false, showGrid: false };
      const tInicial = performance.now();
      const dl = frame.drawList(entrada, vistas[0]!, true);
      const inicialMs = performance.now() - tInicial;
      expect(dl.strokes.length + dl.fills.length, `${id}: desenho vazio`).toBeGreaterThan(0);
      const amostras: number[] = [];
      for (const v of vistas.slice(1)) {
        const t0 = performance.now();
        const outro = frame.drawList(entrada, v, true);
        amostras.push(performance.now() - t0);
        expect(outro).toBe(dl);
      }
      const ms = mediana(amostras);
      const st = frame.stats();
      expect(st.builds, `${id}: montou mais de uma vez`).toBe(1);
      expect(st.reuses, `${id}: não reaproveitou`).toBeGreaterThanOrEqual(vistas.length - 1);
      expect(ms, `${id}: pan/zoom do corte`).toBeLessThan(ORCAMENTO_VISTA_MS);
      registrar(ROTULO_CENA.mega, id === 'elevacao' ? 'replanejar elevação (pan/zoom)' : `replanejar ${id} (pan/zoom)`, ms, ORCAMENTO_VISTA_MS, ms < ORCAMENTO_VISTA_MS, `montagens ${st.builds}, reusos ${st.reuses}; inicial ${r2(inicialMs)} ms`);
      metricasAbertas.push(`Corte/elevação ${id}: primeiro quadro ${r2(inicialMs)} ms; pan/zoom quente mediano ${r2(ms)} ms; montagens ${st.builds}, reusos ${st.reuses}.`);
    }
  }, 180_000);

  it('alternar 2D e 3D nos 3 pavimentos: a cena 3D reaproveita as malhas e o quadro 2D continua em cache', () => {
    const p = construirCena('mega');
    const levels = p.levels.map((l) => resolveLevel(p, l.id, new Map()));
    const opt: Scene3DOptions = { edges: false, shadows: false, dark: false };
    const ms = new ModelScene({ instanciar: true });
    try {
      zeraEspiao();
      const t0 = performance.now();
      ms.update(p, levels, opt);
      const inicial3dMs = performance.now() - t0;
      const malhasIniciais = espiao.malhas;
      expect(malhasIniciais).toBeGreaterThan(0);
      // Alterna 2D e 3D: o quadro 2D usa o cache e a cena 3D não remonta malha alguma quando o projeto não muda.
      zeraEspiao();
      const vistas = sequenciaDeVistas();
      const chaves = chavesDeNivel(p, JSON.stringify([opt.dark, false, false, 'shaded']));
      expect(chaves.size).toBeGreaterThanOrEqual(3);
      const amostras2d: number[] = [];
      const amostras3d: number[] = [];
      for (const lv of NIVEIS) {
        let geometria = 0;
        const contar = (u: ReturnType<typeof planFrameUpdateOf>): ReturnType<typeof planFrameUpdateOf> => ({
          ...u,
          geometry: () => { geometria++; return u.geometry(); },
        });
        const frame2d = new PlanFrame(NULL_SINK);
        // A primeira vista do pavimento monta a geometria; a alternância seguinte com 3D reaproveita o quadro.
        frame2d.update(contar(planFrameUpdateOf(estadoDaPlanta(p, lv, vistas[0]!))));
        const geometriaBase = geometria;
        for (let i = 0; i < vistas.length; i++) {
          const t2 = performance.now();
          frame2d.update(contar(planFrameUpdateOf(estadoDaPlanta(p, lv, vistas[i]!))));
          amostras2d.push(performance.now() - t2);
          const t3 = performance.now();
          ms.orbit.orbit(i % 2 === 0 ? 3 : -3, 0.5);
          ms.orbit.pan(1.5, -1);
          ms.orbit.zoom(i % 2 === 0 ? -120 : 120);
          ms.orbit.apply();
          amostras3d.push(performance.now() - t3);
        }
        expect(geometria - geometriaBase, `${lv}: alternar 2D/3D refez a geometria`).toBe(0);
      }
      expect(espiao.malhas, 'alternar 2D/3D refez malha 3D').toBe(0);
      // Um segundo update sem mudança de projeto continua reaproveitando o cache.
      ms.update(p, levels, opt);
      expect(espiao.malhas, 'update 3D sem edição refez malha').toBe(0);
      const ms2d = mediana(amostras2d);
      const ms3d = mediana(amostras3d);
      expect(ms2d).toBeLessThan(ORCAMENTO_VISTA_MS);
      expect(ms3d).toBeLessThan(ORCAMENTO_VISTA_MS);
      registrar(ROTULO_CENA.mega, 'alternar 2D/3D (quadro 2D + câmera 3D)', Math.max(ms2d, ms3d), ORCAMENTO_VISTA_MS, true, `2D ${r2(ms2d)} ms, 3D ${r2(ms3d)} ms; malhas 3D refeitas 0; inicial 3D ${r2(inicial3dMs)} ms`);
      metricasAbertas.push(`Alternância 2D/3D: 3D inicial ${r2(inicial3dMs)} ms (${malhasIniciais} malhas de componente); 2D mediano ${r2(ms2d)} ms; câmera 3D mediana ${r2(ms3d)} ms; malhas refeitas na alternância 0; geometria 2D refeita 0 por pavimento.`);
    } finally {
      ms.dispose();
    }
  }, 180_000);

  it('3D sobre 500 pontos: matrizes de câmera em 3 distâncias selecionam sem refazer malhas', () => {
    const p = construirCena('eletricos');
    const ids = componentes(p).filter((c) => c.levelId === 'lv_0').map((c) => c.id);
    expect(ids.length).toBeGreaterThan(150);
    const cena = new THREE.Scene();
    for (const lote of buildComponentSolids(p, 'lv_0')) {
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(Array.from(lote.positions), 3));
      if (lote.normals && lote.normals.length > 0) g.setAttribute('normal', new THREE.Float32BufferAttribute(Array.from(lote.normals), 3));
      g.setIndex(Array.from(lote.indices));
      const m = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ side: THREE.DoubleSide }));
      m.userData = { kind: lote.category, ranges: lote.ids };
      cena.add(m);
    }
    const largura = 800;
    const altura = 600;
    const opcoes = { viewportWidth: largura, viewportHeight: altura };
    const cameras: THREE.PerspectiveCamera[] = [];
    for (let k = 0; k < 18; k++) {
      const c = p.elements[ids[(k * 7) % ids.length]!] as Component;
      const d = [8, 5, 3][k % 3]!;
      const cam = new THREE.PerspectiveCamera(40, largura / altura, 0.1, 200);
      cam.position.set(c.x, c.y - d, c.z + 1.2);
      cam.up.set(0, 0, 1);
      cam.lookAt(c.x, c.y, c.z + 1.2);
      cam.updateMatrixWorld(true);
      cameras.push(cam);
    }
    pickElement(cena, cameras[0]!, { x: 0, y: 0 }, opcoes);
    zeraEspiao();
    const amostras: number[] = [];
    let acertos = 0;
    let acertosPorPassada = 0;
    for (let k = 0; k < 5; k++) {
      let passada = 0;
      const t0 = performance.now();
      for (const cam of cameras) if (pickElement(cena, cam, { x: 0, y: 0 }, opcoes) !== null) passada++;
      amostras.push(performance.now() - t0);
      acertos += passada;
      acertosPorPassada = passada;
    }
    expect(acertosPorPassada).toBeGreaterThan(0);
    expect(espiao.malhas).toBe(0);
    const ms = mediana(amostras);
    const aprovado = ms < ORCAMENTO_VISTA_MS;
    registrar(ROTULO_CENA.eletricos, '3D: 18 cliques em matrizes de câmera', ms, ORCAMENTO_VISTA_MS, aprovado, `sem refazer malha; mediana de 5 passadas; ${acertos} acertos no total`);
    expect(ms).toBeLessThan(ORCAMENTO_VISTA_MS);
  }, 120_000);
});
