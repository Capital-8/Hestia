import { criarClienteAvisos, type ClienteAvisos } from './avisosWorker.ts';

/**
 * Worker único compartilhado entre os avisos do projeto e do intervalo de vista (evita 2 VMs de worker e 2 clones do
 * projeto abertos ao mesmo tempo; encerra automaticamente quando ocioso).
 */
let clienteUnico: ClienteAvisos | null = null;

export function clienteAvisosCompartilhado(_qual: 'avisos' | 'vista'): ClienteAvisos {
  if (!clienteUnico) clienteUnico = criarClienteAvisos();
  return clienteUnico;
}

/** Encerra o worker compartilhado de avisos (ex.: ao trocar de projeto). */
export function encerrarClientesAvisos(): void {
  clienteUnico?.encerrar();
}
