import type { Vec2 } from '@hestia/geom';
import type { ResolvedRoom } from '@hestia/engine';
import { type DetailLevel, type Id, type Project, type ResolvedUnits, type TagField } from '@hestia/model';
import { type FloorOps } from './floors.ts';
import { type PlanPaint } from './style.ts';
import type { LabelOp, PlanTheme } from './types.ts';
import { type Lang } from '../i18n.ts';
import { type RetanguloRotulo } from './labelGeometry.ts';
/**
 * Nome do ambiente para a planta de piso (decisão 0037): só o nome. Número e área ficam para a planta de área,
 * que tem campos configuráveis (`RoomTag`). Sem nome, cai em "Ambiente N" (ou "Ambiente").
 */
export declare function roomNameText(r: ResolvedRoom, lang?: Lang): string;
/**
 * Rótulo completo para o DXF da planta de piso, numa linha só (o DXF não tem segunda linha). Sem `fields` (ambiente
 * antigo) mantém o texto clássico `Sala (101) · 12,34 m2` (decisão 0037); com `fields` (o `labelFields` do modelo)
 * segue os mesmos campos da tela: `Sala · 101 · 12,34 m2`. Categoria, nível e personalizado exigem o `Project`
 * da planta de área e aqui não têm valor: saem de cena, como sairiam com `custom: ''` na tela.
 */
export declare function roomFullText(r: ResolvedRoom, u: ResolvedUnits, fields?: readonly TagField[], lang?: Lang): string;
/**
 * Ponto da etiqueta: o centro do maior trecho interno do polígono (vale também para contornos em L).
 */
export declare const roomLabelAt: (r: ResolvedRoom) => Vec2 | null;
/** Rótulo calculado de um ambiente: ponto comum, ângulo, caixa reservada (modelo, m) e as linhas já prontas para desenhar. */
export interface RotuloAmbienteNoNivel {
    at: Vec2;
    rotation: number;
    caixa: RetanguloRotulo;
    linhas: string[];
    labels: LabelOp[];
}
/** Rótulos de todos os ambientes visíveis do nível, com a caixa girada que o cálculo reservou (modelo, m). */
export declare function rotulosDosAmbientesNoNivel(p: Project, levelId: Id, scale: number, lang?: Lang, hidden?: ReadonlySet<Id>, rotularOcultos?: ReadonlySet<Id>, hideLabelRoomId?: Id): Map<Id, RotuloAmbienteNoNivel>;
/**
 * Ambientes do nível na planta (D1, E3): preenchimento leve com a cor do ambiente (ou o padrão do tema) e rótulo no
 * centro com os campos configurados do ambiente (`Room.labelFields`, decisão 0037 ampliada: ausente = só o nome).
 * Até duas linhas, com a mesma técnica da planta de área: a primeira (nome/categoria/personalizado) acima do ponto
 * com a altura da família de rótulo (`RoomLabelFamily`; sem alturas, padrão legível pela escala), a segunda
 * (número/área/nível/perímetro/volume) abaixo com a altura secundária e `papel.desvio`.
 * Ambiente sem circuito (`polygon` nulo) não é desenhado; a validação aponta o problema. Os ambientes ficam sobre
 * os pisos e sob as paredes.
 */
export declare function roomOps(p: Project, levelId: Id, theme: PlanTheme, dark: boolean, detail: DetailLevel, scale: number, hidden: ReadonlySet<Id> | undefined, paint: PlanPaint, hideLabelRoomId?: Id, lang?: Lang, 
/** Ambientes fora do desenho normal (meio-tom) que ainda devem mostrar o rótulo do nome na planta. */
rotularOcultos?: ReadonlySet<Id>): FloorOps;
/**
 * Ambientes do nível abaixo, como referência apagada (D3): mesma linguagem dos pisos de referência (D4), só o contorno
 * e o preenchimento leve do tema, sem etiqueta. Ambiente sem circuito não entra.
 */
export declare function belowRoomOps(rooms: ResolvedRoom[], theme: PlanTheme): FloorOps;
/** Destaque de seleção e de hover dos ambientes: azul translúcido e contorno de 2 px; sem circuito, não há destaque. */
export declare function roomSelectionOps(p: Project, levelId: Id, selection: Id[], hover: Id | null, theme: PlanTheme, hidden?: ReadonlySet<Id>): FloorOps;
