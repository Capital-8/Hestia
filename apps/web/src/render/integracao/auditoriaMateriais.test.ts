/**
 * W48 — regras da auditoria de materiais. Os valores de referência são literais (fórmula do sRGB à mão e limites da
 * ficha), nunca calculados pelo código testado.
 */
import { describe, expect, it } from 'vitest';
import type { SceneMaterial } from '@hestia/plugin-api';
import {
  LIMITES_MATERIAIS,
  auditarMateriais,
  categoriaDeMaterial,
  luminanciaLinear,
  rugosidadeDoContrato,
  type CategoriaMaterial,
} from './auditoriaMateriais.ts';

const material = (id: string, name: string, extra: Partial<SceneMaterial> = {}): SceneMaterial => ({
  id,
  name,
  color: '#808080',
  gloss: 0.5,
  opacity: 1,
  ...extra,
});

const codigos = (materiais: SceneMaterial[]): string[] => auditarMateriais(materiais).achados.map((a) => a.codigo);

describe('W48 — categoria inferida do fio (id + nome)', () => {
  const casos: Array<[string, string, CategoriaMaterial]> = [
    ['mat_vidro', 'Vidro', 'vidro'],
    ['comp_vidro_fume', 'Vidro Reflecta Fumê', 'vidro'],
    ['mat_espelho_prata', 'Espelho Prata', 'metal'],
    ['comp_aluminio', 'Alumínio Escovado', 'metal'],
    ['mat_perfil', 'Perfil de aço', 'metal'],
    ['mat_carvalho_claro', 'Madeira Carvalho Claro', 'madeira'],
    ['mat_piso_madeira', 'Piso de Madeira', 'madeira'],
    ['mat_marmore_carrara', 'Mármore Branco Carrara', 'pedra'],
    ['mat_granito_sao_gabriel', 'Granito Cinza', 'pedra'],
    ['mat_concreto', 'Concreto', 'concreto'],
    ['comp_calacatta', 'Quartzo Calacatta', 'ceramicaPolida'],
    ['mat_ceramica', 'Revestimento cerâmico', 'ceramica'],
    ['mat_telha_ceramica', 'Telha cerâmica', 'ceramica'],
    ['comp_branco', 'Laca Branca Acetinada', 'tinta'],
    ['mat_gesso', 'Placa de gesso', 'outro'],
  ];

  for (const [id, name, esperado] of casos) {
    it(`${id} (${name}) → ${esperado}`, () => {
      expect(categoriaDeMaterial({ id, name })).toBe(esperado);
    });
  }
});

describe('W48 — rugosidade e luminância do contrato', () => {
  it('roughness = 1 − gloss com piso 2e-4: 0,075 → 0,925; 0,98 → 0,02; 1 → 0,0002', () => {
    expect(rugosidadeDoContrato(0.075)).toBeCloseTo(0.925, 12);
    expect(rugosidadeDoContrato(0.98)).toBeCloseTo(0.02, 12);
    expect(rugosidadeDoContrato(1)).toBeCloseTo(0.0002, 12);
    expect(rugosidadeDoContrato(1.5)).toBeCloseTo(0.0002, 12);
    expect(rugosidadeDoContrato(-0.5)).toBeCloseTo(1, 12);
  });

  it('EOTF exata do sRGB: branco 1, preto 0, #808080 0,21586 e #f4f4f1 0,9029', () => {
    expect(luminanciaLinear('#ffffff')).toBe(1);
    expect(luminanciaLinear('#000000')).toBe(0);
    expect(luminanciaLinear('#808080')).toBeCloseTo(0.21586, 5);
    expect(luminanciaLinear('#f4f4f1')).toBeCloseTo(0.9029, 4);
    expect(luminanciaLinear('#zzzzzz')).toBeNull();
  });
});

describe('W48 — vidro: hoje chega opaco (opacity < 1 sem alphaMode)', () => {
  const vidro = material('mat_vidro', 'Vidro', { color: '#a9d6e5', gloss: 0.675, opacity: 0.35 });

  it('opacidade 0,35 e alphaMode ausente → vidro_sem_blend', () => {
    const r = auditarMateriais([vidro]);
    expect(r.achados).toEqual([
      {
        materialId: 'mat_vidro',
        nome: 'Vidro',
        categoria: 'vidro',
        codigo: 'vidro_sem_blend',
        detalhe: 'opacidade 0.350 com alphaMode ausente',
      },
    ]);
  });

  it('vidro marcado como blend (a correção do mapeamento) não tem achado', () => {
    expect(auditarMateriais([{ ...vidro, alphaMode: 'blend' }]).achados).toEqual([]);
  });

  it('vidro com opacidade 1 → vidro_opaco (não é transparência)', () => {
    expect(codigos([{ ...vidro, opacity: 1 }])).toEqual(['vidro_opaco']);
  });
});

describe('W50 — categoria metal chega com metalness 1 e a auditoria passa', () => {
  it('aço, alumínio, perfil, telha metálica e cobre escovado com metalness 1 não têm achado', () => {
    const metais: Array<[string, string]> = [
      ['mat_aco', 'Aço'],
      ['mat_aluminio', 'Alumínio'],
      ['mat_perfil', 'Perfil de aço'],
      ['mat_telha_metalica', 'Telha metálica'],
      ['comp_aluminio', 'Alumínio Escovado'],
      ['comp_cobre', 'Bronze / Cobre'],
    ];
    for (const [id, name] of metais) {
      expect(categoriaDeMaterial({ id, name })).toBe('metal');
      expect(codigos([material(id, name, { metalness: 1 })])).toEqual([]);
    }
  });

  it('bronze/cobre é metal pela categoria explícita mesmo com nome neutro', () => {
    expect(categoriaDeMaterial({ id: 'comp_x', name: 'Acabamento 12', category: 'metal' })).toBe('metal');
    expect(categoriaDeMaterial({ id: 'comp_y', name: 'Acabamento 13', category: 'other' })).toBe('outro');
  });
});

describe('W48 — metal precisa de metalness ~1', () => {
  const aco = material('mat_aco', 'Aço', { color: '#7b8189', gloss: 0.45 });

  it('metalness ausente (0) → metal_sem_metalness com o valor medido', () => {
    const [achado] = auditarMateriais([aco]).achados;
    expect(achado).toMatchObject({ codigo: 'metal_sem_metalness', detalhe: 'metalness 0.000 < 0.9' });
  });

  it('metalness 0,95 passa; 0,9 (limite) passa; 0,89 reprova', () => {
    expect(auditarMateriais([{ ...aco, metalness: 0.95 }]).achados).toEqual([]);
    expect(auditarMateriais([{ ...aco, metalness: LIMITES_MATERIAIS.metalnessMetal }]).achados).toEqual([]);
    expect(codigos([{ ...aco, metalness: 0.89 }])).toEqual(['metal_sem_metalness']);
  });

  it('metal não entra na regra de albedo (color é F0, não refletância difusa)', () => {
    expect(codigos([{ ...aco, metalness: 1, color: '#ffffff' }])).toEqual([]);
  });
});

describe('W48 — rugosidade de madeira, pedra, concreto e cerâmica polida', () => {
  it('madeira 0,925 passa; 0,30 reprova (faixa 0,4..0,95)', () => {
    expect(auditarMateriais([material('mat_madeira', 'Madeira', { gloss: 0.075 })]).achados).toEqual([]);
    expect(codigos([material('mat_madeira', 'Madeira', { gloss: 0.7 })])).toEqual(['rugosidade_estrutural']);
  });

  it('mármore polido 0,18 e granito 0,25 reprovam na faixa de pedra', () => {
    expect(codigos([material('mat_marmore_carrara', 'Mármore Branco Carrara', { gloss: 0.82 })])).toEqual(['rugosidade_estrutural']);
    expect(codigos([material('mat_granito_sao_gabriel', 'Granito Cinza', { gloss: 0.75 })])).toEqual(['rugosidade_estrutural']);
  });

  it('concreto 0,925 passa', () => {
    expect(auditarMateriais([material('mat_concreto', 'Concreto', { gloss: 0.075 })]).achados).toEqual([]);
  });

  it('quartzo polido 0,5125 reprova (< 0,3); 0,20 passa', () => {
    expect(codigos([material('comp_calacatta', 'Quartzo Calacatta', { gloss: 0.4875 })])).toEqual(['ceramica_polida_rugosa']);
    expect(auditarMateriais([material('comp_calacatta', 'Quartzo Calacatta', { gloss: 0.8 })]).achados).toEqual([]);
  });

  it('cerâmica genérica (não polida) não é julgada pela regra do polido', () => {
    expect(auditarMateriais([material('mat_ceramica', 'Revestimento cerâmico', { gloss: 0.45 })]).achados).toEqual([]);
  });
});

describe('W48 — albedo físico em não-metal', () => {
  it('luminância 0,903 (laca branca) reprova acima; 0,881 (tinta branca) passa', () => {
    expect(codigos([material('comp_branco', 'Laca Branca Acetinada', { color: '#f4f4f1' })])).toEqual(['albedo_acima']);
    expect(auditarMateriais([material('mat_tinta', 'Tinta branca', { color: '#f4f1ea' })]).achados).toEqual([]);
  });

  it('preto fosco 0,0174 reprova abaixo de 0,02', () => {
    expect(codigos([material('mat_preto_fosco', 'Tinta Preto Fosco', { color: '#222426' })])).toEqual(['albedo_abaixo']);
  });

  it('cor fora de #rrggbb → cor_invalida', () => {
    expect(codigos([material('mat_x', 'X', { color: 'vermelho' })])).toEqual(['cor_invalida']);
  });
});

describe('W48 — textura com escala em metros coerente', () => {
  const comTextura = (mapping?: SceneMaterial['textureMapping']): SceneMaterial =>
    material('mat_carvalho_claro', 'Madeira Carvalho Claro', {
      gloss: 0.45,
      textures: [{ slot: 'color', textureId: 'proc-0123456789abcdef' }],
      ...(mapping ? { textureMapping: mapping } : {}),
    });

  it('escala 1,2 m passa', () => {
    expect(
      auditarMateriais([comTextura({ scaleMeters: 1.2, rotationDeg: 0, offsetMeters: [0, 0], repeat: true })]).achados,
    ).toEqual([]);
  });

  it('escala 0,01 m e 6 m reprovam (0,05..5 m)', () => {
    expect(codigos([comTextura({ scaleMeters: 0.01, rotationDeg: 0, offsetMeters: [0, 0], repeat: true })])).toEqual([
      'escala_textura_fora',
    ]);
    expect(codigos([comTextura({ scaleMeters: 6, rotationDeg: 0, offsetMeters: [0, 0], repeat: true })])).toEqual([
      'escala_textura_fora',
    ]);
  });

  it('textura sem textureMapping → textura_sem_mapeamento', () => {
    expect(codigos([comTextura()])).toEqual(['textura_sem_mapeamento']);
  });
});

describe('W48 — determinismo e resumo', () => {
  const m1 = material('mat_aco', 'Aço', { color: '#7b8189', gloss: 0.45 });
  const m2 = material('mat_vidro', 'Vidro', { color: '#a9d6e5', gloss: 0.675, opacity: 0.35 });
  const m3 = material('mat_preto_fosco', 'Tinta Preto Fosco', { color: '#222426', gloss: 0.92 });
  const m4 = material('mat_madeira', 'Madeira', { gloss: 0.7 });

  it('mesma entrada ⇒ mesmo resultado; ordem de entrada não muda a saída', () => {
    const a = auditarMateriais([m1, m2, m3, m4]);
    const b = auditarMateriais([m4, m3, m2, m1]);
    expect(a).toEqual(b);
    expect(a.achados.map((x) => x.materialId)).toEqual(['mat_aco', 'mat_madeira', 'mat_preto_fosco', 'mat_vidro']);
  });

  it('resumo conta materiais (4) e achados por código (1 cada)', () => {
    const r = auditarMateriais([m1, m2, m3, m4]);
    expect(r.resumo).toEqual({
      total: 4,
      comAchado: 4,
      porCodigo: {
        albedo_acima: 0,
        albedo_abaixo: 1,
        cor_invalida: 0,
        vidro_opaco: 0,
        vidro_sem_blend: 1,
        metal_sem_metalness: 1,
        rugosidade_estrutural: 1,
        ceramica_polida_rugosa: 0,
        textura_sem_mapeamento: 0,
        escala_textura_fora: 0,
      },
    });
  });
});
