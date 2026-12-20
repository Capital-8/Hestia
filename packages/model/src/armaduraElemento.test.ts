import { describe, expect, it } from 'vitest';
import {
  PluginIdIssuer,
  ProjectStore,
  SCHEMA_VERSION,
  applyCommand,
  applyPluginBatch,
  armaduraEfetiva,
  atribuicoesDeMarcasEstruturais,
  clonarRegrasArmadura,
  createEmptyProject,
  gerarArmaduraEstrutural,
  makeBeam,
  makeColumn,
  makeFloor,
  makeFooting,
  makeSlab,
  makeWall,
  migrateProject,
  pluginFieldsOf,
  recobrimentoEfetivo,
  resumoArmaduraProjeto,
  serializeProject,
  sugerirMarcaEstrutural,
  type ArmaduraDef,
  type Beam,
  type Column,
  type Footing,
  type Project,
  type Wall,
} from './index.ts';
import { validateProject } from './validate.ts';

const regraLong = (bitolaMm = 10, quantidade = 4): ArmaduraDef => ({
  papel: 'longitudinal',
  bitolaMm,
  quantidade,
});
const regraEstribo: ArmaduraDef = { papel: 'estribo', bitolaMm: 5, espacamentoCm: 20 };
const regraMalha: ArmaduraDef = { papel: 'malha', direcao: 'x', face: 'inferior', bitolaMm: 8, espacamentoCm: 20 };

describe('armaduraEfetiva: tipo, própria e vazia', () => {
  it('devolve a do tipo quando o elemento não tem armadura própria', () => {
    const tipo = { armadura: [regraLong(12.5, 4)] };
    expect(armaduraEfetiva({}, tipo)).toEqual([{ papel: 'longitudinal', bitolaMm: 12.5, quantidade: 4 }]);
    expect(armaduraEfetiva({ recobrimentoMm: 30 }, tipo)).toEqual([{ papel: 'longitudinal', bitolaMm: 12.5, quantidade: 4 }]);
  });

  it('a armadura própria substitui a do tipo quando presente', () => {
    const tipo = { armadura: [regraLong(12.5, 4)] };
    const propria = [regraLong(16, 2), regraEstribo];
    expect(armaduraEfetiva({ armadura: propria }, tipo)).toBe(propria);
    expect(armaduraEfetiva({ armadura: propria }, tipo)).toEqual([
      { papel: 'longitudinal', bitolaMm: 16, quantidade: 2 },
      { papel: 'estribo', bitolaMm: 5, espacamentoCm: 20 },
    ]);
  });

  it('armadura própria vazia ([]) substitui a do tipo por nenhuma barra', () => {
    const tipo = { armadura: [regraLong(12.5, 4)] };
    expect(armaduraEfetiva({ armadura: [] }, tipo)).toEqual([]);
    expect(armaduraEfetiva({}, undefined)).toEqual([]);
    expect(armaduraEfetiva(undefined, tipo)).toEqual([{ papel: 'longitudinal', bitolaMm: 12.5, quantidade: 4 }]);
  });

  it('recobrimentoEfetivo usa o próprio quando informado e senão o do tipo', () => {
    expect(recobrimentoEfetivo({ recobrimentoMm: 40 }, { recobrimentoMm: 25 })).toBe(40);
    expect(recobrimentoEfetivo({}, { recobrimentoMm: 25 })).toBe(25);
    expect(recobrimentoEfetivo({}, {})).toBeUndefined();
  });
});

describe('geração e resumo usam a armadura efetiva do elemento', () => {
  function cenarioPilar(): { s: ProjectStore; col: Column; tipo: ArmaduraDef[] } {
    const s = new ProjectStore(createEmptyProject());
    const tipo: ArmaduraDef[] = [
      { papel: 'longitudinal', bitolaMm: 12.5, quantidade: 4, recobrimentoMm: 25, material: 'CA-50' },
      { papel: 'estribo', bitolaMm: 5, espacamentoCm: 20, recobrimentoMm: 25, material: 'CA-50' },
    ];
    s.exec({ type: 'upsertColumnType', columnType: { ...s.project.columnTypes!['ct_conc_20x40']!, armadura: tipo, recobrimentoMm: 25 } });
    s.exec({ type: 'addColumn', column: makeColumn({ id: 'c1', typeId: 'ct_conc_20x40', levelId: 'lv_0', at: { x: 0, y: 0 }, height: 3 }) });
    return { s, col: s.project.elements.c1 as Column, tipo };
  }

  it('sem armadura própria gera as regras do tipo (4 longitudinais + 16 estribos)', () => {
    const { s, col } = cenarioPilar();
    const gerado = gerarArmaduraEstrutural(s.project, col);
    expect(gerado.avisos).toEqual([]);
    expect(gerado.barras.filter((b) => b.papel === 'longitudinal')).toHaveLength(4);
    expect(gerado.barras.filter((b) => b.papel === 'estribo')).toHaveLength(16);
  });

  it('com armadura própria gera só a própria regra (2 barras Ø16) e ignora as do tipo', () => {
    const { s } = cenarioPilar();
    s.exec({ type: 'updateElements', ids: ['c1'], patch: { armadura: [regraLong(16, 2)] } });
    const atual = s.project.elements.c1 as Column;
    const gerado = gerarArmaduraEstrutural(s.project, atual);
    expect(gerado.avisos).toEqual([]);
    expect(gerado.barras).toHaveLength(2);
    expect(gerado.barras.every((b) => b.papel === 'longitudinal' && b.bitolaMm === 16)).toBe(true);
  });

  it('com armadura própria vazia não gera barras, mesmo o tipo tendo regras', () => {
    const { s } = cenarioPilar();
    s.exec({ type: 'setElementArmadura', ids: ['c1'], armadura: [] });
    const atual = s.project.elements.c1 as Column;
    const gerado = gerarArmaduraEstrutural(s.project, atual);
    expect(gerado.barras).toEqual([]);
    expect(gerado.avisos.join(' ')).toContain('não possui regras');
  });

  it('recobrimento próprio do elemento substitui o do tipo nas barras geradas (25 → 40 mm)', () => {
    const { s } = cenarioPilar();
    s.exec({ type: 'updateElements', ids: ['c1'], patch: { armadura: [regraLong(16, 2)], recobrimentoMm: 40 } });
    const gerado = gerarArmaduraEstrutural(s.project, s.project.elements.c1 as Column);
    expect(gerado.barras).toHaveLength(2);
    // centro = 40 mm de cobrimento + 16/2 mm de raio = 48 mm
    expect(gerado.barras[0]!.pontos[0]![2]).toBeCloseTo(0.048, 9);
  });

  it('resumo do projeto reflete a armadura própria: vazia tira o elemento, própria troca a bitola do resumo', () => {
    const { s } = cenarioPilar();
    expect(resumoArmaduraProjeto(s.project).pesoTotalKg).toBeGreaterThan(0);
    const pesoBase = resumoArmaduraProjeto(s.project).pesoTotalKg;
    expect(pesoBase).toBeGreaterThan(0);
    s.exec({ type: 'setElementArmadura', ids: ['c1'], armadura: [] });
    expect(resumoArmaduraProjeto(s.project)).toEqual({ pesoTotalKg: 0, porBitola: {}, porPapel: {} });
    s.exec({ type: 'setElementArmadura', ids: ['c1'], armadura: [regraLong(16, 2)] });
    const resumo = resumoArmaduraProjeto(s.project);
    expect(Object.keys(resumo.porBitola)).toEqual(['16']);
    expect(resumo.porBitola['16']!.metros).toBeCloseTo(2 * (3 - 2 * (0.025 + 0.008)), 9);
    expect(resumo.porPapel.longitudinal).toBeDefined();
    expect(resumo.porPapel.estribo).toBeUndefined();
  });
});

describe('marcas estruturais: numeração única e comandos com histórico', () => {
  it('numera por tipo de elemento respeitando as marcas já preenchidas (P1/P2, V1, S1, B1, PA1, PI1, LJ1)', () => {
    const p = createEmptyProject();
    const add = (cmd: Parameters<typeof applyCommand>[1]): void => applyCommand(p, cmd);
    add({ type: 'addColumn', column: makeColumn({ id: 'c1', typeId: 'ct_conc_20x40', levelId: 'lv_0', at: { x: 0, y: 0 }, marca: 'P5' }) });
    add({ type: 'addColumn', column: makeColumn({ id: 'c2', typeId: 'ct_conc_20x40', levelId: 'lv_0', at: { x: 1, y: 0 } }) });
    add({ type: 'addColumn', column: makeColumn({ id: 'c3', typeId: 'ct_conc_20x40', levelId: 'lv_0', at: { x: 2, y: 0 } }) });
    add({ type: 'addBeam', beam: makeBeam({ id: 'b1', typeId: 'bt_conc_15x40', levelId: 'lv_0', a: { x: 0, y: 1 }, b: { x: 3, y: 1 } }) });
    add({ type: 'addFooting', footing: makeFooting({ id: 'f1', typeId: 'ft_iso_100x100', levelId: 'lv_0', at: { x: 0, y: 0 } }) });
    add({ type: 'addFooting', footing: makeFooting({ id: 'fb1', typeId: 'ft_bloco_80x80', levelId: 'lv_0', at: { x: 3, y: 0 } }) });
    add({ type: 'addWall', wall: makeWall({ id: 'w1', typeId: 'wt_alv14', levelId: 'lv_0', a: { x: 0, y: 0 }, b: { x: 3, y: 0 } }) });
    add({ type: 'addFloor', floor: makeFloor({ id: 'fl1', typeId: 'ft_ceram', levelId: 'lv_0', boundary: [{ x: 0, y: 0 }, { x: 1, y: 0 }, { x: 0, y: 1 }] }) });
    add({ type: 'addSlab', slab: makeSlab({ id: 'sl1', typeId: 'ls_mac12', levelId: 'lv_0', boundary: [{ x: 0, y: 0 }, { x: 1, y: 0 }, { x: 0, y: 1 }] }) });

    const assignments = atribuicoesDeMarcasEstruturais(p);
    expect(assignments).toEqual([
      { id: 'c2', marca: 'P6' },
      { id: 'c3', marca: 'P7' },
      { id: 'b1', marca: 'V1' },
      { id: 'f1', marca: 'S1' },
      { id: 'fb1', marca: 'B1' },
      { id: 'w1', marca: 'PA1' },
      { id: 'fl1', marca: 'PI1' },
      { id: 'sl1', marca: 'LJ1' },
    ]);
    applyCommand(p, { type: 'setMarcasEstruturais', assignments });
    expect((p.elements.c1 as Column).marca).toBe('P5');
    expect((p.elements.c2 as Column).marca).toBe('P6');
    expect((p.elements.c3 as Column).marca).toBe('P7');
    expect((p.elements.b1 as Beam).marca).toBe('V1');
    expect((p.elements.f1 as Footing).marca).toBe('S1');
    expect((p.elements.fb1 as Footing).marca).toBe('B1');
    // segunda chamada não altera nenhuma marca preenchida
    expect(atribuicoesDeMarcasEstruturais(p)).toEqual([]);
  });

  it('comando de numeração é um passo de desfazer e refazer', () => {
    const s = new ProjectStore(createEmptyProject());
    s.exec({ type: 'addColumn', column: makeColumn({ id: 'c1', typeId: 'ct_conc_20x40', levelId: 'lv_0', at: { x: 0, y: 0 } }) });
    s.exec({ type: 'addColumn', column: makeColumn({ id: 'c2', typeId: 'ct_conc_20x40', levelId: 'lv_0', at: { x: 1, y: 0 } }) });
    const assignments = atribuicoesDeMarcasEstruturais(s.project);
    s.exec({ type: 'setMarcasEstruturais', assignments });
    expect((s.project.elements.c1 as Column).marca).toBe('P1');
    expect((s.project.elements.c2 as Column).marca).toBe('P2');
    s.undo();
    expect((s.project.elements.c1 as Column).marca).toBeUndefined();
    expect((s.project.elements.c2 as Column).marca).toBeUndefined();
    s.redo();
    expect((s.project.elements.c1 as Column).marca).toBe('P1');
    expect((s.project.elements.c2 as Column).marca).toBe('P2');
  });

  it('comando de armadura do elemento grava, desfaz e refaz', () => {
    const s = new ProjectStore(createEmptyProject());
    s.exec({ type: 'addColumn', column: makeColumn({ id: 'c1', typeId: 'ct_conc_20x40', levelId: 'lv_0', at: { x: 0, y: 0 } }) });
    s.exec({ type: 'setElementArmadura', ids: ['c1'], armadura: [regraLong(16, 2)], recobrimentoMm: 35 });
    expect((s.project.elements.c1 as Column).armadura).toEqual([regraLong(16, 2)]);
    expect((s.project.elements.c1 as Column).recobrimentoMm).toBe(35);
    s.undo();
    expect('armadura' in s.project.elements.c1!).toBe(false);
    expect('recobrimentoMm' in s.project.elements.c1!).toBe(false);
    s.redo();
    expect((s.project.elements.c1 as Column).armadura).toEqual([regraLong(16, 2)]);
    expect((s.project.elements.c1 as Column).recobrimentoMm).toBe(35);
  });
});

describe('transform: preserva marca e armadura; cópia clona e sugere nova marca', () => {
  const regrasPorTipo = {
    column: [regraLong(12.5, 4)],
    beam: [regraLong(12.5, 2)],
    footing: [regraMalha],
    wall: [regraMalha],
    floor: [regraMalha],
    slab: [regraMalha],
  } as const;

  function cenario(): { s: ProjectStore; originais: Record<string, string> } {
    const s = new ProjectStore(createEmptyProject());
    s.exec({ type: 'addColumn', column: makeColumn({ id: 'col', typeId: 'ct_conc_20x40', levelId: 'lv_0', at: { x: 1, y: 1 }, marca: 'P1', armadura: [...regrasPorTipo.column], recobrimentoMm: 30 }) });
    s.exec({ type: 'addBeam', beam: makeBeam({ id: 'bem', typeId: 'bt_conc_15x40', levelId: 'lv_0', a: { x: 0, y: 2 }, b: { x: 3, y: 2 }, marca: 'V1', armadura: [...regrasPorTipo.beam] }) });
    s.exec({ type: 'addFooting', footing: makeFooting({ id: 'foo', typeId: 'ft_iso_100x100', levelId: 'lv_0', at: { x: 1, y: 1 }, marca: 'S1', armadura: [...regrasPorTipo.footing] }) });
    s.exec({ type: 'addWall', wall: makeWall({ id: 'wal', typeId: 'wt_alv14', levelId: 'lv_0', a: { x: 0, y: 0 }, b: { x: 4, y: 0 }, marca: 'PA1', armadura: [...regrasPorTipo.wall] }) });
    s.exec({ type: 'addFloor', floor: makeFloor({ id: 'flo', typeId: 'ft_ceram', levelId: 'lv_0', boundary: [{ x: 0, y: 0 }, { x: 2, y: 0 }, { x: 2, y: 2 }, { x: 0, y: 2 }], marca: 'PI1', armadura: [...regrasPorTipo.floor] }) });
    s.exec({ type: 'addSlab', slab: makeSlab({ id: 'sla', typeId: 'ls_mac12', levelId: 'lv_0', boundary: [{ x: 0, y: 0 }, { x: 2, y: 0 }, { x: 2, y: 2 }, { x: 0, y: 2 }], marca: 'LJ1', armadura: [...regrasPorTipo.slab] }) });
    return {
      s,
      originais: { col: 'P1', bem: 'V1', foo: 'S1', wal: 'PA1', flo: 'PI1', sla: 'LJ1' },
    };
  }

  it('girar, espelhar e mover preservam marca, armadura e recobrimento em todos os seis tipos', () => {
    const { s, originais } = cenario();
    const ids = Object.keys(originais);
    for (const transform of [
      { kind: 'translate' as const, d: { x: 0.5, y: 0.25 } },
      { kind: 'rotate' as const, about: { x: 0, y: 0 }, angle: Math.PI / 2 },
      { kind: 'mirror' as const, a: { x: 0, y: 0 }, b: { x: 0, y: 1 } },
    ]) {
      s.exec({ type: 'transform', ids, transform });
      for (const id of ids) {
        const e = s.project.elements[id] as Column;
        expect(e.marca).toBe(originais[id]);
        expect(e.armadura).toEqual([...regrasPorTipo[e.kind as keyof typeof regrasPorTipo]]);
        if (id === 'col') expect(e.recobrimentoMm).toBe(30);
      }
    }
  });

  it('copiar mantém armadura (clonada) e sugere nova marca única por tipo; a matriz gera P2/P3/P4', () => {
    const { s, originais } = cenario();
    const ids = Object.keys(originais);
    const idMap = { col: 'col2', bem: 'bem2', foo: 'foo2', wal: 'wal2', flo: 'flo2', sla: 'sla2' };
    s.exec({ type: 'transform', ids, transform: { kind: 'translate', d: { x: 2, y: 2 } }, copy: { idMap } });
    for (const id of ids) {
      const original = s.project.elements[id] as Column;
      const copia = s.project.elements[idMap[id as keyof typeof idMap]!] as Column;
      expect(original.marca).toBe(originais[id]);
      expect(copia.armadura).toEqual(original.armadura);
      expect(copia.armadura).not.toBe(original.armadura);
      expect(copia.marca).not.toBe(original.marca);
    }
    expect((s.project.elements.col2 as Column).marca).toBe('P2');
    expect((s.project.elements.bem2 as Beam).marca).toBe('V2');
    expect((s.project.elements.foo2 as Footing).marca).toBe('S2');
    expect((s.project.elements.wal2 as Wall).marca).toBe('PA2');
    expect((s.project.elements.flo2 as Column).marca).toBe('PI2');
    expect((s.project.elements.sla2 as Column).marca).toBe('LJ2');

    s.transaction('matriz', () => {
      for (let i = 1; i <= 3; i++) {
        s.exec({ type: 'transform', ids: ['col'], transform: { kind: 'translate', d: { x: 1 + i, y: 0 } }, copy: { idMap: { col: `col_m${i}` } } });
      }
    });
    expect(['col_m1', 'col_m2', 'col_m3'].map((id) => (s.project.elements[id] as Column).marca)).toEqual(['P3', 'P4', 'P5']);
    expect(new Set(['col', 'col2', 'col_m1', 'col_m2', 'col_m3'].map((id) => (s.project.elements[id] as Column).marca)).size).toBe(5);
    s.undo();
    expect(s.project.elements.col_m1).toBeUndefined();
  });

  it('sugerirMarcaEstrutural evita colisões e clonarRegrasArmadura copia zonas', () => {
    const p = createEmptyProject();
    const c1 = makeColumn({ id: 'c1', typeId: 'ct_conc_20x40', levelId: 'lv_0', at: { x: 0, y: 0 }, marca: 'P1' });
    const c2 = makeColumn({ id: 'c2', typeId: 'ct_conc_20x40', levelId: 'lv_0', at: { x: 1, y: 0 }, marca: 'P3' });
    p.elements.c1 = { ...c1, order: 1 };
    p.elements.c2 = { ...c2, order: 2 };
    expect(sugerirMarcaEstrutural(p, p.elements.c1 as Column)).toBe('P4');
    const regras = [{ ...regraLong(10, 4), zonas: [{ de: 0, ate: 1, espacamentoCm: 10 }] }];
    const clone = clonarRegrasArmadura(regras);
    expect(clone).toEqual(regras);
    expect(clone[0]).not.toBe(regras[0]);
    expect(clone[0]!.zonas![0]).not.toBe(regras[0]!.zonas![0]);
  });
});

describe('validação e migração aditivas', () => {
  it('projeto antigo (sem os campos novos, versão 36) abre igual e mantém o comportamento do tipo', () => {
    const p = createEmptyProject();
    applyCommand(p, { type: 'upsertColumnType', columnType: { ...p.columnTypes!['ct_conc_20x40']!, armadura: [regraLong(12.5, 2)] } });
    applyCommand(p, { type: 'addColumn', column: makeColumn({ id: 'c_old', typeId: 'ct_conc_20x40', levelId: 'lv_0', at: { x: 0, y: 0 }, height: 3 }) });
    const raw = JSON.parse(serializeProject(p)) as Record<string, unknown>;
    raw.schemaVersion = 36;
    const elemRaw = (raw.elements as Record<string, Record<string, unknown>>).c_old!;
    delete elemRaw.marca;
    delete elemRaw.armadura;
    delete elemRaw.recobrimentoMm;
    const antigo = migrateProject(raw);
    const col = antigo.elements.c_old as Column;
    expect('marca' in col).toBe(false);
    expect('armadura' in col).toBe(false);
    expect('recobrimentoMm' in col).toBe(false);
    expect(gerarArmaduraEstrutural(antigo, col).barras).toHaveLength(2);
    expect(validateProject(antigo).filter((i) => i.severity === 'error')).toEqual([]);
  });

  it('salvar e abrir um projeto novo preserva marca, armadura própria e recobrimento nos seis tipos', () => {
    const s = new ProjectStore(createEmptyProject());
    const boundary = [{ x: 0, y: 0 }, { x: 1, y: 0 }, { x: 0, y: 1 }];
    s.exec({ type: 'addColumn', column: makeColumn({ id: 'c', typeId: 'ct_conc_20x40', levelId: 'lv_0', at: { x: 0, y: 0 }, marca: 'P1', armadura: [regraLong(16, 2)], recobrimentoMm: 35 }) });
    s.exec({ type: 'addBeam', beam: makeBeam({ id: 'b', typeId: 'bt_conc_15x40', levelId: 'lv_0', a: { x: 0, y: 0 }, b: { x: 3, y: 0 }, marca: 'V1', armadura: [regraLong(12.5, 2)] }) });
    s.exec({ type: 'addFooting', footing: makeFooting({ id: 'f', typeId: 'ft_iso_100x100', levelId: 'lv_0', at: { x: 0, y: 0 }, marca: 'S1', armadura: [regraMalha] }) });
    s.exec({ type: 'addWall', wall: makeWall({ id: 'w', typeId: 'wt_alv14', levelId: 'lv_0', a: { x: 0, y: 0 }, b: { x: 2, y: 0 }, marca: 'PA1', armadura: [regraMalha] }) });
    s.exec({ type: 'addFloor', floor: makeFloor({ id: 'fl', typeId: 'ft_ceram', levelId: 'lv_0', boundary, marca: 'PI1', armadura: [regraMalha] }) });
    s.exec({ type: 'addSlab', slab: makeSlab({ id: 'sl', typeId: 'ls_mac12', levelId: 'lv_0', boundary, marca: 'LJ1', armadura: [regraMalha] }) });

    const json = serializeProject(s.project);
    const reaberto = migrateProject(JSON.parse(json));
    expect(SCHEMA_VERSION).toBe(37);
    expect((reaberto.elements.c as Column).marca).toBe('P1');
    expect((reaberto.elements.c as Column).armadura).toEqual([regraLong(16, 2)]);
    expect((reaberto.elements.c as Column).recobrimentoMm).toBe(35);
    expect((reaberto.elements.b as Beam).marca).toBe('V1');
    expect((reaberto.elements.f as Footing).marca).toBe('S1');
    expect((reaberto.elements.w as Wall).marca).toBe('PA1');
    expect((reaberto.elements.fl as Column).marca).toBe('PI1');
    expect((reaberto.elements.sl as Column).marca).toBe('LJ1');
    expect(armaduraEfetiva(reaberto.elements.sl as never, undefined)).toEqual([regraMalha]);
  });

  it('validateProject aceita os campos novos válidos e acusa armadura, recobrimento e marca inválidos', () => {
    const p = createEmptyProject();
    applyCommand(p, { type: 'addColumn', column: makeColumn({ id: 'c', typeId: 'ct_conc_20x40', levelId: 'lv_0', at: { x: 0, y: 0 }, marca: 'P1', armadura: [regraLong(12.5, 4)], recobrimentoMm: 30 }) });
    expect(validateProject(p).filter((i) => i.severity === 'error')).toEqual([]);
    applyCommand(p, { type: 'updateElements', ids: ['c'], patch: { armadura: [{ papel: 'longitudinal', bitolaMm: 2, quantidade: 2 }] } });
    expect(validateProject(p).some((i) => i.code === 'armadura-invalid' && i.elementId === 'c')).toBe(true);
    applyCommand(p, { type: 'updateElements', ids: ['c'], patch: { armadura: undefined, recobrimentoMm: 200 } });
    expect(validateProject(p).some((i) => i.code === 'recobrimento-invalid' && i.elementId === 'c')).toBe(true);
    applyCommand(p, { type: 'updateElements', ids: ['c'], patch: { recobrimentoMm: undefined, marca: 7 as unknown as string } });
    expect(validateProject(p).some((i) => i.code === 'marca-invalid' && i.elementId === 'c')).toBe(true);
  });
});

describe('plugin API e pluginCommands: aceitam e validam os campos novos', () => {
  function setup() {
    const store = new ProjectStore(createEmptyProject());
    const issuer = new PluginIdIssuer();
    const PID = 'dev.teste.armadura';
    const run = (commands: unknown[]) =>
      applyPluginBatch(store, { pluginId: PID, label: 'Teste', commands, isIssuedId: (id) => issuer.has(PID, id) });
    return { store, issuer, run, PID };
  }

  it('add* e updateElements aceitam marca, armadura própria e recobrimentoMm e preservam os valores', () => {
    const { store, issuer, run, PID } = setup();
    const cid = issuer.issue(PID, 'c');
    const wid = issuer.issue(PID, 'w');
    const run1 = run([
      { type: 'addColumn', column: makeColumn({ id: cid, typeId: 'ct_conc_20x40', levelId: 'lv_0', at: { x: 0, y: 0 }, marca: 'P9', armadura: [regraLong(16, 2)], recobrimentoMm: 35 }) },
      { type: 'addWall', wall: makeWall({ id: wid, typeId: 'wt_alv14', levelId: 'lv_0', a: { x: 0, y: 0 }, b: { x: 3, y: 0 }, marca: 'PA9', armadura: [regraMalha], recobrimentoMm: 30 }) },
    ]);
    expect(run1).toEqual({ ok: true, applied: 2 });
    expect(store.project.elements[cid]).toMatchObject({ marca: 'P9', armadura: [regraLong(16, 2)], recobrimentoMm: 35 });
    expect(store.project.elements[wid]).toMatchObject({ marca: 'PA9', armadura: [regraMalha], recobrimentoMm: 30 });
    expect(pluginFieldsOf(store.project, store.project.elements[cid]!).marca).toBe('P9');

    const run2 = run([{ type: 'updateElements', ids: [cid], patch: { marca: 'P10', armadura: [regraLong(20, 2)], recobrimentoMm: 40 } }]);
    expect(run2).toEqual({ ok: true, applied: 1 });
    expect(store.project.elements[cid]).toMatchObject({ marca: 'P10', armadura: [regraLong(20, 2)], recobrimentoMm: 40 });
    store.undo();
    expect(store.project.elements[cid]).toMatchObject({ marca: 'P9', armadura: [regraLong(16, 2)], recobrimentoMm: 35 });
  });

  it('recusa armadura inválida, recobrimento fora da faixa e marca não textual', () => {
    const { run, issuer, PID } = setup();
    const cid = issuer.issue(PID, 'c');
    const r1 = run([{ type: 'addColumn', column: makeColumn({ id: cid, typeId: 'ct_conc_20x40', levelId: 'lv_0', at: { x: 0, y: 0 }, armadura: [{ papel: 'longitudinal', bitolaMm: 3, quantidade: 2 }] }) }]);
    expect(r1.ok).toBe(false);
    if (!r1.ok) expect(r1.error).toMatch(/bitolaMm/);

    const cid2 = issuer.issue(PID, 'c');
    const r2 = run([{ type: 'addColumn', column: makeColumn({ id: cid2, typeId: 'ct_conc_20x40', levelId: 'lv_0', at: { x: 0, y: 0 }, recobrimentoMm: 5 }) }]);
    expect(r2.ok).toBe(false);
    if (!r2.ok) expect(r2.error).toMatch(/recobrimentoMm/);

    const cid3 = issuer.issue(PID, 'c');
    const r3 = run([{ type: 'addColumn', column: makeColumn({ id: cid3, typeId: 'ct_conc_20x40', levelId: 'lv_0', at: { x: 0, y: 0 }, marca: 3 as unknown as string }) }]);
    expect(r3.ok).toBe(false);
    if (!r3.ok) expect(r3.error).toMatch(/marca/);

    const ok = run([{ type: 'addColumn', column: makeColumn({ id: cid3, typeId: 'ct_conc_20x40', levelId: 'lv_0', at: { x: 0, y: 0 } }) }]);
    expect(ok.ok).toBe(true);
    const r4 = run([{ type: 'updateElements', ids: [cid3], patch: { armadura: [{ papel: 'longitudinal', bitolaMm: 2, quantidade: 1 }] } }]);
    expect(r4.ok).toBe(false);
    const r5 = run([{ type: 'updateElements', ids: [cid3], patch: { recobrimentoMm: 120 } }]);
    expect(r5.ok).toBe(false);
  });
});

describe('fluidez: projeto grande com armadura própria e marcas (240 elementos) não recalcula os outros', () => {
  function projetoGrande(): { s: ProjectStore; ids: string[] } {
    const s = new ProjectStore(createEmptyProject());
    const boundary = [{ x: 0, y: 0 }, { x: 2, y: 0 }, { x: 2, y: 2 }, { x: 0, y: 2 }];
    const ids: string[] = [];
    for (let i = 0; i < 40; i++) {
      const cid = `c${i}`;
      s.exec({ type: 'addColumn', column: makeColumn({ id: cid, typeId: 'ct_conc_20x40', levelId: 'lv_0', at: { x: i, y: 0 }, marca: `P${i + 1}`, armadura: [regraLong(12.5, 4)] }) });
      const bid = `b${i}`;
      s.exec({ type: 'addBeam', beam: makeBeam({ id: bid, typeId: 'bt_conc_15x40', levelId: 'lv_0', a: { x: i, y: 1 }, b: { x: i + 1, y: 1 }, marca: `V${i + 1}`, armadura: [regraLong(12.5, 2)] }) });
      const fid = `f${i}`;
      s.exec({ type: 'addFooting', footing: makeFooting({ id: fid, typeId: 'ft_iso_100x100', levelId: 'lv_0', at: { x: i, y: 2 }, marca: `S${i + 1}`, armadura: [regraMalha] }) });
      const wid = `w${i}`;
      s.exec({ type: 'addWall', wall: makeWall({ id: wid, typeId: 'wt_alv14', levelId: 'lv_0', a: { x: i, y: 3 }, b: { x: i + 1, y: 3 }, marca: `PA${i + 1}`, armadura: [regraMalha] }) });
      const flid = `fl${i}`;
      s.exec({ type: 'addFloor', floor: makeFloor({ id: flid, typeId: 'ft_ceram', levelId: 'lv_0', boundary, marca: `PI${i + 1}`, armadura: [regraMalha] }) });
      const slid = `sl${i}`;
      s.exec({ type: 'addSlab', slab: makeSlab({ id: slid, typeId: 'ls_mac12', levelId: 'lv_0', boundary, marca: `LJ${i + 1}`, armadura: [regraMalha] }) });
      ids.push(cid, bid, fid, wid, flid, slid);
    }
    return { s, ids };
  }

  const tocados = (a: Project, b: Project): string[] => {
    const all = new Set([...Object.keys(a.elements), ...Object.keys(b.elements)]);
    return [...all].filter((id) => a.elements[id] !== b.elements[id]).sort();
  };
  const tempos: Array<[string, number]> = [];

  function medir(nome: string, s: ProjectStore, f: () => void): string[] {
    const antes = s.project;
    const t0 = performance.now();
    f();
    const dt = performance.now() - t0;
    tempos.push([nome, dt]);
    expect(dt, nome).toBeLessThan(1000);
    return tocados(antes, s.project);
  }

  it('mover, girar, espelhar, copiar, matriz, alinhar, apagar, inserir, editar e desfazer tocam só no alvo', () => {
    tempos.length = 0;
    const { s } = projetoGrande();
    expect(Object.keys(s.project.elements)).toHaveLength(240);

    expect(medir('inserir', s, () => s.exec({ type: 'addColumn', column: makeColumn({ id: 'novo', typeId: 'ct_conc_20x40', levelId: 'lv_0', at: { x: 99, y: 99 }, marca: 'P999', armadura: [regraLong(16, 2)] }) }))).toEqual(['novo']);
    expect(medir('mover', s, () => s.exec({ type: 'transform', ids: ['c0'], transform: { kind: 'translate', d: { x: 0.5, y: 0.25 } } }))).toEqual(['c0']);
    expect(medir('girar', s, () => s.exec({ type: 'transform', ids: ['b0'], transform: { kind: 'rotate', about: { x: 0, y: 0 }, angle: Math.PI / 2 } }))).toEqual(['b0']);
    expect(medir('espelhar', s, () => s.exec({ type: 'transform', ids: ['f0'], transform: { kind: 'mirror', a: { x: 0, y: 0 }, b: { x: 0, y: 1 } } }))).toEqual(['f0']);
    expect(medir('copiar', s, () => s.exec({ type: 'transform', ids: ['c0'], transform: { kind: 'translate', d: { x: 1, y: 1 } }, copy: { idMap: { c0: 'c0_copia' } } }))).toEqual(['c0_copia']);
    expect((s.project.elements.c0_copia as Column).marca).toBe('P1000');
    expect(medir('matriz', s, () => s.transaction('matriz', () => {
      for (let i = 1; i <= 3; i++) s.exec({ type: 'transform', ids: ['b0'], transform: { kind: 'translate', d: { x: 0.2 * i, y: 0 } }, copy: { idMap: { b0: `b0_m${i}` } } });
    }))).toEqual(['b0_m1', 'b0_m2', 'b0_m3']);
    expect(medir('alinhar', s, () => s.exec({ type: 'transform', ids: ['w0'], transform: { kind: 'translate', d: { x: 1, y: 0 } } }))).toEqual(['w0']);
    expect(medir('editar armadura', s, () => s.exec({ type: 'setElementArmadura', ids: ['sl0'], armadura: [regraLong(16, 2)], recobrimentoMm: 35 }))).toEqual(['sl0']);
    expect(medir('apagar', s, () => s.exec({ type: 'deleteElements', ids: ['fl0'] }))).toEqual(['fl0']);
    expect(medir('desfazer', s, () => s.undo())).not.toContain('c0');
    expect(medir('refazer', s, () => s.redo())).toEqual(['fl0']);

    expect(tempos.length).toBeGreaterThanOrEqual(11);
    console.log(`[fluidez] armadura por elemento (240 elementos): ${tempos.map(([n, ms]) => `${n} ${ms.toFixed(1)} ms`).join(', ')}`);
  });

  it('selecionar/ler regras efetivas não recalcula nem muta os outros elementos e a numeração de marcas fica no teto', () => {
    const { s } = projetoGrande();
    const antes = s.project;
    const t0 = performance.now();
    for (const id of ['c0', 'b1', 'f2', 'w3', 'fl4', 'sl5']) {
      const e = s.project.elements[id]!;
      expect(armaduraEfetiva(e as never, undefined).length).toBeGreaterThan(0);
    }
    const dtLeitura = performance.now() - t0;
    expect(s.project).toBe(antes);
    expect(Object.values(s.project.elements).every((e) => e === antes.elements[e.id])).toBe(true);
    // todas as marcas preenchidas: numerar não altera nada e é instantâneo
    const t1 = performance.now();
    expect(atribuicoesDeMarcasEstruturais(s.project)).toEqual([]);
    const dtNum = performance.now() - t1;
    console.log(`[fluidez] leitura efetiva 6 elementos (240 no projeto) ${dtLeitura.toFixed(2)} ms, numerar marcas ${dtNum.toFixed(2)} ms`);
    expect(dtLeitura).toBeLessThan(200);
    expect(dtNum).toBeLessThan(200);
  });
});
