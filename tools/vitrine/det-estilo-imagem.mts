// Gera a imagem (SVG -> PNG) da composição de detalhamento de elementos do modelo, pelo mesmo gerador e pelo mesmo
// layout da aba do app, sem abrir o navegador do app.
// Uso: npx vite-node tools/vitrine/det-estilo-imagem.mts <modelo.json> <pasta-saida> <id[:nome]> [...]
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { detalharBloco, detalharEstaca, detalharLaje, detalharPilar, detalharSapata, detalharViga, type DetalheElemento } from '@hestia/render';
import { footingTypeMap, isBeam, isColumn, isFooting, isPile, isSlab } from '@hestia/model';
import { tamanhoDoDesenhoMm } from '../../packages/render/src/detalhamento/compor.ts';
import { layoutDetalheEmPapel } from '../../apps/web/src/editor/detalheLayout.ts';

const [modelo, saida, ...alvos] = process.argv.slice(2);
if (!modelo || !saida || alvos.length === 0) throw new Error('uso: <modelo.json> <saida> <id[:nome]>...');
const raw = JSON.parse(readFileSync(modelo, 'utf8'));
const project = raw.project ?? raw;
mkdirSync(saida, { recursive: true });
const perfil = (process.env.PERFIL as 'cor' | 'mono' | undefined) ?? 'cor';

function gerar(id: string): DetalheElemento {
  const e = project.elements[id];
  const o = { lang: 'pt' as const, perfil };
  if (isBeam(e)) return detalharViga(project, id, o);
  if (isColumn(e)) return detalharPilar(project, id, o);
  if (isFooting(e)) return footingTypeMap(project)[e.typeId]?.shape === 'blocoEstaca' ? detalharBloco(project, id, o) : detalharSapata(project, id, o);
  if (isPile(e)) return detalharEstaca(project, id, o);
  if (isSlab(e)) return detalharLaje(project, id, o);
  throw new Error(`elemento ${id} não detalhável`);
}
const esc = (s: string): string => s.replace(/&/g, '&amp;').replace(/</g, '&lt;');
const arquivos: string[] = [];
for (const alvo of alvos) {
  const [id, nome = id] = alvo.split(':');
  const t0 = performance.now();
  const det = gerar(id!);
  if (process.env.SO_COMPOSICAO === '1' && det.composicao) {
    // Só a composição do elemento (sem tabelas, ganchos e simbologia), reposicionada para a origem.
    const ds = det.desenhos.filter((d) => d.posicao && !['tabela', 'ganchos', 'simbologia'].includes(d.tipo));
    const ext = ds.map((d) => ({ x1: d.posicao!.x + tamanhoDoDesenhoMm(d).w, y1: d.posicao!.y + tamanhoDoDesenhoMm(d).h, y0: d.posicao!.y }));
    const y0 = Math.min(...ext.map((e) => e.y0));
    det.desenhos = ds.map((d) => ({ ...d, posicao: { x: d.posicao!.x, y: d.posicao!.y - y0 } }));
    det.composicao = { larguraMm: Math.max(...ext.map((e) => e.x1)), alturaMm: Math.max(...ext.map((e) => e.y1)) - y0 };
  }
  const lay = layoutDetalheEmPapel(det);
  const ms = performance.now() - t0;
  const S = Math.min(9, 3200 / lay.widthMm);
  const H = lay.heightMm;
  const n = (v: number): string => v.toFixed(2);
  const ring = (r: { x: number; y: number }[]): string => `M${r.map((q) => `${n(q.x)} ${n(H - q.y)}`).join('L')}Z`;
  let svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${Math.ceil(lay.widthMm * S)}" height="${Math.ceil(H * S)}" viewBox="0 0 ${n(lay.widthMm)} ${n(H)}"><rect width="100%" height="100%" fill="#fff"/>`;
  for (const f of lay.partes.fills) svg += `<path d="${f.polygons.map((poly) => poly.map(ring).join(' ')).join(' ')}" fill="${f.color}" fill-rule="evenodd"/>`;
  for (const p of lay.partes.paths) svg += `<path d="M${p.pts.map((q) => `${n(q.x)} ${n(H - q.y)}`).join('L')}${p.closed ? 'Z' : ''}" fill="none" stroke="${p.color}" stroke-width="${p.widthMm}" ${p.dashMm ? `stroke-dasharray="${p.dashMm[0]} ${p.dashMm[1]}"` : ''}/>`;
  for (const t of lay.partes.texts) {
    const rot = t.rotation ? ` transform="rotate(${n(-t.rotation)} ${n(t.at.x)} ${n(H - t.at.y)})"` : '';
    svg += `<text x="${n(t.at.x)}" y="${n(H - t.at.y)}"${rot} font-size="${t.sizeMm}" fill="${t.color}" text-anchor="${t.center ? 'middle' : 'start'}" font-family="Helvetica, Arial, sans-serif">${esc(t.text)}</text>`;
  }
  svg += '</svg>';
  const f = `${saida}/${nome}-saida.svg`;
  writeFileSync(f, svg);
  arquivos.push(f);
  console.log(`${id}: ${det.desenhos.length} desenhos, ${Math.round(lay.widthMm)}x${Math.round(H)} mm, avisos=${det.avisos.join(',')}, ${ms.toFixed(0)} ms`);
}
spawnSync('node', ['tools/vitrine/svg-png.mjs', ...arquivos], { stdio: 'inherit' });
