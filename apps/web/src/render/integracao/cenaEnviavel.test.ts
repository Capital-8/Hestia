import { describe, expect, it } from 'vitest';
import type { SceneMaterial, SceneTexture } from '@hestia/plugin-api';
import { cenaEnviavel, texturaEnviavel } from './cenaEnviavel.ts';

const B3 = `blake3:${'ab'.repeat(32)}`;
const textura = (id: string, hash: string, uri: string): SceneTexture => ({ id, hash, uri, mime: 'image/png' });
const material = (id: string, texturas: Array<{ slot: 'color' | 'normal' | 'roughness'; textureId: string }> | undefined, extra: Partial<SceneMaterial> = {}): SceneMaterial =>
  ({ id, name: id, color: '#c9a176', gloss: 0.3, opacity: 1, ...(texturas ? { textures: texturas } : {}), ...extra }) as SceneMaterial;

describe('cenaEnviavel', () => {
  it('reconhece só hash blake3 de 64 hex com uri relativa', () => {
    expect(texturaEnviavel(textura('a', B3, 'proc-1234.png'))).toBe(true);
    expect(texturaEnviavel(textura('a', 'proc:comp_nogueira@1', 'proc-1234.png'))).toBe(false);
    expect(texturaEnviavel(textura('a', `sha256:${'cd'.repeat(32)}`, 'bloco-1.png'))).toBe(false);
    expect(texturaEnviavel(textura('a', B3, 'https://exemplo.com/Color.jpg'))).toBe(false);
    expect(texturaEnviavel(textura('a', `blake3:${'AB'.repeat(32)}`, 'x.png'))).toBe(false);
    expect(texturaEnviavel(textura('a', 'blake3:abc', 'x.png'))).toBe(false);
  });

  it('sem pendência devolve o MESMO objeto', () => {
    const cena = { textures: [textura('ok', B3, 'ok.png')], materials: [material('m', [{ slot: 'color', textureId: 'ok' }])] };
    expect(cenaEnviavel(cena)).toBe(cena);
    const vazia = { textures: [], materials: [material('m', undefined)] };
    expect(cenaEnviavel(vazia)).toBe(vazia);
  });

  it('tira as pendentes e os materiais voltam à cor, sem textures nem textureMapping', () => {
    const mapeamento = { scaleMeters: 0.7407, rotation: 0, offset: [0, 0], repeat: true } as unknown as SceneMaterial['textureMapping'];
    const pendente = material('comp_nogueira', [{ slot: 'color', textureId: 'proc-aa' }], { textureMapping: mapeamento, color: '#5c3c28' });
    const pronto = material('comp_corpo', [{ slot: 'color', textureId: 'ok' }], { textureMapping: mapeamento });
    const liso = material('liso', undefined);
    const cena = {
      textures: [textura('proc-aa', 'proc:comp_nogueira@1', 'proc-aa.png'), textura('ok', B3, 'ok.png')],
      materials: [pendente, pronto, liso],
      extra: 'preservado',
    };
    const saida = cenaEnviavel(cena);
    expect(saida.textures.map((t) => t.id)).toEqual(['ok']);
    expect(saida.materials[0]).toEqual({ id: 'comp_nogueira', name: 'comp_nogueira', color: '#5c3c28', gloss: 0.3, opacity: 1 });
    expect('textures' in saida.materials[0]!).toBe(false);
    expect('textureMapping' in saida.materials[0]!).toBe(false);
    expect(saida.materials[1]).toBe(pronto);
    expect(saida.materials[2]).toBe(liso);
    expect(saida.extra).toBe('preservado');
  });

  it('material com duas texturas perde só a pendente e mantém o mapeamento', () => {
    const mapeamento = { scaleMeters: 1, rotation: 0, offset: [0, 0], repeat: true } as unknown as SceneMaterial['textureMapping'];
    const m = material('m', [{ slot: 'color', textureId: 'ok' }, { slot: 'normal', textureId: 'https' }], { textureMapping: mapeamento });
    const saida = cenaEnviavel({ textures: [textura('ok', B3, 'ok.png'), textura('https', B3, 'https://x/N.jpg')], materials: [m] });
    expect(saida.materials[0]!.textures).toEqual([{ slot: 'color', textureId: 'ok' }]);
    expect(saida.materials[0]!.textureMapping).toBe(mapeamento);
    expect(saida.textures.map((t) => t.id)).toEqual(['ok']);
  });
});

describe('cenaEnviavel — referência pendurada', () => {
  it('material que cita textura que a cena não tem volta à cor (o sidecar recusaria a cena inteira)', () => {
    const mapeamento = { scaleMeters: 1, rotation: 0, offset: [0, 0], repeat: true } as unknown as SceneMaterial['textureMapping'];
    const pendurado = material('difusor', [{ slot: 'color', textureId: 'proc-inexistente' }], { textureMapping: mapeamento });
    const pronto = material('ok', [{ slot: 'color', textureId: 'ok' }]);
    const cena = { textures: [textura('ok', B3, 'ok.png')], materials: [pendurado, pronto] };
    const saida = cenaEnviavel(cena);
    expect(saida).not.toBe(cena);
    expect('textures' in saida.materials[0]!).toBe(false);
    expect('textureMapping' in saida.materials[0]!).toBe(false);
    expect(saida.materials[1]).toBe(pronto);
    expect(saida.textures.map((t) => t.id)).toEqual(['ok']);
  });
});
