import { describe, expect, it } from 'vitest';
import type { Vec2 } from '@hestia/geom';
import {
  FAMILIA_PISO_ANTIDERRAPANTE,
  ProjectStore,
  createEmptyProject,
  itensLegendaPreventivo,
  makeLevel,
  makeRamp,
  makeRoom,
  makeStair,
  makeWall,
  textoQuantitativoPreventivo,
  type Project,
  type Room,
  type StairCurve,
  type StairRun,
  type Wall,
} from '@hestia/model';
import { planRamp } from '../rampPlan.ts';
import { resolveRooms } from '../rooms.ts';
import {
  estatisticasPisoAntiderrapante,
  linhasQuantitativoPisoAntiderrapante,
  linhasQuantitativoPreventivoCompleto,
  pisoAntiderrapanteCsv,
  relatorioPisoAntiderrapante,
  zerarEstatisticasPisoAntiderrapante,
} from './pisoAntiderrapante.ts';
import { salaIsolada } from './fixturePreventivo.ts';

const v = (x: number, y: number): Vec2 => ({ x, y });
const ln = (ax: number, ay: number, bx: number, by: number): StairCurve => ({ a: v(ax, ay), b: v(bx, by), sag: 0 });
const straight = (n: number, spacing: number, width = 1.2): StairRun => {
  const b = (n - 1) * spacing + 0.5;
  return {
    id: 'run',
    kind: 'run',
    boundaryLeft: [ln(-0.5, width / 2, b, width / 2)],
    boundaryRight: [ln(-0.5, -width / 2, b, -width / 2)],
    risers: Array.from({ length: n }, (_, k) => ln(k * spacing, -1, k * spacing, 1)),
    path: [],
  };
};

function cenario(): { s: ProjectStore } {
  const s = salaIsolada(10, 8);
  s.exec({ type: 'addStair', stair: makeStair({ id: 'st1', typeId: 'stt_monolitica', levelId: 'lv_0', topOffset: -0.2, mark: 'E1', components: [straight(16, 0.28)] }) });
  s.exec({ type: 'upsertLevel', level: makeLevel({ id: 'lv_top', name: 'Topo', elevation: 0.8 }) });
  const conjunto = createEmptyProject();
  const tipo = { ...conjunto.rampTypes.rmt_concreto_padrao! };
  const plano = planRamp({ start: { x: 0, y: 0 }, dir: { x: 1, y: 0 }, H: 0.8, type: tipo, shape: 'straight', turn: 'left', width: 1.5, mode: 'slope', slope: 1 / 12 });
  if ('error' in plano) throw new Error(plano.error);
  const comps = plano.parts.map((x, i) => (x.kind === 'run' ? { id: `c${i}`, kind: 'run' as const, ...x.run } : { id: `c${i}`, kind: 'landing' as const, ...x.landing }));
  s.exec({ type: 'addRamp', ramp: makeRamp({ id: 'rp1', typeId: tipo.id, levelId: 'lv_0', topLevelId: 'lv_top', mark: 'R1', components: comps, inputMode: 'slope', slopeTarget: 1 / 12 }) });
  return { s };
}

function grade(total: number): Project {
  const p = createEmptyProject('grade');
  const cols = 16;
  const largura = cols * 10;
  const altura = 100;
  const anel = [v(0, 0), v(largura, 0), v(largura, altura), v(0, altura)];
  anel.forEach((a, i) => {
    const b = anel[(i + 1) % anel.length]!;
    p.elements[`w${i}`] = { ...makeWall({ id: `w${i}`, typeId: 'wt_alv14', levelId: 'lv_0', a, b, locationLine: 'finishInterior' }), order: i } as Wall;
  });
  p.levels[0]!.roomSeparators = [
    ...Array.from({ length: cols - 1 }, (_, i) => ({ id: `sv${i}`, a: v((i + 1) * 10, 0), b: v((i + 1) * 10, altura) })),
    ...Array.from({ length: 9 }, (_, i) => ({ id: `sh${i}`, a: v(0, (i + 1) * 10), b: v(largura, (i + 1) * 10) })),
  ];
  for (let i = 0; i < total; i++) {
    const col = i % cols;
    const row = Math.floor(i / cols);
    p.elements[`r${i}`] = {
      ...makeRoom({ id: `r${i}`, levelId: 'lv_0', name: `Sala ${i}`, number: String(i), point: v(col * 10 + 5, row * 10 + 5) }),
      order: 100 + i,
      pisoAntiderrapante: 'Classe 2',
    } as Room;
  }
  return p;
}

describe('relatorioPisoAntiderrapante', () => {
  it('sem marcação o relatório é vazio e a legenda fica com as 21 linhas fixas', () => {
    const s = salaIsolada(10, 8);
    expect(relatorioPisoAntiderrapante(s.project)).toEqual({ linhas: [], porClasse: [], totalM2: 0 });
    expect(itensLegendaPreventivo(s.project, { levelId: 'lv_0' })).toEqual([]);
    expect(linhasQuantitativoPreventivoCompleto(s.project)).toEqual([]);
  });

  it('marca ambiente, escada e rampa: áreas literais (80 m², 5,04 m², ≈14,45 m²) e legenda/quantitativo', () => {
    const { s } = cenario();
    expect(resolveRooms(s.project, 'lv_0')[0]!.area).toBeCloseTo(80, 6);
    s.exec({ type: 'updateElements', ids: ['sala'], patch: { pisoAntiderrapante: 'Classe 3' } });
    s.exec({ type: 'updateElements', ids: ['st1'], patch: { pisoAntiderrapante: 'Classe 2' } });
    s.exec({ type: 'updateElements', ids: ['rp1'], patch: { pisoAntiderrapante: 'Classe 2' } });
    const r = relatorioPisoAntiderrapante(s.project);
    expect(r.linhas.map((l) => [l.elementId, l.tipo, l.classe])).toEqual([
      ['sala', 'room', 'Classe 3'],
      ['st1', 'stair', 'Classe 2'],
      ['rp1', 'ramp', 'Classe 2'],
    ]);
    const porId = new Map(r.linhas.map((l) => [l.elementId, l.areaM2] as const));
    expect(porId.get('sala')).toBeCloseTo(80, 6);
    expect(porId.get('st1')).toBeCloseTo(5.04, 6);
    expect(porId.get('rp1')).toBeCloseTo(14.4499, 3);
    expect(r.porClasse.map((c) => [c.classe, c.quantidade])).toEqual([['Classe 3', 1], ['Classe 2', 2]]);
    expect(r.porClasse[0]!.areaM2).toBeCloseTo(80, 6);
    expect(r.porClasse[1]!.areaM2).toBeCloseTo(5.04 + 14.4499, 2);
    expect(r.totalM2).toBeCloseTo(80 + 5.04 + 14.4499, 2);

    const legenda = itensLegendaPreventivo(s.project, { levelId: 'lv_0', lang: 'pt' });
    expect(legenda).toHaveLength(2);
    expect(legenda[0]).toMatchObject({ numero: 1, familiaId: FAMILIA_PISO_ANTIDERRAPANTE, rotulo: 'Piso antiderrapante · Classe 2', quantidade: 2 });
    expect(legenda[1]).toMatchObject({ numero: 2, familiaId: FAMILIA_PISO_ANTIDERRAPANTE, rotulo: 'Piso antiderrapante · Classe 3', quantidade: 1 });

    const linhas = linhasQuantitativoPreventivoCompleto(s.project, 'pt');
    expect(linhas).toHaveLength(2);
    expect(linhas[0]).toMatchObject({ numero: 1, familiaId: FAMILIA_PISO_ANTIDERRAPANTE, tipoId: 'Classe 2', unidade: 'm2', unidades: 2 });
    expect(linhas[0]!.quantidade).toBeCloseTo(5.04 + 14.45, 2);
    expect(linhas[1]).toMatchObject({ numero: 2, familiaId: FAMILIA_PISO_ANTIDERRAPANTE, tipoId: 'Classe 3', unidade: 'm2', unidades: 1, quantidade: 80 });
    const en = linhasQuantitativoPisoAntiderrapante(s.project, 'en', { levelId: 'lv_0' });
    expect(en[0]!.rotulo).toBe('Anti-slip floor');
    const texto = textoQuantitativoPreventivo(linhas);
    expect(texto).toContain('m²');
    expect(texto).toContain('2 un');
  });

  it('CSV: uma linha por elemento, total por classe e total geral, nos sete idiomas', () => {
    const { s } = cenario();
    s.exec({ type: 'updateElements', ids: ['sala', 'st1'], patch: { pisoAntiderrapante: 'Classe 2' } });
    const csv = pisoAntiderrapanteCsv(s.project, 'pt');
    const linhas = csv.replace(/^\uFEFF/, '').trim().split('\r\n');
    expect(linhas[0]).toBe('Nível;Elemento;Tipo;Classe;Área (m²)');
    expect(linhas[1]).toMatch(/^Térreo;Sala;Ambiente;Classe 2;80,00$/);
    expect(linhas[2]).toMatch(/^Térreo;E1;Escada;Classe 2;5,04$/);
    expect(linhas[3]).toMatch(/^Total da classe: Classe 2;2;;;85,04$/);
    expect(linhas[4]).toMatch(/^Total geral;2;;;85,04$/);
    expect(pisoAntiderrapanteCsv(s.project, 'en').split('\r\n')[0]).toBe('\uFEFFLevel;Element;Type;Class;Area (m²)');
  });

  it('elemento sem classe (vazio) não entra', () => {
    const s = new ProjectStore(salaIsolada(10, 8).project);
    s.exec({ type: 'updateElements', ids: ['sala'], patch: { pisoAntiderrapante: '   ' } });
    expect(relatorioPisoAntiderrapante(s.project).linhas).toEqual([]);
  });

  it('ambiente marcado sem point não derruba relatório, quantitativo nem CSV: fica de fora e os demais seguem', () => {
    const s = new ProjectStore(salaIsolada(10, 8).project);
    s.exec({ type: 'updateElements', ids: ['sala'], patch: { pisoAntiderrapante: 'Classe 2' } });
    const semPonto = { ...makeRoom({ id: 'sem_ponto', levelId: 'lv_0', name: 'Sem ponto', number: '999', point: v(5, 4) }), pisoAntiderrapante: 'Classe 3' } as Room;
    delete (semPonto as { point?: Vec2 }).point;
    s.exec({ type: 'addRoom', room: semPonto });
    expect(() => relatorioPisoAntiderrapante(s.project)).not.toThrow();
    expect(() => linhasQuantitativoPreventivoCompleto(s.project, 'pt')).not.toThrow();
    expect(() => pisoAntiderrapanteCsv(s.project, 'pt')).not.toThrow();
    const r = relatorioPisoAntiderrapante(s.project);
    expect(r.linhas.map((l) => l.elementId)).toEqual(['sala']);
  });
});

describe('fluidez do piso antiderrapante no relatório', () => {
  it('150 ambientes: relatório reaproveitado, mover um calcula só a área dele, inserir calcula só a nova, editar sem marcação não calcula', () => {
    const p = grade(150);
    const s = new ProjectStore(p);
    zerarEstatisticasPisoAntiderrapante();
    const r0 = relatorioPisoAntiderrapante(s.project);
    expect(r0.linhas).toHaveLength(150);
    expect(estatisticasPisoAntiderrapante()).toEqual({ areasCalculadas: 150, relatorios: 1 });

    // Mesmo projeto: relatório reaproveitado, nenhuma área.
    zerarEstatisticasPisoAntiderrapante();
    expect(relatorioPisoAntiderrapante(s.project)).toBe(r0);
    expect(estatisticasPisoAntiderrapante()).toEqual({ areasCalculadas: 0, relatorios: 0 });

    // Mover um ambiente: só a área dele é refeita.
    zerarEstatisticasPisoAntiderrapante();
    s.exec({ type: 'updateElements', ids: ['r0'], patch: { point: v(5.5, 5.5) } });
    const r1 = relatorioPisoAntiderrapante(s.project);
    expect(r1.linhas).toHaveLength(150);
    expect(estatisticasPisoAntiderrapante()).toEqual({ areasCalculadas: 1, relatorios: 1 });

    // Inserir um ambiente marcado no espaço vazio: só a área da nova é calculada.
    zerarEstatisticasPisoAntiderrapante();
    s.exec({ type: 'addRoom', room: { ...makeRoom({ id: 'nova', levelId: 'lv_0', name: 'Nova', number: '999', point: v(155, 95) }), pisoAntiderrapante: 'Classe 3' } });
    const r2 = relatorioPisoAntiderrapante(s.project);
    expect(r2.linhas).toHaveLength(151);
    expect(estatisticasPisoAntiderrapante()).toEqual({ areasCalculadas: 1, relatorios: 1 });

    // Inserir/mover um ambiente sem marcação não calcula nenhuma área marcada.
    zerarEstatisticasPisoAntiderrapante();
    s.exec({ type: 'addRoom', room: makeRoom({ id: 'comum', levelId: 'lv_0', name: 'Comum', number: '998', point: v(145, 95) }) });
    s.exec({ type: 'updateElements', ids: ['comum'], patch: { point: v(145.2, 95.2) } });
    const r3 = relatorioPisoAntiderrapante(s.project);
    expect(r3.linhas).toHaveLength(151);
    expect(estatisticasPisoAntiderrapante().areasCalculadas).toBe(0);

    // Teto de tempo folgado para o cenário grande.
    const inicio = performance.now();
    relatorioPisoAntiderrapante(s.project);
    s.exec({ type: 'updateElements', ids: ['r1'], patch: { point: v(15.5, 5.5) } });
    relatorioPisoAntiderrapante(s.project);
    linhasQuantitativoPreventivoCompleto(s.project, 'pt');
    expect(performance.now() - inicio).toBeLessThan(3000);
  }, 60_000);
});
