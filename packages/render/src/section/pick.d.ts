import { type Box, type MultiPolygon, type Vec2 } from '@hestia/geom';
import { type SectionLine, type SectionOrigin, type SectionPart, type SectionResult } from '@hestia/engine';
import { type GraphicsCategory, type Id, type Project } from '@hestia/model';
/** O mínimo do projeto que o picking do corte lê (categorias dos elementos e visibilidade da vista de corte). */
type SecaoProject = Pick<Project, 'elements' | 'componentFamilies' | 'graphics' | 'sectionGraphics'>;
export { massasNaCaixaDoCorte, pickMassaNoCorte } from './massa.ts';
/**
 * Seleção nos cortes e elevações (decisão 0016, seção "Seleção em cortes e elevações"). Trabalha só com o resultado
 * do motor: os polígonos visíveis (linha oculta já aplicada) e a origem de cada item. Não recalcula geometria.
 */
/** Elemento sob o ponto: o id do modelo e a categoria gráfica (parede, porta, janela, piso, laje, telhado, escada). */
export interface SectionPick {
    id: Id;
    kind: GraphicsCategory;
}
/** Item visível de um corte ou elevação, com os elementos que o originaram. */
export interface SectionItem {
    /** Distância do plano (0 no corte). */
    depth: number;
    /** Empate na mesma profundidade: corte (0), vão (1), além (2). Mesma ordem da oclusão no motor. */
    rank: number;
    polygons: MultiPolygon;
    /** Donos do item: um para parede, piso, laje, telhado, escada e vão; no corte unido, as origens de `sources`. */
    owners: SectionPick[];
    box: Box;
    /** Peças por origem do corte unido (decisão 0016 §7); ausente quando o motor não separa as origens. */
    parts?: SectionPart[];
}
/**
 * Dono de uma origem do motor (parede, piso, laje, telhado, escada...). Com o projeto, a categoria sai do elemento
 * verdadeiro (`categoriaDoElemento`, inclusive a disciplina da família do componente); sem ele (resultado sintético),
 * cai no kind do campo — ainda assim a categoria é resolvida pelo modelo, nunca por uma tabela paralela aqui.
 */
export declare function ownerOf(o: SectionOrigin, p?: SecaoProject): SectionPick | null;
/**
 * Itens visíveis do corte, na ordem do picking: do mais perto ao mais longe (profundidade); em empate, corte antes de
 * vão e vão antes do além; por fim, a ordem da lista do motor. É a ordem de oclusão do motor, então o que está na
 * frente vem primeiro (a pintura faz o inverso: o mais longe primeiro e o corte por último).
 */
export declare function sectionItems(s: SectionResult, hidden?: ReadonlySet<Id>, p?: Pick<Project, 'elements' | 'componentFamilies' | 'graphics' | 'sectionGraphics'> & Partial<Pick<Project, 'levels'>>, bloqueados?: ReadonlySet<Id>): SectionItem[];
/**
 * Elemento sob o ponto (t, z) do corte ou da elevação. Duas passagens sobre os itens visíveis, cada uma do mais perto
 * ao mais longe: primeiro o interior (o que está visível sob o ponto ganha); se nenhum contém o ponto, a borda a
 * `tolerance` (unidades do desenho: o chamador converte os 4 px com `4 / zoom`). Itens totalmente ocultos não entram:
 * não são selecionáveis, intencional.
 *
 * Corte unido (decisão 0016 §7): com `parts`, o dono é o da peça cujo polígono contém o ponto (interior) ou, na
 * segunda passagem, o da peça mais próxima da borda dentro da tolerância. Sem `parts`, vale o primeiro de `sources`.
 */
export declare function pickSection(s: SectionResult, point: Vec2, tolerance?: number, hidden?: ReadonlySet<Id>, project?: SecaoProject, bloqueados?: ReadonlySet<Id>): SectionPick | null;
export interface SectionLigacaoPick {
    componentId: Id;
    ligacaoId: string;
    point: Vec2;
    distance: number;
}
/** Seleciona a ligação MEP mais próxima de `point` (t, z) no corte/elevação dentro de `tolerance` (exclui ocultos e bloqueados). */
export declare function pickSectionLigacao(p: Project, plano: SectionLine, point: Vec2, tolerance: number, hidden?: ReadonlySet<Id>, bloqueados?: ReadonlySet<Id>): SectionLigacaoPick | null;
