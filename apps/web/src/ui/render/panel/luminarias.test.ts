/**
 * W68 — agrupamento das luminárias do projeto por tipo (família + tipo da família).
 *
 * Teste puro (sem DOM): ids determinísticos, instâncias fora de família com luz ficam de fora,
 * grupo acesa só quando todas as instâncias estão acesas e dimmer da primeira instância na ordem
 * de id (valores literais).
 */

import { describe, expect, it } from 'vitest';
import type { Component, Familia, Project } from '@hestia/model';
import { agruparLuminarias } from './luminarias.ts';

const familia = (id: string, nome: string, tipos: Array<{ id: string; nome: string }> = []): Familia =>
  ({
    id,
    nome,
    luz: { tipo: 'pontual', cor: { modo: 'kelvin', kelvin: 3000 }, fluxoLm: 800 },
    tipos: tipos.length > 0 ? tipos.map((tipo) => ({ ...tipo, valores: {} })) : [{ id: 'padrao', nome: 'Padrão', valores: {} }],
  }) as unknown as Familia;

const componente = (id: string, familyId: string, typeId: string | null, extra: Partial<Component> = {}): Component => ({
  id,
  kind: 'component',
  familyId,
  typeId,
  levelId: 'nivel-1',
  order: 0,
  x: 0,
  y: 0,
  z: 0,
  rotation: 0,
  mirrored: false,
  mark: '',
  ...extra,
});

const projeto = (componentes: Component[], familias: Familia[]): Pick<Project, 'elements' | 'componentFamilies'> => ({
  elements: Object.fromEntries(componentes.map((c) => [c.id, c])),
  componentFamilies: Object.fromEntries(familias.map((f) => [f.id, f])),
});

describe('W68 — agrupamento das luminárias', () => {
  it('agrupa por família + tipo, ignora componentes sem luz e ordena por nome/tipo', () => {
    const spot = familia('fam_spot', 'Spot', [
      { id: 'a', nome: 'Aro branco' },
      { id: 'b', nome: 'Aro preto' },
    ]);
    const plafon = familia('fam_plafon', 'Plafon');
    const movel = { ...familia('fam_movel', 'Móvel'), luz: undefined } as unknown as Familia;
    const grupos = agruparLuminarias(
      projeto(
        [
          componente('c3', 'fam_plafon', null),
          componente('c1', 'fam_spot', 'a', { lightDimmer: 0.4 }),
          componente('c2', 'fam_spot', 'a'),
          componente('c4', 'fam_spot', 'b', { lightOn: false }),
          componente('c5', 'fam_movel', null),
        ],
        [spot, plafon, movel],
      ),
    );

    expect(grupos.map((g) => [g.nome, g.typeName ?? null, g.ids, g.acesa, g.dimmer])).toEqual([
      ['Plafon', null, ['c3'], true, 1],
      ['Spot', 'Aro branco', ['c1', 'c2'], true, 0.4],
      ['Spot', 'Aro preto', ['c4'], false, 1],
    ]);
    expect(grupos[0]!.familyId).toBe('fam_plafon');
    expect(grupos[0]!.typeId).toBeNull();
    expect(grupos[1]!.typeId).toBe('a');
  });

  it('grupo com uma instância desligada fica desligado (lightOn ausente = acesa)', () => {
    const spot = familia('fam_spot', 'Spot');
    const grupos = agruparLuminarias(
      projeto([componente('c1', 'fam_spot', null), componente('c2', 'fam_spot', null, { lightOn: false })], [spot]),
    );
    expect(grupos).toHaveLength(1);
    expect(grupos[0]!.ids).toEqual(['c1', 'c2']);
    expect(grupos[0]!.acesa).toBe(false);
    expect(grupos[0]!.dimmer).toBe(1);
  });

  it('sem luminárias devolve lista vazia', () => {
    expect(agruparLuminarias({ elements: {}, componentFamilies: {} })).toEqual([]);
  });
});
