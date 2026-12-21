/**
 * Ciclo curto dos detalhamentos de pilar, sapata, bloco, estaca e laje (sem abrir o app).
 *   npx vite-node tools/detalhamento/renderEstrutura.mts -- <pasta-saida> <pilar|sapata|bloco|estaca|laje> [--cor]
 * Grava um SVG e um PNG por desenho e uma folha-conjunto `<tipo>-<marca>-folha` com os desenhos lado a lado.
 */
import { spawnSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import * as det from '../../packages/render/src/detalhamento/index.ts';
import { projetoEstrutural } from '../../packages/render/src/detalhamento/projetoEstrutura.helper.ts';
import { desenhoParaSvg, svgCompleto } from './svg.mts';

const args = process.argv.slice(2).filter((a) => a !== '--');
const pasta = args[0]!;
const tipo = args[1] ?? 'pilar';
const cor = args.includes('--cor');
const PX_MM = 8;
const LARGURA_FOLHA_MM = 330;
mkdirSync(pasta, { recursive: true });
const E = projetoEstrutural();
const alvo = { pilar: E.pilares, sapata: E.sapatas, bloco: E.blocos, estaca: E.estacas, laje: E.lajes }[tipo] ?? [];
const funcao = ({ pilar: 'detalharPilar', sapata: 'detalharSapata', bloco: 'detalharBloco', estaca: 'detalharEstaca', laje: 'detalharLaje' } as Record<string, string>)[tipo]!;
const detalhar = (det as unknown as Record<string, (p: unknown, id: string, o: object) => det.DetalheElemento>)[funcao]!;
const arquivos: string[] = [];

for (const id of alvo) {
  const d = detalhar(E.project, id, { perfil: cor ? 'cor' : 'mono' });
  console.log(id, d.marca, d.desenhos.map((x) => x.id).join(','), d.avisos.join(';'));
  const svgs = d.desenhos.map((x) => ({ x, s: desenhoParaSvg(x, true) }));
  for (const { x } of svgs) {
    const s = desenhoParaSvg(x);
    const f = path.join(pasta, `${d.marca}-${x.id}.svg`);
    writeFileSync(f, svgCompleto(s.corpo, s.larguraMm, s.alturaMm, PX_MM));
    arquivos.push(f);
  }
  const partes: string[] = [];
  let cx = 0;
  let cy = 0;
  let linhaH = 0;
  let maxW = 0;
  for (const { s } of svgs) {
    if (cx > 0 && cx + s.larguraMm > LARGURA_FOLHA_MM) {
      cx = 0;
      cy += linhaH;
      linhaH = 0;
    }
    partes.push(`<g transform="translate(${cx} ${cy})">${s.corpo}</g>`);
    cx += s.larguraMm;
    maxW = Math.max(maxW, cx);
    linhaH = Math.max(linhaH, s.alturaMm);
  }
  const h = cy + linhaH;
  const ff = path.join(pasta, `${d.marca}-folha.svg`);
  writeFileSync(ff, svgCompleto(`<rect width="${maxW}" height="${h}" fill="#fff"/>${partes.join('\n')}`, maxW, h, PX_MM));
  arquivos.push(ff);
}
const r = spawnSync('node', [path.resolve('tools/vitrine/svg-png.mjs'), ...arquivos], { stdio: 'inherit' });
process.exit(r.status ?? 1);
