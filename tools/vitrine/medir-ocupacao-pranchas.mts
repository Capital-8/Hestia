/**
 * Mede a ocupação útil de cada folha de um projeto (padrão: `modelos/casa-vitrine-estrutural.hestia.json`):
 * área das vistas / área útil livre (folha menos margens e carimbo). Imprime uma tabela Markdown.
 *
 *   npx vite-node tools/vitrine/medir-ocupacao-pranchas.mts -- [arquivo.json]
 *   npx vite-node tools/vitrine/medir-ocupacao-pranchas.mts -- --gerar [saida.json]
 *
 * Com `--gerar`, refaz a estrutura e as pranchas pelo mesmo caminho do gerador (só grava se houver saída).
 */
import { readFileSync, writeFileSync } from 'node:fs';
import {
  migrateProject,
  projectSheets,
  sheetDimsMm,
  sheetInnerBox,
  stampBoxOf,
  type Project,
  type Sheet,
} from '@hestia/model';

export interface OcupacaoFolha {
  numero: string;
  nome: string;
  tamanho: string;
  vistas: number;
  livreMm2: number;
  vistasMm2: number;
  ocupacao: number;
}

export function ocupacaoDaFolha(p: Project, s: Sheet): OcupacaoFolha {
  const inner = sheetInnerBox(s);
  const dims = sheetDimsMm(s);
  const selo = stampBoxOf(p, s);
  const areaInner = Math.max(0, inner.x1 - inner.x0) * Math.max(0, inner.y1 - inner.y0);
  const areaSelo = selo.w * selo.h;
  const livreMm2 = Math.max(1, areaInner - areaSelo);
  const vistasMm2 = s.viewports.reduce((soma, v) => soma + v.size.w * v.size.h, 0);
  return {
    numero: s.number,
    nome: s.name,
    tamanho: `${s.size} ${s.orientation === 'portrait' ? 'retrato' : 'paisagem'} ${Math.round(dims.w)}×${Math.round(dims.h)}`,
    vistas: s.viewports.length,
    livreMm2,
    vistasMm2,
    ocupacao: vistasMm2 / livreMm2,
  };
}

export function medirOcupacao(p: Project): { folhas: OcupacaoFolha[]; media: number } {
  const folhas = projectSheets(p).map((s) => ocupacaoDaFolha(p, s));
  const media = folhas.length > 0 ? folhas.reduce((s, f) => s + f.ocupacao, 0) / folhas.length : 0;
  return { folhas, media };
}

export function tabelaMarkdown(r: { folhas: OcupacaoFolha[]; media: number }): string {
  const pct = (n: number) => `${(n * 100).toFixed(1)}%`;
  const linhas = [
    '| Folha | Nome | Formato | Vistas | Área útil livre (mm²) | Vistas (mm²) | Ocupação |',
    '|---|---|---|---:|---:|---:|---:|',
    ...r.folhas.map((f) =>
      `| ${f.numero} | ${f.nome} | ${f.tamanho} | ${f.vistas} | ${Math.round(f.livreMm2)} | ${Math.round(f.vistasMm2)} | ${pct(f.ocupacao)} |`),
    '',
    `Média das folhas: **${pct(r.media)}** · ${r.folhas.length} folhas`,
  ];
  return linhas.join('\n');
}

const ehPrincipal = !process.env.VITEST;
if (ehPrincipal) {
  const args = process.argv.slice(2).filter((a) => a !== '--');
  const gerar = args.includes('--gerar');
  if (gerar) {
    const saida = args.find((a) => a !== '--gerar');
    const antes = process.env.VITEST;
    process.env.VITEST = '1';
    try {
      const mod = await import('./estrutura-vitrine.mts');
      const est = mod.gerarEstrutura(mod.carregarVitrineBase());
      const pr = mod.gerarPranchas(est.project);
      if (saida) mod.gravarProjeto(pr.project, saida);
      console.log(tabelaMarkdown(medirOcupacao(pr.project)));
    } finally {
      if (antes === undefined) delete process.env.VITEST;
      else process.env.VITEST = antes;
    }
  } else {
    const arquivo = args[0] ?? `${process.cwd()}/modelos/casa-vitrine-estrutural.hestia.json`;
    const p = migrateProject(JSON.parse(readFileSync(arquivo, 'utf8')));
    console.log(tabelaMarkdown(medirOcupacao(p)));
  }
}
