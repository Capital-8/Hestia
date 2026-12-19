import { definirMaterialDaFace, definirMaterialDaPeca } from '@hestia/model';
import type { VisualizadorFamilia } from '@hestia/render';
import type { DragEvent } from 'react';
import { executarPeca } from './familiaPecaAviso.ts';
import { useFamilia } from './familiaStore.ts';

/** Aceita materiais arrastados da biblioteca sobre o 3D. */
export function arrastarMaterialSobre(e: DragEvent<HTMLDivElement>): void {
  if (e.dataTransfer.types.includes('application/x-hestia-material') || e.dataTransfer.types.includes('text/plain')) e.preventDefault();
}

/** Soltar um material da biblioteca no 3D aplica na peça (ou na face sob o cursor) como UM passo de desfazer. */
export function soltarMaterial3D(
  e: DragEvent<HTMLDivElement>,
  visualizador: VisualizadorFamilia | null,
  t: (chave: 'fame_mat_face' | 'fame_mat_peca') => string,
): void {
  const id = e.dataTransfer.getData('application/x-hestia-material') || e.dataTransfer.getData('text/plain');
  if (id === '') return;
  e.preventDefault();
  const alvo = visualizador?.pecaSobrePonto(e.clientX, e.clientY) ?? null;
  if (alvo === null) return;
  const st = useFamilia.getState();
  if (st.materialNaFace && alvo.face !== null) {
    executarPeca(t('fame_mat_face'), (f) => definirMaterialDaFace(f, alvo.pecaId, alvo.face!, id));
  } else {
    executarPeca(t('fame_mat_peca'), (f) => definirMaterialDaPeca(f, alvo.pecaId, id));
  }
  st.set({ materialAtivo: id });
}
