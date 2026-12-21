import { describe, expect, it } from 'vitest';
import { BIBLIOTECA_MEP, familiaDaBiblioteca, type Familia } from '@hestia/model';
import { resolverFamilia } from './resolver.ts';

/*
 * Ficha elet-fix-placa-modular no motor (dimensões atualizadas pela ficha elet-fix-placa-aparencia): a placa modular com
 * 2 e 3 módulos resolve em 4×4 (114 × 114 mm), com janela única 70% × 70% em grade 3 × 2 e posições vagas com tampa cega
 * lisa; os cartões Interruptor duplo e Interruptor triplo resolvem em placa 4×2 retrato (76 × 114 mm) com 2/3 teclas
 * independentes e retornos próprios por tecla, na altura de interruptor (1,10–1,214 m).
 */

const familia = (id: string): Familia => {
  const f = familiaDaBiblioteca(id);
  if (!f) throw new Error(`família ausente: ${id}`);
  return f;
};

describe('placa modular 2 e 3 módulos no motor (ficha elet-fix-placa-modular)', () => {
  for (const [tipoId, modulos, n] of [
    ['m2', 'tecla,tecla2', 2],
    ['m3', 'tecla,tecla2,tecla3', 3],
  ] as const) {
    it(`${tipoId}: caixa 114 × 114 mm, altura 0,30–0,414 m e módulos na fileira superior da janela 3 × 2`, () => {
      const f = familia('fam_placa_modular');
      const r = resolverFamilia(f, { tipoId, valores: { modulos, nModulos: n } });
      expect(r.erros).toEqual([]);
      const b = r.caixaCorpos!;
      const L = (b.max[0] - b.min[0]) * 1000;
      const A = (b.max[2] - b.min[2]) * 1000;
      // Ficha elet-fix-placa-aparencia: placa 4×4 = 114 × 114 mm; janela 70% × 70% (79,8 mm) em grade 3 × 2.
      expect(Math.abs(L - 114) / 114).toBeLessThanOrEqual(0.05);
      expect(Math.abs(A - 114) / 114).toBeLessThanOrEqual(0.05);
      expect(b.min[2] * 1000).toBeCloseTo(300, 3);
      expect(b.max[2] * 1000).toBeCloseTo(414, 3);
      expect(b.max[1] * 1000).toBeLessThanOrEqual(50 + 1e-3);
      const faces = (r.corpos ?? []).filter((c) => /^cfg_[a-z0-9]+_face_clara$/.test(c.id));
      expect(faces).toHaveLength(n);
      const xs = faces.map((c) => c.origem[0] * 1000);
      for (const x of xs) {
        expect(x).toBeGreaterThanOrEqual(17.1);
        expect(x).toBeLessThanOrEqual(114 - 17.1);
      }
      expect(new Set(xs.map((x) => Math.round(x * 10) / 10)).size).toBe(n);
      if (n === 2) expect(xs.map((x) => Math.round(x * 10) / 10)).toEqual([30.4, 57]);
      if (n === 3) expect(xs.map((x) => Math.round(x * 10) / 10)).toEqual([30.4, 57, 83.6]);
      for (const c of faces) expect(c.origem[2] * 1000).toBeCloseTo(376.95, 3);
    });
  }

  it('placa 4×4 mantém a armação/caixa 4×4 e os módulos não saem do espelho', () => {
    const f = familia('fam_placa_modular');
    const r = resolverFamilia(f, { tipoId: 'm3', valores: { modulos: 'tecla,tecla2,tecla3', nModulos: 3 } });
    expect(r.erros).toEqual([]);
    const ids = new Set((r.corpos ?? []).map((c) => c.id));
    expect(ids.has('caixaFundo4x4')).toBe(true);
    expect(ids.has('caixaFundo4x2')).toBe(false);
    for (const id of ['cfg_tecla_tecla1_clara', 'cfg_tecla2_tecla1_clara', 'cfg_tecla2_tecla2_clara', 'cfg_tecla3_tecla1_clara', 'cfg_tecla3_tecla2_clara', 'cfg_tecla3_tecla3_clara']) {
      expect(ids.has(id), id).toBe(true);
    }
  });
});

describe('Interruptor duplo e Interruptor triplo no motor (ficha elet-fix-placa-modular)', () => {
  for (const [id, quantidade] of [['fam_interruptor_duplo', 2], ['fam_interruptor_triplo', 3]] as const) {
    it(`${id}: placa 4×2 76 × 114 × 50, z 1,10–1,214 m, ${quantidade} teclas visíveis e um retorno próprio por tecla`, () => {
      const f = familia(id);
      const r = resolverFamilia(f, { tipoId: f.tipoPadrao, valores: { tensao: 127, led: false } });
      expect(r.erros).toEqual([]);
      const b = r.caixaCorpos!;
      // Ficha elet-fix-placa-aparencia: placa 4×2 retrato 76 × 114 mm.
      expect((b.max[0] - b.min[0]) * 1000).toBeCloseTo(76, 0);
      expect((b.max[2] - b.min[2]) * 1000).toBeCloseTo(114, 0);
      expect(b.min[2] * 1000).toBeCloseTo(1100, 3);
      expect(b.max[2] * 1000).toBeCloseTo(1214, 3);
      expect(b.max[1] * 1000).toBeLessThanOrEqual(50 + 1e-3);
      const teclas = (r.corpos ?? []).filter((c) => /^interruptor_tecla\d+_clara$/.test(c.id));
      expect(teclas).toHaveLength(quantidade);
      const zs = teclas.map((c) => c.origem[2] * 1000);
      expect(new Set(zs.map((z) => Math.round(z * 10) / 10)).size).toBe(quantidade);
      for (const c of teclas) expect(c.origem[0] * 1000).toBeCloseTo(38, 3);
      const retornos = (r.ligacoes ?? []).filter((l) => l.id.startsWith('retorno_tecla'));
      expect(retornos.map((l) => l.id)).toEqual(Array.from({ length: quantidade }, (_, i) => `retorno_tecla${i + 1}`));
      const posicoes = retornos.map((l) => l.posicao);
      for (const l of retornos) {
        expect(l.dominio).toBe('eletrica_forca');
        expect(l.fluxo).toBe('saida');
        expect(l.posicao[1] * 1000).toBeCloseTo(50, 3);
        expect(l.direcao).toEqual([0, 1, 0]);
      }
      for (let i = 0; i < posicoes.length; i++) {
        for (let j = i + 1; j < posicoes.length; j++) {
          const a = posicoes[i]!;
          const c = posicoes[j]!;
          expect(Math.hypot(a[0] - c[0], a[1] - c[1], a[2] - c[2]) * 1000).toBeGreaterThan(5);
        }
      }
      const vermelho = resolverFamilia(f, { tipoId: f.tipoPadrao, valores: { tensao: 220, led: true } });
      expect(vermelho.erros).toEqual([]);
      const vermelhas = (vermelho.corpos ?? []).filter((c) => /^interruptor_tecla\d+_vermelha$/.test(c.id));
      expect(vermelhas).toHaveLength(quantidade);
      expect((vermelho.corpos ?? []).some((c) => /^interruptor_tecla\d+_clara$/.test(c.id))).toBe(false);
      expect((vermelho.corpos ?? []).some((c) => c.id === 'interruptor_led')).toBe(true);
    });
  }

  it('CPU: resolver as placas e os cartões novos em série fica dentro do teto folgado', () => {
    const casos: Array<[string, string, Record<string, string | number>]> = [
      ['fam_placa_modular', 'm2', { modulos: 'tecla,tecla2', nModulos: 2 }],
      ['fam_placa_modular', 'm3', { modulos: 'tecla,tecla2,tecla3', nModulos: 3 }],
      ['fam_placa_modular', 'm6', { modulos: 'tomada10,tomada20,tecla2,tecla3,tv,telefone', nModulos: 6 }],
      ['fam_interruptor_duplo', 'padrao', { tensao: 127 }],
      ['fam_interruptor_triplo', 'padrao', { tensao: 127 }],
    ];
    const t0 = performance.now();
    for (let rodada = 0; rodada < 40; rodada++) {
      for (const [id, tipoId, valores] of casos) {
        const r = resolverFamilia(familia(id), { tipoId, valores });
        expect(r.erros, `${id}/${tipoId}`).toEqual([]);
      }
    }
    const ms = performance.now() - t0;
    // units-ok: medida de diagnóstico do teste de CPU (ms)
    console.log(`[cpu] placa modular e interruptores novos: 200 resoluções em ${ms.toFixed(1)} ms`);
    expect(ms).toBeLessThan(3000);
  });

  it('as famílias novas estão na BIBLIOTECA_MEP e as atuais continuam com os mesmos ids', () => {
    const ids = new Set(BIBLIOTECA_MEP.map((f) => f.id));
    for (const id of ['fam_interruptor_duplo', 'fam_interruptor_triplo', 'fam_placa_modular', 'fam_interruptor_simples']) expect(ids.has(id), id).toBe(true);
  });
});
