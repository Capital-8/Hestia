import { DXF_LINE_WEIGHTS, type GraphicsCategory, type PenKey } from '@hestia/model';
import { categoryLabel } from '../../ui/graphicsLabels.ts';
import { fmtNum, type Lang } from '../i18n.ts';
import { texto, type ChaveConferir } from './i18n.ts';
import { temAfinada, type Conferencia, type LinhaConferida } from './motor.ts';

/** Nomes das linhas, texto do resultado e o relatório em texto simples. */

export function nomeDaLinha(key: PenKey, lang: Lang): string {
  const partes = key.split('.');
  if (partes[0] === 'det') return `${texto(lang, 'row.det')} · ${texto(lang, key as ChaveConferir)}`;
  if (['dim', 'hatch', 'axis', 'projection', 'hidden', 'cutMark', 'mep'].includes(partes[0]!)) return texto(lang, `row.${key}` as ChaveConferir);
  const elemento = categoryLabel(partes[0] as GraphicsCategory, lang);
  const coluna = partes[1] === 'layer' ? `fn.${partes[2]}` : `col.${partes[1]}`;
  return `${elemento} · ${texto(lang, coluna as ChaveConferir)}`;
}

export const mm = (v: number, lang: Lang): string => fmtNum(v, 2, lang);
export const lista = (v: readonly number[], lang: Lang): string => (v.length ? v.map((x) => mm(x, lang)).join(' / ') : '·');

export function resultadoDaLinha(l: LinhaConferida, lang: Lang): string {
  if (l.situacao === 'igual') return texto(lang, 'same');
  if (l.situacao === 'ausente') return texto(lang, 'absent');
  if (l.situacao === 'excecao') return texto(lang, 'exception');
  if (l.situacao === 'diferente') return texto(lang, 'different');
  const alvo = l.celulas.find((c) => c.situacao === 'arredondado')!.esperado * 100;
  const abaixo = [...DXF_LINE_WEIGHTS].reverse().find((w) => w < alvo) ?? DXF_LINE_WEIGHTS[0]!;
  const acima = DXF_LINE_WEIGHTS.find((w) => w > alvo) ?? abaixo;
  return texto(lang, 'rounded', { a: mm(abaixo / 100, lang), b: mm(acima / 100, lang) });
}

export function relatorioEmTexto(c: Conferencia, lang: Lang): string {
  const cab = [texto(lang, 'line'), texto(lang, 'defined'), ...c.escalas.map((e) => `PDF 1:${e}`), ...c.escalas.map((e) => `DXF 1:${e}`), texto(lang, 'result')];
  const linhas = [...c.linhas]
    .sort((a, b) => Number(a.situacao === 'ausente' && !temAfinada(a)) - Number(b.situacao === 'ausente' && !temAfinada(b)))
    .flatMap((l) => {
      const nome = nomeDaLinha(l.key, lang);
      const normal = [nome, mm(l.definido, lang), ...l.celulas.map((x) => lista(x.pdf, lang)), ...l.celulas.map((x) => lista(x.dxf, lang)), resultadoDaLinha(l, lang)].join('\t');
      if (!temAfinada(l)) return [normal];
      const fina = [nome, mm(l.definido, lang), ...l.celulas.map((x) => lista(x.afinadas.pdf, lang)), ...l.celulas.map((x) => lista(x.afinadas.dxf, lang)), texto(lang, 'fitted')].join('\t');
      return l.situacao === 'ausente' ? [fina] : [normal, fina];
    });
  const semNome = c.semNome > 0 ? [texto(lang, 'unnamed', { n: c.semNome })] : [];
  return [`${texto(lang, 'sheet')}: ${c.prancha}`, texto(lang, 'heading'), cab.join('\t'), ...linhas, ...semNome, ''].join('\n');
}
