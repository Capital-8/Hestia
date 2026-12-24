import { type ArmaduraDetailPart, type Project, type SheetViewport, type SheetViewSource } from '@hestia/model';
import { type Lang } from '../i18n.ts';
import { type ViewportParts } from './types.ts';
export type ArmaduraDetailSource = Extract<SheetViewSource, {
    kind: 'armaduraDetail';
}>;
/** Tamanho (mm de papel) do detalhe na escala dada. */
export declare function armaduraDetailContentMm(p: Project, view: ArmaduraDetailSource, scale: number): {
    w: number;
    h: number;
};
/** Nome da parte/vista para a legenda (Elevação, Corte, Planta) no idioma pedido. */
export declare function nomeDaParteDetalheArmadura(lang: Lang, part: ArmaduraDetailPart): string;
/** Nome curto do elemento/marca do detalhe, para a legenda: marca, senão `mark`, senão o id. */
export declare function nomeDoElementoDetalheArmadura(p: Project, view: ArmaduraDetailSource): string;
/** Desenho do detalhe na caixa da vista, em mm de papel (mesmas listas da prancha para tela, PDF e DXF). */
export declare function armaduraDetailPartsOf(p: Project, vp: SheetViewport, lang?: Lang): ViewportParts;
