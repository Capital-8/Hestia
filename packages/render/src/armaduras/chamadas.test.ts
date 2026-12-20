import { describe, expect, it } from 'vitest';
import {
  ProjectStore,
  chamadasDoElemento,
  createEmptyProject,
  makeColumn,
  type ArmaduraDef,
  type ElementTag,
  type FormaBarra,
} from '@hestia/model';
import { ancoraDaChamadaArmadura, opsDaFormaDesdobrada } from './chamadas.ts';
import { planoDaLinhaDeCorte } from './plano.ts';
import { elementTagOps } from '../plan/tags.ts';
import { defaultPaint } from '../plan/style.ts';

const long = (bitolaMm = 12.5, quantidade = 4): ArmaduraDef => ({ papel: 'longitudinal', bitolaMm, quantidade, recobrimentoMm: 25, material: 'CA-50' });
const estribo = (): ArmaduraDef => ({ papel: 'estribo', bitolaMm: 5, espacamentoCm: 20, recobrimentoMm: 25, material: 'CA-50' });

function projeto(): ProjectStore {
  const s = new ProjectStore(createEmptyProject('Chamadas'));
  s.exec({ type: 'upsertColumnType', columnType: { ...s.project.columnTypes!['ct_conc_20x40']!, armadura: [long(), estribo()] } });
  s.exec({ type: 'addColumn', column: makeColumn({ id: 'c1', typeId: 'ct_conc_20x40', levelId: 'lv_0', at: { x: 0, y: 0 }, height: 3, marca: 'P1' }) });
  s.exec({ type: 'addColumn', column: makeColumn({ id: 'c2', typeId: 'ct_conc_20x40', levelId: 'lv_0', at: { x: 2, y: 0 }, height: 3, marca: 'P2' }) });
  return s;
}

function chamada(id: string, hostId: string, chave: string, at = { x: 0, y: 0 }, extra: Partial<ElementTag> = {}): ElementTag {
  return { id, hostId, at, property: 'mark', leader: true, armadura: { chave }, ...extra };
}

describe('chamadas de armadura no desenho', () => {
  it('ancora a chamada na barra real (planta e corte) e desenha o líder até ela', () => {
    const s = projeto();
    const pos = chamadasDoElemento(s.project, 'c1')[0]!;
    const tag = chamada('t1', 'c1', pos.chave, { x: 1, y: 1 });
    const ancPlan = ancoraDaChamadaArmadura(s.project, tag);
    expect(ancPlan).not.toBeNull();
    const plano = planoDaLinhaDeCorte({ x: -2, y: -2 }, { x: 4, y: -2 }, 10, {
      janela: { uMin: -1, uMax: 8, vMin: -1, vMax: 5 },
      modo: 'elevacao',
    });
    const ancSec = ancoraDaChamadaArmadura(s.project, tag, { planos: [plano], janela: plano.janela });
    expect(ancSec).not.toBeNull();
    const p = { ...s.project, levels: s.project.levels.map((l) => (l.id === 'lv_0' ? { ...l, tags: [tag] } : l)) };
    const out = elementTagOps(p, 'lv_0', defaultPaint('annotation', 100), 100, { selection: [] });
    const rotulo = out.labels.find((l) => l.text === pos.chamada);
    expect(rotulo).toBeDefined();
    expect(rotulo!.papel?.fontMm).toBe(1.6);
    expect(out.strokes.length).toBeGreaterThanOrEqual(3);
  });

  it('afasta chamadas automáticas no mesmo ponto e mantém a manual onde foi arrastada', () => {
    const s = projeto();
    const pos = chamadasDoElemento(s.project, 'c1');
    const tags = [
      chamada('t1', 'c1', pos[0]!.chave, { x: 0.4, y: 0.4 }),
      chamada('t2', 'c1', pos[1]!.chave, { x: 0.4, y: 0.4 }),
      chamada('t3', 'c2', pos[0]!.chave, { x: 5, y: 5 }, { armadura: { chave: pos[0]!.chave, manual: true } }),
    ];
    const p = { ...s.project, levels: s.project.levels.map((l) => (l.id === 'lv_0' ? { ...l, tags } : l)) };
    const out = elementTagOps(p, 'lv_0', defaultPaint('annotation', 100), 100, { selection: [] });
    const l1 = out.labels.find((l) => l.text === pos[0]!.chamada && l.at.x < 3);
    const l2 = out.labels.find((l) => l.text === pos[1]!.chamada);
    const l3 = out.labels.find((l) => l.at.x === 5 && l.at.y === 5);
    expect(l1 && l2).toBeTruthy();
    expect(l1!.at).not.toEqual(l2!.at);
    expect(l3).toBeDefined();
  });

  it('desenha a forma com cotas por trecho e o mesmo tamanho de papel em 1:50 e 1:100', () => {
    const forma: FormaBarra = { codigo: 'estriboRetangular', cotas: [{ rotulo: 'A', mm: 145 }, { rotulo: 'B', mm: 345 }], cotasMm: [145, 345] };
    const a = opsDaFormaDesdobrada({ forma, textoChamada: '16 N2 ø5.0 c/20 C=105', at: { x: 1, y: 1 }, escala: 50, cor: '#000', ehEstribo: true });
    const b = opsDaFormaDesdobrada({ forma, textoChamada: '16 N2 ø5.0 c/20 C=105', at: { x: 1, y: 1 }, escala: 100, cor: '#000', ehEstribo: true });
    const cotasA = a.labels.filter((l) => l.text.startsWith('A=') || l.text.startsWith('B='));
    const cotasB = b.labels.filter((l) => l.text.startsWith('A=') || l.text.startsWith('B='));
    expect(cotasA.map((l) => l.text)).toEqual(['A=14,5', 'B=34,5']);
    expect(cotasB.map((l) => l.text)).toEqual(['A=14,5', 'B=34,5']);
    expect(cotasA[0]!.papel?.fontMm).toBe(cotasB[0]!.papel?.fontMm);
    expect(a.labels.some((l) => l.text === '135°')).toBe(true);
    // Caixa da forma em modelo (m) dobra de 1:50 para 1:100 (mesmo mm de papel).
    const largura = (ops: typeof a): number => {
      const xs = ops.strokes.flatMap((s) => s.pts.map((q) => q.x));
      return Math.max(...xs) - Math.min(...xs);
    };
    expect(largura(b) / largura(a)).toBeCloseTo(2, 6);
    const sem135 = opsDaFormaDesdobrada({ forma: { ...forma, codigo: 'gancho135' }, textoChamada: '2 N1 ø10.0 C=100', at: { x: 1, y: 1 }, escala: 100, cor: '#000', ehEstribo: false });
    expect(sem135.labels.some((l) => l.text === '135°')).toBe(false);
  });
});
