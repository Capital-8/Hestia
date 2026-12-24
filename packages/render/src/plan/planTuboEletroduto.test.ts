import {
  BIBLIOTECA_MEP,
  ETIQUETAS_MEP_PADRAO,
  ProjectStore,
  createEmptyProject,
  estatisticasLegendaEletrica,
  legendaDaVista,
  type Component,
  type Project,
  zerarEstatisticasLegendaEletrica,
} from '@hestia/model';
import { describe, expect, it } from 'vitest';
import { componentsPlanOps } from './planComponents.ts';
import { estatisticasTuboPlanta, zerarEstatisticasTuboPlanta } from './planTubo.ts';
import { mepSheetPartsOf, mepSheetSizeMm } from '../sheet/mepTables.ts';
import { LIGHT, type StrokeOp } from './types.ts';

/*
 * Eletroduto na planta: o trecho elétrico (elétrica, lógica/telefone) abaixo ou no nível do piso sai tracejado; teto,
 * forro, parede e prumada continuam contínuos. Tubo de água, esgoto, gás e incêndio não mudam. A legenda elétrica ganha
 * as duas linhas só quando há o respectivo trecho na vista, nos sete idiomas.
 */

const ELETRICO = 'fam_eletroduto_rigido';
const CATALOGO_ELETRICO = 'fam_eletrica_tubo_corte';
const AGUA = 'fam_pvc_esgoto_tubo_corte';
const H: Pick<Component, 'inclinacao'> = { inclinacao: [Math.PI / 2, 0] };

function familia(id: string) {
  const f = BIBLIOTECA_MEP.find((x) => x.id === id);
  if (!f) throw new Error(`família ausente: ${id}`);
  return structuredClone(f);
}

function projetoCom(ids: string[], lang: 'pt' | 'en' | 'es' | 'de' | 'fr' | 'it' | 'pl' = 'pt'): Project {
  const p = createEmptyProject(lang);
  p.componentFamilies = {};
  for (const id of ids) {
    const f = familia(id);
    p.componentFamilies[id] = f;
  }
  return p;
}

let ordem = 0;
function peca(p: Project, id: string, familyId: string, extra: Partial<Component> = {}, values: Record<string, number> = {}): Component {
  const c = {
    id, kind: 'component', familyId, typeId: 'dn20', levelId: p.levels[0]!.id, order: ++ordem,
    x: 0, y: 0, z: 0, rotation: 0, mirrored: false, mark: id, values: { L: 2000, ...values }, ...extra,
  } as Component;
  p.elements[id] = c;
  return c;
}

const ops = (p: Project, zoom?: number) =>
  componentsPlanOps(p, p.levels[0]!.id, LIGHT, undefined, false, 'medium', false, zoom === undefined ? {} : { zoom });
const abertos = (s: StrokeOp[]): StrokeOp[] => s.filter((x) => !x.closed);
const noY = (s: StrokeOp[], y: number): StrokeOp[] => s.filter((q) => Math.abs(q.pts[0]!.y - y) < 0.2);

describe('eletroduto no piso e no teto na planta', () => {
  it('trecho no piso (abaixo ou no nível) sai tracejado', () => {
    for (const z of [0, -0.05]) {
      const p = projetoCom([ELETRICO]);
      peca(p, 'e', ELETRICO, { ...H, x: 1, y: 2, z }, { L: 2000 });
      const linhas = abertos(ops(p).strokes);
      expect(linhas).toHaveLength(2);
      for (const s of linhas) expect(s.dash).toEqual([4, 3]);
    }
  });

  it('trecho no teto (ou forro/parede) continua contínuo', () => {
    for (const z of [2.8, 1.2]) {
      const p = projetoCom([CATALOGO_ELETRICO]);
      peca(p, 'e', CATALOGO_ELETRICO, { ...H, x: 1, y: 2, z }, { L: 2000 });
      const linhas = abertos(ops(p).strokes);
      expect(linhas).toHaveLength(2);
      for (const s of linhas) expect(s.dash).toBeUndefined();
    }
  });

  it('tubo de água no piso continua contínuo', () => {
    const p = projetoCom([AGUA]);
    peca(p, 'a', AGUA, { ...H, x: 1, y: 2, z: 0, typeId: 'dn100' }, { L: 2000 });
    const linhas = abertos(ops(p).strokes);
    expect(linhas).toHaveLength(2);
    for (const s of linhas) expect(s.dash).toBeUndefined();
  });

  it('prumada continua como hoje: anel contínuo', () => {
    const p = projetoCom([ELETRICO]);
    peca(p, 'e', ELETRICO, { x: 1, y: 2, z: 0 }, { L: 2000 });
    const fechados = ops(p).strokes.filter((s) => s.closed);
    expect(fechados).toHaveLength(4); // anéis do eletroduto e do símbolo de prumada
    for (const s of fechados) expect(s.dash).toBeUndefined();
  });

  it('prumada com etiquetas ligadas: um rótulo só, com DN e cota', () => {
    const p = projetoCom([ELETRICO]);
    peca(p, 'e', ELETRICO, { x: 1, y: 2, z: 0 }, { L: 2000, DN: 20 });
    const opc = { zoom: 100, escala: 50, etiquetas: { ...ETIQUETAS_MEP_PADRAO, tuboDn: true, tuboCota: true } };
    const textos = componentsPlanOps(p, p.levels[0]!.id, LIGHT, undefined, false, 'medium', false, opc).labels.map((l) => l.text);
    expect(textos).toEqual(['Eletroduto · DN 20 · sobe a z 2,00 m']);
  });

  it('trecho misto: o tracejado vale por trecho (só o do piso)', () => {
    const p = projetoCom([ELETRICO]);
    peca(p, 'piso', ELETRICO, { ...H, x: 1, y: 1, z: 0 }, { L: 2000 });
    peca(p, 'teto', ELETRICO, { ...H, x: 1, y: 3, z: 2.8 }, { L: 2000 });
    const linhas = abertos(ops(p).strokes);
    expect(noY(linhas, 1)).toHaveLength(2);
    for (const s of noY(linhas, 1)) expect(s.dash).toEqual([4, 3]);
    expect(noY(linhas, 3)).toHaveLength(2);
    for (const s of noY(linhas, 3)) expect(s.dash).toBeUndefined();
  });

  it('escala pequena: o eixo do eletroduto no piso também sai tracejado', () => {
    const p = projetoCom([ELETRICO]);
    peca(p, 'e', ELETRICO, { ...H, x: 1, y: 2, z: 0 }, { L: 2000 });
    const linhas = ops(p, 20).strokes;
    expect(linhas).toHaveLength(1);
    expect(linhas[0]!.dash).toEqual([4, 3]);
  });
});

describe('legenda elétrica dos eletrodutos', () => {
  const rotulos = (p: Project) => legendaDaVista(p, p.levels[0]!.id).map((i) => i.rotulo);

  it('mostra só a linha do piso quando só há trecho no piso; só a do teto quando só há no teto', () => {
    const soPiso = projetoCom([ELETRICO]);
    peca(soPiso, 'e', ELETRICO, { ...H, z: 0 }, { L: 2000 });
    expect(rotulos(soPiso)).toContain('Eletroduto no piso');
    expect(rotulos(soPiso)).not.toContain('Eletroduto no teto ou parede');
    expect(legendaDaVista(soPiso, 'lv_0').find((i) => i.rotulo === 'Eletroduto no piso')?.linha).toBe('tracejada');

    const soTeto = projetoCom([ELETRICO]);
    peca(soTeto, 'e', ELETRICO, { ...H, z: 2.8 }, { L: 2000 });
    expect(rotulos(soTeto)).toContain('Eletroduto no teto ou parede');
    expect(rotulos(soTeto)).not.toContain('Eletroduto no piso');
    expect(legendaDaVista(soTeto, 'lv_0').find((i) => i.rotulo === 'Eletroduto no teto ou parede')?.linha).toBe('continua');
  });

  it('com trecho misto ganha as duas linhas, na ordem contínua e tracejada', () => {
    const p = projetoCom([ELETRICO]);
    peca(p, 'piso', ELETRICO, { ...H, y: 1, z: 0 }, { L: 2000 });
    peca(p, 'teto', ELETRICO, { ...H, y: 3, z: 2.8 }, { L: 2000 });
    const itens = legendaDaVista(p, 'lv_0');
    expect(itens.map((i) => i.rotulo)).toEqual(['Eletroduto no teto ou parede', 'Eletroduto no piso', 'Eletroduto DN 20']);
    expect(itens.map((i) => i.linha)).toEqual(['continua', 'tracejada', 'continua']);
  });

  it('tubo de água no piso não ganha as linhas do eletroduto', () => {
    const p = projetoCom([AGUA]);
    peca(p, 'a', AGUA, { ...H, z: 0, typeId: 'dn100' }, { L: 2000 });
    const itens = legendaDaVista(p, 'lv_0');
    expect(itens.map((i) => i.rotulo)).not.toContain('Eletroduto no teto ou parede');
    expect(itens.map((i) => i.rotulo)).not.toContain('Eletroduto no piso');
  });

  it('prancha: desenha a linha contínua e a tracejada e traduz nos sete idiomas', () => {
    const esperado: Record<'pt' | 'en' | 'es' | 'de' | 'fr' | 'it' | 'pl', readonly [string, string]> = {
      pt: ['Eletroduto no teto ou parede', 'Eletroduto no piso'],
      en: ['Conduit in ceiling or wall', 'Conduit in floor'],
      es: ['Conducto en techo o pared', 'Conducto en piso'],
      de: ['Leerrohr in Decke oder Wand', 'Leerrohr im Boden'],
      fr: ['Conduit au plafond ou au mur', 'Conduit au sol'],
      it: ['Tubo protettivo a soffitto o parete', 'Tubo protettivo a pavimento'],
      pl: ['Rura instalacyjna w suficie lub ścianie', 'Rura instalacyjna w podłodze'],
    };
    for (const lang of Object.keys(esperado) as Array<keyof typeof esperado>) {
      const p = projetoCom([ELETRICO], lang);
      peca(p, 'piso', ELETRICO, { ...H, y: 1, z: 0 }, { L: 2000 });
      peca(p, 'teto', ELETRICO, { ...H, y: 3, z: 2.8 }, { L: 2000 });
      const view = { kind: 'mepLegend' as const, levelId: p.levels[0]!.id };
      const vp = { id: 'vp', view, at: { x: 20, y: 20 }, size: mepSheetSizeMm(p, view, lang)!, scale: 100 };
      const parts = mepSheetPartsOf(p, vp, view, lang);
      const textos = parts.texts.map((q) => q.text);
      expect(textos, lang).toContain(esperado[lang][0]);
      expect(textos, lang).toContain(esperado[lang][1]);
      const linhas = parts.paths.filter((q) => q.pts.length === 2 && !q.closed);
      expect(linhas.length, lang).toBeGreaterThanOrEqual(2);
      expect(linhas.filter((q) => q.dashMm !== undefined), lang).toHaveLength(1);
    }
  });
});

describe('fluidez do eletroduto no piso: 500 trechos', () => {
  it('classificação e desenho ficam no mesmo cache; mover/inserir/excluir não recalcula os outros', () => {
    const base = createEmptyProject('fluidez-eletroduto');
    base.componentFamilies = { [ELETRICO]: familia(ELETRICO) };
    for (let i = 0; i < 500; i++) {
      const c: Component = {
        id: `e${i}`, kind: 'component', familyId: ELETRICO, typeId: 'dn20', levelId: base.levels[0]!.id,
        order: i + 1, x: 1 + (i % 25) * 0.2, y: 1 + Math.floor(i / 25) * 0.2,
        z: i % 2 === 0 ? 0 : 2.8, rotation: 0, mirrored: false, mark: `e${i}`,
        inclinacao: [Math.PI / 2, 0], values: { L: 1000, DN: 20 },
      };
      base.elements[c.id] = c;
    }
    const s = new ProjectStore(base);

    // Legenda: um cálculo para 500 trechos; 60 quadros em cache.
    zerarEstatisticasLegendaEletrica();
    const itens = legendaDaVista(s.project, 'lv_0');
    expect(itens.map((i) => i.rotulo)).toEqual(['Eletroduto no teto ou parede', 'Eletroduto no piso', 'Eletroduto DN 20']);
    expect(estatisticasLegendaEletrica()).toEqual({ calculos: 1, acertos: 0 });
    const tLeg = performance.now();
    for (let i = 0; i < 60; i++) expect(legendaDaVista(s.project, 'lv_0')).toBe(itens);
    const quenteLeg = performance.now() - tLeg;
    expect(estatisticasLegendaEletrica()).toEqual({ calculos: 1, acertos: 60 });

    // Planta: cada trecho calcula uma vez (classificação inclusa); 20 quadros depois vêm do cache.
    zerarEstatisticasTuboPlanta();
    const tFrio = performance.now();
    const inicial = ops(s.project, 200);
    const frio = performance.now() - tFrio;
    expect(inicial.strokes.length).toBeGreaterThanOrEqual(1000);
    expect(estatisticasTuboPlanta()).toEqual({ calculos: 500, acertos: 0 });

    zerarEstatisticasTuboPlanta();
    const tQuente = performance.now();
    for (let i = 0; i < 20; i++) ops(s.project, 200);
    const quente = performance.now() - tQuente;
    expect(estatisticasTuboPlanta()).toEqual({ calculos: 0, acertos: 500 * 20 });

    // Mover um trecho: só o movido recalcula.
    zerarEstatisticasTuboPlanta();
    const antes = new Map(Array.from({ length: 500 }, (_, i) => [`e${i}`, s.project.elements[`e${i}`] as Component]));
    const tMove = performance.now();
    s.exec({ type: 'transform', ids: ['e0'], transform: { kind: 'translate', d: { x: 0.5, y: 0.25 } } });
    ops(s.project, 200);
    const msMove = performance.now() - tMove;
    expect(estatisticasTuboPlanta()).toEqual({ calculos: 1, acertos: 499 });
    for (let i = 1; i < 500; i++) expect(s.project.elements[`e${i}`]).toBe(antes.get(`e${i}`));

    // Inserir um trecho novo: só o novo recalcula.
    zerarEstatisticasTuboPlanta();
    const novo: Component = {
      id: 'eNovo', kind: 'component', familyId: ELETRICO, typeId: 'dn20', levelId: 'lv_0', order: 501,
      x: 9, y: 9, z: 0, rotation: 0, mirrored: false, mark: 'eNovo', inclinacao: [Math.PI / 2, 0], values: { L: 1000, DN: 20 },
    };
    s.exec({ type: 'addComponent', component: novo });
    ops(s.project, 200);
    expect(estatisticasTuboPlanta()).toEqual({ calculos: 1, acertos: 500 });

    // Excluir um trecho mantém os outros em cache.
    zerarEstatisticasTuboPlanta();
    s.exec({ type: 'deleteElements', ids: ['e1'] });
    ops(s.project, 200);
    expect(estatisticasTuboPlanta()).toEqual({ calculos: 0, acertos: 500 });

    // Desfazer/refazer tocam só no alvo; os demais continuam em cache.
    zerarEstatisticasTuboPlanta();
    s.undo();
    ops(s.project, 200);
    expect(estatisticasTuboPlanta().calculos).toBeLessThanOrEqual(1);
    expect(estatisticasTuboPlanta().acertos).toBeGreaterThanOrEqual(499);
    zerarEstatisticasTuboPlanta();
    s.redo();
    ops(s.project, 200);
    expect(estatisticasTuboPlanta().calculos).toBeLessThanOrEqual(1);
    expect(estatisticasTuboPlanta().acertos).toBeGreaterThanOrEqual(499);

    console.log(
      `[fluidez] 500 eletrodutos: planta frio ${frio.toFixed(1)} ms, 20 quadros ${quente.toFixed(1)} ms; ` +
      `mover ${msMove.toFixed(1)} ms; legenda 60 quadros ${quenteLeg.toFixed(1)} ms`,
    );
    expect(frio).toBeLessThan(15000);
    expect(quente).toBeLessThan(5000);
    expect(msMove).toBeLessThan(5000);
    expect(quenteLeg).toBeLessThan(500);
  }, 60_000);
});
