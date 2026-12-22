import { describe, expect, it } from 'vitest';
import { bordaCorrespondente, direcaoGirada90, direcaoMenorVao, grausDirecaoLaje, issueDirecaoArmadura, normalizarGrausDirecao } from './direcaoLaje.ts';
import { ProjectStore, createEmptyProject, gerarArmaduraEstrutural, makeBeam, makeSlab } from './index.ts';
import { transformSlab } from './transformPlanar.ts';
import type { DirecaoArmaduraLaje, Slab } from './types.ts';

const RET = [{ x: 0, y: 0 }, { x: 6, y: 0 }, { x: 6, y: 3 }, { x: 0, y: 3 }];
const laje = (direcaoArmadura?: DirecaoArmaduraLaje): Slab =>
  ({ id: 's', kind: 'slab', levelId: 'l', typeId: 't', boundary: RET, holes: [], heightOffset: 0, slope: null, ...(direcaoArmadura ? { direcaoArmadura } : {}) }) as unknown as Slab;
const vazio = { elements: {} };

describe('direção da armadura da laje', () => {
  it('ausente vale zero; automática corre no menor vão', () => {
    expect(grausDirecaoLaje(vazio, laje())).toBe(0);
    expect(direcaoMenorVao(RET)).toBe(90);
    expect(grausDirecaoLaje(vazio, laje({ modo: 'automatica' }))).toBe(90);
    expect(normalizarGrausDirecao(-45)).toBe(135);
  });

  it('borda acompanha giro e espelho', () => {
    const s = laje({ modo: 'borda', borda: 1, graus: 90 });
    const girada = transformSlab(s, { kind: 'rotate', about: { x: 0, y: 0 }, angle: Math.PI / 6 });
    expect(grausDirecaoLaje(vazio, girada)).toBeCloseTo(120, 6);
    for (let borda = 0; borda < 4; borda++) {
      const m = transformSlab(laje({ modo: 'borda', borda }), { kind: 'mirror', a: { x: 0, y: 0 }, b: { x: 1, y: 1 } });
      expect(grausDirecaoLaje(vazio, m)).toBeCloseTo(borda % 2 === 0 ? 90 : 0, 6);
    }
  });

  it('borda continua a mesma aresta quando entra um vértice antes dela', () => {
    expect(bordaCorrespondente(RET, [RET[0]!, { x: 3, y: 0 }, ...RET.slice(1)], 1)).toBe(2);
  });

  it('gira 90 graus e recusa dado inválido', () => {
    expect(grausDirecaoLaje(vazio, laje(direcaoGirada90({ modo: 'automatica' })))).toBe(0);
    expect(issueDirecaoArmadura({ modo: 'angulo' })).not.toBeNull();
    expect(issueDirecaoArmadura({ modo: 'angulo', graus: 30 })).toBeNull();
  });
});

describe('direção da laje no projeto', () => {
  const novo = (n = 1): ProjectStore => {
    const vazio = createEmptyProject();
    vazio.slabTypes.ls_mac12 = { ...vazio.slabTypes.ls_mac12!, estrutural: true };
    const st = new ProjectStore(vazio);
    st.exec({ type: 'addBeam', beam: makeBeam({ id: 'v', typeId: 'bt_conc_15x40', levelId: 'lv_0', a: { x: 0, y: 0 }, b: { x: 4, y: 4 } }) });
    for (let i = 0; i < n; i++) {
      const boundary = RET.map((q) => ({ x: q.x + i * 10, y: q.y }));
      st.exec({ type: 'addSlab', slab: makeSlab({ id: `s${i}`, typeId: 'ls_mac12', levelId: 'lv_0', boundary, armadura: [{ papel: 'malha', direcao: 'x', face: 'inferior', bitolaMm: 8, espacamentoCm: 20 }] }) });
    }
    return st;
  };
  const laje0 = (st: ProjectStore, id = 's0'): Slab => st.project.elements[id] as Slab;
  const grausDasBarras = (st: ProjectStore, id = 's0'): number[] =>
    gerarArmaduraEstrutural(st.project, laje0(st, id)).barras.map((b) => {
      const [p, q] = [b.pontos[0]!, b.pontos[b.pontos.length - 1]!];
      return normalizarGrausDirecao((Math.atan2(q[1] - p[1], q[0] - p[0]) * 180) / Math.PI);
    });
  const todasEm = (graus: number[], alvo: number): void => {
    expect(graus.length).toBeGreaterThan(3);
    for (const g of graus) expect(g).toBeCloseTo(alvo, 4);
  };

  it('as barras seguem o ângulo e a viga girada; apagar a viga conserva o ângulo; desfazer devolve o vínculo', () => {
    const st = novo();
    todasEm(grausDasBarras(st), 0);
    st.exec({ type: 'updateElements', ids: ['s0'], patch: { direcaoArmadura: { modo: 'angulo', graus: 30 } } });
    todasEm(grausDasBarras(st), 30);
    st.exec({ type: 'updateElements', ids: ['s0'], patch: { direcaoArmadura: { modo: 'viga', vigaId: 'v' } } });
    todasEm(grausDasBarras(st), 45);
    st.exec({ type: 'transform', ids: ['v'], transform: { kind: 'rotate', about: { x: 0, y: 0 }, angle: Math.PI / 12 } });
    todasEm(grausDasBarras(st), 60);
    st.exec({ type: 'deleteElements', ids: ['v'] });
    expect(laje0(st).direcaoArmadura?.modo).toBe('angulo');
    todasEm(grausDasBarras(st), 60);
    st.undo();
    expect(laje0(st).direcaoArmadura?.vigaId).toBe('v');
  });

  it('a cópia segue a viga copiada junto ou fica com o ângulo', () => {
    const st = novo();
    st.exec({ type: 'updateElements', ids: ['s0'], patch: { direcaoArmadura: { modo: 'viga', vigaId: 'v', perpendicular: true } } });
    const transform = { kind: 'translate' as const, d: { x: 0, y: 20 } };
    st.exec({ type: 'transform', ids: ['s0'], transform, copy: { idMap: { s0: 'c1' } } });
    st.exec({ type: 'transform', ids: ['s0', 'v'], transform, copy: { idMap: { s0: 'c2', v: 'v2' } } });
    expect(laje0(st, 'c1').direcaoArmadura?.modo).toBe('angulo');
    todasEm(grausDasBarras(st, 'c1'), 135);
    expect(laje0(st, 'c2').direcaoArmadura?.vigaId).toBe('v2');
  });

  it('400 lajes: mudar a direção de uma não recalcula as outras', () => {
    const st = novo(400);
    const ler = (): unknown[] => Array.from({ length: 400 }, (_, i) => gerarArmaduraEstrutural(st.project, laje0(st, `s${i}`)));
    const antes = ler();
    st.exec({ type: 'updateElements', ids: ['s7'], patch: { direcaoArmadura: { modo: 'angulo', graus: 20 } } });
    const depois = ler();
    expect(depois.filter((v, i) => v !== antes[i])).toHaveLength(1);
  });
});
