import type { Id, Material, OpeningGlassKind } from '@hestia/model';
export interface AparenciaVidro {
    color: string;
    /** Opacidade 0..1 (substitui a do material base). */
    opacity: number;
    /** Brilho 0 (fosco) … 1 (espelhado). Ausente = o do material base. */
    gloss?: number;
    /** Metalicidade 0..1 (para vidro refletivo/espelhado). */
    metal?: number;
}
/** Aparência dos tipos de vidro que não são incolores. */
export declare const APARENCIA_VIDRO: Readonly<Record<Exclude<OpeningGlassKind, 'clear'>, AparenciaVidro>>;
/**
 * Id do material da peça de vidro: o do projeto para incolor ou sem tipo (comportamento de antes); para os demais,
 * `<id do material>#<tipo>`, resolvido por `materialNoProjeto`.
 */
export declare function materialDoVidro(materialId: Id, kind?: OpeningGlassKind): Id;
/**
 * Material a desenhar para o id de uma peça: o do projeto (inalterado) ou, para `<base>#<tipo>`, uma cópia do material base
 * com a aparência do tipo. A cópia é guardada em cache pela base e pelo tipo (tipos diferentes nunca se misturam) e não
 * entra em `materiais`.
 */
export declare function materialNoProjeto(materiais: Readonly<Record<Id, Material>>, id: Id): Material | undefined;
