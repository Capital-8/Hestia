import { resolveLevel } from '@hestia/engine';
import {
  BIBLIOTECA_MEP,
  ETIQUETAS_MEP_PADRAO,
  createEmptyProject,
  etiquetasMepDe,
  familiaDaBiblioteca,
  makeLevel,
  makePlanView,
  makeRoom,
  makeWall,
  type Component,
  type Project,
} from '@hestia/model';
import { describe, expect, it } from 'vitest';
import { buildPlanDrawListPapel } from './build.ts';
import { tonsDaDisciplinaNoDesenho } from './disciplinaNoDesenho.ts';
import { caixaDaEtiqueta } from './planEtiquetasMep.ts';
import { caixasSobrepostas } from './roofsRotulos.ts';
import { LIGHT } from './types.ts';

/*
 * Julgamento 031, item 2: na planta elétrica (disciplina Elétrico) o número do circuito, a letra de comando, o
 * diâmetro do eletroduto e o nome do ambiente saem impressos e sem sobreposição — mesmo com os ambientes em meio-tom
 * (referência de Arquitetura) e sem depender de a vista ter ligado cada categoria nas etiquetas MEP.
 */

const IDS = ['fam_eletrica_tubo_corte', 'fam_tomada_2p_t', 'fam_interruptor_simples', 'fam_luminaria_plafon_redondo'];

function cena(): Project {
  const p = createEmptyProject('pt');
  p.levels = [makeLevel({ id: 'lv_0', name: 'Térreo', elevation: 0 })];
  p.componentFamilies = {};
  for (const id of IDS) {
    const f = BIBLIOTECA_MEP.find((x) => x.id === id) ?? familiaDaBiblioteca(id);
    if (!f) throw new Error(`família ausente: ${id}`);
    p.componentFamilies[id] = structuredClone(f);
  }
  const pts = [{ x: 0, y: 0 }, { x: 0, y: 6 }, { x: 8, y: 6 }, { x: 8, y: 0 }];
  for (let i = 0; i < pts.length; i++) {
    p.elements[`w${i}`] = { ...makeWall({ id: `w${i}`, typeId: 'wt_alv14', levelId: 'lv_0', a: pts[i]!, b: pts[(i + 1) % pts.length]!, locationLine: 'finishInterior' }), order: i + 1 };
  }
  p.elements.r1 = { ...makeRoom({ id: 'r1', levelId: 'lv_0', name: 'Sala', number: '1', point: { x: 4, y: 3 } }), order: 10 };
  const comp = (id: string, familyId: string, x: number, y: number, extra: Partial<Component> = {}): void => {
    p.elements[id] = {
      id, kind: 'component', familyId, typeId: null, levelId: 'lv_0', order: 1,
      x, y, z: 0, rotation: 0, mirrored: false, mark: id, ...extra,
    } as Component;
  };
  comp('l1', 'fam_luminaria_plafon_redondo', 5, 4);
  comp('i1', 'fam_interruptor_simples', 2, 4);
  comp('t1', 'fam_eletrica_tubo_corte', 3, 3, { values: { L: 2000, DN: 25 }, inclinacao: [Math.PI / 2, 0] });
  // Dois trechos DN 20 fazem do 20 o diâmetro usual: só o diferente é escrito na planta.
  comp('t2', 'fam_eletrica_tubo_corte', 1, 1, { values: { L: 2000, DN: 20 }, inclinacao: [Math.PI / 2, 0] });
  comp('t3', 'fam_eletrica_tubo_corte', 5, 1, { values: { L: 2000, DN: 20 }, inclinacao: [Math.PI / 2, 0] });
  p.circuitosEletricos = {
    c1: { id: 'c1', nome: 'C1', tipo: 'iluminacao', quadroId: undefined, tensao: 127, cor: '#d9480f', pontos: [{ componenteId: 'l1', potenciaVA: 100 }] },
  };
  p.comandosEletricos = { cmd1: { id: 'cmd1', interruptorId: 'i1', luminariaIds: ['l1'], tipo: 'simples' } };
  p.planViews = [makePlanView({ id: 'pv_el', levelId: 'lv_0', name: 'Térreo - Elétrico', discipline: 'eletrico' })];
  p.settings.etiquetasMep = etiquetasMepDe(p.settings);
  return p;
}

function desenho(p: Project) {
  const plano = { discipline: 'eletrico' as const, tones: {} };
  const tons = tonsDaDisciplinaNoDesenho(p, 'eletrico', plano);
  return buildPlanDrawListPapel({
    project: p,
    levelId: 'lv_0',
    planId: 'pv_el',
    resolved: resolveLevel(p, 'lv_0', new Map()),
    below: null,
    ...(tons.hidden.size > 0 ? { hidden: tons.hidden } : {}),
    ...(tons.halftone.size > 0 ? { halftone: tons.halftone } : {}),
    apresentacoes: tons.apresentacoes,
    viewport: { cx: 4, cy: 3, zoom: 1, width: 1000, height: 1000 },
    theme: LIGHT,
    dark: false,
    selection: [],
    hover: null,
    preview: [],
    inference: null,
    showGrid: false,
    lang: 'pt',
  });
}

describe('031: planta elétrica legível para obra', () => {
  it('imprime circuito, letra de comando, DN do eletroduto e nome do ambiente, sem sobreposição entre as etiquetas', () => {
    const p = cena();
    const lista = desenho(p);
    const textos = lista.labels.map((l) => l.text);
    expect(textos).toContain('Sala');
    // O número do circuito sai sem o "C", como na chamada de fiação.
    expect(textos).toContain('1');
    expect(textos).toContain('a');
    expect(textos).toContain('DN 25');
    expect(textos).not.toContain('DN 20');
    expect(p.settings.etiquetasMep).toEqual(ETIQUETAS_MEP_PADRAO);
    const alvos = lista.labels.filter((l) => ['Sala', '1', 'a', 'DN 25'].includes(l.text));
    const caixas = alvos.map((l) => caixaDaEtiqueta(l)).filter((c): c is NonNullable<typeof c> => c !== null);
    expect(caixas.length).toBeGreaterThanOrEqual(4);
    for (let i = 0; i < caixas.length; i++) {
      for (let j = i + 1; j < caixas.length; j++) {
        expect(caixasSobrepostas(caixas[i]!, caixas[j]!), `${alvos[i]?.text} x ${alvos[j]?.text}`).toBe(false);
      }
    }
  });
});
