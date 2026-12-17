import { describe, expect, it } from 'vitest';
import { familiaDaBiblioteca, type Familia } from '@hestia/model';
import { classificarEixos, resolverDesvio, TIPOS_TUBULACAO, type EntradaDesvio } from './index.ts';

/* Ficha F6b: nó de desvio entre eixos paralelos e classificação de eixos. */

const tipo = (id: string) => TIPOS_TUBULACAO.find((t) => t.id === id)!;
const fams = (id: string): Record<string, Familia> => {
  const r: Record<string, Familia> = {};
  for (const f of Object.values(tipo(id).regras)) {
    const fam = f !== '' ? familiaDaBiblioteca(f) : undefined;
    if (fam) r[f] = fam;
  }
  return r;
};
const entrada = (id: string, dn: number, a: [number, number, number], b: [number, number, number]): EntradaDesvio => ({ tipo: tipo(id), dn, a: { xyz: a, saida: [1, 0, 0] }, b: { xyz: b, saida: [-1, 0, 0] }, minimoTubo: 0.05, familias: fams(id) });

describe('classificarEixos', () => {
  it('colineares', () => expect(classificarEixos({ a: [0, 0, 0], b: [1, 0, 0] }, { a: [2, 0, 0], b: [3, 0, 0] })).toBe('colineares'));
  it('paralelos deslocados', () => expect(classificarEixos({ a: [0, 0, 0], b: [1, 0, 0] }, { a: [2, 0.4, 0], b: [3, 0.4, 0] })).toBe('paralelos_deslocados'));
  it('concorrentes: o eixo de um toca o do outro', () => expect(classificarEixos({ a: [0, 0, 0], b: [2, 0, 0] }, { a: [1, 0, 0], b: [1, 1, 0] })).toBe('concorrentes'));
  it('cruzados sem tocar: cotas diferentes no mesmo cruzamento em planta', () => expect(classificarEixos({ a: [0, 0, 0], b: [2, 0, 0] }, { a: [1, -1, 0.3], b: [1, 1, 0.3] })).toBe('cruzados_sem_tocar'));
  it('cruzados sem tocar: o prolongamento se cruzaria fora dos segmentos', () => expect(classificarEixos({ a: [0, 0, 0], b: [1, 0, 0] }, { a: [3, -1, 0], b: [3, 1, 0] })).toBe('cruzados_sem_tocar'));
});

describe('resolverDesvio', () => {
  it('esgoto (tem curva45): duas curvas de 45° quando o desvio cabe', () => {
    const r = resolverDesvio(entrada('pvc_esgoto', 100, [0, 0, 0.5], [2, 0.5, 0.5]));
    expect(r.status).toBe('ok');
    expect(r.status === 'ok' && r.modo).toBe('duas_curvas_45');
  });
  it('eletroduto rígido (agora com curva45): duas curvas de 45° (desvio em Z de 45°)', () => {
    const r = resolverDesvio(entrada('eletroduto_pvc_rigido', 20, [0, 0, 0.5], [2, 0.5, 0.5]));
    expect(r.status === 'ok' && r.modo).toBe('duas_curvas_45');
    if (r.status === 'ok') {
      expect(r.pontos[0][1]).toBeCloseTo(0, 9);
      expect(r.pontos[1][1]).toBeCloseTo(0.5, 9);
      expect(r.pontos[1][0] - r.pontos[0][0]).toBeCloseTo(0.5, 9);
    }
  });
  it('o desvio de 45° anda na mesma medida longitudinal e lateral', () => {
    const r = resolverDesvio(entrada('pvc_esgoto', 100, [0, 0, 0.5], [2, 0.5, 0.5]));
    if (r.status === 'ok') {
      expect(r.pontos[1][0] - r.pontos[0][0]).toBeCloseTo(0.5, 9);
      expect(r.pontos[1][1] - r.pontos[0][1]).toBeCloseTo(0.5, 9);
      expect(r.deslocamento).toBeCloseTo(0.5, 9);
    } else throw new Error('esperava ok');
  });
  it('deslocamento pequeno demais bloqueia com o mínimo viável e a sugestão', () => {
    const r = resolverDesvio(entrada('pvc_esgoto', 100, [0, 0, 0.5], [2, 0.02, 0.5]));
    expect(r.status).toBe('bloqueado');
    if (r.status === 'bloqueado') {
      expect(r.motivo).toMatch(/pequeno demais/);
      expect(r.minimo).toBeGreaterThan(0.02);
      expect(r.sugestao).toMatch(new RegExp(`${Math.ceil(r.minimo * 1000 - 1e-6)} mm`));
    }
  });
  it('o mínimo sugerido de fato resolve', () => {
    const ruim = resolverDesvio(entrada('pvc_esgoto', 100, [0, 0, 0.5], [2, 0.02, 0.5]));
    const min = ruim.status === 'bloqueado' ? ruim.minimo : 1;
    expect(resolverDesvio(entrada('pvc_esgoto', 100, [0, 0, 0.5], [2, min + 0.001, 0.5])).status).toBe('ok');
  });
  it('pontas muito próximas ao longo do eixo bloqueiam pedindo mais distância', () => {
    const r = resolverDesvio(entrada('pvc_esgoto', 100, [0, 0, 0.5], [0.05, 0.5, 0.5]));
    expect(r.status).toBe('bloqueado');
    expect(r.status === 'bloqueado' && r.motivo).toMatch(/curta demais/);
  });
  it('no mesmo eixo não há desvio (a luva ou o tubo direto resolve)', () => {
    expect(resolverDesvio(entrada('pvc_esgoto', 100, [0, 0, 0.5], [2, 0, 0.5])).status).toBe('nenhum');
  });
  it('pontas que não se encaram não geram desvio', () => {
    const e = entrada('pvc_esgoto', 100, [0, 0, 0.5], [2, 0.5, 0.5]);
    expect(resolverDesvio({ ...e, b: { xyz: [2, 0.5, 0.5], saida: [1, 0, 0] } }).status).toBe('nenhum');
    expect(resolverDesvio({ ...e, b: { xyz: [2, 0.5, 0.5], saida: [0, 1, 0] } }).status).toBe('nenhum');
  });
  it('tipo sem curva bloqueia com motivo', () => {
    const e = entrada('eletroduto_corrugado', 20, [0, 0, 0.5], [2, 0.5, 0.5]);
    const r = resolverDesvio(e);
    expect(r.status === 'bloqueado' && r.motivo).toMatch(/não tem curva/);
  });
  it('funciona na vertical (prumada deslocada)', () => {
    const e = entrada('pvc_esgoto', 100, [0, 0, 0], [0, 0, 0]);
    const r = resolverDesvio({ ...e, a: { xyz: [0, 0, 0], saida: [0, 0, 1] }, b: { xyz: [0.5, 0, 2], saida: [0, 0, -1] } });
    expect(r.status).toBe('ok');
  });
});
