/**
 * W56 — o que a biblioteca/catálogo DECLARA de mapas, por material, antes da exportação.
 *
 * A auditoria (`auditoriaMateriais.ts`) roda sobre o fio (`SceneMaterial`), que não carrega a classe do material nem a
 * textura declarada. Este módulo reconstrói o lado da origem a partir do `Material` do projeto/componente e do catálogo
 * online, com a MESMA leitura do mapeamento (`materialUnico.ts`): `basica:` e `proc:` são procedurais (cor) e
 * `catalogo:` é o item homônimo do catálogo. Nada aqui baixa ou gera bytes: é só declaração para a auditoria.
 *
 * `altura` existe na biblioteca quando o gerador procedural do 3D produz o `bumpMap` (`texturasMobiliario.ts`: todos os
 * `comp_*` exceto vidro); o contrato `render-scene/1.3` não tem slot de altura, então a auditoria mostra a perda.
 */
import type { TexturasCatalogo } from '@hestia/io';
import { categoriaDeMaterial, metalDoMaterial, type Material } from '@hestia/model';
import type { DeclaracaoDeMapas, EstadoDeMapa, SlotDeMapa } from './auditoriaMateriais.ts';

/** Prefixos das texturas (`apps/web/src/editor/texturas3d.ts` e `materialUnico.ts`). */
const PREFIXO_CATALOGO = 'catalogo:';
const PREFIXO_BASICA = 'basica:';
const PREFIXO_PROC = 'proc:';

export interface OpcoesDeclaracaoBiblioteca {
  /**
   * Ids com receita procedural de cor no 3D (`ACABAMENTOS_PROCEDURAIS`). Só esses acabamentos ganham mapa de cor e o
   * `bumpMap` que a auditoria lista como altura.
   */
  procedurais?: ReadonlySet<string>;
}

const mapasVazios = (): Record<SlotDeMapa, EstadoDeMapa> => ({
  cor: 'escalar',
  normal: 'ausente',
  rugosidade: 'escalar',
  ao: 'ausente',
  metal: 'ausente',
  altura: 'ausente',
});

function itemDoCatalogo(catalogo: TexturasCatalogo | null, id: string) {
  return catalogo?.itens.find((i) => i.id === id);
}

/**
 * Declaração de UM material da biblioteca. A cor é sempre um fator (`escalar`) quando não há textura; a rugosidade
 * também, porque o contrato sempre leva `gloss` (`1 − rugosidade`). Normal/AO/altura só existem com mapa.
 */
export function declararMapasDoMaterial(
  m: Material,
  catalogo: TexturasCatalogo | null,
  opcoes: OpcoesDeclaracaoBiblioteca = {},
): DeclaracaoDeMapas {
  const mapas = mapasVazios();
  const categoria = categoriaDeMaterial(m);
  if (metalDoMaterial(m) > 0) mapas.metal = 'escalar';

  const t = m.aparencia?.textura;
  let fonte: DeclaracaoDeMapas['fonte'] = 'escalar';
  let escalaUvM: number | null = null;

  if (t) {
    escalaUvM = Number.isFinite(t.escalaMetros) ? t.escalaMetros : null;
    if (t.imagemId.startsWith(PREFIXO_BASICA)) {
      // O webp empacotado é só cor; normal/rugosidade vêm do item homônimo do catálogo, quando ele já chegou.
      fonte = 'basica';
      mapas.cor = 'mapa';
      const item = itemDoCatalogo(catalogo, t.imagemId.slice(PREFIXO_BASICA.length));
      if (item?.mapas.normal) mapas.normal = 'mapa';
      if (item?.mapas.rugosidade) mapas.rugosidade = 'mapa';
    } else if (t.imagemId.startsWith(PREFIXO_CATALOGO)) {
      fonte = 'catalogo';
      // A referência existe mesmo sem o catálogo baixado; sem ele não dá para afirmar mais do que o mapa de cor.
      mapas.cor = 'mapa';
      const item = itemDoCatalogo(catalogo, t.imagemId.slice(PREFIXO_CATALOGO.length));
      if (item?.mapas.normal) mapas.normal = 'mapa';
      if (item?.mapas.rugosidade) mapas.rugosidade = 'mapa';
    } else if (t.imagemId.startsWith(PREFIXO_PROC)) {
      fonte = 'procedural';
      mapas.cor = 'mapa';
    } else {
      fonte = 'outra';
    }
  } else if (opcoes.procedurais?.has(m.id)) {
    fonte = 'procedural';
    mapas.cor = 'mapa';
    // `texturasMobiliario.ts` gera bump para todos os `comp_*` menos vidro.
    if (categoria !== 'vidro') mapas.altura = 'mapa';
  }

  return { materialId: m.id, nome: m.name, categoria, mapas, escalaUvM, fonte };
}

/** Declaração de todos os materiais, por id, em ordem determinística (id crescente). */
export function declararMapasDaBiblioteca(
  materiais: readonly Material[],
  catalogo: TexturasCatalogo | null,
  opcoes: OpcoesDeclaracaoBiblioteca = {},
): Map<string, DeclaracaoDeMapas> {
  const out = new Map<string, DeclaracaoDeMapas>();
  for (const m of [...materiais].sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))) {
    out.set(m.id, declararMapasDoMaterial(m, catalogo, opcoes));
  }
  return out;
}
