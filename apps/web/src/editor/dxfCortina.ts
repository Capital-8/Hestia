import type { Id, Project } from '@hestia/model';
import type { DxfLevelGeometry } from '@hestia/io';
import { DXF_LAYER_CURTAIN_GLASS, DXF_LAYER_CURTAIN_MULLION, DXF_LAYER_CURTAIN_SOLID } from '@hestia/io';
import { ESTILO_PLANTA_CORTINA, PAPEL_PLANTA_CORTINA, servicoCortina, temCortina } from '@hestia/engine';
import { EPS } from './dxfConstantes.ts';

/**
 * Cortinas do nível para o DXF (decisão 0056, §11): as linhas de `cortina_planta` no detalhe médio, na mesma cota de corte da vista, sem as paredes
 * ocultas na vista. Cada linha vai à camada da peça (`CORTINA-MONTANTE` para o montante e o contorno do sistema, `CORTINA-VIDRO` para o vidro,
 * `CORTINA-SOLIDO` para o painel sólido); o oculto sai tracejado. Sem kernel pronto ou sem cortina no nível, `undefined`; com a categoria de
 * parede oculta, `undefined` também (nenhuma camada de cortina sai).
 */
export function curtainDxfOf(p: Project, levelId: Id, cutZ: number, hidden: ReadonlySet<Id>, visible: boolean): DxfLevelGeometry['curtains'] {
  if (!visible || !temCortina(p)) return undefined;
  const s = servicoCortina();
  if (!s.pronto()) return undefined;
  const linhas = s.planta(p, levelId, cutZ, 1);
  if (!linhas) return undefined;
  const camada = (papel: number): string =>
    papel === PAPEL_PLANTA_CORTINA.vidro ? DXF_LAYER_CURTAIN_GLASS : papel === PAPEL_PLANTA_CORTINA.solido ? DXF_LAYER_CURTAIN_SOLID : DXF_LAYER_CURTAIN_MULLION;
  return linhas
    .filter((l) => !hidden.has(l.wallId) && l.pontos.length >= 2)
    .map((l) => {
      const pts = l.pontos.map((q) => ({ x: q.x, y: q.y }));
      // Contorno fechado repete o primeiro ponto no fim (como a planta da tela); a linha aberta do eixo do vidro não.
      const first = pts[0]!;
      const last = pts[pts.length - 1]!;
      const closed = pts.length > 3 && Math.abs(first.x - last.x) < EPS && Math.abs(first.y - last.y) < EPS;
      return { layer: camada(l.papel), pts: closed ? pts.slice(0, -1) : pts, closed, ...(l.estilo === ESTILO_PLANTA_CORTINA.oculto ? { dashed: true } : {}) };
    });
}
