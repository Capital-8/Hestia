/** B3.2: armazém por conteúdo, gravação única e índice `blake3 → nome`. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { bytesToBase64, type Project } from '@hestia/model';
import type { SceneMaterial, SceneTexture } from '@hestia/plugin-api';
import { URL_TEXTURAS } from '../../editor/texturasOnline.ts';
import {
  chaveDaEmbutida,
  chaveDaProcedural,
  chaveDoCatalogo,
  esquecerArmazemTexturas,
  esquecerTexturasDoCatalogo,
  esquecerTexturasEmbutidas,
  gravarNoArmazem,
  gravarTexturaNoDesktop,
  lembrarTextura,
  nomePorBlake3,
  prepararTexturas,
  texturaNoArmazem,
} from './armazemTexturas.ts';

const BLAKE3_A = `blake3:${'a'.repeat(64)}`;
const BLAKE3_B = `blake3:${'b'.repeat(64)}`;

beforeEach(() => esquecerArmazemTexturas());
afterEach(() => {
  delete (globalThis as { __TAURI__?: unknown }).__TAURI__;
  delete (globalThis as { __TAURI_INTERNALS__?: unknown }).__TAURI_INTERNALS__;
});

describe('chaves por conteúdo', () => {
  it('catálogo por textureId + ETag, embutida por SHA-256, procedural por receita + versão', () => {
    expect(chaveDoCatalogo('Bricks003:color', 'etag-7')).toBe('cat:Bricks003:color|etag-7');
    expect(chaveDaEmbutida('AB12CD')).toBe('emb:ab12cd');
    expect(chaveDaProcedural('comp_carvalho', 3)).toBe('proc:comp_carvalho@3');
  });
});

describe('gravarNoArmazem', () => {
  it('a mesma chave grava uma única vez e a segunda chamada devolve o valor guardado', async () => {
    const gravar = vi.fn(async (nome: string) => ({ caminho: `/cache/${nome}`, blake3: BLAKE3_A }));
    const chave = chaveDoCatalogo('Bricks003:color', 'etag-7');
    const primeira = await gravarNoArmazem(chave, 'Bricks003_color.jpg', Uint8Array.from([1, 2, 3]), gravar);
    const segunda = await gravarNoArmazem(chave, 'Bricks003_color.jpg', Uint8Array.from([1, 2, 3]), gravar);
    expect(gravar).toHaveBeenCalledTimes(1);
    expect(primeira).toEqual({ nome: 'Bricks003_color.jpg', blake3: BLAKE3_A });
    expect(segunda).toBe(primeira);
    expect(texturaNoArmazem(chave)).toEqual({ nome: 'Bricks003_color.jpg', blake3: BLAKE3_A });
  });

  it('dois ids com os mesmos bytes compartilham o nome do primeiro arquivo', async () => {
    const gravar = vi.fn(async (nome: string) => ({ caminho: `/cache/${nome}`, blake3: BLAKE3_A }));
    const a = await gravarNoArmazem(chaveDaEmbutida('aa'), 'bloco-aa.png', Uint8Array.from([9]), gravar);
    const b = await gravarNoArmazem(chaveDaEmbutida('bb'), 'bloco-bb.png', Uint8Array.from([9]), gravar);
    expect(a.nome).toBe('bloco-aa.png');
    expect(b).toEqual({ nome: 'bloco-aa.png', blake3: BLAKE3_A });
    expect(nomePorBlake3(BLAKE3_A)).toBe('bloco-aa.png');
  });

  it('gravação que falha não registra nada', async () => {
    const chave = chaveDaEmbutida('cc');
    await expect(
      gravarNoArmazem(chave, 'bloco-cc.png', Uint8Array.from([1]), async () => {
        throw new Error('disco cheio');
      }),
    ).rejects.toThrow('disco cheio');
    expect(texturaNoArmazem(chave)).toBeUndefined();
  });
});

describe('esquecimento por namespace', () => {
  it('catálogo/procedural e embutidas são esquecidos separadamente', () => {
    lembrarTextura(chaveDoCatalogo('a', 'e'), { nome: 'a.jpg', blake3: BLAKE3_A });
    lembrarTextura(chaveDaProcedural('comp_carvalho', 1), { nome: 'comp_carvalho.png', blake3: BLAKE3_B });
    lembrarTextura(chaveDaEmbutida('dd'), { nome: 'bloco-dd.png', blake3: 'blake3:dd' });

    esquecerTexturasDoCatalogo();
    expect(texturaNoArmazem(chaveDoCatalogo('a', 'e'))).toBeUndefined();
    expect(texturaNoArmazem(chaveDaProcedural('comp_carvalho', 1))).toBeUndefined();
    expect(texturaNoArmazem(chaveDaEmbutida('dd'))).toBeDefined();

    esquecerTexturasEmbutidas();
    expect(texturaNoArmazem(chaveDaEmbutida('dd'))).toBeUndefined();
  });

  it('o índice blake3 → nome sobrevive ao esquecimento de uma chave e volta a crescer', () => {
    lembrarTextura(chaveDaEmbutida('ee'), { nome: 'bloco-ee.png', blake3: 'blake3:ee' });
    esquecerTexturasEmbutidas();
    expect(nomePorBlake3('blake3:ee')).toBe('bloco-ee.png');
    esquecerArmazemTexturas();
    expect(nomePorBlake3('blake3:ee')).toBeUndefined();
  });
});

describe('gravarTexturaNoDesktop (único gravador)', () => {
  it('usa render_gravar_textura e devolve caminho + BLAKE3', async () => {
    const invoke = vi.fn(async () => ({ caminho: '/cache/texturas/a.jpg', blake3: BLAKE3_A }));
    (globalThis as { __TAURI__?: unknown }).__TAURI__ = { core: { invoke } };
    await expect(gravarTexturaNoDesktop('a.jpg', Uint8Array.from([7, 8]))).resolves.toEqual({ caminho: '/cache/texturas/a.jpg', blake3: BLAKE3_A });
    expect(invoke).toHaveBeenCalledWith('render_gravar_textura', { nome: 'a.jpg', bytes: [7, 8] });
  });

  it('sem o app desktop lança; resposta sem caminho/blake3 também', async () => {
    await expect(gravarTexturaNoDesktop('a.jpg', Uint8Array.from([1]))).rejects.toThrow('app desktop');
    (globalThis as { __TAURI_INTERNALS__?: unknown }).__TAURI_INTERNALS__ = { invoke: async () => ({ caminho: '/x' }) };
    await expect(gravarTexturaNoDesktop('a.jpg', Uint8Array.from([1]))).rejects.toThrow('caminho/blake3');
  });
});

// ── B3.3: prepararTexturas único ────────────────────────────────────────────────────────────────────────────────────

const SHA = 'ab12'.repeat(16);
const ID_BLOCO = `bloco-${SHA.slice(0, 32)}`;
const BYTES_BLOCO = Uint8Array.from([137, 80, 78, 71, 1, 2, 3, 4]);

function textura(id: string, uri: string, mime = 'image/jpeg', hash = `etag-${id}`): SceneTexture {
  return { id, mime, hash, uri };
}

function material(id: string, textureIds: string[]): SceneMaterial {
  return {
    id,
    name: id,
    color: '#cc8844',
    gloss: 0.2,
    opacity: 1,
    ...(textureIds.length > 0
      ? {
          textures: textureIds.map((textureId) => ({ slot: 'color' as const, textureId })),
          textureMapping: { scaleMeters: 2, rotationDeg: 0, offsetMeters: [0, 0] as [number, number], repeat: true },
        }
      : {}),
  };
}

function resposta(bytes: number[], status = 200, contentLength?: number) {
  return {
    ok: status >= 200 && status < 300,
    status,
    headers: { get: (nome: string) => (nome.toLowerCase() === 'content-length' && contentLength !== undefined ? String(contentLength) : null) },
    arrayBuffer: async () => Uint8Array.from(bytes).buffer,
  };
}

function projetoComBloco(): Project {
  return {
    materials: { fm1: { id: 'fm1', name: 'Madeira', color: '#8b5a2b' } },
    furniture: { assets: { fa1: { id: 'fa1', textures: [{ fileName: 'x.png', mime: 'image/png', bytes: bytesToBase64(BYTES_BLOCO), sha256: SHA, byteLength: BYTES_BLOCO.length }] } } },
  } as unknown as Project;
}

describe('prepararTexturas (único)', () => {
  it('a mesma textura pedida por dois materiais grava uma única vez', async () => {
    const gravar = vi.fn(async (nome: string) => ({ caminho: `/cache/${nome}`, blake3: BLAKE3_A }));
    const conteudo = {
      textures: [textura('Bricks003:color', `${URL_TEXTURAS}/textures/Bricks003/Color.jpg`)],
      materials: [material('m1', ['Bricks003:color']), material('m2', ['Bricks003:color'])],
    };
    const pronto = await prepararTexturas(conteudo, null, { fetch: async () => resposta([1, 2, 3]), gravarTextura: gravar, aviso: () => undefined });
    expect(gravar).toHaveBeenCalledTimes(1);
    expect(pronto.textures).toEqual([{ id: 'Bricks003:color', mime: 'image/jpeg', hash: BLAKE3_A, uri: 'Bricks003_color.jpg' }]);
    expect(pronto.materials.map((m) => m.textures)).toEqual([[{ slot: 'color', textureId: 'Bricks003:color' }], [{ slot: 'color', textureId: 'Bricks003:color' }]]);
  });

  it('prepara catálogo e embutidas na mesma chamada, com uma gravação por textura', async () => {
    const chamadas: string[] = [];
    const gravar = vi.fn(async (nome: string) => {
      chamadas.push(nome);
      return { caminho: `/cache/${nome}`, blake3: nome.startsWith('bloco-') ? `blake3:${'c'.repeat(64)}` : BLAKE3_A };
    });
    const conteudo = {
      textures: [textura(ID_BLOCO, `${ID_BLOCO}.png`, 'image/png', `sha256:${SHA}`), textura('Bricks003:color', `${URL_TEXTURAS}/textures/Bricks003/Color.jpg`)],
      materials: [material('fm1#ds', [ID_BLOCO]), material('m1', ['Bricks003:color'])],
    };
    const pronto = await prepararTexturas(conteudo, projetoComBloco(), { fetch: async () => resposta([4, 5, 6]), gravarTextura: gravar, aviso: () => undefined });
    expect(chamadas).toEqual([`${ID_BLOCO}.png`, 'Bricks003_color.jpg']);
    expect(pronto.textures).toEqual([
      { id: ID_BLOCO, mime: 'image/png', hash: `blake3:${'c'.repeat(64)}`, uri: `${ID_BLOCO}.png` },
      { id: 'Bricks003:color', mime: 'image/jpeg', hash: BLAKE3_A, uri: 'Bricks003_color.jpg' },
    ]);
  });

  it('idempotente: a segunda chamada não baixa nem grava de novo e a saída é igual', async () => {
    const fetchFn = vi.fn(async () => resposta([7, 8]));
    const gravar = vi.fn(async (nome: string) => ({ caminho: `/cache/${nome}`, blake3: BLAKE3_B }));
    const deps = { fetch: fetchFn, gravarTextura: gravar, aviso: () => undefined };
    const entrada = () => ({ textures: [textura('Bricks003:color', `${URL_TEXTURAS}/textures/Bricks003/Color.jpg`)], materials: [material('m1', ['Bricks003:color'])] });
    const primeira = await prepararTexturas(entrada(), null, deps);
    const segunda = await prepararTexturas(entrada(), null, deps);
    expect(fetchFn).toHaveBeenCalledTimes(1);
    expect(gravar).toHaveBeenCalledTimes(1);
    expect(segunda).toEqual(primeira);
  });

  it('sem nada a preparar devolve o próprio objeto', async () => {
    const conteudo = { textures: [], materials: [] };
    expect(await prepararTexturas(conteudo, null)).toBe(conteudo);
    expect(await prepararTexturas(conteudo, projetoComBloco())).toBe(conteudo);
  });

  it('aviso repetido na sessão chama a saída uma única vez (texto e estruturado)', async () => {
    const textos: string[] = [];
    const estruturados: string[] = [];
    const deps = {
      fetch: async () => resposta([1]),
      gravarTextura: async (nome: string) => ({ caminho: `/cache/${nome}`, blake3: BLAKE3_A }),
      aviso: (m: string) => textos.push(m),
      avisoEstruturado: (a: { codigo: string }) => estruturados.push(a.codigo),
    };
    const entrada = () => ({ textures: [textura('Mau:color', 'https://evil.example/x.jpg')], materials: [material('m1', ['Mau:color'])] });
    await prepararTexturas(entrada(), null, deps);
    await prepararTexturas(entrada(), null, deps);
    expect(textos).toEqual(['textura Mau:color: host evil.example fora da lista do catálogo']);
    expect(estruturados).toEqual(['host_nao_permitido']);
  });

  it('33 554 433 bytes declarados → acima_do_limite e a textura sai do conteúdo', async () => {
    const avisos: Array<{ codigo: string; textureId?: string }> = [];
    const conteudo = { textures: [textura('Grande:color', `${URL_TEXTURAS}/x.jpg`)], materials: [material('m1', ['Grande:color'])] };
    const pronto = await prepararTexturas(conteudo, null, {
      fetch: async () => resposta([1], 200, 33554433),
      gravarTextura: async () => {
        throw new Error('não deveria gravar');
      },
      aviso: () => undefined,
      avisoEstruturado: (a) => avisos.push(a),
    });
    expect(avisos).toEqual([{ codigo: 'acima_do_limite', textureId: 'Grande:color', materialId: 'm1', detalhe: 'textura Grande:color: 33554433 bytes acima do limite de 33554432' }]);
    expect(pronto.textures).toEqual([]);
    expect(pronto.materials[0]).toEqual({ id: 'm1', name: 'm1', color: '#cc8844', gloss: 0.2, opacity: 1 });
  });
});
