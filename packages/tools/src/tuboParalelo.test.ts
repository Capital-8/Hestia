import { beforeEach, describe, expect, it } from 'vitest';
import { opcoesTubo } from './tuboTool.ts';
import { opcoesEletroduto } from './eletrodutoTool.ts';
import { clickAt, P, tool } from './testEnv.ts';
import { diametroExterno } from './tuboParalelo.ts';
import { COR, comps, ELE, ESG, problemas, redeEmL, redeEntreCaixas, redeReta, tubosDe, type Ctx } from './modificarMepTestUtil.ts';

/* Ficha F6a, PARTE 2, item 3: Deslocar e Paralelo sobre tubo e eletroduto. */

beforeEach(() => { opcoesTubo.declividade = 0; opcoesEletroduto.declividade = 0; });
const foto = (ctx: Ctx): string => JSON.stringify(ctx.store.project.elements);
const falasDe = (ctx: Ctx): string[] => {
  const f: string[] = [];
  ctx.env.say = (m: string) => { f.push(m); };
  return f;
};
const yMedio = (t: { a: number[]; b: number[] }): number => ((t.a[1] ?? 0) + (t.b[1] ?? 0)) / 2;

describe('Paralelo (ParallelTool) sobre tubo', () => {
  it('esgoto DN 100: cópia face a face (distância + De) com rede limpa e o original intacto', () => {
    const ctx = redeReta(ESG, 100, 3);
    const t = tool('parallel', ctx.env);
    clickAt(t, 1.5, 0);
    expect(t.type?.('0.2')).toBe(true);
    const ts = tubosDe(ctx);
    expect(ts).toHaveLength(2);
    const de = diametroExterno(ctx.store.project, ts[0]!) / 1000;
    const ys = ts.map(yMedio).sort((a, b) => a - b);
    expect(Math.abs(ys[1]! - ys[0]!)).toBeCloseTo(0.2 + de, 4);
    expect(problemas(ctx.store.project)).toEqual([]);
  });
  it('centro a centro (offsetFrom = axis): a distância digitada é a do eixo', () => {
    const ctx = redeReta(ESG, 100, 3);
    ctx.env.options().offsetFrom = 'axis';
    const t = tool('parallel', ctx.env);
    clickAt(t, 1.5, 0);
    t.type?.('0.3');
    const ys = tubosDe(ctx).map(yMedio).sort((a, b) => a - b);
    expect(Math.abs(ys[1]! - ys[0]!)).toBeCloseTo(0.3, 5);
    ctx.env.options().offsetFrom = 'face';
  });
  it('cursor: o clique cria no lado do cursor e Tab inverte o lado', () => {
    const ctx = redeReta(ESG, 100, 3);
    const t = tool('parallel', ctx.env);
    clickAt(t, 1.5, 0);
    t.move(P(1.5, 0.5));
    t.tab?.();
    t.move(P(1.5, 0.5));
    t.click(P(1.5, 0.5));
    const ys = tubosDe(ctx).map(yMedio);
    expect(Math.min(...ys)).toBeLessThan(-0.3);
  });
  it('dois eletrodutos paralelos: eletroduto rígido, cópia sem ligações', () => {
    const ctx = redeReta(ELE, 20, 3, 0.5, true);
    const t = tool('parallel', ctx.env);
    clickAt(t, 1.5, 0);
    t.type?.('0.05');
    const ts = tubosDe(ctx, ELE);
    expect(ts).toHaveLength(2);
    expect(problemas(ctx.store.project)).toEqual([]);
  });
  it('corrugado paralelo', () => {
    const ctx = redeReta(COR, 20, 3, 0.5, true);
    const t = tool('parallel', ctx.env);
    clickAt(t, 1.5, 0);
    t.type?.('0.05');
    expect(tubosDe(ctx, COR)).toHaveLength(2);
  });
  it('um passo de desfazer', () => {
    const ctx = redeReta(ESG, 100, 3);
    const ant = foto(ctx);
    const t = tool('parallel', ctx.env);
    clickAt(t, 1.5, 0);
    t.type?.('0.2');
    expect(foto(ctx)).not.toBe(ant);
    ctx.store.undo();
    expect(foto(ctx)).toBe(ant);
  });
  it('distância zero ou negativa: não grava e fala', () => {
    const ctx = redeReta(ESG, 100, 3);
    const f = falasDe(ctx);
    const ant = foto(ctx);
    const t = tool('parallel', ctx.env);
    clickAt(t, 1.5, 0);
    expect(t.type?.('0')).toBe(false);
    expect(foto(ctx)).toBe(ant);
    expect(f.join(' ')).toMatch(/maior que zero/);
  });
  it('prévia viva mostra o fantasma e a distância', () => {
    const ctx = redeReta(ESG, 100, 3);
    const t = tool('parallel', ctx.env);
    clickAt(t, 1.5, 0);
    t.move(P(1.5, 0.6));
    expect(t.preview().some((i) => i.kind === 'label')).toBe(true);
    expect(t.preview().length).toBeGreaterThan(2);
  });
  it('trecho do L com conexão ligada: a cópia nasce com as pontas abertas e o aviso diz isso', () => {
    const ctx = redeEmL(ESG, 100);
    const alertas: string[] = [];
    ctx.env.alert = (m) => { alertas.push(m); };
    const n = comps(ctx).length;
    const t = tool('parallel', ctx.env);
    clickAt(t, 1, 0);
    t.type?.('0.3');
    expect(comps(ctx)).toHaveLength(n + 1);
    expect(alertas.join(' ')).toMatch(/aberta/);
    expect(problemas(ctx.store.project)).toEqual([]);
  });
  it('conjunto selecionado (caixa + eletroduto + caixa): a cópia mantém as ligações internas', () => {
    const ctx = redeEntreCaixas(2);
    ctx.env.setSelection(comps(ctx).map((c) => c.id));
    const antes = comps(ctx).reduce((s, c) => s + Object.keys(c.ligacoes ?? {}).length, 0);
    const t = tool('parallel', ctx.env);
    clickAt(t, 1, 0);
    t.type?.('0.4');
    const depois = comps(ctx).reduce((s, c) => s + Object.keys(c.ligacoes ?? {}).length, 0);
    expect(depois).toBe(2 * antes);
    expect(comps(ctx)).toHaveLength(6);
    expect(problemas(ctx.store.project)).toEqual([]);
  });
});

describe('Deslocar (OffsetTool) sobre tubo', () => {
  it('copia para o lado do cursor na distância da barra (face a face)', () => {
    const ctx = redeReta(ESG, 100, 3);
    ctx.env.options().offsetDistance = 0.25;
    ctx.env.options().offsetCopy = true;
    const t = tool('offset', ctx.env);
    clickAt(t, 1.5, 0.3);
    const ts = tubosDe(ctx);
    expect(ts).toHaveLength(2);
    const de = diametroExterno(ctx.store.project, ts[0]!) / 1000;
    const ys = ts.map(yMedio).sort((a, b) => a - b);
    expect(ys[1]! - ys[0]!).toBeCloseTo(0.25 + de, 4);
    ctx.env.options().offsetCopy = false;
  });
  it('sem cópia: o trecho se desloca e a conexão vizinha acompanha (rede limpa)', () => {
    const ctx = redeEmL(ESG, 100);
    ctx.env.options().offsetDistance = 0.2;
    ctx.env.options().offsetCopy = false;
    const t = tool('offset', ctx.env);
    const n = comps(ctx).length;
    clickAt(t, 1, 0.3);
    expect(comps(ctx)).toHaveLength(n);
    expect(problemas(ctx.store.project)).toEqual([]);
    expect(tubosDe(ctx).some((x) => Math.abs(yMedio(x)) > 0.1)).toBe(true);
  });
  it('eletroduto: deslocar copia com a mesma bitola', () => {
    const ctx = redeReta(ELE, 25, 3, 0.5, true);
    ctx.env.options().offsetDistance = 0.1;
    ctx.env.options().offsetCopy = true;
    const t = tool('offset', ctx.env);
    clickAt(t, 1.5, -0.2);
    const ts = tubosDe(ctx, ELE);
    expect(ts).toHaveLength(2);
    expect(new Set(ts.map((x) => x.tubo.dn)).size).toBe(1);
    ctx.env.options().offsetCopy = false;
  });
  it('um passo de desfazer', () => {
    const ctx = redeReta(ESG, 100, 3);
    const ant = foto(ctx);
    ctx.env.options().offsetDistance = 0.2;
    ctx.env.options().offsetCopy = true;
    const t = tool('offset', ctx.env);
    clickAt(t, 1.5, 0.3);
    ctx.store.undo();
    expect(foto(ctx)).toBe(ant);
    ctx.env.options().offsetCopy = false;
  });
  it('prévia viva do deslocamento', () => {
    const ctx = redeReta(ESG, 100, 3);
    ctx.env.options().offsetDistance = 0.2;
    const t = tool('offset', ctx.env);
    t.move(P(1.5, 0.3));
    expect(t.preview().length).toBeGreaterThan(1);
  });
  it('Alt solta as ligações do trecho deslocado, com alerta', () => {
    const ctx = redeEmL(ESG, 100);
    const alertas: string[] = [];
    ctx.env.alert = (m) => { alertas.push(m); };
    ctx.env.options().offsetDistance = 0.2;
    ctx.env.options().offsetCopy = false;
    const t = tool('offset', ctx.env);
    t.move(P(1, 0.3, { alt: true }));
    t.click(P(1, 0.3, { alt: true }));
    expect(alertas.join(' ')).toMatch(/desfeita/);
  });
});
