import { describe, expect, it } from 'vitest';
import { ProjectStore, createEmptyProject, defaultStairTypeId, estatisticasCacheArmadura, limparEstatisticasCacheArmadura, makeStair, makeSlab, type Element, type Project, type StairRun } from '@hestia/model';
import { detalharBloco, detalharElemento, detalharEscada, detalharLaje, detalharViga, larguraTextoMm } from './index.ts';
import { projetoEstrutural } from './projetoEstrutura.helper.ts';
import { projetoDeTeste } from './projetoTeste.helper.ts';
import type { DesenhoDetalhe, DetalheElemento } from './tipos.ts';

const PT = { lang: 'pt' as const, perfil: 'cor' as const };

interface Caixa { x0: number; y0: number; x1: number; y1: number }

/** Caixa aproximada do rótulo no quadro do desenho (mesma estimativa do estilo). */
function caixaDoLabel(d: DesenhoDetalhe, l: DesenhoDetalhe['lista']['labels'][number]): Caixa {
  const fontMm = l.papel?.fontMm ?? 2.5;
  const escala = l.papel?.escala ?? d.escala ?? 50;
  const k = escala / 1000;
  const lw = larguraTextoMm(l.text, fontMm) * k;
  const lh = fontMm * 0.8 * k * Math.max(1, l.text.split('\n').length);
  if (Math.abs((l.rotation ?? 0) - 90) < 1e-6) {
    return { x0: l.at.x - lh / 2, x1: l.at.x + lh / 2, y0: l.at.y - lw / 2, y1: l.at.y + lw / 2 };
  }
  const x0 = l.center ? l.at.x - lw / 2 : l.at.x;
  return { x0, x1: x0 + lw, y0: l.at.y, y1: l.at.y + lh };
}

const cruza = (a: Caixa, b: Caixa, folga = 0): boolean =>
  a.x0 + folga < b.x1 && b.x0 + folga < a.x1 && a.y0 + folga < b.y1 && b.y0 + folga < a.y1;

function sobreposicoesDeLabels(d: DetalheElemento, idDesenho?: string): string[] {
  const out: string[] = [];
  for (const des of d.desenhos) {
    if (idDesenho !== undefined && des.id !== idDesenho) continue;
    const caixas = des.lista.labels.map((l) => ({ l, c: caixaDoLabel(des, l) }));
    for (let i = 0; i < caixas.length; i++) {
      for (let j = i + 1; j < caixas.length; j++) {
        if (cruza(caixas[i]!.c, caixas[j]!.c, 0.001)) out.push(`${des.id}: "${caixas[i]!.l.text}" × "${caixas[j]!.l.text}"`);
      }
    }
  }
  return out;
}

function projetoEscada(): Project {
  const p = createEmptyProject('Escada');
  p.levels = [{ id: 'lv_0', name: 'Térreo', elevation: 0, order: 0 } as never, { id: 'lv_1', name: 'Superior', elevation: 2.8, order: 1 } as never];
  const risers = Array.from({ length: 16 }, (_, i) => ({ a: { x: 0, y: i * 0.28 }, b: { x: 1.2, y: i * 0.28 }, sag: 0 }));
  const run: StairRun = {
    id: 'r1', kind: 'run',
    boundaryLeft: [{ a: { x: 0, y: 0 }, b: { x: 0, y: 4.48 }, sag: 0 }],
    boundaryRight: [{ a: { x: 1.2, y: 0 }, b: { x: 1.2, y: 4.48 }, sag: 0 }],
    risers,
    path: [],
  };
  const st = makeStair({ id: 'st1', typeId: defaultStairTypeId, levelId: 'lv_0', topLevelId: 'lv_1', components: [run], mark: 'ES1' });
  p.elements.st1 = { ...st, order: 1 } as Element;
  return p;
}

describe('geometria dos detalhamentos: rótulos sem sobrepor e desenho dentro da folha', () => {
  it('bloco: nenhum rótulo se sobrepõe em planta nem nos cortes', () => {
    const E = projetoEstrutural();
    for (const id of E.blocos) {
      const d = detalharBloco(E.project, id, PT);
      expect(sobreposicoesDeLabels(d), id).toEqual([]);
    }
  });

  it('laje: nenhum rótulo se sobrepõe e uma barra representativa por posição na planta', () => {
    const E = projetoEstrutural();
    const d = detalharLaje(E.project, 'l1', PT);
    expect(sobreposicoesDeLabels(d)).toEqual([]);
    for (const p of d.desenhos.filter((x) => /^planta-(positiva|negativa)-/.test(x.id))) {
      // Nenhuma barra-interna repetida: só as representativas (uma por posição).
      expect(p.lista.strokes.filter((s) => s.role === 'barra-interna').length).toBe(0);
      expect(p.lista.labels.some((l) => / c\/\d/.test(l.text))).toBe(true);
    }
  });

  it('viga: corte tem círculos cheios dentro do estribo e rótulos sem sobreposição', () => {
    const V = projetoDeTeste();
    for (const id of ['v1', 'v2', 'v3']) {
      const d = detalharViga(V, id, PT);
      for (const corte of d.desenhos.filter((x) => x.id.startsWith('corte-'))) {
        const estribo = corte.lista.strokes.find((s) => s.role === 'estribo-corte');
        if (!estribo) continue;
        const xs = estribo.pts.map((q) => q.x);
        const ys = estribo.pts.map((q) => q.y);
        const perto = (cx: number, cy: number): boolean =>
          cx >= Math.min(...xs) - 0.02 && cx <= Math.max(...xs) + 0.02 && cy >= Math.min(...ys) - 0.02 && cy <= Math.max(...ys) + 0.02;
        const fills = corte.lista.fills.slice(1)
          .filter((f) => (f.polygons[0]?.[0]?.length ?? 0) >= 12)
          .filter((f) => {
            const pts = f.polygons[0]![0]!;
            const cx = pts.reduce((s, q) => s + q.x, 0) / pts.length;
            const cy = pts.reduce((s, q) => s + q.y, 0) / pts.length;
            return perto(cx, cy);
          });
        expect(fills.length).toBeGreaterThan(0);
        for (const f of fills) {
          const pts = f.polygons[0]?.[0] ?? [];
          const cx = pts.reduce((s, q) => s + q.x, 0) / Math.max(1, pts.length);
          const cy = pts.reduce((s, q) => s + q.y, 0) / Math.max(1, pts.length);
          expect(cx, `${id} ${corte.id}`).toBeGreaterThan(Math.min(...xs));
          expect(cx).toBeLessThan(Math.max(...xs));
          expect(cy).toBeGreaterThan(Math.min(...ys));
          expect(cy).toBeLessThan(Math.max(...ys));
        }
      }
      const onlyCuts = { ...d, desenhos: d.desenhos.filter((x) => x.id.startsWith('corte-')) };
      expect(sobreposicoesDeLabels(onlyCuts), id).toEqual([]);
    }
  });

  it('escada: detalhe próprio com corte, posições e tabela de ferros', () => {
    const p = projetoEscada();
    const d = detalharEscada(p, 'st1', PT);
    expect(d.desenhos.some((x) => x.tipo === 'corte')).toBe(true);
    expect(d.desenhos.some((x) => x.id === 'tabela-ferros')).toBe(true);
    const labels = d.desenhos.flatMap((x) => x.lista.labels.map((l) => l.text));
    expect(labels.some((t) => /^N\d+$/.test(t) || /^\d+ N\d+ /.test(t))).toBe(true);
    expect(detalharElemento(p, 'st1', PT)?.elementoId).toBe('st1');
    expect(sobreposicoesDeLabels(d)).toEqual([]);
  });

  it('desenho da escada fica dentro da caixa e a laje tem chamada com espaçamento e faixa', () => {
    const p = projetoEscada();
    const d = detalharEscada(p, 'st1', PT);
    for (const des of d.desenhos) {
      const k = 1000 / des.escala;
      for (const l of des.lista.labels) {
        const c = caixaDoLabel(des, l);
        expect(c.x0).toBeGreaterThanOrEqual(des.caixa.minX - 0.02);
        expect(c.x1).toBeLessThanOrEqual(des.caixa.maxX + 0.02);
        expect(c.y0).toBeGreaterThanOrEqual(des.caixa.minY - 0.02);
        expect(c.y1).toBeLessThanOrEqual(des.caixa.maxY + 0.02);
      }
      void k;
    }
    const s = createEmptyProject('Laje');
    s.levels = [{ id: 'lv_0', name: 'Térreo', elevation: 0, order: 0 } as never];
    s.slabTypes.ls_mac12 = { ...s.slabTypes.ls_mac12!, estrutural: true, armadura: [
      { papel: 'malha', face: 'inferior', bitolaMm: 8, espacamentoCm: 15, direcao: 'x' },
      { papel: 'malha', face: 'inferior', bitolaMm: 6.3, espacamentoCm: 20, direcao: 'y' },
    ] };
    s.elements.l = { ...makeSlab({ id: 'l', typeId: 'ls_mac12', levelId: 'lv_0', boundary: [{ x: 0, y: 0 }, { x: 4, y: 0 }, { x: 4, y: 3 }, { x: 0, y: 3 }], marca: 'L1' }), order: 1 } as Element;
    const dl = detalharLaje(s, 'l', PT);
    const textos = dl.desenhos.filter((x) => /^planta-(positiva|negativa)-/.test(x.id)).flatMap((x) => x.lista.labels.map((l) => l.text));
    expect(textos.some((t) => /^\d+ N\d+ ø[\d.,]+ c\/15/.test(t))).toBe(true);
    expect(textos.some((t) => /^\d+$/.test(t))).toBe(true);
  });
});


describe('fluidez dos detalhamentos em cenário de 400 elementos', () => {
  function cenarioDeLajes(n = 400): { store: ProjectStore; ids: string[] } {
    const p = createEmptyProject('Fluidez 400 lajes');
    p.levels = [{ id: 'lv_0', name: 'Térreo', elevation: 0, order: 0 } as never];
    p.slabTypes.ls_mac12 = { ...p.slabTypes.ls_mac12!, estrutural: true, armadura: [
      { papel: 'malha', face: 'inferior', bitolaMm: 8, espacamentoCm: 15, direcao: 'x' },
      { papel: 'malha', face: 'inferior', bitolaMm: 6.3, espacamentoCm: 20, direcao: 'y' },
    ] };
    const ids: string[] = [];
    for (let i = 0; i < n; i++) {
      const x = (i % 20) * 60;
      const y = Math.floor(i / 20) * 80;
      const id = `l${i}`;
      ids.push(id);
      p.elements[id] = { ...makeSlab({ id, typeId: 'ls_mac12', levelId: 'lv_0', boundary: [{ x, y }, { x: x + 4, y }, { x: x + 4, y: y + 3 }, { x, y: y + 3 }], marca: `L${i + 1}` }), order: i + 1 } as Element;
    }
    return { store: new ProjectStore(p), ids };
  }

  it('gerar/mover/selecionar/inserir e ferramentas de Modificar não recalculam os outros 399', () => {
    const { store, ids } = cenarioDeLajes();
    const primeira = ids.map((id) => detalharLaje(store.project, id, PT));
    limparEstatisticasCacheArmadura();
    const t0 = performance.now();
    const segunda = ids.map((id) => detalharLaje(store.project, id, PT));
    const quente = performance.now() - t0;
    expect(estatisticasCacheArmadura().calculos).toBe(0);
    for (let i = 0; i < ids.length; i++) expect(segunda[i]).toBe(primeira[i]);

    // Mover / girar / espelhar / copiar uma peça refaz só o alvo (e a cópia quando há).
    const operacoes: Array<{ id: string; cmd: object; extra?: string }> = [
      { id: 'l0', cmd: { type: 'transform', ids: ['l0'], transform: { kind: 'translate', d: { x: 0.2, y: 0.1 } } } },
      { id: 'l1', cmd: { type: 'transform', ids: ['l1'], transform: { kind: 'rotate', about: { x: 0, y: 0 }, angle: Math.PI / 2 } } },
      { id: 'l2', cmd: { type: 'transform', ids: ['l2'], transform: { kind: 'mirror', a: { x: 0, y: 0 }, b: { x: 1, y: 0 } } } },
      { id: 'l3', cmd: { type: 'transform', ids: ['l3'], transform: { kind: 'translate', d: { x: 0.1, y: 0 } }, copy: { idMap: { l3: 'l_copia' } } }, extra: 'l_copia' },
      { id: 'l4', cmd: { type: 'updateElements', ids: ['l4'], patch: { comments: 'editado' } } },
    ];
    for (const op of operacoes) {
      const antes = ids.map((id) => detalharLaje(store.project, id, PT));
      limparEstatisticasCacheArmadura();
      const tx0 = performance.now();
      store.exec(op.cmd as never);
      const depois = ids.map((id) => detalharLaje(store.project, id, PT));
      const dt = performance.now() - tx0;
      const mudou = ids.filter((_, i) => depois[i] !== antes[i]);
      expect(mudou, op.id).toEqual([op.id]);
      if (op.extra) expect(detalharLaje(store.project, op.extra, PT).desenhos.length).toBeGreaterThan(0);
      expect(estatisticasCacheArmadura().calculos, op.id).toBeLessThanOrEqual(op.extra ? 2 : 1);
      expect(dt, op.id).toBeLessThan(2000);
    }

    // Inserir uma peça nova não recalcula as 400 antigas.
    const antes = ids.map((id) => detalharLaje(store.project, id, PT));
    limparEstatisticasCacheArmadura();
    store.exec({ type: 'addSlab', slab: makeSlab({ id: 'l_novo', typeId: 'ls_mac12', levelId: 'lv_0', boundary: [{ x: 100, y: 0 }, { x: 104, y: 0 }, { x: 104, y: 3 }, { x: 100, y: 3 }], marca: 'LN' }) });
    const depois = ids.map((id) => detalharLaje(store.project, id, PT));
    for (let i = 0; i < ids.length; i++) expect(depois[i]).toBe(antes[i]);
    expect(detalharLaje(store.project, 'l_novo', PT).desenhos.length).toBeGreaterThan(0);
    expect(estatisticasCacheArmadura().calculos).toBe(1);
    console.log(`[fluidez reprovados 400 lajes] cache ${quente.toFixed(1)} ms; cálculos extras por edição <=1`);
    expect(quente).toBeLessThan(1000);
  }, 60_000);
});
