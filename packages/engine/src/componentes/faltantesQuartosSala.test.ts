import { FALTANTES_QUARTOS_SALA, familiaDaBiblioteca, validarFamilia, type Familia, type Parametro, type Valor } from '@hestia/model';
import { describe, expect, it } from 'vitest';
import { caixaEnvolvente } from './medidas.ts';
import type { PecaResolvida } from './pecas.ts';
import { resolverFamilia } from './resolver.ts';

/*
 * Cadeira de escritório, berço, penteadeira, tapete, quadro, rede e persiana rolô: cada uma resolve limpa em todos os tipos e nos
 * mínimos, máximos e opções de cada parâmetro, sem peças atravessadas nem abaixo do piso, e com a caixa nominal do produto.
 */

const resolver = (f: Familia, tipoId: string | undefined, valores: Record<string, Valor> = {}): ReturnType<typeof resolverFamilia> =>
  resolverFamilia(f, { tipoId, valores, biblioteca: familiaDaBiblioteca });

function atravessada(pecas: readonly PecaResolvida[]): string {
  const ps = pecas.filter((p) => !p.vazio);
  for (let i = 0; i < ps.length; i++) for (let j = i + 1; j < ps.length; j++) {
    const a = ps[i]!;
    const b = ps[j]!;
    if ([0, 1, 2].every((k) => Math.min(a.origem[k]! + a.extensao[k]!, b.origem[k]! + b.extensao[k]!) - Math.max(a.origem[k]!, b.origem[k]!) > 1e-9)) return `${a.id}#${a.indice} x ${b.id}#${b.indice}`;
  }
  return '';
}

function extremos(p: Parametro): Valor[] {
  if (p.formula !== undefined) return [];
  if (p.tipo === 'enum' || p.tipo === 'chapa') return (p.opcoes ?? []).map((o) => o.valor);
  if (p.tipo === 'booleano') return [true, false];
  return p.min !== undefined && p.max !== undefined ? [p.min, p.max] : [];
}

function conferir(f: Familia, tipoId: string, valores: Record<string, Valor>): void {
  const r = resolver(f, tipoId, valores);
  const onde = `${f.id} ${tipoId} ${JSON.stringify(valores)}`;
  expect(r.erros, onde).toEqual([]);
  expect(r.pecas.length, onde).toBeGreaterThan(0);
  expect(Math.min(...r.pecas.flatMap((p) => [...p.extensao])), `${onde}: peça sem tamanho`).toBeGreaterThan(0);
  expect(Math.min(...r.pecas.map((p) => p.origem[2])), `${onde}: abaixo do piso`).toBeGreaterThanOrEqual(-1e-6);
  expect(atravessada(r.pecas), onde).toBe('');
}

describe('peças de quarto, sala e escritório', () => {
  for (const f of FALTANTES_QUARTOS_SALA) {
    it(`${f.id}: valida e resolve limpa em cada tipo`, () => {
      expect(validarFamilia(f)).toEqual([]);
      for (const t of f.tipos) conferir(f, t.id, {});
    });
    it(`${f.id}: mínimos, máximos e opções`, () => {
      for (const p of f.parametros) for (const v of extremos(p)) conferir(f, f.tipoPadrao!, { [p.id]: v });
    }, 30_000);
  }
});

/** [id, tipo, mínimo, máximo] da caixa das peças em mm. Quadro e persiana ficam na frente da parede, que está em y = 0. */
const CAIXAS: ReadonlyArray<readonly [string, string, [number, number, number], [number, number, number]]> = [
  ['fam_cadeira_escritorio', 'operacional', [0, 0, 0], [610, 620, 1110]],
  ['fam_cadeira_escritorio', 'secretaria', [0, 0, 0], [560, 560, 860]],
  ['fam_berco', 'nacional', [0, 0, 0], [1360, 660, 900]],
  ['fam_berco', 'mini', [0, 0, 0], [940, 440, 880]],
  ['fam_penteadeira', 'redondo', [0, 0, 0], [1100, 450, 1350]],
  ['fam_penteadeira', 'camarim', [0, 0, 0], [1100, 450, 1700]],
  ['fam_tapete', 't200x250', [0, 0, 0], [2500, 2000, 12]],
  ['fam_tapete', 'redondo200', [0, 0, 0], [2000, 2000, 17]],
  ['fam_quadro', 'q50x70', [0, -34, 1250], [500, 0, 1950]],
  ['fam_rede', 'suporte', [0, 0, 0], [3830, 1100, 1780]],
];

describe('peças de quarto, sala e escritório: caixa nominal', () => {
  it.each(CAIXAS)('%s (%s)', (id, tipo, min, max) => {
    const c = caixaEnvolvente(resolver(familiaDaBiblioteca(id)!, tipo).pecas)!;
    for (const k of [0, 1, 2] as const) {
      expect(c.min[k] * 1000).toBeCloseTo(min[k], 0);
      expect(c.max[k] * 1000).toBeCloseTo(max[k], 0);
    }
  });
});

describe('berço: medidas de segurança nas peças resolvidas', () => {
  const berco = familiaDaBiblioteca('fam_berco')!;
  const casos: Array<Record<string, Valor>> = [];
  for (const L of [940, 1133, 1360, 1450]) for (const P of [440, 587, 660, 760]) for (const grade of ['vareta', 'ripa']) casos.push({ L, P, grade, cabeceira: 'grade' });

  it('vão entre as varetas de 45 a 60 mm em qualquer comprimento e largura', () => {
    for (const valores of casos) {
      const ps = resolver(berco, 'nacional', valores).pecas;
      for (const [id, eixo] of [['F', 0], ['T', 0], ['C', 1], ['P', 1]] as const) {
        const fila = ps.filter((p) => p.id === `${String(valores.grade)}${id}`).map((p) => [p.origem[eixo], p.origem[eixo] + p.extensao[eixo]] as const).sort((a, b) => a[0] - b[0]);
        expect(fila.length, `${id} ${JSON.stringify(valores)}`).toBeGreaterThan(2);
        for (let i = 1; i < fila.length; i++) {
          const vao = (fila[i]![0] - fila[i - 1]![1]) * 1000;
          expect(vao, `${id} ${JSON.stringify(valores)}`).toBeGreaterThanOrEqual(45);
          expect(vao, `${id} ${JSON.stringify(valores)}`).toBeLessThanOrEqual(60);
        }
      }
    }
  });

  it('do alto do colchão ao topo da grade: 480 mm no estrado baixo e 180 mm no alto', () => {
    for (const [estrado, minimo] of [['baixo', 480], ['alto', 180]] as const) for (const A of [870, 900, 1000]) {
      const r = resolver(berco, 'nacional', { estrado, A, hCol: 120 });
      const c = r.pecas.find((p) => p.id === 'colchao')!;
      expect(A - (c.origem[2] + c.extensao[2]) * 1000, `${estrado} ${A}`).toBeGreaterThanOrEqual(minimo);
    }
  });
});
