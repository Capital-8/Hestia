/**
 * B2.1/B2.2 — modelo único de material: forma canônica, chave de conteúdo, `paraSceneMaterial` e os três adaptadores.
 * Valores literais de `docs/render/MATERIAL-UNICO.md §1` (canônica e hashes travados) e §4 (sobreposição).
 */
import { describe, expect, it } from 'vitest';
import {
  MAPEAMENTO_PADRAO,
  aplicarSobreposicao,
  canonico,
  chaveDeConteudo,
  deMaterialDeBloco,
  deMaterialDeComponente,
  deMaterialDoProjeto,
  paraSceneMaterial,
  type MaterialUnico,
} from './materialUnico.ts';
import type { FurnitureAsset, FurnitureMaterial } from './furniture/types.ts';
import type { Material } from './types.ts';

const unico = (p: Partial<MaterialUnico> = {}): MaterialUnico => ({
  nome: 'Material',
  cor: '#ff0000',
  gloss: 0.5,
  metal: 0,
  opacidade: 1,
  duplaFace: false,
  normalEscala: 1,
  texturas: {},
  mapeamento: { ...MAPEAMENTO_PADRAO },
  proveniencia: 'cor-simples',
  ...p,
});

describe('B2.1 — forma canônica e chave de conteúdo (valores travados da §1)', () => {
  it('cor/gloss/metal/opacidade: canônica literal e chave 8168754991c3', () => {
    expect(canonico(unico())).toBe('{"cor":"#ff0000","gloss":0.5,"metal":0,"opacidade":1}');
    expect(chaveDeConteudo(unico())).toBe('8168754991c3');
  });

  it('duplaFace:true entra na canônica (chave d913375f4ae6)', () => {
    expect(canonico(unico({ duplaFace: true }))).toBe('{"cor":"#ff0000","duplaFace":true,"gloss":0.5,"metal":0,"opacidade":1}');
    expect(chaveDeConteudo(unico({ duplaFace: true }))).toBe('d913375f4ae6');
  });

  it('vidro fumê sobre cinza: {"#5f6368", gloss 0.5, opacidade 0.55} → 871c2915d9d3', () => {
    expect(canonico(unico({ cor: '#5f6368', opacidade: 0.55 }))).toBe('{"cor":"#5f6368","gloss":0.5,"metal":0,"opacidade":0.55}');
    expect(chaveDeConteudo(unico({ cor: '#5f6368', opacidade: 0.55 }))).toBe('871c2915d9d3');
  });

  it('números arredondados a 4 casas: gloss 0.50004 tem a mesma chave de 0.5', () => {
    expect(chaveDeConteudo(unico({ gloss: 0.50004 }))).toBe('8168754991c3');
    expect(canonico(unico({ gloss: 0.50004 }))).toBe('{"cor":"#ff0000","gloss":0.5,"metal":0,"opacidade":1}');
  });

  it('nome e proveniencia não entram; rugosidade e emissivo entram e as chaves ficam em ordem alfabética', () => {
    const a = unico();
    const b = unico({ nome: 'Outro nome', proveniencia: 'catalogo' });
    expect(canonico(b)).toBe(canonico(a));
    expect(canonico(unico({ rugosidade: 0.2 }))).toBe('{"cor":"#ff0000","gloss":0.5,"metal":0,"opacidade":1,"rugosidade":0.2}');
    expect(canonico(unico({ emissivo: { cor: '#00ff00', forca: 2 } }))).toBe(
      '{"cor":"#ff0000","emissivo":{"cor":"#00ff00","forca":2},"gloss":0.5,"metal":0,"opacidade":1}',
    );
  });

  it('texturas vazias omitem também o mapeamento; com textura, os dois entram (chaves ordenadas)', () => {
    expect(canonico(unico())).not.toContain('mapeamento');
    const comTextura = unico({
      texturas: { cor: { fonte: { tipo: 'catalogo', imagemId: 'catalogo:Bricks003' } } },
      mapeamento: { modo: 'planar-mundo', sizeM: 0.5, rotacaoGraus: 90, deslocamentoM: [0.1, 0.2], repetir: true },
    });
    expect(canonico(comTextura)).toBe(
      '{"cor":"#ff0000","gloss":0.5,"mapeamento":{"deslocamentoM":[0.1,0.2],"modo":"planar-mundo","repetir":true,"rotacaoGraus":90,"sizeM":0.5},"metal":0,"opacidade":1,"texturas":{"cor":{"fonte":{"imagemId":"catalogo:Bricks003","tipo":"catalogo"}}}}',
    );
  });
});

describe('B2.1 — paraSceneMaterial', () => {
  it('mapeia os nomes do contrato e não emite chaves extras (metal 0 omite metalness)', () => {
    expect(paraSceneMaterial('mat_a', unico())).toEqual({ id: 'mat_a', name: 'Material', color: '#ff0000', gloss: 0.5, opacity: 1 });
  });

  it('metal vira metalness; metal 0 é omitido como no W9j (ausente = 0 no contrato)', () => {
    expect(paraSceneMaterial('m', unico({ metal: 0.72 }))).toEqual({ id: 'm', name: 'Material', color: '#ff0000', gloss: 0.5, opacity: 1, metalness: 0.72 });
    expect('metalness' in paraSceneMaterial('m', unico({ metal: 0 }))).toBe(false);
  });

  it('rugosidade explícita vira gloss = 1 − rugosidade (0,2 → 0,8), grampeado em 0..1', () => {
    expect(paraSceneMaterial('m', unico({ gloss: 0.9, rugosidade: 0.2 })).gloss).toBe(0.8);
    expect(paraSceneMaterial('m', unico({ rugosidade: 1.5 })).gloss).toBe(0);
  });

  it('W48: opacidade < 1 vira alphaMode blend; opaco não emite a chave', () => {
    expect(paraSceneMaterial('m', unico({ opacidade: 0.55 }))).toEqual({
      id: 'm',
      name: 'Material',
      color: '#ff0000',
      gloss: 0.5,
      opacity: 0.55,
      alphaMode: 'blend',
    });
    expect('alphaMode' in paraSceneMaterial('m', unico())).toBe(false);
  });

  it('duplaFace → doubleSided; normalEscala fora de 1 → normalScale', () => {
    expect(paraSceneMaterial('m', unico({ duplaFace: true, normalEscala: 0.8 }))).toMatchObject({ doubleSided: true, normalScale: 0.8 });
    const s = paraSceneMaterial('m', unico());
    expect('doubleSided' in s).toBe(false);
    expect('normalScale' in s).toBe(false);
  });

  it('textura embutida leva a cor do fator para branco e uvSource mesh; planar não emite uvSource', () => {
    const embutida = unico({
      texturas: { cor: { fonte: { tipo: 'embutida', sha256: 'ab'.repeat(32) } } },
      mapeamento: { modo: 'uv-da-malha', sizeM: 0.5, rotacaoGraus: 0, deslocamentoM: [0, 0], repetir: true },
    });
    expect(paraSceneMaterial('m', embutida)).toEqual({ id: 'm', name: 'Material', color: '#ffffff', gloss: 0.5, opacity: 1, uvSource: 'mesh' });
    const catalogo = unico({ texturas: { cor: { fonte: { tipo: 'catalogo', imagemId: 'catalogo:Bricks003' } } } });
    expect(paraSceneMaterial('m', catalogo).color).toBe('#ff0000');
    expect('uvSource' in paraSceneMaterial('m', catalogo)).toBe(false);
  });
});

const aco: Material = { id: 'meu', name: 'Aço escovado', color: '#b9bec4', hatch: 'none', gloss: 0.5, opacity: 1, cost: 0, unit: 'm2' };

describe('B2.2 — adaptadores', () => {
  it('Material do projeto: cor/gloss/opacidade; aparencia.rugosidade e metal entram como no 3D (W9j)', () => {
    const u = deMaterialDoProjeto({ ...aco, aparencia: { rugosidade: 0.2, metal: 0.9 } });
    expect(u).toMatchObject({ nome: 'Aço escovado', cor: '#b9bec4', gloss: 0.5, rugosidade: 0.2, metal: 0.9, opacidade: 1, duplaFace: false, normalEscala: 1 });
    // Saída do W9j (gloss = 1 − 0,2 = 0,8; metalness 0,9) + W55: aço escovado ganha anisotropia 0,7.
    expect(paraSceneMaterial('meu', u)).toEqual({
      id: 'meu',
      name: 'Aço escovado',
      color: '#b9bec4',
      gloss: 0.8,
      opacity: 1,
      metalness: 0.9,
      anisotropy: { strength: 0.7, rotationDeg: 0 },
    });
  });

  it('Material do projeto com textura de catálogo: ref + mapeamento planar em metros e proveniência catálogo', () => {
    const u = deMaterialDoProjeto({ ...aco, aparencia: { textura: { imagemId: 'catalogo:Bricks003', escalaMetros: 0.5, rotacao: 90, deslocamento: [0.1, 0.2], repetir: true } } });
    expect(u.texturas).toEqual({ cor: { fonte: { tipo: 'catalogo', imagemId: 'catalogo:Bricks003' } } });
    expect(u.mapeamento).toEqual({ modo: 'planar-mundo', sizeM: 0.5, rotacaoGraus: 90, deslocamentoM: [0.1, 0.2], repetir: true });
    expect(u.proveniencia).toBe('catalogo');
    expect(deMaterialDoProjeto({ ...aco, aparencia: { textura: { imagemId: 'proc:tijolo', escalaMetros: 1, rotacao: 0, deslocamento: [0, 0], repetir: true } } }).proveniencia).toBe('procedural');
  });

  it('sem aparencia: sem rugosidade, metal 1 para aço (W50), sem texturas', () => {
    const u = deMaterialDoProjeto(aco);
    expect('rugosidade' in u).toBe(false);
    expect(u.metal).toBe(1);
    expect(u.texturas).toEqual({});
    expect(u.proveniencia).toBe('cor-simples');
  });

  it('W50: categoria metal sem aparencia ⇒ metal 1; dielétrico continua 0; aparencia.metal explícito manda', () => {
    expect(deMaterialDoProjeto({ ...aco, id: 'mat_aco', name: 'Aço' }).metal).toBe(1);
    expect(deMaterialDoProjeto({ ...aco, id: 'mat_aluminio', name: 'Alumínio' }).metal).toBe(1);
    expect(deMaterialDoProjeto({ ...aco, id: 'mat_tinta', name: 'Tinta branca' }).metal).toBe(0);
    expect(deMaterialDoProjeto({ ...aco, id: 'mat_madeira', name: 'Madeira' }).metal).toBe(0);
    // Espelho declara 0,95 na biblioteca; o explícito vence o padrão da categoria.
    expect(deMaterialDoProjeto({ ...aco, id: 'mat_espelho_prata', name: 'Espelho Prata', aparencia: { metal: 0.95 } }).metal).toBe(0.95);
    // `category` explícita (blocos/biblioteca) também vale, mesmo com nome neutro.
    expect(deMaterialDoProjeto({ ...aco, id: 'mat_x', name: 'Metal escovado', category: 'metal' }).metal).toBe(1);
  });

  it('componente: mesma leitura, proveniência procedural quando não há textura', () => {
    const u = deMaterialDeComponente({ ...aco, id: 'comp_corpo', name: 'Corpo', color: '#c9a176', gloss: 0.25 });
    expect(u).toMatchObject({ cor: '#c9a176', gloss: 0.25, metal: 0, proveniencia: 'procedural' });
  });

  it('bloco: gloss = 1 − roughness (padrão 0,1), metallic > 0 vira metal e a embutida é uv-da-malha', () => {
    const asset = {
      textures: [{ fileName: 'x.png', mime: 'image/png', bytes: '', sha256: 'AB'.repeat(32), byteLength: 1 }],
    } as unknown as FurnitureAsset;
    const fm: FurnitureMaterial = { id: 'fm_a', name: 'Madeira', color: '#804020', opacity: 1, category: 'wood', textureIndex: 0, sizeM: [0.5, 0.5], roughness: 0.6, metallic: 0.4, useEmbeddedTexture: true };
    const u = deMaterialDeBloco(asset, fm);
    expect(u).toMatchObject({ nome: 'Madeira', cor: '#804020', gloss: 0.4, metal: 0.4, opacidade: 1, duplaFace: false, proveniencia: 'embutida' });
    expect(u.texturas).toEqual({ cor: { fonte: { tipo: 'embutida', sha256: 'ab'.repeat(32) } } });
    expect(u.mapeamento).toEqual({ modo: 'uv-da-malha', sizeM: 0.5, rotacaoGraus: 0, deslocamentoM: [0, 0], repetir: true });
    // Sem roughness → gloss 0,1; useEmbeddedTexture:false → sem textura.
    const sem: FurnitureMaterial = { ...fm, roughness: undefined, metallic: undefined, useEmbeddedTexture: false };
    const v = deMaterialDeBloco(asset, sem);
    expect(v.gloss).toBe(0.1);
    expect(v.metal).toBe(0);
    expect(v.texturas).toEqual({});
  });
});

describe('B2.1 — aplicarSobreposicao (§4)', () => {
  it('aplica cor, gloss, metal e opacidade grampeando em 0..1, sem mutar a entrada', () => {
    const base = unico({ cor: '#808080', gloss: 0.5 });
    const congelado = JSON.stringify(base);
    const o = aplicarSobreposicao(base, { tipo: 'ajuste', cor: '#ff0000', gloss: 1.4, metal: -0.2, opacidade: 0.55 });
    expect(o).toMatchObject({ cor: '#ff0000', gloss: 1, metal: 0, opacidade: 0.55 });
    expect(JSON.stringify(base)).toBe(congelado);
  });

  it('cor fora de #rrggbb é ignorada; mapeamento é mesclado campo a campo', () => {
    const base = unico({ cor: '#808080', mapeamento: { modo: 'planar-mundo', sizeM: 0.5, rotacaoGraus: 0, deslocamentoM: [0, 0], repetir: true } });
    const o = aplicarSobreposicao(base, { tipo: 'ajuste', cor: 'vermelho', mapeamento: { sizeM: 2, rotacaoGraus: 45 } });
    expect(o.cor).toBe('#808080');
    expect(o.mapeamento).toEqual({ modo: 'planar-mundo', sizeM: 2, rotacaoGraus: 45, deslocamentoM: [0, 0], repetir: true });
  });

  it('texturas: põe, e null remove; textura do usuário recalcula a proveniência', () => {
    const base = unico({ texturas: { cor: { fonte: { tipo: 'catalogo', imagemId: 'catalogo:Bricks003' } } }, proveniencia: 'catalogo' });
    const comUsuario = aplicarSobreposicao(base, { tipo: 'ajuste', texturas: { normal: { tipo: 'usuario', sha256: 'CD'.repeat(32) } } });
    expect(comUsuario.texturas.normal).toEqual({ fonte: { tipo: 'usuario', sha256: 'cd'.repeat(32) } });
    expect(comUsuario.texturas.cor).toEqual({ fonte: { tipo: 'catalogo', imagemId: 'catalogo:Bricks003' } });
    expect(comUsuario.proveniencia).toBe('usuario');
    const semCor = aplicarSobreposicao(base, { tipo: 'ajuste', texturas: { cor: null } });
    expect(semCor.texturas.cor).toBeUndefined();
    expect(semCor.proveniencia).toBe('catalogo');
  });

  it('ref não é aplicada aqui (o resolvedor troca o material inteiro) e a entrada segue intacta', () => {
    const base = unico({ cor: '#808080' });
    expect(aplicarSobreposicao(base, { tipo: 'ref' } as unknown as Parameters<typeof aplicarSobreposicao>[1])).toBe(base);
  });

  it('a canônica da sobreposição de cor é a da §1 (chave 8168754991c3)', () => {
    const o = aplicarSobreposicao(unico({ cor: '#808080', gloss: 0.5 }), { tipo: 'ajuste', cor: '#ff0000' });
    expect(chaveDeConteudo(o)).toBe('8168754991c3');
  });
});
