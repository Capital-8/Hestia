/**
 * Testes de abertura do render sem travar a interface (0.3.0):
 * - paridade bit a bit (BLAKE3 e PNG determinístico)
 * - reuso entre 2ª abertura e 2º projeto com os mesmos materiais (0 decodificações / 0 PNGs / 0 hashes novos)
 * - invalidação quando a receita/conteúdo muda
 * - chegada progressiva em lotes pequenos, visíveis primeiro, sem segurar o 1º frame
 * - cancelamento limpo ao fechar no meio da preparação
 */

import { afterEach, describe, expect, it, vi } from 'vitest';
import { createEmptyProject, makeWall } from '@hestia/model';
import { blake3Hex as modelBlake3Hex } from '@hestia/model';
import { blake3Hex as pluginBlake3Hex, type SceneSnapshot } from '@hestia/plugin-api';
import { codificarPngRgba } from '@hestia/render';
import { idTexturaProcedural, texturaProcedural } from '../../plugins/sceneTexturas.ts';
import { esquecerArmazemTexturas, hashDoContrato, lembrarTextura } from './armazemBase.ts';
import {
  ordenarTexturasPorPrioridade,
  prepararTexturas,
  resolverTexturasJaEmCache,
} from './armazemTexturas.ts';
import { prepararTexturasDaCena } from './aberturaQuente.ts';
import { cameraInicial } from '../camera/orbit.ts';

function criarCenaComProcedurais(nomes: string[], extras: { visivel?: boolean; ocultoIds?: string[] } = {}): SceneSnapshot {
  const textures = nomes.map((r) => texturaProcedural(r));
  const entities = nomes.map((_r, i) => ({
    id: `ent-${i}`,
    kind: 'wall' as const,
    name: `Parede ${i}`,
    visible: extras.ocultoIds?.includes(`ent-${i}`) ? false : (extras.visivel ?? true),
    transform: [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, i * 2, 0, 0, 1],
    materialId: `mat-${i}`,
    mesh: null,
  }));
  const materials = nomes.map((r, i) => ({
    id: `mat-${i}`,
    name: `Mat ${i}`,
    color: '#cccccc',
    roughness: 0.5,
    metallic: 0,
    textures: [{ slot: 'color' as const, textureId: idTexturaProcedural(r) }],
  }));
  return {
    contract: 'render-scene/1.2',
    projectId: 'proj-a',
    projectName: 'Proj A',
    revision: 1,
    units: 'm',
    axes: 'z-up',
    sceneHash: { algo: 'sha256', value: '0'.repeat(64) },
    entities,
    materials,
    textures,
    camera: cameraInicial(null),
    terrain: { planeFallback: { color: '#9d9c96', roughness: 0.95 } },
    overrides: {},
  } as unknown as SceneSnapshot;
}

describe('abertura do render 0.3.0', () => {
  afterEach(() => {
    esquecerArmazemTexturas();
    vi.restoreAllMocks();
  });

  it('paridade bit a bit de BLAKE3 e PNG determinístico entre model e plugin-api', () => {
    const rgba = new Uint8Array(64 * 64 * 4);
    for (let i = 0; i < rgba.length; i++) rgba[i] = (i * 37) & 0xff;
    const png1 = codificarPngRgba(64, 64, rgba);
    const png2 = codificarPngRgba(64, 64, rgba);
    expect(png1).toEqual(png2);
    expect(modelBlake3Hex(png1)).toBe(pluginBlake3Hex(png1));
  });

  it('resolverTexturasJaEmCache entrega materiais já resolvidos na 2ª abertura e em outro projeto com os mesmos materiais', async () => {
    const receitas = ['comp_carvalho', 'comp_branco', 'proc:brick:#aa4422:#cccccc'];
    const gravadas: string[] = [];
    const gravar = async (nome: string, bytes: Uint8Array) => {
      gravadas.push(nome);
      return { caminho: nome, blake3: pluginBlake3Hex(bytes) };
    };

    const cena1 = criarCenaComProcedurais(receitas);
    const pronta1 = await prepararTexturas(cena1, null, { gravarTextura: gravar });
    expect(gravadas).toHaveLength(3);
    expect(pronta1.textures.every((t) => t.hash.startsWith('blake3:'))).toBe(true);

    // 2ª abertura do mesmo projeto e outro projeto com os mesmos materiais: zero gravações e já resolvida na entrada.
    const cena2 = criarCenaComProcedurais(receitas);
    cena2.projectId = 'proj-b';
    const resolvidaNaMontagem = resolverTexturasJaEmCache(cena2);
    expect(resolvidaNaMontagem.textures.every((t) => t.hash.startsWith('blake3:'))).toBe(true);
    expect(gravadas).toHaveLength(3);

    // Alterar receita invalida a chave e recalcula só a nova.
    const cenaAlterada = criarCenaComProcedurais([...receitas, 'proc:brick:#112233:#eeeeee']);
    const resolvidaAlterada = resolverTexturasJaEmCache(cenaAlterada);
    const pendentes = resolvidaAlterada.textures.filter((t) => t.hash.startsWith('proc:'));
    expect(pendentes).toHaveLength(1);
    await prepararTexturas(resolvidaAlterada, null, { gravarTextura: gravar });
    expect(gravadas).toHaveLength(4);
    expect(typeof lembrarTextura).toBe('function');
  });

  it('ordena texturas visíveis (cor primeiro) antes de secundárias e ocultas', () => {
    const cena = criarCenaComProcedurais(['comp_carvalho', 'comp_branco', 'comp_marmore_escuro'], { ocultoIds: ['ent-0'] });
    // ent-1 tem mapa secundário (normal) em vez de cor
    cena.materials[1]!.textures = [{ slot: 'normal', textureId: cena.textures[1]!.id }];
    const ordenadas = ordenarTexturasPorPrioridade(cena);
    expect(ordenadas[0]!.id).toBe(cena.textures[2]!.id); // cor visível primeiro
    expect(ordenadas[1]!.id).toBe(cena.textures[1]!.id); // normal visível depois
    expect(ordenadas[2]!.id).toBe(cena.textures[0]!.id); // entidade oculta por último
  });

  it('publica texturas em lotes pequenos via parcial e aborta limpo ao cancelar', async () => {
    const receitas = [
      'comp_carvalho',
      'comp_branco',
      'comp_offwhite',
      'comp_porta',
      'comp_grafite',
      'comp_rodape',
      'comp_sage',
      'comp_calacatta',
      'comp_tampo',
      'comp_marmore_escuro',
      'comp_preto_sg',
      'comp_aco',
    ];
    const p = createEmptyProject();
    p.elements.w1 = { ...makeWall({ id: 'w1', typeId: 'wt_alv14', levelId: 'lv_0', a: { x: 0, y: 0 }, b: { x: 4, y: 0 } }), order: 1 };
    const cena = criarCenaComProcedurais(receitas);
    const lotes: number[] = [];
    const gravar = async (nome: string, bytes: Uint8Array) => {
      await new Promise((r) => setTimeout(r, 2));
      return { caminho: nome, blake3: pluginBlake3Hex(bytes) };
    };
    const final = await prepararTexturasDaCena(
      cena,
      p,
      (parcial) => {
        lotes.push(parcial.textures.filter((t) => t.hash.startsWith('blake3:')).length);
      },
      { gravarTextura: gravar, tamanhoLote: 4 },
    );
    expect(final.textures.every((t) => t.hash.startsWith('blake3:'))).toBe(true);
    // Recebeu mais de um envio incremental antes de todas as 12 estarem prontas.
    expect(lotes.length).toBeGreaterThanOrEqual(2);
    expect(lotes[0]!).toBeLessThan(12);

    // Cancelamento no meio não publica mais lotes e termina limpo.
    esquecerArmazemTexturas();
    const ac = new AbortController();
    const lotesCancelado: number[] = [];
    let gravadasAposAbort = 0;
    const gravarCancel = async (nome: string, bytes: Uint8Array) => {
      if (ac.signal.aborted) gravadasAposAbort += 1;
      await new Promise((r) => setTimeout(r, 5));
      if (!ac.signal.aborted) ac.abort();
      return { caminho: nome, blake3: pluginBlake3Hex(bytes) };
    };
    await prepararTexturasDaCena(
      criarCenaComProcedurais(receitas),
      p,
      (parcial) => {
        lotesCancelado.push(parcial.textures.length);
      },
      { gravarTextura: gravarCancel, tamanhoLote: 2, signal: ac.signal },
    );
    expect(lotesCancelado).toEqual([]);
    expect(gravadasAposAbort).toBe(0);
    expect(hashDoContrato('abc')).toBe('blake3:abc');
  });
});
