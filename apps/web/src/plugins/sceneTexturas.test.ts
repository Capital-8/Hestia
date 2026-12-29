import { describe, expect, it } from 'vitest';
import { montarCatalogo } from '@hestia/io';
import type { Material } from '@hestia/model';
import { bytesDaTextura, texturasDoMaterial } from './sceneTexturas.ts';

const catalogo = montarCatalogo([
  { key: 'textures/Bricks003/Color.jpg', size: 1, etag: 'c1' },
  { key: 'textures/Bricks003/NormalDX.jpg', size: 1, etag: 'n1' },
]);
const base: Material = { id: 'm1', name: 'M', color: '#b9a98f', hatch: 'none', gloss: 0.2, opacity: 1, cost: 0, unit: 'm2' };
const comTextura = (imagemId: string): Material => ({ ...base, aparencia: { textura: { imagemId, escalaMetros: 0.5, rotacao: 90, deslocamento: [0.1, 0.2], repetir: true } } });

describe('texturas do material para o contrato de cena', () => {
  it('textura do catálogo vira slots, mapeamento em metros e SceneTexture com hash', () => {
    const r = texturasDoMaterial(comTextura('catalogo:Bricks003'), catalogo, 'https://x.dev')!;
    expect(r.campos.textures).toEqual([{ slot: 'color', textureId: 'Bricks003:color' }, { slot: 'normal', textureId: 'Bricks003:normal' }]);
    expect(r.campos.textureMapping).toEqual({ scaleMeters: 0.5, rotationDeg: 90, offsetMeters: [0.1, 0.2], repeat: true });
    expect(r.texturas).toEqual([
      { id: 'Bricks003:color', mime: 'image/jpeg', hash: 'c1', uri: 'https://x.dev/textures/Bricks003/Color.jpg', colorSpace: 'srgb' },
      { id: 'Bricks003:normal', mime: 'image/jpeg', hash: 'n1', uri: 'https://x.dev/textures/Bricks003/NormalDX.jpg', colorSpace: 'linear', normalConvention: 'dx' },
    ]);
  });
  it('mapa de normal do NormalDX vai com convenção dx; cor fica srgb e rugosidade fica linear sem convenção', () => {
    const cat = montarCatalogo([
      { key: 'textures/Brick002/Color.jpg', size: 1, etag: 'c2' },
      { key: 'textures/Brick002/NormalDX.jpg', size: 1, etag: 'n2' },
      { key: 'textures/Brick002/Roughness.jpg', size: 1, etag: 'r2' },
    ]);
    const r = texturasDoMaterial(comTextura('catalogo:Brick002'), cat, 'https://x.dev')!;
    const porId = Object.fromEntries(r.texturas.map((t) => [t.id, t]));
    expect(porId['Brick002:color']).toMatchObject({ colorSpace: 'srgb' });
    expect(porId['Brick002:color']).not.toHaveProperty('normalConvention');
    expect(porId['Brick002:normal']).toMatchObject({ colorSpace: 'linear', normalConvention: 'dx' });
    expect(porId['Brick002:roughness']).toMatchObject({ colorSpace: 'linear' });
    expect(porId['Brick002:roughness']).not.toHaveProperty('normalConvention');
  });
  it('sem textura, catálogo ainda não baixado, id fora do catálogo ou id de outro tipo: null', () => {
    expect(texturasDoMaterial(base, catalogo, 'https://x.dev')).toBeNull();
    expect(texturasDoMaterial(comTextura('catalogo:Bricks003'), null, 'https://x.dev')).toBeNull();
    expect(texturasDoMaterial(comTextura('catalogo:Nada999'), catalogo, 'https://x.dev')).toBeNull();
    expect(texturasDoMaterial(comTextura('zip:abc'), catalogo, 'https://x.dev')).toBeNull();
  });
});

describe('bytes de textura para suplementos', () => {
  const textura = { id: 'Bricks003:color', mime: 'image/jpeg', hash: 'c1', uri: 'https://x.dev/textures/Bricks003/Color.jpg' };
  it('baixa os bytes via fetch injetado e devolve mime + Uint8Array', async () => {
    const fetch = async () => ({ ok: true, status: 200, arrayBuffer: async () => new Uint8Array([1, 2, 3]).buffer });
    const r = await bytesDaTextura(textura, { fetch });
    expect(r).toEqual({ mime: 'image/jpeg', bytes: new Uint8Array([1, 2, 3]) });
  });
  it('URL não http(s), erro HTTP ou acima do limite devolvem null sem lançar', async () => {
    const ok = async () => ({ ok: true, status: 200, arrayBuffer: async () => new ArrayBuffer(10) });
    expect(await bytesDaTextura({ ...textura, uri: 'data:image/jpeg;base64,AA' }, { fetch: ok })).toBeNull();
    expect(await bytesDaTextura(textura, { fetch: async () => ({ ok: false, status: 404, arrayBuffer: async () => new ArrayBuffer(0) }) })).toBeNull();
    expect(await bytesDaTextura(textura, { fetch: ok, maxBytes: 4 })).toBeNull();
    expect(await bytesDaTextura(textura, { fetch: async () => { throw new Error('rede'); } })).toBeNull();
  });
});
