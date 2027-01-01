import type { CorpoResolvido, PecaResolvida } from '@hestia/engine';
import { ehCategoriaDeMovel, type Familia } from '@hestia/model';

/*
 * Quais corpos entram na lista de peças. Nas famílias com `corposSubstituemPecas3d` o 3D mostra os corpos no lugar das
 * peças: os dois descrevem o mesmo móvel, e somar tudo conta cada parte duas vezes. Aqui só se escolhe o que vai para a
 * lista; medidas, agrupamento e custo continuam em `listaDePecas` e `listaProducao`.
 */

/** Corpo criado à mão no editor (`proximoIdCorpo`): não detalha peça nenhuma. */
const CRIADO_A_MAO = /^corpo_\d+$/;

/**
 * Corpos de MÓVEL que nenhuma peça representa, pelo id que o gerador ou a biblioteca grava (vale também para móvel já
 * salvo). Sem eles a lista perderia parte de verdade. Corpo novo sem peça num gerador entra aqui; o teste avisa se faltar.
 * Louça, metal e aparelho ficam fora desta tabela: vêm prontos da fábrica e as peças nominais já respondem por eles.
 */
const SEM_PECA: readonly RegExp[] = [
  // Sofá e poltrona: almofadas soltas e botões do capitonê.
  /^(assento1|assentoChaise|almofadaEncosto|costasAlmofada|almofada[ED]|botao[AB])$/,
  // Cama: colchão (o topo responde pelo colchão inteiro), roupa de cama, baú e botões da cabeceira.
  /^(colchao|lencol|lencolDobra|almofadaDeco|bauFrente|bauPuxador|botaoCab[ABC])$/,
  // Cadeira e banqueta: almofadas e o parafuso do X.
  /^(assentoEstofado|encostoEstofado|pivo[ED])$/,
  // Mesa com saia: tacos de canto, grampos (uma aba por grampo), calços do tampo de pedra/vidro, sapatas e borda engrossada.
  /^(tacoCanto\d|grampo\w+V|calco\d|sapataMesa\d|bordaEngrossada(Mad|Ped))$/,
  // Mesa de cavalete: a lista de corte do gerador só tem o tampo.
  /^(perfilado|(sapata|cabeca)Cav\d|poste[AIX]\d[ab]?|travessaA\d|travessaLong|cunha\d)$/,
  // Mesa de metal (X, trapézio, esqui e U): barras, sapatas, longarinas e chapas; a solda não é peça.
  /^([xteu](?!Solda)[A-Z]\w*|longarina[XTU][ft]|chapaFix[a-d])$/,
  // Mesa extensível: folha central (aberta ou guardada), tampos avulsos, corrediças e dobradiça.
  /^(tampo(FolhaCentral|Avulso[ED])(Chanfro|FacaTopo)?|folhaGuardada|corredica[ft]|dobradica)$/,
  // Mesa de pedestal: as peças são o tampo e a coluna.
  /^(peDisco|peCruz\d|peEstrela\d|peSabre|pratoApoio|chapaFixPed|(sapata|prato|chapa)Dup\d|travessaDup)$/,
  // Mesa de abas: as peças são o tampo central e as pernas (dobradiças e pinos já estão nas ferragens).
  /^(aba(Tras|Frente)|travessa(Longa|Curta)|saia(FE|FD|TE|TD|E|D)|asa(Frente|Tras))$/,
];

/** Tampo de borda chanfrada do gerador de mesa: nesse desenho a peça do tampo não existe e o corpo é o único tampo. */
const TAMPO_SEM_PECA = /^tampo(Ret|Red|Oval|Metade[ED]|Principal)(Corpo)?(Chanfro|FacaTopo)(Pedra|Vidro)?$/;

/**
 * Corpos que entram na lista junto com as peças. Sem `corposSubstituemPecas3d`, ou sem nenhuma peça resolvida, entram
 * todos (a lista é o que já era). Com peças, ficam o estofado (espuma e tecido) e os corpos que nenhuma peça representa.
 * As peças dos módulos aninhados contam como peças: os corpos de um conjunto detalham justamente elas.
 */
export function corposDaLista(
  familia: Pick<Familia, 'categoria' | 'corposSubstituemPecas3d'>,
  pecas: readonly PecaResolvida[],
  corpos: readonly CorpoResolvido[],
): readonly CorpoResolvido[] {
  const solidas = pecas.filter((p) => !p.vazio);
  if (familia.corposSubstituemPecas3d !== true || solidas.length === 0) return corpos;
  const movel = ehCategoriaDeMovel(familia.categoria);
  const temTampo = solidas.some((p) => p.papel === 'tampo');
  const semPeca = (id: string): boolean => SEM_PECA.some((padrao) => padrao.test(id)) || (!temTampo && TAMPO_SEM_PECA.test(id));
  return corpos.filter((c) => c.papel === 'estofado' || CRIADO_A_MAO.test(c.id) || (movel && semPeca(c.id)));
}
