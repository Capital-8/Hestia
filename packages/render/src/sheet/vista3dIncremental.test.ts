import { readFileSync } from 'node:fs';
import { beforeAll, describe, expect, it } from 'vitest';
import { carregarVista3dWasm, vista3dPartesWasmDisponivel } from '@hestia/geom';
import {
  ProjectStore,
  createEmptyProject,
  makeLevel,
  makeView3DPoint,
  makeWall,
  view3dOf,
  type Project,
  type SheetViewport,
  type SheetView3DCamera,
} from '@hestia/model';
import { buildSheetDrawList } from './build.ts';
import { MotorPartesVista3d } from './vista3dIncremental.ts';
import { enquadrarPartsNaJanela, limparCacheVista3d, segmentosParaParts, vista3dParts } from './vista3d.ts';

const CAM: SheetView3DCamera = {
  azimuth: -Math.PI / 2 - 0.35,
  elevation: 0.3,
  distance: 32,
  target: { x: 10, y: 1.5, z: 3 },
  ortho: true,
};

const VP: SheetViewport = {
  id: 'v3_inc',
  view: { kind: '3d', camera: CAM },
  at: { x: 20, y: 20 },
  size: { w: 240, h: 160 },
  scale: 100,
};

function canonSegs(segs: Float32Array): string[] {
  const out: string[] = [];
  for (let i = 0; i + 3 < segs.length; i += 4) {
    const r = (v: number): number => Math.round(v * 1000);
    let x0 = r(segs[i]!);
    let y0 = r(segs[i + 1]!);
    let x1 = r(segs[i + 2]!);
    let y1 = r(segs[i + 3]!);
    if (x1 < x0 || (x1 === x0 && y1 < y0)) [x0, y0, x1, y1] = [x1, y1, x0, y0];
    out.push(`${x0},${y0},${x1},${y1}`);
  }
  out.sort();
  return out;
}

function canonParts(parts: ReturnType<typeof vista3dParts>): string[] {
  const out: string[] = [];
  for (const p of parts.paths) {
    if (p.pts.length < 2) continue;
    const r = (v: number): number => Math.round(v * 1000);
    let x0 = r(p.pts[0]!.x);
    let y0 = r(p.pts[0]!.y);
    let x1 = r(p.pts[1]!.x);
    let y1 = r(p.pts[1]!.y);
    if (x1 < x0 || (x1 === x0 && y1 < y0)) [x0, y0, x1, y1] = [x1, y1, x0, y0];
    out.push(`${x0},${y0},${x1},${y1}`);
  }
  out.sort();
  return out;
}

/** O traço do motor como vai para a tela: enquadrado na janela, como a referência. */
const naTela = (segs: Float32Array): string[] => canonParts(enquadrarPartsNaJanela(segmentosParaParts(segs), VP));

function projetoDoisPavimentos(): Project {
  const p = createEmptyProject();
  const lv1 = makeLevel({ id: 'lv_1', name: 'Nível 2', elevation: 3.0 });
  p.levels = [...p.levels, lv1];
  let order = 1;
  const addBox = (prefix: string, levelId: string, ox: number, oy: number) => {
    const pts = [
      { x: ox, y: oy },
      { x: ox + 4, y: oy },
      { x: ox + 4, y: oy + 3 },
      { x: ox, y: oy + 3 },
    ];
    for (let i = 0; i < 4; i++) {
      const w = makeWall({
        id: `${prefix}_${i}`,
        typeId: 'wt_alv14',
        levelId,
        a: pts[i]!,
        b: pts[(i + 1) % 4]!,
      });
      p.elements[w.id] = { ...w, order: order++ };
    }
  };
  // Duas alas afastadas em cada pavimento para exercitar reaproveitamento intra-parte e entre partes.
  addBox('w0L', 'lv_0', 0, 0);
  addBox('w0R', 'lv_0', 18, 0);
  addBox('w1L', 'lv_1', 0, 0);
  addBox('w1R', 'lv_1', 18, 0);
  p.nextOrder = order;
  p.view3dPoints = [makeView3DPoint(CAM, 'P')];
  p.sheets = [
    {
      id: 'sh_1',
      number: 'A-301',
      name: '3D',
      size: 'A3',
      orientation: 'landscape',
      margin: 10,
      titleBlock: { project: 'Teste', client: '', author: '', date: '25/12/2026', revision: '0' },
      viewports: [VP],
    },
  ];
  return p;
}

describe('vista 3D incremental por parte + exportação completa', () => {
  beforeAll(async () => {
    const wasm = readFileSync(new URL('../../../geom/assets/geom_wasm.wasm', import.meta.url));
    const ok = await carregarVista3dWasm(wasm);
    expect(ok).toBe(true);
    expect(vista3dPartesWasmDisponivel()).toBe(true);
  });

  it('reaproveita partes e arestas intactas após mover 1 parede mantendo paridade exata', () => {
    const p1 = projetoDoisPavimentos();
    const motor = new MotorPartesVista3d();
    try {
      expect(motor.atualizarProjeto(p1)).toBe(true);
      const segs1 = motor.linhasOcultas(p1, VP)!;
      expect(segs1.length).toBeGreaterThan(0);

      limparCacheVista3d();
      const ref1 = vista3dParts(p1, VP);
      expect(naTela(segs1)).toEqual(canonParts(ref1));

      // Move somente uma parede interna da ala esquerda no pavimento 0 (sem alterar a caixa global do prédio).
      const store = new ProjectStore(p1);
      store.exec({ type: 'transform', ids: ['w0L_2'], transform: { kind: 'translate', d: { x: 0, y: -0.4 } } });
      const p2 = store.project;

      expect(motor.atualizarProjeto(p2)).toBe(true);
      const segs2 = motor.linhasOcultas(p2, VP)!;
      const st = motor.stats()!;
      expect(st.partesReaproveitadas).toBeGreaterThanOrEqual(1);
      expect(st.arestasReaproveitadas).toBeGreaterThan(0);
      expect(st.arestasRecalculadas).toBeLessThan(st.arestasReaproveitadas);

      limparCacheVista3d();
      const ref2 = vista3dParts(p2, VP);
      expect(naTela(segs2)).toEqual(canonParts(ref2));
      expect(canonSegs(segs2)).not.toEqual(canonSegs(segs1));

      // Confirma que segmentosParaParts preserva exatamente os mesmos segmentos.
      expect(canonParts(segmentosParaParts(segs2))).toEqual(canonSegs(segs2));
    } finally {
      motor.limpar();
      limparCacheVista3d();
    }
  });

  it('nivel novo e categoria escondida: o motor quente desenha igual ao calculo do zero', () => {
    const p1 = projetoDoisPavimentos();
    const v3 = view3dOf(p1);
    const comOutroNivel: Project = { ...p1, levels: [...p1.levels, makeLevel({ id: 'lv_2', name: 'Nível 3', elevation: 6.0 })] };
    const semParedes: Project = {
      ...p1,
      view3d: { ...v3, overrides: { ...v3.overrides, wall: { visible: false, transparency: 0, halftone: false } } },
    };
    const motor = new MotorPartesVista3d();
    try {
      for (const p of [p1, comOutroNivel, semParedes, p1]) {
        expect(motor.atualizarProjeto(p)).toBe(true);
        const segs = motor.linhasOcultas(p, VP)!;
        limparCacheVista3d();
        expect(naTela(segs)).toEqual(canonParts(vista3dParts(p, VP)));
      }
    } finally {
      motor.limpar();
      limparCacheVista3d();
    }
  });

  it('buildSheetDrawList com cache frio aguarda a vista 3D completa e igual a vista3dParts', () => {
    const p = projetoDoisPavimentos();
    limparCacheVista3d();
    const folha = buildSheetDrawList(p, 'sh_1');
    expect(folha).not.toBeNull();
    const grupo3d = folha!.groups.find(
      (g) => g.clip && g.clip.x === VP.at.x && g.clip.y === VP.at.y && g.clip.w === VP.size.w && g.clip.h === VP.size.h,
    );
    expect(grupo3d).toBeDefined();

    limparCacheVista3d();
    const esperado = vista3dParts(p, VP);
    expect(grupo3d!.paths.length).toBe(esperado.paths.length);
    expect(canonParts(grupo3d!)).toEqual(canonParts(esperado));
    limparCacheVista3d();
  });
});
