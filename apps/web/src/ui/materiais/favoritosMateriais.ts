import { create } from 'zustand';

const CHAVE = 'hestia.materiais.favoritos';

function ler(): ReadonlySet<string> {
  try {
    const bruto = globalThis.localStorage?.getItem(CHAVE);
    const lista: unknown = bruto ? JSON.parse(bruto) : [];
    return new Set(Array.isArray(lista) ? lista.filter((x): x is string => typeof x === 'string') : []);
  } catch {
    return new Set();
  }
}

interface EstadoFavoritos {
  ids: ReadonlySet<string>;
  alternar(id: string): void;
}

/** Favoritos de materiais da biblioteca: preferência da pessoa neste computador (não vai ao arquivo do projeto). */
export const useFavoritosMateriais = create<EstadoFavoritos>((set, get) => ({
  ids: ler(),
  alternar: (id) => {
    const prox = new Set(get().ids);
    if (!prox.delete(id)) prox.add(id);
    try {
      globalThis.localStorage?.setItem(CHAVE, JSON.stringify([...prox]));
    } catch {
      /* sem armazenamento: o favorito vale só nesta sessão */
    }
    set({ ids: prox });
  },
}));
