/**
 * Erro do supervisor com código estável (a UI decide a ação pelo código).
 *
 * Fica em módulo próprio para a porta Tauri e o supervisor compartilharem o tipo sem ciclo de
 * execução (`portaTauri.ts` importa daqui, não do supervisor).
 */
export class ErroSupervisor extends Error {
  constructor(
    readonly codigo: string,
    mensagem: string,
  ) {
    super(mensagem);
    this.name = 'ErroSupervisor';
  }
}
