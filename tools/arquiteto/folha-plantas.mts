/**
 * Folha rápida de estudo do gerador: desenha em SVG a melhor planta de cada programa (sem construir o projeto),
 * com nota e medidas.  npx vite-node tools/arquiteto/folha-plantas.mts -- <saida.svg> [ids…]
 */
import { writeFileSync } from 'node:fs';
import { gerarPlantas, type Solucao } from '../../apps/web/src/actions/model/projeto/gerar.ts';
import type { Programa } from '../../apps/web/src/actions/model/projeto/tipos.ts';
import { PROGRAMAS_DE_ESTUDO } from './programas-estudo.ts';

const COR: Record<string, string> = {
  sala: '#f6e7c1', cozinha: '#f3c9a8', servico: '#d9d2c3', circulacao: '#eeeeee', quarto: '#cfe0f3', banho: '#bfe6e1', lavabo: '#bfe6e1',
  closet: '#ddd0ee', escritorio: '#d6ecc8', garagem: '#d0d0d0', varanda: '#e4f2d8', jantar: '#f6e7c1',
};

function desenhar(s: Solucao | undefined, titulo: string, ox: number, oy: number): string {
  if (!s) return `<text x="${ox + 10}" y="${oy + 20}" font-size="14" fill="#b00">${titulo}: sem solução</text>`;
  const pavs = s.planta.pavimentos;
  const esc = Math.min(300 / (s.largura * pavs.length + (pavs.length - 1)), 330 / s.profundidade, 26);
  let out = `<text x="${ox + 6}" y="${oy + 14}" font-size="12" font-weight="bold">${titulo} · ${s.planta.tipologia} · nota ${s.nota.nota} · ${s.largura.toFixed(1)}×${s.profundidade.toFixed(1)} · circ ${s.nota.medidas.percentualCirculacao}% · pior ${s.nota.medidas.piorProporcao}</text>`;
  pavs.forEach((pav, i) => {
    const bx = ox + 6 + i * (s.largura * esc + 10);
    const by = oy + 24;
    const X = (x: number) => bx + x * esc;
    const Y = (y: number) => by + (s.profundidade - y) * esc;
    for (const c of pav.comodos) {
      for (const r of c.rets) out += `<rect x="${X(r.x0)}" y="${Y(r.y1)}" width="${(r.x1 - r.x0) * esc}" height="${(r.y1 - r.y0) * esc}" fill="${COR[c.uso] ?? '#fff'}"/>`;
    }
    const g = s.geometrias[i]!;
    for (const t of g.trechos) {
      out += `<line x1="${X(t.a.x)}" y1="${Y(t.a.y)}" x2="${X(t.b.x)}" y2="${Y(t.b.y)}" stroke="#222" stroke-width="${t.tipo === 'externa' ? 3 : t.tipo === 'interna' ? 1.6 : 0.6}"${t.tipo === 'aberta' ? ' stroke-dasharray="3 3"' : ''}/>`;
    }
    const sobre = (t: (typeof g.trechos)[number], pos: number, w: number, cor: string, esp: number) => {
      const h = Math.abs(t.a.y - t.b.y) < 1e-4;
      const [x1, y1] = h ? [t.a.x + pos - w / 2, t.a.y] : [t.a.x, t.a.y + pos - w / 2];
      const [x2, y2] = h ? [t.a.x + pos + w / 2, t.a.y] : [t.a.x, t.a.y + pos + w / 2];
      return `<line x1="${X(x1)}" y1="${Y(y1)}" x2="${X(x2)}" y2="${Y(y2)}" stroke="${cor}" stroke-width="${esp}"/>`;
    };
    for (const p of g.portas) out += sobre(p.trecho, p.posicao, p.largura, '#c0392b', 3.5);
    for (const j of g.janelas) out += sobre(j.trecho, j.posicao, j.largura, '#2471a3', 3.5);
    for (const c of pav.comodos) {
      const r = [...c.rets].sort((a, b) => (b.x1 - b.x0) * (b.y1 - b.y0) - (a.x1 - a.x0) * (a.y1 - a.y0))[0]!;
      const area = c.rets.reduce((t, q) => t + (q.x1 - q.x0) * (q.y1 - q.y0), 0);
      out += `<text x="${X((r.x0 + r.x1) / 2)}" y="${Y((r.y0 + r.y1) / 2)}" font-size="8" text-anchor="middle">${c.nome}</text>`;
      out += `<text x="${X((r.x0 + r.x1) / 2)}" y="${Y((r.y0 + r.y1) / 2) + 9}" font-size="7" text-anchor="middle" fill="#555">${area.toFixed(1)} m²</text>`;
    }
    if (s.planta.escada) {
      const v = s.planta.escada.vao;
      for (let k = 0; k <= 8; k++) {
        const y = v.y0 + ((v.y1 - v.y0) * k) / 8;
        out += `<line x1="${X(v.x0)}" y1="${Y(y)}" x2="${X(v.x1)}" y2="${Y(y)}" stroke="#666" stroke-width="0.6"/>`;
      }
    }
  });
  return out;
}

const args = process.argv.slice(2).filter((a) => a !== '--');
const saida = args[0] ?? 'folha.svg';
const ids = args.slice(1);
const lista = PROGRAMAS_DE_ESTUDO.filter((p) => ids.length === 0 || ids.includes(p.id));
const COLS = 4;
const CW = 330;
const CH = 370;
let corpo = '';
lista.forEach(({ id, programa }, i) => {
  const t0 = Date.now();
  const sols = gerarPlantas(programa as Programa);
  const s = sols[0];
  console.log(id, s ? `${s.planta.tipologia} nota ${s.nota.nota} ${JSON.stringify(s.nota.itens)}` : 'SEM SOLUÇÃO', `${Date.now() - t0} ms`, `alternativas ${sols.length}`);
  if (s) for (const a of s.nota.achados) console.log('     -', a.item, a.texto);
  corpo += desenhar(s, id, (i % COLS) * CW, Math.floor(i / COLS) * CH);
});
const W = COLS * CW;
const H = Math.ceil(lista.length / COLS) * CH;
writeFileSync(saida, `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" font-family="sans-serif"><rect width="100%" height="100%" fill="#fff"/>${corpo}</svg>`);
