import { readFileSync } from 'node:fs';
import { migrateProject, sectionLineOf } from '@hestia/model';
import { computeSectionCached } from '@hestia/render';
import { prepararKernelEmNode } from '@hestia/engine';
import { linhasDoTerrenoNoCorte } from '../../packages/render/src/section/terreno.ts';
prepararKernelEmNode();
const p = migrateProject(JSON.parse(readFileSync('/tmp/vitrine-doc.json','utf8')));
const v = p.views.find(x=>x.name.startsWith('Corte AA'))!;
const line = sectionLineOf(p, v);
console.log('line', line);
const sec = computeSectionCached(p, line);
const lin = linhasDoTerrenoNoCorte(p, sec, undefined);
for (const l of lin) {
  console.log('TERRAIN', l.terrenoId, l.papel, l.fechada, l.pontos.length);
  console.log(l.pontos.filter((q:any)=>q.s>27&&q.s<35).map((q:any)=>`(${q.s.toFixed(2)},${q.z.toFixed(2)})`).join(' '));
}
