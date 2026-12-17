import { plantasAssentadas } from '@hestia/engine';
import { portePorAltura } from '@hestia/model';
import { gid, langOf, storeyOf, type IfcCtx } from './ifcCtx.ts';
import { addPropertySet, type PropValue } from './ifcProperties.ts';
import { bodyShape, extrudeSolid, localPlacement } from './ifcSolids.ts';
import { en, OMIT, ref, stepString } from './ifcStep.ts';
import { t } from '../i18n.ts';

/**
 * Vegetação no IFC4: um `IFCGEOGRAPHICELEMENT` (VEGETATION) por planta, tanto as inseridas quanto as geradas pelo
 * pincel, com nome (espécie) e altura. A forma é o envelope da planta (prisma do diâmetro da copa e da altura), no
 * pavimento do nível. O GlobalId estável é `planta:<id>`. Propriedades em `Hestia_Vegetacao`.
 */
const LADOS = 12;

function nomeDaEspecie(id: string): string {
  const s = id.replace(/_/g, ' ');
  return s.charAt(0).toUpperCase() + s.slice(1);
}

export function addVegetacao(c: IfcCtx): void {
  const plantas = plantasAssentadas(c.p);
  for (const q of plantas) {
    const st = storeyOf(c, q.levelId);
    if (!st) {
      c.avisos?.push(t(langOf(c), 'io_ifc_planta_without_level', { name: q.id }));
      continue;
    }
    const r = Math.max(0.025, q.copa / 2);
    const anel = Array.from({ length: LADOS }, (_, i) => ({ x: q.at.x + Math.cos((i / LADOS) * Math.PI * 2 + q.giro) * r, y: q.at.y + Math.sin((i / LADOS) * Math.PI * 2 + q.giro) * r }));
    const solid = extrudeSolid(c.w, [anel], q.z - st.elev, q.altura);
    const shape = bodyShape(c.w, c.ctx, 'SweptSolid', [solid]);
    const place = localPlacement(c.w, st.place, [0, 0, 0]);
    const nome = nomeDaEspecie(q.especieId);
    const product = c.w.add('IFCGEOGRAPHICELEMENT', [
      gid(`planta:${q.id}`),
      OMIT,
      stepString(nome),
      OMIT,
      stepString('VEGETATION'),
      ref(place),
      ref(shape),
      OMIT,
      en('VEGETATION'),
    ]);
    c.products?.set(q.id, product);
    st.contained.push(product);
    const props: Array<readonly [string, PropValue]> = [
      ['Especie', q.especieId],
      ['Altura', Math.round(q.altura * 100) / 100],
      ['DiametroCopa', Math.round(q.copa * 100) / 100],
      ['Porte', portePorAltura(q.altura)],
      ['Origem', q.origem],
    ];
    addPropertySet(c, `pset:planta:${q.id}`, 'Hestia_Vegetacao', props, product);
  }
}
