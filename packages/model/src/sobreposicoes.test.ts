/**
 * W9o/B4.1 — tipos e normalização das sobreposições por instância (`docs/render/MATERIAL-UNICO.md §4`).
 * Valores literais: nada aqui é calculado pelo código testado, exceto os slots derivados do hash (helper coberto à parte).
 */
import { describe, expect, it } from 'vitest';
import {
  SCHEMA_VERSION,
  createEmptyProject,
  migrateProject,
  normalizarMapaSobreposicoes,
  normalizarSobreposicao,
  normalizarSobreposicoes,
  parseSlot,
  slotDeBloco,
  slotDeComponente,
  type Component,
  type Furniture,
} from './index.ts';

const movel = (extra: Partial<Omit<Furniture, 'order'>> = {}): Furniture => ({
  id: 'f1',
  kind: 'furniture',
  assetId: 'fa1',
  levelId: 'lv_0',
  x: 1,
  y: 2,
  z: 0,
  rotation: 0,
  scale: 1,
  mirrored: false,
  name: 'Mesa',
  order: 1,
  ...extra,
});

describe('W9o — identidade estável do slot', () => {
  it('bloco: b:<12 hex do contentHash>:<índice>; componente: c:<material do grupo>', () => {
    expect(slotDeBloco({ contentHash: 'abcdef0123456789abcdef' }, 0)).toBe('b:abcdef012345:0');
    expect(slotDeBloco({ contentHash: 'ABCDEF0123456789' }, 2)).toBe('b:abcdef012345:2');
    expect(slotDeComponente('comp_corpo')).toBe('c:comp_corpo');
    expect(slotDeComponente('comp_nogueira')).toBe('c:comp_nogueira');
  });

  it('parseSlot aceita só a forma canônica e separa bloco de componente', () => {
    expect(parseSlot('b:abcdef012345:2')).toEqual({ tipo: 'bloco', hash: 'abcdef012345', indice: 2 });
    expect(parseSlot('c:comp_nogueira')).toEqual({ tipo: 'componente', materialId: 'comp_nogueira' });
    expect(parseSlot('b:ABCDEF012345:0')).toBeNull();
    expect(parseSlot('b:abcdef01234:0')).toBeNull();
    expect(parseSlot('b:abcdef012345:-1')).toBeNull();
    expect(parseSlot('c:comp-nogueira')).toBeNull();
    expect(parseSlot('x')).toBeNull();
  });
});

describe('W9o — normalização (abre e limpa)', () => {
  it('projeto antigo SEM o campo abre IGUAL ao original e não ganha a chave', () => {
    const p = createEmptyProject('Sem sobreposições');
    p.elements.f1 = movel();
    p.elements.c1 = {
      id: 'c1',
      kind: 'component',
      familyId: 'fam',
      typeId: null,
      levelId: 'lv_0',
      order: 2,
      x: 0,
      y: 0,
      z: 0,
      rotation: 0,
      mirrored: false,
      mark: '',
    };
    const original = JSON.parse(JSON.stringify(p)) as Record<string, unknown>;
    original.schemaVersion = 29;
    const aberto = migrateProject(original);
    expect(aberto).toEqual({ ...p, schemaVersion: SCHEMA_VERSION });
    expect(JSON.stringify(aberto)).not.toContain('sobreposicoes');
    expect(migrateProject(JSON.parse(JSON.stringify(aberto)))).toEqual(aberto);
  });

  it('mapa malformado: descarta slot fora do formato, cor inválida, tipo desconhecido e número não finito; grampeia 0..1', () => {
    const p = createEmptyProject();
    p.elements.f1 = {
      ...movel(),
      sobreposicoes: {
        'b:0123456789ab:0': { tipo: 'ajuste', cor: '#ff0000' },
        'b:0123456789ab:1': { tipo: 'ajuste', cor: 'vermelho' },
        'fora-do-formato': { tipo: 'ajuste', cor: '#00ff00' },
        'b:0123456789ab:2': { tipo: 'ref', materialId: '' },
        'b:0123456789ab:3': { tipo: 'ajuste', gloss: 1.4, metal: 'x' },
        'b:0123456789ab:4': { tipo: 'ajuste', opacidade: 0.4 },
        'b:0123456789ab:5': { tipo: 'tinta', cor: '#000000' },
        'b:0123456789ab:6': { tipo: 'ajuste', gloss: Number.POSITIVE_INFINITY },
        'c:comp_corpo': { tipo: 'ajuste', metal: -0.5 },
      },
    } as unknown as Furniture;
    const lido = migrateProject(JSON.parse(JSON.stringify(p)));
    expect((lido.elements.f1 as Furniture).sobreposicoes).toEqual({
      'b:0123456789ab:0': { tipo: 'ajuste', cor: '#ff0000' },
      'b:0123456789ab:4': { tipo: 'ajuste', opacidade: 0.4 },
      'c:comp_corpo': { tipo: 'ajuste', metal: 0 },
    });
  });

  it('mapa que não é objeto ou fica vazio desaparece do elemento', () => {
    const p = createEmptyProject();
    p.elements.f1 = { ...movel(), sobreposicoes: [] as never };
    p.elements.c1 = {
      id: 'c1',
      kind: 'component',
      familyId: 'fam',
      typeId: null,
      levelId: 'lv_0',
      order: 2,
      x: 0,
      y: 0,
      z: 0,
      rotation: 0,
      mirrored: false,
      mark: '',
      sobreposicoes: { 'b:0123456789ab:0': { tipo: 'ajuste', cor: 'azul' } },
    } as unknown as Component;
    const lido = migrateProject(JSON.parse(JSON.stringify(p)));
    expect('sobreposicoes' in (lido.elements.f1 as Furniture)).toBe(false);
    expect('sobreposicoes' in (lido.elements.c1 as Component)).toBe(false);
  });

  it('normalizarSobreposicoes é pura e idempotente', () => {
    const p = createEmptyProject();
    p.elements.f1 = {
      ...movel(),
      sobreposicoes: { 'b:0123456789ab:0': { tipo: 'ajuste', cor: 'vermelho' }, 'c:comp_corpo': { tipo: 'ajuste', cor: '#ff0000' } },
    } as unknown as Furniture;
    const antes = JSON.parse(JSON.stringify(p));
    const limpo = normalizarSobreposicoes(p);
    expect(p).toEqual(antes);
    expect(limpo).not.toBe(p);
    expect((limpo.elements.f1 as Furniture).sobreposicoes).toEqual({ 'c:comp_corpo': { tipo: 'ajuste', cor: '#ff0000' } });
    expect(normalizarSobreposicoes(limpo)).toBe(limpo);
  });

  it('ref válida só exige id; fonte de textura inválida descarta a entrada', () => {
    expect(normalizarSobreposicao({ tipo: 'ref', materialId: 'mat_x' })).toEqual({ tipo: 'ref', materialId: 'mat_x' });
    expect(normalizarSobreposicao({ tipo: 'ref', materialId: 'mat_inexistente' })).toEqual({ tipo: 'ref', materialId: 'mat_inexistente' });
    expect(normalizarSobreposicao({ tipo: 'ajuste', texturas: { normal: { tipo: 'embutida', sha256: 'AB'.repeat(32) } } })).toEqual({
      tipo: 'ajuste',
      texturas: { normal: { tipo: 'embutida', sha256: 'ab'.repeat(32) } },
    });
    expect(normalizarSobreposicao({ tipo: 'ajuste', texturas: { cor: { tipo: 'embutida', sha256: 'curto' } } })).toBeNull();
    expect(normalizarMapaSobreposicoes({ 'b:0123456789ab:0': { tipo: 'ajuste' } })).toBeUndefined();
  });
});
