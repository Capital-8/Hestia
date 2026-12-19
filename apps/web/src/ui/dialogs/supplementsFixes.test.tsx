import { readFileSync } from 'node:fs';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { useI18n } from '../../editor/i18n.ts';
import { Dialog } from './Dialog.tsx';
import {
  pedirRemocaoSuplemento,
  remocaoPendente,
  removerSuplementoConfirmado,
  responderRemocao,
  RemoverSuplementoDialog,
} from './RemoverSuplementoDialog.tsx';
import { AVISO_MGR_INICIAL, reduzirAvisoMgr } from './supplementsDialogState.ts';

const css = readFileSync(new URL('./Supplements.css', import.meta.url), 'utf8');
const noop = (): void => undefined;

afterEach(() => {
  responderRemocao(false);
  useI18n.setState({ lang: 'pt' });
});

describe('D1: faixa de instalado some ao conceder/ativar/fechar a revisão', () => {
  it('instalar mostra a faixa; conceder limpa a faixa e fecha a revisão', () => {
    let s = AVISO_MGR_INICIAL;
    s = reduzirAvisoMgr(s, { tipo: 'mensagem', msg: 'Suplemento "Exemplo" instalado. Revise as permissões para ativá-lo.' });
    s = reduzirAvisoMgr(s, { tipo: 'revisar', rev: { id: 'dev.exemplo', warnings: ['unsigned'] } });
    expect(s.msg).toContain('Suplemento "Exemplo" instalado');
    expect(s.rev?.id).toBe('dev.exemplo');
    s = reduzirAvisoMgr(s, { tipo: 'conceder' });
    expect(s).toEqual({ msg: null, rev: null });
  });

  it('fechar a revisão (Decidir depois) também limpa a faixa', () => {
    let s = AVISO_MGR_INICIAL;
    s = reduzirAvisoMgr(s, { tipo: 'mensagem', msg: 'Suplemento "Exemplo" instalado.' });
    s = reduzirAvisoMgr(s, { tipo: 'revisar', rev: { id: 'dev.exemplo', warnings: [] } });
    s = reduzirAvisoMgr(s, { tipo: 'fechar-revisao' });
    expect(s).toEqual({ msg: null, rev: null });
  });
});

describe('D2: janela do gerenciador proporcional à tela e aba Suplementos visível', () => {
  it('a janela usa até 90% da largura e 85% da altura, com mínimo e máximo', () => {
    const regra = css.match(/\.dialog\.kit-janela\.t-XG\.xl\.sup-manager-janela:not\(\.livre\)\s*\{([^}]*)\}/)?.[1] ?? '';
    expect(regra).toContain('width: min(90vw, 1600px)');
    expect(regra).toContain('height: min(85vh, 920px)');
    expect(regra).toContain('min-width: min(720px, calc(100vw - 32px))');
    expect(regra).toContain('min-height: min(480px, calc(100vh - 32px))');
    expect(regra).toContain('max-width: calc(100vw - 32px)');
    expect(regra).toContain('max-height: calc(100vh - 32px)');
  });

  it('o Dialog repassa a classe extra do gerenciador para a moldura do kit', () => {
    const html = renderToStaticMarkup(createElement(Dialog, {
      title: 'Gerenciar suplementos', size: 'xl', className: 'sup-manager-janela', onClose: noop, children: 'conteúdo',
    }));
    expect(html).toContain('class="dialog kit-janela t-XG xl sup-manager-janela"');
  });
});

describe('D11: remoção pede confirmação num diálogo do kit', () => {
  it('o diálogo mostra o nome do suplemento e os botões Remover / Cancelar', () => {
    useI18n.setState({ lang: 'pt' });
    const pendente = pedirRemocaoSuplemento('dev.exemplo', 'Exemplo do catálogo');
    expect(remocaoPendente()).toEqual({ id: 'dev.exemplo', name: 'Exemplo do catálogo' });
    const html = renderToStaticMarkup(createElement(RemoverSuplementoDialog));
    expect(html).toContain('class="dialog kit-janela t-P');
    expect(html).toContain('Remover &quot;Exemplo do catálogo&quot;?');
    expect(html).toContain('Exemplo do catálogo');
    expect(html).toContain('>Remover<');
    expect(html).toContain('>Cancelar<');
    expect(html).toContain('data-acao="cancelar"');
    expect(html).toContain('data-acao="ok"');
    responderRemocao(false);
    return expect(pendente).resolves.toBe(false);
  });

  it('cancelar não remove; confirmar chama a remoção', async () => {
    const remover = vi.fn(async () => undefined);
    const cancelada = removerSuplementoConfirmado('dev.exemplo', 'Exemplo', remover);
    expect(remover).not.toHaveBeenCalled();
    responderRemocao(false);
    await expect(cancelada).resolves.toBe(false);
    expect(remover).not.toHaveBeenCalled();

    const confirmada = removerSuplementoConfirmado('dev.exemplo', 'Exemplo', remover);
    expect(remover).not.toHaveBeenCalled();
    responderRemocao(true);
    await expect(confirmada).resolves.toBe(true);
    expect(remover).toHaveBeenCalledTimes(1);
  });

  it('o diálogo traduz nos 7 idiomas sem chave crua', () => {
    for (const lang of ['pt', 'en', 'es', 'de', 'fr', 'it', 'pl'] as const) {
      useI18n.setState({ lang });
      const pendente = pedirRemocaoSuplemento('dev.exemplo', 'Exemplo');
      const html = renderToStaticMarkup(createElement(RemoverSuplementoDialog));
      expect(html, lang).toContain('Exemplo');
      expect(html, lang).not.toMatch(/\bsup_[a-z_]+\b/);
      responderRemocao(false);
      void pendente;
    }
  });
});
