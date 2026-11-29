import { itensDaFamiliaFerragem, resumoFerragem, type Catalogo, type FamiliaFerragem, type FerragemCatalogo } from '@hestia/model';

/*
 * Apoio puro da grade de ferragens por imagem (E10): itens da família no catálogo, rótulo e título do botão.
 * As miniaturas SVG são geradas por código em `miniaturaFerragem` (model) — nada aqui desenha.
 */

/**
 * Itens da família na ordem do catálogo para a grade de escolha. O `valor` já escolhido que não está mais no
 * catálogo (item removido ou catálogo editado) entra no fim da lista, para a seleção nunca sumir da tela.
 */
export function itensDaGrade(c: Catalogo, familia: FamiliaFerragem, valor?: string): FerragemCatalogo[] {
  const itens = [...itensDaFamiliaFerragem(c, familia)];
  if (valor !== undefined && valor !== '' && !itens.some((it) => it.id === valor)) {
    itens.push({ id: valor, nome: valor, unidade: 'un' });
  }
  return itens;
}

/** Uma linha de medidas para o `title` do botão (`160 mm · seção 10 mm · …`); `null` sem medidas. */
export const resumoDaGrade = (item: FerragemCatalogo): string | null => resumoFerragem(item);

/** Título do botão da grade: nome do item + linha de medidas (só dados do catálogo; a tela acrescenta os avisos traduzidos). */
export function tituloDoBotao(item: FerragemCatalogo): string {
  const resumo = resumoDaGrade(item);
  return resumo === null ? item.nome : `${item.nome} — ${resumo}`;
}
