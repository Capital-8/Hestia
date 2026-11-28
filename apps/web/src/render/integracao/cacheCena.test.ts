/**
 * Cache da cena (W10): reaproveita o conteúdo por projeto+visibilidade e invalida quando qualquer um muda; a câmera,
 * a revisão e o `projectId` da abertura são aplicados por cima sem tocar no resto.
 */

import { describe, expect, it } from 'vitest';
import type { Project } from '@hestia/model';
import type { RenderCamera } from '@hestia/plugin-api';
import { CAMERA_TESTE, cenaDeTeste } from '../session/testkit.ts';
import { CacheDeCena, chaveDaCena, reutilizarCena } from './cacheCena.ts';

const CAMERA_ABERTURA: RenderCamera = {
  ...CAMERA_TESTE,
  target: { x: 2, y: 3, z: 0 },
  position: { x: 20, y: -12, z: 14 },
};

/** Identidade de projeto basta para a chave: o histórico cria um objeto novo a cada edição. */
const projetoA = { name: 'A' } as unknown as Project;
const projetoB = { name: 'B' } as unknown as Project;

describe('cache da cena do render', () => {
  it('devolve a cena guardada para o mesmo projeto e a mesma visibilidade', () => {
    const cache = new CacheDeCena();
    const cena = cenaDeTeste(3);
    const chave = chaveDaCena('|', false);

    expect(cache.obter(projetoA, chave)).toBeNull();
    cache.guardar(projetoA, chave, cena);

    expect(cache.obter(projetoA, chave)).toBe(cena);
  });

  it('invalida quando o projeto muda (edição = novo objeto) sem invalidar por igualdade de conteúdo', () => {
    const cache = new CacheDeCena();
    const chave = chaveDaCena('', false);
    cache.guardar(projetoA, chave, cenaDeTeste(1));

    expect(cache.obter(projetoB, chave)).toBeNull();
    // Projeto "igual" mas de outra identidade também não casa: a revisão do histórico é a identidade.
    const outroIgual = { name: 'A' } as unknown as Project;
    expect(cache.obter(outroIgual, chave)).toBeNull();
  });

  it('invalida quando a visibilidade ou a origem (3D viva/headless) mudam', () => {
    const cache = new CacheDeCena();
    const oculto = chaveDaCena('w1', false);
    cache.guardar(projetoA, oculto, cenaDeTeste(1));

    expect(cache.obter(projetoA, chaveDaCena('', false))).toBeNull();
    expect(cache.obter(projetoA, chaveDaCena('w1,w2', false))).toBeNull();
    expect(cache.obter(projetoA, chaveDaCena('w1', true))).toBeNull();
    expect(cache.obter(projetoA, oculto)).not.toBeNull();
  });

  it('W72: mudança só de `render` reaproveita a cena; geometria nova invalida', () => {
    const cache = new CacheDeCena();
    const chave = chaveDaCena('', false);
    const geometria = [{ id: 'w1' }];
    const antes = { elements: geometria, render: { a: 1 } } as unknown as Project;
    const cena = cenaDeTeste(1);
    cache.guardar(antes, chave, cena);

    const soRender = { elements: geometria, render: { a: 2, atmosphere: { timeOfDay: 9 } } } as unknown as Project;
    expect(cache.obter(soRender, chave)).toBe(cena);

    const geometriaNova = { elements: [...geometria, { id: 'w2' }], render: { a: 2 } } as unknown as Project;
    expect(cache.obter(geometriaNova, chave)).toBeNull();
  });

  it('chaveDaCena é determinística e separa origem e visibilidade', () => {
    expect(chaveDaCena('', false)).toBe('|headless');
    expect(chaveDaCena('w1,c2', true)).toBe('w1,c2|viva');
  });

  it('reutilizarCena troca revisão, câmera e projectId mantendo entidades e materiais', () => {
    const cena = cenaDeTeste(1);
    const reutilizada = reutilizarCena(cena, { camera: CAMERA_ABERTURA, revision: 7, projectId: 'pasta-x' });

    expect(reutilizada.revision).toBe(7);
    expect(reutilizada.camera).toBe(CAMERA_ABERTURA);
    expect(reutilizada.projectId).toBe('pasta-x');
    expect(reutilizada.entities).toBe(cena.entities);
    expect(reutilizada.materials).toBe(cena.materials);
    expect(reutilizada.projectName).toBe('Teste F1.12');
  });

  it('guardar substitui a entrada anterior e invalidar limpa', () => {
    const cache = new CacheDeCena();
    const chave = chaveDaCena('', false);
    const primeira = cenaDeTeste(1);
    const segunda = { ...cenaDeTeste(2), projectId: 'outro' };

    cache.guardar(projetoA, chave, primeira);
    cache.guardar(projetoA, chave, segunda);
    expect(cache.obter(projetoA, chave)).toBe(segunda);

    cache.invalidar();
    expect(cache.obter(projetoA, chave)).toBeNull();
  });
});
