import { type Vec2 } from '@hestia/geom';
import { type MalhaTerreno } from '@hestia/engine';
import type { Id, Material, Project, ProjectSettings, Terrain, TerrainRegion } from '@hestia/model';
import { soloDoTerreno } from '@hestia/model';
import { type SolidBatch } from './solids.ts';
/**
 * Terreno na vista 3D (PLANO A.8 item 6). A malha NÃO nasce aqui: vem do kernel (`servicoTerreno().malha`, superfície proposta) e este arquivo só a
 * transforma em lotes da categoria `site`, um por terreno e por material, com a faixa de índices (`ElementRange`, decisão 0016) de cada terreno e de cada
 * região. Sem kernel, o terreno é só a borda tracejada de reserva (a `borda` do modelo ou a envoltória convexa das fontes, que são dado do modelo).
 * O lote (`kind: 'lot'`) não entra no 3D.
 */
/** Cor do terreno sem material nem cor (areia). */
export declare const COR_PADRAO_TERRENO = "#b5a27a";
/** Prefixo do id de material sintético de cor avulsa (`color` do terreno ou da região): `tn_cor_<hex sem #>`. */
export declare const PREFIXO_COR_TN = "tn_cor_";
/** De onde a cena lê a malha do terreno: o serviço do kernel (único caminho; nenhum TS gera a malha). Os testes injetam o deles. */
export interface FonteTerreno {
    pronto(): boolean;
    /** Superfície proposta de todos os terrenos, ou `null` sem kernel (ou com o kernel recusando os dados). */
    malha(p: Project): MalhaTerreno[] | null;
}
export declare const fonteDoServicoTerreno: FonteTerreno;
/** Material sintético de uma cor avulsa, ou `undefined` se o id não é de cor do terreno. Fosco e opaco. */
export declare function materialDeCorTN(id: Id): Material | undefined;
/**
 * Material de uma parte da malha: o da região (material, senão cor), senão o do terreno (material, senão cor), senão a cor padrão. A saia e a base
 * (`regiao` nula) usam o terreno.
 */
export declare function materialDoTerreno(p: Pick<Project, 'materials'>, t: Terrain, regiao: TerrainRegion | null): Id;
/**
 * Material do solo (saia e base): o do tipo do terreno; sem tipo, ou com o tipo sem solo, o da superfície (o desenho de antes do tipo). `t` é o terreno
 * já resolvido pelo tipo (`terrenoComTipo`) e `solo` o que `soloDoTerreno` devolve.
 */
export declare function materialDoSolo(p: Pick<Project, 'materials'>, t: Terrain, solo: ReturnType<typeof soloDoTerreno>): Id;
/** Regiões de cada terreno, na ordem de `order` (e id). Um passo só sobre os elementos. */
export declare function regioesPorTerreno(p: Pick<Project, 'elements'>): Map<Id, TerrainRegion[]>;
/** Terrenos do projeto, na ordem de `order` (e id). */
export declare function terrenosDoProjeto(p: Pick<Project, 'elements'>): Terrain[];
/**
 * Lotes de UM terreno (categoria `site`): um por material. A superfície de cada região vai na faixa da região (clicar nela seleciona a região); a
 * superfície sem região, a saia e a base vão na faixa do terreno. Região oculta (`regiaoOculta`) fica na faixa do terreno, com a cor dela.
 */
export declare function solidosDoTerreno(p: Pick<Project, 'materials' | 'elements'> & {
    settings?: ProjectSettings;
}, bruto: Terrain, regioes: readonly TerrainRegion[], malha: MalhaTerreno, regiaoOculta?: (regiaoId: Id) => boolean): SolidBatch[];
/**
 * Chave de conteúdo de UM terreno na cena 3D: a marca da vista (tema, arestas, sombras, estilo, categoria `site`, kernel pronto), o que o desenha (fontes,
 * borda, espessura, material e cor), as regiões dele e os materiais que usam. Nome, rótulos, pontos cotados e `mostrarExistente` não entram. Editar um
 * terreno só muda a chave dele.
 */
export declare function chaveDoTerreno(p: Pick<Project, 'materials'> & {
    settings?: ProjectSettings;
}, bruto: Terrain, regioes: readonly TerrainRegion[], marca: string, regiaoOculta?: (regiaoId: Id) => boolean): string;
/** Polígono de reserva do terreno sem kernel: a borda do modelo, senão a envoltória convexa das fontes (pontos, curvas e quebras). `null` = menos de 3 pontos distintos. */
export declare function poligonoDeReserva(t: Terrain): Vec2[] | null;
/** Cota média das fontes do terreno (onde a borda de reserva é desenhada); 0 sem fontes. */
export declare function cotaDeReserva(t: Terrain): number;
/** Segmentos (pares de pontos x, y, z) do contorno fechado `anel` tracejado com `traco` e `vao` (m) na cota `z`. O padrão corre contínuo ao longo do perímetro. */
export declare function tracejarAnel(anel: readonly Vec2[], z: number, traco: number, vao: number): number[];
/** Borda tracejada de reserva do terreno (posições dos segmentos, x, y, z em pares), ou `null` se as fontes não formam polígono. Traço proporcional ao perímetro. */
export declare function bordaTracejadaDeReserva(t: Terrain): number[] | null;
