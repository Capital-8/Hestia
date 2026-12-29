import { resolveLevel } from '@hestia/engine';
import { createEmptyProject, familiaDaBiblioteca, makeLevel, type Component, type Project } from '@hestia/model';
import { describe, expect, it } from 'vitest';
import { buildPlanDrawListPapel } from './build.ts';
import { LIGHT } from './types.ts';

/* Na lista de desenho, de cada lado de uma caixa o eletroduto com fio tem a sua própria chamada, nos dois pavimentos. */

const NIVEIS = ['lv_0', 'lv_1'];
const FAMILIAS = ['fam_quadro_distribuicao_eletrico', 'fam_eletroduto_rigido', 'fam_caixa_octogonal', 'fam_luz_plafon'];
/** Trechos entre caixas (m em x): quadro, caixa em 3 e luminária no fim, tudo em linha reta. */
const LANCES: [number, number][] = [[0, 3], [3, 6]];

function cena(): Project {
  const els: Component[] = [];
  const circuitos: NonNullable<Project['circuitosEletricos']> = {};
  for (const [n, levelId] of NIVEIS.entries()) {
    const comp = (id: string, familyId: string, extra: Partial<Component> = {}): Component => {
      const c: Component = { id: `${id}_${n}`, kind: 'component', familyId, typeId: null, levelId, order: 0, x: 0, y: 0, z: 0, rotation: 0, mirrored: false, mark: id, ...extra };
      els.push(c);
      return c;
    };
    const lig = (a: Component, la: string, b: Component, lb: string): void => {
      a.ligacoes = { ...(a.ligacoes ?? {}), [la]: { componenteId: b.id, ligacaoId: lb } };
      b.ligacoes = { ...(b.ligacoes ?? {}), [lb]: { componenteId: a.id, ligacaoId: la } };
    };
    const tubo = (id: string, x: number): Component => comp(id, 'fam_eletroduto_rigido', { typeId: 'dn20', x, values: { L: 3000 }, inclinacao: [Math.PI / 2, 0] });
    const qd = comp('qd', 'fam_quadro_distribuicao_eletrico', { x: -0.5 });
    const [t1, t2] = [tubo('t1', 0), tubo('t2', 3)];
    const [cx, fim] = [comp('cx', 'fam_caixa_octogonal', { x: 3 }), comp('fim', 'fam_caixa_octogonal', { x: 6 })];
    const lamp = comp('lamp', 'fam_luz_plafon', { x: 6, y: -0.6, caixaId: fim.id });
    lig(qd, 'a', t1, 'a');
    lig(t1, 'b', cx, 'a');
    lig(cx, 'b', t2, 'a');
    lig(t2, 'b', fim, 'a');
    circuitos[`c${n}`] = { id: `c${n}`, nome: `C${n + 1}`, tipo: 'iluminacao', quadroId: qd.id, tensao: 127, cor: '#d9480f', pontos: [{ componenteId: lamp.id, potenciaVA: 100 }] };
  }
  const p = createEmptyProject('t');
  return {
    ...p,
    levels: NIVEIS.map((id, i) => makeLevel({ id, name: id, elevation: i * 3 })),
    componentFamilies: Object.fromEntries(FAMILIAS.map((id) => [id, structuredClone(familiaDaBiblioteca(id)!)])),
    elements: Object.fromEntries(els.map((e) => [e.id, e])),
    circuitosEletricos: circuitos,
  };
}

describe('todo eletroduto com fio tem a fiação indicada', () => {
  it('cada lado de uma caixa em linha reta tem a sua chamada, nos dois pavimentos', () => {
    const p = cena();
    for (const levelId of NIVEIS) {
      const { strokes } = buildPlanDrawListPapel({
        project: p, levelId, resolved: resolveLevel(p, levelId, new Map()), below: null,
        viewport: { cx: 3, cy: 0, zoom: 1, width: 1000, height: 1000 }, theme: LIGHT, dark: false,
        selection: [], hover: null, preview: [], inference: null, showGrid: false, lang: 'pt',
      });
      // Chamada de fiação: a linha com o traço horizontal dos fios, ou a que termina no círculo numerado.
      const ancoras = strokes.filter((s, i) => s.role === 'chamada' && (s.pts.length === 3 || strokes[i + 1]?.role === 'chamada-circulo')).map((s) => s.pts[0]!);
      for (const [x0, x1] of LANCES) {
        expect(ancoras.some((a) => a.x > x0 && a.x < x1 && Math.abs(a.y) < 0.1), `${levelId}: trecho de ${x0} a ${x1} m sem chamada`).toBe(true);
      }
    }
  });
});
