import { type Project, type SheetViewSource } from '@hestia/model';
/** Na colocação: a moldura de planta cresce para os marcadores quando ainda cabe na área útil `area`; senão fica `size`. */
export declare function tamanhoComMarcadores(p: Project, view: SheetViewSource, scale: number, size: {
    w: number;
    h: number;
}, area: {
    w: number;
    h: number;
}): {
    w: number;
    h: number;
};
/**
 * Cresce a moldura da planta para os marcadores de corte e de elevação saírem inteiros: mede o que a vista desenha em
 * volta da obra e das linhas das vistas (o sítio distante não conta).
 */
export declare function comMarcadoresInteiros(p: Project, view: Extract<SheetViewSource, {
    kind: 'plan';
}>, scale: number, base: {
    w: number;
    h: number;
}): {
    w: number;
    h: number;
};
