import { beforeEach, describe, expect, it } from 'vitest';
import { createEmptyProject, dimensionSettingsOf, isOpening, makeLevel, makeWall, ProjectStore, type Id, type Opening } from '@hestia/model';
import { cotasDaEsquadriaNo3d, editarCotaEsquadria3d, esquadriaSelecionada } from './cotasEsquadria3d.ts';
import { clearDimProviders, registerBuiltinDimProviders, selectionDims } from './dims/registry.ts';
import type { DimContext } from './dims/types.ts';

/*
 * Cotas de apoio da porta/janela selecionada no 3D = as da planta para a mesma seleção (mesmo cálculo, mesmas referências), levadas
 * ao plano da parede; editar o valor move a esquadria pelo mesmo caminho da planta, num só passo de desfazer.
 * Cena: parede `h` de (0,0) a (6,0) com transversais v1 (x = 1) e v2 (x = 5); porta d1 em 3,00; janela j1 em 4,20 (vizinha).
 * Pavimento 2 (3,0 m): parede `u` de (0,0) a (6,0) com a porta d2 em 2,50.
 */

function cena() {
  const s = new ProjectStore(createEmptyProject());
  s.exec({ type: 'upsertLevel', level: makeLevel({ id: 'lv_1', name: 'Pav. 2', elevation: 3 }) });
  const parede = (id: string, a: [number, number], b: [number, number], levelId: Id = 'lv_0'): void => {
    s.exec({ type: 'addWall', wall: makeWall({ id, typeId: 'wt_alv14', levelId, a: { x: a[0], y: a[1] }, b: { x: b[0], y: b[1] } }) });
  };
  parede('h', [0, 0], [6, 0]);
  parede('v1', [1, 0], [1, 3]);
  parede('v2', [5, 0], [5, -3]);
  parede('u', [0, 0], [6, 0], 'lv_1');
  const abertura = (id: string, kind: 'door' | 'window', typeId: string, hostId: Id, offset: number): void => {
    s.exec({ type: 'addOpening', opening: { id, kind, typeId, hostId, offset, flipHand: false, flipFacing: false, sillOverride: null, mark: '' } });
  };
  abertura('d1', 'door', 'ot_p80', 'h', 3);
  abertura('j1', 'window', 'ot_j120', 'h', 4.2);
  abertura('d2', 'door', 'ot_p80', 'u', 2.5);
  return s;
}

const ctxDe = (s: ProjectStore, levelId: Id = 'lv_0'): DimContext => ({ project: s.project, levelId, settings: dimensionSettingsOf(s.project), overrides: {} });
const abertura = (s: ProjectStore, id: Id): Opening => {
  const o = s.project.elements[id];
  if (!o || !isOpening(o)) throw new Error('sem esquadria');
  return o;
};
const mm = (v: number): number => Math.round(v * 1000);

describe('cotas temporárias da esquadria selecionada no 3D', () => {
  beforeEach(() => {
    clearDimProviders();
    registerBuiltinDimProviders();
  });

  it('são as MESMAS da planta para a mesma seleção: mesma quantidade, chaves, valores e pontos em planta', () => {
    const s = cena();
    const ctx = ctxDe(s);
    const planta = selectionDims(ctx, ['d1']);
    const tres = cotasDaEsquadriaNo3d(ctx, ['d1']);
    expect(planta.length).toBeGreaterThan(0);
    expect(tres.map((c) => c.key)).toEqual(planta.map((d) => d.key));
    expect(tres.map((c) => mm(c.valor))).toEqual(planta.map((d) => mm(d.value)));
    tres.forEach((c, i) => {
      expect([mm(c.a[0]), mm(c.a[1])]).toEqual([mm(planta[i]!.a.x), mm(planta[i]!.a.y)]);
      expect([mm(c.b[0]), mm(c.b[1])]).toEqual([mm(planta[i]!.b.x), mm(planta[i]!.b.y)]);
      expect(c.dim.key).toBe(planta[i]!.key);
    });
  });

  it('trazem as referências da planta: extremidades da parede, paredes adjacentes e esquadria vizinha', () => {
    const s = cena();
    const valores = cotasDaEsquadriaNo3d(ctxDe(s), ['d1']).map((c) => mm(c.valor));
    // Porta 0,80 centrada em 3,00 (vão 2,60 a 3,40): até a janela vizinha e até as transversais.
    expect(valores.length).toBeGreaterThanOrEqual(2);
    expect(valores.every((v) => v > 0)).toBe(true);
  });

  it('as mesmas trocas de referência da sessão valem no 3D (override da planta)', () => {
    const s = cena();
    const base = cotasDaEsquadriaNo3d(ctxDe(s), ['d1']).map((c) => mm(c.valor));
    const trocado = cotasDaEsquadriaNo3d({ ...ctxDe(s), overrides: { 'opening:wall': 'axis', 'opening:opening': 'frame' } }, ['d1']).map((c) => mm(c.valor));
    const planta = selectionDims({ ...ctxDe(s), overrides: { 'opening:wall': 'axis', 'opening:opening': 'frame' } }, ['d1']).map((d) => mm(d.value));
    expect(trocado).toEqual(planta);
    expect(trocado).not.toEqual(base);
  });

  it('ficam no plano da parede: z absoluto entre a cabeça do vão e o topo da parede, normal horizontal da parede', () => {
    const s = cena();
    for (const c of cotasDaEsquadriaNo3d(ctxDe(s), ['d1'])) {
      expect(c.a[2]).toBe(c.b[2]);
      expect(c.a[2]).toBeGreaterThan(2.1); // acima da porta (2,10 m)
      expect(c.a[2]).toBeLessThanOrEqual(2.8);
      expect(c.normal[0]).toBeCloseTo(0, 9); // parede ao longo de X: normal em Y
      expect(Math.abs(c.normal[1])).toBeCloseTo(1, 9);
      expect(c.normal[2]).toBeCloseTo(0, 9);
    }
  });

  it('esquadria do pavimento 2: z absoluto acima de 3,0 m e cotas calculadas com o nível da parede', () => {
    const s = cena();
    const cotas = cotasDaEsquadriaNo3d(ctxDe(s, 'lv_0'), ['d2']);
    expect(cotas.length).toBeGreaterThan(0);
    for (const c of cotas) expect(c.a[2]).toBeGreaterThan(5);
    expect(cotas.map((c) => mm(c.valor))).toEqual(selectionDims(ctxDe(s, 'lv_1'), ['d2']).map((d) => mm(d.value)));
  });

  it('só com UMA esquadria selecionada; parede ou seleção múltipla não mostram cotas de esquadria', () => {
    const s = cena();
    expect(esquadriaSelecionada(ctxDe(s), ['d1'])).toBe('d1');
    expect(cotasDaEsquadriaNo3d(ctxDe(s), ['h'])).toEqual([]);
    expect(cotasDaEsquadriaNo3d(ctxDe(s), ['d1', 'j1'])).toEqual([]);
    expect(cotasDaEsquadriaNo3d(ctxDe(s), [])).toEqual([]);
  });

  it('respeita "mostrar cotas na seleção" desligado, como na planta', () => {
    const s = cena();
    const ctx = ctxDe(s);
    const desligado: DimContext = { ...ctx, settings: { ...ctx.settings, showOnSelection: false } };
    expect(cotasDaEsquadriaNo3d(desligado, ['d1'])).toEqual([]);
  });

  it('editar o valor move a esquadria (os comandos da planta) e desfazer a devolve num só passo', () => {
    const s = cena();
    const ctx = ctxDe(s);
    const cotas = cotasDaEsquadriaNo3d(ctx, ['d1']);
    const editavel = cotas.find((c) => c.editavel);
    expect(editavel).toBeDefined();
    const antes = abertura(s, 'd1').offset;
    const alvo = editavel!.valor + 0.1;
    const r = editarCotaEsquadria3d(editavel!, alvo);
    expect('commands' in r).toBe(true);
    if (!('commands' in r)) return;
    expect(r.commands.length).toBeGreaterThan(0);
    s.transaction('Alterar cota', () => r.commands.forEach((c) => s.exec(c)));
    const depois = abertura(s, 'd1').offset;
    expect(Math.abs(depois - antes)).toBeCloseTo(0.1, 3);
    // A cota recalculada vale o digitado (a esquadria andou o necessário).
    const nova = cotasDaEsquadriaNo3d(ctxDe(s), ['d1']).find((c) => c.key === editavel!.key);
    expect(nova).toBeDefined();
    expect(mm(nova!.valor)).toBe(mm(alvo));
    s.undo();
    expect(abertura(s, 'd1').offset).toBeCloseTo(antes, 9);
    expect(mm(cotasDaEsquadriaNo3d(ctxDe(s), ['d1']).find((c) => c.key === editavel!.key)!.valor)).toBe(mm(editavel!.valor));
  });

  it('valor que não cabe na parede é recusado com a mensagem da planta e nada se move', () => {
    const s = cena();
    const cotas = cotasDaEsquadriaNo3d(ctxDe(s), ['d1']);
    const editavel = cotas.find((c) => c.editavel)!;
    const antes = abertura(s, 'd1').offset;
    const r = editarCotaEsquadria3d(editavel, 50);
    expect('error' in r).toBe(true);
    expect(abertura(s, 'd1').offset).toBe(antes);
  });

  it('as cotas acompanham o movimento: depois de mover a esquadria, o mesmo cálculo devolve os novos valores', () => {
    const s = cena();
    const antes = cotasDaEsquadriaNo3d(ctxDe(s), ['d1']).map((c) => mm(c.valor));
    s.exec({ type: 'setOpeningHost', id: 'd1', hostId: 'h', offset: 2.5 });
    const depois = cotasDaEsquadriaNo3d(ctxDe(s), ['d1']).map((c) => mm(c.valor));
    expect(depois).not.toEqual(antes);
    expect(depois).toEqual(selectionDims(ctxDe(s), ['d1']).map((d) => mm(d.value)));
  });
});
