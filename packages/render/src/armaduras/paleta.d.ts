import { CORES_PAPEL_ARMADURA_DETALHAMENTO, COR_ARMADURA_MONOCROMATICA, type ArmaduraPapel, type EstiloDetalhamentoResolvido } from '@hestia/model';
/**
 * Paleta e categorias de cor das armaduras, compartilhadas pelo overlay 3D (`model3d/armaduraOverlay.ts`) e pela
 * projeção 2D (`armaduras/tipos.ts`). Módulo puro (sem THREE/DOM) para os dois lados usarem exatamente as mesmas
 * cores: longitudinal de viga (e barras sem tipo) fica vermelho `#e11d48`; longitudinal de pilar usa azul
 * `#2563eb` para distinguir visualmente a armadura vertical do pilar das vigas.
 */
/** Tipos de elemento que o gerador de armadura atende. */
export type TipoElementoArmadura = 'column' | 'beam' | 'footing' | 'pile' | 'wall' | 'slab' | 'floor';
/** Papéis na ordem estável de legenda e de criação das camadas. */
export declare const PAPEIS_ARMADURA: readonly ArmaduraPapel[];
/** Cor especial da armadura longitudinal de pilar (vertical), distinta do vermelho das vigas. */
export declare const COR_LONGITUDINAL_PILAR = "#2563eb";
/** Cor de cada papel (hex válido para `THREE.Color` e para a legenda HTML). */
export declare const CORES_PAPEL_ARMADURA: Record<ArmaduraPapel, string>;
export declare const COR_FALLBACK_ARMADURA = "#94a3b8";
/**
 * Categoria de cor/agrupamento: os papéis comuns usam o próprio papel; `longitudinal` é separado em pilar
 * (`longitudinal:column`, azul) e viga (`longitudinal:beam`, vermelho). Barras manuais sem `elementoKind` ficam em
 * `longitudinal` (vermelho padrão, compatível com a API/testes antigos).
 */
export type CategoriaCorArmadura = ArmaduraPapel | 'longitudinal:column' | 'longitudinal:beam';
/** Ordem estável das categorias de cor (legenda/HUD e ordem de criação das malhas). */
export declare const CATEGORIAS_COR_ARMADURA: readonly CategoriaCorArmadura[];
/** Mapa opcional papel → cor (`#rrggbb` ou nome CSS), para a UI sobrescrever a paleta sugerida. */
export type MapaCoresPapelArmadura = Partial<Record<ArmaduraPapel, string>>;
/** Categoria de cor da barra considerando o tipo do elemento dono (pilar → azul; viga → vermelho). */
export declare function categoriaCorArmadura(papel: ArmaduraPapel, elementoKind?: TipoElementoArmadura | string): CategoriaCorArmadura;
/** Papel base de uma categoria de cor (para agregações por papel compatíveis). */
export declare function papelDaCategoriaCor(categoria: CategoriaCorArmadura): ArmaduraPapel;
/** Prefixo do elemento usado em categorias de cor de longitudinal (`column`/`beam`), quando houver. */
export declare function elementoKindDaCategoriaCor(categoria: CategoriaCorArmadura): 'column' | 'beam' | undefined;
/** Cor de uma categoria de cor (pilar azul, demais papéis na paleta padrão, fallback cinza seguro). */
export declare function corDaCategoriaArmadura(categoria: CategoriaCorArmadura): string;
/**
 * Cor sugerida para o papel/elemento: override explícito do chamador (mapa por papel) vence; depois o azul do
 * longitudinal de pilar (`elementoKind === 'column'`); depois a paleta padrão; depois cinza seguro.
 * Aceita `corDoPapelArmadura(papel, mapa?, elementoKind?)` (API 2D) e, por conveniência, o tipo do elemento como
 * segundo argumento (`corDoPapelArmadura('longitudinal', 'column')`).
 */
export declare function corDoPapelArmadura(papel: ArmaduraPapel, mapaOuElemento?: MapaCoresPapelArmadura | TipoElementoArmadura | string, elementoKind?: TipoElementoArmadura | string): string;
/** Cor sugerida de uma barra considerando papel e tipo do elemento dono (atalho para `corDoPapelArmadura`). */
export declare function corDaBarraArmadura(papel: ArmaduraPapel, elementoKind?: TipoElementoArmadura | string, mapa?: MapaCoresPapelArmadura): string;
/** Reexporta as cores do perfil Detalhamento definidas com o estilo único no modelo. */
export { CORES_PAPEL_ARMADURA_DETALHAMENTO, COR_ARMADURA_MONOCROMATICA };
/** Opções de cor no perfil de detalhamento: override por papel, paleta (`detalhamento` ou `modelo`) e monocromático. */
export interface OpcoesCorDetalhamento {
    /** Override explícito por papel (vence a paleta, exceto o monocromático). */
    cores?: MapaCoresPapelArmadura;
    /** Tipo do elemento dono (só a paleta `modelo` separa longitudinal de pilar e de viga). */
    elementoKind?: TipoElementoArmadura | string;
    /** Resolução do perfil; ausente usa o padrão de detalhamento ligado. */
    estilo?: EstiloDetalhamentoResolvido;
}
/**
 * Cor de uma barra no perfil Detalhamento: monocromático (preto) > override > paleta `modelo` (cores do 3D) > cor única
 * por papel da paleta de detalhamento. O 3D continua usando `corDoPapelArmadura`/`CORES_PAPEL_ARMADURA` sem mudar.
 */
export declare function corDoPapelDetalhamento(papel: ArmaduraPapel, opts?: OpcoesCorDetalhamento): string;
/** Cor de uma primitiva no detalhamento (papel + tipo do elemento dono). */
export declare function corDaPrimitivaDetalhamento(primitiva: {
    papel: ArmaduraPapel;
    elementoKind?: TipoElementoArmadura | string;
}, estilo: EstiloDetalhamentoResolvido, cores?: MapaCoresPapelArmadura): string;
