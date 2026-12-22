import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { SceneMaterial, SceneTexture } from '@hestia/plugin-api';
import { ProjectStore, createEmptyProject, makePlanta } from '@hestia/model';
import { conteudoDeVegetacao } from '@hestia/render';
import { cenaEnviavel, texturaEnviavel } from './cenaEnviavel.ts';
import {
  esquecerArmazemTexturas,
  prepararTexturas,
  temTexturaDeVegetacaoPendente,
  type DependenciasTexturas,
  type RespostaTextura,
} from './armazemTexturas.ts';

function projeto(): ProjectStore {
  const s = new ProjectStore(createEmptyProject('Vegetação'));
  s.exec({ type: 'addPlanta', planta: makePlanta({ id: 'p1', levelId: 'lv_0', especieId: 'ipe_amarelo', at: { x: 1, y: 1 }, altura: 8, copa: 6 }) });
  s.exec({ type: 'addPlanta', planta: makePlanta({ id: 'p2', levelId: 'lv_0', especieId: 'palmeira_imperial', at: { x: 5, y: 1 }, altura: 18, copa: 9 }) });
  s.exec({ type: 'addPlanta', planta: makePlanta({ id: 'p3', levelId: 'lv_0', especieId: 'clusia', at: { x: 9, y: 1 }, altura: 2, copa: 1.6 }) });
  return s;
}

function cenaDeVegetacao(store: ProjectStore): { textures: SceneTexture[]; materials: SceneMaterial[] } {
  const c = conteudoDeVegetacao(store.project);
  return {
    textures: c.textures as unknown as SceneTexture[],
    materials: c.materials as unknown as SceneMaterial[],
  };
}

function resposta(bytes: number[], status = 200): RespostaTextura {
  return {
    ok: status >= 200 && status < 300,
    status,
    headers: { get: () => null },
    arrayBuffer: async () => new Uint8Array(bytes).buffer,
  };
}

function blake3Fake(nome: string): string {
  const hex = Array.from(nome)
    .map((c) => c.charCodeAt(0).toString(16).padStart(2, '0'))
    .join('');
  return hex.padEnd(64, '0').slice(0, 64);
}

beforeEach(() => esquecerArmazemTexturas());
afterEach(() => esquecerArmazemTexturas());

describe('texturas locais de vegetação no render (prévia e captura)', () => {
  it('antes de materializar, a cena enviável fica com a cor média da textura; depois leva os mapas gravados e o fator branco', async () => {
    const cena = cenaDeVegetacao(projeto());
    expect(temTexturaDeVegetacaoPendente(cena)).toBe(true);

    // Primeiro envio: o sidecar recusaria o hash descritivo; as texturas saem e o material cai na cor da textura.
    const inicial = cenaEnviavel(cena);
    expect(inicial.textures).toEqual([]);
    const folhaIpeInicial = inicial.materials.find((m) => m.id === 'veg_ipe_amarelo_folha')!;
    expect(folhaIpeInicial.color).toBe('#445d21');
    expect(semCorTextura(folhaIpeInicial)).toBe(true);
    expect(folhaIpeInicial.textures).toBeUndefined();
    expect(folhaIpeInicial.textureMapping).toBeUndefined();

    const urls: string[] = [];
    const gravadas: string[] = [];
    const deps: DependenciasTexturas = {
      fetch: async (url) => {
        urls.push(url);
        return resposta([1, 2, 3, 4], 200);
      },
      gravarTextura: async (nome) => {
        gravadas.push(nome);
        return { caminho: `/cache/${nome}`, blake3: blake3Fake(nome) };
      },
      aviso: () => undefined,
    };
    const pronta = await prepararTexturas(cena, null, deps);
    expect(temTexturaDeVegetacaoPendente(pronta)).toBe(false);
    expect(urls).toContain('/texturas-vegetacao/folha_ipe.png');
    expect(urls).toContain('/texturas-vegetacao/casca_fissurada.jpg');
    expect(urls).toContain('/texturas-vegetacao/flor_ipe_amarelo.png');
    expect(urls).toContain('/texturas-vegetacao/foliolo_palmeira_imperial.png');
    expect(urls).toContain('/texturas-vegetacao/folha_clusia.png');
    expect(urls.every((u) => u.startsWith('/texturas-vegetacao/'))).toBe(true);
    expect(gravadas).toContain('veg_folha_ipe.png');
    expect(gravadas).toContain('veg_casca_fissurada.jpg');
    expect(pronta.textures.every((t) => texturaEnviavel(t))).toBe(true);
    expect(pronta.textures.every((t) => t.uri.startsWith('veg_'))).toBe(true);
    expect(pronta.textures.find((t) => t.id === 'tex:texturas-vegetacao/folha_ipe.png')).toMatchObject({
      uri: 'veg_folha_ipe.png',
      colorSpace: 'srgb',
    });

    // Com o mapa de cor materializado, o fator fica branco para não tingir a imagem.
    const folhaIpe = pronta.materials.find((m) => m.id === 'veg_ipe_amarelo_folha')!;
    expect(folhaIpe.color).toBe('#ffffff');
    expect(folhaIpe.textures?.map((t) => t.slot)).toEqual(['color', 'normal', 'roughness']);
    expect(pronta.materials.find((m) => m.id === 'veg_ipe_amarelo_casca')!.color).toBe('#ffffff');
    expect(pronta.materials.find((m) => m.id === 'veg_ipe_amarelo_flor')!.color).toBe('#ffffff');
    expect(pronta.materials.find((m) => m.id === 'veg_palmeira_imperial_folha')!.color).toBe('#ffffff');
    expect(pronta.materials.find((m) => m.id === 'veg_clusia_folha')!.color).toBe('#ffffff');
    expect(pronta.materials.find((m) => m.id === 'veg_ipe_amarelo_fruto')!.color).toBe('#2a182d');

    // A cena já com BLAKE3 e uri relativa é enviável sem remoção.
    expect(cenaEnviavel(pronta)).toBe(pronta);

    // Idempotente: não baixa nem grava de novo.
    const antesUrls = urls.length;
    const antesGravadas = gravadas.length;
    const segunda = await prepararTexturas(cena, null, deps);
    expect(urls.length).toBe(antesUrls);
    expect(gravadas.length).toBe(antesGravadas);
    expect(segunda).toEqual(pronta);
  });

  it('falha ao baixar uma textura remove só ela e mantém a cor de reserva, sem referência pendurada', async () => {
    const cena = cenaDeVegetacao(projeto());
    const avisos: string[] = [];
    const pronta = await prepararTexturas(cena, null, {
      fetch: async (url) => (url.includes('flor_ipe_amarelo.png') ? resposta([], 500) : resposta([9], 200)),
      gravarTextura: async (nome) => ({ caminho: `/cache/${nome}`, blake3: blake3Fake(nome) }),
      aviso: (m) => avisos.push(m),
    });
    expect(avisos.some((a) => a.includes('flor_ipe_amarelo.png'))).toBe(true);
    const removida = 'tex:texturas-vegetacao/flor_ipe_amarelo.png';
    expect(pronta.textures.some((t) => t.id === removida)).toBe(false);
    expect(pronta.materials.some((m) => m.textures?.some((t) => t.textureId === removida))).toBe(false);
    const flor = pronta.materials.find((m) => m.id === 'veg_ipe_amarelo_flor')!;
    expect(flor.color).toBe('#d5ab18');
    expect(semCorTextura(flor)).toBe(true);
    // As outras partes da mesma planta continuam com o mapa e o fator branco.
    expect(pronta.materials.find((m) => m.id === 'veg_ipe_amarelo_folha')!.color).toBe('#ffffff');
    expect(cenaEnviavel(pronta)).toBe(pronta);
  });
});

function semCorTextura(m: SceneMaterial): boolean {
  return !m.textures?.some((t) => t.slot === 'color');
}
