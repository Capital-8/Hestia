/**
 * Checagens geométricas da casa vitrine (por código, sem interface).
 *   npx vite-node tools/vitrine/verificar.mts -- <projeto.hestia.json> [saida.json]
 * As checagens puras ficam em tools/vitrine/lib/construtivo.ts e recebem qualquer Project.
 * Cada checagem devolve ok/falha com a evidência numérica.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { migrateProject, type Project } from '@hestia/model';
import { analisarConstrutivo } from './lib/construtivo.ts';

const args = process.argv.slice(2).filter((a) => a !== '--');
const p: Project = migrateProject(JSON.parse(readFileSync(args[0]!, 'utf8')));
const { checagens: res, areas } = analisarConstrutivo(p);
const tot = (pref: string) => Object.entries(areas).filter(([k]) => k.startsWith(pref)).reduce((s, [, a]) => s + a, 0);
const CHECK_AMBIENTES = 'quartos e salas com janela/porta envidraçada externa (própria ou do ambiente integrado)';
for (const c of res) {
  console.log(`${c.ok ? 'OK   ' : 'FALHA'} ${c.checagem}: ${c.evidencia}`);
  if (c.checagem === CHECK_AMBIENTES) {
    console.log('ÁREAS', JSON.stringify(areas, null, 1));
    console.log(`área útil: térreo ${tot('Térreo').toFixed(1)} m², superior ${tot('Pavimento superior').toFixed(1)} m²`);
  }
}
if (args[1]) writeFileSync(args[1], JSON.stringify({ checagens: res, areas }, null, 1));
