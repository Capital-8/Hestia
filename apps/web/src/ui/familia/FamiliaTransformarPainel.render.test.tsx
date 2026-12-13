import { FAMILIA_ARMARIO, adicionarDeformador, adicionarMatriz, ativarEspelho } from '@hestia/model';
import type { Familia } from '@hestia/model';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { t } from '../../editor/i18n.ts';
import { FamiliaTransformarPainel } from './FamiliaTransformarPainel.tsx';

const nova = (): Familia => structuredClone(FAMILIA_ARMARIO);
const alvoPeca = { tipo: 'peca' as const, id: 'base' };
const render = (familia: Familia, alvo = alvoPeca, aba: 'deformar' | 'repetir' = 'deformar'): string => {
  return renderToStaticMarkup(<FamiliaTransformarPainel familia={familia} alvo={alvo} aba={aba} />);
};

describe('abas Deformar e Repetir/espelhar', () => {
  it('mostra as duas abas com o kit e o estado vazio dos deformadores', () => {
    const html = render(nova());
    expect(html).toContain('kit-abas-lista');
    expect(html).toContain('Deformar');
    expect(html).toContain('Repetir/espelhar');
    expect(html).toContain('Nenhum deformador');
    expect(html).not.toContain('type="number"');
  });

  it('lista os deformadores da peça com campos de fórmula e remover', () => {
    const f = nova();
    adicionarDeformador(f, alvoPeca, 'curvar');
    const html = render(f);
    expect(html).toContain('Curvar 1');
    expect(html).toContain('Direção da dobra');
    expect(html).toContain('Ângulo (graus)');
    expect(html).toContain('value="15"');
    expect(html).toContain('Remover');
    expect(html).toContain('→P');
    expect(html).toContain('Promover a parâmetro');
    expect(html).not.toContain('input type="checkbox"');
  });

  it('a aba Repetir/espelhar mostra a matriz criada e o espelho vivo', () => {
    const f = nova();
    adicionarMatriz(f, alvoPeca, 'linear');
    ativarEspelho(f, alvoPeca, 'x');
    const html = render(f, alvoPeca, 'repetir');
    expect(html).toContain('Matriz');
    expect(html).toContain('Quantidade');
    expect(html).toContain('value="3"');
    expect(html).toContain('Posição do plano (mm)');
    expect(html).toContain('Simetria ao vivo');
    expect(html).toContain('Remover matriz');
    expect(html).toContain('Remover espelho');
  });

  it('a grade FFD mostra os nove pontos da camada e as três coordenadas', () => {
    const f = nova();
    adicionarDeformador(f, alvoPeca, 'grade');
    const html = render(f);
    expect(html).toContain('Grade de deformação');
    expect(html).toContain('Camada');
    expect(html).toContain('Ponto 1');
    expect(html).toContain('Ponto 9');
    expect((html.match(/X \(mm\)/g) ?? []).length).toBe(9);
  });
});

describe('textos nos sete idiomas', () => {
  it('toda chave das abas existe em pt/en/es/de/fr/it/pl', () => {
    for (const lang of ['pt', 'en', 'es', 'de', 'fr', 'it', 'pl'] as const) {
      for (const chave of ['fam_tr_aba_deformar', 'fam_tr_aba_repetir', 'fam_tr_grade', 'fam_tr_matriz', 'fam_tr_espelho'] as const) {
        expect(t(lang, chave), `${lang}/${chave}`).not.toBe(chave);
      }
    }
  });
});
