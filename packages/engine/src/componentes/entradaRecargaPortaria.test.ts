import { familiaDaBiblioteca, type Familia, type Valor } from '@hestia/model';
import { describe, expect, it } from 'vitest';
import { resolverFamilia } from './resolver.ts';

/*
 * Carregador de carro elétrico, videoporteiro (módulo externo e monitor) e câmera de segurança no motor: resolvem sem
 * erro em todos os tipos, opções e extremos, têm a medida do catálogo e as ligações nos pontos em que o aparelho é ligado.
 */

const IDS = ['fam_carregador_veicular', 'fam_videoporteiro_externo', 'fam_videoporteiro_interno', 'fam_camera_seguranca'];
const familia = (id: string): Familia => familiaDaBiblioteca(id)!;
const resolver = (f: Familia, tipoId: string, valores: Record<string, Valor> = {}) => resolverFamilia(f, { tipoId, valores });
/** Caixa dos corpos em mm, arredondada. */
function caixa(f: Familia, tipoId: string, valores: Record<string, Valor> = {}): { min: number[]; max: number[] } {
  const r = resolver(f, tipoId, valores);
  expect(r.erros, `${f.id}/${tipoId} ${JSON.stringify(valores)}`).toEqual([]);
  expect(r.caixaCorpos).not.toBeNull();
  return { min: r.caixaCorpos!.min.map((v) => v * 1000), max: r.caixaCorpos!.max.map((v) => v * 1000) };
}

describe('recarga, portaria e vigilância', () => {
  it.each(IDS)('%s: resolve sem erro em todos os tipos, opções e extremos', { timeout: 30_000 }, (id) => {
    const f = familia(id);
    for (const t of f.tipos) {
      caixa(f, t.id);
      for (const p of f.parametros) {
        if (p.formula !== undefined) continue;
        if (p.tipo === 'enum') for (const o of p.opcoes ?? []) caixa(f, t.id, { [p.id]: o.valor });
        if (typeof p.min === 'number' && typeof p.max === 'number') for (const v of [p.min, p.max]) caixa(f, t.id, { [p.id]: v });
      }
    }
  });
});

describe('carregador de carro elétrico', () => {
  const f = familia('fam_carregador_veicular');

  it('na parede, encosta em y = 0, com a base em hInst e o cabo acima do piso', () => {
    const c = caixa(f, 'mono7_4');
    expect(c.max[1]).toBeCloseTo(0, 0);
    expect(c.max[2]).toBeCloseTo(1100 + 325, 0);
    expect(c.min[2]).toBeGreaterThan(400);
    expect(caixa(f, 'tri22', { hInst: 850, dVolta: 450, conector: 'pendurado' }).min[2]).toBeGreaterThan(50);
  });

  it('no pedestal, vai do piso ao alto da coluna e a alimentação entra pelo piso', () => {
    const c = caixa(f, 'mono7_4', { montagem: 'pedestal' });
    expect(c.min[2]).toBeCloseTo(0, 0);
    expect(c.max[2]).toBeCloseTo(1350, 0);
    const ids = resolver(f, 'mono7_4', { montagem: 'pedestal' }).ligacoes!.map((l) => l.id);
    expect(ids).toEqual(['eletroduto_piso', 'forca_piso', 'dados_piso', 'saida_veiculo']);
    expect(resolver(f, 'mono7_4').ligacoes!.map((l) => l.id)).toEqual(['eletroduto', 'forca', 'dados', 'saida_veiculo']);
  });
});

describe('videoporteiro', () => {
  it.each([['fam_videoporteiro_externo', 'aco107', 107, 160, 50], ['fam_videoporteiro_interno', 'tela7', 239, 113, 34]] as const)('%s/%s: a caixa é a medida do catálogo', (id, tipo, L, A, P) => {
    const c = caixa(familia(id), tipo);
    expect(Math.abs(c.max[0]! - c.min[0]! - L)).toBeLessThan(1);
    expect(Math.abs(c.max[1]! - c.min[1]! - P)).toBeLessThan(1);
    expect(Math.abs(c.max[2]! - c.min[2]! - A)).toBeLessThan(1);
  });

  it('o monofone cabe em L × A × P; só o cordão pende abaixo da base', () => {
    const c = caixa(familia('fam_videoporteiro_interno'), 'tela4_monofone');
    expect(c.max[0]! - c.min[0]!).toBeCloseTo(205, 0);
    expect(c.min[1]!).toBeGreaterThan(-36);
    expect(c.max[2]!).toBeCloseTo(1480 + 190, 0);
    expect(c.min[2]!).toBeGreaterThan(1480 - 90);
  });
});

describe('câmera de segurança', () => {
  const f = familia('fam_camera_seguranca');

  it('apontada para a frente, a caixa é a medida do catálogo', () => {
    const reta = { pan: 0, tilt: 0 };
    const b = caixa(f, 'bullet70', reta);
    expect(b.max[0]! - b.min[0]!).toBeCloseTo(70, 0);
    expect(b.min[1]!).toBeCloseTo(-163, 0);
    const d = caixa(f, 'dome109', reta);
    expect(d.max[0]! - d.min[0]!).toBeCloseTo(109, 0);
    // De frente, a face plana do globo fica cerca de 1 cm aquém da altura nominal, que é a do globo inteiro.
    expect(d.min[1]!).toBeGreaterThan(-86.5);
    expect(d.min[1]!).toBeLessThan(-73);
  });

  it('pan leva a ponta para os lados e tilt para baixo', () => {
    const centro = caixa(f, 'bullet70', { pan: 0, tilt: 0 });
    expect(caixa(f, 'bullet70', { pan: 60, tilt: 0 }).max[0]!).toBeGreaterThan(centro.max[0]! + 60);
    expect(caixa(f, 'bullet70', { pan: -60, tilt: 0 }).min[0]!).toBeLessThan(centro.min[0]! - 60);
    expect(caixa(f, 'bullet70', { pan: 0, tilt: 60 }).min[2]!).toBeLessThan(centro.min[2]! - 50);
  });

  it('no forro, a base encosta em hInst e as ligações sobem; na parede, saem para trás', () => {
    const teto = resolver(f, 'dome109_teto');
    expect(teto.caixaCorpos!.max[2]).toBeCloseTo(2.7, 4);
    for (const l of teto.ligacoes!) expect(l.direcao[2]).toBeCloseTo(1, 6);
    for (const l of resolver(f, 'bullet70').ligacoes!) expect(l.direcao[1]).toBeCloseTo(1, 6);
  });
});
