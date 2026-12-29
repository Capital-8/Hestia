import { describe, expect, it } from 'vitest';
import {
  applyCommand as aplicar, conjuntoSimbolosAtivo, createEmptyProject, FAMILIA_ARMARIO, PALETA_SIMBOLOS, ProjectStore,
  type Component, type ConjuntoSimbolos, type DesenhoSimbolo, type Familia, type Project,
} from '@hestia/model';
import {
  desenhoParaSimboloResolvido, estatisticasSimbolosConjunto, simbolosDoComponenteNoConjunto, zerarEstatisticasSimbolosConjunto,
} from '@hestia/engine';
import { componentsPlanOps } from './planComponents.ts';
import { LIGHT } from './types.ts';
import { simbolosDePlanta } from './planComponentsSimbolos.ts';

/*
 * Fluidez e recursos novos do editor de símbolos: primitivas novas, estilo em mm de papel/paleta, regras de variante e
 * cache — o símbolo editado compila UMA vez e 500 instâncias reaproveitam; mover, inserir, desfazer/refazer não
 * recalculam os demais.
 */

const desenho = (): DesenhoSimbolo => ({
  id: 'desenho_fam_armario', nome: 'Armário', vistas: ['planta'], plano: 'xy', ancora: 'centro', substituiGeometria: true,
  primitivos: [
    { tipo: 'linha', de: [-5, 0], ate: [5, 0], traco: 0.5, cor: 'vermelho-preventivo', camada: 2 },
    { tipo: 'polilinha', pontos: [[-5, -2], [0, 3], [5, -2]], fechada: true, cor: 'destaque' },
    { tipo: 'retangulo', de: [-4, -3], ate: [4, 3] },
    { tipo: 'circulo', centro: [0, 0], raio: 1.5 },
    { tipo: 'arco', centro: [0, 0], raio: 2, deGraus: 0, ateGraus: 90 },
    { tipo: 'elipse', centro: [0, 0], raioX: 3, raioY: 1, rotacaoGraus: 20 },
    { tipo: 'poligono', pontos: [[-1, -1], [1, -1], [0, 2]], cor: 'destaque' },
    { tipo: 'texto', posicao: [0, 0], texto: 'A', altura: 1.8 },
    { tipo: 'hachura', pontos: [[-2, -2], [2, -2], [2, 2], [-2, 2]], espacamento: 1.5, anguloGraus: 45, traco: 0.13 },
  ],
});

function cena(quantidade: number): { p: Project; conjunto: ConjuntoSimbolos } {
  const p = createEmptyProject('simbolos-editor');
  const familia: Familia = structuredClone(FAMILIA_ARMARIO);
  aplicar(p, { type: 'upsertFamily', family: familia });
  const conjunto: ConjuntoSimbolos = {
    id: 'editor', nome: 'Editor', origem: 'escritorio', escala: 'papel',
    desenhos: { [familia.id]: desenho() },
  };
  p.conjuntosSimbolos = [conjunto];
  p.settings.conjuntoSimbolosId = conjunto.id;
  for (let i = 0; i < quantidade; i++) {
    p.elements[`c${i}`] = {
      id: `c${i}`, kind: 'component', familyId: familia.id, typeId: 'A80', levelId: 'lv_0', order: i + 1,
      x: (i % 25) * 2 + 1, y: Math.floor(i / 25) * 2 + 1, z: 0, rotation: 0, mirrored: false, mark: `c${i}`,
    } satisfies Component;
  }
  return { p, conjunto };
}

describe('primitivas novas no motor e no render', () => {
  it('retângulo, elipse, polígono, hachura e texto viram primitivos resolvidos com estilo', () => {
    const s = desenhoParaSimboloResolvido(desenho(), 50);
    expect(s.primitivos.some((q) => q.tipo === 'linha' && q.corPaleta === 'vermelho-preventivo' && q.tracoMm === 0.5)).toBe(true);
    expect(s.primitivos.filter((q) => q.tipo === 'mascara' && q.preenchimento === true).length).toBeGreaterThanOrEqual(1);
    expect(s.primitivos.filter((q) => q.tipo === 'polilinha' && q.fechada).length).toBeGreaterThanOrEqual(3);
    expect(s.primitivos.filter((q) => q.tipo === 'linha').length).toBeGreaterThanOrEqual(3);
    const texto = s.primitivos.find((q) => q.tipo === 'texto');
    expect(texto).toBeDefined();
    expect(s.primitivos.some((q) => q.tipo === 'mascara' && q.corPaleta === 'destaque')).toBe(true);
  });

  it('traço usa mm de papel e cor da paleta; texto e caixa ficam iguais em 1:50 e 1:100', () => {
    const { p, conjunto } = cena(1);
    const c = p.elements.c0 as Component;
    const em50 = simbolosDePlanta(p, c, '#111111', 'medium', '#ffffff', 50, conjunto);
    const em100 = simbolosDePlanta(p, c, '#111111', 'medium', '#ffffff', 100, conjunto);
    const vermelho = em50.strokes.find((s) => s.color === PALETA_SIMBOLOS['vermelho-preventivo']);
    expect(vermelho).toBeDefined();
    expect(vermelho?.papel).toEqual({ mm: 0.5, escala: 50 });
    expect(em100.strokes.find((s) => s.color === PALETA_SIMBOLOS['vermelho-preventivo'])?.papel).toEqual({ mm: 0.5, escala: 100 });
    expect(em50.labels[0]?.papel?.fontMm).toBe(2);
    expect(em100.labels[0]?.papel?.fontMm).toBe(2);
    const caixa = (ops: { strokes: Array<{ pts: Array<{ x: number; y: number }> }> }, escala: number) => {
      const pts = ops.strokes.flatMap((s) => s.pts);
      const xs = pts.map((q) => q.x * 1000 / escala);
      const ys = pts.map((q) => q.y * 1000 / escala);
      return [Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys)];
    };
    expect(caixa(em50, 50)[0]).toBeCloseTo(caixa(em100, 100)[0]!, 6);
    expect(caixa(em50, 50)[1]).toBeCloseTo(caixa(em100, 100)[1]!, 6);
  });

  it('regra de variante escolhe o desenho pelo tipo do componente', () => {
    const { p, conjunto } = cena(0);
    const base = desenho();
    const variante: DesenhoSimbolo = {
      id: 'desenho_direita', nome: 'Direita', vistas: ['planta'], plano: 'xy', substituiGeometria: true,
      primitivos: [{ tipo: 'linha', de: [0, 0], ate: [10, 0] }],
    };
    const comRegra: ConjuntoSimbolos = {
      ...conjunto,
      desenhos: { [FAMILIA_ARMARIO.id]: base, [`${FAMILIA_ARMARIO.id}#direita`]: variante },
      regrasVariantes: [{ id: 'r1', familiaId: FAMILIA_ARMARIO.id, variante: 'direita', tipoId: 'A80' }],
    };
    p.conjuntosSimbolos = [comRegra];
    p.elements.c0 = {
      id: 'c0', kind: 'component', familyId: FAMILIA_ARMARIO.id, typeId: 'A80', levelId: 'lv_0', order: 1,
      x: 1, y: 2, z: 0, rotation: 0, mirrored: false, mark: 'c0',
    };
    const simb = simbolosDoComponenteNoConjunto(p, p.elements.c0 as Component, comRegra, 100);
    expect(simb?.[0]?.id).toBe('desenho_direita');
    const ops = componentsPlanOps(p, 'lv_0', LIGHT, undefined, false, 'medium', false, { escala: 100, conjuntoSimbolos: conjuntoSimbolosAtivo(p) });
    expect(ops.strokes[0]!.pts[0]!.x).toBeCloseTo(1, 6);
    expect(ops.strokes[0]!.pts[1]!.x).toBeCloseTo(2, 6);
  });
});

describe('fluidez: 500 instâncias do símbolo editado', () => {
  it('compila uma vez, reaproveita em cache e mover/inserir/editar não recalcula os outros', () => {
    const { p } = cena(500);
    const conjunto = p.conjuntosSimbolos![0]!;
    const s = new ProjectStore(p);
    const ops = () => componentsPlanOps(s.project, 'lv_0', LIGHT, undefined, false, 'medium', false, {
      escala: 50, conjuntoSimbolos: conjuntoSimbolosAtivo(s.project),
    });

    zerarEstatisticasSimbolosConjunto();
    const t0 = performance.now();
    const inicial = ops();
    const msInicial = performance.now() - t0;
    expect(estatisticasSimbolosConjunto()).toEqual({ calculos: 1, acertos: 499 });
    expect(inicial.strokes.length).toBeGreaterThan(500);

    zerarEstatisticasSimbolosConjunto();
    const tQuente = performance.now();
    for (let i = 0; i < 10; i++) ops();
    const msQuente = performance.now() - tQuente;
    expect(estatisticasSimbolosConjunto()).toEqual({ calculos: 0, acertos: 0 });

    const outros = new Map(Array.from({ length: 499 }, (_, i) => [`c${i + 1}`, s.project.elements[`c${i + 1}`] as Component]));
    zerarEstatisticasSimbolosConjunto();
    const tMove = performance.now();
    s.exec({ type: 'transform', ids: ['c0'], transform: { kind: 'translate', d: { x: 0.5, y: 0.25 } } });
    ops();
    const msMove = performance.now() - tMove;
    expect(estatisticasSimbolosConjunto()).toEqual({ calculos: 0, acertos: 1 });
    for (const [id, c] of outros) expect(s.project.elements[id]).toBe(c);

    zerarEstatisticasSimbolosConjunto();
    s.exec({
      type: 'addComponent',
      component: {
        id: 'cNovo', kind: 'component', familyId: FAMILIA_ARMARIO.id, typeId: 'A80', levelId: 'lv_0',
        x: 80, y: 80, z: 0, rotation: 0, mirrored: false, mark: 'cNovo',
      },
    });
    ops();
    expect(estatisticasSimbolosConjunto()).toEqual({ calculos: 0, acertos: 1 });

    zerarEstatisticasSimbolosConjunto();
    s.undo();
    ops();
    expect(estatisticasSimbolosConjunto().calculos).toBe(0);
    zerarEstatisticasSimbolosConjunto();
    s.redo();
    ops();
    expect(estatisticasSimbolosConjunto().calculos).toBe(0);

    // Editar o símbolo (novo objeto de desenho) recompila UMA vez para as 500 instâncias.
    const editado = desenho();
    editado.primitivos = editado.primitivos.map((q) => (q.tipo === 'linha' ? { ...q, ate: [6, 0] as [number, number] } : q));
    const novoConjunto: ConjuntoSimbolos = { ...conjunto, desenhos: { [FAMILIA_ARMARIO.id]: editado } };
    s.exec({ type: 'setConjuntosSimbolos', conjuntos: [novoConjunto] });
    zerarEstatisticasSimbolosConjunto();
    const tEdit = performance.now();
    const editadoOps = componentsPlanOps(s.project, 'lv_0', LIGHT, undefined, false, 'medium', false, {
      escala: 50, conjuntoSimbolos: conjuntoSimbolosAtivo(s.project),
    });
    const msEdit = performance.now() - tEdit;
    expect(estatisticasSimbolosConjunto()).toEqual({ calculos: 1, acertos: 500 });
    expect(editadoOps.strokes.length).toBeGreaterThan(500);

    // units-ok: medida de diagnóstico do teste de fluidez (ms)
    console.log(`[fluidez] editor de símbolos 500 instâncias: inicial ${msInicial.toFixed(1)} ms, 10 quadros ${msQuente.toFixed(1)} ms, mover ${msMove.toFixed(1)} ms, editar ${msEdit.toFixed(1)} ms`);
    expect(msInicial).toBeLessThan(8000);
    expect(msQuente).toBeLessThan(1500);
    expect(msMove).toBeLessThan(5000);
    expect(msEdit).toBeLessThan(8000);
  }, 60_000);
});
