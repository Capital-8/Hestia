import { beforeEach, describe, expect, it } from 'vitest';
import { createEmptyProject, familiaDaBiblioteca, type Component, type Familia, type Project } from '@hestia/model';
import { resolverComponente } from './instancia.ts';
import {
  TETO_CACHE_CORPOS_PLACA,
  corposDaPlaca,
  limparCacheCorposPlaca,
  placaCorposCacheStats,
} from './placaCorpos.ts';

const placa = (): Familia => structuredClone(familiaDaBiblioteca('fam_inc_placa_saida') as Familia);

function comp(id: string, x: number, rotation: number, texto: string): Component {
  return {
    id, kind: 'component', familyId: 'fam_inc_placa_saida', typeId: null, levelId: 'lv_0',
    order: 1, x, y: 0, z: 0, rotation, mirrored: false, mark: id,
    values: { conteudo: 'extintor', modo: 'figura_texto', texto },
  };
}

describe('geometria 3D das placas em cache por parâmetros', () => {
  beforeEach(() => limparCacheCorposPlaca());

  it('a mesma combinação devolve a mesma geometria (arrays compartilhados)', () => {
    const f = placa();
    const env = { conteudo: 'extintor', modo: 'figura_texto', tecnologia: 'fotoluminescente', face: 'simples', montagem: 'parede', L: 300, A: 150, hInst: 1800, texto: 'GEOMETRIA 3D' };
    const a = corposDaPlaca(f, env);
    const b = corposDaPlaca(f, { ...env });
    expect(a.length).toBeGreaterThan(0);
    expect(b).toBe(a);
    const primeira = a[0]!;
    const segunda = b[0]!;
    expect(segunda.forma).toBe(primeira.forma);
    if (primeira.forma.tipo !== 'malha' || segunda.forma.tipo !== 'malha') throw new Error('esperava malha');
    expect(primeira.forma.posicoes).toBe(segunda.forma.posicoes);
    expect(placaCorposCacheStats().calculos).toBe(1);
    expect(placaCorposCacheStats().hits).toBe(1);
    expect(TETO_CACHE_CORPOS_PLACA).toBe(256);
  });

  it('placas iguais em posições/giros diferentes compartilham a resolução e os corpos no 3D', () => {
    const f = placa();
    const p: Project = createEmptyProject('placas');
    p.componentFamilies = { [f.id]: f };
    const c1 = comp('p1', 1, 0, 'IGUAIS 3D');
    const c2 = comp('p2', 8, 1.3, 'IGUAIS 3D');
    p.elements[c1.id] = c1;
    p.elements[c2.id] = c2;
    const r1 = resolverComponente(p, c1);
    const r2 = resolverComponente(p, c2);
    expect(r2).toBe(r1);
    expect(r2.corpos).toBe(r1.corpos);
    expect(r1.corpos!.length).toBeGreaterThan(0);
    expect(r2.corpos![0]!.forma).toBe(r1.corpos![0]!.forma);
  });

  it('mudar um parâmetro que altera a face refaz a geometria; a chave não depende de posição ou giro', () => {
    const f = placa();
    const env = { conteudo: 'extintor', modo: 'figura_texto', tecnologia: 'fotoluminescente', face: 'simples', montagem: 'parede', L: 300, A: 150, hInst: 1800, texto: 'MUDA 3D' };
    const a = corposDaPlaca(f, env);
    const b = corposDaPlaca(f, { ...env, texto: 'OUTRO TEXTO' });
    expect(b).not.toBe(a);
    expect(placaCorposCacheStats().calculos).toBe(2);
  });
});
