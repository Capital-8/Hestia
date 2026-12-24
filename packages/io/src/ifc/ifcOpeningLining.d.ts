/**
 * Esquadria como dado IFC (docs/estudo-esquadrias/30): `IfcDoorLiningProperties`, `IfcDoorPanelProperties` e
 * `IfcWindowLiningProperties` no TIPO (`HasPropertySets`), e `Qto_DoorBaseQuantities`/`Qto_WindowBaseQuantities` na
 * OCORRÊNCIA. Só entra o que o `OpeningType` tem. O que depende da parede (profundidade do batente, largura da folha em
 * relação ao vão) não entra no tipo: fica sem valor, em vez de um número chutado.
 *
 * [I] = mapeamento de significado (atributo IFC ↔ campo do Hestia) inferido da definição do atributo, não conferido
 * em visualizador nem em `ifcopenshell.validate`.
 */
import { type OpeningType } from '@hestia/model';
import { type IfcCtx } from './ifcCtx.ts';
import type { IfcOpeningGeo } from './ifcTypes.ts';
/**
 * Conjuntos de batente e de folha do tipo, para `HasPropertySets` do `IFCDOORTYPE`/`IFCWINDOWTYPE`. Porta: lining e um
 * painel por folha (mais os fixos laterais). Janela: só o lining; os painéis da janela (operação por folha) são de
 * `openingTypeEntity` (`windowPanels`). Vão livre (`leaves` 0) não tem painel de porta.
 */
export declare function liningPanelIds(c: IfcCtx, t: OpeningType): number[];
/**
 * `Qto_DoorBaseQuantities`/`Qto_WindowBaseQuantities` da ocorrência: Width, Height, Perimeter e Area. Vão com forma usa o
 * contorno (`areaPerimetroDoContorno`, a mesma conta de `quantities.ts`), dimensionado pelo vão bruto; vão retangular
 * usa a própria esquadria (`width` × `height`). Por isso, para forma, Width/Height podem diferir de `OverallWidth`/
 * `OverallHeight` quando há folga de vão bruto [V-código: `openingShapeOf`].
 */
export declare function addOpeningQto(c: IfcCtx, g: IfcOpeningGeo, t: OpeningType, fillId: number): void;
