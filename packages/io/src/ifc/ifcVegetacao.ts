import { plantasAssentadas } from '@hestia/engine';
import { portePorAltura } from '@hestia/model';
import { gid, langOf, type IfcCtx } from './ifcCtx.ts';
import { addPropertySet, type PropValue } from './ifcProperties.ts';
import { bodyShape, extrudeSolid, localPlacement } from './ifcSolids.ts';
import { en, list, OMIT, ref, stepString } from './ifcStep.ts';
import { t } from '../i18n.ts';

/**
 * Vegetação no IFC4: um `IFCGEOGRAPHICELEMENT` (`ObjectType` VEGETATION) por planta, tanto as inseridas quanto as geradas pelo
 * pincel, contido no `IFCSITE` como o terreno. O nome é o da espécie e a altura vai na propriedade do envelope (o
 * prisma tem a altura real da planta e o diâmetro real da copa). O GlobalId estável é `planta:<id>`.
 * Propriedades em `Hestia_Vegetacao`.
 */
const LADOS = 12;

function nomeDaEspecie(id: string): string {
  const s = id.replace(/_/g, ' ');
  return s.charAt(0).toUpperCase() + s.slice(1);
}

export function addVegetacao(c: IfcCtx, site: { id: number; place: number }): void {
  const plantas = plantasAssentadas(c.p);
  const escritos: number[] = [];
  for (const q of plantas) {
    if (!c.p.levels.some((l) => l.id === q.levelId)) {
      c.avisos?.push(t(langOf(c), 'io_ifc_planta_without_level', { name: q.id }));
      continue;
    }
    const r = Math.max(0.025, q.copa / 2);
    const anel = Array.from({ length: LADOS }, (_, i) => ({ x: q.at.x + Math.cos((i / LADOS) * Math.PI * 2 + q.giro) * r, y: q.at.y + Math.sin((i / LADOS) * Math.PI * 2 + q.giro) * r }));
    const solid = extrudeSolid(c.w, [anel], q.z, q.altura);
    const shape = bodyShape(c.w, c.ctx, 'SweptSolid', [solid]);
    const place = localPlacement(c.w, site.place, [0, 0, 0]);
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
      // O IFC4 não tem `VEGETATION` no enum: `USERDEFINED`, com o nome no `ObjectType`.
      en('USERDEFINED'),
    ]);
    if (q.origem === 'espalhamento') {
      const dono = q.id.split('#')[0]!;
      c.productGroups ??= new Map();
      const grupo = c.productGroups.get(dono);
      if (grupo) grupo.push(product);
      else c.productGroups.set(dono, [product]);
    } else c.products?.set(q.id, product);
    escritos.push(product);
    const props: Array<readonly [string, PropValue]> = [
      ['Especie', q.especieId],
      ['Altura', Math.round(q.altura * 100) / 100],
      ['DiametroCopa', Math.round(q.copa * 100) / 100],
      ['Porte', portePorAltura(q.altura)],
      ['Origem', q.origem],
    ];
    addPropertySet(c, `pset:planta:${q.id}`, 'Hestia_Vegetacao', props, product);
  }
  if (escritos.length > 0) {
    c.w.add('IFCRELCONTAINEDINSPATIALSTRUCTURE', [gid('contain:site:vegetacao'), OMIT, OMIT, OMIT, list(escritos.map(ref)), ref(site.id)]);
  }
}
