/** W9: ponte das texturas embutidas dos blocos (gravação no cache do app, hash BLAKE3, falha cai na cor). */
import { beforeEach, describe, expect, it } from 'vitest';
import { bytesToBase64, type Project } from '@hestia/model';
import type { SceneMaterial, SceneTexture } from '@hestia/plugin-api';
import { esquecerTexturasDeBlocos, prepararTexturasDeBlocos, temTexturaDeBlocoPendente, texturaLocalDeBloco } from './texturasBlocos.ts';

const SHA = 'ab12'.repeat(16);
const ID = `bloco-${SHA.slice(0, 32)}`;
const BYTES = Uint8Array.from([137, 80, 78, 71, 1, 2, 3, 4]);

function projeto(): Project {
  return {
    materials: { fm1: { id: 'fm1', name: 'Madeira', color: '#8b5a2b' } },
    furniture: { assets: { fa1: { id: 'fa1', textures: [{ fileName: 'x.png', mime: 'image/png', bytes: bytesToBase64(BYTES), sha256: SHA, byteLength: BYTES.length }] } } },
  } as unknown as Project;
}

const textura = (): SceneTexture => ({ id: ID, mime: 'image/png', hash: `sha256:${SHA}`, uri: `${ID}.png` });
const material = (): SceneMaterial => ({
  id: 'fm1#ds',
  name: 'Madeira',
  color: '#ffffff',
  gloss: 0.4,
  opacity: 1,
  textures: [{ slot: 'color', textureId: ID }],
  textureMapping: { scaleMeters: 0.5, rotationDeg: 0, offsetMeters: [0, 0], repeat: true },
  uvSource: 'mesh',
});

describe('prepararTexturasDeBlocos', () => {
  beforeEach(() => esquecerTexturasDeBlocos());

  it('grava os bytes pelo comando, troca o hash pelo BLAKE3 e lembra para as próximas cenas', async () => {
    const chamadas: Array<{ nome: string; bytes: number[] }> = [];
    const cena = { textures: [textura()], materials: [material()] };
    expect(temTexturaDeBlocoPendente(cena)).toBe(true);
    const pronta = await prepararTexturasDeBlocos(cena, projeto(), {
      gravarTextura: async (nome, bytes) => {
        chamadas.push({ nome, bytes: Array.from(bytes) });
        return { caminho: `/cache/${nome}`, blake3: 'cd'.repeat(32) };
      },
      aviso: () => undefined,
    });
    expect(chamadas).toEqual([{ nome: `${ID}.png`, bytes: Array.from(BYTES) }]);
    expect(pronta.textures).toEqual([{ id: ID, mime: 'image/png', hash: `blake3:${'cd'.repeat(32)}`, uri: `${ID}.png` }]);
    expect(pronta.materials[0]).toEqual(material());
    expect(temTexturaDeBlocoPendente(pronta)).toBe(false);
    expect(texturaLocalDeBloco(SHA)).toEqual({ uri: `${ID}.png`, hash: `blake3:${'cd'.repeat(32)}` });
    // segunda cena: não regrava
    await prepararTexturasDeBlocos(cena, projeto(), {
      gravarTextura: async () => {
        throw new Error('não deveria gravar de novo');
      },
    });
  });

  it('sem textura de bloco pendente devolve o mesmo objeto', async () => {
    const cena = { textures: [], materials: [] };
    expect(await prepararTexturasDeBlocos(cena, projeto())).toBe(cena);
  });

  it('falha de gravação tira a textura, volta à cor do bloco e emite aviso sem lançar', async () => {
    const avisos: string[] = [];
    const pronta = await prepararTexturasDeBlocos({ textures: [textura()], materials: [material()] }, projeto(), {
      gravarTextura: async () => {
        throw new Error('disco cheio');
      },
      aviso: (m) => avisos.push(m),
    });
    expect(pronta.textures).toEqual([]);
    expect(pronta.materials[0]).toEqual({ id: 'fm1#ds', name: 'Madeira', color: '#8b5a2b', gloss: 0.4, opacity: 1 });
    expect(avisos).toHaveLength(1);
    expect(avisos[0]).toContain('disco cheio');
    expect(texturaLocalDeBloco(SHA)).toBeUndefined();
  });

  it('textura que não está mais no projeto cai na cor', async () => {
    const vazio = { materials: projeto().materials, furniture: { assets: {} } } as unknown as Project;
    const pronta = await prepararTexturasDeBlocos({ textures: [textura()], materials: [material()] }, vazio, { aviso: () => undefined });
    expect(pronta.textures).toEqual([]);
    expect(pronta.materials[0]!.color).toBe('#8b5a2b');
  });

  it('textura acima de 32 MiB não é enviada', async () => {
    const grande = projeto();
    grande.furniture!.assets.fa1!.textures[0]!.byteLength = 32 * 1024 * 1024 + 1;
    const pronta = await prepararTexturasDeBlocos({ textures: [textura()], materials: [material()] }, grande, {
      gravarTextura: async () => {
        throw new Error('não deveria gravar');
      },
      aviso: () => undefined,
    });
    expect(pronta.textures).toEqual([]);
  });
});
