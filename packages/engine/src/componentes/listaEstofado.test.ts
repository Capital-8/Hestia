import { CATALOGO_PADRAO, FAMILIA_ARMARIO, corpoEstofadoInflado, type OpcoesEstofadoInflar } from '@hestia/model';
import { describe, expect, it } from 'vitest';
import { listaDePecas } from './listaPecas.ts';
import { planoDeChapas } from './planoChapas.ts';
import { resolverFamilia } from './resolver.ts';

describe('lista de peças: corpo estofado', () => {
  const opcoes: OpcoesEstofadoInflar = {
    contorno: 'retangulo',
    larguraM: 0.5,
    profundidadeM: 0.5,
    espessuraBordaM: 0.12,
    pressaoM: 0.06,
    vincoBorda: 0.8,
    divisoes: 8,
    raioCantoM: 0.06,
  };
  const familia = () => {
    const f = structuredClone(FAMILIA_ARMARIO);
    f.corpos = [corpoEstofadoInflado('est1', 'Almofada de assento', opcoes, { material: 'comp_tecido_linho' })];
    return f;
  };

  it('entra como item "estofado" com as medidas e o material, sem chapa', () => {
    const r = resolverFamilia(familia());
    expect(r.erros).toEqual([]);
    const linhas = listaDePecas(r.pecas, r.corpos);
    const linha = linhas.find((l) => l.nome === 'Almofada de assento');
    expect(linha).toBeDefined();
    expect(linha!.papel).toBe('estofado');
    expect(linha!.chapa).toBeNull();
    expect(linha!.material).toBe('comp_tecido_linho');
    expect(linha!.comprimento).toBe(500);
    expect(linha!.largura).toBe(500);
    expect(linha!.espessura).toBe(180);
    expect(linha!.area).toBeGreaterThan(0.2);
  });

  it('fica fora do plano de corte (sem chapa do catálogo)', () => {
    const r = resolverFamilia(familia());
    const linhas = listaDePecas(r.pecas, r.corpos);
    const plano = planoDeChapas(linhas, CATALOGO_PADRAO);
    expect(plano.semChapa.some((l) => l.nome === 'Almofada de assento')).toBe(true);
    expect(plano.semChapa.find((l) => l.nome === 'Almofada de assento')!.papel).toBe('estofado');
    const colocadas = plano.porChapa.flatMap((c) => c.pecas.map((p) => p.id));
    expect(colocadas.some((id) => id.includes('Almofada de assento'))).toBe(false);
  });
});
