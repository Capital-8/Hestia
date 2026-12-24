import type { CadUnit } from '@hestia/model';
/**
 * Leitor de DXF de levantamento topográfico (ficha I1). Lê as entidades com cota e as separa por camada em pontos, polilinhas
 * de cota constante (candidatas a curva de nível) e polilinhas de cota variável (candidatas a linha de quebra). Só
 * produz as FONTES do terreno: não gera malha, curva de nível nem perfil (isso é do kernel). Tudo em metros (a unidade do
 * arquivo é aplicada em x, y e z), no sistema do arquivo.
 *
 * Entidades lidas: `POINT`, `LWPOLYLINE` (elevação no código 38), `POLYLINE` (3D com cota por `VERTEX`, ou 2D com a
 * elevação do cabeçalho), `LINE` e `3DFACE` (só os vértices, como pontos). Blocos (`INSERT`) não são expandidos.
 */
/** Polilinha de cota constante: candidata a curva de nível. `xy` = x0, y0, x1, y1... */
export interface PolilinhaConstante {
    z: number;
    xy: number[];
    fechada: boolean;
}
/** Contagens de uma camada, só das entidades COM cota (as sem cota ficam em `semCota`). */
export interface ContagemCamada {
    /** Entidades lidas com cota (POINT, LINE, polilinhas e 3DFACE contam 1 cada). */
    entidades: number;
    /** Pontos soltos (POINT e vértices de 3DFACE). */
    pontos: number;
    constantes: number;
    variaveis: number;
    /** Entidades com z = 0 em arquivo que tem outras cotas, ignoradas por padrão (um ponto de 3DFACE conta como entidade). */
    semCota: number;
}
export interface CamadaLevantamento {
    nome: string;
    /** x0, y0, z0, x1, y1, z1... */
    pontos: number[];
    constantes: PolilinhaConstante[];
    /** Polilinhas de cota variável: x0, y0, z0, x1... Se fechada no arquivo, o primeiro vértice é repetido no fim. */
    variaveis: number[][];
    contagem: ContagemCamada;
    /** Faixa de z das entidades com cota (null = nenhuma). */
    zMin: number | null;
    zMax: number | null;
}
/** Avisos do leitor, por código (a interface traduz): `bulge` arcos tratados como retas; `malha` POLYLINE de malha ignorada;
 * `bloco` INSERT não expandido; `unidade` INSUNITS desconhecido (assumido metros). `n` = quantas ocorrências. */
export interface AvisoLevantamento {
    codigo: 'bulge' | 'malha' | 'bloco' | 'unidade';
    n: number;
}
export interface LevantamentoDxf {
    nome: string;
    /** Unidade aplicada (a do arquivo, ou a pedida em `opcoes.unit`). */
    unit: CadUnit;
    /** Unidade declarada no arquivo (`$INSUNITS`). */
    unitDetectada: CadUnit;
    unitScale: number;
    camadas: CamadaLevantamento[];
    /** O arquivo tem alguma cota diferente de zero. */
    temCotas: boolean;
    /** Faixa de z de todas as entidades com cota (null = nenhuma). */
    zMin: number | null;
    zMax: number | null;
    avisos: AvisoLevantamento[];
}
export interface OpcoesLevantamento {
    /** Força a unidade (ausente = a do `$INSUNITS`). */
    unit?: CadUnit;
    /** Trata z = 0 como cota válida mesmo em arquivo com outras cotas (padrão: ignora e conta à parte). */
    incluirSemCota?: boolean;
}
/**
 * Lê o texto de um DXF de levantamento. As camadas saem na ordem em que aparecem; só entram as que têm entidade lida.
 * `nome` é o nome do arquivo (sem extensão), devolvido em `nome`.
 */
export declare function lerLevantamentoDxf(texto: string, nome?: string, opcoes?: OpcoesLevantamento): LevantamentoDxf;
