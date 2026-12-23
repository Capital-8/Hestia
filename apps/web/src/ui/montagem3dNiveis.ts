import type { ResolvedLevel } from '@hestia/engine';
import type { ClienteResolucao } from '@hestia/engine/src/worker/cliente.ts';
import type { Id, Project } from '@hestia/model';
import { editor } from '../editor/controller.ts';
import type { FonteWorker } from './montagem3dProgressiva.ts';

/**
 * Fonte de níveis da montagem 3D no worker (ver `packages/engine/src/worker`): reutiliza o worker compartilhado de
 * resolução do editor (em vez de abrir uma nova VM de worker e clonar o projeto inteiro), com cancelamento por tipo e
 * sem desligar o cliente compartilhado ao desmontar a vista 3D.
 */
export function criarFonteNiveisWorker(opcoes: { cliente?: ClienteResolucao } = {}): FonteWorker | null {
  const compartilhado = !opcoes.cliente;
  const cliente = opcoes.cliente ?? editor.fluxo.resolucao.clienteResolucao;
  if (cliente.modo !== 'worker') return null;
  /** Uma versão por projeto: a estrutura atravessa o `postMessage` uma vez e o worker a reaproveita nos pedidos seguintes. */
  const versoes = new WeakMap<Project, number>();
  let proximaVersao = 1;
  const versaoDe = (projeto: Project): number => {
    const existente = versoes.get(projeto);
    if (existente !== undefined) return existente;
    const nova = proximaVersao++;
    versoes.set(projeto, nova);
    return nova;
  };
  return {
    iniciar(projeto: Project): void {
      versaoDe(projeto);
    },
    pedir(nivel: Id, projeto: Project): Promise<ResolvedLevel> {
      return cliente.resolver('nivel', nivel, projeto, versaoDe(projeto)).then((valor) => {
        const resolvido = valor as ResolvedLevel;
        // O nível resolvido aqui também serve ao segundo plano da planta: sem isso os dois pedidos fariam o mesmo nível
        // duas vezes. O projeto tem de ser o mesmo (uma edição no meio do pedido invalida o resultado).
        if (editor.project === projeto) editor.fluxo.resolucao.semear(nivel, resolvido);
        return resolvido;
      });
    },
    cancelar(): void {
      if (compartilhado) cliente.cancelarPorTipo('nivel');
      else cliente.cancelarTodos();
    },
    encerrar(): void {
      if (compartilhado) cliente.cancelarPorTipo('nivel');
      else cliente.encerrar();
    },
  };
}
