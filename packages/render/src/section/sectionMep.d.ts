import { type SectionLine } from '@hestia/engine';
import { type Component, type Id, type Project } from '@hestia/model';
import type { LabelOp, PlanTheme, StrokeOp } from '../plan/types.ts';
/** Cor de exibição (#rrggbb) do sistema MEP do componente (ou do domínio da 1ª ligação); `undefined` fora de MEP. */
export declare function corSistemaNoCorte(p: Project, componentId: Id | undefined): string | undefined;
/** Resolve cor de preenchimento e contorno do corpo MEP respeitando sistema e clareamento. */
export declare function estiloMepNoCorte(p: Project, componentId: Id | undefined, fundoPadrao: string, bordaPadrao: string, ptColor?: string | null): {
    fundo: string;
    borda: string;
};
/** Projeta um ponto do mundo no plano `(t, z, prof)` da linha de corte. */
export declare function projetarMundoNoCorte(plano: SectionLine, pt: readonly [number, number, number]): {
    t: number;
    z: number;
    prof: number;
};
/** Lista as portas no mundo de `c` com a cota Z ajustada pela elevação do nível (mesmo mundo da geometria do corte). */
export declare function ligacoesNoCorteDoComponente(p: Project, c: Component): {
    posicaoCorte: readonly [number, number, number];
    id: string;
    nome: string;
    dominio: import("@hestia/model").DominioLigacao;
    sistema: string | null;
    secao: import("@hestia/model").SecaoLigacao;
    posicao: [number, number, number];
    direcao: [number, number, number];
    diametro: number;
    largura: number;
    altura: number;
    fluxo: import("@hestia/model").FluxoLigacao;
    aceita: import("@hestia/model").DominioLigacao[];
    propriedades: Record<string, number>;
    propagaParametro: string | null;
    encaixe?: {
        tipo: "bolsa" | "ponta";
        profundidade: number;
        aceitaMesmoTipo: boolean;
    };
    flexivel?: boolean;
    posicaoMundo: [number, number, number];
    direcaoMundo: [number, number, number];
    dnNominal?: number;
}[];
/** Halos e setas das ligações MEP selecionadas ou abertas dos componentes selecionados em `(t, z)`. */
export declare function halosLigacaoNoCorte(p: Project, plano: SectionLine, highlight: {
    selection: Id[];
    hover: Id | null;
    ligacao?: {
        componentId: Id;
        ligacaoId: string;
    } | null;
}, zoom: number, theme: PlanTheme, hidden?: ReadonlySet<Id>): {
    strokes: StrokeOp[];
    labels: LabelOp[];
};
