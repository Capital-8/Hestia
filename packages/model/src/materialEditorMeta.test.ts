import { describe, expect, it } from 'vitest';
import { normalizarMaterial } from './materialBlocks.ts';
import {
  MATERIAL_TIPOS_RENDER,
  aplicarAjusteCorHex,
  aplicarTipoMaterial,
  atualizarTransformacaoMapaMm,
  canaisVisiveisParaTipo,
  inferirTipoMaterial,
  restaurarMaterialPadrao,
  rugosidadeEfetiva,
  transformacaoMapaEmMm,
} from './materialEditorMeta.ts';
import type { Material } from './types.ts';

const baseMat = (): Material => ({
  id: 'm_teste',
  name: 'Teste',
  color: '#808080',
  hatch: 'none',
  gloss: 0.4,
  opacity: 1,
  cost: 0,
  unit: 'm2',
  category: 'paint',
});

describe('materialEditorMeta — tipos, canais, ajustes e UV em mm', () => {
  it('expoe os 7 tipos semanticos e adapta canais entre Basico e Avancado', () => {
    expect(MATERIAL_TIPOS_RENDER).toEqual([
      'generico',
      'vidro',
      'agua',
      'tecido',
      'vegetacao',
      'emissivo',
      'metal',
    ]);

    const vidroBasico = canaisVisiveisParaTipo('vidro', false);
    expect(vidroBasico.transparencia).toBe(true);
    expect(vidroBasico.espessura).toBe(true);
    expect(vidroBasico.metal).toBe(false);
    expect(vidroBasico.emissao).toBe(false);

    const vidroAvancado = canaisVisiveisParaTipo('vidro', true);
    expect(vidroAvancado.metal).toBe(true);
    expect(vidroAvancado.emissao).toBe(true);

    const emissivo = canaisVisiveisParaTipo('emissivo', false);
    expect(emissivo.emissao).toBe(true);
    expect(emissivo.relevo).toBe(false);

    const metal = canaisVisiveisParaTipo('metal', false);
    expect(metal.metal).toBe(true);
    expect(metal.anisotropia).toBe(true);
  });

  it('infere e aplica predefinicoes dos tipos sem quebrar compatibilidade', () => {
    const vidro = aplicarTipoMaterial(baseMat(), 'vidro');
    expect(vidro.aparencia?.tipo).toBe('vidro');
    expect(vidro.opacity).toBeLessThanOrEqual(0.35);
    expect(vidro.aparencia?.ior).toBeGreaterThanOrEqual(1.45);
    expect(inferirTipoMaterial({ ...vidro, aparencia: { ...vidro.aparencia, tipo: undefined } })).toBe('vidro');

    const agua = aplicarTipoMaterial(baseMat(), 'agua');
    expect(agua.aparencia?.ior).toBeCloseTo(1.333, 3);
    expect(inferirTipoMaterial({ ...agua, aparencia: { ...agua.aparencia, tipo: undefined } })).toBe('agua');

    const metal = aplicarTipoMaterial(baseMat(), 'metal');
    expect(metal.aparencia?.metal).toBeGreaterThanOrEqual(0.85);
    expect(inferirTipoMaterial({ ...metal, aparencia: { ...metal.aparencia, tipo: undefined } })).toBe('metal');

    const emissivo = aplicarTipoMaterial(baseMat(), 'emissivo');
    expect(emissivo.aparencia?.emissivo?.forca).toBeGreaterThan(0);
    expect(inferirTipoMaterial({ ...emissivo, aparencia: { ...emissivo.aparencia, tipo: undefined } })).toBe('emissivo');

    const tecido = aplicarTipoMaterial(baseMat(), 'tecido');
    expect(tecido.aparencia?.sheen?.intensidade).toBeGreaterThan(0);
  });

  it('aplica tonalidade, brilho e contraste em hex sRGB', () => {
    expect(aplicarAjusteCorHex('#808080')).toBe('#808080');
    expect(aplicarAjusteCorHex('#ffffff', { tonalidade: '#ff0000' })).toBe('#ff0000');
    expect(aplicarAjusteCorHex('#404040', { brilho: 0.5 })).not.toBe('#404040');
    expect(aplicarAjusteCorHex('#a0a0a0', { contraste: 0.5 })).toBe('#b0b0b0');
  });

  it('calcula rugosidade efetiva com e sem inversao', () => {
    const m1 = normalizarMaterial({
      ...baseMat(),
      aparencia: { rugosidade: 0.25 },
    });
    expect(rugosidadeEfetiva(m1)).toBeCloseTo(0.25, 3);

    const m2 = normalizarMaterial({
      ...baseMat(),
      aparencia: { rugosidade: 0.25, rugosidadeInverter: true },
    });
    expect(rugosidadeEfetiva(m2)).toBeCloseTo(0.75, 3);
  });

  it('converte UV em mm/graus mantendo trava proporcional quando ativada', () => {
    const tex0 = {
      imagemId: 'basica:Wood022',
      escalaMetros: 1,
      rotacao: 0,
      deslocamento: [0, 0] as [number, number],
      repetir: true,
    };
    const mm0 = transformacaoMapaEmMm(tex0);
    expect(mm0).toEqual({
      escalaXMm: 1000,
      escalaYMm: 1000,
      travarEscala: true,
      deslocXMm: 0,
      deslocYMm: 0,
      rotacaoGraus: 0,
    });

    const destravado = atualizarTransformacaoMapaMm(tex0, { travarEscala: false, escalaYMm: 2000 });
    expect(destravado.travarEscala).toBe(false);
    expect(destravado.escalaMetros).toBeCloseTo(1, 3);
    expect(destravado.escalaMetrosY).toBeCloseTo(2, 3);

    const travadoDeNovo = atualizarTransformacaoMapaMm(destravado, { travarEscala: true, escalaXMm: 1500 });
    expect(travadoDeNovo.travarEscala).toBeUndefined();
    expect(travadoDeNovo.escalaMetros).toBeCloseTo(1.5, 3);
    expect(travadoDeNovo.escalaMetrosY).toBeCloseTo(3, 3);

    const comOffsetRot = atualizarTransformacaoMapaMm(tex0, {
      deslocXMm: 250,
      deslocYMm: -100,
      rotacaoGraus: 45,
    });
    expect(comOffsetRot.deslocamento).toEqual([0.25, -0.1]);
    expect(comOffsetRot.rotacao).toBe(45);
  });

  it('restaura material para a referencia preservando id/name e mantem migracao legada limpa', () => {
    const legado = normalizarMaterial(baseMat());
    expect(legado.aparencia).toBeUndefined();

    const ref: Material = {
      ...baseMat(),
      id: 'm_catalogo',
      name: 'Catalogo',
      color: '#112233',
      gloss: 0.7,
    };
    const editado = aplicarTipoMaterial(baseMat(), 'vidro');
    const restaurado = restaurarMaterialPadrao(editado, ref);
    expect(restaurado.id).toBe('m_teste');
    expect(restaurado.name).toBe('Teste');
    expect(restaurado.color).toBe('#112233');
    expect(restaurado.opacity).toBe(1);

    const semRef = restaurarMaterialPadrao(editado);
    expect(semRef.aparencia).toBeUndefined();
    expect(semRef.opacity).toBe(1);
  });
});
