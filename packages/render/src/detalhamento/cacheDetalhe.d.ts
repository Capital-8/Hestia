export declare function comCache<T>(elemento: object, chave: string, deps: readonly unknown[], montar: () => T): T;
export declare const chaveOpcoes: (o: {
    lang?: string;
    perfil?: string;
    escalaElevacao?: number;
    escalaCorte?: number;
    escalaForma?: number;
    escalaGanchos?: number;
    escalaPlanta?: number;
    marcasIguais?: string[];
    perdaPct?: number;
    coresTraco?: Readonly<Partial<Record<string, string>>>;
}, p: {
    lang?: string;
}) => string;
