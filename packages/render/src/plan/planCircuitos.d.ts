import { type EtiquetasMep, type Id, type Lang, type Project } from '@hestia/model';
import { type EtiquetaMep } from './planEtiquetasMep.ts';
import type { FillOp, StrokeOp } from './types.ts';
/** Véu e contorno na cor do circuito para os componentes visíveis do nível. */
export declare function destaquesDeCircuitos(p: Project, levelId: string, hidden: ReadonlySet<string> | undefined): {
    fills: FillOp[];
    strokes: StrokeOp[];
};
/** Texto da potência considerada do ponto ('100 VA'), com o separador decimal do idioma. */
export declare function textoEtiquetaPotencia(va: number, lang: Lang): string;
/** Contadores para os testes de fluidez: decisões de circuito/potência calculadas e reaproveitadas do cache. */
export declare function estatisticasEtiquetasCircuito(): {
    calculos: number;
    acertos: number;
};
export declare function zerarEstatisticasEtiquetasCircuito(): void;
/**
 * Etiquetas de circuito (C1, na cor do circuito, em cada ponto), de potência considerada ('100 VA') e de quadro (nome e
 * quantidade de circuitos), ficha F8. Ponto oculto pela disciplina não etiqueta; potência zero não etiqueta. Sem as
 * categorias ligadas, não gera nada.
 */
export declare function etiquetasDeCircuitos(p: Project, levelId: string, hidden: ReadonlySet<string> | undefined, escala: number, cfg: Pick<EtiquetasMep, 'circuito' | 'quadro' | 'potencia'>, lang?: Lang): EtiquetaMep[];
export interface SelecaoFluxoPlanta {
    circuitoDestaque?: Id | null;
    moduloDestaque?: {
        quadroId: Id;
        moduloId: Id;
    } | null;
}
/**
 * Realce do fluxo selecionado (ficha elet-quadro-fluxo): selecionar um disjuntor/módulo destaca o circuito inteiro
 * (pontos, eletrodutos/caixas do trajeto, cabos e o trajeto externo) em planta; selecionar um circuito destaca o
 * mesmo conjunto e o módulo/disjuntor fica realçado no painel do quadro. Puro e sem custo quando nada está selecionado.
 */
export declare function destaquesDoFluxoSelecionado(p: Project, levelId: string, hidden: ReadonlySet<string> | undefined, selecao: SelecaoFluxoPlanta, corFallback?: string): {
    fills: FillOp[];
    strokes: StrokeOp[];
};
