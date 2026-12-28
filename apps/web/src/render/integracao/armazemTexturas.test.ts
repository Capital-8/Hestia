/** B3.2: armazém por conteúdo, gravação única e índice `blake3 → nome`. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { bytesToBase64, type Project } from '@hestia/model';
import type { SceneMaterial, SceneTexture } from '@hestia/plugin-api';
import { URL_TEXTURAS } from '../../editor/texturasOnline.ts';
import { hashProvisorioDeProcedural, idTexturaProcedural, nomeTexturaProcedural } from '../../plugins/sceneTexturas.ts';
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
  resetarIpcTexturaBinario,
  temTexturaProceduralPendente,
  texturaNoArmazem,
} from './armazemTexturas.ts';

const BLAKE3_A = `blake3:${'a'.repeat(64)}`;
const BLAKE3_B = `blake3:${'b'.repeat(64)}`;

beforeEach(() => {
  esquecerArmazemTexturas();
  resetarIpcTexturaBinario();
});
afterEach(() => {
  delete (globalThis as { __TAURI__?: unknown }).__TAURI__;
  delete (globalThis as { __TAURI_INTERNALS__?: unknown }).__TAURI_INTERNALS__;
  delete (globalThis as { __HESTIA_TEXTURA_NATIVA__?: unknown }).__HESTIA_TEXTURA_NATIVA__;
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

describe('preparações simultâneas', () => {
  it('a mesma chave é gravada uma vez só, e uma falha não fica guardada', async () => {
    const gravar = vi.fn(async (nome: string) => { await new Promise((r) => setTimeout(r, 5)); return { caminho: nome, blake3: 'blake3:sim' }; });
    const pedir = (): Promise<unknown> => gravarNoArmazem('veg:sim', 'sim.png', Uint8Array.from([1]), gravar);
    const [a, b, c] = await Promise.all([pedir(), pedir(), pedir()]);
    expect(gravar).toHaveBeenCalledTimes(1);
    expect([b, c]).toEqual([a, a]);
    const falha = vi.fn(async () => { throw new Error('disco'); });
    await expect(gravarNoArmazem('veg:nao', 'n.png', Uint8Array.from([1]), falha)).rejects.toThrow('disco');
    await expect(gravarNoArmazem('veg:nao', 'n.png', Uint8Array.from([1]), gravar)).resolves.toBeTruthy();
  });
});

describe('gravarTexturaNoDesktop (único gravador)', () => {
  it('prefere render_gravar_textura_binario e devolve caminho + BLAKE3', async () => {
    const invoke = vi.fn(async () => ({ caminho: '/cache/texturas/a.jpg', blake3: BLAKE3_A }));
    (globalThis as { __TAURI__?: unknown }).__TAURI__ = { core: { invoke } };
    const payload = Uint8Array.from([7, 8]);
    await expect(gravarTexturaNoDesktop('a.jpg', payload)).resolves.toEqual({ caminho: '/cache/texturas/a.jpg', blake3: BLAKE3_A });
    expect(invoke).toHaveBeenCalledWith('render_gravar_textura_binario', payload, { headers: { 'x-tex-name': 'a.jpg' } });
  });

  it('cai para render_gravar_textura (base64) quando o comando binário falha', async () => {
    const invoke = vi.fn(async (cmd: string) => {
      if (cmd === 'render_gravar_textura_binario') throw new Error('comando ausente');
      return { caminho: '/cache/texturas/a.jpg', blake3: BLAKE3_A };
    });
    (globalThis as { __TAURI__?: unknown }).__TAURI__ = { core: { invoke } };
    await expect(gravarTexturaNoDesktop('a.jpg', Uint8Array.from([7, 8]))).resolves.toEqual({ caminho: '/cache/texturas/a.jpg', blake3: BLAKE3_A });
    expect(invoke).toHaveBeenLastCalledWith('render_gravar_textura', { nome: 'a.jpg', dados: 'Bwg=' });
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

  it('procedural: dois materiais com o mesmo acabamento geram e gravam UMA vez (B3.5)', async () => {
    const receita = 'comp_carvalho';
    const id = idTexturaProcedural(receita);
    const nome = nomeTexturaProcedural(receita);
    const gravar = vi.fn(async (n: string) => ({ caminho: `/cache/${n}`, blake3: `blake3:${'d'.repeat(64)}` }));
    const conteudo = {
      textures: [{ id, mime: 'image/png' as const, hash: hashProvisorioDeProcedural(receita), uri: nome, colorSpace: 'srgb' as const }],
      materials: [
        { id: 'a', name: 'a', color: '#c9a176', gloss: 0.4, opacity: 1, textures: [{ slot: 'color' as const, textureId: id }], textureMapping: { scaleMeters: 1 / 1.35, rotationDeg: 0, offsetMeters: [0, 0] as [number, number], repeat: true } },
        { id: 'b', name: 'b', color: '#c9a176', gloss: 0.4, opacity: 1, textures: [{ slot: 'color' as const, textureId: id }], textureMapping: { scaleMeters: 1 / 1.35, rotationDeg: 0, offsetMeters: [0, 0] as [number, number], repeat: true } },
      ],
    };
    expect(temTexturaProceduralPendente(conteudo)).toBe(true);
    const pronto = await prepararTexturas(conteudo, null, { gravarTextura: gravar, aviso: () => undefined });
    expect(gravar).toHaveBeenCalledTimes(1);
    expect(gravar).toHaveBeenCalledWith(nome, expect.any(Uint8Array));
    expect(pronto.textures).toEqual([{ id, mime: 'image/png', hash: `blake3:${'d'.repeat(64)}`, uri: nome, colorSpace: 'srgb' }]);
    // Tint neutro: o PNG já traz a cor do acabamento (o 3D faz `corFinal = 0xffffff` com mapa de cor).
    expect(pronto.materials.map((m) => m.color)).toEqual(['#ffffff', '#ffffff']);
    expect(temTexturaProceduralPendente(pronto)).toBe(false);

    // Idempotente: a mesma receita não gera nem grava de novo.
    const deNovo = await prepararTexturas(conteudo, null, { gravarTextura: gravar, aviso: () => undefined });
    expect(gravar).toHaveBeenCalledTimes(1);
    expect(deNovo.textures).toEqual(pronto.textures);
  });

  it('só relevo e rugosidade: a cor do material fica (asfalto não vira branco)', async () => {
    const mapa = (receita: string) => ({ id: idTexturaProcedural(receita), mime: 'image/png' as const, hash: hashProvisorioDeProcedural(receita), uri: nomeTexturaProcedural(receita), colorSpace: 'linear' as const });
    const cor = mapa('comp_carvalho');
    const relevo = mapa('comp_nogueira');
    const base = { gloss: 0.1, opacity: 1, textureMapping: { scaleMeters: 0.6, rotationDeg: 0, offsetMeters: [0, 0] as [number, number], repeat: true } };
    const conteudo = {
      textures: [cor, relevo],
      materials: [
        { ...base, id: 'asfalto', name: 'Asfalto', color: '#4a4b4e', textures: [{ slot: 'normal' as const, textureId: relevo.id }, { slot: 'roughness' as const, textureId: relevo.id }] },
        { ...base, id: 'madeira', name: 'Madeira', color: '#c9a176', textures: [{ slot: 'color' as const, textureId: cor.id }, { slot: 'normal' as const, textureId: relevo.id }] },
      ],
    };
    const gravar = vi.fn(async (n: string) => ({ caminho: `/cache/${n}`, blake3: `blake3:${'e'.repeat(64)}` }));
    const pronto = await prepararTexturas(conteudo, null, { gravarTextura: gravar, aviso: () => undefined });
    expect(gravar).toHaveBeenCalledTimes(2);
    expect(pronto.materials.map((m) => m.color)).toEqual(['#4a4b4e', '#ffffff']);
  });

  it('acabamento sem procedural continua na cor (nada a preparar)', async () => {
    const conteudo = { textures: [], materials: [material('comp_cimento', [])] };
    expect(await prepararTexturas(conteudo, null)).toBe(conteudo);
  });

  it('basica: sem decodificador → cor + aviso procedural_falhou uma única vez, sem lançar', async () => {
    const receita = 'basica:Wood022';
    const id = idTexturaProcedural(receita);
    const conteudo = {
      textures: [{ id, mime: 'image/png' as const, hash: hashProvisorioDeProcedural(receita), uri: nomeTexturaProcedural(receita), colorSpace: 'srgb' as const }],
      materials: [{ id: 'mat_carvalho_claro', name: 'Carvalho', color: '#ceaa74', gloss: 0.4, opacity: 1, textures: [{ slot: 'color' as const, textureId: id }], textureMapping: { scaleMeters: 1.2, rotationDeg: 0, offsetMeters: [0, 0] as [number, number], repeat: true } }],
    };
    const textos: string[] = [];
    const avisos: Array<{ codigo: string; textureId?: string; materialId?: string }> = [];
    const deps = {
      decodificarWebp: async () => null,
      aviso: (m: string) => textos.push(m),
      avisoEstruturado: (a: { codigo: string; textureId?: string; materialId?: string }) => avisos.push(a),
    };
    const pronto = await prepararTexturas(conteudo, null, deps);
    expect(pronto.textures).toEqual([]);
    expect(pronto.materials[0]).toEqual({ id: 'mat_carvalho_claro', name: 'Carvalho', color: '#ceaa74', gloss: 0.4, opacity: 1 });
    expect(avisos).toEqual([{ codigo: 'procedural_falhou', textureId: id, materialId: 'mat_carvalho_claro', detalhe: 'textura procedural basica:Wood022 indisponível: sem decodificador WebP (só no webview)' }]);
    // A segunda montagem da cena não repete o aviso na sessão.
    await prepararTexturas(conteudo, null, deps);
    expect(textos).toHaveLength(1);
  });

  it('procedural acima de 8192 px: dimensao_acima_do_limite e o material volta à cor', async () => {
    const receita = 'basica:Grande';
    const id = idTexturaProcedural(receita);
    const avisos: Array<{ codigo: string }> = [];
    const conteudo = {
      textures: [{ id, mime: 'image/png' as const, hash: hashProvisorioDeProcedural(receita), uri: nomeTexturaProcedural(receita), colorSpace: 'srgb' as const }],
      materials: [{ id: 'm', name: 'm', color: '#123456', gloss: 0.2, opacity: 1, textures: [{ slot: 'color' as const, textureId: id }], textureMapping: { scaleMeters: 1, rotationDeg: 0, offsetMeters: [0, 0] as [number, number], repeat: true } }],
    };
    const pronto = await prepararTexturas(conteudo, null, {
      decodificarWebp: async () => ({ largura: 8193, altura: 1, rgba: new Uint8Array(8193 * 4) }),
      aviso: () => undefined,
      avisoEstruturado: (a) => avisos.push(a),
      gravarTextura: async () => {
        throw new Error('não deveria gravar');
      },
    });
    expect(avisos).toEqual([{ codigo: 'dimensao_acima_do_limite', textureId: id, materialId: 'm', detalhe: 'textura procedural basica:Grande: 8193×1 acima de 8192 px de lado' }]);
    expect(pronto.textures).toEqual([]);
    expect(pronto.materials[0]!.color).toBe('#123456');
    expect(pronto.materials[0]!.textures).toBeUndefined();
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

describe('prepararTexturas nativo com fallback automático', () => {
  it('resolve vegetação e basica: em lote preservando image/webp e neutralizando cor', async () => {
    const receita = 'basica:Wood022';
    const idBasica = idTexturaProcedural(receita);
    const idVeg = 'tex:texturas-vegetacao/folha_ipe.png';
    const conteudo = {
      textures: [
        { id: idBasica, mime: 'image/png' as const, hash: hashProvisorioDeProcedural(receita), uri: nomeTexturaProcedural(receita), colorSpace: 'srgb' as const },
        { id: idVeg, mime: 'image/png' as const, hash: 'estudio:folha_ipe', uri: 'texturas-vegetacao/folha_ipe.png', colorSpace: 'srgb' as const },
      ],
      materials: [
        { id: 'm_wood', name: 'Wood', color: '#aa7744', gloss: 0.3, opacity: 1, textures: [{ slot: 'color' as const, textureId: idBasica }] },
        { id: 'm_leaf', name: 'Leaf', color: '#336622', gloss: 0.2, opacity: 1, textures: [{ slot: 'color' as const, textureId: idVeg }] },
      ],
    };
    const prepararNativas = vi.fn(async () => [
      { id: idBasica, ok: true, uri: 'texturas-basicas/Wood022.webp', mime: 'image/webp', hash: BLAKE3_A },
      { id: idVeg, ok: true, uri: 'texturas-vegetacao/folha_ipe.png', mime: 'image/png', hash: BLAKE3_B },
    ]);
    const pronto = await prepararTexturas(conteudo, null, { prepararNativas, aviso: () => undefined });
    expect(prepararNativas).toHaveBeenCalledTimes(1);
    expect(pronto.textures.find((t) => t.id === idBasica)).toMatchObject({ uri: 'texturas-basicas/Wood022.webp', mime: 'image/webp', hash: BLAKE3_A });
    expect(pronto.textures.find((t) => t.id === idVeg)).toMatchObject({ uri: 'texturas-vegetacao/folha_ipe.png', mime: 'image/png', hash: BLAKE3_B });
    expect(pronto.materials[0]!.color).toBe('#ffffff');
    expect(pronto.materials[1]!.color).toBe('#ffffff');
  });

  it('fallback parcial e total quando o comando nativo falha no meio do lote', async () => {
    const receita = 'basica:Stone01';
    const idBasica = idTexturaProcedural(receita);
    const idVeg = 'tex:texturas-vegetacao/casca.jpg';
    const conteudo = {
      textures: [
        { id: idBasica, mime: 'image/png' as const, hash: hashProvisorioDeProcedural(receita), uri: nomeTexturaProcedural(receita), colorSpace: 'srgb' as const },
        { id: idVeg, mime: 'image/jpeg' as const, hash: 'estudio:casca', uri: 'texturas-vegetacao/casca.jpg', colorSpace: 'srgb' as const },
      ],
      materials: [
        { id: 'm_stone', name: 'Stone', color: '#888888', gloss: 0.2, opacity: 1, textures: [{ slot: 'color' as const, textureId: idBasica }] },
        { id: 'm_bark', name: 'Bark', color: '#554433', gloss: 0.2, opacity: 1, textures: [{ slot: 'color' as const, textureId: idVeg }] },
      ],
    };
    const gravar = vi.fn(async (nome: string) => ({ caminho: `/cache/${nome}`, blake3: BLAKE3_A }));
    const fetchFake = vi.fn(async () => resposta([1, 2, 3], 200));
    const avisos: string[] = [];
    const pronto = await prepararTexturas(conteudo, null, {
      prepararNativas: async () => [
        { id: idVeg, ok: true, uri: 'texturas-vegetacao/casca.jpg', mime: 'image/jpeg', hash: BLAKE3_B },
        { id: idBasica, ok: false, erro: 'ausente no disco' },
      ],
      decodificarWebp: async () => ({ largura: 1, altura: 1, rgba: new Uint8Array([10, 20, 30, 255]) }),
      gravarTextura: gravar,
      fetch: fetchFake,
      aviso: (m) => avisos.push(m),
    });
    // Vegetação veio do nativo (fetch não foi chamado); basica: caiu no fallback TS e gravou PNG!
    expect(fetchFake).not.toHaveBeenCalled();
    expect(gravar).toHaveBeenCalledTimes(1);
    expect(pronto.textures.find((t) => t.id === idVeg)).toMatchObject({ uri: 'texturas-vegetacao/casca.jpg', hash: BLAKE3_B });
    expect(pronto.textures.find((t) => t.id === idBasica)).toMatchObject({ mime: 'image/png', hash: BLAKE3_A });

    // Falha total (exceção no meio): também cai sem lançar para o caminho TS.
    esquecerArmazemTexturas();
    const avisos2: string[] = [];
    const pronto2 = await prepararTexturas(conteudo, null, {
      prepararNativas: async () => {
        throw new Error('ipc caiu');
      },
      decodificarWebp: async () => ({ largura: 1, altura: 1, rgba: new Uint8Array([10, 20, 30, 255]) }),
      gravarTextura: gravar,
      fetch: fetchFake,
      aviso: (m) => avisos2.push(m),
    });
    expect(avisos2.some((m) => m.includes('ipc caiu'))).toBe(true);
    expect(pronto2.textures).toHaveLength(2);
    expect(fetchFake).toHaveBeenCalledTimes(1);
  });

  it('material só com normal/roughness procedural preserva a cor original (sem virar #ffffff)', async () => {
    const rNorm = 'basica:Metal032_NormalGL';
    const rRough = 'basica:Metal032_Roughness';
    const idNorm = idTexturaProcedural(rNorm);
    const idRough = idTexturaProcedural(rRough);
    const conteudo = {
      textures: [
        { id: idNorm, mime: 'image/png' as const, hash: hashProvisorioDeProcedural(rNorm), uri: nomeTexturaProcedural(rNorm), colorSpace: 'linear' as const, normalConvention: 'gl' as const },
        { id: idRough, mime: 'image/png' as const, hash: hashProvisorioDeProcedural(rRough), uri: nomeTexturaProcedural(rRough), colorSpace: 'linear' as const },
      ],
      materials: [
        {
          id: 'mat_aluminio_preto',
          name: 'Alumínio Preto',
          color: '#282c32',
          gloss: 0.66,
          opacity: 1,
          metalness: 0.94,
          textures: [
            { slot: 'normal' as const, textureId: idNorm },
            { slot: 'roughness' as const, textureId: idRough },
          ],
        },
      ],
    };
    const gravar = vi.fn(async (nome: string) => ({ caminho: `/cache/${nome}`, blake3: BLAKE3_A }));
    const pronto = await prepararTexturas(conteudo, null, {
      decodificarWebp: async () => ({ largura: 1, altura: 1, rgba: new Uint8Array([128, 128, 255, 255]) }),
      gravarTextura: gravar,
      aviso: () => undefined,
    });
    expect(pronto.materials[0]!.color).toBe('#282c32');
  });
});
