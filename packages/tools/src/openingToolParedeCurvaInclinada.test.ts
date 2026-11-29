import { describe, expect, it } from 'vitest';
import { ProjectStore, createEmptyProject, makeWall, type Opening } from '@hestia/model';
import { t as tFerramentas } from './i18n.ts';
import { createTool, type PointerInfo, type ToolEnv, type ToolOptions } from './index.ts';

/** Quatro paredes paralelas de 6 m, uma por tipo: reta (y=0), curva (y=10), inclinada (y=20) e curva e inclinada (y=30). */
function ambiente() {
  const store = new ProjectStore(createEmptyProject());
  const base = { typeId: 'wt_alv14', levelId: 'lv_0', height: 3 };
  const reta = (id: string, y: number, extra: object) => makeWall({ id, ...base, a: { x: 0, y }, b: { x: 6, y }, ...extra });
  store.exec({ type: 'addWall', wall: reta('w_reta', 0, {}) });
  store.exec({ type: 'addWall', wall: reta('w_curva', 10, { sag: 0.5 }) });
  store.exec({ type: 'addWall', wall: reta('w_incl', 20, { tilt: 10 }) });
  store.exec({ type: 'addWall', wall: reta('w_ci', 30, { sag: 0.5, tilt: 10 }) });
  const options = { doorTypeId: 'ot_p80', windowTypeId: 'ot_j120' } as ToolOptions;
  const falas: string[] = [];
  const env: ToolEnv = {
    project: () => store.project,
    levelId: () => 'lv_0',
    selection: () => [],
    setSelection: () => {},
    exec: (c) => store.exec(c),
    transaction: (l, fn) => store.transaction(l, fn),
    metersPerPixel: () => 0.01,
    gridStep: () => 0.1,
    say: (m) => falas.push(m),
    done: () => {},
    options: () => options,
    setOptions: () => {},
  };
  return { env, store, falas };
}

const P = (x: number, y: number): PointerInfo => ({ raw: { x, y }, shift: false, ctrl: false, alt: false });
const aberturas = (store: ProjectStore): Opening[] => Object.values(store.project.elements).filter((e): e is Opening => e.kind === 'window');

describe('ferramenta Janela: parede curva e inclinada (0.2.7)', () => {
  it('sobre a parede curva e inclinada: cursor "não permitido", mensagem clara e o clique não cria a janela', () => {
    const { env, store, falas } = ambiente();
    const t = createTool('window', env);
    t.start();
    // Na curva de flecha 0,5 o eixo em x=3 fica a 0,5 m do segmento reto; o ponto cai na parede curva e inclinada.
    t.move(P(3, 30.5));
    expect(t.blocked?.()).toBe(true);
    expect(falas.at(-1)).toBe('Paredes curvas e inclinadas não aceitam esquadrias nesta versão.');
    t.click(P(3, 30.5));
    expect(aberturas(store)).toHaveLength(0);
  });

  it('parede reta, só curva e só inclinada aceitam: sem cursor bloqueado e a janela é criada', () => {
    for (const [y, parede] of [[0, 'w_reta'], [10.5, 'w_curva'], [20, 'w_incl']] as const) {
      const { env, store } = ambiente();
      const t = createTool('window', env);
      t.start();
      t.move(P(3, y));
      expect(t.blocked?.(), parede).toBe(false);
      t.click(P(3, y));
      expect(aberturas(store).map((o) => o.hostId), parede).toEqual([parede]);
    }
  });

  it('passar da parede curva e inclinada para o vazio libera o cursor', () => {
    const { env } = ambiente();
    const t = createTool('window', env);
    t.start();
    t.move(P(3, 30.5));
    expect(t.blocked?.()).toBe(true);
    t.move(P(3, 100));
    expect(t.blocked?.()).toBe(false);
  });
});

describe('mensagem do cursor bloqueado nos sete idiomas', () => {
  it('existe e é distinta em cada idioma', () => {
    const textos = (['pt', 'en', 'es', 'de', 'fr', 'it', 'pl'] as const).map((l) => tFerramentas(l, 'tl_msg_opening_curved_tilted'));
    for (const x of textos) expect(x.length).toBeGreaterThan(20);
    expect(new Set(textos).size).toBe(7);
  });
});
