/**
 * Estilo de superfície dos materiais. O `IFCMATERIAL` do IFC4 não guarda cor: a aparência viaja no caminho canônico
 * `IFCMATERIALDEFINITIONREPRESENTATION` → `IFCSTYLEDREPRESENTATION` → `IFCSTYLEDITEM` → `IFCSURFACESTYLE` →
 * `IFCSURFACESTYLERENDERING` → `IFCCOLOURRGB`. Sem ele os visualizadores mostram o cinza padrão enquanto o Hestia
 * mostra as cores do projeto.
 *
 * O IFC4 não dá GlobalId a essas entidades (`IfcMaterialDefinitionRepresentation` e `IfcRepresentation` não são
 * `IfcRoot`), então o determinismo vem da ordem fixa — materiais ordenados pelo id — e dos ids sequenciais do
 * `StepWriter`. O `Item` do `IFCSTYLEDITEM` fica `$`: `IfcMaterial` não é `IfcRepresentationItem`; o vínculo com o
 * material é o `RepresentedMaterial` do `IFCMATERIALDEFINITIONREPRESENTATION`, a forma canônica para material.
 */
import { type Material } from '@hestia/model';
import type { IfcCtx } from './ifcCtx.ts';
/**
 * `IFCMATERIALDEFINITIONREPRESENTATION` do material com o estilo de superfície:
 *
 * - `IFCCOLOURRGB` da `color` como `SurfaceColour` e `DiffuseColour` (mesma entidade, cor difusa = cor do material);
 * - `Transparency = 1 − opacity` (0 opaco, 1 invisível);
 * - brilho: `SpecularColour` cinza em `0.5 × gloss` e `SpecularHighlight` em `IFCSPECULAREXPONENT(8 + 120 × gloss)`
 *   (fosco tem expoente baixo e reflexo largo; espelhado tem expoente alto e reflexo estreito). `ReflectanceMethod`
 *   fica `.NOTDEFINED.`: o Hestia não modela o método de reflectância.
 */
export declare function addSurfaceStyle(c: IfcCtx, m: Material): number;
/**
 * Um estilo por material já escrito em `c.materials` (nunca duplica: o mapa tem uma entrada por material). Material do
 * projeto ausente (id órfão, que `materialOf` escreveu como "Material não definido") fica sem estilo, como antes.
 */
export declare function addStyles(c: IfcCtx): void;
/**
 * `IFCSTYLEDITEM` das peças de esquadria: cada `IfcExtrudedAreaSolid` (batente, folha, vidro, montante...) recebe o
 * estilo do seu material. É o caminho que o web-ifc lê primeiro (`GetStyleItemFromExpressId` consulta o `Item` antes da
 * associação de material do produto), então uma janela com vários materiais não vira uma caixa branca de material único.
 * Emitido depois de `addStyles`, quando o `IFCSURFACESTYLE` de cada material já existe.
 */
export declare function addItemStyles(c: IfcCtx): void;
