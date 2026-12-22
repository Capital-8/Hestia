/**
 * Folha rápida de plantas a partir de projetos gravados: paredes, portas (com giro), janelas, separações, escada,
 * pilares e nome/área de cada ambiente. Serve para conferir o gerador sem abrir o app.
 *   npx vite-node tools/arquiteto/planta-svg.mts -- <saida.svg> <projeto.hestia.json> [...]
 */
import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { resolveRooms } from '@hestia/engine';
import { isColumn, isOpening, isStair, isWall, maiorRetangulo, openingType, levelRoomSeparators, retangulosDoContorno, type Project } from '@hestia/model';

interface Caixa {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

/** O retângulo sem a área de `b`. */
function semArea(r: Caixa, b: Caixa): Caixa[] {
  if (r.x1 <= b.x0 || r.x0 >= b.x1 || r.y1 <= b.y0 || r.y0 >= b.y1) return [r];
  const x0 = Math.max(r.x0, b.x0);
  const x1 = Math.min(r.x1, b.x1);
  return [
    { ...r, x1: x0 },
    { ...r, x0: x1 },
    { x0, y0: r.y0, x1, y1: b.y0 },
    { x0, y0: b.y1, x1, y1: r.y1 },
  ].filter((q) => q.x1 - q.x0 > 0.05 && q.y1 - q.y0 > 0.05);
}

/** Divide o nome no espaço mais próximo do meio. */
function emDuasLinhas(nome: string): string[] {
  const cortes = [...nome].flatMap((c, i) => (c === ' ' ? [i] : []));
  if (cortes.length === 0) return [nome];
  const corte = cortes.reduce((m, i) => (Math.abs(i - nome.length / 2) < Math.abs(m - nome.length / 2) ? i : m));
  return [nome.slice(0, corte), nome.slice(corte + 1)];
}

const [saida, ...arquivos] = process.argv.slice(2).filter((a) => a !== '--');
const S = 26;
let y = 10;
let largura = 100;
const partes: string[] = [];
for (const arquivo of arquivos) {
  const p = JSON.parse(readFileSync(arquivo, 'utf8')) as Project;
  const els = Object.values(p.elements);
  const paredes = els.filter(isWall);
  const pts = paredes.flatMap((w) => [w.a, w.b]);
  const x0 = Math.min(...pts.map((q) => q.x)) - 1;
  const x1 = Math.max(...pts.map((q) => q.x)) + 1;
  const niveis = p.levels.filter((l) => paredes.some((w) => w.levelId === l.id));
  const yMin = Math.min(...pts.map((q) => q.y), ...niveis.flatMap((l) => levelRoomSeparators(p, l.id).flatMap((s) => [s.a.y, s.b.y]))) - 1;
  const yMax = Math.max(...pts.map((q) => q.y)) + 1;
  partes.push(`<text x="10" y="${y + 14}" font-size="16" font-weight="bold">${path.basename(arquivo)}</text>`);
  y += 22;
  let x = 10;
  for (const nivel of niveis) {
    const X = (v: number) => x + (v - x0) * S;
    const Y = (v: number) => y + (yMax - v) * S;
    const linha = (a: { x: number; y: number }, b: { x: number; y: number }, cor: string, esp: number, extra = '') =>
      partes.push(`<line x1="${X(a.x)}" y1="${Y(a.y)}" x2="${X(b.x)}" y2="${Y(b.y)}" stroke="${cor}" stroke-width="${esp}" ${extra}/>`);
    for (const w of paredes.filter((w) => w.levelId === nivel.id)) linha(w.a, w.b, '#222', 4);
    for (const s of levelRoomSeparators(p, nivel.id)) linha(s.a, s.b, '#999', 1, 'stroke-dasharray="4 3"');
    for (const st of els.filter(isStair).filter((s) => s.levelId === nivel.id || s.topLevelId === nivel.id)) {
      for (const c of st.components as unknown as { kind: string; risers?: { a: { x: number; y: number }; b: { x: number; y: number } }[] }[]) {
        for (const r of c.risers ?? []) linha(r.a, r.b, '#a60', 1);
      }
    }
    for (const c of els.filter(isColumn).filter((c) => c.levelId === nivel.id)) partes.push(`<rect x="${X(c.at.x) - 4}" y="${Y(c.at.y) - 4}" width="8" height="8" fill="#700"/>`);
    for (const o of els.filter(isOpening)) {
      const w = p.elements[o.hostId];
      if (!w || !isWall(w) || w.levelId !== nivel.id) continue;
      const L = Math.hypot(w.b.x - w.a.x, w.b.y - w.a.y);
      const u = { x: (w.b.x - w.a.x) / L, y: (w.b.y - w.a.y) / L };
      const n = { x: -u.y, y: u.x };
      const t = openingType(p, o);
      const em = (s: number, d = 0) => ({ x: w.a.x + u.x * s + n.x * d, y: w.a.y + u.y * s + n.y * d });
      linha(em(o.offset - t.width / 2), em(o.offset + t.width / 2), '#fff', 5);
      if (o.kind === 'window') linha(em(o.offset - t.width / 2), em(o.offset + t.width / 2), '#28c', 3);
      else if (t.plan === 'swing' && t.leaves > 0) {
        const dobradica = o.flipHand ? o.offset + t.width / 2 : o.offset - t.width / 2;
        const ponta = o.flipHand ? o.offset - t.width / 2 : o.offset + t.width / 2;
        const lado = o.flipFacing ? -1 : 1;
        const a = em(dobradica);
        const folha = em(dobradica, lado * t.width);
        linha(a, folha, '#a33', 2);
        partes.push(`<path d="M${X(folha.x)} ${Y(folha.y)} Q${X(em(ponta, lado * t.width * 0.7).x)} ${Y(em(ponta, lado * t.width * 0.7).y)} ${X(em(ponta).x)} ${Y(em(ponta).y)}" fill="none" stroke="#a33" stroke-width="1"/>`);
      } else if (t.leaves > 0) linha(em(o.offset - t.width / 2, 0.05), em(o.offset + t.width / 2, -0.05), '#a33', 2);
    }
    // Contorno da escada (lances e patamares) e a marca de subida.
    const caixasDeEscada = els.filter(isStair).filter((s) => s.levelId === nivel.id || s.topLevelId === nivel.id).flatMap((st) => {
      type Trecho = { a: { x: number; y: number }; b: { x: number; y: number } };
      const pts = (st.components as unknown as { boundary?: Trecho[]; risers?: Trecho[] }[]).flatMap((c) => [...(c.boundary ?? []), ...(c.risers ?? [])].flatMap((r) => [r.a, r.b]));
      if (pts.length === 0) return [];
      const e = { x0: Math.min(...pts.map((q) => q.x)), y0: Math.min(...pts.map((q) => q.y)), x1: Math.max(...pts.map((q) => q.x)), y1: Math.max(...pts.map((q) => q.y)) };
      partes.push(`<rect x="${X(e.x0)}" y="${Y(e.y1)}" width="${(e.x1 - e.x0) * S}" height="${(e.y1 - e.y0) * S}" fill="none" stroke="#a60" stroke-width="1.5"/>`);
      partes.push(`<text x="${X((e.x0 + e.x1) / 2)}" y="${Y(e.y0) - 3}" font-size="8" text-anchor="middle" fill="#a60">${st.levelId === nivel.id ? 'sobe' : 'desce'}</text>`);
      return [e];
    });
    for (const r of resolveRooms(p, nivel.id)) {
      const room = p.elements[r.roomId] as unknown as { name: string; point: { x: number; y: number } };
      // O rótulo vai no maior retângulo do ambiente, quebrado e reduzido até caber nele.
      const anel = r.polygon?.[0];
      // A escada não recebe rótulo: sai dos retângulos antes de escolher o maior.
      const rets = anel ? retangulosDoContorno(anel).flatMap((q) => caixasDeEscada.reduce((l, e) => l.flatMap((p) => semArea(p, e)), [q])) : [];
      const caixa = rets.length > 0 ? maiorRetangulo(rets) : null;
      const centro = caixa ? { x: (caixa.x0 + caixa.x1) / 2, y: (caixa.y0 + caixa.y1) / 2 } : room.point;
      const util = caixa ? (caixa.x1 - caixa.x0) * S - 4 : 80;
      const linhasDoNome = room.name.length * 5.4 > util ? emDuasLinhas(room.name) : [room.name];
      const corpo = Math.max(6, Math.min(10, util / (Math.max(...linhasDoNome.map((l) => l.length)) * 0.55)));
      const topo = Y(centro.y) - ((linhasDoNome.length - 1) * corpo) / 2;
      linhasDoNome.forEach((l, i) => partes.push(`<text x="${X(centro.x)}" y="${topo + i * corpo}" font-size="${corpo}" text-anchor="middle">${l}</text>`));
      partes.push(`<text x="${X(centro.x)}" y="${topo + linhasDoNome.length * corpo}" font-size="${Math.min(9, corpo)}" text-anchor="middle" fill="#555">${r.area.toFixed(1)} m²</text>`);
    }
    partes.push(`<text x="${x + 4}" y="${y + 12}" font-size="11" fill="#555">${nivel.name}</text>`);
    x += (x1 - x0) * S + 20;
  }
  largura = Math.max(largura, x);
  y += (yMax - yMin) * S + 10;
}
writeFileSync(saida!, `<svg xmlns="http://www.w3.org/2000/svg" width="${largura}" height="${y + 10}" font-family="sans-serif"><rect width="100%" height="100%" fill="#fff"/>${partes.join('')}</svg>`);
console.log(saida);
