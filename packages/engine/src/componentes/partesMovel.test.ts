import { analisarPartes, GERADORES_MOVEIS, partesDaFamilia, reunirItem, separarItem, familiaDaBiblioteca, definirOpcaoParametro, type Familia } from '@hestia/model';
import { describe, expect, it } from 'vitest';
import { resolverFamilia } from './resolver.ts';

/*
 * Partes e dependências nos móveis REAIS da biblioteca (geradores de sofá, cama, cadeira, mesa): a descoberta é automática,
 * sem configuração por móvel, e o "editar só este" muda só o item separado na geometria resolvida.
 */

const gerador = (id: string): Familia => structuredClone(GERADORES_MOVEIS.find((f) => f.id === id)!);
function ativos(f: Familia): { corpos: Array<{ id: string; nome: string }>; pecas: Array<{ id: string; nome: string; papel: string }> } {
  const r = resolverFamilia(f, {});
  return {
    corpos: (r.corpos ?? []).map((c) => ({ id: c.id, nome: c.nome })),
    pecas: r.pecas.map((p) => ({ id: p.id, nome: p.nome, papel: p.papel })),
  };
}
const idsDe = (l: Array<{ parametro: { id: string } }>): string[] => l.map((x) => x.parametro.id);

describe('partes dos geradores', () => {
  it.each([
    ['fam_gerador_sofa', ['assento', 'encosto', 'braco', 'pe']],
    ['fam_gerador_cama', ['estrutura', 'cabeceira', 'pe', 'colchao', 'travesseiro']],
    ['fam_gerador_cadeira', ['assento', 'encosto', 'pe', 'travessa']],
    ['fam_gerador_mesa', ['tampo', 'pe', 'travessa']],
  ])('%s tem as partes do tipo', (id, esperadas) => {
    const f = gerador(id);
    const ids = partesDaFamilia(f, ativos(f)).map((p) => p.id);
    for (const e of esperadas) expect(ids, `${id}: ${ids.join(',')}`).toContain(e);
    expect(ids).not.toContain('outro');
  });

  it('o sofá: todos os pés numa parte e os braços noutra, com os parâmetros que de fato os afetam', () => {
    const f = gerador('fam_gerador_sofa');
    const partes = partesDaFamilia(f, ativos(f));
    const pes = partes.find((p) => p.id === 'pe')!;
    expect(pes.itens.length).toBe(4);
    const analise = analisarPartes(f, partes);
    const idsPe = idsDe(analise.get('pe')!.principais);
    const idsBraco = idsDe(analise.get('braco')!.principais);
    expect(idsPe.length).toBeGreaterThan(0);
    expect(idsBraco.length).toBeGreaterThan(0);
    // parâmetros de um não aparecem no outro quando só afetam um deles
    const soDoBraco = idsBraco.filter((x) => !idsPe.includes(x));
    expect(soDoBraco.length).toBeGreaterThan(0);
  });

  it('a cadeira: a altura do assento muda os pés, e o encosto não aparece na lista dos pés', () => {
    const f = gerador('fam_gerador_cadeira');
    const partes = partesDaFamilia(f, ativos(f));
    const a = analisarPartes(f, partes);
    const pes = idsDe(a.get('pe')!.principais);
    expect(pes).toContain('hA');
    expect(pes).toContain('acabPes');
    expect(pes).not.toContain('fofo');
    expect(idsDe(a.get('encosto')!.principais)).toContain('inclinacaoEncosto');
  });

  it('a mesa: o tampo e os pés têm parâmetros próprios', () => {
    const f = gerador('fam_gerador_mesa');
    const partes = partesDaFamilia(f, ativos(f));
    const a = analisarPartes(f, partes);
    expect(a.get('tampo')!.principais.length).toBeGreaterThan(0);
    expect(a.get('pe')!.principais.length).toBeGreaterThan(0);
    expect(a.get('pe')!.semParametros).toBe(false);
  });

  it('todo gerador abre com todas as partes analisáveis (nenhuma com fórmula quebrada)', () => {
    for (const f0 of GERADORES_MOVEIS) {
      const f = structuredClone(f0);
      const partes = partesDaFamilia(f, ativos(f));
      expect(partes.length, f.id).toBeGreaterThan(0);
      expect(analisarPartes(f, partes).size, f.id).toBe(partes.length);
    }
  });
});

describe('editar só este, na geometria resolvida', () => {
  const alturaDe = (f: Familia, corpoId: string): number => {
    const r = resolverFamilia(f, {});
    const c = r.corpos!.find((x) => x.id === corpoId)!;
    const f0 = c.forma as { comprimento?: number };
    return f0.comprimento ?? Number.NaN;
  };

  it('mudar a altura total muda os quatro pés; separado um pé, só ele deixa de acompanhar', () => {
    const f = gerador('fam_gerador_banqueta');
    const todos = ativos(f).corpos.filter((c) => /^pernaR\d$/.test(c.id)).map((c) => c.id);
    expect(todos.length).toBe(4);
    const antes = todos.map((id) => alturaDe(f, id));
    expect(separarItem(f, 'corpo', 'pernaR1')).toBeNull();
    // o valor próprio do pé 1 mexe só no pé 1
    const propria = f.parametros.find((p) => p.grupo === 'solo:pernaR1' && p.tipo === 'comprimento' && p.formula === undefined);
    expect(propria, 'o pé separado ganha uma medida própria').toBeDefined();
    expect(definirOpcaoParametro(f, propria!.id, propria!.max ?? 700)).toBeNull();
    const depois = todos.map((id) => alturaDe(f, id));
    expect(depois[0]).not.toBe(antes[0]);
    expect(depois.slice(1)).toEqual(antes.slice(1));
    // mudar a medida compartilhada mexe nos outros pés, não no separado
    expect(definirOpcaoParametro(f, 'A', 720)).toBeNull();
    const fim = todos.map((id) => alturaDe(f, id));
    expect(fim[0]).toBe(depois[0]);
    expect(fim[1]).not.toBe(depois[1]);
  });

  it('reunir devolve os pés ao conjunto e a família resolve igual à de antes', () => {
    const f = gerador('fam_gerador_banqueta');
    const antes = structuredClone(f);
    separarItem(f, 'corpo', 'pernaR1');
    expect(reunirItem(f, 'corpo', 'pernaR1')).toBeNull();
    expect(f).toEqual(antes);
  });

  it('puff e banco (só peças) também têm partes', () => {
    for (const id of ['fam_puff', 'fam_banco']) {
      const f = structuredClone(familiaDaBiblioteca(id)!);
      const partes = partesDaFamilia(f, ativos(f));
      expect(partes.length, id).toBeGreaterThan(0);
    }
  });
});
