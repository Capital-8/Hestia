import { componentesDaFamilia } from '@hestia/model';
import { editor } from '../../editor/controller.ts';
import { idsAbertosNestaSessao, proximoIdDeCaixaria, registrarIdAberto } from './familiaNovo.ts';
import { lerMeusModelosDoNavegador } from './meusModelos.ts';
import { useFamilia } from './familiaStore.ts';

/*
 * Pontes do editor de famílias com o projeto aberto e com "Meus modelos" (para ids e avisos). Só leem o estado.
 */

/** Quantos módulos do projeto aberto usam a família `id`. */
export function usosNoProjeto(id: string): number {
  return componentesDaFamilia(editor.store.project, id).length;
}

/**
 * Id novo para uma caixaria, livre entre os ids da sessão, de Meus modelos, do projeto aberto e da família em edição.
 * Registra o id como usado nesta sessão.
 */
export function novoIdDeCaixaria(): string {
  const id = proximoIdDeCaixaria([
    ...idsAbertosNestaSessao(),
    ...lerMeusModelosDoNavegador().map((f) => f.id),
    ...Object.keys(editor.store.project.componentFamilies ?? {}),
    useFamilia.getState().familia().id,
  ]);
  registrarIdAberto(id);
  return id;
}
