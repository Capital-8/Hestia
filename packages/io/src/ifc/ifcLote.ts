import { isLot, levelElevation, type Lot } from '@hestia/model';
import { gid, type IfcCtx } from './ifcCtx.ts';
import { curva2D, representacaoDeContorno } from './ifcCurvas.ts';
import { localPlacement } from './ifcSolids.ts';
import { en, list, OMIT, ref, stepString } from './ifcStep.ts';

/**
 * Lote no IFC4: um `IFCGEOGRAPHICELEMENT` (`USERDEFINED`, `ObjectType` "Lote") por lote, com o contorno fechado como curva
 * indexada (`FootPrint`/`GeometricCurveSet`, colocação na cota do nível), contido no `IFCSITE`. O `IfcSite` em si não pode ter
 * representação (SPS008), por isso o limite do terreno vai num elemento. Recuos e limites urbanísticos ficam só no Hestia
 * (`Hestia_*`). Sem lote, nada é escrito.
 */
const porOrdemEId = (a: Lot, b: Lot): number => a.order - b.order || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);

export function addLotes(c: IfcCtx, site: { id: number; place: number }, context: number): void {
  const lotes = Object.values(c.p.elements).filter(isLot).filter((l) => l.contorno.length >= 3).sort(porOrdemEId);
  if (lotes.length === 0) return;
  const w = c.w;
  const sub = w.add('IFCGEOMETRICREPRESENTATIONSUBCONTEXT', ["'FootPrint'", "'Model'", '*', '*', '*', '*', ref(context), OMIT, '.PLAN_VIEW.', OMIT]);
  const escritos: number[] = [];
  for (const l of lotes) {
    const curva = curva2D(w, l.contorno.map((q): [number, number] => [q.x, q.y]), true);
    const shape = w.add('IFCPRODUCTDEFINITIONSHAPE', [OMIT, OMIT, list([ref(representacaoDeContorno(w, sub, curva))])]);
    const place = localPlacement(w, site.place, [0, 0, levelElevation(c.p, l.levelId)]);
    const produto = w.add('IFCGEOGRAPHICELEMENT', [gid(`lote:${l.id}`), OMIT, stepString(l.name || l.id), OMIT, stepString('Lote'), ref(place), ref(shape), OMIT, en('USERDEFINED')]);
    c.products?.set(l.id, produto);
    escritos.push(produto);
  }
  w.add('IFCRELCONTAINEDINSPATIALSTRUCTURE', [gid('contain:site:lote'), OMIT, OMIT, OMIT, list(escritos.map(ref)), ref(site.id)]);
}
