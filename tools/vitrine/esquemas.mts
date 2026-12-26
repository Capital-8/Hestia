/* eslint-disable @typescript-eslint/no-explicit-any -- script de apoio: lê campos de comandos e elementos sem estreitar o tipo */
/**
 * Esquemas de planta (SVG) da casa vitrine, gerados do próprio projeto: paredes, aberturas, ambientes com área,
 * escada, piscina, lajes em balanço, vazio do pé-direito duplo e o norte.
 *   npx vite-node tools/vitrine/esquemas.mts -- <projeto.hestia.json> <pasta-saida>
 */
import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { migrateProject, wallThicknessOf, type Project } from '@hestia/model';
import { resolveRooms } from '@hestia/engine';

const [arq, pasta] = process.argv.slice(2).filter((a) => a !== '--');
const p: Project = migrateProject(JSON.parse(readFileSync(arq!, 'utf8')));
const els = Object.values(p.elements) as any[];
const ESC = 38; // px por metro
const X0 = -1, Y1 = 33; // janela de desenho (m)
const X = (x: number) => (x - X0) * ESC + 40;
const Y = (y: number) => (Y1 - y) * ESC + 60;
const f = (n: number) => n.toFixed(1);
const anel = (r: Array<{ x: number; y: number }>) => 'M' + r.map((q) => `${f(X(q.x))},${f(Y(q.y))}`).join('L') + 'Z';

function planta(lv: string, titulo: string, nome: string): void {
  const o: string[] = [];
  const W = (22 + 2) * ESC + 80, H = (Y1 - 0 + 1) * ESC + 120;
  o.push(`<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" font-family="Helvetica,Arial,sans-serif"><rect width="100%" height="100%" fill="#fbfaf7"/>`);
  o.push(`<text x="40" y="34" font-size="22" font-weight="700" fill="#222">${titulo}</text>`);
  // lote
  o.push(`<path d="${anel([{ x: 0, y: 0 }, { x: 20, y: 0 }, { x: 20, y: 40 }, { x: 0, y: 40 }])}" fill="none" stroke="#9a9" stroke-dasharray="8 5"/>`);
  o.push(`<text x="${X(10)}" y="${Y(0) + 22}" font-size="13" text-anchor="middle" fill="#777">RUA (sul) — lote 20 × 40 m, cai 1,8 m para o fundo</text>`);
  // pisos/lajes do nível
  for (const s of els.filter((e) => (e.kind === 'floor' || e.kind === 'slab') && e.levelId === lv)) {
    const cor = s.typeId === 'ft_v_deck' ? '#e7d3b8' : s.typeId === 'ft_v_pedra' || s.typeId === 'ls_v_balanco' ? '#dcd8d0' : s.typeId === 'ft_v_concreto' ? '#e9e9e6' : s.typeId === 'ls_v_claraboia' ? '#bfe0ee' : '#f3efe7';
    const d = anel(s.boundary) + (s.holes ?? []).map((h: any) => anel(h)).join('');
    o.push(`<path d="${d}" fill="${cor}" fill-rule="evenodd" stroke="#bbb" stroke-width="1"/>`);
  }
  if (lv === 'lv_0') for (const e of els.filter((q) => q.kind === 'pool')) {
    const c = e.params.center, w = e.params.width, l = e.params.length;
    o.push(`<rect x="${X(c.x - w / 2)}" y="${Y(c.y + l / 2)}" width="${w * ESC}" height="${l * ESC}" fill="#8cc9e0" stroke="#4d8fa8" stroke-width="2"/>`);
    o.push(`<text x="${X(c.x)}" y="${Y(c.y) + 5}" font-size="13" text-anchor="middle" fill="#1d4f62">PISCINA ${w} × ${l} m — borda infinita (norte)</text>`);
  }
  // ambientes
  for (const r of resolveRooms(p, lv) as any[]) {
    if (!r.polygon) continue;
    const room = p.elements[r.roomId] as any;
    const cx = room.point.x, cy = room.point.y;
    o.push(`<text x="${X(cx)}" y="${Y(cy)}" font-size="12.5" font-weight="600" text-anchor="middle" fill="#333">${room.name.toUpperCase()}</text>`);
    o.push(`<text x="${X(cx)}" y="${Y(cy) + 15}" font-size="11" text-anchor="middle" fill="#666">${r.area.toFixed(1).replace('.', ',')} m²</text>`);
  }
  // vazio
  if (lv === 'lv_1') {
    o.push(`<path d="${anel([{ x: 10.8, y: 16.0 }, { x: 18.4, y: 16.0 }, { x: 18.4, y: 21.9 }, { x: 10.8, y: 21.9 }])}" fill="none" stroke="#888" stroke-dasharray="4 4"/><path d="M${X(10.8)},${Y(16.0)}L${X(18.4)},${Y(21.9)}M${X(18.4)},${Y(16.0)}L${X(10.8)},${Y(21.9)}" stroke="#aaa" stroke-dasharray="4 4"/>`);
    o.push(`<text x="${X(14.6)}" y="${Y(18.9)}" font-size="13" text-anchor="middle" fill="#555">VAZIO — ESTAR PÉ-DIREITO DUPLO (6,90 m)</text>`);
  }
  // escada
  for (const s of els.filter((e) => e.kind === 'stair' && (e.levelId === lv || e.topLevelId === lv))) {
    for (const c of s.components) if (c.kind === 'run') for (const rr of c.risers) o.push(`<path d="M${f(X(rr.a.x))},${f(Y(rr.a.y))}L${f(X(rr.b.x))},${f(Y(rr.b.y))}" stroke="#555" stroke-width="1"/>`);
    const c = s.components[0];
    o.push(`<path d="M${X((c.risers[0].a.x + c.risers[0].b.x) / 2)},${Y(c.risers[0].a.y)}L${X((c.risers[0].a.x + c.risers[0].b.x) / 2)},${Y(c.risers.at(-1).a.y)}" stroke="#c0392b" stroke-width="1.5" marker-end="url(#seta)"/>`);
  }
  // guarda-corpos
  for (const g of els.filter((e) => e.kind === 'railing' && e.levelId === lv && e.hospedeiro.tipo === 'manual')) {
    o.push(`<path d="M${g.hospedeiro.caminho.map((q: any) => `${f(X(q.x))},${f(Y(q.y))}`).join('L')}" fill="none" stroke="${g.typeId === 'gct_v_brise' ? '#8a5a2b' : '#3a9bc2'}" stroke-width="3"/>`);
  }
  // paredes
  for (const w of els.filter((e) => e.kind === 'wall' && e.levelId === lv)) {
    const t = wallThicknessOf(p.wallTypes[w.typeId]!);
    const cor = w.typeId === 'wt_v_cortina' ? '#3a9bc2' : w.typeId.includes('pedra') ? '#7a756c' : w.typeId.includes('madeira') ? '#8a5a2b' : w.typeId.includes('concreto') ? '#6d7177' : '#2b2b2b';
    o.push(`<path d="M${f(X(w.a.x))},${f(Y(w.a.y))}L${f(X(w.b.x))},${f(Y(w.b.y))}" stroke="${cor}" stroke-width="${f(t * ESC)}" stroke-linecap="square"/>`);
  }
  // aberturas
  for (const a of els.filter((e) => (e.kind === 'door' || e.kind === 'window') && (p.elements[e.hostId] as any)?.levelId === lv)) {
    const w = p.elements[a.hostId] as any; const t = p.openingTypes[a.typeId]!; const L = Math.hypot(w.b.x - w.a.x, w.b.y - w.a.y);
    const u = { x: (w.b.x - w.a.x) / L, y: (w.b.y - w.a.y) / L };
    const p0 = { x: w.a.x + u.x * (a.offset - t.width / 2), y: w.a.y + u.y * (a.offset - t.width / 2) }, p1 = { x: w.a.x + u.x * (a.offset + t.width / 2), y: w.a.y + u.y * (a.offset + t.width / 2) };
    o.push(`<path d="M${f(X(p0.x))},${f(Y(p0.y))}L${f(X(p1.x))},${f(Y(p1.y))}" stroke="#fbfaf7" stroke-width="${f(wallThicknessOf(p.wallTypes[w.typeId]!) * ESC + 1)}"/>`);
    o.push(`<path d="M${f(X(p0.x))},${f(Y(p0.y))}L${f(X(p1.x))},${f(Y(p1.y))}" stroke="${a.kind === 'window' ? '#3a9bc2' : '#c07a2b'}" stroke-width="2.5"/>`);
  }
  // norte e legenda
  o.push(`<defs><marker id="seta" markerWidth="8" markerHeight="8" refX="4" refY="4" orient="auto"><path d="M0,0L8,4L0,8Z" fill="#c0392b"/></marker></defs>`);
  o.push(`<g transform="translate(${W - 70},70)"><circle r="26" fill="none" stroke="#333"/><path d="M0,-24L9,14L0,6L-9,14Z" fill="#333"/><text y="-30" font-size="16" font-weight="700" text-anchor="middle">N</text></g>`);
  o.push(`<text x="40" y="${H - 20}" font-size="12" fill="#666">Esquema sem escala de documentação; eixos em metros (x leste, y norte). Azul: vidro/guarda-corpo de vidro; marrom: madeira; cinza: pedra/concreto.</text>`);
  o.push('</svg>');
  writeFileSync(path.join(pasta!, `${nome}.svg`), o.join('\n'));
  console.log(path.join(pasta!, `${nome}.svg`));
}
planta('lv_0', 'Casa Vitrine — esquema do térreo (+0,00)', 'esquema-terreo');
planta('lv_1', 'Casa Vitrine — esquema do pavimento superior (+3,10)', 'esquema-superior');
