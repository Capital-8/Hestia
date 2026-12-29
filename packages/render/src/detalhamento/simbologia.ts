import { ESTILO_DESENHO_DETALHAMENTO, textoBitola, textoEspacamento } from './estilo.ts';
import { chamadaDaPosicao } from './chamadas.ts';
import { Pincel } from './pincel.ts';
import { tx, type ChaveTexto } from './textos.ts';
import type { DesenhoDetalhe } from './tipos.ts';
import type { ContextoViga } from './vigaContexto.ts';

const E = ESTILO_DESENHO_DETALHAMENTO;

interface LinhaSimbolo {
  exemplo: string;
  partes: string[];
  uso: ChaveTexto;
}

/** Quebra o texto em linhas que cabem em `larguraMm` (estimativa pelo corpo da fonte). */
function quebrar(texto: string, larguraMm: number, corpoMm: number): string[] {
  const max = Math.max(8, Math.floor(larguraMm / (corpoMm * E.larguraCaractere)));
  const out: string[] = [];
  let atual = '';
  for (const pal of texto.split(' ')) {
    if (atual && (atual + ' ' + pal).length > max) {
      out.push(atual);
      atual = pal;
    } else atual = atual ? `${atual} ${pal}` : pal;
  }
  if (atual) out.push(atual);
  return out;
}

/** Tabela de simbologia da armação com um exemplo de cada tipo de chamada que a própria viga usa. */
export function desenharSimbologia(c: ContextoViga): DesenhoDetalhe {
  const p = new Pincel(1, c.perfil);
  const lg = c.linhas.find((l) => l.posicao.papel === 'longitudinal');
  const es = c.estribos[0];
  const linhas: LinhaSimbolo[] = [];
  const t = (k: ChaveTexto): string => tx(c.lang, k);
  if (lg) {
    const q = lg.posicao;
    linhas.push({
      exemplo: chamadaDaPosicao(q, c.lang),
      partes: [`${t('quantidade')} (${q.quantidade})`, `${t('numero')} (N${q.numero})`, `${t('bitola')} (${textoBitola(q.bitolaMm, c.lang)})`, `${t('comprimento')} (C=${q.comprimentoUnitarioCm})`],
      uso: 'usoLongitudinal',
    });
  }
  if (es) {
    const q = es.posicao;
    const esp = q.espacamentoCm ?? 0;
    linhas.push({
      exemplo: chamadaDaPosicao(q, c.lang),
      partes: [`${t('quantidade')} (${q.quantidade})`, `${t('numero')} (N${q.numero})`, `${t('bitola')} (${textoBitola(q.bitolaMm, c.lang)})`, `${t('espacamento')} (c/${textoEspacamento(esp, c.lang)})`, `${t('comprimento')} (C=${q.comprimentoUnitarioCm})`],
      uso: 'usoEspacada',
    });
  }
  const n1 = lg?.posicao.numero ?? es?.posicao.numero ?? 1;
  linhas.push({ exemplo: `N${n1}`, partes: [`${t('numero')} (N${n1})`], uso: 'usoResumida' });

  const w = [52, 52, 52];
  const x0 = 0;
  const f = E.texto.notaMm;
  const passo = f * 1.9;
  const mm = (v: number): number => p.m(v);
  let y = 0;
  const titulo = t('simbologia');
  const larg = w[0]! + w[1]! + w[2]!;
  p.seg('tabela', { x: x0, y }, { x: mm(larg), y });
  p.texto({ x: mm(larg / 2), y: y - mm(f * 1.5) }, titulo, { fontMm: f, center: true });
  y -= mm(f * 2.2);
  p.seg('tabela', { x: x0, y }, { x: mm(larg), y });
  const topoLinhas = y;
  for (const l of linhas) {
    const nUso = quebrar(tx(c.lang, l.uso), w[2]! - 4, f).length;
    const h = Math.max(l.partes.length, nUso, 2) * passo + 2;
    p.texto({ x: mm(2), y: y - mm(f * 1.5) }, l.exemplo, { fontMm: f });
    l.partes.forEach((s, i) => p.texto({ x: mm(w[0]! + 2), y: y - mm(f * 1.5 + i * passo) }, s, { fontMm: f }));
    quebrar(tx(c.lang, l.uso), w[2]! - 4, f).forEach((ln, i) => p.texto({ x: mm(w[0]! + w[1]! + 2), y: y - mm(f * 1.5 + i * passo) }, ln, { fontMm: f }));
    y -= mm(h);
    p.seg('tabela', { x: x0, y }, { x: mm(larg), y });
  }
  for (const xx of [0, w[0]!, w[0]! + w[1]!, larg]) p.seg('tabela', { x: mm(xx), y: xx === 0 || xx === larg ? topoLinhas + mm(f * 2.2) : topoLinhas }, { x: mm(xx), y });
  const nome = t('simbologia');
  return { id: 'simbologia', tipo: 'simbologia', titulo: nome, escala: 1, textoEscala: '', lista: p.lista(), caixa: p.caixa() };
}
