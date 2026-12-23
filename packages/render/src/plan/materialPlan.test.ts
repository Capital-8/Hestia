import { describe, expect, it } from 'vitest';
import { ProjectStore, createEmptyProject, makeFloor, makeSlab, type Material, type Project } from '@hestia/model';
import { corPadraoCorte, corPadraoSuperficie } from './materialPlan.ts';
import { floorFills } from './floors.ts';
import { slabFills } from './slabs.ts';
import { mix } from './color.ts';
import { defaultPaint } from './style.ts';
import { LIGHT } from './types.ts';
import type { Viewport } from '../viewport.ts';

const mat = (extra: Partial<Material> = {}): Material => ({ id: 'm', name: 'M', color: '#336699', hatch: 'diagonal', gloss: 0.2, opacity: 1, cost: 0, unit: 'm2', ...extra }) as Material;
const base = { dark: false, detail: 'medium' as const };

/*
 * Auditoria dos pontos que desenham superfície VISTA e usavam a decisão de corte (ficha padrão de superfície, parte 1):
 * - CORRIGIDO: packages/render/src/plan/slabs.ts (laje em planta é superfície vista; passou a ler `graficos.superficie`).
 * - CORRIGIDO: packages/render/src/section/build.ts (além/elevação e águas de telhado já liam `corPadraoSuperficie`, mas
 *   recebiam `hachuraTipo` de corte; agora o tipo só vale no corte e as chamadas de superfície não o passam).
 * - CONFERIDOS JÁ CORRETOS: plan/floors.ts (piso), plan/ceilings.ts (forro), plan/roofs.ts (telhado) usam
 *   `corPadraoSuperficie`; plan/build.ts (paredes em planta) e section/build.ts (corte unido, aberturas) usam
 *   `corPadraoCorte`; section/terreno.ts e section/build.ts (`hatchOf` de peça cortada) são corte real; sheet/convert.ts,
 *   GPU/CPU e DXF consomem os `FillOp` já decididos, sem reler `Material.hatch`.
 */
describe('corPadraoCorte / corPadraoSuperficie', () => {
  it('sem blocos: corte mantém o cálculo antigo; superfície de material desconhecido é lisa', () => {
    const corte = corPadraoCorte(mat(), base);
    expect(corte.fundo).toBe('#336699');
    expect(corte.padrao).toEqual({ kind: 'diagonal', color: mix('#336699', '#000000', 0.45) });
    const sup = corPadraoSuperficie(mat(), base);
    expect(sup.fundo).toBe('#336699');
    expect(sup.padrao).toBeUndefined();
    expect(corPadraoCorte(mat(), { ...base, dark: true }).padrao?.color).toBe(mix('#336699', '#ffffff', 0.45));
  });
  it('a substituição de cor da vista vira a base da mistura padrão', () => {
    expect(corPadraoCorte(mat(), { ...base, paint: { color: '#ff0000' } }).padrao?.color).toBe(mix('#ff0000', '#000000', 0.45));
  });
  it('sem material: fundo de reserva e sem padrão', () => {
    expect(corPadraoCorte(undefined, base)).toEqual({ fundo: '#999999', padrao: undefined });
  });
  it('corte e superfície leem blocos diferentes', () => {
    const m = mat({ graficos: { corte: { planoDeFundo: { cor: '#111111' }, primeiroPlano: { padrao: 'cross', cor: '#222222' } }, superficie: { primeiroPlano: { padrao: 'dots' } } } });
    expect(corPadraoCorte(m, base)).toEqual({ fundo: '#111111', padrao: { kind: 'cross', color: '#222222' } });
    expect(corPadraoSuperficie(m, base)).toEqual({ fundo: '#336699', padrao: { kind: 'dots', color: mix('#336699', '#000000', 0.45) } });
  });
  it('cor custom do primeiro plano ganha da mistura; sem ela, vale a mistura', () => {
    const m = mat({ graficos: { corte: { primeiroPlano: { cor: '#abcdef' } } } });
    expect(corPadraoCorte(m, base).padrao).toEqual({ kind: 'diagonal', color: '#abcdef' });
  });
  it('o padrão do tipo do elemento vale só no corte; na superfície é ignorado', () => {
    const m = mat({ graficos: { superficie: { primeiroPlano: { padrao: 'dots' } } } });
    expect(corPadraoCorte(m, { ...base, hachuraTipo: 'gesso' }).padrao?.kind).toBe('gesso');
    expect(corPadraoSuperficie(m, { ...base, hachuraTipo: 'gesso' }).padrao?.kind).toBe('dots');
  });
  it("hachura 'none' (do material, dos gráficos ou do tipo) e nível grosseiro removem o padrão", () => {
    expect(corPadraoCorte(mat({ hatch: 'none' }), base).padrao).toBeUndefined();
    expect(corPadraoCorte(mat({ graficos: { corte: { primeiroPlano: { padrao: 'none' } } } }), base).padrao).toBeUndefined();
    expect(corPadraoSuperficie(mat(), { ...base, hachuraTipo: 'none' }).padrao).toBeUndefined();
    expect(corPadraoCorte(mat(), { ...base, detail: 'coarse' }).padrao).toBeUndefined();
  });
  it('superfície do material padrão sai com o padrão novo e o tamanho real; tipo não sobrescreve superfície', () => {
    const m = mat({ id: 'mat_madeira', hatch: 'timber' });
    const r = corPadraoSuperficie(m, { ...base, hachuraTipo: 'cross' });
    expect(r.padrao?.kind).toBe('horizontal');
    expect(r.padrao?.tamanho).toEqual({ larguraM: 0.15, alturaM: 1.2 });
    expect(r.padrao?.kind).not.toBe('timber');
  });
});

const VIEW: Viewport = { cx: 5, cy: 4, zoom: 100, width: 800, height: 600 };
const RECT = [{ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 10, y: 8 }, { x: 0, y: 8 }];

type Graficos = NonNullable<Material['graficos']>;

/** Projeto com um piso ou uma laje; o material da camada principal do tipo recebe `graficos` (editado antes de congelar o projeto). */
function projeto(tipo: 'piso' | 'laje', graficos?: Graficos): Project {
  const p0 = createEmptyProject();
  const layers = tipo === 'piso' ? p0.floorTypes.ft_unico!.layers : p0.slabTypes[Object.keys(p0.slabTypes)[0]!]!.layers;
  const camada = (tipo === 'piso' ? layers.find((l) => !(l as { membrane?: boolean }).membrane) : layers.find((l) => l.function === 'structure') ?? layers[0])!;
  if (graficos) p0.materials[camada.materialId] = { ...p0.materials[camada.materialId]!, graficos };
  const s = new ProjectStore(p0);
  if (tipo === 'piso') s.exec({ type: 'addFloor', floor: makeFloor({ id: 'f', typeId: 'ft_unico', levelId: 'lv_0', boundary: RECT }) });
  else s.exec({ type: 'addSlab', slab: makeSlab({ id: 'l', typeId: Object.keys(p0.slabTypes)[0]!, levelId: 'lv_0', boundary: RECT }) });
  return s.project;
}

describe('planta fim a fim com graficos', () => {
  // Em linha oculta a superfície é o papel; as cores dos blocos aparecem no sombreado, onde a decisão de material é a mesma.
  const sombreado = (categoria: 'floor' | 'slab') => ({ ...defaultPaint(categoria, 100), visual: 'shaded' as const });
  it('piso usa graficos.superficie (fundo e padrão); graficos.corte não interfere', () => {
    const antes = floorFills(projeto('piso'), 'lv_0', LIGHT, false, 'medium', VIEW, undefined, sombreado('floor')).fills[0]!;
    const p = projeto('piso', { superficie: { planoDeFundo: { cor: '#102030' }, primeiroPlano: { padrao: 'cross', cor: '#405060' } }, corte: { planoDeFundo: { cor: '#ff00ff' } } });
    const dep = floorFills(p, 'lv_0', LIGHT, false, 'medium', VIEW, undefined, sombreado('floor')).fills[0]!;
    expect(dep.color).not.toBe(antes.color);
    expect(dep.color).toBe('#102030');
    expect(dep.hatch).toMatchObject({ kind: 'cross', color: '#405060' });
  });
  it('laje vista em planta usa graficos.superficie; graficos.corte não interfere', () => {
    const p = projeto('laje', { superficie: { planoDeFundo: { cor: '#102030' }, primeiroPlano: { padrao: 'dots', cor: '#405060' } }, corte: { planoDeFundo: { cor: '#ff00ff' } } });
    const f = slabFills(p, 'lv_0', LIGHT, false, 'medium', VIEW, undefined, sombreado('slab')).fills[0]!;
    expect(f.color).toBe('#102030');
    expect(f.hatch).toMatchObject({ kind: 'dots', color: '#405060' });
  });
  it('projeto salvo sem graficos desenha a superfície nova (madeira no piso não usa timber)', () => {
    const p0 = createEmptyProject();
    expect(p0.materials.mat_madeira!.graficos).toBeUndefined();
    const s = new ProjectStore(p0);
    s.exec({ type: 'addFloor', floor: makeFloor({ id: 'f', typeId: 'ft_madeira', levelId: 'lv_0', boundary: RECT }) });
    const f = floorFills(s.project, 'lv_0', LIGHT, false, 'medium', VIEW, undefined, sombreado('floor')).fills[0]!;
    expect(f.hatch?.kind).toBe('horizontal');
    expect(f.hatch?.kind).not.toBe('timber');
  });
});
