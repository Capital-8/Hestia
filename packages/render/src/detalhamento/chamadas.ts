import { footingShapeDims, footingTypeMap, formatarChamadaBarra, isFooting, type ArmaduraBarra, type DadosChamadaBarra, type Id, type PosicaoBarra, type Project } from '@hestia/model';
import type { PapelTraco } from './estilo.ts';
import type { Lang } from '../i18n.ts';

/**
 * Chamada de barra `qtd N pos ø bitola c/esp C=cm` montada pelo formatador único da tabela de ferros, no idioma do
 * desenho (o símbolo decimal acompanha o idioma, igual ao da tabela). `quantidade` troca a do grupo (estribos de uma zona).
 */
export function chamadaDaPosicao(posicao: PosicaoBarra, lang: Lang, quantidade: number = posicao.quantidade, espacamentoCm: number | null | undefined = posicao.espacamentoCm): string {
  const d: DadosChamadaBarra & { lang?: Lang } = {
    quantidade,
    posicao: posicao.numero,
    bitolaMm: posicao.bitolaMm,
    comprimentoM: posicao.comprimentoUnitarioM,
    ...(posicao.faixaCm ? { faixaCm: posicao.faixaCm } : {}),
    lang,
    ...(posicao.variaveis ? { variavel: true } : {}),
    ...(espacamentoCm !== undefined && espacamentoCm !== null ? { espacamentoCm } : {}),
  };
  return formatarChamadaBarra(d);
}

/**
 * Papel de traço (cor de família) de uma posição: a MESMA cor na tabela de ferros, no detalhe de dobramento e nas
 * plantas. Malha da face superior é negativa; nas vigas, quem sabe se a posição é negativa passa `negativa`.
 */
export function papelDaPosicao(posicao: PosicaoBarra, barra?: ArmaduraBarra, negativa = false): PapelTraco {
  if (posicao.papel === 'arranque') return 'barra-arranque';
  if (posicao.papel === 'estribo' || posicao.papel === 'estriboVertical') return 'estribo-corte';
  if (negativa || (posicao.papel === 'malha' && barra?.face === 'superior')) return 'barra-negativa';
  return 'barra';
}

/** Cor de uma posição de malha, a mesma na tabela, no dobramento, nas plantas e nos cortes: negativa só quando ela fica toda em cima. */
export function corDaMalha(g: { posicao: PosicaoBarra; representante?: ArmaduraBarra; barras: readonly { barra: ArmaduraBarra }[] }): 'barra' | 'barra-negativa' {
  // A cor é a da face das barras desenhadas: a mesma posição pode estar embaixo numa planta e em cima na outra.
  const desenhada = g.barras.find((b) => b.barra.face !== 'superior') ?? g.barras[0];
  return papelDaPosicao(g.posicao, desenhada?.barra ?? g.representante) === 'barra-negativa' ? 'barra-negativa' : 'barra';
}

/** As barras da posição têm mais de um passo (zonas)? Então a chamada geral não escreve "c/", que valeria só para uma zona. */
export function temVariosPassos(barras: readonly ArmaduraBarra[]): boolean {
  if (barras.length < 4) return false;
  const c = barras.map((b) => [0, 1, 2].map((k) => b.pontos.reduce((s, q) => s + q[k]!, 0) / Math.max(1, b.pontos.length)));
  const vao = [0, 1, 2].map((k) => Math.max(...c.map((q) => q[k]!)) - Math.min(...c.map((q) => q[k]!)));
  const eixo = vao.indexOf(Math.max(...vao));
  const s = c.map((q) => q[eixo]!).sort((a, b) => a - b);
  const passos = new Map<number, number>();
  for (let i = 1; i < s.length; i++) {
    const cm = Math.round((s[i]! - s[i - 1]!) * 100);
    if (cm > 0) passos.set(cm, (passos.get(cm) ?? 0) + 1);
  }
  // Um intervalo isolado (salto sobre um apoio) não é uma zona; passos diferentes em mais de 1 cm, repetidos, são.
  const repetidos = [...passos].filter(([, n]) => n >= 2).map(([cm]) => cm);
  return repetidos.length > 1 && Math.max(...repetidos) - Math.min(...repetidos) > 1;
}

/** Bloco sobre estacas: nele a malha é o tirante (cor própria) e a gaiola das estacas vai em quadro separado. */
export function ehBloco(project: Project, id: Id): boolean {
  const e = project.elements[id];
  if (!e || !isFooting(e)) return false;
  const tipo = footingTypeMap(project)[e.typeId];
  return !!tipo && footingShapeDims(tipo).shape === 'blocoEstaca';
}
