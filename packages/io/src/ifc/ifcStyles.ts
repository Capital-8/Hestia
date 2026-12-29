/**
 * Estilo de superfície dos materiais. O `IFCMATERIAL` do IFC4 não guarda cor, e a representação de estilo do material não
 * faz parte da vista declarada: a cor vai por `IFCSTYLEDITEM` → `IFCSURFACESTYLE` → `IFCSURFACESTYLERENDERING` →
 * `IFCCOLOURRGB` em cada item de geometria (`ifcCores.ts`). Sem ele os visualizadores mostram o cinza padrão enquanto o
 * Hestia mostra as cores do projeto. O determinismo vem da ordem fixa (materiais pelo id) e dos ids sequenciais.
 */
import { materialDoTerrenoParaCena, type Material } from '@hestia/model';
import type { IfcCtx } from './ifcCtx.ts';
import { en, list, num, OMIT, ref, stepString } from './ifcStep.ts';

/** Cor de fallback (cinza claro) para `color` ausente ou fora do formato `#rrggbb`. */
const FALLBACK_RGB = [0.8, 0.8, 0.8] as const;

/** Canais RGB normalizados (0..1) de uma cor `#rrggbb`. */
function rgbOf(color: string | undefined): readonly [number, number, number] {
  const m = /^#?([0-9a-fA-F]{6})$/.exec((color ?? '').trim());
  if (!m) return FALLBACK_RGB;
  const v = Number.parseInt(m[1]!, 16);
  return [((v >>> 16) & 0xff) / 255, ((v >>> 8) & 0xff) / 255, (v & 0xff) / 255];
}

/** Razão normalizada (0..1) com fallback para valor ausente ou não finito. */
const ratio = (v: number, fallback: number): number => (Number.isFinite(v) ? Math.min(1, Math.max(0, v)) : fallback);

/**
 * `IFCMATERIALDEFINITIONREPRESENTATION` do material com o estilo de superfície:
 *
 * - `IFCCOLOURRGB` da `color` como `SurfaceColour` e `DiffuseColour` (mesma entidade, cor difusa = cor do material);
 * - `Transparency = 1 − opacity` (0 opaco, 1 invisível);
 * - brilho: `SpecularColour` cinza em `0.5 × gloss` e `SpecularHighlight` em `IFCSPECULAREXPONENT(8 + 120 × gloss)`
 *   (fosco tem expoente baixo e reflexo largo; espelhado tem expoente alto e reflexo estreito). `ReflectanceMethod`
 *   fica `.NOTDEFINED.`: o Hestia não modela o método de reflectância.
 */
export function addSurfaceStyle(c: IfcCtx, m: Material): number {
  const [r, g, b] = rgbOf(m.color);
  const opacity = ratio(m.opacity, 1);
  const gloss = ratio(m.gloss, 0);
  const colour = c.w.add('IFCCOLOURRGB', [OMIT, num(r), num(g), num(b)]);
  const specular = 0.5 * gloss;
  const specularColour = c.w.add('IFCCOLOURRGB', [OMIT, num(specular), num(specular), num(specular)]);
  const rendering = c.w.add('IFCSURFACESTYLERENDERING', [
    ref(colour),
    num(1 - opacity),
    ref(colour),
    OMIT,
    OMIT,
    OMIT,
    ref(specularColour),
    `IFCSPECULAREXPONENT(${num(8 + 120 * gloss)})`,
    en('NOTDEFINED'),
  ]);
  return c.w.add('IFCSURFACESTYLE', [stepString(m.name), en('BOTH'), list([ref(rendering)])]);
}

/** `IFCSURFACESTYLE` do material do projeto, criado no primeiro uso (estilo sem item seria recurso órfão). */
export function estiloDoMaterialDoProjeto(c: IfcCtx, materialId: string): number | undefined {
  c.styles ??= new Map();
  const conhecido = c.styles.get(materialId);
  if (conhecido !== undefined) return conhecido;
  const m = materialDoTerrenoParaCena(c.p, materialId);
  if (m === undefined) return undefined;
  const estilo = addSurfaceStyle(c, m);
  c.styles.set(materialId, estilo);
  return estilo;
}

/**
 * Cor de cada `IFCMATERIAL` como propriedade do próprio material (`IfcMaterialProperties`): vale também para as camadas sem
 * sólido próprio, que não têm item onde pendurar um estilo. Material ausente do projeto fica sem cor, como antes.
 */
export function addCoresDosMateriais(c: IfcCtx): void {
  for (const id of [...c.materials.keys()].sort()) {
    const m = materialDoTerrenoParaCena(c.p, id);
    const material = c.materials.get(id);
    if (m === undefined || material === undefined) continue;
    const props = [
      c.w.add('IFCPROPERTYSINGLEVALUE', [stepString('Color'), OMIT, `IFCLABEL(${stepString(m.color ?? '')})`, OMIT]),
      c.w.add('IFCPROPERTYSINGLEVALUE', [stepString('Opacity'), OMIT, `IFCREAL(${num(ratio(m.opacity, 1))})`, OMIT]),
    ];
    c.w.add('IFCMATERIALPROPERTIES', [stepString('Hestia_Cor'), OMIT, list(props.map(ref)), ref(material)]);
  }
}

/**
 * `IFCSTYLEDITEM` das peças de esquadria: cada sólido (batente, folha, vidro, montante...) recebe o estilo do seu material.
 * É o caminho que o web-ifc lê primeiro (`GetStyleItemFromExpressId` consulta o `Item` antes da associação de material do
 * produto), então uma janela com vários materiais não vira uma caixa branca de material único.
 */
export function addItemStyles(c: IfcCtx): void {
  for (const { item, materialId } of c.itemStyles ?? []) {
    const style = estiloDoMaterialDoProjeto(c, materialId);
    if (style === undefined) continue;
    // IFC4: IfcStyledItem(Item, Styles, Name) — o Item vem primeiro, seguido da lista de estilos.
    c.w.add('IFCSTYLEDITEM', [ref(item), list([ref(style)]), OMIT]);
  }
}
