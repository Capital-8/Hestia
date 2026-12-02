import { afterEach, describe, expect, it, vi } from 'vitest';
import { definirRenderHabilitadoParaTeste } from '../../editor/recursos.ts';
import {
  IntegracaoRenderView,
  agendarPreAquecimentoRender,
  esquecerIntegracaoRenderView,
  fecharIntegracaoRenderViewSeExistir,
} from './sessaoView.ts';

/* 0.2.7 sai com o Render desligado: abrir um projeto não pode subir o sidecar nem criar a integração. */

afterEach(() => {
  vi.restoreAllMocks();
  definirRenderHabilitadoParaTeste(null);
  esquecerIntegracaoRenderView();
});

describe('pré-aquecimento do Render na abertura do projeto', () => {
  it('com o Render desligado não cria a integração nem agenda o sidecar', () => {
    definirRenderHabilitadoParaTeste(false);
    const agendar = vi.spyOn(IntegracaoRenderView.prototype, 'agendarPreAquecimento').mockImplementation(() => undefined);
    agendarPreAquecimentoRender();
    expect(agendar).not.toHaveBeenCalled();
  });

  it('sair do editor com o Render desligado não cria a integração só para fechá-la', () => {
    definirRenderHabilitadoParaTeste(false);
    const fechar = vi.spyOn(IntegracaoRenderView.prototype, 'fechar');
    expect(() => fecharIntegracaoRenderViewSeExistir()).not.toThrow();
    expect(fechar).not.toHaveBeenCalled();
  });

  it('com o Render ligado (0.2.8) agenda o pré-aquecimento como antes', () => {
    definirRenderHabilitadoParaTeste(true);
    const agendar = vi.spyOn(IntegracaoRenderView.prototype, 'agendarPreAquecimento').mockImplementation(() => undefined);
    agendarPreAquecimentoRender();
    expect(agendar).toHaveBeenCalledTimes(1);
  });
});
