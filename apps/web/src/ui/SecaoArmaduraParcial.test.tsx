import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { validarArmadura, type ArmaduraDef, type BeamType } from '@hestia/model';
import { I18N } from '../editor/i18n.ts';
import {
  SecaoArmadura,
  definirLimiteParcial,
  definirModoParcial,
  modoParcialUI,
  normalizarRegraParaPapel,
} from './SecaoArmadura.tsx';

describe('SecaoArmadura: trecho parcial da barra longitudinal de viga', () => {
  const base: ArmaduraDef = { papel: 'longitudinal', direcao: 'axial', face: 'superior', bitolaMm: 10, quantidade: 2 };

  it('alterna vão inteiro / fração do vão / distância do apoio limpando e preenchendo campos', () => {
    expect(modoParcialUI(base)).toBe('inteiro');
    const fracao = definirModoParcial(base, 'fracao');
    expect(fracao).toMatchObject({ unidadeParcial: 'fracao', inicioParcial: 0, fimParcial: 0.25 });
    expect(validarArmadura([fracao])).toEqual([]);
    const distancia = definirModoParcial({ ...base, unidadeParcial: 'distancia', inicioParcial: 0.5, fimParcial: 1.5 }, 'distancia');
    expect(modoParcialUI(distancia)).toBe('distancia');
    expect(validarArmadura([distancia])).toEqual([]);
    const editada = definirLimiteParcial(fracao, 'fimParcial', 0.75);
    expect(editada).toMatchObject({ inicioParcial: 0, fimParcial: 0.75, unidadeParcial: 'fracao' });
    expect(validarArmadura([editada])).toEqual([]);
    const inteiro = definirModoParcial(editada, 'inteiro');
    expect(inteiro).not.toHaveProperty('inicioParcial');
    expect(inteiro).not.toHaveProperty('fimParcial');
    expect(inteiro).not.toHaveProperty('unidadeParcial');
  });

  it('normalizar para outro papel remove campos de trecho parcial', () => {
    const comParcial = definirModoParcial(base, 'fracao');
    const estribo = normalizarRegraParaPapel('beam', comParcial, 'estribo');
    expect(estribo.papel).toBe('estribo');
    expect(estribo).not.toHaveProperty('inicioParcial');
    expect(estribo).not.toHaveProperty('fimParcial');
    expect(estribo).not.toHaveProperty('unidadeParcial');
  });

  it('mostra os campos de início e fim só para longitudinal de viga e em todos os idiomas', () => {
    const regra = definirLimiteParcial(definirModoParcial(base, 'fracao'), 'fimParcial', 0.75);
    const html = renderToStaticMarkup(
      createElement(SecaoArmadura, { tipo: 'beam', regras: [regra], onChange: () => {}, idPrefix: 'bt-teste' }),
    );
    expect(html).toContain('data-trecho-parcial="1"');
    expect(html).toContain('id="bt-teste-0-trecho-inicio"');
    expect(html).toContain('id="bt-teste-0-trecho-fim"');
    expect(html).toContain('value="0,750"');
    const estribo = renderToStaticMarkup(
      createElement(SecaoArmadura, {
        tipo: 'beam',
        regras: [{ papel: 'estribo', direcao: 'transversal', bitolaMm: 5, espacamentoCm: 15 }],
        onChange: () => {},
        idPrefix: 'bt-estribo',
      }),
    );
    expect(estribo).not.toContain('data-trecho-parcial');
    const idiomas = ['pt', 'en', 'es', 'de', 'fr', 'it', 'pl'] as const;
    const chaves = [
      'arm_trecho_parcial',
      'arm_trecho_inteiro',
      'arm_trecho_fracao',
      'arm_trecho_distancia',
      'arm_trecho_inicio',
      'arm_trecho_fim',
      'arm_trecho_fracao_dica',
    ] as const;
    for (const lang of idiomas) {
      const dict = I18N[lang] as unknown as Record<string, string | undefined>;
      for (const k of chaves) expect(dict[k], `${lang}:${k}`).toBeTruthy();
    }
    const exemplo: Pick<BeamType, 'armadura'> = { armadura: [regra] };
    expect(exemplo.armadura).toHaveLength(1);
  });
});
