import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { beforeAll, describe, expect, it } from 'vitest';
import { ativarKernelExperimental } from '@hestia/geom';
import { migrateProject, ProjectStore, sectionLineOf, type Id, type Project } from '@hestia/model';
import { iniciarDespachoKernel, aguardarKernel } from './kernelDespacho.ts';
import { computeSection } from './section.ts';
import {
  SecaoIncremental,
  estatisticasSecaoIncremental,
  zerarEstatisticasSecaoIncremental,
} from './sectionIncremental.ts';
import {
  limparCacheSecaoElementos,
  estatisticasCacheSecaoElementos,
  zerarEstatisticasCacheSecaoElementos,
} from './sectionCacheElemento.ts';

function carregarCena(nome: 'pequena' | 'media' | 'muito-grande'): Project {
  const raw = JSON.parse(gunzipSync(readFileSync(`tests/fixtures/cenas/${nome}.hestia.json.gz`)).toString('utf8'));
  return migrateProject(raw);
}

describe('cortes e fachadas: desempenho, contagem e paridade', () => {
  beforeAll(async () => {
    const bytes = readFileSync('packages/geom/assets/geom_wasm.wasm');
    const ab = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength);
    await ativarKernelExperimental({ bytes: ab });
    await iniciarDespachoKernel({ fatiaA: true, fatiaB: true, sombra: false }, async () => ab);
    await aguardarKernel();
  }, 30_000);

  it('reabrir corte sem mudar faz 0 recalculacoes e 0 assembleSection', () => {
    const p = carregarCena('pequena');
    const view = p.views[0]!;
    const line = sectionLineOf(p, view);
    const inc = new SecaoIncremental();
    inc.calcular(p, line);
    expect(typeof zerarEstatisticasSecaoIncremental).toBe('function');
    expect(typeof estatisticasSecaoIncremental).toBe('function');
    zerarEstatisticasSecaoIncremental();
    inc.calcular(p, line);
    expect(inc.recalculados).toBe(0);
    expect(estatisticasSecaoIncremental().montagens).toBe(0);
  });

  it('prancha com 6 cortes: segunda leitura sem mudanca faz 0 recalculacoes em todos os 6 cortes', () => {
    const p = carregarCena('media');
    const vistas = p.views.slice(0, 6);
    expect(vistas.length).toBeGreaterThanOrEqual(2);
    const incs = vistas.map(() => new SecaoIncremental());
    vistas.forEach((v, i) => incs[i]!.calcular(p, sectionLineOf(p, v)));
    zerarEstatisticasSecaoIncremental();
    vistas.forEach((v, i) => {
      incs[i]!.calcular(p, sectionLineOf(p, v));
      expect(incs[i]!.recalculados).toBe(0);
    });
    expect(estatisticasSecaoIncremental().montagens).toBe(0);
  }, 60_000);

  it('cache por elemento e indice por nivel existem e reaproveitam componentes fora/inalterados na edicao', () => {
    expect(typeof limparCacheSecaoElementos).toBe('function');
    expect(typeof zerarEstatisticasCacheSecaoElementos).toBe('function');
    expect(typeof estatisticasCacheSecaoElementos).toBe('function');
    limparCacheSecaoElementos();
    const p = carregarCena('muito-grande');
    const view = p.views.find((v) => v.kind === 'section') ?? p.views[0]!;
    const line = sectionLineOf(p, view);
    const inc = new SecaoIncremental();
    inc.calcular(p, line);
    const comp = Object.values(p.elements).find((e) => e.kind === 'component' && e.levelId === p.levels[0]!.id);
    expect(comp).toBeDefined();
    const store = new ProjectStore(p);
    store.exec({
      type: 'transform',
      ids: [comp!.id as Id],
      transform: { kind: 'translate', d: { x: 0.2, y: 0 } },
    });
    zerarEstatisticasCacheSecaoElementos();
    inc.calcular(store.project, line);
    const st = estatisticasCacheSecaoElementos();
    // Ao mover 1 componente, nao deve recalcular os demais milhares de componentes.
    expect(st.componentesCalculados).toBeLessThanOrEqual(4);
    expect(st.componentesReaproveitados).toBeGreaterThan(0);
  }, 60_000);

  it.each(['pequena', 'media', 'muito-grande'] as const)(
    'paridade de computeSection/SecaoIncremental antes, apos edicao, desfazer e refazer (%s)',
    (cena) => {
      const p0 = carregarCena(cena);
      const view = p0.views.find((v) => v.kind === 'section') ?? p0.views[0]!;
      const line = sectionLineOf(p0, view);
      const inc = new SecaoIncremental();
      const base = computeSection(p0, line);
      const r0 = inc.calcular(p0, line);
      expect(r0.cut.length).toBe(base.cut.length);
      expect(r0.beyond.length).toBe(base.beyond.length);
      expect(r0.openings.length).toBe(base.openings.length);
      expect(r0.zMin).toBeCloseTo(base.zMin, 5);
      expect(r0.zMax).toBeCloseTo(base.zMax, 5);

      const alvo = Object.values(p0.elements).find((e) => e.kind === 'component' || e.kind === 'wall');
      if (!alvo) return;
      const store = new ProjectStore(p0);
      store.exec({ type: 'transform', ids: [alvo.id], transform: { kind: 'translate', d: { x: 0.15, y: 0 } } });
      const apos = computeSection(store.project, line);
      const r1 = inc.calcular(store.project, line);
      expect(r1.cut.length).toBe(apos.cut.length);
      expect(r1.beyond.length).toBe(apos.beyond.length);
      expect(r1.openings.length).toBe(apos.openings.length);

      store.undo();
      const rUndo = inc.calcular(store.project, line);
      expect(rUndo.cut.length).toBe(base.cut.length);
      expect(rUndo.beyond.length).toBe(base.beyond.length);

      store.redo();
      const rRedo = inc.calcular(store.project, line);
      expect(rRedo.cut.length).toBe(apos.cut.length);
      expect(rRedo.beyond.length).toBe(apos.beyond.length);
    },
    120_000,
  );
});
