import { create } from 'zustand';

/** Opções da janela de exportação IFC. Preferência da sessão: não vai para o projeto. */
export const useIfcExportPrefs = create<{
  /** Inclui a armadura (IfcReinforcingBar) na exportação IFC. Ligada por padrão. */
  incluirArmadura: boolean;
}>(() => ({ incluirArmadura: true }));
