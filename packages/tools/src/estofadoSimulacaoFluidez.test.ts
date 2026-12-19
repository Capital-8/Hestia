import { malhaLocalDoCorpo, resolverComponente, resolverFamilia } from '@hestia/engine';
import {
  FAMILIA_ARMARIO,
  corpoEstofadoInflado,
  isComponent,
  makeLevel,
  makeWall,
  type Component,
  type Familia,
  type Project,
} from '@hestia/model';
import { describe, expect, it } from 'vitest';
import { clipboardFrom, copyableIds, pasteAlignedCommand } from './clipboard.ts';
import { pasteAlignedToLevelsCommand } from './pasteLevels/command.ts';
import { setPasteClip } from './pasteTool.ts';
import { clickAt, makeEnv, P, tool } from './testEnv.ts';

const BASE = {
  contorno: 'retangulo' as const,
  vincoBorda: 0.4,
  divisoes: 12,
  raioCantoM: 0.05,
};

function familiaTecidos(): Familia {
  const f = structuredClone(FAMILIA_ARMARIO);
  f.id = 'fam_tecidos_simulacao';
  f.nome = 'Travesseiro e colcha';
  f.categoria = 'mobiliario';
  f.corpos = [
    corpoEstofadoInflado('travesseiro', 'Travesseiro', {
      ...BASE, larguraM: 0.65, profundidadeM: 0.4, espessuraBordaM: 0.04, pressaoM: 0.09,
      simulacao: 'travesseiro', semente: 3, limiteTriangulos: 1200, vincos: 2,
    }, { material: 'comp_tecido_algodao' }),
    corpoEstofadoInflado('colcha', 'Colcha', {
      ...BASE, larguraM: 1.38, profundidadeM: 1.88, espessuraBordaM: 0.25, pressaoM: 0,
      simulacao: 'colcha', quedaM: 0.3, dobraCabeca: true, alturaColchaoM: 0.25, semente: 5, limiteTriangulos: 1800,
    }, { material: 'comp_tecido_linho' }),
  ];
  f.corposSubstituemPecas3d = true;
  return f;
}

const comp = (id: string, x: number, y: number, levelId = 'lv_0'): Omit<Component, 'order'> => ({
  id, kind: 'component', familyId: 'fam_tecidos_simulacao', typeId: null, levelId,
  x, y, z: 0, rotation: 0, mirrored: false, mark: id,
});

function ctxComTecidos(quantos = 1, nivelExtra = false) {
  const ctx = makeEnv();
  ctx.store.exec({ type: 'upsertFamily', family: familiaTecidos() });
  if (nivelExtra) ctx.store.exec({ type: 'upsertLevel', level: makeLevel({ id: 'lv_1', name: 'Pavimento 2', elevation: 3.2 }) });
  for (let i = 0; i < quantos; i++) ctx.store.exec({ type: 'addComponent', component: comp(`c${i}`, i * 2, 1) });
  return ctx;
}

const componentes = (p: Project): Component[] => Object.values(p.elements).filter(isComponent);
const porId = (ctx: ReturnType<typeof makeEnv>, id: string): Component => {
  const c = ctx.store.project.elements[id];
  if (!isComponent(c)) throw new Error(`não é componente: ${id}`);
  return c;
};

describe('elementos novos (travesseiro e colcha simulados): todas as ferramentas do Modificar funcionam', () => {
  it('mover, girar, espelhar, matriz, copiar, colar, colar em níveis, alinhar e apagar', () => {
    const ctx = ctxComTecidos(1, true);
    const id = 'c0';
    ctx.env.setSelection([id]);

    // Ativar e desativar a ferramenta não altera o elemento.
    const selecionar = tool('select', ctx.env);
    selecionar.move(P(0.5, 1));
    selecionar.cancel();
    expect(porId(ctx, id)).toMatchObject({ x: 0, y: 1 });
    ctx.env.setSelection([id]);

    // Mover (base e destino longe da própria pegada, para não capturar nos próprios pontos)
    const mover = tool('move', ctx.env);
    clickAt(mover, -1, -1);
    clickAt(mover, 0, 0);
    expect(porId(ctx, id)).toMatchObject({ x: 1, y: 2 });

    // Alinhar (antes de girar/espelhar, com o eixo do móvel paralelo à parede)
    ctx.store.exec({ type: 'addWall', wall: makeWall({ id: 'w1', typeId: 'wt_alv14', levelId: 'lv_0', a: { x: -1, y: 3 }, b: { x: 5, y: 3 } }) });
    ctx.env.options().alignPrefer = 'eixos';
    const alinhar = tool('align', ctx.env);
    clickAt(alinhar, 2, 3);
    clickAt(alinhar, 1, 2);
    expect(porId(ctx, id).y).toBeCloseTo(3, 6);
    ctx.store.undo();
    expect(porId(ctx, id).y).toBeCloseTo(2, 6);

    // Girar
    const girar = tool('rotate', ctx.env);
    clickAt(girar, 0, 0);
    clickAt(girar, 1, 0);
    expect(girar.type?.('90')).toBe(true);
    expect(porId(ctx, id).rotation).toBeCloseTo(Math.PI / 2, 6);

    // Espelhar
    const espelhar = tool('mirror', ctx.env);
    clickAt(espelhar, 0, 0);
    clickAt(espelhar, 1, 0);
    expect(porId(ctx, id).mirrored).toBe(true);

    // Matriz (3 cópias lineares num só passo)
    ctx.env.options().arrayKind = 'linear';
    ctx.env.options().arrayCount = 3;
    const antesMatriz = componentes(ctx.store.project).length;
    const matriz = tool('array', ctx.env);
    clickAt(matriz, 0, 0);
    clickAt(matriz, 0, 3);
    expect(componentes(ctx.store.project)).toHaveLength(antesMatriz * 3);
    ctx.store.undo();
    expect(componentes(ctx.store.project)).toHaveLength(antesMatriz);

    // Copiar pela ferramenta Copiar
    const copiar = tool('copy', ctx.env);
    clickAt(copiar, 1, 2);
    clickAt(copiar, 4, 2);
    expect(componentes(ctx.store.project)).toHaveLength(2);
    ctx.store.undo();
    expect(componentes(ctx.store.project)).toHaveLength(1);

    // Copiar (buffer) e colar no mesmo nível
    const clip = clipboardFrom(ctx.store.project, [id])!;
    expect(copyableIds(ctx.store.project, [id])).toEqual([id]);
    expect(clip.components).toHaveLength(1);
    setPasteClip(clip);
    const colar = tool('paste', ctx.env);
    colar.move(P(5, 6));
    expect(colar.preview().length).toBeGreaterThan(0);
    colar.click(P(5, 6));
    expect(componentes(ctx.store.project)).toHaveLength(2);
    const colados = componentes(ctx.store.project).filter((c) => c.id !== id);
    expect(colados).toHaveLength(1);
    expect(porId(ctx, colados[0]!.id).familyId).toBe('fam_tecidos_simulacao');
    ctx.store.undo();
    expect(componentes(ctx.store.project)).toHaveLength(1);

    // Colar em outro nível
    const multi = pasteAlignedToLevelsCommand(ctx.store.project, clip, ['lv_1'])!;
    ctx.store.exec(multi.command);
    expect(componentes(ctx.store.project).filter((c) => c.levelId === 'lv_1')).toHaveLength(1);
    ctx.store.undo();

    // Colar pelo comando alinhado
    const alinhado = pasteAlignedCommand(ctx.store.project, clip, 'lv_0')!;
    ctx.store.exec(alinhado.command);
    expect(componentes(ctx.store.project)).toHaveLength(2);
    ctx.store.undo();

    // Apagar e desfazer
    ctx.store.exec({ type: 'deleteElements', ids: [id] });
    expect(componentes(ctx.store.project)).toHaveLength(0);
    ctx.store.undo();
    expect(componentes(ctx.store.project)).toHaveLength(1);

    // O corpo resolve inteiro e tem as duas malhas simuladas.
    const res = resolverComponente(ctx.store.project, porId(ctx, id));
    expect(res.erros).toEqual([]);
    expect(res.corpos?.some((c) => c.material === 'comp_tecido_algodao')).toBe(true);
    expect(res.corpos?.some((c) => c.material === 'comp_tecido_linho')).toBe(true);
  });

  it('cenário grande (200 componentes): selecionar, mover, inserir e apagar não recalcula os outros', () => {
    const ctx = ctxComTecidos(200);
    const ids = componentes(ctx.store.project).map((c) => c.id);
    const referencias = new Map(ids.map((id) => [id, resolverComponente(ctx.store.project, porId(ctx, id))]));
    // O cache devolve a MESMA resolução para todos os componentes com a mesma família/tipo/valores.
    expect(new Set(referencias.values()).size).toBe(1);

    const contarRecalculos = (): number => {
      let mudaram = 0;
      for (const id of ids) {
        if (ctx.store.project.elements[id] === undefined) continue;
        if (resolverComponente(ctx.store.project, porId(ctx, id)) !== referencias.get(id)) mudaram++;
      }
      return mudaram;
    };

    ctx.env.setSelection(['c0', 'c1']);
    expect(contarRecalculos()).toBe(0);

    ctx.env.setSelection(['c0']);
    const tMove = tool('move', ctx.env);
    clickAt(tMove, 0, 1);
    clickAt(tMove, 1, 1);
    expect(porId(ctx, 'c0').x).toBeCloseTo(1, 9);
    expect(contarRecalculos()).toBe(0);

    ctx.store.exec({ type: 'addComponent', component: comp('novo', 10, 10) });
    expect(contarRecalculos()).toBe(0);
    expect(resolverComponente(ctx.store.project, porId(ctx, 'novo'))).toBe(referencias.get('c0'));

    ctx.store.exec({ type: 'deleteElements', ids: ['c199'] });
    expect(contarRecalculos()).toBe(0);
    expect(resolverComponente(ctx.store.project, porId(ctx, 'c0'))).toBe(referencias.get('c0'));

    const inicio = performance.now();
    ctx.env.setSelection(['c0']);
    const t2 = tool('move', ctx.env);
    clickAt(t2, 1, 1);
    clickAt(t2, 2, 1);
    ctx.store.exec({ type: 'addComponent', component: comp('novo2', 12, 10) });
    const dt = performance.now() - inicio;
    expect(dt).toBeLessThan(2000);
    console.log(`[fluidez] travesseiro/colcha (200 componentes): recálculos=${contarRecalculos()}, antes=200 peças resolvidas, depois=0 recalculadas, tempo=${dt.toFixed(1)} ms`);
  });

  it('família grande (120 corpos simulados): inserir um corpo novo reaproveita as malhas dos outros', () => {
    const fam = familiaTecidos();
    const base = fam.corpos![0]!;
    fam.corpos = [
      ...Array.from({ length: 60 }, (_, i) => ({ ...structuredClone(base), id: `trav_${i}`, nome: `Travesseiro ${i}` })),
      ...Array.from({ length: 60 }, (_, i) => ({ ...structuredClone(fam.corpos![1]!), id: `colcha_${i}`, nome: `Colcha ${i}` })),
    ];
    const antes = resolverFamilia(fam, {}).corpos ?? [];
    expect(antes).toHaveLength(120);
    const malhasAntes = antes.map((c) => {
      const r = malhaLocalDoCorpo(c);
      return r.ok ? r.malha : null;
    });
    const nova = { ...structuredClone(base), id: 'trav_120', nome: 'Travesseiro novo' };
    const depoisFam: Familia = { ...fam, corpos: [...fam.corpos!, nova] };
    const depois = resolverFamilia(depoisFam, {}).corpos ?? [];
    expect(depois).toHaveLength(121);
    let recalculados = 0;
    for (let i = 0; i < 120; i++) {
      const r = malhaLocalDoCorpo(depois[i]!);
      if (!r.ok || r.malha !== malhasAntes[i]) recalculados++;
    }
    expect(recalculados).toBe(0);
    expect(depois[120]!.id).toBe('trav_120');
  });
});
