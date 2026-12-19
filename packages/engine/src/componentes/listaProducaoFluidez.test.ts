import { FAMILIA_ARMARIO, corpoEstofadoInflado, type OpcoesEstofadoInflar } from '@hestia/model';
import { describe, expect, it } from 'vitest';
import { criarCacheProducao, listaProducao } from './listaProducao.ts';
import type { PecaResolvida } from './pecas.ts';
import { resolverFamilia } from './resolver.ts';

/*
 * Fluidez da lista de produção: cenário grande (centenas de peças + estofados). A lista inteira é memoizada na UI; o
 * motor mede cada malha estofada uma vez no cache e não volta a medir ao inserir/mover uma peça não relacionada.
 */

const pecaPlana = (i: number): PecaResolvida => ({
  id: `p${i}`, nome: `Peça ${i}`, indice: 1, papel: 'painel', eixo: 'z', vazio: false,
  origem: [0, 0, 0], tamanho: [0.6 + (i % 7) * 0.01, 0.4], espessura: 0.018, extensao: [0.6, 0.4, 0.018],
  contorno: null, material: 'mdf18', fita: { n: 'fita_pvc_1' }, veio: null, grupo: null, chapa: 'mdf18', usinagens: [], deAninhado: null,
});

const pecaCurva = (i: number): PecaResolvida => ({
  id: `c${i}`, nome: `Curva ${i}`, indice: 1, papel: 'painel', eixo: 'z', vazio: false,
  origem: [0, 0, 0], tamanho: [0.3, 0.3], espessura: 0.018, extensao: [0.3, 0.3, 0.018],
  contorno: null, material: 'mdf18', fita: { n: 'fita_pvc_1', s: 'fita_pvc_1' }, veio: null, grupo: null, chapa: 'mdf18', usinagens: [], deAninhado: null,
  curva: { raio: 0.5, angulo: Math.PI / 2, largura: 0.3, arco: 0.5 * (Math.PI / 2), sobraFita: 0.05 },
});

const OPCOES: OpcoesEstofadoInflar = {
  contorno: 'retangulo', larguraM: 0.6, profundidadeM: 0.4, espessuraBordaM: 0.1,
  pressaoM: 0, vincoBorda: 0, divisoes: 8, raioCantoM: 0,
};

describe('fluidez da lista de produção em cenário grande', () => {
  it('inserir/mover uma peça não remede estofados nem recalcula os outros; listar 400 peças fica sob teto folgado', () => {
    const familia = structuredClone(FAMILIA_ARMARIO);
    familia.corpos = [corpoEstofadoInflado('est1', 'Almofada', OPCOES, { material: 'comp_tecido_linho' })];
    const resolucao = resolverFamilia(familia);
    expect(resolucao.erros).toEqual([]);
    const base = [...Array.from({ length: 360 }, (_, i) => pecaPlana(i)), ...Array.from({ length: 40 }, (_, i) => pecaCurva(i))];
    const cache = criarCacheProducao();
    const inicio = performance.now();
    const primeira = listaProducao(base, resolucao.corpos, [], { sobraFitaMm: 50 }, cache);
    const duracaoMs = performance.now() - inicio;
    expect(primeira.linhas.length).toBeGreaterThan(3);
    expect(cache.estatisticas.medicoesEstofado).toBe(1);
    expect(duracaoMs).toBeLessThan(1500);

    // Insertar uma peça nova + mover outra (troca de dados de duas peças) não mede de novo o estofado.
    const alteradas = base.map((p, i) => (i === 0 ? { ...p, origem: [0.1, 0, 0] as [number, number, number] } : p));
    alteradas.push(pecaPlana(999));
    const segunda = listaProducao(alteradas, resolucao.corpos, [], { sobraFitaMm: 50 }, cache);
    expect(cache.estatisticas.medicoesEstofado).toBe(1);
    expect(segunda.estofados.espumaM3).toBeCloseTo(primeira.estofados.espumaM3, 12);
    expect(segunda.estofados.tecidoM2).toBeCloseTo(primeira.estofados.tecidoM2, 12);
    expect(segunda.pecasCurvas.totalPecas).toBe(primeira.pecasCurvas.totalPecas);
  });
});
