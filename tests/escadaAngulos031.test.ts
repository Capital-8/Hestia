/**
 * Lances em ângulo qualquer, para os dois lados: nenhum ponto de barra sai do concreto menos o cobrimento (visto em
 * planta), e o patamar em viés não vira uma posição para cada barra.
 */
import { describe, expect, it } from 'vitest';
import type { Vec2 } from '@hestia/geom';
import { pointInRing } from '@hestia/geom';
import { barrasDoElemento, contornoDoPatamar, formaTrechosDaBarra, lancesDaEscada, posicoesDoElemento, stairBaseZ, stairTopZ, vizinhosDaEscada, type Stair } from '@hestia/model';
import { apoios, escadaPelaFerramenta, salvarEReabrir } from './escada/projetos.ts';

const COBRIMENTO = 0.024;
const ambas = { laje: true, viga: true };

describe.each([30, 45, 60, 90, 120])('lances a %i graus', (graus) => {
  it.each([['esquerda', 1], ['direita', -1]] as const)('para a %s', (_lado, sinal) => {
    const a = (sinal * graus * Math.PI) / 180;
    const o = apoios(escadaPelaFerramenta('free', [[0, 0], [3.6, 0], [3.6 + 4 * Math.cos(a), 4 * Math.sin(a)]]), ambas, ambas);
    const { projeto } = salvarEReabrir(o.store.project);
    const stair = projeto.elements[o.stairId] as Stair;
    const z0 = stairBaseZ(projeto, stair);
    const z1 = stairTopZ(projeto, stair);
    const lances = lancesDaEscada(stair, projeto.stairTypes[stair.typeId]!, z0, z1);
    expect(lances).toHaveLength(2);
    const concreto: Vec2[][] = [
      ...lances.map((l) => [l.ponto(0, 0), l.ponto(l.L, 0), l.ponto(l.L, 1), l.ponto(0, 1)]),
      ...stair.components.flatMap((c) => (c.kind === 'landing' ? [contornoDoPatamar(c)] : [])),
      ...vizinhosDaEscada(projeto, stair, z0, z1).apoios.map((v) => v.poly),
      ...Object.values(projeto.elements).flatMap((e) => (e.kind === 'slab' ? [e.boundary] : [])),
    ];
    const dentro = (q: Vec2): boolean => concreto.some((p) => pointInRing(q, p));
    const coberto = (q: Vec2): boolean => Array.from({ length: 12 }, (_, i) => (i * Math.PI) / 6).every((t) => dentro({ x: q.x + COBRIMENTO * Math.cos(t), y: q.y + COBRIMENTO * Math.sin(t) }));
    const fora: string[] = [];
    const barras = barrasDoElemento(projeto, o.stairId);
    expect(barras.length).toBeGreaterThan(0);
    for (const b of barras) {
      let reta = 0;
      for (let i = 1; i < b.pontos.length; i++) {
        const [p, q] = [b.pontos[i - 1]!, b.pontos[i]!];
        reta += Math.hypot(q[0] - p[0], q[1] - p[1], q[2] - p[2]);
        for (let k = 0; k <= 20; k++) {
          const s = { x: p[0] + ((q[0] - p[0]) * k) / 20, y: p[1] + ((q[1] - p[1]) * k) / 20 };
          if (!coberto(s)) fora.push(`${s.x.toFixed(3)},${s.y.toFixed(3)}`);
        }
      }
      expect(reta, 'barra curta demais').toBeGreaterThanOrEqual(0.4);
    }
    expect(fora.slice(0, 6)).toEqual([]);
    for (const b of barras) {
      if (!b.variavel) continue;
      // O número de cada trecho é o comprimento real dele, sem redistribuir a diferença.
      formaTrechosDaBarra(b)!.trechos.forEach((t, i) => expect(Math.abs(b.variavel!.cms[i]! - t.mm / 10)).toBeLessThanOrEqual(0.5));
    }
    const posicoes = posicoesDoElemento(projeto, o.stairId);
    expect(posicoes.length).toBeLessThanOrEqual(10);
    // O total de cada posição variável é a soma das barras, não a média arredondada vezes a quantidade.
    for (const x of posicoes.filter((v) => v.variaveis)) {
      expect(x.variaveis).toHaveLength(x.quantidade);
      expect(x.comprimentoTotalM).toBeCloseTo(x.variaveis!.reduce((s, v) => s + v.comprimentoCm, 0) / 100, 6);
      expect(x.chamada).toContain('C=VAR');
      // Cada barra: a soma dos trechos é o C dela; o trecho que não varia é o mesmo número em todas.
      for (const v of x.variaveis!) expect(v.cms.reduce((t, c) => t + c, 0)).toBe(v.comprimentoCm);
    }
    for (const x of posicoes.filter((v) => v.quantidade === 1)) expect(x.chamada).not.toContain('c/');
  });
});
