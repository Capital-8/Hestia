/** W9: blocos (móveis) no contrato de cena do render: uma malha por definição, uma entidade por instância, textura embutida. */
import { describe, expect, it } from 'vitest';
import { ProjectStore, buildFurnitureAsset, createEmptyProject, mat4Det3, type Furniture, type FurnitureImportInput } from '@hestia/model';
import { buildSceneContent } from './sceneExport.ts';
import { TEXTURA_BLOCOS_ORCAMENTO_BYTES, custoDecodificadoDeTextura, hashProvisorioDeBloco, idTexturaDeBloco, nomeTexturaDeBloco, type AvisoTexturaBloco } from './sceneBlocos.ts';
import { cubo, png2x2 } from './testBlocos.ts';

/** Esta suíte prova as texturas EMBUTIDAS do bloco; `procedurais:false` isola as `basica:` do projeto padrão (B3.6). */
const SEM_PROCEDURAIS = { catalogo: null, base: '', procedurais: false } as const;

function entrada(extra: { semUv?: boolean; sizeM?: [number, number] } = {}): FurnitureImportInput {
  const def = cubo();
  if (extra.semUv) def.uvs = new Float32Array(0);
  return {
    name: 'Cubo',
    sourceFileName: 'cubo.glb',
    sourceFormat: 'glb',
    recenter: false,
    defs: [def],
    materials: [{ name: 'Madeira', color: [0.5, 0.25, 0.125], opacity: 1, category: 'wood', textureIndex: 0, sizeM: extra.sizeM ?? [0.5, 0.5], roughness: 0.6 }],
    textures: [{ fileName: 'x.png', mime: 'image/png', bytes: png2x2(), width: 2, height: 2 }],
  };
}

const inst = (id: string, extra: Partial<Furniture>): Omit<Furniture, 'order'> => ({
  id, kind: 'furniture', assetId: 'fa1', levelId: '', x: 0, y: 0, z: 0, rotation: 0, scale: 1, mirrored: false, name: id, ...extra,
});

function projeto(input: FurnitureImportInput, ajusta?: (p: ReturnType<typeof createEmptyProject>) => void) {
  const p0 = createEmptyProject();
  const level = p0.levels[0]!.id;
  const store = new ProjectStore(p0);
  store.exec({ type: 'addFurnitureAsset', asset: buildFurnitureAsset(input, 'fa1') });
  store.exec({ type: 'addFurniture', furniture: inst('f1', { levelId: level, x: 1, y: 2, z: 0 }) });
  store.exec({ type: 'addFurniture', furniture: inst('f2', { levelId: level, x: 3, y: 0, z: 0.5, mirrored: true }) });
  const p = structuredClone(store.project);
  ajusta?.(p);
  return p;
}

/** `-0` → `0` para comparar matrizes com `toEqual`. */
const limpa = (m: number[]): number[] => m.map((v) => v + 0);

describe('blocos no contrato de cena (W9)', () => {
  it('cubo com PNG 2×2 e 2 instâncias: 1 malha com uvs, 2 entidades com transform literal, 1 textura, material com slot color', () => {
    const p = projeto(entrada());
    const c = buildSceneContent(p, null, SEM_PROCEDURAIS);
    const blocos = c.entities.filter((e) => e.kind === 'furniture');
    expect(blocos.map((e) => e.id)).toEqual(['f1', 'f2']);
    // uma malha só (mesmo hash e mesmo objeto), com 24 vértices e UVs já na convenção do contrato (origem no canto
    // superior esquerdo, sem inversão na exportação)
    const [a, b] = [blocos[0]!.mesh!, blocos[1]!.mesh!];
    expect(a.hash).toMatch(/^blake3:[0-9a-f]{64}$/);
    expect(b.hash).toBe(a.hash);
    expect(a.vertexCount).toBe(24);
    expect(a.indexCount).toBe(36);
    expect(a.uvs).toHaveLength(48);
    expect(a.uvs!.slice(0, 8)).toEqual([0, 0, 1, 0, 1, 1, 0, 1]);
    expect(a.normals).toHaveLength(72);
    // transforms literais: f1 em (1,2,0); f2 espelhada em X, em (3,0,0,5)
    expect(limpa(blocos[0]!.transform)).toEqual([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 1, 2, 0, 1]);
    expect(limpa(blocos[1]!.transform)).toEqual([-1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 3, 0, 0.5, 1]);
    expect(mat4Det3(blocos[0]!.transform)).toBe(1);
    expect(mat4Det3(blocos[1]!.transform)).toBe(-1); // o sidecar inverte o enrolamento (det < 0)
    // textura embutida
    const asset = p.furniture!.assets.fa1!;
    const tex = asset.textures[0]!;
    expect(c.textures).toHaveLength(1);
    const t = c.textures[0]!;
    expect(t.id).toBe(`bloco-${tex.sha256.slice(0, 32)}`);
    expect(t.uri).toBe(`bloco-${tex.sha256.slice(0, 32)}.png`);
    expect(t.hash).toBe(`sha256:${tex.sha256}`);
    expect(t.mime).toBe('image/png');
    expect(t.colorSpace).toBe('srgb');
    expect(idTexturaDeBloco(tex)).toBe(t.id);
    expect(nomeTexturaDeBloco(tex)).toBe(t.uri);
    expect(hashProvisorioDeBloco(tex)).toBe(t.hash);
    // material com slot color, UV da malha, fator branco, escala física do sizeM
    const fm = asset.materials[0]!;
    const m = c.materials.find((x) => x.id === fm.id)!;
    expect(m.textures).toEqual([{ slot: 'color', textureId: t.id }]);
    expect(m.uvSource).toBe('mesh');
    expect(m.color).toBe('#ffffff');
    expect(m.textureMapping).toEqual({ scaleMeters: 0.5, rotationDeg: 0, offsetMeters: [0, 0], repeat: true });
    expect(m.gloss).toBeCloseTo(0.4, 6);
    expect(a.groups).toEqual([{ start: 0, count: 36, materialId: fm.id }]);
  });

  it('o resolver do host troca o hash provisório pelo BLAKE3 e a uri gravados', () => {
    const p = projeto(entrada());
    const sha = p.furniture!.assets.fa1!.textures[0]!.sha256;
    const c = buildSceneContent(p, null, SEM_PROCEDURAIS, { resolver: (s) => (s === sha ? { uri: 'bloco-x.png', hash: 'blake3:' + 'ab'.repeat(32) } : undefined) });
    expect(c.textures[0]).toMatchObject({ uri: 'bloco-x.png', hash: 'blake3:' + 'ab'.repeat(32) });
  });

  it('useEmbeddedTexture:false não envia textura e mantém a cor do material', () => {
    const p = projeto(entrada(), (q) => {
      q.furniture!.assets.fa1!.materials[0]!.useEmbeddedTexture = false;
    });
    const c = buildSceneContent(p, null, SEM_PROCEDURAIS);
    expect(c.textures).toEqual([]);
    const fm = p.furniture!.assets.fa1!.materials[0]!;
    const m = c.materials.find((x) => x.id === fm.id)!;
    expect(m.textures).toBeUndefined();
    expect(m.uvSource).toBeUndefined();
    expect(m.color).toBe(fm.color);
    expect(c.entities.filter((e) => e.kind === 'furniture')).toHaveLength(2);
  });

  it('textura ausente (índice inválido) cai na cor sem lançar', () => {
    const p = projeto(entrada(), (q) => {
      q.furniture!.assets.fa1!.materials[0]!.textureIndex = 7;
    });
    const c = buildSceneContent(p, null, SEM_PROCEDURAIS);
    expect(c.textures).toEqual([]);
    const fm = p.furniture!.assets.fa1!.materials[0]!;
    expect(c.materials.find((x) => x.id === fm.id)!.color).toBe(fm.color);
  });

  it('blocos: false (plugins/web) não envia a textura embutida, só a geometria', () => {
    const c = buildSceneContent(projeto(entrada()), null, SEM_PROCEDURAIS, false);
    expect(c.textures).toEqual([]);
    expect(c.entities.filter((e) => e.kind === 'furniture').map((e) => e.mesh?.vertexCount)).toEqual([24, 24]);
  });

  it('definição sem UVs usa a variante só de cor (sem textura) e não exporta uvs', () => {
    const p = projeto(entrada({ semUv: true }));
    const c = buildSceneContent(p, null, SEM_PROCEDURAIS);
    const fm = p.furniture!.assets.fa1!.materials[0]!;
    const mesh = c.entities.find((e) => e.id === 'f1')!.mesh!;
    expect(mesh.uvs).toBeUndefined();
    expect(mesh.groups[0]!.materialId).toBe(`${fm.id}#nu`);
    const v = c.materials.find((x) => x.id === `${fm.id}#nu`)!;
    expect(v.textures).toBeUndefined();
    expect(v.color).toBe(fm.color);
  });

  it('bloco sem malha desenhável ou sem asset continua como entidade sem geometria', () => {
    const p = projeto(entrada(), (q) => {
      delete q.furniture!.assets.fa1;
    });
    const c = buildSceneContent(p, null, SEM_PROCEDURAIS);
    const blocos = c.entities.filter((e) => e.kind === 'furniture');
    expect(blocos.map((e) => [e.id, e.mesh])).toEqual([['f1', null], ['f2', null]]);
  });
});

describe('limites das texturas embutidas (W9): fora do limite cai na cor, com aviso estruturado, sem lançar', () => {
  const avisos = (p: ReturnType<typeof projeto>, extra: { orcamentoBytes?: number } = {}) => {
    const lista: AvisoTexturaBloco[] = [];
    const c = buildSceneContent(p, null, SEM_PROCEDURAIS, { aviso: (a) => lista.push(a), ...extra });
    return { c, lista };
  };
  const corDoMaterial = (c: ReturnType<typeof buildSceneContent>, p: ReturnType<typeof projeto>) => c.materials.find((m) => m.id === p.furniture!.assets.fa1!.materials[0]!.id)!;

  it('custo decodificado literal: RGBA + mips = largura × altura × 4 × 4/3', () => {
    const t = (width: number, height: number) => ({ width, height, byteLength: 100 }) as Parameters<typeof custoDecodificadoDeTextura>[0];
    expect(custoDecodificadoDeTextura(t(2, 2))).toBe(22);
    expect(custoDecodificadoDeTextura(t(1024, 1024))).toBe(5592406);
    expect(custoDecodificadoDeTextura({ byteLength: 1000 } as Parameters<typeof custoDecodificadoDeTextura>[0])).toBe(8000);
    expect(TEXTURA_BLOCOS_ORCAMENTO_BYTES).toBe(268435456);
  });

  it('textura de 33 MiB não é enviada: material na cor, geometria intacta, aviso acima_do_limite', () => {
    const p = projeto(entrada(), (q) => {
      q.furniture!.assets.fa1!.textures[0]!.byteLength = 33 * 1024 * 1024;
    });
    const { c, lista } = avisos(p);
    const fm = p.furniture!.assets.fa1!.materials[0]!;
    expect(c.textures).toEqual([]);
    expect(corDoMaterial(c, p).textures).toBeUndefined();
    expect(corDoMaterial(c, p).color).toBe(fm.color);
    expect(c.entities.filter((e) => e.kind === 'furniture').map((e) => e.mesh?.vertexCount)).toEqual([24, 24]);
    expect(lista).toHaveLength(1);
    expect(lista[0]).toMatchObject({ codigo: 'acima_do_limite', materialId: fm.id });
    expect(lista[0]!.textureId).toMatch(/^bloco-[0-9a-f]{32}$/);
  });

  it('exatamente 32 MiB ainda vale', () => {
    const p = projeto(entrada(), (q) => {
      q.furniture!.assets.fa1!.textures[0]!.byteLength = 32 * 1024 * 1024;
    });
    const { c, lista } = avisos(p);
    expect(c.textures).toHaveLength(1);
    expect(lista).toEqual([]);
  });

  it('lado acima de 8192 px (o sidecar recusaria a cena): cai na cor, aviso dimensao_acima_do_limite', () => {
    const p = projeto(entrada(), (q) => {
      q.furniture!.assets.fa1!.textures[0]!.width = 8193;
    });
    const { c, lista } = avisos(p);
    expect(c.textures).toEqual([]);
    expect(lista.map((a) => a.codigo)).toEqual(['dimensao_acima_do_limite']);
  });

  it('formato inválido (mime ou SHA-256) e índice inexistente: cor + aviso, sem lançar', () => {
    const webp = projeto(entrada(), (q) => {
      (q.furniture!.assets.fa1!.textures[0] as { mime: string }).mime = 'image/webp';
    });
    expect(avisos(webp).lista.map((a) => a.codigo)).toEqual(['formato_invalido']);
    expect(avisos(webp).c.textures).toEqual([]);
    const semSha = projeto(entrada(), (q) => {
      q.furniture!.assets.fa1!.textures[0]!.sha256 = 'xyz';
    });
    expect(avisos(semSha).lista.map((a) => a.codigo)).toEqual(['formato_invalido']);
    const indice = projeto(entrada(), (q) => {
      q.furniture!.assets.fa1!.materials[0]!.textureIndex = 7;
    });
    const r = avisos(indice);
    expect(r.lista.map((a) => a.codigo)).toEqual(['indice_invalido']);
    expect(corDoMaterial(r.c, indice).color).toBe(indice.furniture!.assets.fa1!.materials[0]!.color);
  });

  it('useEmbeddedTexture:false é escolha do usuário: sem aviso', () => {
    const p = projeto(entrada(), (q) => {
      q.furniture!.assets.fa1!.materials[0]!.useEmbeddedTexture = false;
    });
    expect(avisos(p).lista).toEqual([]);
  });

  it('um aviso que lança não derruba a cena', () => {
    const p = projeto(entrada(), (q) => {
      q.furniture!.assets.fa1!.textures[0]!.byteLength = 33 * 1024 * 1024;
    });
    expect(() =>
      buildSceneContent(p, null, SEM_PROCEDURAIS, {
        aviso: () => {
          throw new Error('UI quebrou');
        },
      }),
    ).not.toThrow();
  });

  it('orçamento total: o bloco mais repetido fica com a textura, o outro volta à cor com aviso orcamento_excedido', () => {
    const p = projeto(entrada());
    // segundo bloco com textura distinta, 1 instância (o primeiro tem 2)
    const outro = buildFurnitureAsset({ ...entrada(), name: 'Outro', textures: [{ fileName: 'y.png', mime: 'image/png', bytes: png2x2([10, 200, 10, 255], [200, 10, 200, 255]), width: 2, height: 2 }] }, 'fa2');
    const st = new ProjectStore(p);
    st.exec({ type: 'addFurnitureAsset', asset: outro });
    st.exec({ type: 'addFurniture', furniture: inst('f3', { assetId: 'fa2', levelId: p.levels[0]!.id, x: 5 }) });
    const q = structuredClone(st.project);
    // cada textura 2×2 custa 22 bytes: o teto de 22 só comporta uma
    const { c, lista } = avisos(q, { orcamentoBytes: 22 });
    expect(c.textures).toHaveLength(1);
    expect(c.textures[0]!.id).toBe(idTexturaDeBloco(q.furniture!.assets.fa1!.textures[0]!));
    expect(lista).toHaveLength(1);
    expect(lista[0]).toMatchObject({ codigo: 'orcamento_excedido', textureId: idTexturaDeBloco(outro.textures[0]!) });
    const matOutro = c.materials.find((m) => m.id === outro.materials[0]!.id)!;
    expect(matOutro.id).not.toBe(q.furniture!.assets.fa1!.materials[0]!.id);
    expect(matOutro.textures).toBeUndefined();
    expect(matOutro.color).toBe(outro.materials[0]!.color);
    // com orçamento folgado, as duas seguem
    expect(avisos(q).c.textures).toHaveLength(2);
    expect(avisos(q).lista).toEqual([]);
  });
});
