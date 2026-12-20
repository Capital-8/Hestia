import { beforeEach, describe, expect, it } from 'vitest';
import { diagnosticarRede, trechoDeTubo } from '@hestia/engine';
import {
  createEmptyProject,
  defaultUnits,
  familiaDaBiblioteca,
  isComponent,
  makeLevel,
  ProjectStore,
  type Component,
  type Familia,
} from '@hestia/model';
import { extremosDoTuboAbs } from './tuboGeometria.ts';
import { encaixarNaGuia3d, guiasSegmentos3d, projetarRaioNoEixo, textoCotaAbsoluta3d, textoGuiaSnap } from './tuboEixo3dGuias.ts';
import { opcoesTubo } from './tuboTool.ts';
import { estatisticasCacheTraco3d, zerarEstatisticasCacheTraco3d } from './traco3d.ts';
import { makeEnv, tool } from './testEnv.ts';
import type { PointerInfo, Raio3DInfo, Tela3DInfo } from './types.ts';

const FAMILIA = 'fam_pvc_soldavel_tubo_corte';
const U = defaultUnits('pt');

const raio = (origem: readonly [number, number, number], direcao: readonly [number, number, number]): Raio3DInfo => ({ origem, direcao });

/** Tela orto frontal de teste: X em 100 + x*10 px, Z em 300 - z*10 px (Y fica na profundidade). */
const telaFrontal = (cursorPx: readonly [number, number]): Tela3DInfo => ({
  cursorPx,
  metrosPorPixel: () => 0.1,
  projetar: (p) => [100 + p[0] * 10, 300 - p[2] * 10],
});

const ptr3d = (origem: readonly [number, number, number], direcao: readonly [number, number, number], extra: Partial<PointerInfo> = {}): PointerInfo => ({
  raw: { x: origem[0], y: origem[1] },
  shift: false,
  ctrl: false,
  alt: false,
  ray3d: { origem, direcao },
  ...extra,
});

function ambiente(levelId = 'lv_0') {
  const store = new ProjectStore(createEmptyProject('tubo-vertical'));
  store.exec({ type: 'upsertLevel', level: makeLevel({ id: 'lv_1', name: 'Pavimento 2', elevation: 3 }) });
  store.exec({ type: 'upsertLevel', level: makeLevel({ id: 'lv_2', name: 'Pavimento 3', elevation: 5.8 }) });
  const ctx = makeEnv(store, { levelId });
  ctx.env.options().componentFamilyId = FAMILIA;
  const t = tool('tubo', ctx.env);
  return { ctx, t };
}

const comps = (ctx: ReturnType<typeof makeEnv>): Component[] => Object.values(ctx.store.project.elements).filter(isComponent);
const tubos = (ctx: ReturnType<typeof makeEnv>): Component[] => comps(ctx).filter((c) => c.familyId === FAMILIA);
const dicas = (t: ReturnType<typeof tool>): string =>
  (t.preview3d?.() ?? []).map((s) => s.label).filter((s): s is string => Boolean(s)).join(' ');

interface TracadoVertical {
  verticalAtivo(): boolean;
  alturaVerticalAtualM(): number;
  aplicarAltura(delta: number): boolean;
  alternarVertical(ativo?: boolean): boolean;
}

beforeEach(() => {
  opcoesTubo.dn = 25;
  opcoesTubo.z = 0;
  opcoesTubo.declividade = 0;
  opcoesTubo.modoCota = 'subir_primeiro';
});

describe('guias de eixo 3D — projeção raio↔eixo e encaixe a 10 px', () => {
  it('projeta o raio no eixo: reta que cruza e reta obliqua (mínima distância raio↔eixo)', () => {
    const cruza = projetarRaioNoEixo(raio([5, 2, 2], [-1, 0, 0]), [1, 2, 0], 'z');
    expect(cruza.ponto).toEqual([1, 2, 2]);
    expect(cruza.parametro).toBeCloseTo(2, 9);
    expect(cruza.distancia).toBeCloseTo(0, 9);
    const obliqua = projetarRaioNoEixo(raio([0, 0, 5], [1, 0, 0]), [1, 2, 0], 'z');
    expect(obliqua.ponto).toEqual([1, 2, 5]);
    expect(obliqua.parametro).toBeCloseTo(5, 9);
    expect(obliqua.distancia).toBeCloseTo(2, 9);
  });

  it('encaixa na guia vertical a 9 px e solta a 11 px, com o rótulo Vertical e a cota relativa', () => {
    const inicio: [number, number, number] = [0, 0, 0];
    const dentro = encaixarNaGuia3d({
      inicioAbs: inicio,
      raio: raio([0.9, 0, 5], [-1, 0, 0]),
      tela: telaFrontal([109, 250]),
      lang: 'pt',
      units: U,
    });
    expect(dentro).not.toBeNull();
    expect(dentro!.eixo).toBe('z');
    expect(dentro!.pontoAbs[0]).toBeCloseTo(0, 9);
    expect(dentro!.pontoAbs[1]).toBeCloseTo(0, 9);
    expect(dentro!.pontoAbs[2]).toBeCloseTo(5, 9);
    expect(dentro!.deslocamento).toBeCloseTo(5, 9);
    expect(dentro!.rotulo).toBe('Vertical · +5,00 m');

    const fora = encaixarNaGuia3d({
      inicioAbs: inicio,
      raio: raio([1.1, 0, 5], [-1, 0, 0]),
      tela: telaFrontal([111, 250]),
      lang: 'pt',
      units: U,
    });
    expect(fora).toBeNull();
  });

  it('vale para os três eixos e dá prioridade a Z quando ambíguo', () => {
    const inicio: [number, number, number] = [0, 0, 0];
    // Perto do X (guia horizontal na tela): afastado da vertical e de Y.
    const noX = encaixarNaGuia3d({
      inicioAbs: inicio,
      raio: raio([5, 0.1, 0], [0, -1, 0]),
      tela: telaFrontal([150, 301]),
      lang: 'pt',
      units: U,
    });
    expect(noX?.eixo).toBe('x');
    expect(noX?.rotulo).toBe('Eixo X · +5,00 m');
    // Perto da origem ao mesmo tempo das guias X e Z: Z vence.
    const ambiguo = encaixarNaGuia3d({
      inicioAbs: inicio,
      raio: raio([3, 0, 0.2], [-1, 0, 0]),
      tela: telaFrontal([102, 298]),
      lang: 'pt',
      units: U,
    });
    expect(ambiguo?.eixo).toBe('z');
    expect(ambiguo?.pontoAbs[2]).toBeCloseTo(0.2, 9);
  });

  it('desenha as guias: Z para cima e para baixo, X e Y mais finas e com rótulo', () => {
    const segs = guiasSegmentos3d([1, 2, 3], 'pt');
    const z = segs.filter((s) => s.eixo === 'z');
    expect(z).toHaveLength(2);
    expect(z.some((s) => s.b[2] > 3 + 10)).toBe(true);
    expect(z.some((s) => s.b[2] < 3 - 10)).toBe(true);
    expect(segs.filter((s) => s.eixo === 'x')).toHaveLength(1);
    expect(segs.filter((s) => s.eixo === 'y')).toHaveLength(1);
    expect(segs.every((s) => s.fina === true)).toBe(true);
    expect(segs.map((s) => s.label)).toContain('Vertical');
    expect(segs.map((s) => s.label)).toContain('Eixo X');
    expect(segs.map((s) => s.label)).toContain('Eixo Y');
  });

  it('mostra a cota final absoluta e o pavimento atingido', () => {
    const store = new ProjectStore(createEmptyProject('cotas'));
    store.exec({ type: 'upsertLevel', level: makeLevel({ id: 'lv_1', name: 'Pavimento 2', elevation: 3 }) });
    store.exec({ type: 'upsertLevel', level: makeLevel({ id: 'lv_2', name: 'Pavimento 3', elevation: 5.8 }) });
    const txt = textoCotaAbsoluta3d(store.project, 6.1, 'pt');
    expect(txt).toContain('Cota 6,10 m');
    expect(txt).toContain('Pavimento 3');
    expect(textoGuiaSnap('z', -1.5, 'pt', U)).toBe('Vertical · -1,50 m');
  });
});

describe('traçado 3D — V trava o eixo Z, campo Subir/Descer e trecho entre pavimentos', () => {
  it('V alterna o travamento e mover o mouse para cima/baixo muda a altura; o clique fixa', () => {
    const { ctx, t } = ambiente();
    const tt = t as ReturnType<typeof tool> & TracadoVertical;
    t.click(ptr3d([0, 0, 5], [0, 0, -1]));
    expect(tt.verticalAtivo()).toBe(false);
    expect(t.key?.('v')).toBe(true);
    expect(tt.verticalAtivo()).toBe(true);
    const p = ptr3d([1, 0, 2], [-1, 0, 0]);
    t.move(p);
    expect(dicas(t)).toContain('Vertical · +2,00 m');
    expect(tt.alturaVerticalAtualM()).toBeCloseTo(2, 9);
    const segs = t.preview3d?.() ?? [];
    expect(segs.filter((s) => s.fina && s.eixo === 'z')).toHaveLength(2);
    expect(segs.some((s) => s.label === 'Vertical')).toBe(true);
    t.click(p);
    const [c] = tubos(ctx);
    expect(c).toBeDefined();
    const ext = extremosDoTuboAbs(ctx.store.project, c!)!;
    expect(ext.a[0]).toBeCloseTo(0, 6);
    expect(ext.a[1]).toBeCloseTo(0, 6);
    expect(ext.a[2]).toBeCloseTo(0, 6);
    expect(ext.b[0]).toBeCloseTo(0, 6);
    expect(ext.b[1]).toBeCloseTo(0, 6);
    expect(ext.b[2]).toBeCloseTo(2, 6);
    t.cancel();
    expect(tt.verticalAtivo()).toBe(false);
  });

  it('o mouse a 9 px da guia vertical no 3D encaixa o ponto na guia e o clique grava o trecho vertical', () => {
    const { ctx, t } = ambiente();
    t.click(ptr3d([0, 0, 5], [0, 0, -1]));
    const p = ptr3d([0.9, 0, 5], [-1, 0, 0], { tela3d: telaFrontal([109, 250]) });
    t.move(p);
    expect(dicas(t)).toContain('Vertical · +5,00 m');
    t.click(p);
    const [c] = tubos(ctx);
    expect(c).toBeDefined();
    const ext = extremosDoTuboAbs(ctx.store.project, c!)!;
    expect(ext.a[0]).toBeCloseTo(0, 6);
    expect(ext.a[1]).toBeCloseTo(0, 6);
    expect(ext.b[2]).toBeCloseTo(5, 6);
  });

  it('o campo Subir/Descer aplica o deslocamento relativo (positivo sobe e negativo desce)', () => {
    const { ctx, t } = ambiente();
    const tt = t as ReturnType<typeof tool> & TracadoVertical;
    t.click(ptr3d([0, 0, 5], [0, 0, -1]));
    expect(tt.aplicarAltura(2.5)).toBe(true);
    const [subiu] = tubos(ctx);
    expect(subiu).toBeDefined();
    const ext = extremosDoTuboAbs(ctx.store.project, subiu!)!;
    expect(ext.a[2]).toBeCloseTo(0, 6);
    expect(ext.b[2]).toBeCloseTo(2.5, 6);

    const { ctx: ctx2, t: t2 } = ambiente();
    const tt2 = t2 as ReturnType<typeof tool> & TracadoVertical;
    const inicio = ptr3d([0, 0, 5], [0, 0, -1], { superficies3d: [{ elementId: 'sl', ponto: [0, 0, 2], distancia: 1 }] });
    t2.click(inicio);
    expect(tt2.aplicarAltura(-1.5)).toBe(true);
    const [desceu] = tubos(ctx2);
    expect(desceu).toBeDefined();
    const ext2 = extremosDoTuboAbs(ctx2.store.project, desceu!)!;
    expect(ext2.a[2]).toBeCloseTo(2, 6);
    expect(ext2.b[2]).toBeCloseTo(0.5, 6);
  });

  it('trecho vertical longo mostra cota absoluta e pavimento atingido respeitando levelElevation', () => {
    const { ctx, t } = ambiente();
    const tt = t as ReturnType<typeof tool> & TracadoVertical;
    t.click(ptr3d([0, 0, 5], [0, 0, -1]));
    tt.alternarVertical(true);
    const p = ptr3d([1, 0, 3.2], [-1, 0, 0]);
    t.move(p);
    const texto = dicas(t);
    expect(texto).toContain('Vertical · +3,20 m');
    expect(texto).toContain('Cota 3,20 m');
    expect(texto).toContain('Pavimento 2');
    t.click(p);
    const [c] = tubos(ctx);
    expect(c).toBeDefined();
    expect(c!.levelId).toBe('lv_0');
    const ext = extremosDoTuboAbs(ctx.store.project, c!)!;
    expect(ext.b[2]).toBeCloseTo(3.2, 6);
    expect(diagnosticarRede(ctx.store.project).filter((d) => d.codigo === 'conexao_afastada')).toEqual([]);
  });

  it('Eletroduto usa o mesmo travamento vertical', () => {
    const ctx = makeEnv(new ProjectStore(createEmptyProject('elet')));
    ctx.env.options().componentFamilyId = 'fam_eletrica_eletroduto';
    const t = tool('eletroduto', ctx.env);
    t.click(ptr3d([0, 0, 5], [0, 0, -1]));
    t.key?.('v');
    const p = ptr3d([1, 0, 1.5], [-1, 0, 0]);
    t.move(p);
    expect(dicas(t)).toContain('Vertical · +1,50 m');
  });
});

describe('fluidez do traçado 3D — 300 tubos sem recalcular a inferência de tudo', () => {
  it('a prévia a cada movimento usa o índice em cache: uma construção e nenhuma reconstrução', () => {
    const store = new ProjectStore(createEmptyProject('fluidez-3d'));
    const fam = structuredClone(familiaDaBiblioteca(FAMILIA) as Familia);
    store.exec({ type: 'upsertFamily', family: fam });
    for (let i = 0; i < 300; i++) {
      const x = (i % 30) * 1.2;
      const y = Math.floor(i / 30) * 1.2 + 3;
      const c = trechoDeTubo([x, y, 0], [x + 1, y, 0], fam, 50, { id: `t${i}`, levelId: 'lv_0' });
      if (c) store.exec({ type: 'addComponent', component: c });
    }
    const ctx = makeEnv(store);
    ctx.env.options().componentFamilyId = FAMILIA;
    const t = tool('tubo', ctx.env);
    t.click(ptr3d([0, 20, 5], [0, 0, -1]));
    const mover = (k: number): PointerInfo => ptr3d([2 + k * 0.01, 21, 5], [0, 0, -1]);
    t.move(mover(0));
    zerarEstatisticasCacheTraco3d();
    const inicio = performance.now();
    for (let k = 1; k <= 50; k++) {
      t.move(mover(k));
      expect((t.preview3d?.() ?? []).some((s) => s.fina && s.eixo === 'z')).toBe(true);
    }
    const ms = performance.now() - inicio;
    const est = estatisticasCacheTraco3d();
    expect(est.construcoes).toBe(0);
    expect(est.consultas).toBeGreaterThan(0);
    // Teto folgado: 50 prévias num projeto com 300 tubos (sem recalcular a geometria de todos).
    expect(ms).toBeLessThan(1500);
  });
});
