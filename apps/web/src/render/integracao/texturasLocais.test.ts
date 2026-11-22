/**
 * W8: ponte das texturas do catálogo para o sidecar. Nenhum teste usa rede nem Tauri: `fetch` e o
 * comando de gravação são simulados, e o que se verifica é o contrato (uri relativa, BLAKE3 devolvido,
 * remoção com aviso, cache da sessão e regressão sem catálogo).
 */

import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createEmptyProject, makeWall } from '@hestia/model';
import type { SceneContent, SceneMaterial, SceneTexture } from '@hestia/plugin-api';
import { buildSceneContent } from '../../plugins/sceneExport.ts';
import { URL_CATALOGO, URL_TEXTURAS } from '../../editor/texturasOnline.ts';
import {
  esquecerCacheTexturasLocais,
  nomeDaTexturaLocal,
  prepararTexturasParaSidecar,
  type RespostaTextura,
  type TexturaGravada,
} from './texturasLocais.ts';

const BLAKE3_A = `blake3:${'a'.repeat(64)}`;
const BLAKE3_B = `blake3:${'b'.repeat(64)}`;

function textura(id: string, uri: string, mime = 'image/jpeg', hash = `etag-${id}`): SceneTexture {
  return { id, mime, hash, uri };
}

function material(id: string, textureId: string | null): SceneMaterial {
  return {
    id,
    name: id,
    color: '#cc8844',
    gloss: 0.2,
    opacity: 1,
    ...(textureId
      ? {
          textures: [{ slot: 'color' as const, textureId }],
          textureMapping: { scaleMeters: 2, rotationDeg: 0, offsetMeters: [0, 0] as [number, number], repeat: true },
        }
      : {}),
  };
}

function conteudo(textures: SceneTexture[], materials: SceneMaterial[] = [material('m1', textures[0]?.id ?? null)]): SceneContent {
  return { projectName: 'P', entities: [], materials, textures };
}

function resposta(bytes: number[], status = 200, contentLength?: number): RespostaTextura {
  return {
    ok: status >= 200 && status < 300,
    status,
    headers: { get: (nome) => (nome.toLowerCase() === 'content-length' && contentLength !== undefined ? String(contentLength) : null) },
    arrayBuffer: async () => Uint8Array.from(bytes).buffer,
  };
}

function gravador() {
  const chamadas: Array<{ nome: string; bytes: Uint8Array }> = [];
  const gravar = async (nome: string, bytes: Uint8Array): Promise<TexturaGravada> => {
    chamadas.push({ nome, bytes });
    return { caminho: `/cache/texturas/${nome}`, blake3: nome.startsWith('Bricks') ? BLAKE3_A : BLAKE3_B };
  };
  return { chamadas, gravar };
}

let avisos: string[] = [];

beforeEach(() => {
  esquecerCacheTexturasLocais();
  avisos = [];
});

describe('prepararTexturasParaSidecar (W8)', () => {
  it('baixa dois mapas https e reescreve uri relativa + BLAKE3 do comando', async () => {
    const fetchFn = vi.fn(async (url: string) =>
      resposta(url.endsWith('.png') ? [1, 2, 3] : [9, 8, 7]),
    );
    const { chamadas, gravar } = gravador();
    const original = conteudo([
      textura('Bricks003:color', `${URL_TEXTURAS}/textures/Bricks003/Color.jpg`),
      textura('Piso001:color', `${URL_CATALOGO}/textures/Piso001/Color.png`, 'image/png'),
    ]);
    const pronto = await prepararTexturasParaSidecar(original, { fetch: fetchFn, gravarTextura: gravar, aviso: (m) => avisos.push(m) });

    expect(avisos).toEqual([]);
    expect(fetchFn).toHaveBeenCalledTimes(2);
    expect(pronto.textures.map((t) => [t.id, t.uri, t.hash])).toEqual([
      ['Bricks003:color', 'Bricks003_color.jpg', BLAKE3_A],
      ['Piso001:color', 'Piso001_color.png', BLAKE3_B],
    ]);
    expect(chamadas.map((c) => c.nome)).toEqual(['Bricks003_color.jpg', 'Piso001_color.png']);
    expect([...chamadas[0]!.bytes]).toEqual([9, 8, 7]);
    // O conteúdo de entrada não é mutado.
    expect(original.textures[0]!.uri).toBe(`${URL_TEXTURAS}/textures/Bricks003/Color.jpg`);
  });

  it('recusa host fora da lista sem chamar fetch e remove a textura com aviso', async () => {
    const fetchFn = vi.fn(async () => resposta([1]));
    const { gravar } = gravador();
    const pronto = await prepararTexturasParaSidecar(
      conteudo([textura('Mau:color', 'https://evil.example/textures/x.jpg')]),
      { fetch: fetchFn, gravarTextura: gravar, aviso: (m) => avisos.push(m) },
    );
    expect(fetchFn).not.toHaveBeenCalled();
    expect(pronto.textures).toEqual([]);
    expect(pronto.materials[0]!.textures).toBeUndefined();
    expect(pronto.materials[0]!.textureMapping).toBeUndefined();
    expect(avisos.join(' ')).toContain('evil.example');
  });

  it('fetch que falha remove a textura sem lançar e o material mantém o fator de cor', async () => {
    const fetchFn = vi.fn(async () => {
      throw new Error('sem conexão');
    });
    const { gravar } = gravador();
    const pronto = await prepararTexturasParaSidecar(
      conteudo([textura('Bricks003:color', `${URL_TEXTURAS}/textures/Bricks003/Color.jpg`)]),
      { fetch: fetchFn, gravarTextura: gravar, aviso: (m) => avisos.push(m) },
    );
    expect(pronto.textures).toEqual([]);
    expect(pronto.materials[0]).toEqual(material('m1', null));
    expect(pronto.materials[0]!.color).toBe('#cc8844');
    expect(avisos.join(' ')).toContain('indisponível');
  });

  it('a 2ª chamada com o mesmo textureId+etag não baixa nem grava de novo', async () => {
    const fetchFn = vi.fn(async () => resposta([4, 5, 6]));
    const { chamadas, gravar } = gravador();
    const deps = { fetch: fetchFn, gravarTextura: gravar, aviso: (m: string) => avisos.push(m) };
    const entrada = () => conteudo([textura('Bricks003:color', `${URL_TEXTURAS}/textures/Bricks003/Color.jpg`)]);
    const primeira = await prepararTexturasParaSidecar(entrada(), deps);
    const segunda = await prepararTexturasParaSidecar(entrada(), deps);
    expect(fetchFn).toHaveBeenCalledTimes(1);
    expect(chamadas).toHaveLength(1);
    expect(segunda.textures).toEqual(primeira.textures);
  });

  it('sem textura https devolve o mesmo conteúdo (regressão do comportamento atual)', async () => {
    const fetchFn = vi.fn(async () => resposta([1]));
    const { gravar } = gravador();
    const entrada = conteudo([textura('Local:color', 'textures/local.png', 'image/png', 'etag-local')]);
    const pronto = await prepararTexturasParaSidecar(entrada, { fetch: fetchFn, gravarTextura: gravar, aviso: (m) => avisos.push(m) });
    expect(pronto).toBe(entrada);
    expect(fetchFn).not.toHaveBeenCalled();
  });

  it('nome do arquivo sanitiza o id do catálogo e respeita o limite do comando', () => {
    expect(nomeDaTexturaLocal(textura('Bricks003:color', 'https://x/y.jpg'))).toBe('Bricks003_color.jpg');
    expect(nomeDaTexturaLocal(textura('Piso 01/Cor', 'https://x/y.png', 'image/png'))).toBe('Piso_01_Cor.png');
    expect(nomeDaTexturaLocal(textura('foo.', 'https://x/y.jpg'))).toBe('foo.jpg');
    const longo = nomeDaTexturaLocal(textura('a'.repeat(200), 'https://x/y.jpg'));
    expect(longo.length).toBe(120);
  });

  it('sem catálogo o contrato de cena continua idêntico ao comportamento atual', () => {
    const p = createEmptyProject();
    p.elements.w1 = { ...makeWall({ id: 'w1', typeId: 'wt_alv14', levelId: 'lv_0', a: { x: 0, y: 0 }, b: { x: 4, y: 0 } }), order: 1 };
    expect(buildSceneContent(p, null)).toEqual(buildSceneContent(p, null, { catalogo: null, base: '' }));
  });
});
