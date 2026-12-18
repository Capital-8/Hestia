import { malhaLocalDoCorpo, resolverComponente, resolverFamilia } from '@hestia/engine';
import {
  FAMILIA_ARMARIO,
  corpoEstofadoInflado,
  isComponent,
  makeLevel,
  type Component,
  type Familia,
  type Project,
} from '@hestia/model';
import { describe, expect, it } from 'vitest';
import { clipboardFrom, copyableIds, pasteAlignedCommand } from './clipboard.ts';
import { pasteAlignedToLevelsCommand } from './pasteLevels/command.ts';
import { setPasteClip } from './pasteTool.ts';
import { clickAt, makeEnv, P, tool } from './testEnv.ts';

const OPCOES = {
  contorno: 'retangulo' as const,
  larguraM: 0.5,
  profundidadeM: 0.5,
  espessuraBordaM: 0.12,
  pressaoM: 0.04,
  pressaoBaseM: 0,
  vincoBorda: 0.8,
  divisoes: 12,
  raioCantoM: 0.06,
  costuraRebaixadaM: 0.004,
  gomosLargura: 3,
  gomosProfundidadeM: 0.008,
};

function familiaEstofado(): Familia {
  const f = structuredClone(FAMILIA_ARMARIO);
  f.id = 'fam_estofado_modificar';
  f.nome = 'Almofada';
  f.categoria = 'mobiliario';
  f.corpos = [corpoEstofadoInflado('estofado', 'Almofada', OPCOES, { material: 'comp_tecido_couro' })];
  f.corposSubstituemPecas3d = true;
  return f;
}

const comp = (id: string, x: number, y: number, levelId = 'lv_0'): Omit<Component, 'order'> => ({
  id, kind: 'component', familyId: 'fam_estofado_modificar', typeId: null, levelId,
  x, y, z: 0, rotation: 0, mirrored: false, mark: id,
});

function ctxComEstofado(quantos = 1, nivelExtra = false) {
  const ctx = makeEnv();
  ctx.store.exec({ type: 'upsertFamily', family: familiaEstofado() });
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

describe('elementos novos (corpo de estofado): todas as ferramentas do Modificar funcionam', () => {
  it('mover, girar, espelhar, matriz, copiar, colar, colar em níveis e apagar', () => {
    const ctx = ctxComEstofado(1, true);
    const id = 'c0';
    ctx.env.setSelection([id]);

    // Mover
    const mover = tool('move', ctx.env);
    clickAt(mover, 0, 1);
    clickAt(mover, 1, 2);
    expect(porId(ctx, id)).toMatchObject({ x: 1, y: 2 });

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

    // Copiar (buffer)
    const clip = clipboardFrom(ctx.store.project, [id])!;
    expect(copyableIds(ctx.store.project, [id])).toEqual([id]);
    expect(clip.components).toHaveLength(1);

    // Colar no mesmo nível (PasteTool)
    setPasteClip(clip);
    const colar = tool('paste', ctx.env);
    colar.move(P(5, 6));
    expect(colar.preview().length).toBeGreaterThan(0);
    colar.click(P(5, 6));
    expect(componentes(ctx.store.project)).toHaveLength(2);
    const colados = componentes(ctx.store.project).filter((c) => c.id !== id);
    expect(colados).toHaveLength(1);
    expect(porId(ctx, colados[0]!.id).familyId).toBe('fam_estofado_modificar');
    ctx.store.undo();
    expect(componentes(ctx.store.project)).toHaveLength(1);

    // Colar em outro nível
    const multi = pasteAlignedToLevelsCommand(ctx.store.project, clip, ['lv_1'])!;
    ctx.store.exec(multi.command);
    expect(componentes(ctx.store.project).filter((c) => c.levelId === 'lv_1')).toHaveLength(1);
    ctx.store.undo();

    // Copiar/colar pelo comando alinhado
    const colado = pasteAlignedCommand(ctx.store.project, clip, 'lv_0')!;
    ctx.store.exec(colado.command);
    expect(componentes(ctx.store.project)).toHaveLength(2);
    ctx.store.undo();

    // Apagar
    ctx.store.exec({ type: 'deleteElements', ids: [id] });
    expect(componentes(ctx.store.project)).toHaveLength(0);
    ctx.store.undo();
    expect(componentes(ctx.store.project)).toHaveLength(1);
    // O corpo resolve inteiro depois de todas as operações.
    const res = resolverComponente(ctx.store.project, porId(ctx, id));
    expect(res.erros).toEqual([]);
    expect(res.corpos?.some((c) => c.material === 'comp_tecido_couro')).toBe(true);
  });

  it('alinhar o componente do estofado a uma parede desloca só ele e desfaz em um passo', () => {
    const ctx = ctxComEstofado(1);
    ctx.store.exec({
      type: 'addWall',
      wall: {
        id: 'w1', kind: 'wall', levelId: 'lv_0', typeId: 'wt_alv14', a: { x: -1, y: 3 }, b: { x: 5, y: 3 },
        sag: 0, thickness: 0.14, height: 2.8, locationLine: 'wallCenter', order: 0,
      } as never,
    });
    ctx.env.options().alignPrefer = 'eixos';
    const alinhar = tool('align', ctx.env);
    clickAt(alinhar, 2, 3);
    clickAt(alinhar, 0, 1);
    expect(porId(ctx, 'c0').y).toBeCloseTo(3, 6);
    expect(porId(ctx, 'c0').x).toBeCloseTo(0, 6);
    ctx.store.undo();
    expect(porId(ctx, 'c0').y).toBeCloseTo(1, 6);
  });

  it('cenário grande (200 componentes): selecionar, mover, inserir e apagar não recalcula os outros', () => {
    const ctx = ctxComEstofado(200);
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

    // Selecionar não resolve nem recalcula ninguém.
    ctx.env.setSelection(['c0', 'c1']);
    expect(contarRecalculos()).toBe(0);

    // Mover um componente: só o objeto dele muda; a resolução continua a mesma para todos.
    ctx.env.setSelection(['c0']);
    const tMove = tool('move', ctx.env);
    clickAt(tMove, 0, 1);
    clickAt(tMove, 1, 1);
    expect(porId(ctx, 'c0').x).toBeCloseTo(1, 9);
    expect(contarRecalculos()).toBe(0);

    // Inserir um novo componente: a família não é re-resolvida; a resolução reaproveitada é a mesma.
    ctx.store.exec({ type: 'addComponent', component: comp('novo', 10, 10) });
    expect(contarRecalculos()).toBe(0);
    expect(resolverComponente(ctx.store.project, porId(ctx, 'novo'))).toBe(referencias.get('c0'));

    // Apagar um componente: idem para os 200 restantes.
    ctx.store.exec({ type: 'deleteElements', ids: ['c199'] });
    expect(contarRecalculos()).toBe(0);
    expect(resolverComponente(ctx.store.project, porId(ctx, 'c0'))).toBe(referencias.get('c0'));

    // Teto de tempo folgado para selecionar + mover + inserir num projeto de 200 componentes.
    const inicio = performance.now();
    ctx.env.setSelection(['c0']);
    const t2 = tool('move', ctx.env);
    clickAt(t2, 1, 1);
    clickAt(t2, 2, 1);
    ctx.store.exec({ type: 'addComponent', component: comp('novo2', 12, 10) });
    expect(performance.now() - inicio).toBeLessThan(2000);
  });

  it('família grande (120 corpos de estofado): inserir um body novo reaproveita as malhas dos outros', () => {
    const fam = familiaEstofado();
    const corpos = Array.from({ length: 120 }, (_, i) =>
      corpoEstofadoInflado(`est_${i}`, `Almofada ${i}`, OPCOES, { material: i % 2 === 0 ? 'comp_tecido_couro' : 'comp_tecido_linho' }),
    );
    fam.corpos = corpos;
    const antes = resolverFamilia(fam, {}).corpos ?? [];
    expect(antes).toHaveLength(120);
    const malhasAntes = antes.map((c) => {
      const r = malhaLocalDoCorpo(c);
      return r.ok ? r.malha : null;
    });

    // Inserir mais um corpo: os 120 anteriores continuam com a MESMA malha resolvida (nenhum é refeito).
    const depoisFam: Familia = {
      ...fam,
      corpos: [...fam.corpos!, corpoEstofadoInflado('est_120', 'Nova', OPCOES, { material: 'comp_tecido_couro' })],
    };
    const depois = resolverFamilia(depoisFam, {}).corpos ?? [];
    expect(depois).toHaveLength(121);
    let recalculados = 0;
    for (let i = 0; i < 120; i++) {
      const r = malhaLocalDoCorpo(depois[i]!);
      if (!r.ok || r.malha !== malhasAntes[i]) recalculados++;
    }
    expect(recalculados).toBe(0);
    expect(depois[120]!.id).toBe('est_120');
  });
});
