import { beforeEach, describe, expect, it } from 'vitest';
import { familiaDaBiblioteca, isComponent, type Component } from '@hestia/model';
import { diagnosticarRede, FATOR_RAIO_MINIMO_PROVISORIO, ligacaoNoMundo, resolverComponente, tangenteDoCanto } from '@hestia/engine';
import { FAMILIA_ELETRODUTO, opcoesEletroduto } from './eletrodutoTool.ts';
import { sectionInferContext } from './sectionContext.ts';
import { extremosDoTubo } from './tuboGeometria.ts';
import { clickAt, makeEnv, P, tool } from './testEnv.ts';
import type { SectionToolContext, ToolEnv } from './types.ts';

/*
 * Ferramenta Eletroduto no modo CORRUGADO (ficha F2): cada clique cria um trecho reto ligado ao anterior por ligação flexível, sem peça
 * no canto; direção e cota livres; raio mínimo de curvatura conferido (fator provisório do tipo, CONFERIR).
 */

const CORRUGADO = 'fam_eletroduto_corrugado_amarelo';
const CAIXA = 'fam_eletrica_caixa_4x4';
const R20 = FATOR_RAIO_MINIMO_PROVISORIO * 20; // mm; o DE da bitola 20 do catálogo é 20 mm
type Ctx = ReturnType<typeof makeEnv>;
const comps = (ctx: Ctx): Component[] => Object.values(ctx.store.project.elements).filter(isComponent);
const trechos = (ctx: Ctx): Component[] => comps(ctx).filter((c) => c.familyId === CORRUGADO);
const avisosDeRede = (ctx: Ctx) => diagnosticarRede(ctx.store.project).filter((d) => ['conexao_afastada', 'incompativel', 'conexoes_coladas', 'conexao_invalida', 'curvatura_fechada'].includes(d.codigo));

function ambiente() {
  const ctx = makeEnv();
  const msgs: string[] = [];
  ctx.env.say = (m: string) => { msgs.push(m); };
  return { ctx, msgs, t: tool('eletroduto', ctx.env) };
}

function caixa(ctx: Ctx, id: string, x: number, y: number, rot = 0): Component {
  const f = familiaDaBiblioteca(CAIXA);
  if (!f) throw new Error('caixa ausente');
  if (!ctx.store.project.componentFamilies?.[CAIXA]) ctx.store.exec({ type: 'upsertFamily', family: structuredClone(f) });
  const c = { id, kind: 'component', familyId: CAIXA, typeId: f.tipos[0]?.id ?? null, levelId: 'lv_0', x, y, z: 0.5, rotation: (rot * Math.PI) / 180, mirrored: false, values: { L: 100, A: 100, P: 50 }, mark: '' } as unknown as Component;
  ctx.store.exec({ type: 'addComponent', component: c });
  return ctx.store.project.elements[id] as Component;
}
function entrada(ctx: Ctx, c: Component, lig: string): { x: number; y: number; z: number } {
  const l = resolverComponente(ctx.store.project, c).ligacoes?.find((q) => q.id === lig);
  if (!l) throw new Error(`ligação ausente: ${lig}`);
  const [x, y, z] = ligacaoNoMundo(l, c).posicaoMundo;
  return { x, y, z };
}

beforeEach(() => {
  opcoesEletroduto.dn = 20;
  opcoesEletroduto.z = 0.5;
  opcoesEletroduto.declividade = 0;
  opcoesEletroduto.modoCota = 'subir_primeiro';
  opcoesEletroduto.familiaId = CORRUGADO;
});

describe('Eletroduto corrugado: traçado livre', () => {
  it('4 cantos livres de 90°: 5 trechos ligados em cadeia, nenhuma peça (curva, luva, tê) criada', () => {
    const { ctx, t } = ambiente();
    for (const [x, y] of [[0, 0], [1, 0], [1, 1], [0, 1], [0, 2], [1, 2]] as const) clickAt(t, x, y);
    const ts = trechos(ctx);
    expect(ts).toHaveLength(5);
    expect(comps(ctx)).toHaveLength(5);
    const ordem = [...ts].sort((a, b) => a.id.localeCompare(b.id));
    const ligados = ts.filter((c) => c.ligacoes?.b !== undefined).length;
    expect(ligados).toBe(4);
    for (const c of ordem) for (const cx of Object.values(c.ligacoes ?? {})) expect(trechos(ctx).some((o) => o.id === cx.componenteId)).toBe(true);
  });
  it('só a família do corrugado entra no projeto (sem curva, luva nem tê do catálogo por trás)', () => {
    const { ctx, t } = ambiente();
    clickAt(t, 0, 0);
    clickAt(t, 1, 0);
    clickAt(t, 1, 1);
    expect(Object.keys(ctx.store.project.componentFamilies ?? {})).toEqual([CORRUGADO]);
  });
  it('mudança de cota entre cliques (painel muda o z): sobe na prumada e segue na nova cota, sem peça (como nos demais sistemas)', () => {
    const { ctx, t } = ambiente();
    clickAt(t, 0, 0);
    clickAt(t, 1, 0);
    opcoesEletroduto.z = 1.4;
    clickAt(t, 2, 0);
    const ts = trechos(ctx);
    expect(ts).toHaveLength(3);
    expect(comps(ctx)).toHaveLength(3);
    const ext = ts.map((c) => extremosDoTubo(ctx.store.project, c)!);
    const prumada = ext.filter((e) => Math.hypot(e.b[0] - e.a[0], e.b[1] - e.a[1]) < 1e-6);
    expect(prumada).toHaveLength(1);
    expect(Math.abs(prumada[0]!.b[2] - prumada[0]!.a[2])).toBeCloseTo(0.9, 6);
    expect(Math.max(...ext.flatMap((e) => [e.a[2], e.b[2]]))).toBeCloseTo(1.4, 6);
    expect(avisosDeRede(ctx)).toEqual([]);
  });
  it('a rede fica sem avisos de afastada, incompatível, coladas ou curvatura nos cantos válidos', () => {
    const { ctx, t } = ambiente();
    for (const [x, y] of [[0, 0], [1, 0], [1, 1], [0.2, 1.4]] as const) clickAt(t, x, y);
    expect(avisosDeRede(ctx)).toEqual([]);
    // As únicas pontas abertas são as duas do começo e do fim da cadeia.
    expect(diagnosticarRede(ctx.store.project).filter((d) => d.codigo === 'ligacao_aberta')).toHaveLength(2);
  });
  it('clicar no meio de um trecho corrugado BLOQUEIA (sem tê): nada além do trecho novo, nada gravado', () => {
    const { ctx, t } = ambiente();
    clickAt(t, 0, 0);
    clickAt(t, 2, 0);
    t.cancel?.();
    const t2 = tool('eletroduto', ctx.env);
    clickAt(t2, 1, 0);
    clickAt(t2, 1, 1);
    expect(comps(ctx).filter((c) => c.familyId !== CORRUGADO)).toEqual([]);
    expect(trechos(ctx)).toHaveLength(1);
  });
});

describe('Eletroduto corrugado: raio mínimo de curvatura', () => {
  // A grade do teste é de 0,1 m e o raio mínimo do DN 20 é de 120 mm (6 × DE 20 mm): trecho de 0,1 m não cabe o canto de 90°, de 0,2 m cabe.
  it('aceita o canto de 90° quando os dois trechos cabem a tangente (R)', () => {
    const { ctx, t } = ambiente();
    clickAt(t, 0, 0);
    clickAt(t, 0.2, 0);
    clickAt(t, 0.2, 0.2);
    expect(trechos(ctx)).toHaveLength(2);
  });
  it('bloqueia o trecho curto demais para o canto, com o motivo e "aumentar o trecho para N mm" pela geometria', () => {
    const { ctx, msgs, t } = ambiente();
    clickAt(t, 0, 0);
    clickAt(t, 1, 0);
    clickAt(t, 1, 0.1);
    expect(trechos(ctx)).toHaveLength(1);
    const fala = msgs[msgs.length - 1] ?? '';
    expect(fala).toContain('Bloqueado');
    expect(fala).toContain('raio mínimo de curvatura');
    expect(fala).toContain(`aumentar o trecho para ${Math.ceil(tangenteDoCanto(R20, 90))} mm`);
  });
  it('a sugestão serve: com o comprimento sugerido (digitado) o mesmo canto passa', () => {
    const { ctx, t } = ambiente();
    clickAt(t, 0, 0);
    clickAt(t, 1, 0);
    clickAt(t, 1, 0.1);
    expect(trechos(ctx)).toHaveLength(1);
    expect(t.type(String(Math.ceil(tangenteDoCanto(R20, 90)) / 1000).replace('.', ','))).toBe(true);
    expect(trechos(ctx)).toHaveLength(2);
  });
  it('bloqueia quando o trecho ANTERIOR é curto demais para o canto (já gravado)', () => {
    const { ctx, msgs, t } = ambiente();
    clickAt(t, 0, 0);
    clickAt(t, 0.1, 0);
    clickAt(t, 0.1, 1);
    expect(trechos(ctx)).toHaveLength(1);
    expect(msgs[msgs.length - 1]).toContain('trecho anterior');
  });
  it('canto de 45° pede menos trecho que o de 90°: com o trecho anterior de 0,1 m o 45° passa e o 90° não', () => {
    expect(tangenteDoCanto(R20, 45)).toBeLessThan(tangenteDoCanto(R20, 90));
    const a45 = ambiente();
    clickAt(a45.t, 0, 0);
    clickAt(a45.t, 0.1, 0);
    clickAt(a45.t, 1.1, 1);
    expect(trechos(a45.ctx)).toHaveLength(2);
    const a90 = ambiente();
    clickAt(a90.t, 0, 0);
    clickAt(a90.t, 0.1, 0);
    clickAt(a90.t, 0.1, 1);
    expect(trechos(a90.ctx)).toHaveLength(1);
  });
  it('comprimento mínimo do trecho (B2): 5 mm digitados são bloqueados', () => {
    const { ctx, msgs, t } = ambiente();
    clickAt(t, 0, 0);
    t.move(P(1, 0));
    expect(t.type('0,005')).toBe(true);
    expect(trechos(ctx)).toHaveLength(0);
    expect(msgs[msgs.length - 1]).toContain('trecho curto demais');
  });
  it('a prévia do trecho bloqueado fica vermelha e mostra o motivo', () => {
    const { t } = ambiente();
    clickAt(t, 0, 0);
    clickAt(t, 1, 0);
    t.move(P(1, 0.1));
    const itens = t.preview();
    expect(itens.some((i) => 'tone' in i && i.tone === 'invalid')).toBe(true);
    expect(itens.some((i) => i.kind === 'label' && i.text.includes('Bloqueado'))).toBe(true);
  });
});

describe('Eletroduto corrugado: caixa e dispositivo', () => {
  it('caixa nas duas pontas: liga nas entradas e a rede fica sem avisos nem pontas abertas do trecho', () => {
    const { ctx, t } = ambiente();
    const cx1 = caixa(ctx, 'cx1', 0, 0);
    const cx2 = caixa(ctx, 'cx2', 2.025, 1, 90);
    const p1 = entrada(ctx, cx1, 'd');
    const p2 = entrada(ctx, cx2, 'c');
    opcoesEletroduto.z = p1.z;
    clickAt(t, p1.x, p1.y);
    clickAt(t, p2.x, p1.y);
    clickAt(t, p2.x, p2.y);
    const ts = trechos(ctx).sort((a, b) => a.id.localeCompare(b.id));
    expect(ts).toHaveLength(2);
    const caixas = comps(ctx).filter((c) => c.familyId === CAIXA);
    expect(caixas.find((c) => c.id === 'cx1')?.ligacoes?.d?.componenteId).toBeDefined();
    expect(caixas.find((c) => c.id === 'cx2')?.ligacoes?.c?.componenteId).toBeDefined();
    expect(avisosDeRede(ctx)).toEqual([]);
    expect(diagnosticarRede(ctx.store.project).filter((d) => d.codigo === 'ligacao_aberta' && ts.some((c) => c.id === d.elementId))).toEqual([]);
  });
  it('de uma caixa a outra em linha oblíqua: a ligação flexível aceita a direção livre (sem "incompatível")', () => {
    const { ctx, t } = ambiente();
    const cx1 = caixa(ctx, 'cx1', 0, 0);
    const cx2 = caixa(ctx, 'cx2', 2.025, 1, 90);
    const p1 = entrada(ctx, cx1, 'd');
    const p2 = entrada(ctx, cx2, 'c');
    opcoesEletroduto.z = p1.z;
    clickAt(t, p1.x, p1.y);
    clickAt(t, p2.x, p2.y);
    const ts = trechos(ctx);
    expect(ts).toHaveLength(1);
    const ext = extremosDoTubo(ctx.store.project, ts[0]!)!;
    expect(Math.abs(ext.b[0] - ext.a[0])).toBeGreaterThan(0.5);
    expect(Math.abs(ext.b[1] - ext.a[1])).toBeGreaterThan(0.5);
    expect(diagnosticarRede(ctx.store.project).filter((d) => d.codigo === 'incompativel')).toEqual([]);
  });
  it('T1 direção livre em planta, corte e 3D com curva suave dentro do raio mínimo', () => {
    const { ctx, t } = ambiente();
    // Em planta: trecho diagonal em 30° seguido de curva suave em 60° (tangente cabe no raio).
    clickAt(t, 0, 0);
    clickAt(t, 1, 0.6);
    clickAt(t, 1.5, 1.8);
    expect(trechos(ctx)).toHaveLength(2);
    expect(avisosDeRede(ctx)).toEqual([]);

    // Em corte: trecho inclinado livre entre duas cotas num plano de corte vertical.
    const ctxSec = makeEnv();
    const secLine = { a: { x: 0, y: 0 }, b: { x: 5, y: 0 }, depth: 1 };
    const secResult = { length: 5, zMin: -1, zMax: 5, cut: [], silhouette: [], beyond: [], openings: [], membranes: [], levels: [] };
    const sec: SectionToolContext = {
      id: 'sec_t1',
      line: secLine,
      elevation: false,
      annotations: () => ({ dimensions: [], texts: [], detailLines: [], detailRegions: [], filledRegions: [], tags: [] }),
      setAnnotations: () => {},
      inferContext: (extra) => sectionInferContext(secResult, ctxSec.store.project, ctxSec.env.levelId(), 0.01, 0.5, { line: secLine, ...extra }),
      result: () => secResult,
      hidden: () => new Set(),
    };
    const envSec: ToolEnv = { ...ctxSec.env, isSectionView: () => true, section: () => sec };
    const tSec = tool('eletroduto', envSec);
    tSec.click({ raw: { x: 0.2, y: 0.4 }, alt: false, shift: false, ctrl: false });
    tSec.click({ raw: { x: 1.6, y: 2.1 }, alt: false, shift: false, ctrl: false });
    const tsSec = trechos(ctxSec);
    expect(tsSec).toHaveLength(1);
    const eSec = extremosDoTubo(ctxSec.store.project, tsSec[0]!)!;
    expect(Math.hypot(eSec.b[0] - eSec.a[0], eSec.b[1] - eSec.a[1])).toBeGreaterThan(1);
    expect(Math.abs(eSec.b[2] - eSec.a[2])).toBeGreaterThan(1);

    // Em 3D: trecho oblíquo com variação nos 3 eixos clicando em superfícies 3D distintas.
    const ctx3d = makeEnv();
    const t3d = tool('eletroduto', ctx3d.env);
    t3d.click({
      raw: { x: 0, y: 0 },
      alt: false,
      shift: false,
      ctrl: false,
      ray3d: { origem: [0, 0, 10], direcao: [0, 0, -1] },
      superficies3d: [{ elementId: 'lv_0', ponto: [0, 0, 0.5], distancia: 9.5 }],
    });
    t3d.click({
      raw: { x: 1.2, y: 0.9 },
      alt: false,
      shift: false,
      ctrl: false,
      ray3d: { origem: [1.2, 0.9, 10], direcao: [0, 0, -1] },
      superficies3d: [{ elementId: 'lv_0', ponto: [1.2, 0.9, 1.9], distancia: 8.1 }],
    });
    const ts3d = trechos(ctx3d);
    expect(ts3d).toHaveLength(1);
    const e3d = extremosDoTubo(ctx3d.store.project, ts3d[0]!)!;
    expect(Math.abs(e3d.b[0] - e3d.a[0])).toBeCloseTo(1.2, 6);
    expect(Math.abs(e3d.b[1] - e3d.a[1])).toBeCloseTo(0.9, 6);
    expect(Math.abs(e3d.b[2] - e3d.a[2])).toBeCloseTo(1.4, 6);
  });
});

describe('Eletroduto corrugado: desfazer e rígido', () => {
  it('desfazer em um passo remove o último clique inteiro (trecho, ligação e, no primeiro, a família)', () => {
    const { ctx, t } = ambiente();
    clickAt(t, 0, 0);
    clickAt(t, 1, 0);
    clickAt(t, 1, 1);
    expect(trechos(ctx)).toHaveLength(2);
    ctx.store.undo();
    expect(trechos(ctx)).toHaveLength(1);
    expect(trechos(ctx)[0]?.ligacoes?.b).toBeUndefined();
    ctx.store.undo();
    expect(trechos(ctx)).toHaveLength(0);
    expect(ctx.store.project.componentFamilies?.[CORRUGADO]).toBeUndefined();
  });
  it('rígido inalterado: com o tipo rígido o canto continua levando a curva 90° da Krona', () => {
    opcoesEletroduto.familiaId = FAMILIA_ELETRODUTO;
    const { ctx, t } = ambiente();
    clickAt(t, 0, 0);
    clickAt(t, 1, 0);
    clickAt(t, 1, 1);
    expect(comps(ctx).filter((c) => c.familyId === 'fam_eletrica_curva90')).toHaveLength(1);
    expect(comps(ctx).filter((c) => c.familyId === CORRUGADO)).toHaveLength(0);
  });
  it('alternar rígido e corrugado na mesma sessão: cada um segue o seu motor', () => {
    const { ctx, t } = ambiente();
    clickAt(t, 0, 0);
    clickAt(t, 1, 0);
    clickAt(t, 1, 1);
    t.cancel?.();
    opcoesEletroduto.familiaId = FAMILIA_ELETRODUTO;
    const t2 = tool('eletroduto', ctx.env);
    clickAt(t2, 3, 0);
    clickAt(t2, 4, 0);
    clickAt(t2, 4, 1);
    expect(trechos(ctx)).toHaveLength(2);
    expect(comps(ctx).filter((c) => c.familyId === 'fam_eletrica_curva90')).toHaveLength(1);
  });
});
