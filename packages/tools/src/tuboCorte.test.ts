import { beforeEach, describe, expect, it } from 'vitest';
import { diagnosticarRede } from '@hestia/engine';
import { FAMILIA_ARMARIO, isComponent, levelElevation, makeLevel, type Component, type Familia } from '@hestia/model';
import { sectionInferContext } from './sectionContext.ts';
import { clickAt, makeEnv, tool } from './testEnv.ts';
import { opcoesTubo } from './tuboTool.ts';
import type { SectionToolContext, ToolEnv } from './types.ts';

const FAMILIA_BLOCO: Familia = {
  ...structuredClone(FAMILIA_ARMARIO),
  id: 'fam_caixa_teste',
  nome: 'Caixa de teste',
  categoria: 'equipamento',
  ligacoes: [],
};

function envEmSecao(line: { a: { x: number; y: number }; b: { x: number; y: number }; depth: number }, elevation = false) {
  const ctx = makeEnv();
  const result = {
    length: Math.hypot(line.b.x - line.a.x, line.b.y - line.a.y),
    zMin: -1,
    zMax: 6,
    cut: [],
    silhouette: [],
    beyond: [],
    openings: [],
    membranes: [],
    levels: [],
  };
  const sec: SectionToolContext = {
    id: 'sec_m20',
    line,
    elevation,
    annotations: () => ({ dimensions: [], texts: [], detailLines: [], detailRegions: [], filledRegions: [], tags: [] }),
    setAnnotations: () => {},
    inferContext: (extra) => sectionInferContext(result, ctx.store.project, ctx.env.levelId(), 0.01, 0.5, { line, ...extra }),
    result: () => result,
    hidden: () => new Set(),
  };
  const env: ToolEnv = {
    ...ctx.env,
    isSectionView: () => true,
    section: () => sec,
  };
  return { ...ctx, env };
}

const comps = (ctx: ReturnType<typeof makeEnv>): Component[] => Object.values(ctx.store.project.elements).filter(isComponent);
const ERROS_REDE = new Set(['conexao_afastada', 'incompativel', 'ligacao_incompativel', 'conexoes_coladas', 'conexao_invalida']);
const errosDeRede = (ctx: ReturnType<typeof makeEnv>) => diagnosticarRede(ctx.store.project).filter((d) => ERROS_REDE.has(d.codigo));

beforeEach(() => {
  opcoesTubo.dn = 25;
  opcoesTubo.z = 0;
  opcoesTubo.declividade = 0;
  opcoesTubo.modoCota = 'subir_primeiro';
});

describe('M20 — ferramentas MEP e Componente em corte e elevação', () => {
  it('Tubo em corte: 2 cliques na vertical criam prumada com cota certa e Ctrl+Z desfaz', () => {
    const ctx = envEmSecao({ a: { x: 0, y: 2 }, b: { x: 10, y: 2 }, depth: 4 }, false);
    ctx.env.options().componentFamilyId = 'fam_pvc_soldavel_tubo_corte';
    const t = tool('tubo', ctx.env);
    clickAt(t, 3, 0.4);
    t.move({ raw: { x: 3, y: 2.7 }, shift: false, ctrl: false, alt: false });
    expect(t.preview().some((i) => i.kind === 'line')).toBe(true);
    clickAt(t, 3, 2.7);

    const tubos = comps(ctx).filter((c) => c.familyId === 'fam_pvc_soldavel_tubo_corte');
    expect(tubos).toHaveLength(1);
    const prumada = tubos[0]!;
    expect(prumada.x).toBeCloseTo(3, 5);
    expect(prumada.y).toBeCloseTo(2, 5);
    expect(prumada.z).toBeCloseTo(0.4, 5);
    expect(prumada.values?.L).toBeCloseTo(2300, 3);
    expect(prumada.inclinacao?.[0]).toBeCloseTo(0, 5);

    ctx.store.undo();
    expect(comps(ctx)).toHaveLength(0);
  });

  it('Tubo em corte: snaps de porta aberta conectam novo trecho horizontal no topo da prumada e comprimento digitado funciona', () => {
    const ctx = envEmSecao({ a: { x: 0, y: 2 }, b: { x: 10, y: 2 }, depth: 4 }, false);
    ctx.env.options().componentFamilyId = 'fam_pvc_soldavel_tubo_corte';
    const t = tool('tubo', ctx.env);
    clickAt(t, 2, 0.5);
    clickAt(t, 2, 2.5);
    // Novo clique em X +2m: continua a cadeia em L na cota 2.5
    clickAt(t, 4, 2.5);
    // Digitar comprimento no corte em direção +t
    t.move({ raw: { x: 6, y: 2.5 }, shift: false, ctrl: false, alt: false });
    expect(t.type('1.5')).toBe(true);

    const lista = comps(ctx);
    const tubos = lista.filter((c) => c.familyId === 'fam_pvc_soldavel_tubo_corte');
    expect(tubos.length).toBe(3);
    // O último trecho entra na luva do tipo no encontro em linha (recuo de 1 mm do lado da bolsa DN 25).
    expect(tubos[2]!.values?.L).toBeCloseTo(1499, 1);
    expect(comps(ctx).some((c) => c.familyId === 'fam_pvc_soldavel_luva')).toBe(true);
    expect(errosDeRede(ctx)).toHaveLength(0);
  });

  it('Peça em linha em elevação: insere registro sobre prumada vertical dividindo em 2 trechos sem erro de rede', () => {
    const ctx = envEmSecao({ a: { x: 0, y: 0 }, b: { x: 10, y: 0 }, depth: 5 }, true);
    ctx.env.options().componentFamilyId = 'fam_pvc_soldavel_tubo_corte';
    ctx.env.options().vistaProfundidade = 1.5;
    const tubo = tool('tubo', ctx.env);
    clickAt(tubo, 4, 0.2);
    clickAt(tubo, 4, 3.0);
    expect(comps(ctx)).toHaveLength(1);

    ctx.env.options().pecaLinhaFamilyId = 'fam_agua_fria_registro_gaveta';
    const reg = tool('pecaLinha', ctx.env);
    reg.move({ raw: { x: 4, y: 1.6 }, shift: false, ctrl: false, alt: false });
    expect(reg.preview().some((i) => i.kind === 'highlight')).toBe(true);
    clickAt(reg, 4, 1.6);

    const todos = comps(ctx);
    const tubos = todos.filter((c) => c.familyId === 'fam_pvc_soldavel_tubo_corte');
    const regs = todos.filter((c) => c.familyId === 'fam_agua_fria_registro_gaveta');
    expect(tubos).toHaveLength(2);
    expect(regs).toHaveLength(1);
    expect(regs[0]!.y).toBeCloseTo(1.5, 4);
    expect(regs[0]!.z).toBeCloseTo(1.6, 2);
    expect(errosDeRede(ctx)).toHaveLength(0);
  });

  it('Ligar em elevação: conecta duas pontas livres visíveis com a mesma rota da planta', () => {
    const ctx = envEmSecao({ a: { x: 0, y: 0 }, b: { x: 12, y: 0 }, depth: 5 }, true);
    ctx.env.options().componentFamilyId = 'fam_pvc_soldavel_tubo_corte';
    ctx.env.options().vistaProfundidade = 2.0;
    const t = tool('tubo', ctx.env);
    clickAt(t, 1, 1.0);
    clickAt(t, 2, 1.0);
    t.cancel();
    clickAt(t, 4, 1.0);
    clickAt(t, 5, 1.0);
    t.cancel();

    const ligar = tool('ligar', ctx.env);
    clickAt(ligar, 2, 1.0);
    clickAt(ligar, 4, 1.0);
    expect(ligar.preview().some((i) => i.kind === 'line')).toBe(true);
    ligar.confirm();

    const tubos = comps(ctx).filter((c) => c.familyId === 'fam_pvc_soldavel_tubo_corte');
    expect(tubos.length).toBeGreaterThanOrEqual(3);
    expect(errosDeRede(ctx)).toHaveLength(0);
  });

  it('Componente em corte: insere na cota clicada descontando a elevação do nível', () => {
    const ctx = envEmSecao({ a: { x: 0, y: 3 }, b: { x: 10, y: 3 }, depth: 4 }, false);
    ctx.store.exec({ type: 'upsertFamily', family: structuredClone(FAMILIA_BLOCO) });
    ctx.env.options().componentFamilyId = FAMILIA_BLOCO.id;
    const lv2 = ctx.store.project.levels[1] ?? makeLevel({ id: 'l2', name: 'P2', elevation: 3.0 });
    if (!ctx.store.project.levels[1]) ctx.store.exec({ type: 'upsertLevel', level: lv2 });
    const envLv2: ToolEnv = { ...ctx.env, levelId: () => lv2.id };
    const compTool = tool('component', envLv2);
    compTool.move({ raw: { x: 5, y: 4.2 }, shift: false, ctrl: false, alt: false });
    expect(compTool.preview().some((i) => i.kind === 'polygon')).toBe(true);
    clickAt(compTool, 5, 4.2);

    const inseridos = comps(ctx);
    expect(inseridos).toHaveLength(1);
    expect(inseridos[0]!.x).toBeCloseTo(5, 5);
    expect(inseridos[0]!.y).toBeCloseTo(3, 5);
    expect(inseridos[0]!.z + levelElevation(ctx.store.project, inseridos[0]!.levelId)).toBeCloseTo(4.2, 5);
  });
});
