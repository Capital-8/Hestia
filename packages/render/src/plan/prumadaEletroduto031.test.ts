import { existsSync, readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { resolveLevel } from '@hestia/engine';
import { BIBLIOTECA_MEP, createEmptyProject, dnPredominanteDoEletroduto, makeLevel, migrateProject, planOf, type Component, type Project, type SheetViewport } from '@hestia/model';
import { t } from '../i18n.ts';
import { mepSheetPartsOf } from '../sheet/mepTables.ts';
import { prumadaLevaRotulo } from './prumadaEletroduto.ts';
import { describe, expect, it } from 'vitest';
import { buildPlanDrawListPapel } from './build.ts';
import { tonsDaDisciplinaNoDesenho } from './disciplinaNoDesenho.ts';
import { caixaDaEtiqueta } from './planEtiquetasMep.ts';
import { caixasSobrepostas } from './roofsRotulos.ts';
import { LIGHT, type LabelOp } from './types.ts';

/* Planta elétrica do modelo do julgamento (quando presente): a descida até o aparelho não leva etiqueta de prumada nem de DN. */

const CAMINHO = join(homedir(), 'hestia-tools', 'julg-eletrica-031', 'ferr2', 'com-folhas.hestia.json');

function etiquetas(p: Project, levelId: string, planId: string): LabelOp[] {
  const plano = planOf(p, levelId, planId);
  const tons = tonsDaDisciplinaNoDesenho(p, 'eletrico', { discipline: 'eletrico', tones: plano.tones ?? {} });
  return buildPlanDrawListPapel({
    project: p, levelId, planId, resolved: resolveLevel(p, levelId, new Map()), below: null,
    ...(tons.hidden.size > 0 ? { hidden: tons.hidden } : {}),
    ...(tons.halftone.size > 0 ? { halftone: tons.halftone } : {}),
    apresentacoes: tons.apresentacoes,
    viewport: { cx: 10, cy: 20, zoom: 1, width: 4000, height: 4000 },
    theme: LIGHT, dark: false, selection: [], hover: null, preview: [], inference: null, showGrid: false, lang: 'pt',
    escalaPapel: 50,
  } as Parameters<typeof buildPlanDrawListPapel>[0]).labels;
}

const tubo = (id: string, levelId: string, z: number, L: number, ligacoes: Component['ligacoes'] = {}): Component =>
  ({ id, kind: 'component', familyId: 'tubo', typeId: null, levelId, order: 0, x: 0, y: 0, z, rotation: 0, mirrored: false, mark: '', values: { DN: 20, L }, ligacoes }) as Component;

describe('rótulo de prumada no eletroduto', () => {
  const familia = BIBLIOTECA_MEP.find((f) => f.id === 'fam_eletrica_tubo_corte')!;
  const cena = (...pecas: Component[]): Project => {
    const p = createEmptyProject('pt');
    p.levels = [makeLevel({ id: 'lv_0', name: 'T', elevation: 0 }), makeLevel({ id: 'lv_1', name: 'S', elevation: 3 })];
    p.componentFamilies = { tubo: { ...structuredClone(familia), id: 'tubo' } };
    p.elements = Object.fromEntries(pecas.map((c) => [c.id, c]));
    return p;
  };
  const leva = (p: Project): boolean => prumadaLevaRotulo(p, p.elements.a as Component, p.componentFamilies!.tubo, (v) => v.id === 'a');
  const em = (id: string): { componenteId: string; ligacaoId: string } => ({ componenteId: id, ligacaoId: 'a' });

  it('descida ligada nas duas pontas no próprio pavimento não leva', () => {
    expect(leva(cena(tubo('a', 'lv_0', 0.3, 2600, { a: em('t'), b: em('s') }), tubo('t', 'lv_0', 2.9, 1000), tubo('s', 'lv_0', 0.3, 100)))).toBe(false);
  });

  it('subida ligada a outro pavimento leva', () => {
    expect(leva(cena(tubo('a', 'lv_0', 1.5, 1500, { a: em('q'), b: em('s') }), tubo('q', 'lv_0', 1.5, 100), tubo('s', 'lv_1', 0, 100)))).toBe(true);
  });

  it('riser solto leva só se atravessa o piso de outro pavimento', () => {
    const riser = { ...tubo('a', 'lv_0', 1.5, 3000), inclinacao: [Math.PI / 2, 0] } as Component;
    const curto = { ...riser, values: { DN: 20, L: 1000 } } as Component;
    expect(leva(cena(riser))).toBe(true);
    expect(leva(cena(curto))).toBe(false);
  });

  it('a nota do diâmetro predominante sai na legenda nos sete idiomas', () => {
    for (const lang of ['pt', 'en', 'es', 'de', 'fr', 'it', 'pl'] as const) {
      expect(t(lang, 'rn_legend_conduit_default', { dn: 20 })).toContain('DN 20');
    }
    const p = cena({ ...tubo('a', 'lv_0', 2.9, 3000), familyId: 'tubo' } as Component);
    p.componentFamilies = { tubo: structuredClone(familia), [familia.id]: structuredClone(familia) };
    (p.elements.a as Component).familyId = familia.id;
    const vp: SheetViewport = { id: 'v', view: { kind: 'mepLegend' }, at: { x: 0, y: 0 }, size: { w: 130, h: 200 }, scale: 100 };
    expect(mepSheetPartsOf(p, vp, vp.view, 'pt').texts.map((x) => x.text)).toContain('Eletroduto sem indicação: DN 20');
  });
});

describe.skipIf(!existsSync(CAMINHO))('eletroduto na planta: só etiquetas necessárias', () => {
  const bruto = () => JSON.parse(readFileSync(CAMINHO, 'utf8')) as { project?: Project };
  const p = migrateProject(bruto().project ?? bruto()) as Project;
  const plantas = [['lv_0', 'pv_088897e34'], ['lv_1', 'pv_b694046e6']] as const;

  it('o pavimento superior não tem etiqueta em descida nem DN predominante repetido', () => {
    const textos = etiquetas(p, 'lv_1', 'pv_b694046e6').map((l) => l.text);
    expect(textos.filter((t) => t.startsWith('Eletroduto'))).toEqual([]);
    expect(dnPredominanteDoEletroduto(p)).toBe(20);
    expect(textos).not.toContain('DN 20');
  });

  it('nas duas plantas nenhuma etiqueta de DN fica em cima de outra', () => {
    for (const [levelId, planId] of plantas) {
      const todas = etiquetas(p, levelId, planId);
      const caixas = todas.filter((l) => /DN \d|Eletroduto/.test(l.text)).map((l) => ({ l, c: caixaDaEtiqueta(l) }));
      const outras = todas.map((l) => ({ l, c: caixaDaEtiqueta(l) }));
      for (const a of caixas) {
        for (const b of outras) {
          if (a.l === b.l || !a.c || !b.c) continue;
          expect(caixasSobrepostas(a.c, b.c), `${levelId}: ${a.l.text} × ${b.l.text}`).toBe(false);
        }
      }
    }
  });
});
