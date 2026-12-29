import type { Discipline } from '../planView.ts';
import type { CategoriaFamilia, Familia } from './tipos.ts';
import type { ClasseIfc } from './tiposRepresentacao.ts';

/*
 * Categorias da família (ADR 0061, CONTRATO §6): rótulo em pt-BR, disciplina padrão e classe IFC padrão.
 * É só tabela. `Familia.ifc`, quando existe, sobrescreve a classe IFC; a disciplina do componente segue `Familia.disciplina`.
 */

export const ROTULO_CATEGORIA: Record<CategoriaFamilia, string> = {
  marcenaria: 'Marcenaria',
  mobiliario: 'Mobiliário',
  decoracao: 'Decoração',
  iluminacao: 'Iluminação',
  loucas: 'Louças e metais',
  equipamento: 'Equipamentos',
  generico: 'Genéricos',
  tubulacao: 'Tubulação',
  conexao_tubo: 'Conexões de tubo',
  terminal_hidraulico: 'Terminais hidráulicos',
  reservatorio: 'Reservatórios',
  eletroduto: 'Eletrodutos e eletrocalhas',
  dispositivo_eletrico: 'Dispositivos elétricos',
  luminaria: 'Luminárias',
  duto: 'Dutos',
  terminal_ar: 'Terminais de ar',
  perfil_estrutural: 'Perfis estruturais',
  chapa_estrutural: 'Chapas estruturais',
};

/** Disciplina padrão de cada categoria. Marcenaria, mobiliário, equipamento e genérico ficam em `arquitetura`, como os arquivos antigos. */
export const DISCIPLINA_DA_CATEGORIA: Record<CategoriaFamilia, Discipline> = {
  marcenaria: 'arquitetura',
  mobiliario: 'arquitetura',
  decoracao: 'arquitetura',
  iluminacao: 'arquitetura',
  equipamento: 'arquitetura',
  generico: 'arquitetura',
  loucas: 'hidrossanitario',
  terminal_hidraulico: 'hidrossanitario',
  tubulacao: 'hidrossanitario',
  conexao_tubo: 'hidrossanitario',
  reservatorio: 'hidrossanitario',
  eletroduto: 'eletrico',
  dispositivo_eletrico: 'eletrico',
  luminaria: 'eletrico',
  duto: 'hvac',
  terminal_ar: 'hvac',
  perfil_estrutural: 'estrutura',
  chapa_estrutural: 'estrutura',
};

/** Classe IFC padrão (CONTRATO §6). `dispositivo_eletrico` vale tomada (`IFCOUTLET`); o interruptor sai por `Familia.ifc`. */
export const CLASSE_IFC_DA_CATEGORIA: Record<CategoriaFamilia, ClasseIfc> = {
  marcenaria: 'IFCFURNITURE',
  mobiliario: 'IFCFURNITURE',
  decoracao: 'IFCFURNITURE',
  iluminacao: 'IFCLIGHTFIXTURE',
  generico: 'IFCFURNITURE',
  loucas: 'IFCSANITARYTERMINAL',
  terminal_hidraulico: 'IFCSANITARYTERMINAL',
  equipamento: 'IFCBUILDINGELEMENTPROXY',
  tubulacao: 'IFCPIPESEGMENT',
  conexao_tubo: 'IFCPIPEFITTING',
  reservatorio: 'IFCTANK',
  eletroduto: 'IFCCABLECARRIERSEGMENT',
  dispositivo_eletrico: 'IFCOUTLET',
  luminaria: 'IFCLIGHTFIXTURE',
  duto: 'IFCDUCTSEGMENT',
  terminal_ar: 'IFCAIRTERMINAL',
  perfil_estrutural: 'IFCMEMBER',
  chapa_estrutural: 'IFCPLATE',
};

/** Categorias de MOBILIÁRIO (móvel): usam materiais e formas curvas de móvel, não de instalações. */
export const CATEGORIAS_DE_MOVEL: readonly CategoriaFamilia[] = ['marcenaria', 'mobiliario'];

/**
 * Categorias de peça que a prancha de Arquitetura mostra pela CATEGORIA da família, mesmo quando a disciplina é de
 * instalações: louças, aparelhos de banho/cozinha/serviço e metais aparentes estão todos em `loucas`. A disciplina das
 * famílias não muda (a hidráulica continua mostrando as mesmas peças); a regra vale por família, não por peça.
 */
export const CATEGORIAS_DE_PECA_DE_ARQUITETURA: readonly CategoriaFamilia[] = ['loucas'];

/** Regra única: a categoria da peça faz parte da arquitetura (louça, aparelho e metal aparente)? */
export function ehCategoriaDeArquitetura(categoria: CategoriaFamilia | undefined): boolean {
  return categoria !== undefined && CATEGORIAS_DE_PECA_DE_ARQUITETURA.includes(categoria);
}

/**
 * A família tem símbolo 2D de planta (`vistas` com `planta` no plano XY)? Peças de arquitetura com símbolo saem na
 * pena de mobiliário mesmo quando a família é de instalações (louças); as sem símbolo seguem o tom da disciplina.
 */
export function familiaComSimboloDePlanta(familia: Pick<Familia, 'simbolos'> | undefined): boolean {
  return familia?.simbolos?.some((s) => s.vistas.includes('planta') && s.plano === 'xy') === true;
}

/** `true` para marcenaria/mobiliário: a família é um móvel. */
export function ehCategoriaDeMovel(categoria: CategoriaFamilia): boolean {
  return CATEGORIAS_DE_MOVEL.includes(categoria);
}

/** Categorias com caixaria de marcenaria (Caixa/Interior/Fachada): só `marcenaria` tem essas camadas. */
export function temCaixariaDeMarcenaria(categoria: CategoriaFamilia): boolean {
  return categoria === 'marcenaria';
}

/** Classe IFC de exportação: a sobrescrita `Familia.ifc.classe` ganha; senão, a da categoria. */
export function classeIfcDaFamilia(f: Familia): ClasseIfc {
  return f.ifc?.classe ?? CLASSE_IFC_DA_CATEGORIA[f.categoria];
}
