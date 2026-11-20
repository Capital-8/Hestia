/**
 * Preferência de aplicação: renderizador externo (experimental). DESLIGADA por padrão (`'hestia.exp.renderExterno'` no
 * `localStorage`; só `'true'` liga). Fica fora do projeto `.hestia` e não muda o 3D do editor: só mostra, em
 * Ferramentas externas, o botão que pede um quadro ao processo externo.
 */
import { create } from 'zustand';
import { safeGet, safeSet } from './storage.ts';

export const CHAVE_RENDER_EXTERNO = 'hestia.exp.renderExterno';

export function lerRenderExterno(): boolean {
  return safeGet(CHAVE_RENDER_EXTERNO) === 'true';
}

export const useRenderExterno = create<{ ativo: boolean }>(() => ({ ativo: lerRenderExterno() }));

export function gravarRenderExterno(ativo: boolean): void {
  safeSet(CHAVE_RENDER_EXTERNO, ativo ? 'true' : 'false');
  useRenderExterno.setState({ ativo });
}
