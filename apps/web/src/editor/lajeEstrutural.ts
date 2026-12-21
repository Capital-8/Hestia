import { ARMADURA_PADROES, newId, type Id, type ProjectStore, type SlabType } from '@hestia/model';
import { t, type Lang } from './i18n.ts';

/** Espessura da laje estrutural padrão (m), a mesma da laje maciça 12 da biblioteca. */
const ESPESSURA_PADRAO_M = 0.12;

/**
 * Tipo de laje criado no primeiro uso do botão "Laje estrutural" da aba Estrutura: camada de concreto de 12 cm,
 * marcado como estrutural e com a malha inferior X (um dos modelos prontos do editor de tipo). Nenhum tipo existente
 * do projeto é alterado.
 */
export function criarTipoLajeEstruturalPadrao(lang: Lang): SlabType {
  return {
    id: newId('ls'),
    name: t(lang, 'str_slab_estrutural_name'),
    code: 'LJ-E',
    description: t(lang, 'str_slab_estrutural_desc'),
    layers: [{ function: 'structure', materialId: 'mat_concreto', thickness: ESPESSURA_PADRAO_M, wraps: false }],
    cost: 190,
    estrutural: true,
    armadura: [{
      papel: 'malha',
      direcao: 'x',
      face: 'inferior',
      bitolaMm: 8,
      espacamentoCm: 15,
      recobrimentoMm: ARMADURA_PADROES.recobrimentoMm,
      material: ARMADURA_PADROES.material,
    }],
  };
}

/** Lista de tipos de laje com os estruturais primeiro, preservando a ordem relativa dentro de cada grupo. */
export function tiposDeLajeEstruturaisPrimeiro(tipos: readonly SlabType[]): SlabType[] {
  return [
    ...tipos.filter((tipo) => tipo.estrutural === true),
    ...tipos.filter((tipo) => tipo.estrutural !== true),
  ];
}

/** Último tipo de laje estrutural escolhido nesta sessão (validado contra o projeto aberto antes de cada uso). */
let ultimoTipoEstrutural: Id | null = null;

/** Guarda o tipo estrutural escolhido pelo usuário para o próximo clique no botão "Laje estrutural". */
export function registrarTipoLajeEstruturalEscolhido(typeId: Id | null): void {
  if (typeId) ultimoTipoEstrutural = typeId;
}

export interface TipoLajeEstruturalEscolhido {
  typeId: Id;
  criado: boolean;
}

/**
 * Confere o tipo que o botão "Laje estrutural" deve usar: o tipo atual das opções se for estrutural, senão o último
 * estrutural escolhido, senão o primeiro estrutural do projeto. Sem nenhum estrutural, cria o tipo padrão uma única
 * vez (com passo de desfazer) e o seleciona; os projetos abertos não são migrados nem alterados por antecipação.
 */
export function escolherTipoLajeEstrutural(
  store: ProjectStore,
  lang: Lang,
  atualId: Id | undefined,
): TipoLajeEstruturalEscolhido {
  const p = store.project;
  const atual = atualId ? p.slabTypes[atualId] : undefined;
  if (atual?.estrutural === true) {
    ultimoTipoEstrutural = atual.id;
    return { typeId: atual.id, criado: false };
  }
  const lembrado = ultimoTipoEstrutural ? p.slabTypes[ultimoTipoEstrutural] : undefined;
  if (lembrado?.estrutural === true) return { typeId: lembrado.id, criado: false };
  const existente = Object.values(p.slabTypes).find((tipo) => tipo.estrutural === true);
  if (existente) {
    ultimoTipoEstrutural = existente.id;
    return { typeId: existente.id, criado: false };
  }
  const tipo = criarTipoLajeEstruturalPadrao(lang);
  store.exec({ type: 'upsertSlabType', slabType: tipo }, 'str_undo_create_slab_estrutural', lang);
  ultimoTipoEstrutural = tipo.id;
  return { typeId: tipo.id, criado: true };
}
