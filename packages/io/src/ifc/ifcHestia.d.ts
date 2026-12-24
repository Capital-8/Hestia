/**
 * Extensão Hestia no IFC: o registro nativo viaja em property sets privados e o importador o reconstrói sem heurística.
 *
 * Formato (contrato com `ifcImport/hestia.ts`):
 *
 * - `Hestia_Element`, um por produto, ligado por `IfcRelDefinesByProperties`: `HestiaId` (IfcLabel), `HestiaKind`
 *   (IfcLabel), `HestiaType` (IfcLabel, quando o elemento tem tipo) e `HestiaJSON` (IfcText com o elemento nativo
 *   inteiro, menos a geometria derivada — o `mesh`/`outline` do genérico, que já está no arquivo).
 * - `Hestia_Project`, ligado ao `IfcProject`: `HestiaVersion` (1), `SchemaVersion`, `NextOrder`, `SettingsJSON`,
 *   `TypesJSON` (mapas de tipo do projeto), `MaterialsJSON`, `LevelsJSON`, `DefaultsJSON` e os dados que não têm
 *   entidade IFC (`ViewsJSON`, `SheetsJSON`, `GridsJSON`, `GraphicsJSON`, `View3DJSON`, `SectionGraphicsJSON`).
 *   `PlanViewsJSON` (plantas de disciplina, decisão 0060 §8.4) sai só quando o projeto tem alguma; sem ele, o arquivo é o de antes.
 *
 * O GlobalId do pset e o da relação são derivados do id do elemento (`hestia:<id>` / `hestiarel:<id>`), então o
 * arquivo continua determinístico.
 */
import type { Element, Project, ProjectRender } from '@hestia/model';
import { type IfcCtx } from './ifcCtx.ts';
/** Property set de cada elemento nativo: `HestiaId`, `HestiaKind`, `HestiaType`, `HestiaJSON`. */
export declare const HESTIA_ELEMENT_PSET = "Hestia_Element";
/** Nome antigo (até 2026-12): `Pset_` é prefixo reservado pelo formato (regra PSE001). O import ainda lê. */
export declare const HESTIA_ELEMENT_PSET_LEGACY = "Pset_Hestia_Element";
/** Property set do projeto: `HestiaVersion`, `SchemaVersion`, `SettingsJSON`… */
export declare const HESTIA_PROJECT_PSET = "Hestia_Project";
/** Nome antigo do pset do projeto (ver `HESTIA_ELEMENT_PSET_LEGACY`). */
export declare const HESTIA_PROJECT_PSET_LEGACY = "Pset_Hestia_Project";
/** Versão do formato dos psets privados (formato desconhecido volta para a importação heurística). */
export declare const HESTIA_VERSION = 1;
/** Campos que o `HestiaJSON` de um elemento precisa carregar para reconstruí-lo sem heurística. */
export interface HestiaElementRecord {
    id: string;
    kind: string;
    /** Nível do elemento; ausente no vão (porta/janela), que herda o nível da parede hospedeira por `hostId`. */
    levelId: string;
    typeId?: string;
    hostId?: string;
    /** Demais campos do elemento nativo (offset, baseOffset, height, flipped, joins, layers são do tipo, etc.). */
    [campo: string]: unknown;
}
/** Pset privado do Hestia (`Hestia`, `Hestia_Element`, `Hestia_Project`… e os antigos `Pset_Hestia*`): não volta como `ifcProperties`. */
export declare const isHestiaPset: (pset: string | undefined) => boolean;
/** Registro do elemento para o `HestiaJSON`: o elemento inteiro, sem a geometria que o IFC já carrega. */
export declare function hestiaRecordOf(el: Element): HestiaElementRecord;
/**
 * `RenderJSON` — subconjunto **portátil** de `Project.render` (D-R-IFC = A): o bloco inteiro menos os
 * caminhos de máquina (`output.dir`) e os nomes que contenham caminho absoluto/separador/`..`
 * (`basename`/`basenamePattern`), além de `atmosphere.sky.skybox.file` absoluto (vira `null`).
 * Idempotente: aplicado no export e de novo no import, garante que nenhum caminho absoluto volta de um IFC.
 */
export declare function portableRenderOf(render: ProjectRender): ProjectRender;
/**
 * Emite `Hestia_Element` de cada elemento e `Hestia_Project` no projeto. O integrador chama no fim de
 * `exportIfc`, antes de `w.text(...)`; o `IfcCtx.products` (e `project`) são opcionais porque o GlobalId determinístico
 * dos produtos basta para achá-los.
 */
export declare function addHestiaPsets(c: IfcCtx, project?: number): void;
/**
 * Anexa os psets a um IFC4 já exportado, sem tocar no escritor: é o caminho de quem exporta sem o gancho no
 * `exportIfc` (scripts e o teste de round-trip). Idempotente: arquivo que já tem `Hestia_Element` volta igual.
 */
export declare function withHestiaPsets(p: Project, text: string): string;
