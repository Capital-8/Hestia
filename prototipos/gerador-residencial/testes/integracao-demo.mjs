// Gera o pipeline completo para um brief e grava SVGs em testes/out/. Uso: node testes/integracao-demo.mjs <brief.json> [prefixo]
import { readFileSync, writeFileSync } from 'node:fs';
import { carregarRegras } from '../src/regras.js';
import { gerar } from '../src/pipeline.js';
import { planta, elevacao } from '../src/render/svg.js';
const rj = JSON.parse(readFileSync(new URL('../dados/regras.br-generico.json', import.meta.url), 'utf8'));
const brief = JSON.parse(readFileSync(process.argv[2], 'utf8'));
const pre = process.argv[3] ?? 'demo';
const ls = gerar(brief, carregarRegras(rj), { n: 3 });
ls.forEach((l, i) => {
  console.log(pre, 'v' + (i + 1), 'pont', l.meta.pontuacao.toFixed(1), 'viol', l.meta.violacoes.map((v) => v.regra).join(','), 'avisos', l.meta.avisos.length);
  l.pavimentos.forEach((p) => writeFileSync(`testes/out/${pre}-v${i + 1}-p${p.indice}.svg`, planta(l, p.indice, { lote: brief.lote })));
  writeFileSync(`testes/out/${pre}-v${i + 1}-S.svg`, elevacao(l, 'S'));
});
