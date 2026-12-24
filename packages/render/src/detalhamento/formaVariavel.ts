/**
 * Posição de comprimento variável no desenho: a forma é a da barra mais longa, com o trecho que muda cotado "de a até",
 * e uma tabelinha dá o comprimento de cada barra.
 */
import { formaDaPosicao, formaTrechosDaBarra, type ArmaduraBarra, type FormaTrechos, type PosicaoBarra } from '@hestia/model';
import type { Lang } from '../i18n.ts';
import { ESTILO_DESENHO_DETALHAMENTO } from './estilo.ts';
import { desenharGrade, type LinhaGrade } from './grade.ts';
import { Pincel } from './pincel.ts';
import { tx } from './textos.ts';
import type { DesenhoDetalhe, OpcoesDetalhe } from './tipos.ts';

const E = ESTILO_DESENHO_DETALHAMENTO;

export function formaDaBarraDaPosicao(barra: ArmaduraBarra, posicao: PosicaoBarra, lang?: Lang): FormaTrechos | null {
  const v = barra.variavel;
  if (!v) return formaDaPosicao(barra, posicao.comprimentoUnitarioCm);
  const f = formaTrechosDaBarra(barra);
  if (!f) return null;
  // Trecho igual em todas as barras leva o valor; o que muda leva "de a até". Nada é redistribuído.
  const trechos = f.trechos.map((t, i) => {
    const [de, ate] = v.faixa[i]!;
    return { ...t, cm: v.cms[i]!, texto: de === ate ? String(de) : `${de} ${tx(lang ?? 'pt', 'ate')} ${ate}` };
  });
  return { ...f, trechos, totalCm: v.cms.reduce((s, c) => s + c, 0) };
}

/** Comprimento de cada barra da posição, da mais curta para a mais longa (iguais numa linha só). */
export function tabelaDeComprimentos(posicao: PosicaoBarra, lang: Lang, perfil: NonNullable<OpcoesDetalhe['perfil']>): DesenhoDetalhe {
  const p = new Pincel(1, perfil);
  const quantas = new Map<number, number>();
  for (const v of posicao.variaveis ?? []) quantas.set(v.comprimentoCm, (quantas.get(v.comprimentoCm) ?? 0) + 1);
  const titulo = `${posicao.posicao} - ${tx(lang, 'comprimento')} (cm)`;
  const linhas: LinhaGrade[] = [
    { alturaMm: 7, celulas: [{ texto: titulo, col: 0, span: 2 }] },
    { celulas: [{ texto: tx(lang, 'quantCol'), col: 0 }, { texto: 'C', col: 1 }] },
    ...[...quantas].sort((a, b) => a[0] - b[0]).map(([c, n]) => ({ celulas: [{ texto: String(n), col: 0, alinhar: 'dir' as const }, { texto: String(c), col: 1, alinhar: 'dir' as const }] })),
    { celulas: [{ texto: tx(lang, 'total'), col: 0 }, { texto: String([...quantas].reduce((t, [c, n]) => t + c * n, 0)), col: 1, alinhar: 'dir' }] },
  ];
  desenharGrade(p, [20, 24], linhas, E.texto.corpoMm + 2.4);
  return { id: `comprimentos-${posicao.posicao}`, tipo: 'tabela', titulo, escala: 1, textoEscala: '', lista: p.lista(), caixa: p.caixa() };
}
