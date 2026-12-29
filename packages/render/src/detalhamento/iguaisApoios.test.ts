/** Peças iguais: a largura do apoio ao longo do eixo (pilar girado) separa vigas que só parecem iguais. */
import { describe, expect, it } from 'vitest';
import { apoiosIntermediariosDaViga, makeColumn, type Beam, type Column, type Element, type Project } from '@hestia/model';
import { gruposDePecasIguais } from './iguais.ts';
import { projetoDeTeste, VIGAS_TESTE } from './projetoTeste.helper.ts';

/** V1 e V2 idênticas, de 14 m, com um pilar 20x60 no meio de cada uma. */
function duasVigas(): Project {
  const base = { ...VIGAS_TESTE[0]!, comprimento: 14 };
  const p = projetoDeTeste([base, { ...base, id: 'v2', marca: 'V2' }]);
  p.columnTypes!['ct_m'] = { ...p.columnTypes!['ct_p']!, id: 'ct_m', width: 0.2, depth: 0.6 };
  for (const [i, v] of ['v1', 'v2'].entries()) {
    p.elements[`m_${v}`] = { ...makeColumn({ id: `m_${v}`, typeId: 'ct_m', levelId: 'lv_0', at: { x: 7, y: i * 8 }, height: 3, marca: `P1${i}` }), order: 100 + i } as Element;
  }
  return p;
}

const girar = (p: Project, id: string): Project => ({
  ...p,
  elements: { ...p.elements, [id]: { ...(p.elements[id] as Column), rotation: Math.PI / 2 } },
});

const juntas = (p: Project): boolean => gruposDePecasIguais(p).porId.get('v1')!.ids.includes('v2');

describe('vigas iguais consideram a largura dos apoios', () => {
  it('sem pilar girado as duas ficam no mesmo grupo', () => {
    expect(juntas(duasVigas())).toBe(true);
  });

  it('pilar do meio girado separa as vigas', () => {
    const p = girar(duasVigas(), 'm_v2');
    const larguras = ['v1', 'v2'].map((id) => apoiosIntermediariosDaViga(p, p.elements[id] as Beam)[0]!.larguraM);
    expect(larguras[0]).not.toBeCloseTo(larguras[1]!, 3);
    expect(juntas(p)).toBe(false);
  });

  it.each(['c_v2_a', 'c_v2_b'])('pilar da ponta girado separa as vigas (%s)', (id) => {
    expect(juntas(girar(duasVigas(), id))).toBe(false);
  });
});
