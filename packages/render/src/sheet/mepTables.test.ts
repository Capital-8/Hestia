import { applyCommand as aplicar, BIBLIOTECA_MEP, createEmptyProject, type Component, type Project, type SheetViewport } from '@hestia/model';
import { describe, expect, it } from 'vitest';
import { mepSheetPartsOf, mepSheetSizeMm } from './mepTables.ts';

/*
 * Legenda e tabelas MEP na prancha (G4 da vistoria de 11/12): a legenda traz os símbolos usados com descrição; o quadro
 * de cargas e os quantitativos saem em mm de papel, com título e valores do projeto. Sem escala de vista (como o quadro
 * de áreas).
 */

const TOMADA = 'fam_tomada_2p_t';
const QUADRO = 'fam_quadro_distribuicao_eletrico';

function projetoCom(ids: string[]): Project {
  const p = createEmptyProject('t');
  for (const id of ids) {
    const f = BIBLIOTECA_MEP.find((x) => x.id === id);
    if (!f) throw new Error(`família ausente: ${id}`);
    aplicar(p, { type: 'upsertFamily', family: structuredClone(f) });
  }
  return p;
}

function componente(p: Project, id: string, familyId: string, x = 0, y = 0): Component {
  const c = { id, kind: 'component', familyId, typeId: null, levelId: p.levels[0]!.id, order: 1, x, y, z: 0, rotation: 0, mirrored: false, mark: id } as Component;
  p.elements[id] = c;
  return c;
}

function viewport(p: Project, view: Parameters<typeof mepSheetSizeMm>[1], at = { x: 20, y: 20 }): { vp: SheetViewport; tamanho: { w: number; h: number } } {
  const tamanho = mepSheetSizeMm(p, view)!;
  return { tamanho, vp: { id: 'vp', view, at, size: tamanho, scale: 100 } };
}

describe('legenda elétrica na prancha', () => {
  it('mostra o símbolo e a descrição das famílias usadas na vista', () => {
    const p = projetoCom([TOMADA, QUADRO]);
    componente(p, 't1', TOMADA, 1, 1);
    componente(p, 'q1', QUADRO, 2, 2);
    const { vp, tamanho } = viewport(p, { kind: 'mepLegend', levelId: 'lv_0' });
    const parts = mepSheetPartsOf(p, vp, vp.view);
    const textos = parts.texts.map((t) => t.text);
    expect(textos).toContain('Legenda elétrica');
    // premissa atualizada: liberado pelo dono 12/12 — a legenda desenha o símbolo da família (conjunto ativo), não a sigla curta.
    expect(textos).toContain('Tomada baixa (0,30 m)');
    expect(textos).toContain('Quadro de distribuição');
    expect(tamanho.h).toBeGreaterThan(20);
  });

  it('projeto sem componentes MEP: legenda vazia, mas a vista ainda desenha o título', () => {
    const p = createEmptyProject('vazio');
    const { vp } = viewport(p, { kind: 'mepLegend' });
    const textos = mepSheetPartsOf(p, vp, vp.view).texts.map((t) => t.text);
    expect(textos).toContain('Legenda elétrica');
    expect(textos).toContain('Sem itens');
  });
});

describe('quadro de cargas na prancha', () => {
  it('desenha uma linha por circuito com potência, e o total no rodapé', () => {
    const p = createEmptyProject('cargas');
    p.circuitosEletricos = {
      c1: { id: 'c1', nome: 'C1', tipo: 'iluminacao', tensao: 127, pontos: [], cor: '#d9480f' },
      c2: { id: 'c2', nome: 'C2', tipo: 'tomadas_uso_geral', tensao: 127, pontos: [], cor: '#1c7ed6' },
    };
    const { vp, tamanho } = viewport(p, { kind: 'loadSchedule', quadroId: null });
    const parts = mepSheetPartsOf(p, vp, vp.view);
    const textos = parts.texts.map((t) => t.text);
    expect(textos).toContain('Quadro de cargas — Sem quadro');
    expect(textos).toContain('C1');
    expect(textos).toContain('C2');
    expect(textos.some((t) => t.includes('circuito(s)'))).toBe(true);
    expect(tamanho.w).toBe(230);
  });
});

describe('tabelas MEP na prancha', () => {
  it('quantitativo elétrico: título e cabeçalhos no idioma pedido', () => {
    const p = projetoCom([TOMADA]);
    componente(p, 't1', TOMADA, 0, 0);
    p.circuitosEletricos = { c1: { id: 'c1', nome: 'C1', tipo: 'tomadas_uso_geral', tensao: 127, pontos: [{ componenteId: 't1', potenciaVA: 100 }], cor: '#1c7ed6' } };
    const { vp } = viewport(p, { kind: 'mepTable', table: 'eletrico' });
    const en = mepSheetPartsOf(p, vp, vp.view, 'en').texts.map((t) => t.text);
    expect(en).toContain('Electrical quantities');
    expect(en).toContain('CIRCUIT');
    expect(en).toContain('ITEM');
  });

  it('quantitativo hidráulico: a vista tem tamanho e desenha o título', () => {
    const p = createEmptyProject('hidro');
    const { vp, tamanho } = viewport(p, { kind: 'mepTable', table: 'hidraulico' });
    const parts = mepSheetPartsOf(p, vp, vp.view);
    expect(parts.texts.map((t) => t.text)).toContain('Quantitativos hidráulicos');
    expect(tamanho.w).toBe(200);
  });
});
