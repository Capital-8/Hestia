import { describe, expect, it } from 'vitest';
import { sobradoNucleo } from './projeto/sobradoNucleo.ts';
import type { Programa, Ret } from './projeto/tipos.ts';

const base: Programa = {
  pavimentos: 2,
  quartos: 2,
  quartosTerreo: 0,
  suites: 1,
  banheiros: 2,
  closet: true,
  lavabo: true,
  lavanderia: true,
  escritorio: false,
  cozinhaIntegrada: true,
  garagem: 1,
  varanda: true,
  larguraMax: 16,
  profundidadeMax: 25,
  comprimentoEscada: 3.4,
};

const programas: Programa[] = [];
for (const [quartos, suites, banheiros] of [[1, 0, 1], [1, 1, 1], [2, 1, 2], [3, 1, 2], [3, 3, 3], [4, 2, 4]] as const) {
  for (const garagem of [0, 1]) {
    programas.push({ ...base, quartos, suites, banheiros, garagem });
    programas.push({ ...base, quartos, suites, banheiros, garagem, larguraMax: 7, profundidadeMax: 14, larguraFixa: true });
  }
}

const area = (rets: readonly Ret[]): number => rets.reduce((s, r) => s + (r.x1 - r.x0) * (r.y1 - r.y0), 0);

describe('sobrados de hall curto', () => {
  it('o superior não deixa vão sem ambiente nem quarto maior que a suíte principal', () => {
    let conferidas = 0;
    const furos: string[] = [];
    const desproporcoes: string[] = [];
    for (const p of programas) {
      let n = 0;
      for (const planta of sobradoNucleo(p)) {
        const superior = planta.pavimentos[1]!.comodos;
        const todos = superior.flatMap((c) => c.rets);
        // Corpo da casa: tudo o que não é varanda saliente (abaixo da fachada da frente).
        const corpo = todos.filter((r) => r.y0 >= -0.01);
        const W = Math.max(...corpo.map((r) => r.x1));
        const D = Math.max(...corpo.map((r) => r.y1));
        const vazio = W * D - area(corpo);
        if (vazio > 0.3) furos.push(`${p.quartos}q${p.suites}s g${p.garagem} ${planta.tipologia} ${W}x${D}: ${vazio.toFixed(2)} m²`);
        const mestre = superior.find((c) => c.chave === 'quarto_1');
        if (mestre && p.suites > 0) {
          for (const c of superior) {
            if (c.uso === 'quarto' && !c.suite && area(c.rets) > area(mestre.rets) * 1.35 + 0.01) desproporcoes.push(`${p.quartos}q${p.suites}s ${W}x${D}: ${c.nome} ${area(c.rets).toFixed(1)} × ${area(mestre.rets).toFixed(1)}`);
          }
        }
        conferidas++;
        if (++n >= 120) break;
      }
    }
    expect(conferidas).toBeGreaterThan(100);
    expect(furos.slice(0, 8), `${furos.length} plantas com vão`).toEqual([]);
    expect(desproporcoes.slice(0, 8), `${desproporcoes.length} desproporções`).toEqual([]);
  });
});
