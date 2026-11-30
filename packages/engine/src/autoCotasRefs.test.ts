import { describe, expect, it } from 'vitest';
import { ProjectStore, createEmptyProject, dimensionPoints, dimensionValue, makeWall, type Dimension, type DimensionElementRef, type Project } from '@hestia/model';
import { cotasAutomaticas, cotasAutomaticasSubstituidas, type AutoCotaOptions } from './autoCotas.ts';

/**
 * Referências unificadas das cotas automáticas (vocabulário de `WallDimRef`/`OpeningDimRef`). Mesma sala de 6 × 4 m do
 * teste principal: alvenaria 14 (acabada 0,092 de cada lado do eixo; núcleo 0,07), porta de 0,90 m (batente de 5 cm)
 * com o centro a 2,00 m do início da parede sul.
 */
const RECT: Array<[number, number, number, number]> = [
  [0, 0, 6, 0],
  [6, 0, 6, 4],
  [6, 4, 0, 4],
  [0, 4, 0, 0],
];

function sala(dimensions?: Project['settings']['dimensions']): Project {
  const s = new ProjectStore(createEmptyProject());
  ['s', 'l', 'n', 'o'].forEach((id, i) => {
    const [x0, y0, x1, y1] = RECT[i]!;
    s.exec({ type: 'addWall', wall: makeWall({ id, typeId: 'wt_alv14', levelId: 'lv_0', a: { x: x0, y: y0 }, b: { x: x1, y: y1 }, flipped: true, joinStart: { kind: 'butt', flip: false }, joinEnd: { kind: 'butt', flip: false } }) });
  });
  s.exec({ type: 'addOpening', opening: { id: 'p1', kind: 'door', typeId: 'ot_p90', hostId: 's', offset: 2, flipHand: false, flipFacing: false, sillOverride: null, mark: '' } });
  if (dimensions) s.exec({ type: 'setSettings', patch: { dimensions } });
  return s.project;
}

const medidas = (p: Project, o: AutoCotaOptions): number[] =>
  cotasAutomaticas(p, 'lv_0', { lados: 'sul', paredes: false, geometria: false, geral: false, espessura: 'completa', ...o })
    .map((c) => Math.round(Math.hypot(c.b.x - c.a.x, c.b.y - c.a.y) * 1000) / 1000)
    .sort((a, b) => a - b);

describe('autoCotas com wallRef e openingRef', () => {
  it('cada wallRef mede até o plano esperado (centro do vão)', () => {
    const p = sala();
    expect(medidas(p, { wallRef: 'finish', openingRef: 'center' })).toEqual([2.092, 4.092]);
    expect(medidas(p, { wallRef: 'coreFace', openingRef: 'center' })).toEqual([2.07, 4.07]);
    expect(medidas(p, { wallRef: 'axis', openingRef: 'center' })).toEqual([2, 4]);
    expect(medidas(p, { wallRef: 'coreCenter', openingRef: 'center' })).toEqual([2, 4]);
  });

  it('cada openingRef usa a meia-largura da esquadria (centro, vão livre, vão externo, alizar)', () => {
    const p = sala();
    const base = { wallRef: 'axis' as const };
    expect(medidas(p, { ...base, openingRef: 'center' })).toEqual([2, 4]);
    expect(medidas(p, { ...base, openingRef: 'frame' })).toEqual([0.9, 1.55, 3.55]);
    expect(medidas(p, { ...base, openingRef: 'clear' })).toEqual([0.8, 1.6, 3.6]);
    // Tipo sem alizar: a referência "com alizar" coincide com o vão externo.
    expect(medidas(p, { ...base, openingRef: 'casing' })).toEqual([0.9, 1.55, 3.55]);
  });

  it('opções antigas continuam produzindo o mesmo resultado', () => {
    const p = sala();
    expect(medidas(p, { referencia: 'externa', modoAberturas: 'arestas' })).toEqual(medidas(p, { wallRef: 'finish', openingRef: 'frame' }));
    expect(medidas(p, { referencia: 'nucleo', modoAberturas: 'centro' })).toEqual(medidas(p, { wallRef: 'coreFace', openingRef: 'center' }));
    expect(medidas(p, { referencia: 'eixo' })).toEqual(medidas(p, { wallRef: 'axis', openingRef: 'frame' }));
    // Valores de antes da unificação (teste de regressão fixo).
    expect(medidas(p, { referencia: 'externa', modoAberturas: 'centro' })).toEqual([2.092, 4.092]);
    expect(medidas(p, { referencia: 'eixo' })).toEqual([0.9, 1.55, 3.55]);
  });

  it('sem opções vale a configuração de cotas do projeto', () => {
    expect(medidas(sala(), {})).toEqual(medidas(sala(), { wallRef: 'finish', openingRef: 'frame' }));
    expect(medidas(sala({ wallRef: 'axis', openingRef: 'center' }), {})).toEqual([2, 4]);
    // A opção explícita vence o projeto.
    expect(medidas(sala({ wallRef: 'axis', openingRef: 'center' }), { wallRef: 'finish' })).toEqual([2.092, 4.092]);
  });
});

/** Sala 6 × 4 m com uma divisória interna x = 3 (perpendicular ao lado sul/norte) e uma parede só com pontas livres. */
function salaComDivisoria(wallRef?: AutoCotaOptions['wallRef']): Project {
  const p = sala();
  const s = new ProjectStore(p);
  s.exec({ type: 'addWall', wall: makeWall({ id: 'div', typeId: 'wt_alv14', levelId: 'lv_0', a: { x: 3, y: 0 }, b: { x: 3, y: 4 }, flipped: true }) });
  return wallRef ? { ...s.project, settings: { ...s.project.settings, dimensions: { wallRef } } } : s.project;
}

const SUL = { lados: 'sul' as const, aberturas: false, geometria: false, geral: false, espessura: 'completa' as const };
const elementRefs = (cotas: Dimension[]): DimensionElementRef[] =>
  cotas.flatMap((c) => [c.refs?.a, c.refs?.b]).filter((r): r is DimensionElementRef => !!r && 'elementId' in r);

describe('autoCotas: referências de faces de parede (cota automática vinculada)', () => {
  it('as duas faces da divisória (finish) viram refs de face; cada trecho vizinho prende a parede por uma ponta', () => {
    const cotas = cotasAutomaticas(salaComDivisoria('finish'), 'lv_0', SUL);
    const daDiv = elementRefs(cotas).filter((r) => r.elementId === 'div');
    expect(daDiv.map((r) => r.feature).sort()).toEqual(['wall-face-hi', 'wall-face-hi', 'wall-face-lo', 'wall-face-lo']);
    // As faces das paredes de canto também ganham refs (antes só as pontas livres tinham).
    expect(new Set(elementRefs(cotas).map((r) => r.elementId))).toEqual(new Set(['o', 'l', 'div']));
  });

  it('a ref resolve exatamente no mesmo valor da cota gerada, em todas as referências de parede', () => {
    for (const wallRef of ['finish', 'coreFace', 'axis', 'coreCenter'] as const) {
      const p = salaComDivisoria(wallRef);
      const cotas = cotasAutomaticas(p, 'lv_0', SUL);
      expect(cotas.length).toBeGreaterThan(0);
      for (const c of cotas) {
        // O valor medido pelas pontas (refs reprojetadas) bate com a geometria guardada.
        const pts = dimensionPoints(p, c);
        expect(Math.hypot(pts.b.x - pts.a.x, pts.b.y - pts.a.y)).toBeCloseTo(Math.hypot(c.b.x - c.a.x, c.b.y - c.a.y), 6);
        expect(pts.a.y).toBeCloseTo(c.a.y, 6);
      }
    }
  });

  it('coreFace usa o plano do núcleo e coreCenter/axis usam o eixo ("line")', () => {
    const nucleo = elementRefs(cotasAutomaticas(salaComDivisoria('coreFace'), 'lv_0', SUL));
    expect(nucleo.every((r) => r.plane === 'core' && r.feature.startsWith('wall-face'))).toBe(true);
    const eixo = elementRefs(cotasAutomaticas(salaComDivisoria('axis'), 'lv_0', SUL));
    expect(eixo.length).toBeGreaterThan(0);
    expect(eixo.every((r) => r.feature === 'wall-axis-a' && r.key === 'line' && r.plane === undefined)).toBe(true);
    const centro = elementRefs(cotasAutomaticas(salaComDivisoria('coreCenter'), 'lv_0', SUL));
    expect(centro.every((r) => r.feature === 'wall-axis-a' && r.key === 'line' && r.plane === 'core')).toBe(true);
  });

  it('a ref hi/lo escolhida é a face geometricamente certa (a cota acompanha a parede ao movê-la)', () => {
    const p = salaComDivisoria('finish');
    const cotas = cotasAutomaticas(p, 'lv_0', SUL);
    const s = new ProjectStore(p);
    s.exec({ type: 'setWallEnds', id: 'div', a: { x: 3.5, y: 0 }, b: { x: 3.5, y: 4 } });
    // Cada cota presa à divisória acompanha a nova posição: o trecho à esquerda cresce 0,5 e o da direita encolhe 0,5.
    const antes = cotas.map((c) => dimensionValue(p, c));
    const depois = cotas.map((c) => dimensionValue(s.project, c));
    expect(depois.reduce((a, b) => a + b, 0)).toBeCloseTo(antes.reduce((a, b) => a + b, 0), 3);
    expect(depois).not.toEqual(antes);
    expect(depois.map((v, i) => Math.round((v - antes[i]!) * 1000) / 1000).sort()).toEqual([-0.5, 0, 0, 0, 0.5]);
  });

  it('pontas livres continuam com a ref antiga de ponta de parede (regressão)', () => {
    const s = new ProjectStore(createEmptyProject());
    ['s', 'n'].forEach((id, i) => s.exec({ type: 'addWall', wall: makeWall({ id, typeId: 'wt_alv14', levelId: 'lv_0', a: { x: 0, y: i * 4 }, b: { x: 6, y: i * 4 }, flipped: true }) }));
    const cotas = cotasAutomaticas(s.project, 'lv_0', { ...SUL, paredes: true });
    const refs = cotas.flatMap((c) => [c.refs?.a, c.refs?.b]).filter(Boolean);
    expect(refs).toContainEqual({ wallId: 's', end: 'a', axis: 'x' });
    expect(refs).toContainEqual({ wallId: 's', end: 'b', axis: 'x' });
  });

  it('o total (geral) também carrega as refs das pontas extremas', () => {
    const cotas = cotasAutomaticas(salaComDivisoria('finish'), 'lv_0', { lados: 'sul', aberturas: false, paredes: false, geometria: false, espessura: 'completa' });
    expect(cotas).toHaveLength(1);
    expect(cotas[0]!.refs?.a).toMatchObject({ elementId: 'o' });
    expect(cotas[0]!.refs?.b).toMatchObject({ elementId: 'l' });
  });
});

describe('cotasAutomaticasSubstituidas', () => {
  const d = (id: string): Dimension => ({ id, a: { x: 0, y: 0 }, b: { x: 1, y: 0 }, offset: 0.5 });
  const existentes = [d('auto-lv_0-sul-0-0'), d('auto-lv_0-norte-0-0'), d('auto-lv_1-sul-0-0'), d('manual')];

  it('todos os lados: leva as automáticas do nível e poupa manuais e outros níveis', () => {
    expect(cotasAutomaticasSubstituidas(existentes, 'lv_0', [d('auto-lv_0-sul-0-0')])).toEqual(['auto-lv_0-sul-0-0', 'auto-lv_0-norte-0-0']);
  });

  it('um lado só, ou o mais próximo, leva só os lados regenerados; sem cota nova nada é removido', () => {
    expect(cotasAutomaticasSubstituidas(existentes, 'lv_0', [d('auto-lv_0-sul-0-0')], { lados: 'sul' })).toEqual(['auto-lv_0-sul-0-0']);
    expect(cotasAutomaticasSubstituidas(existentes, 'lv_0', [d('auto-lv_0-norte-1-0')], { lados: 'maisProximo' })).toEqual(['auto-lv_0-norte-0-0']);
    expect(cotasAutomaticasSubstituidas(existentes, 'lv_0', [], {})).toEqual([]);
  });
});
