/**
 * Catálogo de texturas online (somente consulta e download; as imagens NÃO vão na release).
 *
 * O bucket público guarda `textures/<Id>/{Color,NormalDX,Roughness}.jpg`. Um `catalogo.json` (gerado por
 * `scripts/texturas-catalogo.mts`) lista as texturas, e um único atlas de miniaturas evita centenas de requisições.
 * Este módulo é puro (sem rede, sem DOM): serve ao script que gera o catálogo e ao app que o lê.
 */
/** Pasta do catálogo dentro do bucket (fora de qualquer pasta de textura). */
export declare const CATALOGO_PASTA = "textures/_catalogo";
export declare const CATALOGO_ARQUIVO = "textures/_catalogo/catalogo.json";
/** Nome do arquivo do atlas de miniaturas: leva o hash do conteúdo, então cada atlas novo tem endereço novo (sem cache velho). */
export declare const CATALOGO_MINIATURAS_PREFIXO = "miniaturas";
export declare const nomeDoAtlas: (hash: string) => string;
export declare const CATALOGO_VERSAO = 1;
export interface TexturaMapas {
    /** Caminho no bucket (ex.: `textures/Bricks003/Color.jpg`). */
    cor: string;
    normal?: string;
    rugosidade?: string;
}
/** Hash (ETag do bucket) de cada mapa: identifica o conteúdo sem baixar o arquivo. */
export type TexturaHashes = Partial<Record<'cor' | 'normal' | 'rugosidade', string>>;
export interface TexturaItem {
    /** Nome da pasta (ex.: `Bricks003`). Identifica a textura. */
    id: string;
    /** Nome legível (ex.: `Bricks 003`). */
    nome: string;
    /** Prefixo do id sem a numeração (ex.: `Bricks`). */
    categoria: string;
    /** Soma dos bytes dos mapas (estimativa do download). */
    bytes: number;
    mapas: TexturaMapas;
    /** ETag de cada mapa (quando o gerador a conhece). Serve de `hash` ao entregar a textura ao renderizador. */
    hashes?: TexturaHashes;
    /** Posição da miniatura no atlas (0..n-1), ou ausente se não houver. */
    icone?: number;
}
export interface TexturasCatalogo {
    versao: number;
    gerado: string;
    /**
     * Atlas de miniaturas: grade de `lado`×`lado` px com `colunas` colunas. `arquivo` é relativo à pasta do próprio
     * `catalogo.json` (o atlas fica ao lado dele); o app o resolve a partir de onde baixou o catálogo.
     */
    miniaturas?: {
        arquivo: string;
        lado: number;
        colunas: number;
    };
    itens: TexturaItem[];
}
/** `Asphalt020L` → `Asphalt`; `WoodSiding012` → `WoodSiding`. Sem dígitos: o próprio id. */
export declare function categoriaDaTextura(id: string): string;
/** `WoodFloor012` → `Wood Floor 012`; `Asphalt020L` → `Asphalt 020L`. */
export declare function nomeDaTextura(id: string): string;
export interface ChaveBucket {
    key: string;
    size: number;
    /** ETag devolvida pela listagem do bucket (sem aspas). */
    etag?: string;
}
/**
 * Monta o catálogo a partir da listagem do bucket. Ignora o que não for `textures/<Id>/<arquivo>.jpg`, a pasta
 * `_catalogo` e texturas sem mapa de cor. Ordena por categoria e depois por nome.
 */
export declare function montarCatalogo(chaves: readonly ChaveBucket[], opts?: {
    gerado?: string;
    miniaturas?: TexturasCatalogo['miniaturas'];
}): TexturasCatalogo;
/** Une a base pública e um caminho do bucket, sem barras duplicadas. Caminho que já é uma URL absoluta fica como está. */
export declare function urlTextura(base: string, caminho: string): string;
/** Posição (px) do ícone no atlas, para `background-position` (valores positivos). */
export declare function posicaoIcone(m: NonNullable<TexturasCatalogo['miniaturas']>, icone: number): {
    x: number;
    y: number;
};
/** Validação defensiva do JSON baixado: devolve o catálogo limpo ou `null` se não servir. Descarta itens inválidos. */
export declare function validarCatalogo(raw: unknown): TexturasCatalogo | null;
export type SlotTextura = 'color' | 'normal' | 'roughness';
export interface MapaResolvido {
    slot: SlotTextura;
    /** Identificador estável do mapa, `<idDaTextura>:<slot>`. */
    textureId: string;
    /** Caminho no bucket. */
    caminho: string;
    /** URL absoluta, endereçável. */
    uri: string;
    mime: 'image/jpeg';
    /** ETag do bucket; sem ela, o próprio caminho (estável enquanto o arquivo não muda de nome). */
    hash: string;
    /** Só no slot `normal`: `dx` quando o arquivo é `NormalDX` (verde invertido), `gl` nos demais. */
    convencaoNormal?: 'gl' | 'dx';
}
/** Os mapas de uma textura do catálogo prontos para entregar a um renderizador (cor, normal, rugosidade; só os que existem). */
export declare function mapasDaTextura(item: TexturaItem, base: string): MapaResolvido[];
