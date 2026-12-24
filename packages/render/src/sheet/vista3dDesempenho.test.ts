import { readFileSync } from 'node:fs';
import { beforeAll, describe, expect, it } from 'vitest';
import { ativarKernelExperimental } from '@hestia/geom';
import { migrateProject, ProjectStore, type Project, type SheetViewport } from '@hestia/model';
import {
  estatisticasVista3d,
  vista3dParts,
  zerarEstatisticasVista3d,
} from './vista3d.ts';

function carregarCena(nome: 'pequena' | 'media' | 'muito-grande'): Project {
  const raw = JSON.parse(readFileSync(`/mnt/dev/tmp/auditoria-031/cenas/${nome}.hestia.json`, 'utf8'));
  return migrateProject(raw);
}

function viewport3d(p: Project): SheetViewport {
  for (const s of p.sheets ?? []) {
    const vp = s.viewports.find((v) => v.view.kind === '3d');
    if (vp) return vp;
  }
  return {
    id: 'vp_teste_3d',
    view: { kind: '3d' },
    at: { x: 10, y: 10 },
    size: { w: 200, h: 150 },
    scale: 100,
  };
}

describe('prancha com vista 3D: desempenho, contagem e paridade', () => {
  beforeAll(async () => {
    const bytes = readFileSync('packages/geom/assets/geom_wasm.wasm');
    await ativarKernelExperimental({
      bytes: bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength),
    });
  }, 30_000);

  it('reabrir prancha 3D sem mudanca faz 0 construcoes de cena', () => {
    const p = carregarCena('pequena');
    const vp = viewport3d(p);
    vista3dParts(p, vp);
    zerarEstatisticasVista3d();
    const r2 = vista3dParts(p, vp);
    expect(r2.paths.length).toBeGreaterThan(0);
    expect(estatisticasVista3d().construcoes).toBe(0);
  }, 30_000);

  it('edicao que nao muda geometria 3D (anotacao/titulo/prancha) faz 0 reconstrucoes da cena 3D', () => {
    const p0 = carregarCena('pequena');
    const vp = viewport3d(p0);
    const r0 = vista3dParts(p0, vp);
    expect(r0.paths.length).toBeGreaterThan(0);
    const store = new ProjectStore(p0);
    store.exec({ type: 'setTitleData', data: { ...(p0.titleData ?? {}), client: 'Cliente Teste' } });
    zerarEstatisticasVista3d();
    const r1 = vista3dParts(store.project, vp);
    expect(r1.paths.length).toBe(r0.paths.length);
    expect(estatisticasVista3d().construcoes).toBe(0);
  }, 30_000);

  it.each(['pequena', 'media'] as const)(
    'paridade apos edicao, desfazer e refazer (%s)',
    (cena) => {
      const p0 = carregarCena(cena);
      const vp = viewport3d(p0);
      const base = vista3dParts(p0, vp);
      expect(base.paths.length).toBeGreaterThan(0);
      const alvo = Object.values(p0.elements).find((e) => e.kind === 'wall');
      if (!alvo) return;
      const store = new ProjectStore(p0);
      store.exec({ type: 'transform', ids: [alvo.id], transform: { kind: 'translate', d: { x: 0.25, y: 0 } } });
      const apos = vista3dParts(store.project, vp);
      expect(apos.paths.length).toBeGreaterThan(0);
      store.undo();
      const desfeito = vista3dParts(store.project, vp);
      expect(desfeito.paths.length).toBe(base.paths.length);
      store.redo();
      const refeito = vista3dParts(store.project, vp);
      expect(refeito.paths.length).toBe(apos.paths.length);
    },
    60_000,
  );
});
