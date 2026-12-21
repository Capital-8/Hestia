import { describe, expect, it } from 'vitest';
import {
  ProjectStore,
  chamadasDoElemento,
  createEmptyProject,
  geometriaDaForma,
  makeColumn,
  type ArmaduraDef,
  type ElementTag,
} from '@hestia/model';
import { opsDaFormaDesdobrada } from './chamadas.ts';
import { elementTagOps } from '../plan/tags.ts';
import { defaultPaint } from '../plan/style.ts';

const long = (): ArmaduraDef => ({ papel: 'longitudinal', bitolaMm: 12.5, quantidade: 4, recobrimentoMm: 25, material: 'CA-50' });
const estribo = (): ArmaduraDef => ({ papel: 'estribo', bitolaMm: 5, espacamentoCm: 20, recobrimentoMm: 25, material: 'CA-50' });

function projeto(): ProjectStore {
  const s = new ProjectStore(createEmptyProject('Chamadas layout'));
  s.exec({ type: 'upsertColumnType', columnType: { ...s.project.columnTypes!['ct_conc_20x40']!, armadura: [long(), estribo()] } });
  s.exec({ type: 'addColumn', column: makeColumn({ id: 'c1', typeId: 'ct_conc_20x40', levelId: 'lv_0', at: { x: 0, y: 0 }, height: 3, marca: 'P1' }) });
  s.exec({ type: 'addColumn', column: makeColumn({ id: 'c2', typeId: 'ct_conc_20x40', levelId: 'lv_0', at: { x: 2, y: 0 }, height: 3, marca: 'P2' }) });
  return s;
}

describe('desenho das chamadas: forma real, fundo opaco, líder e agrupamento', () => {
  it('desenha a forma real da barra (estribo com 135°, reta, L, U, gancho 90/180), sem borda de caixa', () => {
    const est = geometriaDaForma(
      { codigo: 'estriboRetangular', cotas: [{ rotulo: 'A', mm: 145 }, { rotulo: 'B', mm: 345 }], cotasMm: [145, 345] },
      { ehEstribo: true },
    );
    // Retângulo (4 lados) + duas pontas do gancho de 135°.
    expect(est.segmentos.length).toBeGreaterThanOrEqual(6);
    expect(est.ganchos.some((g) => g.angulo === 135)).toBe(true);
    expect(geometriaDaForma({ codigo: 'reta', cotas: [{ rotulo: 'A', mm: 1000 }], cotasMm: [1000] }).segmentos).toHaveLength(1);
    expect(geometriaDaForma({ codigo: 'L', cotas: [{ rotulo: 'A', mm: 1000 }, { rotulo: 'B', mm: 500 }], cotasMm: [1000, 500] }).segmentos).toHaveLength(2);
    expect(geometriaDaForma({ codigo: 'U', cotas: [{ rotulo: 'A', mm: 30 }, { rotulo: 'B', mm: 1000 }, { rotulo: 'C', mm: 30 }], cotasMm: [30, 1000, 30] }).segmentos).toHaveLength(3);
    expect(geometriaDaForma({ codigo: 'gancho90', cotas: [{ rotulo: 'A', mm: 100 }, { rotulo: 'B', mm: 1000 }], cotasMm: [100, 1000] }).segmentos.length).toBeGreaterThanOrEqual(3);
    expect(geometriaDaForma({ codigo: 'gancho180', cotas: [{ rotulo: 'A', mm: 1000 }, { rotulo: 'B', mm: 500 }], cotasMm: [1000, 500] }).segmentos.length).toBeGreaterThanOrEqual(4);
    const ops = opsDaFormaDesdobrada({
      forma: { codigo: 'estriboRetangular', cotas: [{ rotulo: 'A', mm: 145 }, { rotulo: 'B', mm: 345 }], cotasMm: [145, 345] },
      textoChamada: '16 N2 ø5,0 c/20 C=105',
      at: { x: 1, y: 1 },
      escala: 50,
      cor: '#111',
      ehEstribo: true,
    });
    expect(ops.strokes.every((s) => s.closed === false)).toBe(true);
    expect(ops.labels.map((l) => l.text)).toEqual(expect.arrayContaining(['A=14,5', 'B=34,5', '135°']));
    const en = opsDaFormaDesdobrada({
      forma: { codigo: 'L', cotas: [{ rotulo: 'A', mm: 1000 }, { rotulo: 'B', mm: 500 }], cotasMm: [1000, 500] },
      textoChamada: '4 N1 ø12,5 C=294',
      at: { x: 1, y: 1 },
      escala: 50,
      cor: '#111',
      ehEstribo: false,
      lang: 'en',
    });
    expect(en.labels.map((l) => l.text)).toEqual(expect.arrayContaining(['A=100', 'B=50']));
  });

  it('agrupa chamadas iguais num só rótulo com várias pontas, fundo opaco e líder que termina na borda', () => {
    const s = projeto();
    const ch1 = chamadasDoElemento(s.project, 'c1');
    const ch2 = chamadasDoElemento(s.project, 'c2');
    const tags: ElementTag[] = [];
    for (const [ci, elId] of [[1, 'c1'], [2, 'c2']] as const) {
      const chamadas = ci === 1 ? ch1 : ch2;
      chamadas.forEach((c, i) => {
        tags.push({
          id: `t${ci}_${i}`,
          hostId: elId,
          at: { x: (ci - 1) * 2 + 0.5, y: 0.5 },
          property: 'mark',
          leader: true,
          armadura: { chave: c.chave },
        });
      });
    }
    const p = { ...s.project, levels: s.project.levels.map((l) => (l.id === 'lv_0' ? { ...l, tags } : l)) };
    const out = elementTagOps(p, 'lv_0', defaultPaint('annotation', 50), 50, { selection: [], paper: '#ffffff' });
    const textos = out.labels.filter((l) => l.text.includes('ø'));
    // 2 posições N × 2 pilares com o mesmo texto => só 2 rótulos (agrupados).
    expect(textos).toHaveLength(2);
    expect(textos.map((l) => l.text).sort()).toEqual(['16 N2 ø5,0 c/20 C=105', '4 N1 ø12,5 C=294']);
    // Fundo opaco atrás de cada texto.
    const mascaras = out.labels.filter((l) => l.maskBoundary && l.text === '');
    expect(mascaras).toHaveLength(2);
    for (const t of textos) {
      expect(mascaras.some((m) => m.maskBoundary!.some((q) => Math.abs(q.x - t.at.x) < 1 && Math.abs(q.y - t.at.y) < 1))).toBe(true);
    }
    // Líderes (um por ponta) e formas: nunca terminam dentro do texto.
    const lideres = out.strokes.filter((st) => st.papel?.mm === 0.13 && st.alpha === 0.95);
    expect(lideres.length).toBeGreaterThanOrEqual(4);
    for (const st of lideres) {
      const fim = st.pts[st.pts.length - 1]!;
      for (const t of textos) {
        const box = { hw: ((t.text.length * 2 * 0.62 + 2 * 0.6) * 50) / 1000 / 2, hh: (2 * 1.35 * 50) / 1000 / 2 };
        const dentro = Math.abs(fim.x - t.at.x) < box.hw - 1e-9 && Math.abs(fim.y - t.at.y) < box.hh - 1e-9;
        expect(dentro).toBe(false);
      }
    }
    // Forma desenhada ao lado (segmentos finos além do líder e das cruzes).
    expect(out.strokes.length).toBeGreaterThan(lideres.length * 3);
  });
});
