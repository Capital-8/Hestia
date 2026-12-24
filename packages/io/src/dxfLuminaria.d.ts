import { type Component, type Id, type Project } from '@hestia/model';
import type { DxfLineEntity, DxfPolylineEntity } from './dxfDoc.ts';
/**
 * Símbolo da luminária na planta (`LUMINARIA §4/§5 L6`): círculo com raios em camada própria `HESTIA_LUMINARIA`.
 * A malha não entra no DXF; o símbolo é desenhado no centro da pegada do componente e gira junto com ele.
 *
 * A camada é fixa (não traduz o nome, como `COMPONENTES`): o arquivo é contrato com outros programas e o leitor
 * `parseDxfText` devolve o círculo e os raios como traços da camada, sem mexer no restante do DXF.
 */
export declare const DXF_LAYER_LUMINARIA = "HESTIA_LUMINARIA";
/** Cor ACI da camada: 2, o amarelo (luz). */
export declare const LUMINARIA_COLOR = 2;
/** Componentes de família com bloco `luz` (categoria Iluminação) no nível, em ordem determinística de id. */
export declare function luminariasDoNivel(p: Project, levelId: Id): Component[];
/**
 * Entidades da camada `HESTIA_LUMINARIA`: por luminária, o círculo fechado e oito raios que saem da borda para fora,
 * girados com a instância. Sem luminária no nível: lista vazia (o DXF de antes não muda). `hidden` (planta de disciplina,
 * decisão 0060 §7): os ids ocultos na vista não saem.
 */
export declare function dxfLuminariaEntities(p: Project, levelId: Id, layer?: string, hidden?: ReadonlySet<Id>): Array<DxfPolylineEntity | DxfLineEntity>;
