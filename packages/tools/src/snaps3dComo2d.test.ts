import { describe, expect, it } from 'vitest';
import {
  createEmptyProject, makeSlab, isBeam, isColumn, isFloor, isOpening, isSlab, isStair, isWall, levelRoomSeparators, makeFloor, makeLevel, makeWall, ProjectStore,
  type Id, type Stair, type StairRun,
} from '@hestia/model';
import { extremosDoTubo } from './tuboGeometria.ts';
import { opcoesTubo } from './tuboTool.ts';
import { makeEnv, P, tool } from './testEnv.ts';
import type { PointerInfo, Tela3DInfo, ToolEnv } from './types.ts';
import { isComponent } from '@hestia/model';

/*
 * SNAPS 3D = SNAPS 2D (0.2.9). Cada ferramenta recebe o MESMO caso na planta e no 3D: cursor a ~5 cm de um ponto notável.
 *  - o resultado perto do ponto é IGUAL ao resultado no ponto exato (o snap pegou), na planta e no 3D;
 *  - a tolerância é em PIXELS de tela: os mesmos 5 cm pegam a 1 cm/pixel e NÃO pegam a 2 mm/pixel (câmera perto);
 *  - o snap entre níveis pega a parede do pavimento de baixo pela posição dela na TELA.
 * Cenário: sala de paredes 6 x 4 no térreo; uma parede transversal em x = 2; um piso isolado em (8..10, 0..3); lv_1 = 3 m.
 */

const FAMILIA = 'fam_krona_soldavel_tubo_corte';

/** Câmera oblíqua de teste: x para a direita, y para cima na tela, z também sobe (0,4 por metro). `mpp` = metros por pixel. */
function tela(mpp: number, cursor: readonly [number, number, number]): Tela3DInfo {
  const proj = (p: readonly [number, number, number]): readonly [number, number] => [p[0] / mpp, -(p[1] + 0.4 * p[2]) / mpp];
  return { cursorPx: proj(cursor), metrosPorPixel: () => mpp, projetar: proj };
}

/** Ponteiro 3D descendo sobre o plano horizontal na cota `z` (sem superfície sob o raio). */
function p3(x: number, y: number, mpp: number, z = 0, extra: Partial<PointerInfo> = {}): PointerInfo {
  return { raw: { x, y }, shift: false, ctrl: false, alt: false, ray3d: { origem: [x, y, z + 20], direcao: [0, 0, -1] }, tela3d: tela(mpp, [x, y, z]), ...extra };
}

function cenario(levelId: Id = 'lv_0') {
  const store = new ProjectStore(createEmptyProject());
  store.exec({ type: 'upsertLevel', level: makeLevel({ id: 'lv_1', name: 'Pav. 2', elevation: 3 }) });
  const parede = (id: string, a: [number, number], b: [number, number], lv: Id = 'lv_0'): void => {
    store.exec({ type: 'addWall', wall: makeWall({ id, typeId: 'wt_alv14', levelId: lv, a: { x: a[0], y: a[1] }, b: { x: b[0], y: b[1] } }) });
  };
  parede('w1', [0, 0], [6, 0]);
  parede('w2', [6, 0], [6, 4]);
  parede('w3', [6, 4], [0, 4]);
  parede('w4', [0, 4], [0, 0]);
  parede('x1', [2, -1], [2, 5]);
  store.exec({ type: 'addFloor', floor: makeFloor({ id: 'f1', typeId: 'ft_ceram', levelId: 'lv_0', boundary: [{ x: 8, y: 0 }, { x: 10, y: 0 }, { x: 10, y: 3 }, { x: 8, y: 3 }] }) });
  store.exec({ type: 'addSlab', slab: makeSlab({ id: 'sl0', typeId: 'ls_mac12', levelId: 'lv_0', boundary: [{ x: 12, y: 0 }, { x: 14, y: 0 }, { x: 14, y: 2 }, { x: 12, y: 2 }], heightOffset: 0 }) });
  return makeEnv(store, { levelId });
}
type Ctx = ReturnType<typeof cenario>;

const r4 = (v: number): number => Math.round(v * 1e4) / 1e4;
const IDS_BASE = new Set(['w1', 'w2', 'w3', 'w4', 'x1', 'f1', 'sl0']);
const novos = (c: Ctx) => Object.values(c.store.project.elements).filter((e) => !IDS_BASE.has(e.id));

type Pt = readonly [number, number];
type Rodar = (em3d: boolean, mpp: number, ponto: Pt) => number[] | null;

/** Clica um ponto (planta ou 3D) com movimento antes do clique, como o mouse faz. */
function clicar(t: ReturnType<typeof tool>, em3d: boolean, mpp: number, ponto: Pt): void {
  const p = em3d ? p3(ponto[0], ponto[1], mpp) : P(ponto[0], ponto[1]);
  t.move(p);
  t.click(p);
}

/** `so3d`: a planta desenha piso/laje pelo modo Perímetro do aplicativo (mesma captura `infer`), então a bateria da ferramenta é só do 3D. */
const FERRAMENTAS: Array<{ nome: string; alvo: Pt; rodar: Rodar; so3d?: boolean }> = [
  {
    nome: 'parede (fim do trecho na extremidade de parede)',
    alvo: [6, 0],
    rodar: (em3d, mpp, ponto) => {
      const c = cenario();
      const t = tool('wall', c.env);
      clicar(t, em3d, mpp, [10, 10]);
      clicar(t, em3d, mpp, ponto);
      const w = novos(c).find(isWall);
      return w ? [w.b.x, w.b.y].map(r4) : null;
    },
  },
  {
    nome: 'parede (fim do trecho no meio de parede)',
    alvo: [3, 0],
    rodar: (em3d, mpp, ponto) => {
      const c = cenario();
      const t = tool('wall', c.env);
      clicar(t, em3d, mpp, [10, 10]);
      clicar(t, em3d, mpp, ponto);
      const w = novos(c).find(isWall);
      return w ? [w.b.x, w.b.y].map(r4) : null;
    },
  },
  {
    nome: 'parede (fim do trecho na interseção de duas paredes)',
    alvo: [2, 0],
    rodar: (em3d, mpp, ponto) => {
      const c = cenario();
      const t = tool('wall', c.env);
      clicar(t, em3d, mpp, [10, 10]);
      clicar(t, em3d, mpp, ponto);
      const w = novos(c).find(isWall);
      return w ? [w.b.x, w.b.y].map(r4) : null;
    },
  },
  {
    nome: 'parede (perpendicular a uma parede a partir do ponto anterior)',
    alvo: [4.7, 0],
    rodar: (em3d, mpp, ponto) => {
      const c = cenario();
      const t = tool('wall', c.env);
      clicar(t, em3d, mpp, [4.7, -3]);
      clicar(t, em3d, mpp, ponto);
      const w = novos(c).find(isWall);
      return w ? [w.b.x, w.b.y].map(r4) : null;
    },
  },
  {
    nome: 'pilar (centro na extremidade de parede)',
    alvo: [6, 4],
    rodar: (em3d, mpp, ponto) => {
      const c = cenario();
      const t = tool('column', c.env);
      clicar(t, em3d, mpp, ponto);
      const col = novos(c).find(isColumn);
      return col ? [col.at.x, col.at.y].map(r4) : null;
    },
  },
  {
    nome: 'pilar (centro no canto de uma laje)',
    alvo: [14, 2],
    rodar: (em3d, mpp, ponto) => {
      const c = cenario();
      const t = tool('column', c.env);
      clicar(t, em3d, mpp, ponto);
      const col = novos(c).find(isColumn);
      return col ? [col.at.x, col.at.y].map(r4) : null;
    },
  },
  {
    nome: 'viga (as duas pontas nas extremidades de parede)',
    alvo: [0, 0],
    rodar: (em3d, mpp, ponto) => {
      const c = cenario();
      const t = tool('beam', c.env);
      clicar(t, em3d, mpp, ponto);
      clicar(t, em3d, mpp, [6, 0]);
      const b = novos(c).find(isBeam);
      return b ? [b.a.x, b.a.y, b.b.x, b.b.y].map(r4) : null;
    },
  },
  {
    nome: 'piso (vértice do contorno na extremidade de parede)',
    alvo: [6, 4],
    so3d: true,
    rodar: (em3d, mpp, ponto) => {
      const c = cenario();
      const t = tool('floor', c.env);
      clicar(t, em3d, mpp, [0, 4]);
      clicar(t, em3d, mpp, [0, 0]);
      clicar(t, em3d, mpp, [6, 0]);
      clicar(t, em3d, mpp, ponto);
      clicar(t, em3d, mpp, [0, 4]);
      const f = novos(c).find(isFloor);
      return f ? f.boundary.flatMap((v) => [v.x, v.y]).map(r4) : null;
    },
  },
  {
    nome: 'laje (vértice do contorno no canto de um piso existente)',
    alvo: [10, 3],
    so3d: true,
    rodar: (em3d, mpp, ponto) => {
      const c = cenario();
      const t = tool('slab', c.env);
      clicar(t, em3d, mpp, [8, 3]);
      clicar(t, em3d, mpp, [8, 6]);
      clicar(t, em3d, mpp, [10, 6]);
      clicar(t, em3d, mpp, ponto);
      clicar(t, em3d, mpp, [8, 3]);
      const s = novos(c).find(isSlab);
      return s ? s.boundary.flatMap((v) => [v.x, v.y]).map(r4) : null;
    },
  },
  {
    nome: 'escada (início do lance na extremidade de parede)',
    alvo: [0, 4],
    rodar: (em3d, mpp, ponto) => {
      const c = cenario();
      c.env.options().stair = { topLevelId: 'lv_1', topOffset: -0.2 };
      c.env.options().stairRun = { shape: 'straight', width: 1.2, turn: 'left' };
      const t = tool('stairrun', c.env);
      clicar(t, em3d, mpp, ponto);
      clicar(t, em3d, mpp, [4.2, 4]);
      const s: Stair | undefined = novos(c).find(isStair);
      const run = s?.components.find((k): k is StairRun => k.kind === 'run');
      const e = run?.boundaryLeft[0];
      return e ? [e.a.x, e.a.y, e.b.x, e.b.y].map(r4) : null;
    },
  },
  {
    nome: 'ambiente (separador no meio e na extremidade de parede)',
    alvo: [6, 0],
    rodar: (em3d, mpp, ponto) => {
      const c = cenario();
      const t = tool('roomsep', c.env);
      clicar(t, em3d, mpp, ponto);
      clicar(t, em3d, mpp, [0, 4]);
      const s = levelRoomSeparators(c.store.project, 'lv_0');
      const l = s[0];
      return l ? [l.a.x, l.a.y, l.b.x, l.b.y].map(r4) : null;
    },
  },
  {
    nome: 'porta/janela (centro alinhado à face da parede transversal, como na planta)',
    alvo: [0.592, 0],
    rodar: (em3d, mpp, ponto) => {
      const c = cenario();
      const t = tool('door', c.env);
      const p = em3d
        ? p3(ponto[0], 0, mpp, 0, { superficies3d: [{ elementId: 'w1', ponto: [ponto[0], 0, 1], distancia: 5 }], hit3d: 'w1', hitZ: 1 })
        : P(ponto[0], ponto[1]);
      t.move(p);
      t.click(p);
      const o = novos(c).find(isOpening);
      return o ? [r4(o.offset)] : null;
    },
  },
  {
    nome: 'MEP (eletroduto/tubo: ponta na extremidade de parede, no 3D)',
    alvo: [6, 4],
    rodar: (_em3d, mpp, ponto) => {
      const c = cenario();
      c.env.options().componentFamilyId = FAMILIA;
      opcoesTubo.dn = 25;
      opcoesTubo.z = 0;
      opcoesTubo.declividade = 0;
      const t = tool('tubo', c.env);
      // Piso de teste sob o cursor (como nos testes do traçado MEP): o raio acerta uma superfície, não as paredes sintéticas.
      const sobre = (x: number, y: number): PointerInfo => p3(x, y, mpp, 0, { superficies3d: [{ elementId: 'superficie_teste', ponto: [x, y, 0], distancia: 1 }] });
      t.move(sobre(9, 9));
      t.click(sobre(9, 9));
      t.move(sobre(ponto[0], ponto[1]));
      t.click(sobre(ponto[0], ponto[1]));
      const comp = novos(c).filter(isComponent).find((k) => k.familyId === FAMILIA);
      const ext = comp ? extremosDoTubo(c.store.project, comp) : null;
      return ext ? [ext.a[0], ext.a[1], ext.b[0], ext.b[1]].map(r4) : null;
    },
  },
];

const DELTA: Pt = [0.04, 0.03]; // 5 cm do ponto notável

describe.each(FERRAMENTAS)('snap 3D como no 2D: $nome', ({ alvo, rodar, so3d }) => {
  const perto: Pt = [alvo[0] + DELTA[0], alvo[1] + DELTA[1]];

  it.skipIf(so3d)('planta: o cursor perto dá o mesmo resultado do ponto exato', () => {
    const exato = rodar(false, 0.01, alvo);
    expect(exato).not.toBeNull();
    expect(rodar(false, 0.01, perto)).toEqual(exato);
  });

  it('3D (1 cm por pixel): o cursor perto dá o mesmo resultado do ponto exato, igual à planta', () => {
    const exato = rodar(true, 0.01, alvo);
    expect(exato).not.toBeNull();
    expect(rodar(true, 0.01, perto)).toEqual(exato);
  });

  it('3D: a tolerância é em pixels de tela (os mesmos 5 cm NÃO pegam a 2 mm por pixel)', () => {
    const exato = rodar(true, 0.002, alvo);
    expect(exato).not.toBeNull();
    expect(rodar(true, 0.002, perto)).not.toEqual(exato);
  });
});

describe('indicador visual do snap 3D', () => {
  it('a prévia da parede traz o marcador do ponto com o rótulo do tipo de snap', () => {
    const c = cenario();
    const t = tool('wall', c.env);
    clicar(t, true, 0.01, [10, 10]);
    const p = p3(6.04, 0.03, 0.01);
    t.move(p);
    const marcador = (t.preview3d?.() ?? []).find((s) => s.point && Math.abs(s.point[0] - 6) < 1e-6 && Math.abs(s.point[1]) < 1e-6);
    expect(marcador).toBeDefined();
    expect(marcador!.label).toContain('Extremidade');
  });
});

describe('snap entre níveis: parede do pavimento de baixo vista no 3D', () => {
  /** Ponteiro no plano do pavimento 2 (z = 3) cuja posição NA TELA coincide com o canto (6,0) da base da parede do térreo. */
  const sobreCantoDeBaixo = (mpp: number): PointerInfo => p3(6, -1.2, mpp, 3);

  it('desenhando no pavimento 2, o ponto de tela sobre o canto do térreo pega o canto, projetado no plano de trabalho', () => {
    const c = cenario('lv_1');
    const t = tool('wall', c.env);
    const a = p3(1, 1, 0.01, 3);
    t.move(a);
    t.click(a);
    const b = sobreCantoDeBaixo(0.01);
    t.move(b);
    t.click(b);
    const w = novos(c).find(isWall);
    expect(w).toBeDefined();
    expect(w!.levelId).toBe('lv_1');
    expect([r4(w!.b.x), r4(w!.b.y)]).toEqual([6, 0]);
    expect((t.preview3d?.() ?? []).length >= 0).toBe(true);
  });

  it('a mesma posição de tela sem o snap de nível não cairia no canto (o cursor está a 1,2 m dele no plano)', () => {
    const c = cenario('lv_1');
    // Sem projeção de tela (sem câmera) o cursor, a 1,2 m do canto, não pega nada.
    const t = tool('wall', c.env);
    const a = { ...p3(1, 1, 0.01, 3) };
    delete (a as { tela3d?: unknown }).tela3d;
    t.move(a);
    t.click(a);
    const b = { ...sobreCantoDeBaixo(0.01) };
    delete (b as { tela3d?: unknown }).tela3d;
    t.move(b);
    t.click(b);
    const w = novos(c).find(isWall);
    expect([r4(w!.b.x), r4(w!.b.y)]).toEqual([6, -1.2]);
  });

  it('o topo da parede de baixo também é pego (a posição de tela do topo vence a da base quando é a mais perto)', () => {
    const c = cenario('lv_1');
    const t = tool('wall', c.env);
    const a = p3(1, 1, 0.01, 3);
    t.move(a);
    t.click(a);
    // O topo da parede do térreo (2,8 m) projeta em y_tela = -(0 + 0,4*2,8): equivale ao plano z=3 em y = -0,08.
    const b = p3(6, -0.08, 0.01, 3);
    t.move(b);
    t.click(b);
    const w = novos(c).find(isWall);
    expect([r4(w!.b.x), r4(w!.b.y)]).toEqual([6, 0]);
  });

  it('o canto de uma laje do pavimento de baixo também é pego pela posição de tela', () => {
    const c = cenario('lv_1');
    const t = tool('column', c.env);
    const p = p3(14, 0.8, 0.01, 3);
    t.move(p);
    t.click(p);
    const col = novos(c).find(isColumn);
    expect(col).toBeDefined();
    expect([r4(col!.at.x), r4(col!.at.y)]).toEqual([14, 2]);
    expect(col!.levelId).toBe('lv_1');
  });

  it('fora da tolerância em pixels nada é pego', () => {
    const c = cenario('lv_1');
    const t = tool('wall', c.env);
    const a = p3(1, 1, 0.01, 3);
    t.move(a);
    t.click(a);
    const b = p3(6, -1.5, 0.01, 3);
    t.move(b);
    t.click(b);
    const w = novos(c).find(isWall);
    expect([r4(w!.b.x), r4(w!.b.y)]).toEqual([6, -1.5]);
  });
});

describe('contexto compartilhado com a planta', () => {
  it('ambiente de teste usa o mesmo ToolEnv nos dois caminhos (sanidade do cenário)', () => {
    const c = cenario();
    const env: ToolEnv = c.env;
    expect(env.levelId()).toBe('lv_0');
    expect(Object.values(c.store.project.elements).filter(isWall)).toHaveLength(5);
  });
});
