import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { it } from 'vitest';
import * as M from '@hestia/model';
import { capturarMovel } from './actions/criador/capturaMovel.ts';
const g = M as any; const ids: string[] = JSON.parse(readFileSync(process.env.AUD!, 'utf8')); const pasta = process.env.AUD!.replace('.json', '_fotos'); mkdirSync(pasta, { recursive: true });
it('fotos', async () => {
  for (const id of ids) { const p = g.createEmptyProject('x'); const f = g.familiaDaBiblioteca(id); for (const d of [...g.dependenciasDaFamilia(f, g.familiaDaBiblioteca), f]) g.applyCommand(p, { type: 'upsertFamily', family: structuredClone(d) });
    try { const r: any = await capturarMovel(p, { familiaId: id, width: 420, height: 320 } as any); writeFileSync(`${pasta}/${id}.png`, Buffer.from(r.base64, 'base64')); console.log('foto', id); } catch (e) { console.log('SEM FOTO', id, (e as Error).message.slice(0, 200)); } }
}, 900000);
