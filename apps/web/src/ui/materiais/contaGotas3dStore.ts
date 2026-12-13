import { create } from 'zustand';

export interface AlvoContaGotas3d {
  materialId: string;
  elementId: string | null;
}

interface Estado {
  ativo: boolean;
  alvo: AlvoContaGotas3d | null;
  definirAtivo(v: boolean): void;
  capturar(alvo: AlvoContaGotas3d): void;
  limpar(): void;
}

/** Conta-gotas do 3D normal: modo ligado e material capturado (o painel e o destaque seguem `alvo`). */
export const useContaGotas3d = create<Estado>((set) => ({
  ativo: false,
  alvo: null,
  definirAtivo: (v) => set(v ? { ativo: true } : { ativo: false }),
  capturar: (alvo) => set({ alvo, ativo: false }),
  limpar: () => set({ alvo: null, ativo: false }),
}));
