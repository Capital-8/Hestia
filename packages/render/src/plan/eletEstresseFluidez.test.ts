import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { computeSection, resolveLevel, type ResolvedLevel } from '@hestia/engine';
import {
  ID_QUADRO_ELETRICO,
  createEmptyProject,
  familiaDaBiblioteca,
  makeLevel,
  makeWall,
  type Component,
  type Id,
  type ModuloQuadro,
  type Project,
} from '@hestia/model';
import { panBy, zoomAt, type Viewport } from '../viewport.ts';
import { PlanFrame, planFrameUpdateOf, type PlanFrameUpdate, type PlanViewState } from './planFrame.ts';
import { buildPlanDrawList, type PlanInput } from './build.ts';
import { LIGHT } from './types.ts';
import { SectionFrame, type SectionFrameInput } from '../section/frame.ts';
import { ModelScene, type Scene3DOptions } from '../model3d/scene3d.ts';

/*
 * Estresse de desenho (CPU pura, sem navegador) da elétrica e do preventivo:
 * - cena combinada grande nos 3 pavimentos (500 pontos mistos, 100 quadros de 54 módulos, 300 luminárias de 6 tipos,
 *   200 caixas, 1.000 m de eletroduto/eletrocalha com curvas e 300 itens do preventivo);
 * - planta em cada nível e corte/elevação abertos ao mesmo tempo, com sequência de matrizes de vista (pan/zoom):
 *   mede o tempo de planejar cada quadro e conta geometria/seleção/lista do corte refeitas;
 * - cache quente: pan/zoom < 40 ms, sem refazer a geometria da planta, a lista do corte ou a malha 3D;
 * - variantes: corte com plano deslocado, visibilidade por disciplina ligada/desligada e alternância 2D/3D;
 * - desenho da planta em n e 4n (razão < 6) para não deixar passar laço quadrático.
 *
 * Orçamentos literais; tempos por mediana de repetições. Saída `[estresse-render-tabela] {...}` para o relatório.
 */

const NIVEIS: ReadonlyArray<readonly [Id, number]> = [['lv_0', 0], ['lv_1', 3.2], ['lv_2', 6.4]];
const ORCAMENTO_VISTA_MS = 40;
const RAZAO_MAX_QUADRATICA = 6;
const VIEW0: Viewport = { cx: 32, cy: 25, zoom: 50, width: 1280, height: 800 };
const VIEW_CORTE: Viewport = { cx: 25, cy: 3, zoom: 60, width: 1280, height: 800 };

const PONTOS = [
  'fam_tomada_2p_t', 'fam_tomada_piso', 'fam_interruptor_simples', 'fam_interruptor_paralelo',
  'fam_interruptor_tomada', 'fam_tomada_tv', 'fam_tomada_dados', 'fam_tomada_telefone',
  'fam_botao_campainha_parede', 'fam_campainha', 'fam_minuteria', 'fam_saida_som_teto',
] as const;
const LUMINARIAS = [
  'fam_luminaria_plafon_redondo', 'fam_luminaria_painel_led_quadrado', 'fam_luminaria_spot_embutido',
  'fam_luminaria_spot_trilho', 'fam_luminaria_pendente', 'fam_luminaria_arandela',
] as const;
const CAIXAS = ['fam_caixa_4x2', 'fam_caixa_4x4', 'fam_caixa_octogonal', 'fam_caixa_passagem', 'fam_caixa_passagem_piso'] as const;
const PREVENTIVO = [
  'fam_inc_extintor_pqs', 'fam_inc_extintor_co2', 'fam_inc_placa_saida', 'fam_inc_placa_extintor',
  'fam_inc_detector_fumaca', 'fam_inc_detector_temperatura', 'fam_inc_hidrante_abrigo', 'fam_inc_hidrante_mangotinho',
] as const;
const FAMILIAS_CENA = [
  ...PONTOS, ...LUMINARIAS, ...CAIXAS, ...PREVENTIVO,
  'fam_eletroduto_rigido', 'fam_eletrocalha_reta', 'fam_eletroduto_curva90', 'fam_eletrocalha_curva',
  ID_QUADRO_ELETRICO,
] as const;
const MODULOS_54: ModuloQuadro[] = Array.from({ length: 54 }, (_, i) => ({
  id: `m${i + 1}`, tipo: i === 0 ? 'GERAL' : '1P', polos: i === 0 ? 3 : 1, corrente: i === 0 ? 63 : 16,
}));

type LinhaRender = { cena: string; operacao: string; ms: number; orcamentoMs: number; aprovado: boolean; nota?: string };
const TABELA: LinhaRender[] = [];
const registar = (cena: string, operacao: string, ms: number, orcamentoMs: number, nota?: string): void => {
  TABELA.push({ cena, operacao, ms: Math.round(ms * 100) / 100, orcamentoMs, aprovado: Number.isFinite(ms) && ms < orcamentoMs, ...(nota ? { nota } : {}) });
};
const mediana = (xs: readonly number[]): number => {
  const s = [...xs].sort((a, b) => a - b);
  return s[Math.floor(s.length / 2)] ?? 0;
};

function baseCena(nome: string, fams: readonly string[]): { p: Project; order: number } {
  const p = createEmptyProject(nome);
  p.levels = NIVEIS.map(([id, elevation], i) => makeLevel({ id, name: `Pavimento ${i + 1}`, elevation }));
  p.componentFamilies = {};
  for (const id of fams) {
    const f = familiaDaBiblioteca(id);
    if (!f) throw new Error(`família ausente: ${id}`);
    p.componentFamilies[id] = structuredClone(f);
  }
  let order = 1;
  for (const [lv] of NIVEIS) {
    const anel = [{ x: -2, y: -2 }, { x: 72, y: -2 }, { x: 72, y: 56 }, { x: -2, y: 56 }];
    anel.forEach((a, i) => {
      const w = makeWall({ id: `w_${lv}_${i}`, typeId: 'wt_alv14', levelId: lv, a, b: anel[(i + 1) % 4]!, height: 2.8 });
      p.elements[w.id] = { ...w, order: order++ };
    });
  }
  return { p, order };
}

function cenaCombinada(): { p: Project; idsPorCategoria: Record<string, Id[]>; porNivel: Record<Id, Id[]> } {
  const { p } = baseCena('estresse-render-combinada', FAMILIAS_CENA);
  let order = 100;
  const idsPorCategoria: Record<string, Id[]> = { pontos: [], quadros: [], luminarias: [], caixas: [], conduites: [], preventivo: [] };
  const porNivel: Record<Id, Id[]> = { lv_0: [], lv_1: [], lv_2: [] };
  const add = (categoria: string, id: string, familyId: string, i: number, extra: Partial<Component> = {}): void => {
    const f = p.componentFamilies![familyId]!;
    const levelId = NIVEIS[i % 3]![0];
    const k = Math.floor(i / 3);
    const x = 1 + (k % 32) * 2;
    const y = 1 + (Math.floor(k / 32) % 24) * 2;
    const c: Component = {
      id, kind: 'component', familyId, typeId: f.tipoPadrao ?? f.tipos[0]?.id ?? null,
      levelId, order: order++, x, y, z: 0, rotation: 0, mirrored: false, mark: id, ...extra,
    };
    p.elements[id] = c;
    idsPorCategoria[categoria]!.push(id);
    porNivel[levelId]!.push(id);
  };
  for (let i = 0; i < 500; i++) add('pontos', `p${i}`, PONTOS[i % PONTOS.length]!, i);
  for (let i = 0; i < 100; i++) {
    const values = { modulosDIN: 54, montagem: 'embutir', mostrarInterior: i === 0, anguloPorta: i === 0 ? 90 : 0, ladoDobradica: i % 2 === 0 ? 'direita' : 'esquerda', portaTransparente: i % 5 === 0, anguloEspelho: 0, ladoEspelho: i % 7 === 0 ? 'superior' : 'lateral' };
    add('quadros', `q${i}`, ID_QUADRO_ELETRICO, i, { typeId: 'dn20', modulos: MODULOS_54, values });
  }
  for (let i = 0; i < 300; i++) add('luminarias', `l${i}`, LUMINARIAS[i % LUMINARIAS.length]!, i);
  for (let i = 0; i < 200; i++) add('caixas', `x${i}`, CAIXAS[i % CAIXAS.length]!, i);
  // 1.000 m retos (250 × 3 m + 125 × 2 m) + 75 curvas: eletroduto e eletrocalha (bandeja).
  for (let i = 0; i < 375; i++) {
    const familyId = i % 2 === 0 ? 'fam_eletroduto_rigido' : 'fam_eletrocalha_reta';
    const L = i < 250 ? 3000 : 2000;
    const values = familyId === 'fam_eletroduto_rigido' ? { L, DN: 20 } : { L, DN: 100 };
    add('conduites', `e${i}`, familyId, i, { values, inclinacao: [Math.PI / 2, 0] });
  }
  for (let i = 0; i < 75; i++) {
    const familyId = i % 2 === 0 ? 'fam_eletroduto_curva90' : 'fam_eletrocalha_curva';
    add('conduites', `ec${i}`, familyId, 375 + i, { inclinacao: [Math.PI / 2, 0] });
  }
  for (let i = 0; i < 300; i++) add('preventivo', `v${i}`, PREVENTIVO[i % PREVENTIVO.length]!, i);
  return { p, idsPorCategoria, porNivel };
}

const NULL_SINK = { setSlot: (): void => {}, setBackground: (): void => {} };

function estadoPlanta(p: Project, levelId: Id, v: Viewport, extra: Partial<PlanViewState> = {}): PlanViewState {
  return {
    project: p,
    version: 1,
    levelId,
    v,
    theme: LIGHT,
    dark: false,
    gpu: false,
    showGrid: false,
    showUnderlay: false,
    showRoofProjection: false,
    thinLines: false,
    selection: [],
    hover: null,
    preview: [],
    inference: null,
    resolve: (id) => resolveLevel(p, id, new Map()),
    ...extra,
  };
}

function inputPlanta(p: Project, levelId: Id, v: Viewport): PlanInput {
  return {
    project: p, levelId, resolved: resolveLevel(p, levelId, new Map()), below: null, viewport: v,
    theme: LIGHT, dark: false, selection: [], hover: null, preview: [], inference: null, showGrid: false,
  };
}

function contador(): { g: number; o: number; h: number; l: number } {
  return { g: 0, o: 0, h: 0, l: 0 };
}
function contarUpdate(u: PlanFrameUpdate, c: ReturnType<typeof contador>): PlanFrameUpdate {
  return {
    ...u,
    geometry: () => { c.g++; return u.geometry(); },
    overlay: () => { c.o++; return u.overlay(); },
    ...(u.hover ? { hover: () => { c.h++; return u.hover!(); } } : {}),
    ...(u.live ? { live: () => { c.l++; return u.live!(); } } : {}),
  };
}

function sequenciaDeVistas(n = 10): Viewport[] {
  const out: Viewport[] = [];
  let v = VIEW0;
  for (let i = 0; i < n; i++) {
    v = panBy(v, i % 2 === 0 ? 18 : -14, i % 3 === 0 ? 10 : -7);
    if (i % 3 === 1) v = zoomAt(v, { x: v.width * 0.55, y: v.height * 0.45 }, i % 2 ? 1.01 : 0.995);
    out.push(v);
  }
  return out;
}

describe('estresse de fluidez do desenho elétrico e do preventivo (CPU)', () => {
  it('planta, corte e elevação em 3 níveis: pan/zoom reaproveitam o cache e planejam cada quadro abaixo de 40 ms', () => {
    const { p, idsPorCategoria, porNivel } = cenaCombinada();
    const total = Object.values(p.elements).filter((e) => e.kind === 'component').length;
    expect(total).toBe(500 + 100 + 300 + 200 + 450 + 300);
    expect(idsPorCategoria.pontos).toHaveLength(500);
    expect(idsPorCategoria.quadros!.every((id) => (p.elements[id] as Component).modulos?.length === 54)).toBe(true);
    expect(p.levels.map((l) => l.elevation)).toEqual([0, 3.2, 6.4]);

    // Primeiro quadro de cada nível: monta a geometria uma vez e registra o custo frio.
    const frames = new Map<Id, { frame: PlanFrame; cont: ReturnType<typeof contador>; projeto: Project }>();
    const frios: number[] = [];
    for (const [levelId] of NIVEIS) {
      const frame = new PlanFrame(NULL_SINK);
      const cont = contador();
      const estado = estadoPlanta(p, levelId, VIEW0);
      const t0 = performance.now();
      frame.update(contarUpdate(planFrameUpdateOf(estado), cont));
      frios.push(performance.now() - t0);
      expect(cont.g).toBe(1);
      expect(cont.o).toBe(1);
      frames.set(levelId, { frame, cont, projeto: p });
    }
    // units-ok: diagnóstico de desempenho (ms)
    console.log(`[estresse-render-frio] planta 3 níveis fria: ${frios.map((m) => m.toFixed(1)).join('/')} ms`);

    // Corte e elevação abertos ao mesmo tempo: uma lista cada, reaproveitada em pan/zoom.
    const linhaCorte = { a: { x: 32, y: -4 }, b: { x: 32, y: 60 }, depth: 120 };
    const linhaElev = { a: { x: -6, y: -6 }, b: { x: 78, y: -6 }, depth: 140 };
    const resultCorte = computeSection(p, linhaCorte);
    const resultElev = computeSection(p, linhaElev);
    const inputCorte: SectionFrameInput = { project: p, version: 1, sectionId: 'corte_estresse', section: resultCorte, theme: LIGHT, dark: false, showGrid: false };
    const inputElev: SectionFrameInput = { project: p, version: 1, sectionId: 'elev_estresse', section: resultElev, theme: LIGHT, dark: false, showGrid: false };
    const corte = new SectionFrame();
    const elev = new SectionFrame();
    const tCorte = performance.now();
    const dlCorte = corte.drawList(inputCorte, VIEW_CORTE, true);
    const msCorteFrio = performance.now() - tCorte;
    const tElev = performance.now();
    const dlElev = elev.drawList(inputElev, VIEW_CORTE, true);
    const msElevFrio = performance.now() - tElev;
    expect(dlCorte.fills.length + dlCorte.strokes.length).toBeGreaterThan(0);
    expect(dlElev.fills.length + dlElev.strokes.length).toBeGreaterThan(0);
    expect(corte.stats()).toMatchObject({ builds: 1, reuses: 0 });
    expect(elev.stats()).toMatchObject({ builds: 1, reuses: 0 });

    // Sequência de matrizes de vista: dois caixas (3 níveis) alternados com corte e elevação abertos.
    const vistas = sequenciaDeVistas(12);
    const temposPlanta: number[] = [];
    const temposCorte: number[] = [];
    const temposElev: number[] = [];
    const temposTotal: number[] = [];
    for (let i = 0; i < vistas.length; i++) {
      const v = vistas[i]!;
      const levelId = NIVEIS[i % 3]![0];
      const f = frames.get(levelId)!;
      let t0 = performance.now();
      f.frame.update(contarUpdate(planFrameUpdateOf(estadoPlanta(p, levelId, v)), f.cont));
      const tp = performance.now() - t0;
      t0 = performance.now();
      expect(corte.drawList(inputCorte, v, true)).toBe(dlCorte);
      const tc = performance.now() - t0;
      t0 = performance.now();
      expect(elev.drawList(inputElev, v, true)).toBe(dlElev);
      const te = performance.now() - t0;
      temposPlanta.push(tp);
      temposCorte.push(tc);
      temposElev.push(te);
      temposTotal.push(tp + tc + te);
    }
    for (const f of frames.values()) {
      expect(f.cont.g, 'pan/zoom não pode refazer a geometria da planta').toBe(1);
      expect(f.cont.o, 'pan/zoom não pode refazer a seleção da planta').toBe(1);
    }
    expect(corte.stats()).toMatchObject({ builds: 1, reuses: vistas.length });
    expect(elev.stats()).toMatchObject({ builds: 1, reuses: vistas.length });

    const medPlanta = mediana(temposPlanta);
    const medCorte = mediana(temposCorte);
    const medElev = mediana(temposElev);
    const medTotal = mediana(temposTotal);
    registar('planta 3 níveis', 'pan/zoom (quadro)', medPlanta, ORCAMENTO_VISTA_MS, 'geometria 1x');
    registar('corte + elevação', 'pan/zoom (quadro)', Math.max(medCorte, medElev), ORCAMENTO_VISTA_MS, 'listas 1x');
    registar('planta + corte + elevação', 'quadro alternado', medTotal, ORCAMENTO_VISTA_MS * 3, 'cache quente');
    // units-ok: diagnóstico de desempenho (ms)
    console.log(`[estresse-render-vistas] planta=${medPlanta.toFixed(2)} ms corte=${medCorte.toFixed(2)} ms elevação=${medElev.toFixed(2)} ms total=${medTotal.toFixed(2)} ms; frio planta=${frios.map((x) => x.toFixed(1)).join('/')} corte=${msCorteFrio.toFixed(1)} elevação=${msElevFrio.toFixed(1)} ms`);
    expect(medPlanta).toBeLessThan(ORCAMENTO_VISTA_MS);
    expect(medCorte).toBeLessThan(ORCAMENTO_VISTA_MS);
    expect(medElev).toBeLessThan(ORCAMENTO_VISTA_MS);
    expect(medTotal).toBeLessThan(ORCAMENTO_VISTA_MS * 3);
    expect(porNivel.lv_0!.length + porNivel.lv_1!.length + porNivel.lv_2!.length).toBe(total);
  }, 180_000);

  it('corte com plano deslocado refaz só a lista do corte; visibilidade por disciplina ligada/desligada refaz só o necessário', () => {
    const { p, porNivel } = cenaCombinada();
    const framePlanta = new PlanFrame(NULL_SINK);
    const cont = contador();
    const base = estadoPlanta(p, 'lv_0', VIEW0);
    framePlanta.update(contarUpdate(planFrameUpdateOf(base), cont));
    expect(cont.g).toBe(1);
    const pan = panBy(VIEW0, 20, 0);
    framePlanta.update(contarUpdate(planFrameUpdateOf(estadoPlanta(p, 'lv_0', pan)), cont));
    expect(cont.g).toBe(1);

    // Visibilidade: ocultar os itens do preventivo no nível 0 muda a chave uma vez; pan/zoom seguintes não refazem.
    const preventivoLv0 = porNivel.lv_0!.filter((id) => (p.elements[id] as Component).familyId.startsWith('fam_inc_'));
    expect(preventivoLv0.length).toBeGreaterThan(0);
    const oculto = new Set<Id>(preventivoLv0);
    framePlanta.update(contarUpdate(planFrameUpdateOf(estadoPlanta(p, 'lv_0', pan, { hidden: oculto })), cont));
    expect(cont.g).toBe(2);
    framePlanta.update(contarUpdate(planFrameUpdateOf(estadoPlanta(p, 'lv_0', panBy(pan, 10, 4), { hidden: oculto })), cont));
    expect(cont.g).toBe(2);
    framePlanta.update(contarUpdate(planFrameUpdateOf(estadoPlanta(p, 'lv_0', pan, { hidden: new Set<Id>() })), cont));
    expect(cont.g).toBe(3);
    // Meio-tom da disciplina: mesma regra, uma reconstrução só quando o conjunto muda.
    const meio = new Set<Id>(preventivoLv0.slice(0, 20));
    framePlanta.update(contarUpdate(planFrameUpdateOf(estadoPlanta(p, 'lv_0', pan, { halftone: meio })), cont));
    expect(cont.g).toBe(4);
    framePlanta.update(contarUpdate(planFrameUpdateOf(estadoPlanta(p, 'lv_0', panBy(pan, -8, 6), { halftone: meio })), cont));
    expect(cont.g).toBe(4);

    // Corte com plano deslocado: o resultado novo tem identidade própria e refaz a lista uma vez; pan/zoom antes e depois reaproveitam.
    const corte = new SectionFrame();
    const linhaA = { a: { x: 26, y: -4 }, b: { x: 26, y: 60 }, depth: 120 };
    const linhaB = { a: { x: 38, y: -4 }, b: { x: 38, y: 60 }, depth: 120 };
    const secA = computeSection(p, linhaA);
    const secB = computeSection(p, linhaB);
    const baseA: SectionFrameInput = { project: p, version: 1, sectionId: 'corte_plano', section: secA, theme: LIGHT, dark: false, showGrid: false };
    const dlA = corte.drawList(baseA, VIEW_CORTE, true);
    expect(corte.drawList(baseA, panBy(VIEW_CORTE, 10, 5), true)).toBe(dlA);
    expect(corte.stats()).toMatchObject({ builds: 1, reuses: 1 });
    const baseB: SectionFrameInput = { ...baseA, section: secB };
    const dlB = corte.drawList(baseB, VIEW_CORTE, true);
    expect(dlB).not.toBe(dlA);
    expect(corte.stats()).toMatchObject({ builds: 2, reuses: 1 });
    expect(corte.drawList(baseB, zoomAt(VIEW_CORTE, { x: 400, y: 300 }, 1.2), true)).toBe(dlB);
    expect(corte.stats()).toMatchObject({ builds: 2, reuses: 2 });
    // units-ok: diagnóstico de desempenho (ms)
    console.log(`[estresse-render-variantes] plano deslocado: builds=${corte.stats().builds} reuses=${corte.stats().reuses}; visibilidade: geometria=${cont.g}`);
    expect(cont.g).toBe(4);
  }, 180_000);

  it('vistas 2D/3D alternadas: a cena 3D reaproveita as malhas por nível e alternar com a planta não refaz o desenho', () => {
    const { p } = cenaCombinada();
    const levels = p.levels.map((l) => resolveLevel(p, l.id, new Map())) as ResolvedLevel[];
    const opt: Scene3DOptions = { edges: false, shadows: false, dark: false, semArestas: true };
    const cena = new ModelScene({ tetoMalhasBytes: 512 * 2 ** 20 });
    const t0 = performance.now();
    cena.update(p, levels, opt);
    const msFrio = performance.now() - t0;
    const gruposDe = (): THREE.Object3D[] => {
      const modelo = cena.scene.children.find((c): c is THREE.Group => c instanceof THREE.Group)!;
      return modelo.children.filter((c) => c.userData.levelId !== undefined);
    };
    const antes = gruposDe();
    expect(antes).toHaveLength(3);

    // Alterna planta (pan/zoom) e cena 3D (mesmo projeto): a cena 3D não remonta malha por nível.
    const framePlanta = new PlanFrame(NULL_SINK);
    const cont = contador();
    let v = VIEW0;
    const tempos2d: number[] = [];
    const tempos3d: number[] = [];
    for (let i = 0; i < 10; i++) {
      v = panBy(v, i % 2 === 0 ? 15 : -12, i % 3 === 0 ? 8 : -5);
      let t = performance.now();
      framePlanta.update(contarUpdate(planFrameUpdateOf(estadoPlanta(p, 'lv_0', v)), cont));
      tempos2d.push(performance.now() - t);
      t = performance.now();
      cena.update(p, levels, opt);
      tempos3d.push(performance.now() - t);
      expect(gruposDe().every((g, k) => g === antes[k])).toBe(true);
    }
    const med2d = mediana(tempos2d);
    const med3d = mediana(tempos3d);
    registar('planta 3 níveis', 'alternância 2D (quadro)', med2d, ORCAMENTO_VISTA_MS, 'geometria 1x');
    registar('cena 3D combinada', 'alternância 3D (cena reutilizada)', med3d, ORCAMENTO_VISTA_MS, 'malhas por nível 1x');
    // units-ok: diagnóstico de desempenho (ms)
    console.log(`[estresse-render-2d3d] 2D=${med2d.toFixed(2)} ms, 3D=${med3d.toFixed(2)} ms; 3D frio=${msFrio.toFixed(1)} ms; geometria planta=${cont.g}`);
    expect(cont.g).toBe(1);
    expect(med2d).toBeLessThan(ORCAMENTO_VISTA_MS);
    expect(med3d).toBeLessThan(ORCAMENTO_VISTA_MS);
  }, 180_000);

  it('não deixa laço quadrático no desenho da planta: 4n/n abaixo de 6 e planejamento quente constante', () => {
    const cenaPontos = (n: number): Project => {
      const { p } = baseCena('estresse-render-on2', [...PONTOS]);
      p.levels = p.levels.slice(0, 1);
      p.levels[0] = makeLevel({ id: 'lv_0', name: 'Térreo', elevation: 0 });
      p.elements = Object.fromEntries(Object.entries(p.elements).filter(([, e]) => !('levelId' in e) || e.levelId === 'lv_0'));
      let order = 100;
      for (let i = 0; i < n; i++) {
        const id = `p${i}`;
        p.elements[id] = {
          id, kind: 'component', familyId: PONTOS[i % PONTOS.length]!, typeId: null, levelId: 'lv_0',
          order: order++, x: 1 + (i % 25) * 1.5, y: 1 + Math.floor(i / 25) * 1.5,
          z: 0, rotation: 0, mirrored: false, mark: id,
        };
      }
      return p;
    };
    const medir = (n: number) => {
      const p = cenaPontos(n);
      const estado = estadoPlanta(p, 'lv_0', VIEW0);
      const desenho: number[] = [];
      for (let r = 0; r < 3; r++) {
        const t0 = performance.now();
        const ops = buildPlanDrawList(inputPlanta(p, 'lv_0', VIEW0));
        desenho.push(performance.now() - t0);
        expect(ops.strokes.length + ops.fills.length).toBeGreaterThan(0);
      }
      const frame = new PlanFrame(NULL_SINK);
      const cont = contador();
      frame.update(contarUpdate(planFrameUpdateOf(estado), cont));
      const quente: number[] = [];
      let v = VIEW0;
      for (let r = 0; r < 8; r++) {
        v = panBy(v, 12, 6);
        const t0 = performance.now();
        frame.update(contarUpdate(planFrameUpdateOf(estadoPlanta(p, 'lv_0', v)), cont));
        quente.push(performance.now() - t0);
      }
      return { desenho: mediana(desenho), quente: mediana(quente) };
    };
    medir(125);
    const n = medir(125);
    const q = medir(500);
    const razaoDesenho = q.desenho / Math.max(n.desenho, 1e-6);
    const razaoQuente = q.quente / Math.max(n.quente, 1e-6);
    // units-ok: diagnóstico de desempenho (razão adimensional e ms)
    console.log(`[estresse-render-on2] n=${JSON.stringify(n)} 4n=${JSON.stringify(q)} razão desenho=${razaoDesenho.toFixed(2)} quente=${razaoQuente.toFixed(2)}`);
    registar('planta (n=125)', 'desenho frio', n.desenho, 5_000, 'razão 4n/n < 6');
    registar('planta (n=500)', 'desenho frio', q.desenho, 5_000, 'razão 4n/n < 6');
    expect(razaoDesenho).toBeLessThan(RAZAO_MAX_QUADRATICA);
    expect(razaoQuente).toBeLessThan(RAZAO_MAX_QUADRATICA);
  }, 180_000);

  it('tabela de orçamento do desenho: nenhuma linha reprovada', () => {
    const reprovadas = TABELA.filter((l) => !l.aprovado);
    // units-ok: diagnóstico de desempenho (ms)
    console.log(`[estresse-render-resumo] ${TABELA.length} medidas, ${reprovadas.length} reprovadas`);
    console.log(`[estresse-render-tabela] ${JSON.stringify(TABELA)}`);
    expect(reprovadas, JSON.stringify(reprovadas.slice(0, 5))).toEqual([]);
  });
});
