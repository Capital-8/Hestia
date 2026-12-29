/**
 * Ciclo curto do gerador de detalhamento, sem abrir o app.
 *   npx vite-node tools/detalhamento/render.mts -- <pasta-saida> [ids das vigas: v1 v2 ...] [--cor]
 * Monta o projeto de teste por código, chama `detalharViga`, grava um SVG por desenho e um conjunto por viga, e converte
 * tudo em PNG com o Chrome instalado (mesmo método de tools/vitrine/svg-png.mjs).
 */
import { spawnSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { detalharViga, type DesenhoDetalhe } from '../../packages/render/src/detalhamento/index.ts';
import { projetoDeTeste, VIGAS_TESTE } from '../../packages/render/src/detalhamento/projetoTeste.helper.ts';
import { desenhoParaSvg, svgCompleto } from './svg.mts';

const args = process.argv.slice(2).filter((a) => a !== '--');
const pasta = args[0]!;
const cor = args.includes('--cor');
const ids = args.slice(1).filter((a) => !a.startsWith('--'));
const PX_MM = 8;
mkdirSync(pasta, { recursive: true });
const project = projetoDeTeste();
const arquivos: string[] = [];

/** Prancha de estudo de uma viga: elevação em cima; cortes à direita; formas, ganchos e simbologia embaixo. */
function conjunto(desenhos: DesenhoDetalhe[], soFicha = false): { corpo: string; w: number; h: number } {
  const svgs = new Map(desenhos.map((d) => [d.id, desenhoParaSvg(d, true)]));
  const parts: string[] = [];
  let x = 0;
  let linha1 = 0;
  const colocar = (id: string, ox: number, oy: number): { w: number; h: number } => {
    const s = svgs.get(id)!;
    parts.push(`<g transform="translate(${ox} ${oy})">${s.corpo}</g>`);
    return { w: s.larguraMm, h: s.alturaMm };
  };
  const el = desenhos.find((d) => d.tipo === 'elevacao');
  if (el) {
    const r = colocar(el.id, 0, 0);
    x += r.w;
    linha1 = Math.max(linha1, r.h);
  }
  for (const d of desenhos.filter((q) => q.tipo === 'corte')) {
    const r = colocar(d.id, x, 0);
    x += r.w;
    linha1 = Math.max(linha1, r.h);
  }
  let x2 = 0;
  let linha2 = 0;
  for (const d of soFicha ? [] : desenhos.filter((q) => q.tipo !== 'elevacao' && q.tipo !== 'corte')) {
    const r = colocar(d.id, x2, linha1);
    x2 += r.w;
    linha2 = Math.max(linha2, r.h);
  }
  return { corpo: parts.join('\n'), w: Math.max(x, x2), h: linha1 + linha2 };
}

for (const v of VIGAS_TESTE) {
  if (ids.length > 0 && !ids.includes(v.id)) continue;
  const det = detalharViga(project, v.id, { perfil: cor ? 'cor' : 'mono' });
  console.log(v.id, det.marca, det.desenhos.map((d) => d.id).join(','), det.avisos.join(';'));
  for (const d of det.desenhos) {
    const s = desenhoParaSvg(d);
    const f = path.join(pasta, `${v.marca}-${d.id}.svg`);
    writeFileSync(f, svgCompleto(s.corpo, s.larguraMm, s.alturaMm, PX_MM));
    arquivos.push(f);
  }
  const c = conjunto(det.desenhos);
  const fc = path.join(pasta, `${v.marca}-conjunto.svg`);
  writeFileSync(fc, svgCompleto(`<rect width="${c.w}" height="${c.h}" fill="#fff"/>${c.corpo}`, c.w, c.h, PX_MM));
  arquivos.push(fc);
  const ficha = conjunto(det.desenhos, true);
  const ff = path.join(pasta, `${v.marca}-ficha.svg`);
  writeFileSync(ff, svgCompleto(`<rect width="${ficha.w}" height="${ficha.h}" fill="#fff"/>${ficha.corpo}`, ficha.w, ficha.h, PX_MM));
  arquivos.push(ff);
}
const r = spawnSync('node', [path.resolve('tools/vitrine/svg-png.mjs'), ...arquivos], { stdio: 'inherit' });
process.exit(r.status ?? 1);
