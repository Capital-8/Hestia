import { describe, expect, it } from 'vitest';
import { makeEnv, tool } from './testEnv.ts';

/* Interface da ficha hidro-restante: a ajuda do traçado é a da vista (planta: dois cliques; 3D: eixo e cota). */

function dica(em3d: boolean): string {
  const ctx = makeEnv();
  let ultima = '';
  ctx.env.say = (m: string) => { ultima = m; };
  ctx.env.is3dView = () => em3d;
  tool('tubo', ctx.env).start();
  return ultima;
}

describe('ajuda da ferramenta de tubo por vista', () => {
  it('na planta não mostra a ajuda do 3D', () => {
    expect(dica(false)).not.toBe(dica(true));
    expect(dica(false)).not.toMatch(/3D/);
    expect(dica(true)).toMatch(/3D/);
  });
});
