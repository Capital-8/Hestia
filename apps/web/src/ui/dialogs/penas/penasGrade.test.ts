import { describe, expect, it } from 'vitest';
import { PEN_FUNCTIONS, PEN_LAYERED, comTabelaDePenas, createEmptyProject, defaultPenTable, type LayerFunction, type PenKey, type PenTable } from '@hestia/model';
import {
  COLUNAS, GRADE_INICIAL, LINHAS, andar, chaveDa, funcoesUsadas, lerValor, linhasEscolhidas, segue, teclar, tipoInicial, valoresAoSeguir, valoresDoComeco, valoresNaGrade,
  type EstadoGrade, type FuncoesUsadas,
} from './penasGrade.ts';

const usadas = (muda: Partial<Record<(typeof PEN_LAYERED)[number], LayerFunction[]>> = {}): FuncoesUsadas =>
  Object.fromEntries(PEN_LAYERED.map((e) => [e, new Set(muda[e] ?? PEN_FUNCTIONS)])) as unknown as FuncoesUsadas;
const em = (col: number, linha: number, ate = linha, texto = ''): EstadoGrade => ({ col, linha, ate, texto });
const tecla = (key: string, mais: Partial<{ shiftKey: boolean; ctrlKey: boolean }> = {}) => ({ key, shiftKey: false, ctrlKey: false, metaKey: false, altKey: false, ...mais });
const por = (t: PenTable, m: ReadonlyMap<PenKey, number>): PenTable => ({ ...t, rows: { ...t.rows, ...Object.fromEntries([...m].map(([k, mm]) => [k, { ...t.rows[k], mm }])) } });

describe('grade de camadas por função', () => {
  const t = defaultPenTable();

  it('em Todos, a pena vai para os elementos que seguem e respeita a exceção', () => {
    const comExcecao = por(t, new Map<PenKey, number>([['roof.layer.structure', 0.7]]));
    const m = valoresNaGrade(comExcecao, em(0, 0), usadas(), 0.5);
    expect(m.get('all.layer.structure')).toBe(0.5);
    expect(m.get('wall.layer.structure')).toBe(0.5);
    expect(m.has('roof.layer.structure')).toBe(false);
  });

  it('num elemento, muda só ele; Delete volta a seguir Todos', () => {
    const m = valoresNaGrade(t, em(1, 1), usadas(), 0.35);
    expect([...m]).toEqual([['wall.layer.substrate', 0.35]]);
    const t2 = por(t, m);
    expect(segue(t2, 1, 1)).toBe(false);
    const volta = valoresAoSeguir(t2, em(1, 1), usadas());
    expect(segue(por(t2, volta), 1, 1)).toBe(true);
    expect(valoresAoSeguir(t2, em(0, 1), usadas()).size).toBe(0);
  });

  it('a faixa escolhida pula função que o elemento não usa', () => {
    const u = usadas({ floor: ['substrate', 'finish1'] });
    expect(linhasEscolhidas(em(2, 0, 6), u)).toEqual([1, 4, 6]);
  });

  it('1 a 6 aplica a pena e desce; o fim da coluna passa ao próximo elemento', () => {
    const r = teclar(t, em(0, 0), usadas(), tecla('5'))!;
    expect(r.gravar!.get('all.layer.structure')).toBe(0.5);
    expect(r.estado).toEqual(em(0, 1));
    expect(teclar(t, em(0, 6), usadas(), tecla('6'))!.estado).toEqual(em(1, 0));
    expect(andar(em(5, 6), usadas(), 1, 0)).toEqual(em(5, 6));
  });

  it('valor digitado: 0,30 e Enter; Esc cancela sem gravar e, sem digitação, deixa a janela fechar', () => {
    let s = GRADE_INICIAL;
    for (const k of ['0', '.', '3', '0']) s = teclar(t, s, usadas(), tecla(k))!.estado;
    expect(s.texto).toBe('0,30');
    const r = teclar(t, s, usadas(), tecla('Enter'))!;
    expect(r.gravar!.get('all.layer.structure')).toBe(0.3);
    expect(r.estado).toEqual(em(0, 1));
    const esc = teclar(t, s, usadas(), tecla('Escape'))!;
    expect(esc.gravar).toBeUndefined();
    expect(esc.estado.texto).toBe('');
    expect(teclar(t, GRADE_INICIAL, usadas(), tecla('Escape'))).toBeNull();
    expect([lerValor(''), lerValor('0'), lerValor('0,,3'), lerValor('11'), lerValor('0,255')]).toEqual([null, null, null, null, 0.26]);
  });

  it('Tab anda pelos elementos e sai da grade nas pontas; Ctrl+tecla não é da grade', () => {
    expect(teclar(t, em(0, 2), usadas(), tecla('Tab'))!.estado).toEqual(em(1, 2));
    expect(teclar(t, em(COLUNAS.length - 1, 2), usadas(), tecla('Tab'))).toBeNull();
    expect(teclar(t, em(0, 2), usadas(), tecla('Tab', { shiftKey: true }))).toBeNull();
    expect(teclar(t, em(0, 2), usadas(), tecla('1', { ctrlKey: true }))).toBeNull();
  });

  it('com várias funções escolhidas, a pena vale para todas e a escolha fica', () => {
    const s = em(0, 0, 2);
    const r = teclar(t, s, usadas(), tecla('3'))!;
    expect(LINHAS.slice(0, 3).map((k) => r.gravar!.get(k))).toEqual([0.25, 0.25, 0.25]);
    expect(r.estado).toEqual(s);
    expect(teclar(t, em(0, 1), usadas(), tecla('ArrowDown', { shiftKey: true }))!.estado).toEqual(em(0, 1, 2));
  });

  it('"Começar de" muda Todos e preserva o que é diferente', () => {
    const t2 = por(t, new Map<PenKey, number>([['wall.cut', 1]]));
    const m = valoresDoComeco(t2, 'light');
    expect(m.get('all.cut')).toBe(0.35);
    expect(m.get('slab.cut')).toBe(0.35);
    expect(m.has('wall.cut')).toBe(false);
  });

  it('o projeto novo mostra um tipo de cada elemento e as funções que ele usa', () => {
    const p = comTabelaDePenas(createEmptyProject());
    const u = funcoesUsadas(p);
    for (const e of PEN_LAYERED) for (const l of tipoInicial(p, e)?.layers ?? []) expect(u[e].has(l.function)).toBe(true);
    expect(chaveDa(1, LINHAS.indexOf('all.cut'))).toBe('wall.cut');
  });
});
