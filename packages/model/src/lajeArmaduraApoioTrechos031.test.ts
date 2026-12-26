import { describe, expect, it } from 'vitest';
import type { Vec2 } from '@hestia/geom';
import {
  ProjectStore,
  barrasDoElemento,
  comArmaduraNoApoioLaje,
  createEmptyProject,
  gerarArmaduraEstrutural,
  itemArmaduraApoioLaje,
  makeBeam,
  makeLevel,
  makeSlab,
  semArmaduraNoApoioLaje,
  validarArmadurasApoioLaje,
  type ArmaduraApoioLaje,
  type Beam,
  type Project,
  type Slab,
} from './index.ts';

const rect = (x0: number, y0: number, x1: number, y1: number): Vec2[] => [
  { x: x0, y: y0 },
  { x: x1, y: y0 },
  { x: x1, y: y1 },
  { x: x0, y: y1 },
];

const reto = (id: string, ax: number, ay: number, bx: number, by: number): Omit<Beam, 'order'> =>
  makeBeam({ id, typeId: 'bt_conc_20x50', levelId: 'lv_0', a: { x: ax, y: ay }, b: { x: bx, y: by } });

function baseProject(): Project {
  const p = createEmptyProject('laje trechos 031');
  p.levels = [makeLevel({ id: 'lv_0', name: 'Térreo', elevation: 0 })];
  p.slabTypes.ls_mac12 = {
    ...p.slabTypes.ls_mac12!,
    estrutural: true,
    recobrimentoMm: 20,
    armadura: [{ papel: 'malha', face: 'inferior', bitolaMm: 8, espacamentoCm: 20, direcao: 'x' }],
  };
  return p;
}

const apoio = (vigaId: string, borda: number): { borda: number; tipo: 'eixo'; vigaId: string } => ({ borda, tipo: 'eixo', vigaId });
const item = (over: Partial<ArmaduraApoioLaje> = {}): ArmaduraApoioLaje => ({
  bitolaMm: 8,
  espacamentoCm: 15,
  esquerdaM: 0.5,
  direitaM: 0.5,
  pernaM: 0.1,
  ...over,
});

function duasLajes(comVizinho: boolean): ProjectStore {
  const s = new ProjectStore(baseProject());
  s.exec({ type: 'addBeam', beam: reto('v', 4, 0, 4, 4) });
  s.exec({
    type: 'addSlab',
    slab: makeSlab({
      id: 'a',
      typeId: 'ls_mac12',
      levelId: 'lv_0',
      boundary: rect(0, 0, 4, 4),
      apoiosBorda: [apoio('v', 1)],
      armadurasApoio: [item({ borda: 1, vigaId: 'v', bitolaMm: 10, espacamentoCm: 25, esquerdaM: 0.75, direitaM: 0.5, ...(comVizinho ? { vizinhoId: 'b' } : {}) })],
    }),
  });
  s.exec({
    type: 'addSlab',
    slab: makeSlab({
      id: 'b',
      typeId: 'ls_mac12',
      levelId: 'lv_0',
      boundary: rect(4, 0, 8, 4),
      apoiosBorda: [apoio('v', 3)],
      ...(comVizinho
        ? { armadurasApoio: [item({ borda: 3, vigaId: 'v', bitolaMm: 10, espacamentoCm: 25, esquerdaM: 0.5, direitaM: 0.75, vizinhoId: 'a' })] }
        : {}),
    }),
  });
  return s;
}

describe('ArmaduraApoioLaje.vizinhoId: modelo, validação, busca, cópia, divisão, acompanhamento e desfazer', () => {
  it('validação aceita vizinhoId texto (inclusive laje apagada) e recusa tipo inválido, sem erro no item antigo', () => {
    expect(validarArmadurasApoioLaje([item({ vigaId: 'v' })])).toBeNull();
    expect('vizinhoId' in item()).toBe(false);
    expect(validarArmadurasApoioLaje([item({ vigaId: 'v', vizinhoId: 'lj_que_nao_existe' })])).toBeNull();
    expect(validarArmadurasApoioLaje([item({ vigaId: 'v', vizinhoId: 7 as unknown as string })])).not.toBeNull();
    const s = duasLajes(true);
    expect(() => s.exec({ type: 'updateElements', ids: ['a'], patch: { armadurasApoio: [item({ vigaId: 'v', vizinhoId: 'apagada' })] } })).not.toThrow();
    expect(() => barrasDoElemento(s.project, 'a')).not.toThrow();
    s.undo();
  });

  it('busca do trecho: item do par, depois item geral da viga, depois ponto de partida', () => {
    const slab = makeSlab({
      id: 'l',
      typeId: 'ls_mac12',
      levelId: 'lv_0',
      boundary: rect(0, 0, 4, 4),
      apoiosBorda: [apoio('v', 1)],
      armadurasApoio: [
        item({ borda: 1, vigaId: 'v', bitolaMm: 12, espacamentoCm: 20, esquerdaM: 0.9, direitaM: 0.3, vizinhoId: 'viz1' }),
        item({ borda: 1, vigaId: 'v', bitolaMm: 10, espacamentoCm: 18, esquerdaM: 0.7, direitaM: 0.4 }),
      ],
    }) as Slab;
    expect(itemArmaduraApoioLaje(slab, apoio('v', 1), 'viz1')).toMatchObject({
      explicito: true,
      item: { bitolaMm: 12, espacamentoCm: 20, esquerdaM: 0.9, direitaM: 0.3, vizinhoId: 'viz1' },
    });
    expect(itemArmaduraApoioLaje(slab, apoio('v', 1), 'viz2')).toMatchObject({
      explicito: true,
      item: { bitolaMm: 10, espacamentoCm: 18, esquerdaM: 0.7, direitaM: 0.4 },
    });
    expect('vizinhoId' in itemArmaduraApoioLaje(slab, apoio('v', 1), 'viz2').item).toBe(false);
    // Item do par de laje que não existe mais não é escolhido para outro par nem gera erro.
    const semGeral = makeSlab({
      id: 'l2',
      typeId: 'ls_mac12',
      levelId: 'lv_0',
      boundary: rect(0, 0, 4, 4),
      apoiosBorda: [apoio('v', 1)],
      armadurasApoio: [item({ borda: 1, vigaId: 'v', bitolaMm: 12, vizinhoId: 'apagada' })],
    }) as Slab;
    expect(itemArmaduraApoioLaje(semGeral, apoio('v', 1), 'viz2')).toMatchObject({
      explicito: false,
      item: { bitolaMm: 8, espacamentoCm: 15, esquerdaM: 0.5, direitaM: 0.5 },
    });
    expect('vizinhoId' in itemArmaduraApoioLaje(semGeral, apoio('v', 1), 'viz2').item).toBe(false);
  });

  it('comArmaduraNoApoioLaje troca só o item do par; semArmaduraNoApoioLaje remove geral e todos os pares do apoio', () => {
    const geral = item({ borda: 1, vigaId: 'v' });
    const par1 = item({ borda: 1, vigaId: 'v', vizinhoId: 'b', bitolaMm: 10 });
    const par2 = item({ borda: 1, vigaId: 'v', vizinhoId: 'c', bitolaMm: 12 });
    const base = [geral, par1, par2];
    const novoPar1 = item({ borda: 1, vigaId: 'v', vizinhoId: 'b', bitolaMm: 16 });
    const trocado = comArmaduraNoApoioLaje(base, { ...apoio('v', 1), vizinhoId: 'b' }, novoPar1);
    expect(trocado).toHaveLength(3);
    expect(trocado.find((x) => x.vizinhoId === 'b')?.bitolaMm).toBe(16);
    expect(trocado.find((x) => x.vizinhoId === 'c')?.bitolaMm).toBe(12);
    expect(trocado.find((x) => x.vizinhoId === undefined)?.bitolaMm).toBe(8);
    const sem = semArmaduraNoApoioLaje(trocado, apoio('v', 1));
    expect(sem).toEqual([]);
  });

  it('projeto antigo sem vizinhoId abre idêntico: gera as mesmas 17 barras de 1,25 m sem gravar campo novo', () => {
    const s = duasLajes(false);
    const antes = JSON.stringify(s.project.elements.a);
    const a = s.project.elements.a as Slab;
    expect(a.armadurasApoio).toHaveLength(1);
    expect('vizinhoId' in a.armadurasApoio![0]!).toBe(false);
    const r = gerarArmaduraEstrutural(s.project, a).barras.filter((b) => b.face === 'superior' && b.bitolaMm === 10);
    expect(r).toHaveLength(17);
    for (const b of r) expect(b.comprimentoM).toBeCloseTo(1.25, 9);
    const rb = barrasDoElemento(s.project, 'b').filter((b) => b.face === 'superior' && b.bitolaMm === 10);
    expect(rb).toHaveLength(0);
    expect(JSON.stringify(s.project.elements.a)).toBe(antes);
    expect(JSON.stringify(s.project.elements.a)).not.toContain('vizinhoId');
  });

  it('cópia remapeia vizinhoId para a laje copiada e transformação sem cópia mantém o campo', () => {
    const s = duasLajes(true);
    s.exec({
      type: 'transform',
      ids: ['a', 'b', 'v'],
      transform: { kind: 'translate', d: { x: 10, y: 0 } },
      copy: { idMap: { a: 'a_copia', b: 'b_copia', v: 'v_copia' } },
    });
    const ca = s.project.elements.a_copia as Slab;
    const cb = s.project.elements.b_copia as Slab;
    expect(ca.armadurasApoio?.find((x) => x.vizinhoId !== undefined)).toMatchObject({ vigaId: 'v_copia', vizinhoId: 'b_copia' });
    expect(cb.armadurasApoio?.find((x) => x.vizinhoId !== undefined)).toMatchObject({ vigaId: 'v_copia', vizinhoId: 'a_copia' });
    s.exec({ type: 'transform', ids: ['a', 'v'], transform: { kind: 'translate', d: { x: 0, y: 1 } } });
    expect((s.project.elements.a as Slab).armadurasApoio?.find((x) => x.vizinhoId !== undefined)?.vizinhoId).toBe('b');
    s.undo();
    expect((s.project.elements.a as Slab).armadurasApoio?.find((x) => x.vizinhoId !== undefined)?.vizinhoId).toBe('b');
    s.undo();
    expect(s.project.elements.a_copia).toBeUndefined();
  });

  it('divisão da laje pelas vigas e desfazer não quebram com vizinhoId salvo', () => {
    const s = new ProjectStore(baseProject());
    s.exec({ type: 'addBeam', beam: reto('meio', 4, 0, 4, 4) });
    s.exec({ type: 'addBeam', beam: reto('borda', 8, 0, 8, 4) });
    s.exec({
      type: 'addSlab',
      slab: makeSlab({
        id: 'laje',
        typeId: 'ls_mac12',
        levelId: 'lv_0',
        boundary: rect(0, 0, 8, 4),
        armadurasApoio: [item({ borda: 1, vigaId: 'meio', vizinhoId: 'vizinha_antiga' })],
      }),
    });
    expect(() => s.exec({ type: 'splitSlabByBeams', id: 'laje' })).not.toThrow();
    const paineis = Object.values(s.project.elements).filter((e): e is Slab => e.kind === 'slab');
    expect(paineis.length).toBeGreaterThan(1);
    for (const p of paineis) expect(p.armadurasApoio).toBeUndefined();
    s.undo();
    const original = s.project.elements.laje as Slab;
    expect(original.armadurasApoio?.[0]).toMatchObject({ vigaId: 'meio', vizinhoId: 'vizinha_antiga' });
    expect(s.project.elements.meio).toBeDefined();
  });

  it('desfazer/refazer preserva o item do par e o vizinhoId', () => {
    const s = duasLajes(true);
    const antesA = JSON.stringify((s.project.elements.a as Slab).armadurasApoio);
    s.exec({
      type: 'updateElements',
      ids: ['a'],
      patch: { armadurasApoio: [item({ borda: 1, vigaId: 'v', bitolaMm: 16, espacamentoCm: 20, esquerdaM: 0.8, direitaM: 0.6, vizinhoId: 'b' })] },
    });
    expect((s.project.elements.a as Slab).armadurasApoio?.[0]).toMatchObject({ bitolaMm: 16, vizinhoId: 'b' });
    s.undo();
    expect(JSON.stringify((s.project.elements.a as Slab).armadurasApoio)).toBe(antesA);
    s.redo();
    expect((s.project.elements.a as Slab).armadurasApoio?.[0]).toMatchObject({ bitolaMm: 16, vizinhoId: 'b' });
  });
});
