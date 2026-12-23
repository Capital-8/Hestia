import { describe, expect, it } from 'vitest';
import {
  CATALOGO_MODULOS_QUADRO,
  createEmptyProject,
  familiaDaBiblioteca,
  ID_QUADRO_ELETRICO,
  novoModuloDoCatalogo,
  type Component,
  type ModuloQuadro,
} from '@hestia/model';
import { malhaDosCorpos } from './corposMalha.ts';
import { resolverComponente } from './instancia.ts';

/* Tudo que o catálogo do quadro oferece tem de aparecer no 3D DENTRO da caixa, na altura de instalação. */

function corposDe(modulo: ModuloQuadro, hInst: number) {
  const p = createEmptyProject('quadro-catalogo');
  const fam = structuredClone(familiaDaBiblioteca(ID_QUADRO_ELETRICO)!);
  p.componentFamilies = { [fam.id]: fam };
  const c: Component = {
    id: 'qd', kind: 'component', familyId: ID_QUADRO_ELETRICO, typeId: 'dn20', levelId: 'lv_0', order: 1,
    x: 0, y: 0, z: 0, rotation: 0, mirrored: false, mark: 'QD1', modulos: [modulo],
    values: { modulosDIN: 36, L: 600, A: 520, P: 120, hInst, mostrarInterior: true },
  };
  p.elements.qd = c;
  return (resolverComponente(p, c).corpos ?? []).filter((q) => q.id === `modulo_${modulo.id}` || q.id.startsWith(`din_${modulo.id}_`));
}

describe('quadro: todo item do catálogo aparece no 3D dentro da caixa', () => {
  it.each(CATALOGO_MODULOS_QUADRO.map((x) => x.id))('%s', (id) => {
    const hInst = 1500;
    const modulo = novoModuloDoCatalogo(id, 'm1', { trilho: 1, slot: 0 });
    if (modulo.tipo === 'CAIXA_MOLDADA') modulo.posicaoPotenciaMm = { x: 20, z: 20 };
    const corpos = corposDe(modulo, hInst);
    expect(corpos.length).toBeGreaterThan(0);
    const posicoes = malhaDosCorpos(corpos).solidas.positions;
    let min = Infinity;
    let max = -Infinity;
    for (let i = 2; i < posicoes.length; i += 3) {
      min = Math.min(min, posicoes[i]! * 1000);
      max = Math.max(max, posicoes[i]! * 1000);
    }
    expect(min).toBeGreaterThanOrEqual(hInst - 520 / 2 - 1);
    expect(max).toBeLessThanOrEqual(hInst + 520 / 2 + 1);
  });
});
