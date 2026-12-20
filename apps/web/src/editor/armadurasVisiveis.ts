import { create } from 'zustand';
import { safeGet, safeSet } from './storage.ts';

/**
 * Estado global da visualização nativa das armaduras no 3D (preferência de sessão, persistida no navegador).
 *
 * Modos: `off` (desligado), `sobrepor` (barras desenhadas por cima do modelo normal, padrão ao ligar) e `isolar`
 * (só as barras ficam visíveis no viewport 3D; o modelo é oculto apenas durante o desenho, sem alterar o projeto).
 * Módulo dedicado para não inchar `state.ts`: a faixa, o HUD e o `ViewportCanvas` assinam o mesmo store.
 */
export type ModoArmaduras = 'off' | 'sobrepor' | 'isolar';

export const CHAVE_ARMAZENAMENTO_ARMADURAS = 'hestia.armaduras.modo';

export function modoArmadurasValido(v: unknown): v is ModoArmaduras {
  return v === 'off' || v === 'sobrepor' || v === 'isolar';
}

function lerModoInicial(): ModoArmaduras {
  const salvo = safeGet(CHAVE_ARMAZENAMENTO_ARMADURAS);
  return modoArmadurasValido(salvo) ? salvo : 'off';
}

interface EstadoArmadurasVisiveis {
  modo: ModoArmaduras;
}

export const useArmadurasVisiveis = create<EstadoArmadurasVisiveis>(() => ({ modo: lerModoInicial() }));

export function getModoArmaduras(): ModoArmaduras {
  return useArmadurasVisiveis.getState().modo;
}

export function assinarModoArmaduras(cb: () => void): () => void {
  if (typeof cb !== 'function') return () => undefined;
  return useArmadurasVisiveis.subscribe(cb);
}

export function definirModoArmaduras(modo: ModoArmaduras): ModoArmaduras {
  if (!modoArmadurasValido(modo)) return getModoArmaduras();
  if (getModoArmaduras() === modo) return modo;
  useArmadurasVisiveis.setState({ modo });
  safeSet(CHAVE_ARMAZENAMENTO_ARMADURAS, modo);
  return modo;
}

/** "Mostrar/Ocultar armaduras": alterna `off` ↔ `sobrepor` (o último modo visível não é preservado). */
export function alternarArmaduras(): ModoArmaduras {
  const atual = getModoArmaduras();
  return definirModoArmaduras(atual === 'off' ? 'sobrepor' : 'off');
}

/** "Isolar armaduras": alterna `isolar` ↔ `sobrepor`; a partir de `off` liga direto em `isolar`. */
export function alternarIsolamentoArmaduras(): ModoArmaduras {
  const atual = getModoArmaduras();
  return definirModoArmaduras(atual === 'isolar' ? 'sobrepor' : 'isolar');
}
