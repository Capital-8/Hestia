import { describe, expect, it, vi } from 'vitest';
import { pointInRing } from '@hestia/geom';
import {
  BIBLIOTECA_MEP,
  ProjectStore,
  createEmptyProject,
  isComponent,
  makeLevel,
  makeWall,
  type Component,
  type Familia,
  type Project,
  type Wall,
} from '@hestia/model';
import { geometriaConexaoPlanta, estatisticasConexoesPlanta, zerarEstatisticasConexoesPlanta } from '@hestia/engine';
import { clipboardFrom } from './clipboard.ts';
import { pasteAlignedToLevelsCommand } from './pasteLevels/command.ts';
import { setPasteClip } from './pasteTool.ts';
import { clickAt, makeEnv, P, tool } from './testEnv.ts';

/*
 * Fluidez dos símbolos de conexão de tubo (ficha hidro-simbolos, 031): cena grande de 300 conexões existentes + 5 peças novas
 * (tê, joelho 45°, joelho 90°, redução excêntrica e junção 45°). Inserir, passar o mouse/selecionar (clique e janela) e cada
 * ferramenta do Modificar nas peças novas não recalcula a geometria nem resolve de novo os 300 existentes; desfazer/refazer
 * preserva os caches. Tetos de tempo folgados por operação.
 */

const espiao = vi.hoisted(() => ({
  resolucoes: 0,
  resolvidos: [] as string[],
  novasResolucoes: 0,
  novosResolvidos: [] as string[],
}));
const resolucoesVistas = new WeakSet<object>();
vi.mock('@hestia/engine', async (orig) => {
  const m = await orig<typeof import('@hestia/engine')>();
  return {
    ...m,
    resolverComponente: (...a: Parameters<typeof m.resolverComponente>) => {
      const c = a[1] as { id?: string } | undefined;
      espiao.resolucoes++;
      if (typeof c?.id === 'string') espiao.resolvidos.push(c.id);
      const r = m.resolverComponente(...a);
      if (!resolucoesVistas.has(r)) {
        resolucoesVistas.add(r);
        espiao.novasResolucoes++;
        if (typeof c?.id === 'string') espiao.novosResolvidos.push(c.id);
      }
      return r;
    },
  };
});

const HP: [number, number] = [Math.PI / 2, Math.PI / 2];
const EXISTENTES: ReadonlyArray<readonly [string, [number, number]]> = [
  ['fam_pvc_esgoto_joelho45', HP],
  ['fam_pvc_esgoto_joelho90', HP],
  ['fam_pvc_esgoto_reducao_excentrica', HP],
  ['fam_pvc_esgoto_te', HP],
  ['fam_pvc_esgoto_juncao45', HP],
  ['fam_pvc_soldavel_joelho90', HP],
  ['fam_pvc_soldavel_luva_reducao', HP],
];
const NOVOS: ReadonlyArray<readonly [string, string, number, number]> = [
  ['nTe', 'fam_pvc_esgoto_te', 4, 4],
  ['nJ45', 'fam_pvc_esgoto_joelho45', 12, 4],
  ['nJ90', 'fam_pvc_esgoto_joelho90', 20, 4],
  ['nRed', 'fam_pvc_esgoto_reducao_excentrica', 28, 4],
  ['nJun', 'fam_pvc_esgoto_juncao45', 4, 12],
];
const QTD = 300;

function familiaDe(id: string): Familia {
  const f = BIBLIOTECA_MEP.find((x) => x.id === id);
  if (!f) throw new Error(`família ausente: ${id}`);
  return structuredClone(f);
}

function comp(id: string, familyId: string, i: number, x: number, y: number, inclinacao: [number, number] = HP): Component {
  const f = familiaDe(familyId);
  return {
    id, kind: 'component', familyId, typeId: f.tipoPadrao ?? null, levelId: 'lv_0',
    order: i + 1, x, y, z: 0.5, rotation: 0, mirrored: false, mark: id, inclinacao,
  };
}

function cenario(): Project {
  const p = createEmptyProject('hidro-simbolos-modificar-300');
  p.componentFamilies = {};
  for (const [id] of EXISTENTES) p.componentFamilies[id] = familiaDe(id);
  for (const [, fid] of NOVOS) if (!p.componentFamilies[fid]) p.componentFamilies[fid] = familiaDe(fid);
  p.levels.push(makeLevel({ id: 'lv_1', name: 'Pavimento 2', elevation: 3.2 }));
  for (let i = 0; i < QTD; i++) {
    const [fid, incl] = EXISTENTES[i % EXISTENTES.length]!;
    const id = `e${i}`;
    p.elements[id] = comp(id, fid, i, (i % 20) * 2, 100 + Math.floor(i / 20) * 2, incl);
  }
  return p;
}

const compAt = (p: Project, id: string): Component => {
  const c = p.elements[id];
  if (!isComponent(c)) throw new Error(`não é componente: ${id}`);
  return c;
};

/** Ponto interno ao contorno real da conexão (longe das bordas), para o clique das ferramentas. */
function pontoDentro(p: Project, id: string): [number, number] {
  const c = compAt(p, id);
  const ring = geometriaConexaoPlanta(p, c)?.contorno;
  if (!ring || ring.length < 3) throw new Error(`sem contorno: ${id}`);
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (const q of ring) {
    if (q.x < minX) minX = q.x;
    if (q.x > maxX) maxX = q.x;
    if (q.y < minY) minY = q.y;
    if (q.y > maxY) maxY = q.y;
  }
  let melhor: [number, number] = [c.x, c.y];
  let melhorDist = -1;
  const passos = 28;
  const distBorda = (q: { x: number; y: number }): number => {
    let d = Infinity;
    for (let i = 0; i < ring.length; i++) {
      const a = ring[i]!, b = ring[(i + 1) % ring.length]!;
      const dx = b.x - a.x, dy = b.y - a.y;
      const l2 = dx * dx + dy * dy;
      const t = l2 > 0 ? Math.min(1, Math.max(0, ((q.x - a.x) * dx + (q.y - a.y) * dy) / l2)) : 0;
      d = Math.min(d, Math.hypot(q.x - (a.x + dx * t), q.y - (a.y + dy * t)));
    }
    return d;
  };
  for (let ix = 1; ix < passos; ix++) {
    for (let iy = 1; iy < passos; iy++) {
      const q = { x: minX + ((maxX - minX) * ix) / passos, y: minY + ((maxY - minY) * iy) / passos };
      if (!pointInRing(q, ring)) continue;
      const d = distBorda(q);
      if (d > melhorDist) {
        melhorDist = d;
        melhor = [q.x, q.y];
      }
    }
  }
  if (melhorDist <= 0) throw new Error(`sem ponto interno: ${id}`);
  return melhor;
}

function zera(): void {
  espiao.resolucoes = 0;
  espiao.resolvidos = [];
  espiao.novasResolucoes = 0;
  espiao.novosResolvidos = [];
}

/** Gera a geometria de todas as conexões do projeto (o mesmo gerador da planta/folha/DXF) e devolve os resultados por id. */
function desenhaGeometria(p: Project): Map<string, ReturnType<typeof geometriaConexaoPlanta>> {
  const out = new Map<string, ReturnType<typeof geometriaConexaoPlanta>>();
  for (const e of Object.values(p.elements)) {
    if (isComponent(e)) out.set(e.id, geometriaConexaoPlanta(p, e));
  }
  return out;
}

describe('fluidez dos símbolos de conexão (031): 300 existentes + 5 peças novas', () => {
  it('inserir, selecionar e cada ferramenta do Modificar nas peças novas não recalcula os 300 existentes', () => {
    const store = new ProjectStore(cenario());
    const ctx = makeEnv(store);
    ctx.env.say = () => {};
    ctx.env.gridStep = () => 0.01;
    const ids = Array.from({ length: QTD }, (_, i) => `e${i}`);
    const refs = new Map(ids.map((id) => [id, store.project.elements[id]]));
    const geos = new Map(ids.map((id) => [id, geometriaConexaoPlanta(store.project, compAt(store.project, id))]));
    zera();
    zerarEstatisticasConexoesPlanta();

    // Inserir as 5 peças novas: só as novas têm geometria/resolução; os 300 existentes ficam intactos.
    const temposInserir: number[] = [];
    const novosIds: string[] = [];
    for (const [id, fid, x, y] of NOVOS) {
      const antes = ctx.store.project;
      zera();
      zerarEstatisticasConexoesPlanta();
      const t0 = performance.now();
      ctx.store.exec({ type: 'addComponent', component: comp(id, fid, QTD + novosIds.length, x, y) });
      const ms = performance.now() - t0;
      temposInserir.push(ms);
      novosIds.push(id);
      const p = ctx.store.project;
      for (const old of ids) expect(p.elements[old], `inserir ${id}: ${old}`).toBe(antes.elements[old]);
      expect(espiao.novosResolvidos.filter((x) => ids.includes(x))).toEqual([]);
      const g = desenhaGeometria(p);
      for (const old of ids) expect(g.get(old)).toBe(geos.get(old));
      expect(estatisticasConexoesPlanta().calculos).toBe(1);
      expect(ms).toBeLessThan(1500);
    }
    const msInserir = temposInserir.reduce((a, b) => a + b, 0);
    // Aquece o índice de captura/seleção (uma consulta, como no primeiro movimento do cursor).
    const sel = tool('select', ctx.env);
    sel.move(P(4, 4));

    // Passar o mouse, clicar e selecionar por janela nas peças novas não recalcula os 300.
    zera();
    zerarEstatisticasConexoesPlanta();
    const tSel0 = performance.now();
    const pontos = new Map(novosIds.map((id) => [id, pontoDentro(ctx.store.project, id)]));
    for (let k = 0; k < 20; k++) {
      const id = novosIds[k % novosIds.length]!;
      const q = pontos.get(id)!;
      sel.move(P(q[0] + (k % 4) * 0.01, q[1] + 0.01));
    }
    for (const id of novosIds) {
      const q = pontos.get(id)!;
      sel.move(P(q[0], q[1]));
      sel.down?.(P(q[0], q[1]));
      sel.up?.(P(q[0], q[1]));
      expect(ctx.sel(), `clique seleciona ${id}`).toContain(id);
    }
    ctx.env.setSelection([]);
    sel.move(P(-1, -1));
    sel.down?.(P(-1, -1));
    sel.drag?.(P(45, 45));
    sel.up?.(P(45, 45));
    for (const id of novosIds) expect(ctx.sel(), `janela seleciona ${id}`).toContain(id);
    for (const id of ids) expect(ctx.sel()).not.toContain(id);
    ctx.env.setSelection([]);
    sel.cancel();
    const msSel = performance.now() - tSel0;
    for (const old of ids) expect(ctx.store.project.elements[old]).toBe(refs.get(old));
    const gSel = desenhaGeometria(ctx.store.project);
    for (const old of ids) expect(gSel.get(old)).toBe(geos.get(old));
    expect(estatisticasConexoesPlanta().calculos).toBe(0);
    expect(msSel).toBeLessThan(3000);

    const tempos: Array<[string, number]> = [];
    const medir = (nome: string, f: () => void): void => {
      const antes = ctx.store.project;
      zera();
      zerarEstatisticasConexoesPlanta();
      const t0 = performance.now();
      f();
      tempos.push([nome, performance.now() - t0]);
      const p = ctx.store.project;
      for (const old of ids) expect(p.elements[old], `${nome}: ${old}`).toBe(antes.elements[old]);
      let total = 0;
      for (const e of Object.values(p.elements)) if (isComponent(e)) total++;
      const g = desenhaGeometria(p);
      const st = estatisticasConexoesPlanta();
      for (const old of ids) expect(g.get(old), `${nome}: geometria de ${old}`).toBe(geos.get(old));
      expect(st.acertos + st.calculos, `${nome}: uma consulta por componente`).toBe(total);
      expect(st.acertos, `${nome}: 300 existentes no cache`).toBeGreaterThanOrEqual(QTD);
      expect(espiao.novosResolvidos.filter((id) => ids.includes(id)), `${nome}: resolveu outro`).toEqual([]);
    };

    for (const id of novosIds) {
      if (ctx.store.project.elements[id] === undefined) continue;
      const at = pontos.get(id)!;
      const cBase = compAt(ctx.store.project, id);

      ctx.env.setSelection([id]);
      medir(`mover ${id}`, () => {
        const m = tool('move', ctx.env);
        clickAt(m, at[0], at[1]);
        clickAt(m, at[0] + 0.5, at[1] + 0.5);
        expect({ x: compAt(ctx.store.project, id).x, y: compAt(ctx.store.project, id).y }).not.toEqual({ x: at[0], y: at[1] });
      });
      ctx.store.undo();

      ctx.env.setSelection([id]);
      const qtdAntes = Object.keys(ctx.store.project.elements).length;
      medir(`copiar ${id}`, () => {
        const c = tool('copy', ctx.env);
        clickAt(c, at[0], at[1]);
        clickAt(c, at[0] + 2, at[1] - 2);
        expect(Object.keys(ctx.store.project.elements).length).toBeGreaterThan(qtdAntes);
      });
      ctx.store.undo();

      ctx.env.setSelection([id]);
      medir(`rotacionar ${id}`, () => {
        const r = tool('rotate', ctx.env);
        clickAt(r, at[0], at[1]);
        clickAt(r, at[0] + 1, at[1]);
        expect(r.type?.('90')).toBe(true);
        expect(compAt(ctx.store.project, id).rotation).not.toBeCloseTo(cBase.rotation, 6);
      });
      ctx.store.undo();

      ctx.env.setSelection([id]);
      medir(`espelhar ${id}`, () => {
        const m = tool('mirror', ctx.env);
        clickAt(m, at[0], at[1]);
        clickAt(m, at[0], at[1] + 1);
      });
      ctx.store.undo();

      ctx.env.setSelection([id]);
      ctx.options.arrayKind = 'linear';
      ctx.options.arrayCount = 3;
      medir(`matriz ${id}`, () => {
        const a = tool('array', ctx.env);
        clickAt(a, at[0], at[1]);
        clickAt(a, at[0] + 2, at[1]);
      });
      ctx.store.undo();

      // Alinhar: parede de referência paralela ao eixo local do componente, 4 m na perpendicular.
      const d = { x: Math.cos(cBase.rotation), y: Math.sin(cBase.rotation) };
      const n = { x: -d.y, y: d.x };
      const w0 = { x: cBase.x + n.x * 4, y: cBase.y + n.y * 4 };
      const wid = `wRef_${id}`;
      ctx.store.exec({
        type: 'addWall',
        wall: makeWall({
          id: wid, typeId: 'wt_alv14', levelId: 'lv_0',
          a: { x: w0.x - d.x * 0.5, y: w0.y - d.y * 0.5 },
          b: { x: w0.x + d.x * 0.5, y: w0.y + d.y * 0.5 },
        }) as Wall,
      });
      ctx.env.setSelection([id]);
      ctx.options.alignPrefer = 'eixos';
      const esperado = { x: cBase.x + n.x * 4, y: cBase.y + n.y * 4 };
      // Ponto do eixo local do componente (a mesma linha que o Alinhar reconhece).
      const eixo = { x: cBase.x + d.x * 0.1, y: cBase.y + d.y * 0.1 };
      medir(`alinhar ${id}`, () => {
        const a = tool('align', ctx.env);
        clickAt(a, w0.x, w0.y);
        clickAt(a, eixo.x, eixo.y);
        expect(compAt(ctx.store.project, id).x, `alinhar ${id} x`).toBeCloseTo(esperado.x, 4);
        expect(compAt(ctx.store.project, id).y, `alinhar ${id} y`).toBeCloseTo(esperado.y, 4);
      });
      ctx.store.undo();

      const clip = clipboardFrom(ctx.store.project, [id])!;
      expect(clip, `copiar área ${id}`).toBeDefined();
      setPasteClip(clip);
      medir(`colar ${id}`, () => {
        const c = tool('paste', ctx.env);
        c.move(P(8, 8));
        c.click(P(8, 8));
        expect(Object.keys(ctx.store.project.elements).length).toBeGreaterThan(qtdAntes);
      });
      ctx.store.undo();

      medir(`colar em níveis ${id}`, () => {
        const multi = pasteAlignedToLevelsCommand(ctx.store.project, clip, ['lv_1'])!;
        expect(multi.componentIds?.lv_1).toHaveLength(1);
        ctx.store.exec(multi.command);
      });
      ctx.store.undo();

      medir(`apagar/desfazer/refazer ${id}`, () => {
        ctx.store.exec({ type: 'deleteElements', ids: [id] });
        expect(ctx.store.project.elements[id]).toBeUndefined();
        ctx.store.undo();
        expect(isComponent(ctx.store.project.elements[id])).toBe(true);
        ctx.store.redo();
        expect(ctx.store.project.elements[id]).toBeUndefined();
        ctx.store.undo();
        expect(isComponent(ctx.store.project.elements[id])).toBe(true);
      });
      expect(compAt(ctx.store.project, id).x).toBeCloseTo(cBase.x, 9);
      expect(compAt(ctx.store.project, id).y).toBeCloseTo(cBase.y, 9);
    }

    for (const old of ids) expect(ctx.store.project.elements[old]).toBe(refs.get(old));
    for (const [nome, ms] of tempos) expect(ms, nome).toBeLessThan(2000);
    const total = tempos.reduce((s, [, ms]) => s + ms, 0);
    console.log(
      `[fluidez] hidro-simbolos (300 existentes + 5 peças novas): inserir 5 ${msInserir.toFixed(1)} ms; selecionar (20 hovers + 5 cliques + janela) ${msSel.toFixed(1)} ms; ` +
      `${tempos.length} operações do Modificar ${total.toFixed(1)} ms (recálculos dos 300 existentes: 0)`,
    );
  }, 120_000);
});
