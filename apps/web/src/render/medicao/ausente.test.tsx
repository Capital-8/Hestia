import { afterEach, describe, expect, it, vi } from 'vitest';
import { createElement, createRef } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

afterEach(() => {
  vi.unstubAllEnvs();
  vi.resetModules();
});

/** Palco estático com a variável do app de teste no valor dado. */
async function palco(variavel: string): Promise<{ ativa: boolean; html: string }> {
  vi.resetModules();
  vi.stubEnv('VITE_HESTIA_MEDICAO', variavel);
  const { MEDICAO_ATIVA } = await import('./flag.ts');
  const { useMedicao } = await import('./estado.ts');
  const { RenderStage } = await import('../../ui/render/RenderStage.tsx');
  // O snapshot de servidor do zustand é o estado inicial: liga nele para o painel aparecer.
  useMedicao.getInitialState().ligado = true;
  const sessao = createRef() as unknown as never;
  const html = renderToStaticMarkup(
    createElement(RenderStage, {
      sessao,
      capacidades: { perfil: 'desktop', previa: 'ws', largura: 640, altura: 360, features: [] },
      hud: { modo: 'livre', fps: 0, largura: 640, altura: 360, backend: 'nativo' } as never,
    }),
  );
  return { ativa: MEDICAO_ATIVA, html };
}

// Carregar o palco inteiro do zero (dicionários inclusos) passa do teto padrão de 5 s.
describe('painel só no app de teste', { timeout: 60_000 }, () => {
  it('sem a variável não há painel', async () => {
    const r = await palco('');
    expect(r.ativa).toBe(false);
    expect(r.html).not.toContain('data-medicao');
  });

  it('com a variável o painel aparece quando a opção está ligada', async () => {
    const r = await palco('1');
    expect(r.ativa).toBe(true);
    expect(r.html).toContain('data-medicao');
    expect(r.html).toContain('pointer-events:none');
  });

  it('a opção nasce desligada', async () => {
    const { useMedicao } = await import('./estado.ts');
    const { sonda } = await import('./sonda.ts');
    expect(useMedicao.getState().ligado).toBe(false);
    expect(sonda.atual).toBeNull();
  });
});
