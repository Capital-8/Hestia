/**
 * A vista 3D da prancha só é recalculada quando a assinatura muda. Coleção nova no projeto (um catálogo de tipos, por
 * exemplo) tem de mudar a assinatura sem ninguém lembrar de registrá-la aqui: a lista é a do que fica DE FORA.
 */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { createEmptyProject, makeLot, makeTerrain, type Project } from '@hestia/model';
import { assinaturaCenaVista3d } from './vista3dCache.ts';

/** Não entram na geometria 3D. Acrescentar um nome aqui exige conferir que o construtor da cena não o lê. */
const FORA = [
  'views', 'areaPlans', 'planViews', 'sheets', 'titleData', 'stampTemplates', 'sheetTemplates', 'sheetViewLabel',
  'dxfLayers', 'detalhamentoEscalasPorElemento', 'roomCategories', 'colorSchemes', 'nextOrder', 'name', 'thumbnail',
];
/** Têm regra própria (lidos campo a campo); cobertos pelos testes de equivalência. */
const COM_REGRA = ['elements', 'levels', 'view3d', 'settings', 'furniture'];

function camposDoProjeto(): string[] {
  const fonte = readFileSync(new URL('../../../model/src/types.ts', import.meta.url), 'utf8');
  const inicio = fonte.indexOf('export interface Project {');
  const corpo = fonte.slice(inicio, fonte.indexOf('\n}', inicio));
  return [...corpo.matchAll(/^ {2}(\w+)\??:/gm)].map((m) => m[1]!);
}

describe('assinatura da vista 3D da prancha', () => {
  it('todo campo do projeto muda a assinatura, menos os declarados fora', () => {
    const campos = camposDoProjeto();
    expect(campos).toEqual(expect.arrayContaining(['wallTypes', 'floorTypes', 'materials', ...FORA, ...COM_REGRA]));
    const p = createEmptyProject();
    const base = assinaturaCenaVista3d(p, false);
    const mudou = campos
      .filter((c) => !COM_REGRA.includes(c))
      .filter((c) => assinaturaCenaVista3d({ ...p, [c]: { sentinela: c } } as Project, false) !== base);
    expect(mudou).toEqual(campos.filter((c) => !COM_REGRA.includes(c) && !FORA.includes(c)));
  });

  it('terreno e lote, desenhados no 3D, mudam a assinatura', () => {
    const p = createEmptyProject();
    const com = (e: object): Project => ({ ...p, elements: { x: { ...e, order: 1 } } as unknown as Project['elements'] });
    const terreno = makeTerrain({ id: 'x', levelId: 'lv_0', pontos: [0, 0, 0, 4, 0, 0, 4, 4, 0] });
    const sig = assinaturaCenaVista3d(com(terreno), false);
    expect(sig).not.toBe(assinaturaCenaVista3d(p, false));
    expect(assinaturaCenaVista3d(com({ ...terreno, pontos: [0, 0, 1, 4, 0, 1, 4, 4, 1] }), false)).not.toBe(sig);
    const lote = makeLot({ id: 'x', levelId: 'lv_0', contorno: [0, 0, 4, 0, 4, 4] as never, lados: [] as never });
    expect(assinaturaCenaVista3d(com(lote), false)).not.toBe(assinaturaCenaVista3d(p, false));
  });
});
