/** Os materiais de grama da cena do projeto saem com os parâmetros do gramado 3D; os demais não. */
import { describe, expect, it } from 'vitest';
import { createEmptyProject, makeWall, materialDoCatalogoUnico, type Project } from '@hestia/model';
import { PARAMS_GRAMADO } from '@hestia/render';
import { cameraInicial } from '../camera/orbit.ts';
import { montarCenaDoProjeto } from './cenaHost.ts';
import { comGramado } from './cenaGramado.ts';

const opcoes = { camera: cameraInicial(null), revision: 1 };

function comCopiaDeGrama(): Project {
  const p = createEmptyProject();
  p.materials.mat_grama = materialDoCatalogoUnico('mat_grama')!;
  p.materials.mat_meu_gramado = { ...p.materials.mat_grama, id: 'mat_meu_gramado', name: 'Cópia' };
  return p;
}

describe('gramado 3D na cena', () => {
  it('liga a grama nos materiais de grama (do programa e cópias) e só neles', () => {
    const p = comCopiaDeGrama();
    const ids = ['mat_grama', 'comp_grama', 'mat_meu_gramado', 'mat_grama~v1', 'mat_reboco', 'mat_terra'];
    const out = comGramado(p, ids.map((id) => ({ id })), {}) as Record<string, { params: Record<string, unknown> }>;
    for (const id of ids.slice(0, 4)) expect(out[id]?.params).toEqual(PARAMS_GRAMADO);
    expect(out.mat_reboco).toBeUndefined();
    expect(out.mat_terra).toBeUndefined();
    expect(out.__hestia_wind?.params.windEnabled).toBeTypeOf('boolean');
  });

  it('preserva o que o material já tinha e não mexe em cena sem grama', () => {
    const p = createEmptyProject();
    const antes = { mat_grama: { color: '#336622', params: { grassHeightM: 0.2 } } };
    const out = comGramado(p, [{ id: 'mat_grama' }], antes as never) as Record<string, { color?: string; params: Record<string, unknown> }>;
    expect(out.mat_grama?.color).toBe('#336622');
    expect(out.mat_grama?.params).toEqual({ ...PARAMS_GRAMADO, grassHeightM: 0.2 });
    const vazio = {};
    expect(comGramado(p, [{ id: 'mat_reboco' }], vazio)).toBe(vazio);
  });

  it('a parede com acabamento de grama sai ligada em montarCenaDoProjeto', () => {
    const p = comCopiaDeGrama();
    p.elements.w1 = { ...makeWall({ id: 'w1', typeId: 'wt_alv14', levelId: 'lv_0', a: { x: 0, y: 0 }, b: { x: 4, y: 0 } }), order: 1 };
    const cena = montarCenaDoProjeto(p, opcoes);
    expect(cena.materials.map((m) => m.id)).toContain('mat_grama');
    expect((cena.overrides as Record<string, { params: unknown }>).mat_grama?.params).toEqual(PARAMS_GRAMADO);
  });
});
