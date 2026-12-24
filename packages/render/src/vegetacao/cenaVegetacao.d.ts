import { type Id, type Project } from '@hestia/model';
import { type GeometriaMalhaVegetacao } from './gerador.ts';
import { type CenaSnapshotVegetacao } from './exportaEstudio.ts';
/**
 * Vegetação do projeto no contrato de cena do render (0.3.0), por INSTÂNCIAS: um ativo por espécie e nível de detalhe
 * (`vegetation_asset`, invisível) e uma entidade `vegetation` por planta, só com o hash da malha compartilhada e a
 * matriz. O vento da cena vai em `overrides.__hestia_wind`. Nada aqui gera uma malha por planta.
 */
type Entidade = Record<string, unknown>;
export interface ConteudoVegetacao {
    entities: Entidade[];
    materials: Array<Record<string, unknown>>;
    textures: Array<Record<string, unknown>>;
    overrides: Record<string, {
        params: Record<string, unknown>;
    }>;
    /** Contagens para diagnóstico e testes. */
    resumo: {
        plantas: number;
        especies: number;
        aglomeradosTrepadeira: number;
    };
}
/** Matriz 4x4 (colunas) de uma instância: giro em Z, escala horizontal e vertical, posição. */
export declare function matrizDaInstancia(x: number, y: number, z: number, giro: number, sxy: number, sz: number): number[];
/** Aglomerado de folhas da trepadeira: cartões cruzados, com peso de vento nas pontas. Nasce em +X (a normal da face). */
export declare function malhaAglomeradoTrepadeira(lod: 0 | 1 | 2): GeometriaMalhaVegetacao;
/**
 * Parâmetros de vento do projeto para o motor (`__hestia_wind`). As chaves novas só saem quando o campo existe no
 * projeto: um arquivo antigo (ou um projeto sem `vento`) mantém exatamente as quatro chaves de sempre. O tempo do vídeo
 * continua sendo fornecido pelo motor; nada de `windTimeSec` aqui.
 */
export declare function paramsDeVento(p: Project): Record<string, unknown>;
export declare function conteudoDeVegetacao(p: Project, ocultos?: ReadonlySet<Id>): ConteudoVegetacao;
export type { CenaSnapshotVegetacao };
