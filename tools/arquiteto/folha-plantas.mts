/**
 * Folha rápida de estudo do gerador: desenha em SVG a melhor planta de cada programa (sem construir o projeto),
 * com nota e medidas.  npx vite-node tools/arquiteto/folha-plantas.mts -- <saida.svg> [ids…]
 */
import { writeFileSync } from 'node:fs';
import { createEmptyProject } from '@hestia/model';
import type { Solucao } from '../../apps/web/src/actions/model/projeto/gerar.ts';
import { comprimentoEscadaU, escolherSolucao } from '../../apps/web/src/actions/model/projeto/programa.ts';
import { CH, COLS, CW, desenhar, folha } from './desenho-planta.mts';
import { PROGRAMAS_DE_ESTUDO } from './programas-estudo.ts';

const args = process.argv.slice(2).filter((a) => a !== '--');
const saida = args[0] ?? 'folha.svg';
const ids = args.slice(1);
const lista = PROGRAMAS_DE_ESTUDO.filter((p) => ids.length === 0 || ids.includes(p.id));
let corpo = '';
const vazio = createEmptyProject('estudo', 'pt');
lista.forEach(({ id, acao, params }, i) => {
  const t0 = Date.now();
  const escolha = escolherSolucao(vazio, params, { levelId: 'lv_0', pavimentos: acao === 'sobrado.criar' ? 2 : 1, comprimentoEscada: comprimentoEscadaU(vazio, 3) });
  const s: Solucao | undefined = escolha.solucao;
  console.log(id, s ? `${s.planta.tipologia} nota ${s.nota.nota} ${JSON.stringify(s.nota.itens)}` : 'SEM SOLUÇÃO', `${Date.now() - t0} ms`, `alternativas ${escolha.alternativas}`);
  if (s?.faltas?.length) console.log('     ! faltas:', s.faltas.join('; '));
  if (s) for (const a of s.nota.achados) console.log('     -', a.item, a.texto);
  corpo += desenhar(s, id, (i % COLS) * CW, Math.floor(i / COLS) * CH);
});
writeFileSync(saida, folha(corpo, lista.length));
