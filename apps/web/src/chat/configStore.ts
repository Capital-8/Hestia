/** Ações de configurar o provedor e esquecer a chave. */

import type { ChatTransport } from './client.ts';
import { salvarProvedor, type ChatPrefsStorage } from './prefs.ts';
import type { ChatState } from './storeTypes.ts';

export function criarAcoesDeConfiguracao({ get, set, prefs, mensagemDe, transporte }: {
  readonly get: () => ChatState;
  readonly set: (parte: Partial<ChatState>) => void;
  readonly prefs: ChatPrefsStorage | null;
  readonly mensagemDe: (erro: unknown) => string;
  readonly transporte: () => ChatTransport | null;
}): Pick<ChatState, 'configurar' | 'esquecerChave'> {
  return {
    async configurar(request) {
      const atual = transporte();
      if (!atual) {
        set({ configOpen: true, saving: false, configError: 'Conecte o bridge em loopback para configurar o provedor.' });
        return false;
      }
      const baseDoCatalogo = get().modelosBaseUrl;
      set({ saving: true, configError: null });
      try {
        const info = await atual.configure(request);
        if (transporte() !== atual) return false;
        const baseUrl = request.baseUrl.trim();
        set({
          info,
          saving: false,
          configError: null,
          configOpen: !info.configured,
          configBaseUrl: baseUrl,
          configModel: info.model,
        });
        // Outra base é outro catálogo: some com a lista antiga (a chave fica fora disso).
        if (baseDoCatalogo !== null && baseDoCatalogo !== baseUrl) get().limparModelos();
        if (info.configured) salvarProvedor(prefs, { baseUrl, model: info.model });
        return info.configured;
      } catch (erro) {
        if (transporte() === atual) set({ saving: false, configOpen: true, configError: mensagemDe(erro) });
        return false;
      }
    },
    async esquecerChave() {
      const atual = transporte();
      if (!atual?.esquecerChave) return;
      set({ saving: true, configError: null });
      try {
        const info = await atual.esquecerChave();
        if (transporte() !== atual) return;
        get().limparModelos();
        set({ info, saving: false, configError: null, configOpen: true });
      } catch (erro) {
        if (transporte() === atual) set({ saving: false, configError: mensagemDe(erro) });
      }
    },
  };
}
