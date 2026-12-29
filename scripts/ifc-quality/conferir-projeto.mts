/**
 * Exporta um projeto do Hestia para IFC e confere, com um motor de geometria independente, que cada elemento do projeto está no arquivo e tem
 * corpo visível. A referência das paredes é o próprio modelo (comprimento, espessura, altura e vãos), não a saída do exportador.
 * Uso: `npx vite-node scripts/ifc-quality/conferir-projeto.mts projeto.hestia.json saida.ifc`. Python por `HESTIA_IFC_PYTHON`.
 */
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { definirGerenciadorDaCortina, definirGerenciadorDaMassa, definirGerenciadorDoGuardaCorpo, definirGerenciadorDoTerreno, plantasAssentadas } from '../../packages/engine/src/index.ts';
import { GerenciadorKernelV2 } from '../../packages/geom/src/index.ts';
import { ifcGuid } from '../../packages/io/src/ifc/ifcGuid.ts';
import { isCurtainType, isOpening, isWall, migrateProject, openingTypeById } from '../../packages/model/src/index.ts';
import { ifcGeometryOf, projectIfcComAvisos } from '../../apps/web/src/editor/ifcExport.ts';

const [entrada, saida] = process.argv.slice(2);
if (!entrada || !saida) {
  console.error('uso: conferir-projeto.mts projeto.hestia.json saida.ifc');
  process.exit(2);
}
const ger = await GerenciadorKernelV2.dosBytes(readFileSync(new URL('../../packages/geom/assets/geom_wasm.wasm', import.meta.url)));
for (const definir of [definirGerenciadorDoTerreno, definirGerenciadorDaCortina, definirGerenciadorDaMassa, definirGerenciadorDoGuardaCorpo]) definir(() => ger);

const p = migrateProject(JSON.parse(readFileSync(entrada, 'utf8')));
const r = projectIfcComAvisos(p, new Date('2026-01-01T12:00:00Z'), 'pt');
writeFileSync(saida, r.texto);

const PREFIXOS = ['wall', 'curtain', 'door', 'window', 'space', 'floor', 'slab', 'ceiling', 'roof', 'stair', 'ramp', 'railing', 'pool', 'mass', 'lote', 'terreno', 'terrain', 'footing', 'pile', 'column', 'beam', 'brise', 'component', 'generic', 'caixa', 'movel', 'furniture', 'grid', 'regiao', 'terrainregion', 'luminaire', 'fixture', 'hestiarel', 'sanitary', 'equipment', 'planta'];

/** Mudas de cada canteiro: o canteiro não vira produto, cada muda vira um, com o identificador dela. */
const mudas = new Map<string, string[]>();
for (const q of plantasAssentadas(p)) {
  if (q.origem !== 'espalhamento') continue;
  const dono = q.id.split('#')[0]!;
  mudas.set(dono, [...(mudas.get(dono) ?? []), ifcGuid(`planta:${q.id}`)]);
}
const alturas = new Map(ifcGeometryOf(p).walls.map((w) => [w.wallId, w.height] as const));
const elementos = Object.values(p.elements);
const manifesto = elementos.map((e) => {
  let volume: number | null = null;
  if (isWall(e) && !e.sag && !e.tilt && !isCurtainType(p.wallTypes[e.typeId]!)) {
    const esp = p.wallTypes[e.typeId]!.layers.reduce((s, l) => s + l.thickness, 0);
    const h = alturas.get(e.id) ?? e.height;
    const vaos = elementos.filter(isOpening).filter((o) => o.hostId === e.id).reduce((s, o) => {
      const t = openingTypeById(p, o.typeId);
      return t ? s + t.width * Math.min(t.height, h) : s;
    }, 0);
    volume = (Math.hypot(e.b.x - e.a.x, e.b.y - e.a.y) * h - vaos) * esp;
  }
  return { id: e.id, tipo: e.kind, volume, guids: mudas.get(e.id) ?? PREFIXOS.map((k) => ifcGuid(`${k}:${e.id}`)) };
});
const arquivo = `${saida}.manifesto.json`;
writeFileSync(arquivo, JSON.stringify({ elementos: manifesto, avisos: r.avisos }));
const venv = join(homedir(), '.cache', 'hestia', 'bsi-venv-oficial', 'bin', 'python');
const python = process.env.HESTIA_IFC_PYTHON ?? (existsSync(venv) ? venv : 'python3');
const c = spawnSync(python, [fileURLToPath(new URL('./conferir-projeto.py', import.meta.url)), saida, arquivo], { stdio: 'inherit' });
process.exit(c.status ?? 1);
