import { despachoPronto, gerenciadorDoKernel, kernelPendente, servicoCortina, servicoGuardaCorpo, servicoMassa, servicoTerreno } from '@hestia/engine';

/**
 * Prontidão do kernel/geometria para os caches de desenho (prancha e corte): o corte e as camadas de terreno, massa,
 * guarda-corpo e cortina vêm do kernel e mudam quando ele fica pronto. A assinatura textual abaixo entra nas chaves
 * dos caches: enquanto qualquer parte não estiver pronta, o que foi desenhado (inclusive vazio) não vale para depois.
 * Leituras baratas (só flags), feitas quando a chave é montada, nunca por quadro de pintura.
 */
export function kernelDoDesenhoPronto(): boolean {
  return (
    !kernelPendente() &&
    (despachoPronto() || gerenciadorDoKernel()?.ligado === true) &&
    servicoCortina().pronto() &&
    servicoGuardaCorpo().pronto() &&
    servicoMassa().pronto() &&
    servicoTerreno().pronto()
  );
}

/** Assinatura estável da prontidão do kernel para entrar nas chaves de cache do desenho. */
export function assinaturaDoKernelDoDesenho(): string {
  const p = kernelPendente() ? '0' : '1';
  const d = despachoPronto() || gerenciadorDoKernel()?.ligado === true ? '1' : '0';
  const s = `${servicoCortina().pronto() ? '1' : '0'}${servicoGuardaCorpo().pronto() ? '1' : '0'}${servicoMassa().pronto() ? '1' : '0'}${servicoTerreno().pronto() ? '1' : '0'}`;
  return `${p}${d}${s}`;
}
