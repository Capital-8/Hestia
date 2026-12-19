import { describe, expect, it } from 'vitest';
import {
  ProjectStore,
  conjuntoPadraoDoPrograma,
  createEmptyProject,
  familiaDaBiblioteca,
  type Component,
  type Familia,
  type Project,
} from '@hestia/model';
import { componentsPlanOps, estatisticasChamadaPreventivaPlanta, zerarEstatisticasChamadaPreventivaPlanta } from './planComponents.ts';
import { LIGHT, type StrokeOp } from './types.ts';

function familiaDe(id: string): Familia {
  const f = familiaDaBiblioteca(id);
  if (!f) throw new Error(`família ausente: ${id}`);
  return structuredClone(f);
}

function comp(id: string, familyId: string, order: number, x: number, y: number, extra: Partial<Component> = {}): Component {
  return {
    id, kind: 'component', familyId, typeId: familyId === 'fam_inc_placa_saida' ? 'p300' : familyId === 'fam_inc_extintor_pqs' ? 'pqs6' : null,
    levelId: 'lv_0', order, x, y, z: 0, rotation: 0, mirrored: false, mark: id,
    ...(familyId === 'fam_inc_placa_saida' ? { values: { conteudo: 'saida_direita' } } : {}),
    ...extra,
  };
}

function cena(...componentes: Component[]): Project {
  const p = createEmptyProject('balao');
  const familias: Record<string, Familia> = {};
  for (const id of new Set(componentes.map((c) => c.familyId))) {
    const f = familiaDe(id);
    familias[id] = f;
  }
  p.componentFamilies = familias;
  for (const c of componentes) p.elements[c.id] = c;
  return p;
}

const ops = (p: Project, escala: number) =>
  componentsPlanOps(p, 'lv_0', LIGHT, undefined, false, 'medium', false, { escala, conjuntoSimbolos: conjuntoPadraoDoPrograma() });

/** Raio (m) do círculo fechado de muitos lados centrado no texto do número; null se não houver. */
function raioDoCirculo(strokes: readonly StrokeOp[], centro: { x: number; y: number }): number | null {
  let achado: number | null = null;
  for (const s of strokes) {
    if (!s.closed || s.pts.length < 20) continue;
    const distancias = s.pts.map((q) => Math.hypot(q.x - centro.x, q.y - centro.y));
    const max = Math.max(...distancias);
    const min = Math.min(...distancias);
    if (max <= 0 || max - min > 1e-6) continue;
    if (achado === null || Math.abs(max - achado) < 1e-9) achado = max;
    else if (max > achado) achado = max;
  }
  return achado;
}

describe('balões numerados unificados na planta', () => {
  it('equipamento e placa têm o mesmo raio (2,5 mm) e o mesmo número (2,2 mm) em 1:50 e 1:100', () => {
    const p = cena(comp('ext', 'fam_inc_extintor_pqs', 1, 1, 2), comp('placa', 'fam_inc_placa_saida', 2, 5, 2));
    for (const escala of [50, 100] as const) {
      const r = ops(p, escala);
      const nExt = r.labels.find((l) => l.text === '1')!;
      const nPlaca = r.labels.find((l) => l.text === '2')!;
      expect(nExt.papel?.fontMm).toBe(2.2);
      expect(nPlaca.papel?.fontMm).toBe(2.2);
      expect(nExt.papel?.escala).toBe(escala);
      expect(nPlaca.papel?.escala).toBe(escala);
      const raioModelo = (2.5 * escala) / 1000;
      const rExt = raioDoCirculo(r.strokes, nExt.at);
      const rPlaca = raioDoCirculo(r.strokes, nPlaca.at);
      expect(rExt).not.toBeNull();
      expect(rPlaca).not.toBeNull();
      expect(rExt!).toBeCloseTo(raioModelo, 9);
      expect(rPlaca!).toBeCloseTo(raioModelo, 9);
      expect((rExt! * 1000) / escala).toBeCloseTo(2.5, 9);
      expect((rPlaca! * 1000) / escala).toBeCloseTo(2.5, 9);
    }
  });

  it('balões de dois dígitos (10, 11, 12) ficam dentro do círculo de 2,5 mm', () => {
    const familias = [
      'fam_inc_extintor_pqs', 'fam_inc_extintor_co2', 'fam_inc_extintor_agua',
      'fam_inc_hidrante_abrigo', 'fam_inc_hidrante_mangotinho', 'fam_inc_hidrante_recalque',
      'fam_inc_sprinkler_pendente', 'fam_inc_detector_fumaca', 'fam_inc_detector_temperatura',
      'fam_inc_acionador_manual', 'fam_inc_avisador_sonoro', 'fam_inc_central_alarme',
    ];
    const componentes: Component[] = [];
    for (let i = 0; i < familias.length; i++) {
      const id = `e${i + 1}`;
      componentes.push(comp(id, familias[i]!, i + 1, i * 3 + 1, 2, { typeId: null, ...(familias[i] === 'fam_inc_extintor_pqs' ? { typeId: 'pqs6' } : {}) }));
    }
    const p = cena(...componentes);
    const r = ops(p, 100);
    for (const numero of ['10', '11', '12']) {
      const label = r.labels.find((l) => l.text === numero)!;
      expect(label).toBeDefined();
      expect(label.papel?.fontMm).toBe(2.2);
      const raio = (2.5 * 100) / 1000;
      const meiaLargura = (numero.length * 2.2 * 0.62 * 100) / 2000;
      const meiaAltura = (2.2 * 1.15 * 100) / 2000;
      for (const [sx, sy] of [[-1, -1], [1, -1], [1, 1], [-1, 1]] as const) {
        const canto = { x: label.at.x + sx * meiaLargura, y: label.at.y + sy * meiaAltura };
        expect(Math.hypot(canto.x - label.at.x, canto.y - label.at.y)).toBeLessThan(raio);
      }
      const rCirculo = raioDoCirculo(r.strokes, label.at);
      expect(rCirculo).not.toBeNull();
      expect(rCirculo!).toBeCloseTo(raio, 9);
    }
  });

  it('balões vizinhos que nasceriam sobrepostos são afastados usando o raio unificado', () => {
    const p = cena(
      comp('a', 'fam_inc_extintor_pqs', 1, 0, 0),
      comp('b', 'fam_inc_detector_fumaca', 2, 0.48, 0, { typeId: null }),
    );
    const r = ops(p, 100);
    const a = r.labels.find((l) => l.text === '1')!;
    const b = r.labels.find((l) => l.text === '2')!;
    const raio = (2.5 * 100) / 1000;
    const sobrepoe =
      Math.abs(a.at.x - b.at.x) < 2 * raio - 1e-9 && Math.abs(a.at.y - b.at.y) < 2 * raio - 1e-9;
    expect(sobrepoe).toBe(false);
    expect(raioDoCirculo(r.strokes, a.at)).toBeCloseTo(raio, 9);
    expect(raioDoCirculo(r.strokes, b.at)).toBeCloseTo(raio, 9);
  });
});

describe('fluidez dos balões em cenário grande', () => {
  it('300 componentes: desenhar de novo, mover ou inserir um não recalcula os outros balões; teto folgado', () => {
    const p = createEmptyProject('balao-fluidez');
    const famExt = familiaDe('fam_inc_extintor_pqs');
    const famPlaca = familiaDe('fam_inc_placa_saida');
    p.componentFamilies = { [famExt.id]: famExt, [famPlaca.id]: famPlaca };
    for (let i = 0; i < 300; i++) {
      const placa = i % 2 === 1;
      const id = `c${i}`;
      p.elements[id] = {
        id, kind: 'component', familyId: placa ? famPlaca.id : famExt.id, typeId: placa ? 'p300' : 'pqs6',
        levelId: 'lv_0', order: i + 1, x: (i % 20) * 3 + 1, y: Math.floor(i / 20) * 3 + 1, z: 0, rotation: 0, mirrored: false, mark: id,
        ...(placa ? { values: { conteudo: 'saida_direita' } } : {}),
      };
    }
    const s = new ProjectStore(p);
    const desenhar = () => componentsPlanOps(s.project, 'lv_0', LIGHT, undefined, false, 'medium', false, { escala: 50, conjuntoSimbolos: conjuntoPadraoDoPrograma() });
    zerarEstatisticasChamadaPreventivaPlanta();
    const t0 = performance.now();
    desenhar();
    const msInicial = performance.now() - t0;
    expect(estatisticasChamadaPreventivaPlanta().calculos).toBe(150);

    zerarEstatisticasChamadaPreventivaPlanta();
    const tQuente = performance.now();
    for (let i = 0; i < 10; i++) desenhar();
    const msQuente = performance.now() - tQuente;
    expect(estatisticasChamadaPreventivaPlanta()).toEqual({ calculos: 0, acertos: 1500 });

    const antes = new Map(Array.from({ length: 300 }, (_, i) => [`c${i}`, s.project.elements[`c${i}`] as Component]));
    zerarEstatisticasChamadaPreventivaPlanta();
    const tMove = performance.now();
    s.exec({ type: 'transform', ids: ['c0'], transform: { kind: 'translate', d: { x: 0.5, y: 0.25 } } });
    desenhar();
    const msMove = performance.now() - tMove;
    expect(estatisticasChamadaPreventivaPlanta()).toEqual({ calculos: 1, acertos: 149 });
    for (let i = 1; i < 300; i++) expect(s.project.elements[`c${i}`]).toBe(antes.get(`c${i}`));

    zerarEstatisticasChamadaPreventivaPlanta();
    const tInserir = performance.now();
    s.exec({
      type: 'addComponent',
      component: {
        id: 'cNovo', kind: 'component', familyId: famExt.id, typeId: 'pqs6', levelId: 'lv_0',
        x: 100, y: 100, z: 0, rotation: 0, mirrored: false, mark: 'cNovo',
      },
    });
    desenhar();
    const msInserir = performance.now() - tInserir;
    expect(estatisticasChamadaPreventivaPlanta()).toEqual({ calculos: 1, acertos: 150 });

    // units-ok: medida de diagnóstico do teste de fluidez (ms)
    console.log(`[fluidez] balões 300 componentes: inicial ${msInicial.toFixed(1)} ms, 10 quadros ${msQuente.toFixed(1)} ms, mover ${msMove.toFixed(1)} ms, inserir ${msInserir.toFixed(1)} ms`);
    expect(msInicial).toBeLessThan(10000);
    expect(msQuente).toBeLessThan(1000);
    expect(msMove).toBeLessThan(5000);
    expect(msInserir).toBeLessThan(5000);
  }, 60_000);
});
