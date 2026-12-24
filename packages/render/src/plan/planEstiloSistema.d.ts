/** Cor e tipo de linha por sistema (água fria, quente, esgoto, gás, incêndio...). Sem domínio conhecido, o traço segue a tinta. */
export declare function estiloDoSistema(dominio: string | undefined): {
    color?: string;
    dash?: [number, number];
};
