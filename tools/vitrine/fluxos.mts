/**
 * Rodada 4: mapa de ligações (grafo ambiente↔ambiente por porta, passagem e escada), checagens de fluxo, tabela de
 * dimensões por tipo de ambiente e conferência do mobiliário (lista por cômodo, sobreposições, portas livres, folga da
 * cama, cama fora da vista da porta).
 *   npx vite-node tools/vitrine/fluxos.mts -- <projeto.hestia.json> <pasta-saida>
 * As checagens puras ficam em tools/vitrine/lib/fluxos.ts e recebem qualquer Project.
 * Grava: mapa-ligacoes.svg, fluxos-dados.json e imprime o resumo.
 */
import { writeFileSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { migrateProject, type Project } from '@hestia/model';
import { analisarFluxos, tipoDe } from './lib/fluxos.ts';

const [arq, pasta] = process.argv.slice(2).filter((a) => a !== '--');
const p: Project = migrateProject(JSON.parse(readFileSync(arq!, 'utf8')));
const analise = analisarFluxos(p);
const { checagens: res, ambientes: ambs, arestas: ARE, dimensoes: dims, faixas: FAIXAS, mobiliario: lista, nomeNo } = analise;
for (const c of res) console.log(`${c.ok ? 'OK   ' : 'FALHA'} ${c.checagem}: ${c.evidencia}`);

type V = { x: number; y: number };

// ------------------------------------------------------------------ mapa de ligações (SVG)
{
  const W = 1500,
    H = 1000;
  const o: string[] = [`<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" font-family="Helvetica,Arial,sans-serif"><rect width="100%" height="100%" fill="#fbfaf7"/>`];
  o.push(`<text x="30" y="40" font-size="24" font-weight="700" fill="#222">Casa Vitrine — mapa de ligações entre ambientes</text>`);
  o.push(`<text x="30" y="66" font-size="14" fill="#555">linha cheia: porta · tracejada: passagem aberta · azul: porta de correr para o exterior · vermelha grossa: escada</text>`);
  const painel = (lv: string, ox: number) => ({ X: (x: number) => ox + (x + 1) * 33, Y: (y: number) => 120 + (27 - y) * 30 });
  const pos = new Map<string, V>();
  // Coordenadas do desenho da vitrine (lote 20 × 40 m): cada pavimento no seu painel.
  const painelLV = (nivel: string) => painel(nivel, nivel === 'lv_0' ? 20 : 770);
  for (const a of ambs) {
    const pn = painelLV(a.nivel);
    pos.set(a.id, { x: pn.X(a.ponto.x), y: pn.Y(a.ponto.y) });
  }
  pos.set('EXT-T', { x: painelLV('lv_0').X(8), y: painelLV('lv_0').Y(27.5) });
  pos.set('EXT-S', { x: painelLV('lv_1').X(6), y: painelLV('lv_1').Y(27.5) });
  if (ARE.some((x) => x.a === 'VAZIO' || x.b === 'VAZIO')) pos.set('VAZIO', { x: painelLV('lv_1').X(15.5), y: painelLV('lv_1').Y(21) });
  // afasta caixas sobrepostas (relaxação simples na horizontal e na vertical)
  const larg = (id: string) => Math.max(90, nomeNo(id).length * 6.6);
  for (let it = 0; it < 200; it++)
    for (const [i, a] of pos)
      for (const [j, b] of pos) {
        if (i >= j) continue;
        const dx = b.x - a.x,
          dy = b.y - a.y;
        const mx = (larg(i) + larg(j)) / 2 + 10 - Math.abs(dx),
          my = 36 - Math.abs(dy);
        if (mx > 0 && my > 0) {
          if (my < mx) {
            const s2 = ((dy >= 0 ? 1 : -1) * my) / 2;
            a.y -= s2;
            b.y += s2;
          } else {
            const s2 = ((dx >= 0 ? 1 : -1) * mx) / 2;
            a.x -= s2;
            b.x += s2;
          }
        }
      }
  o.push(`<text x="40" y="105" font-size="18" font-weight="700" fill="#333">TÉRREO</text><text x="790" y="105" font-size="18" font-weight="700" fill="#333">PAVIMENTO SUPERIOR</text>`);
  for (const x of ARE) {
    const A = pos.get(x.a),
      B = pos.get(x.b);
    if (!A || !B) continue;
    const cor = x.via === 'escada' ? '#c0392b' : x.via.includes('correr') || x.via.includes('vidro') ? '#2f86b5' : '#333';
    o.push(`<path d="M${A.x.toFixed(1)},${A.y.toFixed(1)}L${B.x.toFixed(1)},${B.y.toFixed(1)}" stroke="${cor}" stroke-width="${x.via === 'escada' ? 4 : 2}" ${x.via === 'passagem aberta' ? 'stroke-dasharray="7 5"' : ''} opacity="0.8"/>`);
    o.push(`<text x="${((A.x + B.x) / 2 + 4).toFixed(1)}" y="${((A.y + B.y) / 2 - 3).toFixed(1)}" font-size="10" fill="#777">${x.marca.startsWith('SEP') ? '' : x.marca}</text>`);
  }
  for (const [id, q] of pos) {
    const nome = nomeNo(id);
    const t = id.startsWith('EXT') || id === 'VAZIO' ? 'ext' : tipoDe(nome);
    const cor = t === 'ext' ? '#cfe3c3' : t.startsWith('quarto') ? '#f5d9b8' : t.startsWith('banho') || t === 'lavabo' ? '#c9e4f2' : t.startsWith('closet') ? '#e8dcf2' : t === 'circulacao' || t === 'hall' || t === 'antecamara' ? '#eeeeee' : t === 'lavanderia' || t === 'garagem' || t === 'cozinha' ? '#f2e8c4' : '#f7f2e6';
    const wBox = Math.max(90, nome.length * 6.6);
    o.push(`<rect x="${(q.x - wBox / 2).toFixed(1)}" y="${(q.y - 14).toFixed(1)}" width="${wBox.toFixed(1)}" height="28" rx="8" fill="${cor}" stroke="#666"/><text x="${q.x.toFixed(1)}" y="${(q.y + 4).toFixed(1)}" font-size="11.5" text-anchor="middle" fill="#222">${nome}</text>`);
  }
  o.push('</svg>');
  writeFileSync(path.join(pasta!, 'mapa-ligacoes.svg'), o.join('\n'));
}
writeFileSync(
  path.join(pasta!, 'fluxos-dados.json'),
  JSON.stringify({ checagens: res, arestas: ARE.map((x) => ({ de: nomeNo(x.a), para: nomeNo(x.b), via: x.via, marca: x.marca })), dimensoes: dims, faixas: FAIXAS, mobiliario: lista }, null, 1),
);
console.log(`arestas ${ARE.length}; falhas ${res.filter((r) => !r.ok).length}`);
