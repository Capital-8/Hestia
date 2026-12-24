import { type Ring, type Vec2 } from '@hestia/geom';
import { type DetalhePlanta, type PecaResolvida, type ResolucaoFamilia } from '@hestia/engine';
import { type Component, type PapelPeca, type Project } from '@hestia/model';
/** Cor (hex) do acabamento que o 3D usa para o papel da peça: overrides `acabCorpo/acabPorta/acabTampo`, material especial ou padrão do papel. */
export declare function corDoPapel(c: Component, papel: PapelPeca, materialPeca?: string): string | undefined;
/** Cor (hex) do material dos corpos do componente: o primeiro corpo sólido manda, como no 3D do projeto. */
export declare function corDosCorpos(p: Pick<Project, 'materials'>, res: Pick<ResolucaoFamilia, 'corpos'>): string | undefined;
/** Peça de vidro: material da peça com "vidro" ou acabamento resolvido do grupo vidro. */
export declare function pecaDeVidro(c: Component, q: PecaResolvida): boolean;
/** Ponto local do móvel (espelhado em x quando `mirrored`, depois girado) no mundo. */
export declare function pontoNoMundo(c: Component, lx: number, ly: number): Vec2;
export declare function anelRetangulo(c: Component, x0: number, y0: number, x1: number, y1: number): Ring;
/** Contorno da peça vista de cima: polígono real (eixo z) ou o retângulo da projeção (`extensao` x × y, qualquer eixo). */
export declare function anelDaPecaEmPlanta(c: Component, peca: PecaResolvida): Ring;
/**
 * Silhueta (mundo) dos corpos da família na planta, um anel anti-horário por contorno; `[]` sem corpos ou no nível grosseiro (B3).
 * Usa a matriz 3D da instância (ficha B3b): um tubo inclinado sai deitado na planta.
 */
export declare function aneisDosCorpos(c: Component, res: Pick<ResolucaoFamilia, 'corpos'>, detalhe: DetalhePlanta): Ring[];
