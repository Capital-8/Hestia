import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { useUi } from '../editor/state.ts';
import { TuboTraco3dOptions } from './TuboTraco3dOptions.tsx';

interface FerramentaFalsa {
  emAndamento: () => boolean;
  verticalAtivo: () => boolean;
  alternarVertical: (ativo?: boolean) => boolean;
  aplicarAltura: (delta: number) => boolean;
  alturaVerticalAtualM: () => number;
}

const ferramenta: FerramentaFalsa = {
  emAndamento: () => false,
  verticalAtivo: () => false,
  alternarVertical: () => true,
  aplicarAltura: () => true,
  alturaVerticalAtualM: () => 0,
};

vi.mock('../editor/state.ts', async (importOriginal) => {
  const real = await importOriginal<typeof import('../editor/state.ts')>();
  const useUi = Object.assign((sel: (s: unknown) => unknown) => sel(real.useUi.getState()), real.useUi);
  return { ...real, useUi };
});
vi.mock('../editor/controller.ts', () => ({
  editor: {
    get activeTool() {
      return ferramenta;
    },
  },
}));
vi.mock('../editor/i18n.ts', async (importOriginal) => {
  const real = await importOriginal<typeof import('../editor/i18n.ts')>();
  const novos: Record<string, string> = {
    tl_3d_vertical_button: 'Vertical',
    tl_3d_vertical_toggle_tip: 'Trava o traçado no eixo Z (tecla V)',
    tl_3d_raise_lower: 'Subir/Descer (m)',
  };
  return {
    ...real,
    useT: () => ({ t: (k: string) => novos[k] ?? real.t('pt', k as never), lang: 'pt' as const }),
  };
});

const html = (): string => renderToStaticMarkup(createElement(TuboTraco3dOptions));

beforeEach(() => {
  ferramenta.emAndamento = () => false;
  ferramenta.verticalAtivo = () => false;
  useUi.setState((s) => ({ previewTick: s.previewTick + 1 }));
});

describe('barra de opções do traçado 3D (Tubo/Eletroduto)', () => {
  it('mostra o botão Vertical e o campo Subir/Descer quando há ponto inicial', () => {
    ferramenta.emAndamento = () => true;
    const h = html();
    expect(h).toContain('id="opt-tubo-vertical"');
    expect(h).toContain('Vertical');
    expect(h).toContain('id="opt-tubo-subir-descer"');
    expect(h).toContain('Subir/Descer (m)');
  });

  it('sem ponto inicial o campo numérico não aparece; com o travamento ativo o botão fica ligado', () => {
    const semInicio = html();
    expect(semInicio).toContain('id="opt-tubo-vertical"');
    expect(semInicio).not.toContain('id="opt-tubo-subir-descer"');
    ferramenta.emAndamento = () => true;
    ferramenta.verticalAtivo = () => true;
    const travado = html();
    expect(travado).toMatch(/id="opt-tubo-vertical"[^>]*aria-pressed="true"/);
  });
});
