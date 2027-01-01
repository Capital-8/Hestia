import { familiaDaBiblioteca, validarFamilia, type Familia, type Valor } from '@hestia/model';
import { describe, expect, it } from 'vitest';
import { malhaDosCorpos } from './corposMalha.ts';
import { resolverFamilia } from './resolver.ts';

/*
 * Aquecimento solar de água (coletor e boiler): a caixa dos corpos confere com as medidas de catálogo, as ligações ficam na ponta
 * dos tubos e todos os extremos dos parâmetros resolvem com malha.
 */

const COLETOR = familiaDaBiblioteca('fam_coletor_solar')!;
const BOILER = familiaDaBiblioteca('fam_boiler_solar')!;

/** Resolve a família e devolve a caixa (mm), os triângulos e as ligações (mm). */
function resolvida(f: Familia, tipoId: string, valores: Record<string, Valor> = {}) {
  const r = resolverFamilia(f, { tipoId, valores });
  expect(r.erros, `${f.id}/${tipoId} ${JSON.stringify(valores)}`).toEqual([]);
  const { positions, indices } = malhaDosCorpos(r.corpos ?? []).solidas;
  const min = [Infinity, Infinity, Infinity];
  const max = [-Infinity, -Infinity, -Infinity];
  positions.forEach((v, k) => {
    min[k % 3] = Math.min(min[k % 3]!, v * 1000);
    max[k % 3] = Math.max(max[k % 3]!, v * 1000);
  });
  const ligacoes = Object.fromEntries((r.ligacoes ?? []).map((l) => [l.id, { ...l, mm: l.posicao.map((v) => v * 1000) }]));
  return { min, max, triangulos: indices.length / 3, corpos: (r.corpos ?? []).length, ligacoes };
}

describe.each([COLETOR, BOILER])('$id', (f) => {
  it('valida sem erro e não tem peças de corte', () => {
    expect(validarFamilia(f)).toEqual([]);
    expect(f.pecas).toEqual([]);
    expect(f.disciplina).toBe('hidrossanitario');
  });

  it('todos os extremos e opções resolvem com malha', () => {
    for (const p of f.parametros) {
      const casos: Valor[] = p.tipo === 'enum' ? (p.opcoes ?? []).map((o) => o.valor) : p.tipo === 'booleano' ? [true, false] : [p.min, p.max].filter((v) => v !== undefined);
      for (const v of casos) {
        for (const extra of f === COLETOR ? [{ montagem: 'laje' }, { montagem: 'telhado' }] : [{}]) {
          const r = resolvida(f, f.tipoPadrao, { ...extra, [p.id]: v });
          expect(r.triangulos).toBeGreaterThan(1000);
          expect(r.triangulos).toBeLessThan(60000);
        }
      }
    }
  });
});

describe('coletor solar de placa plana', () => {
  it.each(COLETOR.tipos.map((t) => t.id))('%s: bateria de 1 a 5 com a largura de catálogo (1073 por coletor)', (tipoId) => {
    for (const qtd of [1, 2, 5]) {
      const r = resolvida(COLETOR, tipoId, { qtd });
      expect(r.min[0]).toBeCloseTo(0, 1);
      expect(r.max[0]).toBeCloseTo(1073 * qtd, 1);
    }
  });

  it('água fria entra embaixo e a quente sai em cima do lado oposto, na ponta das flautas', () => {
    for (const entrada of ['direita', 'esquerda']) {
      const { ligacoes } = resolvida(COLETOR, 'm200', { qtd: 3, entrada });
      const fria = ligacoes['entrada_fria']!;
      const quente = ligacoes['saida_quente']!;
      const [xFria, xQuente] = entrada === 'direita' ? [3219, 0] : [0, 3219];
      expect(fria.mm[0]).toBeCloseTo(xFria, 3);
      expect(quente.mm[0]).toBeCloseTo(xQuente, 3);
      expect(fria.direcao[0]).toBe(entrada === 'direita' ? 1 : -1);
      expect(quente.direcao[0]).toBe(entrada === 'direita' ? -1 : 1);
      // Distância entre flautas de catálogo para a caixa de 1960: 1918 mm.
      expect(Math.hypot(quente.mm[1]! - fria.mm[1]!, quente.mm[2]! - fria.mm[2]!)).toBeCloseTo(1918, 1);
      expect(quente.mm[2]!).toBeGreaterThan(fria.mm[2]!);
    }
  });

  it('na laje o suporte apoia em hInst; no telhado o gancho não desce abaixo da telha', () => {
    for (const incl of [10, 30, 45]) {
      const laje = resolvida(COLETOR, 'm150', { montagem: 'laje', incl, hInst: 500 });
      expect(laje.min[2]).toBeCloseTo(500, 1);
      const telhado = resolvida(COLETOR, 'm150', { incl, hInst: 500 });
      expect(telhado.min[2]).toBeGreaterThan(500);
    }
  });
});

describe('boiler (reservatório térmico solar)', () => {
  const nu = { teRespiro: false, dreno: false };

  it.each(BOILER.tipos.map((t) => [t.id, t.valores['L'] as number] as const))('%s: caixa de catálogo sem os tês', (tipoId, comprimento) => {
    const r = resolvida(BOILER, tipoId, nu);
    expect(r.min.map(Math.round)).toEqual([0, 0, 0]);
    expect(r.max.map(Math.round)).toEqual([comprimento, 700, 736]);
  });

  it('bocas nas cotas do desenho: 95, 485 e 675 mm do piso', () => {
    const { ligacoes } = resolvida(BOILER, 'l300', nu);
    expect(Object.keys(ligacoes).sort()).toEqual(['eletrica', 'eletroduto', 'entrada_fria', 'retorno_coletor', 'saida_coletor', 'saida_consumo']);
    expect(ligacoes['entrada_fria']!.mm.map(Math.round)).toEqual([0, 350, 95]);
    expect(ligacoes['retorno_coletor']!.mm.map(Math.round)).toEqual([0, 350, 485]);
    expect(ligacoes['saida_consumo']!.mm.map(Math.round)).toEqual([1285, 350, 675]);
    expect(ligacoes['saida_coletor']!.mm.map(Math.round)).toEqual([1285, 350, 95]);
  });

  it('tê do respiro, linha de nível e dreno ligam e desligam as próprias ligações', () => {
    const padrao = resolvida(BOILER, 'l300');
    expect(padrao.ligacoes['respiro']!.direcao).toEqual([0, 0, 1]);
    expect(padrao.ligacoes['saida_consumo']!.mm[0]).toBeCloseTo(padrao.max[0]!, 1);
    expect(padrao.ligacoes['dreno']!.dominio).toBe('pluvial');
    expect(padrao.ligacoes['entrada_fria']!.mm[0]).toBeCloseTo(padrao.min[0]!, 1);
    const nivel = resolvida(BOILER, 'l300', { linha: 'nivel' });
    expect(nivel.ligacoes['respiro']).toBeUndefined();
    expect(nivel.ligacoes['respiro_nivel']!.mm[2]!).toBeGreaterThan(nivel.ligacoes['saida_consumo']!.mm[2]!);
  });

  it('o cavalete vai do piso até os pés', () => {
    const r = resolvida(BOILER, 'l500', { ...nu, apoio: 'cavalete', hInst: 900 });
    expect(Math.round(r.min[2]!)).toBe(0);
    expect(Math.round(r.max[2]!)).toBe(1636);
  });
});
