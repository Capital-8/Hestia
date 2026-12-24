/**
 * Prontidão do kernel/geometria para os caches de desenho (prancha e corte): o corte e as camadas de terreno, massa,
 * guarda-corpo e cortina vêm do kernel e mudam quando ele fica pronto. A assinatura textual abaixo entra nas chaves
 * dos caches: enquanto qualquer parte não estiver pronta, o que foi desenhado (inclusive vazio) não vale para depois.
 * Leituras baratas (só flags), feitas quando a chave é montada, nunca por quadro de pintura.
 */
export declare function kernelDoDesenhoPronto(): boolean;
/** Assinatura estável da prontidão do kernel para entrar nas chaves de cache do desenho. */
export declare function assinaturaDoKernelDoDesenho(): string;
