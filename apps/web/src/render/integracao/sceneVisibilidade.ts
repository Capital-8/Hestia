import { GRAPHICS_CATEGORIES, type GraphicsCategory, type Id, type View3DSettings } from '@hestia/model';

/**
 * Visibilidade de blocos e componentes na exportação da cena (A5).
 *
 * O 3D decide o que desenhar em `packages/render/src/model3d/scene3d.ts`:
 *  - `montarNivel` só monta os móveis com a categoria gráfica `generic` ligada (`shown('generic')`); os componentes da
 *    biblioteca (`buildComponentSolids`) e os móveis (`furnitureSolids.planFurniture`) usam a MESMA categoria;
 *  - `planFurniture`/`buildComponentSolids` pulam o elemento oculto (`ocultos`, que é `visibilityOf(...).hidden`: Hide in
 *    View permanente + temporário; o isolamento entra como "ocultos todos os que estão fora do conjunto");
 *  - o nível é o que a cena recebe em `update`: a vista 3D monta todos os níveis do projeto (o filtro por nível existe para
 *    quem exportar uma planta/corte, e por isso é parâmetro e não regra fixa).
 *
 * A regra abaixo é a versão pura dessa decisão: o exportador (`sceneBlocos.ts` e `sceneExport.ts`) a aplica para os blocos
 * e os componentes da biblioteca. Ausente o estado, nada é filtrado (a saída é idêntica à anterior à A5).
 */

/** Categoria gráfica em que o 3D desenha móveis e componentes (a chave de `view.overrides` que os esconde). */
export const CATEGORIA_DE_BLOCO: GraphicsCategory = 'generic';

/** Estado de visibilidade de uma vista, o mínimo que o 3D usa para decidir o que desenhar. */
export interface EstadoDaVista {
  /** Ids ocultos na vista (Hide in View permanente + temporário, já com o isolamento resolvido). */
  ocultos?: ReadonlySet<Id>;
  /** Categorias gráficas desligadas na vista (`view.overrides[c].visible === false`). */
  categoriasOcultas?: ReadonlySet<GraphicsCategory>;
  /**
   * Níveis exibidos na vista. Ausente = todos (o padrão do 3D, que monta todos os níveis do projeto); presente, bloco de
   * nível fora do conjunto não aparece.
   */
  niveisVisiveis?: ReadonlySet<Id>;
}

/** Instância que a regra alcança: móvel (`Furniture`) ou componente da biblioteca (`Component`). */
export interface InstanciaVisivel {
  id: Id;
  levelId?: Id;
}

/**
 * A instância aparece na vista? A regra ÚNICA de blocos e componentes, a mesma do 3D:
 * oculta por id, categoria de bloco desligada ou nível não exibido ⇒ não aparece.
 */
export function blocoVisivel(instancia: InstanciaVisivel, estado?: EstadoDaVista): boolean {
  if (!estado) return true;
  if (estado.ocultos?.has(instancia.id)) return false;
  if (estado.categoriasOcultas?.has(CATEGORIA_DE_BLOCO)) return false;
  const nivel = instancia.levelId;
  if (estado.niveisVisiveis !== undefined && nivel !== undefined && !estado.niveisVisiveis.has(nivel)) return false;
  return true;
}

/** Categorias desligadas nos gráficos da vista (`View3DSettings.overrides`, com o padrão do projeto já mesclado). */
export function categoriasOcultasDe(view: Pick<View3DSettings, 'overrides'>): ReadonlySet<GraphicsCategory> {
  const out = new Set<GraphicsCategory>();
  for (const c of GRAPHICS_CATEGORIES) if (!view.overrides[c].visible) out.add(c);
  return out;
}
