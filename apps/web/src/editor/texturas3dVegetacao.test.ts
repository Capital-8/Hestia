import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { TexturasApp3D } from './texturas3d.ts';

const espera = (): Promise<void> => new Promise((r) => setTimeout(r, 0));

describe('texturas locais de vegetação no provedor do 3D', () => {
  it('carrega o mapa de cor de public/texturas-vegetacao uma vez e sobe a versão', async () => {
    const pedidos: string[] = [];
    const p = new TexturasApp3D(async (uri) => {
      pedidos.push(uri);
      return new THREE.Texture();
    });
    expect(p.obter('texturas-vegetacao/folha_ipe.png')).toBeUndefined();
    expect(p.obter('texturas-vegetacao/folha_ipe.png')).toBeUndefined();
    expect(pedidos).toEqual(['/texturas-vegetacao/folha_ipe.png']);
    await espera();
    await espera();
    expect(pedidos).toEqual(['/texturas-vegetacao/folha_ipe.png']);
    expect(p.versao).toBe(1);
    const mapa = p.obter('texturas-vegetacao/folha_ipe.png')!;
    expect(mapa.cor).toBeInstanceOf(THREE.Texture);
    expect(mapa.cor?.colorSpace).toBe(THREE.SRGBColorSpace);
    // Mesmo arquivo não baixa de novo.
    expect(p.obter('texturas-vegetacao/folha_ipe.png')).toBe(mapa);
    await espera();
    expect(pedidos).toHaveLength(1);
  });

  it('falha ao carregar a textura deixa como sem mapa e não repete em laço', async () => {
    let n = 0;
    const p = new TexturasApp3D(async () => {
      n += 1;
      throw new Error('sem arquivo');
    });
    expect(p.obter('texturas-vegetacao/folha_clusia.png')).toBeUndefined();
    await espera();
    await espera();
    expect(n).toBe(1);
    expect(p.versao).toBe(0);
    expect(p.obter('texturas-vegetacao/folha_clusia.png')).toBeUndefined();
  });
});
