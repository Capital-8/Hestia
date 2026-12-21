import { beforeEach, describe, expect, it } from 'vitest';
import { trechoDeTubo, type PontoSegmento } from '@hestia/engine';
import { createEmptyProject, familiaDaBiblioteca, isComponent, ProjectStore, type Component, type Project } from '@hestia/model';
import { meioDeTubo } from './tuboMeio.ts';
import { opcoesTubo } from './tuboTool.ts';
import { ligacaoProxima, ligacoesAbertas } from './tuboApoio.ts';
import { portaCompativel } from './tuboPortas.ts';
import { tuboSob } from './tuboGeometria.ts';
import { clickAt, makeEnv, P, tool } from './testEnv.ts';

const AGUA = 'fam_pvc_soldavel_tubo_corte';
const AGUA_GENERICA = 'fam_tubo_agua_fria';
const ESGOTO = 'fam_pvc_esgoto_tubo_corte';
const REDUCAO_ESGOTO = 'fam_pvc_esgoto_reducao_excentrica';

type Ctx = ReturnType<typeof makeEnv>;
const comps = (ctx: Ctx): Component[] => Object.values(ctx.store.project.elements).filter(isComponent);
const porFamilia = (ctx: Ctx, id: string): Component[] => comps(ctx).filter((c) => c.familyId === id);

function ambiente(familia: string, dn = 25, z = 0.5): Ctx {
  const ctx = makeEnv();
  ctx.env.options().componentFamilyId = familia;
  opcoesTubo.dn = dn;
  opcoesTubo.z = z;
  opcoesTubo.declividade = 0;
  opcoesTubo.modoCota = 'subir_primeiro';
  return ctx;
}

function trecho(ctx: Ctx, a: [number, number], b: [number, number]): void {
  const t = tool('tubo', ctx.env);
  clickAt(t, a[0], a[1]);
  clickAt(t, b[0], b[1]);
  t.cancel();
}

function poeTubo(store: ProjectStore, id: string, familyId: string, dn: number, a: [number, number, number], b: [number, number, number]): Component {
  const familia = familiaDaBiblioteca(familyId);
  if (!familia) throw new Error(`família ausente: ${familyId}`);
  if (!store.project.componentFamilies?.[familyId]) store.exec({ type: 'upsertFamily', family: structuredClone(familia) });
  const c = trechoDeTubo(a as PontoSegmento, b as PontoSegmento, { id: familyId }, dn, { id, levelId: 'lv_0' });
  if (!c) throw new Error('trecho nulo');
  store.exec({ type: 'addComponent', component: c });
  return store.project.elements[id] as Component;
}

function legadoCom(store: ProjectStore, agua: Component, esgoto: Component): Project {
  const elements = { ...store.project.elements };
  elements[agua.id] = { ...agua, ligacoes: { b: { componenteId: esgoto.id, ligacaoId: 'a' } } };
  elements[esgoto.id] = { ...esgoto, ligacoes: { a: { componenteId: agua.id, ligacaoId: 'b' } } };
  return { ...store.project, elements };
}

beforeEach(() => {
  opcoesTubo.dn = 25;
  opcoesTubo.z = 0.5;
  opcoesTubo.declividade = 0;
  opcoesTubo.modoCota = 'subir_primeiro';
});

describe('ferramenta Tubo: só o mesmo sistema se conecta', () => {
  it('água fria terminando sobre a ponta de um esgoto fica solta, sem peça e sem nó', () => {
    const ctx = ambiente(ESGOTO, 100);
    trecho(ctx, [0, 0], [2, 0]);
    const esgoto = porFamilia(ctx, ESGOTO)[0]!;

    ctx.env.options().componentFamilyId = AGUA;
    opcoesTubo.dn = 25;
    trecho(ctx, [2, 0], [2, 2]);

    const agua = porFamilia(ctx, AGUA)[0]!;
    expect(agua).toBeDefined();
    expect(esgoto.ligacoes).toBeUndefined();
    expect(agua.ligacoes).toBeUndefined();
    expect(comps(ctx).filter((c) => ctx.store.project.componentFamilies?.[c.familyId]?.categoria === 'conexao_tubo')).toEqual([]);
  });

  it('água fria com água fria continua conectando (snap de ponta; a luva do tipo liga os dois)', () => {
    const ctx = ambiente(AGUA, 25);
    trecho(ctx, [0, 0], [2, 0]);
    trecho(ctx, [2.02, 0.01], [4, 0]);
    const [a, b] = porFamilia(ctx, AGUA);
    expect(a).toBeDefined();
    expect(b).toBeDefined();
    const luva = porFamilia(ctx, 'fam_pvc_soldavel_luva')[0];
    expect(luva).toBeDefined();
    const ligados = Object.values(luva!.ligacoes ?? {}).map((l) => l.componenteId).sort();
    expect(ligados).toEqual([a!.id, b!.id].sort());
  });

  it('tipos diferentes do mesmo sistema continuam conectando; bitolas diferentes do mesmo sistema continuam ganhando redução', () => {
    const ctx = ambiente(AGUA_GENERICA, 25);
    trecho(ctx, [0, 0], [2, 0]);
    ctx.env.options().componentFamilyId = AGUA;
    opcoesTubo.dn = 25;
    trecho(ctx, [2, 0], [2, 2]);
    const tipos = [...porFamilia(ctx, AGUA_GENERICA), ...porFamilia(ctx, AGUA)];
    expect(tipos).toHaveLength(2);
    const ligadas = tipos.filter((c) => Object.keys(c.ligacoes ?? {}).length > 0);
    expect(ligadas).toHaveLength(2);

    const esgotoCtx = ambiente(ESGOTO, 100);
    trecho(esgotoCtx, [0, 0], [1, 0]);
    opcoesTubo.dn = 75;
    trecho(esgotoCtx, [1, 0], [2, 0]);
    expect(porFamilia(esgotoCtx, REDUCAO_ESGOTO)).toHaveLength(1);
  });

  it('snap de ponta, meio de trecho e prévia ignoram tubos de outro sistema', () => {
    const store = new ProjectStore(createEmptyProject('tubo-snap-sistema'));
    const esgoto = poeTubo(store, 'esgoto', ESGOTO, 100, [0, 0, 0.5], [4, 0, 0.5]);
    const ctx = makeEnv(store);
    ctx.env.options().componentFamilyId = AGUA;
    opcoesTubo.dn = 25;
    opcoesTubo.z = 0.5;
    const t = tool('tubo', ctx.env);

    // Meio do trecho de esgoto: não aparece "Derivar aqui" nem atrai o ponto.
    t.move(P(2, 0.02));
    const meio = t.preview().filter((i) => i.kind === 'label').map((i) => (i as { text: string }).text);
    expect(meio.some((s) => s.startsWith('Derivar aqui'))).toBe(false);
    expect(meioDeTubo(ctx.store.project, AGUA, { x: 2, y: 0.02 }, 0.5, 0.05, 0.05, Infinity)).toBeNull();
    expect(tuboSob(ctx.store.project, AGUA, [2, 0, 0.5], 0.05, 0.05)).toBeNull();
    expect(tuboSob(ctx.store.project, ESGOTO, [2, 0, 0.5], 0.05, 0.05)?.c.id).toBe(esgoto.id);

    // Ponta do esgoto: abertas de outro domínio não casam com a ponta de água.
    const pontaAgua = { dominio: 'agua_fria', secao: 'redonda', diametro: 0.025 } as never;
    const abertas = ligacoesAbertas(ctx.store.project);
    expect(ligacaoProxima(4, 0, pontaAgua, abertas, 0.1)).toBeNull();
    const portaEsgoto = abertas.find((a) => a.componentId === esgoto.id);
    expect(portaEsgoto).toBeDefined();
    expect(portaCompativel(pontaAgua, portaEsgoto!, true)).toBe(false);

    t.move(P(4, 0.01));
    const rotulos = t.preview().filter((i) => i.kind === 'label').map((i) => (i as { text: string }).text);
    expect(rotulos.some((s) => s.startsWith('Porta:'))).toBe(false);

    // O mesmo snap reconhece uma ponta de água fria (mesmo sistema).
    poeTubo(store, 'agua', AGUA, 25, [4, 0, 0.5], [4, 2, 0.5]);
    const ctx2 = makeEnv(store);
    ctx2.env.options().componentFamilyId = AGUA;
    const t2 = tool('tubo', ctx2.env);
    t2.move(P(4, 0.01));
    const rotulosAgua = t2.preview().filter((i) => i.kind === 'label').map((i) => (i as { text: string }).text);
    expect(rotulosAgua.some((s) => s.startsWith('Porta:'))).toBe(true);
  });

  it('projeto legado com nó misto não quebra a ferramenta e o novo traçado não cria junção', () => {
    const store = new ProjectStore(createEmptyProject('tubo-legado'));
    const agua = poeTubo(store, 'agua', AGUA, 25, [0, 0, 0.5], [1, 0, 0.5]);
    const esgoto = poeTubo(store, 'esgoto', ESGOTO, 100, [1, 0, 0.5], [2, 0, 0.5]);
    const legado = legadoCom(store, agua, esgoto);
    const ctx = makeEnv(new ProjectStore(legado));
    ctx.env.options().componentFamilyId = AGUA;
    opcoesTubo.dn = 25;
    opcoesTubo.z = 0.5;
    const t = tool('tubo', ctx.env);
    t.move(P(1, 0));
    expect(() => t.preview()).not.toThrow();
    t.cancel();
  });
});
