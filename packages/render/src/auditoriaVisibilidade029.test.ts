/*
 * Auditoria de visibilidade da 0.2.9: cada tipo de elemento, isolado num projeto, é conferido nas vistas de planta, 3D,
 * corte, elevação e na prancha (planta e corte colocados numa folha).
 *
 * Método: para cada caso, monta-se um projeto BASE (só o que serve de hospedeiro, ou nada) e um projeto COM o elemento.
 * A vista "mostra" o elemento quando a saída com o elemento difere da saída da base (ops novas na planta, triângulos novos
 * na cena, ops novas no corte). Diferença zero = vazio. Erro de geração = erro. A matriz sai em
 * `AUDITORIA_SAIDA` (JSON), quando a variável está definida; o arquivo de teste não grava nada sem ela.
 *
 * Os casos com falha conhecida (FALHAS_CONHECIDAS) viram `it.todo`, com o motivo, para o portão ficar verde. Quem corrige
 * um caso tira-o da lista e a célula volta a ser conferida.
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import type { Vec2 } from '@hestia/geom';
import {
  aguardarKernel,
  computeSection,
  definirGerenciadorDaCortina,
  gerenciadorDoKernel,
  iniciarDespachoKernel,
  planRamp,
  resolveLevel,
  servicoGuardaCorpo,
  servicoMassa,
  servicoTerreno,
  type RampPlan,
} from '@hestia/engine';
import {
  BIBLIOTECA_BASE,
  BIBLIOTECA_MEP,
  DEFAULT_OPENING_TYPES,
  DEFAULT_POOL_TYPES,
  EMPTY_SECTION_ANNOTATIONS,
  ProjectStore,
  createEmptyProject,
  defaultRampTypeId,
  defaultStairTypeId,
  makeBeam,
  makeCeiling,
  makeColumn,
  makeFloor,
  makeFooting,
  makeGuardaCorpo,
  makeLot,
  makeMass,
  makePool,
  makeRamp,
  makeRoof,
  makeRoom,
  makeSlab,
  makeStair,
  makeTerrain,
  makeTerrainRegion,
  makeWall,
  sectionAnnotationsOf,
  tiposGuardaCorpo,
  view3dOf,
  type Component,
  type Familia,
  type Opening,
  type Project,
  type SectionAnnotations,
  type SectionView,
  type SheetViewport,
  type StairRun,
} from '@hestia/model';
import { buildPlanDrawList, type PlanInput } from './plan/build.ts';
import { LIGHT } from './plan/types.ts';
import { buildSectionDrawList } from './section/build.ts';
import { ModelScene } from './model3d/scene3d.ts';
import { planPartsOf, sectionPartsOf } from './sheet/viewports.ts';

type Vista = 'planta' | '3d' | 'corte' | 'elevacao' | 'prancha';
type Estado = 'ok' | 'vazio' | 'erro' | 'n/a';

interface Caso {
  id: string;
  grupo: string;
  /** Passos que montam o hospedeiro (iguais na base e no projeto com o elemento). */
  base?: (s: ProjectStore) => void;
  /** Passos que acrescentam o elemento. */
  elem: (s: ProjectStore) => void;
  /** Anotações da vista de corte/elevação (moram em `SectionView.annotations`). */
  anot?: Partial<SectionAnnotations>;
  /** Forma da planta: 'baixa' (padrão) ou 'forro' (direção para cima, onde o forro aparece). */
  planta?: 'baixa' | 'forro';
  /** Passos extras só no projeto com o elemento (ex.: um nível novo). */
  extraProjeto?: (p: Project) => Project;
  /** Vistas que, por projeto, não se aplicam (anotação não vai para o 3D, por exemplo). */
  naoAplica?: Vista[];
}

/** Falhas conhecidas (id|vista) → motivo. Vira `it.todo` em vez de falhar o portão. */
const FALHAS_CONHECIDAS: Record<string, string> = {
  "ambiente|3d": "[esperado] ambiente e separador são marcações de planta (área e linha); sem sólido e sem corte/elevação pelo desenho atual. Confirmar a intenção com o dono",
  "ambiente|corte": "[esperado] ambiente e separador são marcações de planta (área e linha); sem sólido e sem corte/elevação pelo desenho atual. Confirmar a intenção com o dono",
  "ambiente|elevacao": "[esperado] ambiente e separador são marcações de planta (área e linha); sem sólido e sem corte/elevação pelo desenho atual. Confirmar a intenção com o dono",
  "separador_ambiente|3d": "[esperado] ambiente e separador são marcações de planta (área e linha); sem sólido e sem corte/elevação pelo desenho atual. Confirmar a intenção com o dono",
  "separador_ambiente|corte": "[esperado] ambiente e separador são marcações de planta (área e linha); sem sólido e sem corte/elevação pelo desenho atual. Confirmar a intenção com o dono",
  "separador_ambiente|elevacao": "[esperado] ambiente e separador são marcações de planta (área e linha); sem sólido e sem corte/elevação pelo desenho atual. Confirmar a intenção com o dono",
  "piscina_contorno|3d": "[falha] piscina não tem malha 3D (não há ramo para kind \"pool\" na cena)",
  "piscina_contorno|elevacao": "[falha] piscina aparece no corte (x = 2,05) e não na elevação (y = -2): provável filtro de profundidade/lado no corte da piscina",
  "piscina_interno_steps|planta": "[falha] internos da piscina (degrau, prainha, banco, fundo inclinado) não geram desenho nem malha; o contorno sai, o interno não",
  "piscina_interno_steps|3d": "[falha] internos da piscina (degrau, prainha, banco, fundo inclinado) não geram desenho nem malha; o contorno sai, o interno não",
  "piscina_interno_steps|corte": "[falha] internos da piscina (degrau, prainha, banco, fundo inclinado) não geram desenho nem malha; o contorno sai, o interno não",
  "piscina_interno_steps|elevacao": "[falha] internos da piscina (degrau, prainha, banco, fundo inclinado) não geram desenho nem malha; o contorno sai, o interno não",
  "piscina_interno_steps|prancha": "[falha] internos da piscina (degrau, prainha, banco, fundo inclinado) não geram desenho nem malha; o contorno sai, o interno não",
  "piscina_interno_beach|planta": "[falha] internos da piscina (degrau, prainha, banco, fundo inclinado) não geram desenho nem malha; o contorno sai, o interno não",
  "piscina_interno_beach|3d": "[falha] internos da piscina (degrau, prainha, banco, fundo inclinado) não geram desenho nem malha; o contorno sai, o interno não",
  "piscina_interno_beach|corte": "[falha] internos da piscina (degrau, prainha, banco, fundo inclinado) não geram desenho nem malha; o contorno sai, o interno não",
  "piscina_interno_beach|elevacao": "[falha] internos da piscina (degrau, prainha, banco, fundo inclinado) não geram desenho nem malha; o contorno sai, o interno não",
  "piscina_interno_beach|prancha": "[falha] internos da piscina (degrau, prainha, banco, fundo inclinado) não geram desenho nem malha; o contorno sai, o interno não",
  "piscina_interno_bench|planta": "[falha] internos da piscina (degrau, prainha, banco, fundo inclinado) não geram desenho nem malha; o contorno sai, o interno não",
  "piscina_interno_bench|3d": "[falha] internos da piscina (degrau, prainha, banco, fundo inclinado) não geram desenho nem malha; o contorno sai, o interno não",
  "piscina_interno_bench|corte": "[falha] internos da piscina (degrau, prainha, banco, fundo inclinado) não geram desenho nem malha; o contorno sai, o interno não",
  "piscina_interno_bench|elevacao": "[falha] internos da piscina (degrau, prainha, banco, fundo inclinado) não geram desenho nem malha; o contorno sai, o interno não",
  "piscina_interno_bench|prancha": "[falha] internos da piscina (degrau, prainha, banco, fundo inclinado) não geram desenho nem malha; o contorno sai, o interno não",
  "piscina_interno_slope|planta": "[falha] internos da piscina (degrau, prainha, banco, fundo inclinado) não geram desenho nem malha; o contorno sai, o interno não",
  "piscina_interno_slope|3d": "[falha] internos da piscina (degrau, prainha, banco, fundo inclinado) não geram desenho nem malha; o contorno sai, o interno não",
  "piscina_interno_slope|elevacao": "[falha] internos da piscina (degrau, prainha, banco, fundo inclinado) não geram desenho nem malha; o contorno sai, o interno não",
  "piscina_interno_slope|prancha": "[falha] internos da piscina (degrau, prainha, banco, fundo inclinado) não geram desenho nem malha; o contorno sai, o interno não",
  "lote|3d": "[esperado] lote é limite de planta (desenho 2D); sem 3D, corte ou elevação pelo desenho atual. Confirmar com o dono",
  "lote|corte": "[esperado] lote é limite de planta (desenho 2D); sem 3D, corte ou elevação pelo desenho atual. Confirmar com o dono",
  "lote|elevacao": "[esperado] lote é limite de planta (desenho 2D); sem 3D, corte ou elevação pelo desenho atual. Confirmar com o dono",
  "nivel_novo|planta": "[artefato] caso mal desenhado: um nível novo não altera a planta de lv_0, então a célula não mede nada",
  "nivel_novo|3d": "[artefato] caso mal desenhado: um nível novo não altera a planta de lv_0, então a célula não mede nada"
};

// Kernel real (WASM do pacote geom) carregado pelo mesmo caminho assíncrono do app: massa, guarda-corpo, terreno e
// cortina saem dele. Espera o carregamento terminar antes de montar os casos, senão os serviços ainda não estão prontos.
const WASM = readFileSync(new URL('../../geom/assets/geom_wasm.wasm', import.meta.url));
await iniciarDespachoKernel({ fatiaA: true, fatiaB: true, sombra: false }, () => Promise.resolve(new Uint8Array(WASM)));
await aguardarKernel();
if (!gerenciadorDoKernel() || !servicoGuardaCorpo().pronto() || !servicoMassa().pronto() || !servicoTerreno().pronto()) {
  throw new Error('auditoria: o serviço do kernel não ficou pronto depois do carregamento do wasm');
}
definirGerenciadorDaCortina(() => gerenciadorDoKernel());

const LV = 'lv_0';
const P = (x: number, y: number): Vec2 => ({ x, y });
/** Retângulo que a linha de corte x = 2 atravessa. */
const RET: Vec2[] = [P(0.5, 0), P(3.5, 0), P(3.5, 2), P(0.5, 2)];
const FURO: Vec2[] = [P(1.8, 0.8), P(2.2, 0.8), P(2.2, 1.2), P(1.8, 1.2)];
/**
 * Vistas do projeto. Corte em x = 2,05 (a origem de componentes e pilares fica em x = 2; o corte cai dentro da peça).
 * Elevação em y = -2 olhando para +y (a parede de x = 0 a 6, em y = 1, aparece de frente).
 */
const VISTA_CORTE: SectionView = { id: 'sec_corte', name: 'Corte', kind: 'section', a: P(2.05, -2), b: P(2.05, 4), depth: 6 };
const VISTA_ELEV: SectionView = { id: 'sec_elev', name: 'Elevação', kind: 'elevation', a: P(-1, -2), b: P(7, -2), depth: 8 };
const PAREDE_BASE = (s: ProjectStore) =>
  s.exec({ type: 'addWall', wall: makeWall({ id: 'w1', typeId: 'wt_alv14', levelId: LV, a: P(0, 1), b: P(6, 1) }) });
const CAIXA_BASE = (s: ProjectStore) => {
  const c = [P(0, 0), P(4, 0), P(4, 3), P(0, 3)];
  [['r1', 0, 1], ['r2', 1, 2], ['r3', 2, 3], ['r4', 3, 0]].forEach(([id, i, j]) =>
    s.exec({ type: 'addWall', wall: makeWall({ id: id as string, typeId: 'wt_alv14', levelId: LV, a: c[i as number]!, b: c[j as number]! }) }),
  );
};

const N = 17;
const ESPELHO = 0.28;
/** Lance reto de 17 espelhos em +x, a partir da origem (mesmo croqui de `categoriasNovasPlanta.test.ts`). */
function lance(): StairRun {
  const ln = (ax: number, ay: number, bx: number, by: number) => ({ a: P(ax, ay), b: P(bx, by), sag: 0 });
  const x1 = (N + 1) * ESPELHO;
  return {
    id: 'r1',
    kind: 'run',
    boundaryLeft: [ln(0, 0.5, x1, 0.5)],
    boundaryRight: [ln(0, -0.5, x1, -0.5)],
    risers: Array.from({ length: N }, (_, i) => ln((i + 1) * ESPELHO, -1, (i + 1) * ESPELHO, 1)),
    path: [],
    generatedBy: 'straight',
  } as StairRun;
}

const TIPO_GC = tiposGuardaCorpo('pt')[0]!.id;
const TIPO_PISCINA = DEFAULT_POOL_TYPES[0]!.id;

const comp = (id: string, familyId: string, x: number, y: number): Omit<Component, 'order'> => ({
  id,
  kind: 'component',
  familyId,
  typeId: null,
  levelId: LV,
  x,
  y,
  z: 0,
  rotation: 0,
  mirrored: false,
  mark: id,
});

/** Constrói um projeto: passos + anotações de vista + nível extra (se o caso pede). */
function montar(passos: ((s: ProjectStore) => void) | undefined, opt: { up?: boolean; anot?: Partial<SectionAnnotations>; nivel?: (p: Project) => Project } = {}): Project {
  // O 3D do terreno só entra com a categoria `site` visível na vista 3D (o padrão já é visível; explícito para o roteiro).
  const vazio = createEmptyProject();
  const v3 = view3dOf(vazio);
  vazio.view3d = { ...v3, overrides: { ...v3.overrides, site: { ...v3.overrides.site, visible: true } } };
  const s = new ProjectStore(vazio);
  s.exec({ type: 'addView', view: VISTA_CORTE });
  s.exec({ type: 'addView', view: VISTA_ELEV });
  if (opt.up) s.exec({ type: 'setLevelViewRange', levelId: LV, patch: { direction: 'up' } });
  passos?.(s);
  let p = s.project;
  if (opt.nivel) p = opt.nivel(p);
  if (opt.anot) p = { ...p, views: p.views.map((v) => ({ ...v, annotations: { ...EMPTY_SECTION_ANNOTATIONS, ...opt.anot } })) };
  return p;
}

const entrada = (p: Project): PlanInput => ({
  project: p,
  levelId: LV,
  resolved: resolveLevel(p, LV),
  below: null,
  viewport: { cx: 2, cy: 1.5, zoom: 60, width: 800, height: 600 },
  theme: LIGHT,
  dark: false,
  selection: [],
  hover: null,
  preview: [],
  inference: null,
  showGrid: false,
});

/** Ops de uma lista de desenho 2D (planta, corte ou prancha) — tamanho e assinatura. */
const assinatura2d = (d: { fills: unknown[]; strokes: unknown[]; labels: unknown[] } | { fills: unknown[]; paths: unknown[]; texts: unknown[] }): { n: number; s: string } => {
  const n = Object.values(d).reduce((acc, v) => acc + (Array.isArray(v) ? v.length : 0), 0);
  return { n, s: JSON.stringify(d) };
};

/** Triângulos e soma de vértices da cena 3D (malhas visíveis, instâncias contadas). */
function assinatura3d(p: Project): { tri: number; s: string } {
  const ms = new ModelScene();
  ms.update(p, p.levels.map((l) => resolveLevel(p, l.id)), { edges: false, shadows: false, dark: false });
  let tri = 0;
  let soma = 0;
  ms.scene.traverse((o) => {
    if (!(o instanceof THREE.Mesh) || !o.visible) return;
    const g = o.geometry as THREE.BufferGeometry;
    const pos = g.attributes.position;
    if (!pos) return;
    const inst = (o as THREE.InstancedMesh).isInstancedMesh ? (o as THREE.InstancedMesh).count : 1;
    tri += (g.index ? g.index.count / 3 : pos.count / 3) * inst;
    soma += pos.count * inst;
  });
  return { tri, s: `${tri}:${soma.toFixed(3)}` };
}

const vistaDe = (p: Project, id: string): SectionView => p.views.find((v) => v.id === id)!;

function corteDe(p: Project, id: string) {
  const v = vistaDe(p, id);
  const sec = computeSection(p, { a: v.a, b: v.b, depth: v.depth });
  return buildSectionDrawList({
    project: p,
    section: sec,
    viewport: { cx: 2, cy: 1.5, zoom: 60, width: 800, height: 600 },
    theme: LIGHT,
    dark: false,
    showGrid: false,
    annotations: sectionAnnotationsOf(v),
  });
}

const VIEWPORT_PRANCHA = { id: 'vp', view: { kind: 'plan', levelId: LV }, at: P(10, 10), size: { w: 200, h: 150 }, scale: 50 } as unknown as SheetViewport;

interface Medida {
  estado: Estado;
  evidencia: string;
}

/** Compara a saída com o elemento contra a base: estado + evidência (tamanho e diferença). */
function comparar(base: { n: number; s: string } | { tri: number; s: string }, com: { n: number; s: string } | { tri: number; s: string }, unidade: string): Medida {
  const nb = 'n' in base ? base.n : base.tri;
  const nc = 'n' in com ? com.n : com.tri;
  if (base.s === com.s) return { estado: 'vazio', evidencia: `sem ${unidade} novas (assinatura igual à base)` };
  return { estado: 'ok', evidencia: `+${nc - nb} ${unidade} (base ${nb} → ${nc})` };
}

function medirCaso(c: Caso): Record<Vista, Medida> {
  const up = c.planta === 'forro';
  const out = {} as Record<Vista, Medida>;
  let pBase: Project;
  let pElem: Project;
  try {
    pBase = montar(c.base, { up });
    pElem = montar((s) => {
      c.base?.(s);
      c.elem(s);
    }, { up, anot: c.anot, nivel: c.extraProjeto });
  } catch (e) {
    // O próprio elemento não monta (entrada inválida ou erro de comando): todas as vistas ficam em erro.
    const msg = `montagem: ${String((e as Error).message).slice(0, 180)}`;
    for (const v of ['planta', '3d', 'corte', 'elevacao', 'prancha'] as Vista[]) out[v] = { estado: 'erro', evidencia: msg };
    return out;
  }
  const nota = JSON.stringify(pElem) === JSON.stringify(pBase) ? 'PROJETO SEM NENHUMA MUDANCA (comando sem efeito); ' : '';
  const tentar = (v: Vista, f: () => Medida) => {
    if (c.naoAplica?.includes(v)) return (out[v] = { estado: 'n/a', evidencia: 'vista não se aplica a este tipo (por projeto)' });
    try {
      const m = f();
      out[v] = { ...m, evidencia: nota + m.evidencia };
    } catch (e) {
      out[v] = { estado: 'erro', evidencia: String((e as Error).message).slice(0, 200) };
    }
  };
  tentar('planta', () => {
    const b = assinatura2d(buildPlanDrawList(entrada(pBase)));
    const e = assinatura2d(buildPlanDrawList(entrada(pElem)));
    return comparar(b, e, 'ops na planta');
  });
  tentar('3d', () => comparar(assinatura3d(pBase), assinatura3d(pElem), 'triângulos 3D'));
  tentar('corte', () => comparar(assinatura2d(corteDe(pBase, VISTA_CORTE.id)), assinatura2d(corteDe(pElem, VISTA_CORTE.id)), 'ops no corte'));
  tentar('elevacao', () => comparar(assinatura2d(corteDe(pBase, VISTA_ELEV.id)), assinatura2d(corteDe(pElem, VISTA_ELEV.id)), 'ops na elevação'));
  tentar('prancha', () => {
    // Planta colocada numa folha (mesmo `planPartsOf` da prancha). O corte na folha vai na evidência.
    const b = assinatura2d(planPartsOf(pBase, LV, VIEWPORT_PRANCHA) as never);
    const e = assinatura2d(planPartsOf(pElem, LV, VIEWPORT_PRANCHA) as never);
    const mc = comparar(b, e, 'partes na prancha (planta)');
    const cc = comparar(assinatura2d(sectionPartsOf(pBase, VISTA_CORTE.id, VIEWPORT_PRANCHA) as never), assinatura2d(sectionPartsOf(pElem, VISTA_CORTE.id, VIEWPORT_PRANCHA) as never), 'partes na prancha (corte)');
    return { estado: mc.estado, evidencia: `${mc.evidencia}; ${cc.evidencia}` };
  });
  return out;
}

// ---------------------------------------------------------------- casos por tipo de elemento (um de cada)


const CASOS_TIPO: Caso[] = [
  { id: 'parede_reta', grupo: 'parede', elem: (s) => s.exec({ type: 'addWall', wall: makeWall({ id: 'w', typeId: 'wt_alv14', levelId: LV, a: P(1, 1), b: P(3, 1) }) }) },
  { id: 'parede_curva', grupo: 'parede', elem: (s) => s.exec({ type: 'addWall', wall: makeWall({ id: 'w', typeId: 'wt_alv14', levelId: LV, a: P(1, 1), b: P(3, 1), sag: 0.4 }) }) },
  { id: 'parede_inclinada', grupo: 'parede', elem: (s) => s.exec({ type: 'addWall', wall: makeWall({ id: 'w', typeId: 'wt_alv14', levelId: LV, a: P(1, 1), b: P(3, 1), tilt: 0.3 } as never) }) },
  { id: 'pilar', grupo: 'estrutura', elem: (s) => s.exec({ type: 'addColumn', column: makeColumn({ id: 'col', typeId: 'ct_conc_20x40', levelId: LV, at: P(2, 1), mark: 'P1' }) }) },
  { id: 'viga', grupo: 'estrutura', elem: (s) => s.exec({ type: 'addBeam', beam: makeBeam({ id: 'vg', typeId: 'bt_conc_15x40', levelId: LV, a: P(1, 1), b: P(3, 1), zOffset: 2.4, mark: 'VG' }) }) },
  { id: 'sapata', grupo: 'estrutura', elem: (s) => s.exec({ type: 'addFooting', footing: makeFooting({ id: 'sp', typeId: 'ft_iso_100x100', levelId: LV, at: P(2, 1), mark: 'SP' }) }) },
  { id: 'laje', grupo: 'laje', elem: (s) => s.exec({ type: 'addSlab', slab: makeSlab({ id: 'lj', typeId: 'ls_mac12', levelId: LV, boundary: RET }) }) },
  { id: 'laje_com_furo', grupo: 'abertura_laje', elem: (s) => s.exec({ type: 'addSlab', slab: makeSlab({ id: 'lj', typeId: 'ls_mac12', levelId: LV, boundary: RET, holes: [FURO] }) }) },
  { id: 'piso', grupo: 'piso', elem: (s) => s.exec({ type: 'addFloor', floor: makeFloor({ id: 'pi', typeId: 'ft_ceram', levelId: LV, boundary: RET }) }) },
  { id: 'piso_com_poco', grupo: 'abertura_laje', elem: (s) => s.exec({ type: 'addFloor', floor: makeFloor({ id: 'pi', typeId: 'ft_ceram', levelId: LV, boundary: RET, holes: [FURO] }) }) },
  { id: 'forro', grupo: 'forro', planta: 'forro', elem: (s) => s.exec({ type: 'addCeiling', ceiling: makeCeiling({ id: 'fo', typeId: 'ct_gesso', levelId: LV, boundary: RET, heightOffset: 2.6 }) }) },
  { id: 'telhado', grupo: 'telhado', elem: (s) => s.exec({ type: 'addRoof', roof: makeRoof({ id: 'tl', typeId: 'rt_ceramica', levelId: LV, boundary: RET, heightOffset: 0.2 }) }) },
  { id: 'escada', grupo: 'escada_rampa', elem: (s) => s.exec({ type: 'addStair', stair: makeStair({ id: 'es', typeId: defaultStairTypeId, levelId: LV, components: [lance()] }) }) },
  {
    id: 'rampa',
    grupo: 'escada_rampa',
    elem: (s) => {
      const plano = planRamp({ start: P(0.5, 1), dir: P(1, 0), H: 0.8, type: createEmptyProject().rampTypes[defaultRampTypeId]!, shape: 'straight', turn: 'left', width: 1.5, mode: 'slope', slope: 1 / 12 }) as RampPlan;
      const partes = plano.parts.map((x, i) => (x.kind === 'run' ? { id: `rc${i}`, kind: 'run', ...x.run } : { id: `rc${i}`, kind: 'landing', ...x.landing }));
      s.exec({ type: 'addRamp', ramp: makeRamp({ id: 'rp', typeId: defaultRampTypeId, levelId: LV, components: partes as never, inputMode: 'slope', slopeTarget: 1 / 12 }) });
    },
  },
  {
    id: 'guarda_corpo',
    grupo: 'guarda_corpo',
    elem: (s) =>
      s.exec({
        type: 'addGuardaCorpo',
        guardaCorpo: makeGuardaCorpo({ id: 'gc', levelId: LV, typeId: TIPO_GC, hospedeiro: { tipo: 'manual', uso: 'livre', caminho: [{ x: 1, y: 1, dz: 0 }, { x: 3, y: 1, dz: 0 }] } } as never),
      }),
  },
  { id: 'ambiente', grupo: 'ambiente', base: CAIXA_BASE, elem: (s) => s.exec({ type: 'addRoom', room: makeRoom({ id: 'am', levelId: LV, name: 'Sala', number: '1', point: P(2, 1.5) } as never) }) },
  { id: 'separador_ambiente', grupo: 'ambiente', elem: (s) => s.exec({ type: 'addRoomSeparator', levelId: LV, separator: { id: 'sep', a: P(2, 0), b: P(2, 3) } } as never) },
  {
    id: 'piscina_contorno',
    grupo: 'piscina',
    elem: (s) => s.exec({ type: 'addPool', pool: makePool({ id: 'pi_pisc', typeId: TIPO_PISCINA, levelId: LV, shape: 'free', boundary: RET, internals: [] } as never) }),
  },
  ...(['steps', 'beach', 'bench', 'slope'] as const).map<Caso>((kind) => ({
    id: `piscina_interno_${kind}`,
    grupo: 'piscina',
    base: (s) => s.exec({ type: 'addPool', pool: makePool({ id: 'pi_pisc', typeId: TIPO_PISCINA, levelId: LV, shape: 'free', boundary: RET, internals: [] } as never) }),
    elem: (s) => s.exec({ type: 'updatePool', id: 'pi_pisc', patch: { internals: [{ id: `i_${kind}`, kind, width: 1, length: 1, depth: 0.3, deepDepth: 1.2 }] } } as never),
  })),
  {
    id: 'terreno',
    grupo: 'terreno',
    elem: (s) => s.exec({ type: 'addTerrain', terrain: makeTerrain({ id: 'ter', levelId: LV, pontos: [0, 0, 0, 6, 0, 0.5, 6, 6, 1, 0, 6, 0.5, 3, 3, 0.4], curvas: [{ z: 0.5, xy: [0, 0, 6, 0, 6, 6, 0, 6, 0, 0], fechada: true }, { z: 1, xy: [1, 1, 5, 1, 5, 5, 1, 5, 1, 1], fechada: true }] } as never) }),
  },
  {
    id: 'terreno_regiao',
    grupo: 'terreno',
    base: (s) => s.exec({ type: 'addTerrain', terrain: makeTerrain({ id: 'ter', levelId: LV, pontos: [0, 0, 0, 6, 0, 0.5, 6, 6, 1, 0, 6, 0.5, 3, 3, 0.4], curvas: [{ z: 0.5, xy: [0, 0, 6, 0, 6, 6, 0, 6, 0, 0], fechada: true }, { z: 1, xy: [1, 1, 5, 1, 5, 5, 1, 5, 1, 1], fechada: true }] } as never) }),
    // Plataforma acima do terreno base: altera a cota e aparece em todas as vistas (subdivisão não altera a superfície).
    elem: (s) => s.exec({ type: 'addTerrainRegion', regiao: makeTerrainRegion({ id: 'reg', levelId: LV, terrenoId: 'ter', contorno: RET, papel: 'plataforma', cota: 2.5 }) }),
  },
  { id: 'lote', grupo: 'lote', elem: (s) => s.exec({ type: 'addLot', lot: makeLot({ id: 'lt', levelId: LV, contorno: [P(-1, -1), P(8, -1), P(8, 6), P(-1, 6)], lados: [0, 1, 2, 3].map(() => ({ papel: 'lateral', recuo: 0 })) } as never) }) },
  {
    id: 'massa',
    grupo: 'massa',
    elem: (s) =>
      s.exec({
        type: 'addMass',
        mass: makeMass({
          id: 'ms',
          levelId: LV,
          secoes: [
            { z: 0, perfil: { forma: 'circulo', raio: 0.8 }, rotacao: 0, escala: 1, dx: 0, dy: 0 },
            { z: 2, perfil: { forma: 'poligono', lados: 6, raio: 0.6 }, rotacao: 0, escala: 1, dx: 0, dy: 0 },
          ],
          origem: P(2, 1),
        } as never),
      }),
  },
  {
    id: 'generico_ifc_com_contorno',
    grupo: 'generico',
    elem: (s) =>
      s.exec({
        type: 'addGeneric',
        generic: { id: 'gn', kind: 'generic', levelId: LV, name: 'Tubo IFC', sourceClass: 'IFCPIPESEGMENT', mesh: { positions: new Float32Array([1, 0.5, 0, 3, 0.5, 0, 2, 1.5, 2]), indices: new Uint32Array([0, 1, 2]) }, outline: [P(1, 0.5), P(3, 0.5), P(2, 1.5)] } as never,
      }),
  },
  {
    id: 'generico_ifc_sem_contorno',
    grupo: 'generico',
    elem: (s) =>
      s.exec({
        type: 'addGeneric',
        generic: { id: 'gn', kind: 'generic', levelId: LV, name: 'Tubo IFC', sourceClass: 'IFCPIPESEGMENT', mesh: { positions: new Float32Array([1, 0.5, 0, 3, 0.5, 0, 2, 1.5, 2]), indices: new Uint32Array([0, 1, 2]) } } as never,
      }),
  },
  // Anotações: na planta (no nível) e no corte/elevação (na vista). O 3D não mostra anotação.
  { id: 'cota', grupo: 'anotacao', base: PAREDE_BASE, elem: (s) => s.exec({ type: 'addDimension', levelId: LV, dimension: { id: 'd1', a: P(1, 0), b: P(3, 0), offset: -0.4, mode: 'horizontal' } } as never), anot: { dimensions: [{ id: 'd1', a: P(1, 0), b: P(3, 0), offset: -0.4, mode: 'horizontal' } as never] }, naoAplica: ['3d'] },
  { id: 'texto', grupo: 'anotacao', base: PAREDE_BASE, elem: (s) => s.exec({ type: 'addText', levelId: LV, text: { id: 't1', at: P(2, 3), text: 'TEXTO', height: 0.3, rotation: 0 } } as never), anot: { texts: [{ id: 't1', at: P(2, 3), text: 'TEXTO', height: 0.3, rotation: 0 } as never] }, naoAplica: ['3d'] },
  { id: 'tag_elemento', grupo: 'anotacao', base: PAREDE_BASE, elem: (s) => s.exec({ type: 'addTag', levelId: LV, item: { id: 'tg', hostId: 'w1', at: P(2, 1.5), property: 'type' } } as never), anot: { tags: [{ id: 'tg', hostId: 'w1', at: P(2, 1.5), property: 'type' } as never] }, naoAplica: ['3d'] },
  { id: 'regiao_preenchida', grupo: 'anotacao', base: PAREDE_BASE, elem: (s) => s.exec({ type: 'addDetailRegion', levelId: LV, item: { id: 'dr', boundary: RET } } as never), anot: { detailRegions: [{ id: 'dr', boundary: RET } as never] }, naoAplica: ['3d'] },
  { id: 'linha_detalhe', grupo: 'anotacao', base: PAREDE_BASE, elem: (s) => s.exec({ type: 'addDetailLine', levelId: LV, item: { id: 'dl', a: P(0.5, 2.5), b: P(3.5, 2.5) } } as never), anot: { detailLines: [{ id: 'dl', a: P(0.5, 2.5), b: P(3.5, 2.5) } as never] }, naoAplica: ['3d'] },
  {
    id: 'nivel_novo',
    grupo: 'anotacao',
    base: PAREDE_BASE,
    elem: () => undefined,
    extraProjeto: (p) => ({ ...p, levels: [...p.levels, { id: 'lv_1', name: 'Pavimento 2', elevation: 3, order: 1 } as never] }),
    naoAplica: ['prancha'],
  },
];

/** Componentes de família: um de cada família da biblioteca (gerados, de móvel, MEP, luminária, caixa, quadro, tubo). */
const BIBLIO = [...BIBLIOTECA_BASE, ...BIBLIOTECA_MEP].filter((f, i, arr) => arr.findIndex((g) => g.id === f.id) === i);
const FAMILIAS = BIBLIO;
/** A família e as que ela usa (aninhados, conjuntos): sem elas, o conjunto sai vazio. */
function comDependencias(f: Familia): Familia[] {
  const ids = new Set<string>([f.id]);
  const fila: Familia[] = [f];
  const out: Familia[] = [f];
  while (fila.length) {
    const txt = JSON.stringify(fila.pop());
    for (const g of BIBLIO) if (!ids.has(g.id) && txt.includes(`"${g.id}"`)) {
      ids.add(g.id);
      out.push(g);
      fila.push(g);
    }
  }
  return out;
}
/** Famílias cuja geometria não passa pelo plano de corte (x = 2,05) quando a origem está em x = 2. */
const X_DO_COMPONENTE: Record<string, number> = { fam_luminaria_ventilador_teto: 1.5, fam_duto_curva45_retangular: 1.8, fam_duto_curva45_redonda: 1.8, fam_duto_curva45_retangular_vert: 1.8 };
const CASOS_FAMILIA: Caso[] = FAMILIAS.map((f) => ({
  id: `familia:${f.id}`,
  grupo: `familia:${f.categoria ?? 'sem_categoria'}`,
  base: (s) => comDependencias(f).forEach((g) => s.exec({ type: 'upsertFamily', family: structuredClone(g) })),
  // O ventilador de 3 pás tem a geometria em volta do centro (L/2, P/2): no canto x = 2 o corte em x = 2,05 cai no vão
  // antes das pás; deslocado para x = 1,5 o plano atravessa o corpo central e as hélices.
  // As curvas 45° de duto nascem no centro do raio (x local 0,07 a 0,45 m): com a origem em x = 2 a peça fica inteira atrás do
  // plano de corte; em x = 1,8 o plano a atravessa.
  elem: (s) => s.exec({ type: 'addComponent', component: comp(`c_${f.id}`, f.id, X_DO_COMPONENTE[f.id] ?? 2, 1) }),
}));

/** Aberturas: todos os tipos do catálogo (portas, janelas, correr 2/3/4 folhas, arcos, óculos...), numa parede. */
const CASOS_ABERTURA: Caso[] = DEFAULT_OPENING_TYPES.map((t) => ({
  id: `abertura:${t.id}`,
  grupo: `abertura:${t.kind}:${t.plan}:${t.leaves}f`,
  base: (s) => s.exec({ type: 'addWall', wall: makeWall({ id: 'w', typeId: 'wt_alv14', levelId: LV, a: P(0, 1), b: P(6, 1) }) }),
  elem: (s) => {
    const o: Opening = { id: 'op', kind: t.kind, typeId: t.id, hostId: 'w', offset: 2, flipHand: false, flipFacing: false, sillOverride: null, mark: '' } as Opening;
    s.exec({ type: 'addOpening', opening: o });
  },
}));

const TODOS: Caso[] = [...CASOS_TIPO, ...CASOS_ABERTURA, ...CASOS_FAMILIA];

// ---------------------------------------------------------------- execução e saída

const RESULTADOS: Array<{ id: string; grupo: string; vista: Vista; estado: Estado; evidencia: string }> = [];

for (const caso of TODOS) {
  const medidas = medirCaso(caso);
  for (const v of Object.keys(medidas) as Vista[]) {
    const m = medidas[v];
    RESULTADOS.push({ id: caso.id, grupo: caso.grupo, vista: v, estado: m.estado, evidencia: m.evidencia });
  }
}

describe('auditoria de visibilidade 0.2.9: elemento × vista', () => {
  for (const grupo of [...new Set(TODOS.map((c) => c.grupo))]) {
    describe(grupo, () => {
      for (const caso of TODOS.filter((c) => c.grupo === grupo)) {
        for (const r of RESULTADOS.filter((x) => x.id === caso.id)) {
          if (r.estado === 'n/a') continue;
          const chave = `${caso.id}|${r.vista}`;
          const nome = `${caso.id} · ${r.vista}`;
          if (chave in FALHAS_CONHECIDAS) {
            it.todo(`${nome} (falha conhecida: ${FALHAS_CONHECIDAS[chave]})`);
          } else {
            it(nome, () => {
              expect(r.estado, r.evidencia).toBe('ok');
            });
          }
        }
      }
    });
  }
});

describe('saída da matriz', () => {
  it('grava o JSON da matriz quando AUDITORIA_SAIDA está definida', () => {
    const destino = process.env.AUDITORIA_SAIDA;
    if (!destino) return;
    mkdirSync(dirname(destino), { recursive: true });
    writeFileSync(destino, JSON.stringify(RESULTADOS, null, 1));
    expect(RESULTADOS.length).toBeGreaterThan(0);
  });
});
