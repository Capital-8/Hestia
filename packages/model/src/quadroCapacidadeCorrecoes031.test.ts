import { describe, expect, it } from 'vitest';
import {
  FAMILIA_QUADRO_ELETRICO,
  ID_QUADRO_ELETRICO,
  ProjectStore,
  calcularEquilibrioFases,
  capacidadeFisicaDoQuadro,
  createEmptyProject,
  dimensoesMontagemDoQuadro,
  familiaDaBiblioteca,
  gerarAutoMontagem,
  problemasDoInteriorQuadro,
  validarMontagemQuadro,
  type CircuitoEletrico,
  type Component,
  type Project,
} from './index.ts';

/*
 * CPU/regressão da ficha elet-fix-quadro-capacidade: o tamanho escolhido no seletor (módulos DIN) leva junto a caixa,
 * os trilhos e a capacidade (nº de trilhos × posições por trilho); a auto-montagem equilibra R/S/T e informa exatamente
 * quantos módulos faltam. Valores literais da tabela de referência.
 */

const TABELA: ReadonlyArray<readonly [number, number, number, number, number, number]> = [
  // n, L, A, P, trilhos, posições por trilho
  [4, 136, 221, 95, 1, 4],
  [8, 200, 250, 95, 1, 8],
  [12, 275, 210, 95, 1, 12],
  [18, 380, 210, 95, 1, 18],
  [24, 330, 360, 95, 2, 12],
  [36, 330, 460, 95, 3, 12],
  [54, 380, 460, 95, 3, 18],
  [72, 380, 610, 95, 4, 18],
  [96, 490, 610, 95, 4, 24],
];

function quadroInserido(): ProjectStore {
  const p = createEmptyProject('quadro-correcoes');
  const familia = structuredClone(familiaDaBiblioteca(ID_QUADRO_ELETRICO) ?? FAMILIA_QUADRO_ELETRICO);
  p.componentFamilies = { [familia.id]: familia };
  const store = new ProjectStore(p);
  store.exec({
    type: 'addComponent',
    component: {
      id: 'qd', kind: 'component', familyId: ID_QUADRO_ELETRICO, typeId: null, levelId: 'lv_0',
      x: 2, y: 2, z: 0, rotation: 0, mirrored: false, mark: 'QD1',
    },
  });
  return store;
}

function aplicarTamanho(store: ProjectStore, n: number, L: number, A: number, P: number): void {
  store.exec({ type: 'updateComponent', id: 'qd', patch: { values: { modulosDIN: n, montagem: 'embutir', L, A, P, posicoes: n } } });
}

const circ = (id: string, nome: string, tipo: CircuitoEletrico['tipo'], tensao: number, va: number): CircuitoEletrico => ({
  id, nome, tipo, quadroId: 'qd', tensao, cor: '#1c7ed6', pontos: [{ componenteId: `p_${id}`, potenciaVA: va }],
});

const DEZ_CIRCUITOS: Record<string, CircuitoEletrico> = {
  c1: circ('c1', 'Iluminação sala', 'iluminacao', 127, 600),
  c2: circ('c2', 'Iluminação quartos', 'iluminacao', 127, 500),
  c3: circ('c3', 'Iluminação externa', 'iluminacao', 127, 400),
  c4: circ('c4', 'Tomadas sala', 'tomadas_uso_geral', 127, 1500),
  c5: circ('c5', 'Tomadas quartos', 'tomadas_uso_geral', 127, 1500),
  c6: circ('c6', 'Tomadas cozinha', 'tomadas_uso_geral', 127, 2000),
  c7: circ('c7', 'Chuveiro banho', 'tomadas_uso_especifico', 220, 5500),
  c8: circ('c8', 'Ar condicionado', 'tomadas_uso_especifico', 220, 2200),
  c9: circ('c9', 'Alarme', 'alarme', 127, 100),
  c10: circ('c10', 'Bomba trifásica', 'tomadas_uso_especifico', 380, 4000),
};

function quadroComCircuitos(store: ProjectStore): Project {
  for (const c of Object.values(DEZ_CIRCUITOS)) store.exec({ type: 'addCircuitoEletrico', circuito: structuredClone(c) });
  return store.project;
}

describe('quadro: tamanho escolhido acompanha caixa, trilhos e capacidade (0.3.1)', () => {
  it('cada tamanho do seletor atualiza L/A/P, nº de trilhos × posições por trilho e a capacidade física efetiva', () => {
    const store = quadroInserido();
    const c0 = store.project.elements.qd as Component;
    expect(c0.trilhosQuadro).toHaveLength(1);
    expect(c0.trilhosQuadro![0]!.comprimentoModulos).toBe(12);

    for (const [n, L, A, P, trilhos, porTrilho] of TABELA) {
      aplicarTamanho(store, n, L, A, P);
      const c = store.project.elements.qd as Component;
      expect(c.values, `${n} valores`).toMatchObject({ modulosDIN: n, L, A, P, posicoes: n });
      expect(c.trilhosQuadro, `${n} trilhos`).toHaveLength(trilhos);
      for (const t of c.trilhosQuadro!) {
        expect(t.comprimentoModulos, `${n} comprimento`).toBe(porTrilho);
        expect(t.recuoEsquerdo, `${n} recuo esq.`).toBeCloseTo((L - porTrilho * 18) / 2, 6);
        expect(t.recuoDireito, `${n} recuo dir.`).toBeCloseTo((L - porTrilho * 18) / 2, 6);
      }
      const d = dimensoesMontagemDoQuadro(store.project, c);
      expect(d, `${n} dimensões`).toMatchObject({ L, A, P, modulosDIN: n, trilhos, posicoesPorTrilho: porTrilho });
      expect(capacidadeFisicaDoQuadro(d), `${n} capacidade`).toBe(n);
      expect(problemasDoInteriorQuadro(store.project, c), `${n} interior`).toEqual([]);
      const erros = validarMontagemQuadro(store.project, c).filter((x) => x.severidade === 'erro');
      expect(erros, `${n} sem erros`).toEqual([]);
    }
  });

  it('voltar de 24 para 12 recolhe caixa e trilhos juntos, sem sobrar trilho da caixa antiga', () => {
    const store = quadroInserido();
    aplicarTamanho(store, 24, 330, 360, 95);
    aplicarTamanho(store, 12, 275, 210, 95);
    const c = store.project.elements.qd as Component;
    expect(c.trilhosQuadro).toHaveLength(1);
    expect(c.trilhosQuadro![0]!.comprimentoModulos).toBe(12);
    expect(capacidadeFisicaDoQuadro(dimensoesMontagemDoQuadro(store.project, c))).toBe(12);
    expect(problemasDoInteriorQuadro(store.project, c)).toEqual([]);
  });

  it('CPU: 18 tamanhos × 2 voltas em 100 quadros ficam abaixo de teto folgado e não alteram os demais quadros', () => {
    const p = createEmptyProject('quadro-correcoes-cpu');
    const familia = structuredClone(familiaDaBiblioteca(ID_QUADRO_ELETRICO) ?? FAMILIA_QUADRO_ELETRICO);
    p.componentFamilies = { [familia.id]: familia };
    for (let i = 0; i < 100; i++) {
      p.elements[`q${i}`] = {
        id: `q${i}`, kind: 'component', familyId: ID_QUADRO_ELETRICO, typeId: 'dn20', levelId: 'lv_0', order: i + 1,
        x: i, y: 0, z: 0, rotation: 0, mirrored: false, mark: `q${i}`, values: { modulosDIN: 12, montagem: 'embutir', L: 275, A: 210, P: 95, posicoes: 12 },
      };
    }
    const store = new ProjectStore(p);
    const refs = Object.fromEntries(Object.keys(store.project.elements).map((id) => [id, store.project.elements[id]!]));
    const t0 = performance.now();
    for (let volta = 0; volta < 2; volta++) {
      for (const [n, L, A, P] of TABELA) {
        store.exec({ type: 'updateComponent', id: 'q0', patch: { values: { modulosDIN: n, montagem: 'embutir', L, A, P, posicoes: n } } });
        const c = store.project.elements.q0 as Component;
        expect(capacidadeFisicaDoQuadro(dimensoesMontagemDoQuadro(store.project, c))).toBe(n);
      }
    }
    const ms = performance.now() - t0;
    for (let i = 1; i < 100; i++) expect(store.project.elements[`q${i}`], `q${i}`).toBe(refs[`q${i}`]);
    expect(ms).toBeLessThan(2000);
    // units-ok: medida de diagnóstico do teste de CPU (ms)
    console.log(`[CPU] quadro 18 mudanças de tamanho ×2: ${ms.toFixed(1)} ms`);
  });
});

describe('quadro: auto-montagem equilibra fases e informa exatamente os módulos que faltam', () => {
  // O grupo C8+C10 mistura 220 V e 380 V: antes era DR2P e passou a DR4P (+2 posições), então cabem menos
  // módulos nos mesmos trilhos; os valores abaixo são os da nova ocupação (2 DRs de 4 polos + 4 disjuntores = 8 módulos).
  it('24 DIN com 10 circuitos coloca a montagem em 2 trilhos de 12, distribui R/S/T e faltam 6 módulos', () => {
    const store = quadroInserido();
    aplicarTamanho(store, 24, 330, 360, 95);
    const p = quadroComCircuitos(store);
    const r = gerarAutoMontagem(p, 'qd');
    expect(r.resumo.disjuntores).toBe(10);
    expect(r.modulos.filter((m) => ['1P', '2P', '3P'].includes(m.tipo))).toHaveLength(4);
    expect(new Set(r.modulos.map((m) => m.trilho).filter((x) => x !== undefined))).toEqual(new Set([1, 2]));
    const eq = calcularEquilibrioFases(p, r.modulos);
    expect(eq.porFase.R).toBeGreaterThan(0);
    expect(eq.porFase.S).toBeGreaterThan(0);
    expect(eq.porFase.T).toBeGreaterThan(0);
    // Com o DR de C8+C10 em 4 polos só cabem 4 disjuntores; o equilíbrio entre as fases fica o do LPT sobre eles
    // (R = 5500 + 4000/3, S = 4000/3 + 2200, T = 4000/3 + 100 -> desequilíbrio de 79,024%).
    expect(eq.desequilibrioPct).toBeCloseTo(79.024, 3);
    expect(r.resumo.faseR).toBeGreaterThan(0);
    expect(r.resumo.faseS).toBeGreaterThan(0);
    expect(r.resumo.faseT).toBeGreaterThan(0);
    expect(r.avisos).toContain('Faltam 6 módulos (6 posições DIN) para caber tudo no quadro de 24 posições.');
    expect(r.avisos.some((a) => a.includes('Tomadas sala'))).toBe(true);
    expect(r.avisos.some((a) => a.includes('12 posições'))).toBe(false);
    expect(validarMontagemQuadro(p, { ...(p.elements.qd as Component), modulos: r.modulos }).some((x) => x.codigo === 'quadro-trilho-fora-caixa')).toBe(false);
  });

  it('12 DIN com os mesmos 10 circuitos informa o número exato: faltam 11 módulos (18 posições DIN)', () => {
    const store = quadroInserido();
    aplicarTamanho(store, 12, 275, 210, 95);
    const p = quadroComCircuitos(store);
    const r = gerarAutoMontagem(p, 'qd');
    // Só o geral (3P), o DPS (2P) e o primeiro DR (4P) cabem nas 12 posições; o segundo DR (4P) não cabe e leva os
    // disjuntores junto (4P + 14P = 18 posições faltando).
    expect(r.modulos.filter((m) => ['1P', '2P', '3P'].includes(m.tipo))).toHaveLength(0);
    expect(r.avisos).toContain('Faltam 11 módulos (18 posições DIN) para caber tudo no quadro de 12 posições.');
    expect(r.avisos.filter((a) => a.startsWith('O módulo "'))).toHaveLength(11);
    expect(r.avisos.some((a) => a.includes('Tomadas sala'))).toBe(true);
  });
});
