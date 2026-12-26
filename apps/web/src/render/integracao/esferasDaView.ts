/** Fila das esferas de material da view Render: cache em disco no desktop e pedido ao motor pela sessão aberta. */

import type { RenderPerfil } from '../../editor/renderView.ts';
import { FilaEsferasMaterial } from '../materiais/filaEsferas.ts';
import { gravarCacheEsferaHost, lerCacheEsferaHost } from '../portaTauri.ts';
import type { RenderSessionStore } from '../session/store.ts';

export function criarFilaDeEsferas(perfil: RenderPerfil, sessao: () => RenderSessionStore | null): FilaEsferasMaterial {
  return new FilaEsferasMaterial({
    lerDisco: (hash, size) => (perfil === 'desktop' ? lerCacheEsferaHost(hash, size) : Promise.resolve(null)),
    gravarDisco: (hash, size, data) => (perfil === 'desktop' ? gravarCacheEsferaHost(hash, size, data) : Promise.resolve(false)),
    renderizar: async (pedido) => {
      const res = await sessao()?.pedirEsferaMaterial(
        pedido.hash,
        pedido.size,
        pedido.material,
        pedido.textures,
        10_000,
        pedido.studio,
        { ...(pedido.forma ? { forma: pedido.forma } : {}), ...(pedido.yawDeg ? { yawDeg: pedido.yawDeg } : {}) },
      );
      return res?.thumbBase64 ? `data:image/png;base64,${res.thumbBase64}` : null;
    },
  });
}
