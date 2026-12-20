import { describe, expect, it } from 'vitest';
import type { DesenhoSimbolo } from '@hestia/model';
import { historicoAplicar, historicoDesfazer, historicoInicial, historicoRefazer } from './editorSimboloHistorico.ts';

const d = (ate: number): DesenhoSimbolo => ({
  id: 'd', nome: 'D', vistas: ['planta'], plano: 'xy',
  primitivos: [{ tipo: 'linha', de: [0, 0], ate: [ate, 0] }],
});

describe('histórico local do editor de símbolos', () => {
  it('desfaz e refaz os passos até o ponto inicial e o final', () => {
    let h = historicoInicial(d(1));
    h = historicoAplicar(h, d(2));
    h = historicoAplicar(h, d(3));
    expect(h.lista).toHaveLength(3);
    expect(h.indice).toBe(2);
    expect(historicoRefazer(h)).toBeNull();
    const d1 = historicoDesfazer(h)!;
    expect(d1.alvo.primitivos[0]).toMatchObject({ ate: [2, 0] });
    const d2 = historicoDesfazer(d1.estado)!;
    expect(d2.alvo.primitivos[0]).toMatchObject({ ate: [1, 0] });
    expect(historicoDesfazer(d2.estado)).toBeNull();
    const r1 = historicoRefazer(d2.estado)!;
    expect(r1.alvo.primitivos[0]).toMatchObject({ ate: [2, 0] });
  });

  it('aplicar depois de desfazer descarta o ramo refeito e igual não cria passo', () => {
    let h = historicoInicial(d(1));
    h = historicoAplicar(h, d(2));
    expect(historicoAplicar(h, d(2))).toBe(h);
    h = historicoAplicar(h, d(3));
    h = historicoDesfazer(h)!.estado;
    h = historicoAplicar(h, d(4));
    expect(h.lista.map((x) => (x.primitivos[0] as { ate: [number, number] }).ate[0])).toEqual([1, 2, 4]);
    expect(h.indice).toBe(2);
  });

  it('respeita o teto de passos descartando os mais antigos', () => {
    let h = historicoInicial(d(0), 3);
    for (let i = 1; i <= 5; i++) h = historicoAplicar(h, d(i), 3);
    expect(h.lista).toHaveLength(3);
    expect(h.lista.map((x) => (x.primitivos[0] as { ate: [number, number] }).ate[0])).toEqual([3, 4, 5]);
    expect(h.indice).toBe(2);
  });
});
