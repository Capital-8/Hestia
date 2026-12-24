import { posicoesComBarrasDoElemento, type ArmaduraBarra, type PosicaoBarra, type Project, type Slab } from '@hestia/model';
import type { Lang } from '../i18n.ts';
import { textoTrecho, type PerfilCor } from './estilo.ts';
import { desenharDetalheDobramento } from './formaDetalhe.ts';
import { formaDaPosicao } from './formaTrechos.ts';
import type { DesenhoDetalhe } from './tipos.ts';

interface Numero {
  posicao: PosicaoBarra;
  barra: ArmaduraBarra;
  quantidade: number;
  passos: Set<number | undefined>;
}

/**
 * Barras dobradas do pavimento: um desenho por FORMA (bitola, pernas e ângulos), com a lista das posições que a usam;
 * o que muda entre elas é só o trecho mais longo. Barra reta não entra: a chamada e a tabela já dizem tudo.
 */
export function formasDoPavimento(project: Project, slabs: readonly Slab[], lang: Lang, perfil: PerfilCor): DesenhoDetalhe[] {
  const numeros = new Map<number, Numero>();
  for (const slab of slabs) {
    for (const { posicao, barra } of posicoesComBarrasDoElemento(project, slab.id)) {
      if (!barra) continue;
      const n = numeros.get(posicao.numero) ?? { posicao, barra, quantidade: 0, passos: new Set<number | undefined>() };
      n.quantidade += posicao.quantidade;
      n.passos.add(posicao.espacamentoCm);
      numeros.set(posicao.numero, n);
    }
  }
  const formas = new Map<string, Numero[]>();
  for (const n of [...numeros.values()].sort((a, b) => a.posicao.numero - b.posicao.numero)) {
    const f = formaDaPosicao(n.barra, n.posicao.comprimentoUnitarioCm);
    if (!f || f.dobras.length === 0) continue;
    const maior = Math.max(...f.trechos.map((t) => t.cm));
    const chave = `${n.posicao.bitolaMm}|${f.trechos.map((t) => (t.cm === maior ? '*' : t.cm)).join('/')}|${f.dobras.map((d) => Math.round(d.anguloGraus)).join('/')}`;
    formas.set(chave, [...(formas.get(chave) ?? []), n]);
  }
  const out: DesenhoDetalhe[] = [];
  for (const grupo of formas.values()) {
    const completas = grupo.map((n) => ({ ...n.posicao, quantidade: n.quantidade }));
    const [primeiro] = grupo;
    const varios = primeiro!.passos.size > 1;
    const outras = grupo.slice(1).map((n, i) => {
      const trechos = formaDaPosicao(n.barra, n.posicao.comprimentoUnitarioCm)!.trechos;
      return { posicao: completas[i + 1]!, soma: `C = ${trechos.map((t) => textoTrecho(t.cm, lang)).join(' + ')} = ${n.posicao.comprimentoUnitarioCm} cm` };
    });
    const d = desenharDetalheDobramento(completas[0]!, primeiro!.barra, lang, perfil, false, varios, false, undefined, outras);
    if (d) out.push({ ...d, id: `nivel-forma-${completas[0]!.numero}` });
  }
  return out;
}
