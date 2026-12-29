import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { BIBLIOTECA_MEP, isComponent, makeLevel, type Component, type Id, type Project, type ProjectStore } from '@hestia/model';
import { casaDeTresComodos, componenteDeTeste } from '@hestia/engine';
import { planoEmergenciaPartsOf, sheetCacheStats, viewportPartsCached } from '@hestia/render';
import { editor } from './controller.ts';
import { useUi } from './state.ts';

/*
 * Regra de fluidez do dono: todas as ferramentas do Modificar têm de funcionar nos elementos novos ("você está aqui" e
 * "ponto de encontro"), num projeto grande, sem recalcular o projeto inteiro. Cada ferramenta mexe SÓ nos elementos
 * pedidos (os outros mantêm a mesma referência) e o plano de emergência da prancha é recalculado uma única vez.
 */

const FAMILIAS = ['fam_inc_voce_aqui', 'fam_inc_ponto_encontro', 'fam_inc_extintor_pqs'];
const N_OUTROS = 600;
const VA = 'va_1';
const PE = 'pe_1';

let tempos: Array<[string, number]> = [];

function cenario(): ProjectStore {
  const s = casaDeTresComodos({ familias: FAMILIAS.map((id) => BIBLIOTECA_MEP.find((f) => f.id === id)!) });
  s.exec({ type: 'upsertLevel', level: makeLevel({ id: 'lv_1', name: 'Pav. 1', elevation: 3 }) });
  for (let i = 0; i < N_OUTROS; i++) s.exec({ type: 'addComponent', component: { ...componenteDeTeste(`x${i}`, 'fam_inc_extintor_pqs', 1 + (i % 30) * 0.3, 1 + Math.floor(i / 30) * 0.3), order: 0 } as Component });
  s.exec({ type: 'addComponent', component: { ...componenteDeTeste(VA, 'fam_inc_voce_aqui', 2.5, 4), order: 0 } as Component });
  s.exec({ type: 'addComponent', component: { ...componenteDeTeste(PE, 'fam_inc_ponto_encontro', 12, 6), order: 0 } as Component });
  s.exec({
    type: 'addSheet',
    sheet: { id: 'sh_pe', number: 'P-01', name: 'Plano', size: 'A1', orientation: 'landscape', margin: 10, titleBlock: { project: 'T', client: '', author: '', date: '', revision: '0' }, viewports: [{ id: 'vp1', view: { kind: 'planoEmergencia', levelId: 'lv_0' }, at: { x: 20, y: 60 }, size: { w: 330, h: 200 }, scale: 50 }] },
  });
  return s;
}

const comp = (p: Project, id: Id): Component => {
  const e = p.elements[id];
  if (!e || !isComponent(e)) throw new Error(`componente ${id} sumiu`);
  return e;
};
const marcadores = (p: Project): string[] => planoEmergenciaPartsOf(p, p.sheets![0]!.viewports[0]!, 'pt').texts.map((t) => t.text).filter((t) => t === 'VOCÊ ESTÁ AQUI' || t === 'PONTO DE ENCONTRO');

/** Elementos que mudaram de referência entre dois estados do projeto. */
const mudaram = (a: Project, b: Project): Id[] => Object.keys(b.elements).filter((id) => a.elements[id] !== b.elements[id]);

/** Mede a ferramenta: elementos tocados, recálculo da prancha (só o plano) e tempo. */
function medir(nome: string, s: ProjectStore, f: () => void): { tocados: Id[]; recalculos: number } {
  const antes = s.project;
  viewportPartsCached(antes, antes.sheets![0]!.viewports[0]!, 'pt');
  const m0 = sheetCacheStats.parts().misses;
  const t0 = performance.now();
  f();
  const dt = performance.now() - t0;
  const depois = s.project;
  viewportPartsCached(depois, depois.sheets![0]!.viewports[0]!, 'pt');
  tempos.push([nome, dt]);
  return { tocados: mudaram(antes, depois), recalculos: sheetCacheStats.parts().misses - m0 };
}

describe('Modificar nos marcadores do plano de emergência (600 componentes no projeto)', () => {
  let s: ProjectStore;
  beforeAll(() => { tempos = []; });
  beforeEach(() => {
    s = cenario();
    editor.load(s.project, 'preventivo.hestia.json');
    sheetCacheStats.clear();
    useUi.setState({ view: 'plan', planKind: 'floor', levelId: 'lv_0', selection: [VA, PE], tool: 'select', dialog: null, dialogArg: null });
  });

  it('o ponto de partida mostra os dois marcadores', () => {
    expect(marcadores(s.project).sort()).toEqual(['PONTO DE ENCONTRO', 'VOCÊ ESTÁ AQUI']);
  });

  it('Mover: só os dois marcadores mudam e o plano é recalculado uma vez', () => {
    const r = medir('mover', s, () => s.exec({ type: 'transform', ids: [VA, PE], transform: { kind: 'translate', d: { x: 0.5, y: 0.25 } } }));
    expect(r.tocados.sort()).toEqual([PE, VA]);
    expect(r.recalculos).toBe(1);
    expect(comp(s.project, PE).x).toBeCloseTo(12.5, 6);
  });

  it('Girar: só os marcadores giram', () => {
    const r = medir('girar', s, () => s.exec({ type: 'transform', ids: [VA, PE], transform: { kind: 'rotate', about: { x: 2.5, y: 4 }, angle: Math.PI / 2 } }));
    expect(r.tocados.sort()).toEqual([PE, VA]);
    expect(r.recalculos).toBe(1);
    expect(marcadores(s.project)).toHaveLength(2);
  });

  it('Espelhar: só os marcadores mudam', () => {
    const r = medir('espelhar', s, () => s.exec({ type: 'transform', ids: [VA, PE], transform: { kind: 'mirror', a: { x: 7, y: 0 }, b: { x: 7, y: 1 } } }));
    expect(r.tocados.sort()).toEqual([PE, VA]);
    expect(r.recalculos).toBe(1);
  });

  it('Copiar: nasce uma cópia de cada, a placa nova também aparece no plano', () => {
    const r = medir('copiar', s, () => s.exec({ type: 'transform', ids: [VA, PE], transform: { kind: 'translate', d: { x: 1, y: 1 } }, copy: { idMap: { [VA]: 'va_2', [PE]: 'pe_2' } } }));
    expect(r.tocados.sort()).toEqual(['pe_2', 'va_2']);
    expect(r.recalculos).toBe(1);
    expect(marcadores(s.project).filter((t) => t === 'VOCÊ ESTÁ AQUI')).toHaveLength(2);
  });

  it('Matriz: várias cópias em um passo de desfazer', () => {
    const r = medir('matriz', s, () => {
      s.transaction('matriz', () => {
        for (let i = 1; i <= 5; i++) s.exec({ type: 'transform', ids: [VA], transform: { kind: 'translate', d: { x: 0.4 * i, y: 0 } }, copy: { idMap: { [VA]: `va_m${i}` } } });
      });
    });
    expect(r.tocados).toHaveLength(5);
    expect(r.recalculos).toBe(1);
    expect(marcadores(s.project).filter((t) => t === 'VOCÊ ESTÁ AQUI')).toHaveLength(6);
    s.undo();
    expect(marcadores(s.project).filter((t) => t === 'VOCÊ ESTÁ AQUI')).toHaveLength(1);
  });

  it('Alinhar: os dois marcadores vão para o mesmo x sem tocar nos outros', () => {
    const alvo = comp(s.project, VA).x;
    const r = medir('alinhar', s, () => s.exec({ type: 'transform', ids: [PE], transform: { kind: 'translate', d: { x: alvo - comp(s.project, PE).x, y: 0 } } }));
    expect(r.tocados).toEqual([PE]);
    expect(comp(s.project, PE).x).toBeCloseTo(alvo, 6);
  });

  it('Apagar: remove os marcadores e eles somem do plano; desfazer e refazer voltam', () => {
    const r = medir('apagar', s, () => s.exec({ type: 'deleteElements', ids: [VA, PE] }));
    expect(r.recalculos).toBe(1);
    expect(marcadores(s.project)).toHaveLength(0);
    s.undo();
    expect(marcadores(s.project)).toHaveLength(2);
    s.redo();
    expect(marcadores(s.project)).toHaveLength(0);
  });

  it('Colar em níveis: copia os marcadores para outro pavimento em um passo e o desfazer limpa', () => {
    editor.load(s.project, 'preventivo.hestia.json');
    useUi.setState({ selection: [VA, PE] });
    editor.copySelection();
    const antes = Object.keys(editor.project.elements).length;
    const t0 = performance.now();
    const ok = editor.pasteLevelsDirect(['lv_1'], false);
    tempos.push(['colar em níveis', performance.now() - t0]);
    expect(ok).toBe(true);
    const novos = Object.values(editor.project.elements).filter((e) => isComponent(e) && e.levelId === 'lv_1');
    expect(novos.map((e) => (isComponent(e) ? e.familyId : '')).sort()).toEqual(['fam_inc_ponto_encontro', 'fam_inc_voce_aqui']);
    expect(Object.keys(editor.project.elements).length).toBe(antes + 2);
    editor.undo();
    expect(Object.values(editor.project.elements).filter((e) => isComponent(e) && e.levelId === 'lv_1')).toHaveLength(0);
  });

  it('teto de tempo folgado: nenhuma ferramenta passa de 300 ms e os tempos ficam registrados', () => {
    for (const [nome, ms] of tempos) expect(ms, nome).toBeLessThan(300);
    console.log(`[fluidez] Modificar nos marcadores (600 componentes): ${tempos.map(([n, ms]) => `${n} ${ms.toFixed(1)} ms`).join(', ')}`);
  });
});
