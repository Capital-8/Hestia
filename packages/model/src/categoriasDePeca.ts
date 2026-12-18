/*
 * CATEGORIAS DE PEÇA (0.2.9, disciplinas por configuração). A disciplina de um componente vem da família dele
 * (`Familia.disciplina`); uma "categoria de peça" agrupa famílias da biblioteca por TIPO de peça (extintor, hidrante,
 * detector...) para que o projeto possa mandar o grupo inteiro para outra disciplina SEM mexer nas famílias e sem campo
 * novo no arquivo: o remapeamento vive em `Project.categoryDiscipline` sob a chave `peca:<categoria>`, ao lado das chaves
 * das categorias gráficas. Ausente = a disciplina da própria família (projetos antigos abrem iguais).
 * Esta tabela é só dado: nenhuma regra aqui conhece uma disciplina; quem decide é a configuração do projeto.
 */

import { familiaDaBiblioteca } from './familia/biblioteca/index.ts';
import { DEFAULT_DISCIPLINE, isBuiltinDiscipline } from './planView.ts';

/** Chave de uma categoria de peça em `Project.categoryDiscipline` (sempre com o prefixo `peca:`). */
export type ChaveDePeca = `peca:${string}`;

export const PREFIXO_CHAVE_DE_PECA = 'peca:';

export interface CategoriaDePeca {
  /** Id curto e estável (parte da chave gravada no projeto). */
  id: string;
  /** Nome em português, para listas e para quem monta a configuração. */
  nome: string;
  /** Ids das famílias da biblioteca que pertencem à categoria. */
  familias: readonly string[];
}

/**
 * Categorias de peça da biblioteca. As de incêndio agrupam as peças de proteção contra incêndio (a tubulação de incêndio NÃO entra:
 * continua na hidráulica). `gas` agrupa a rede de gás, para quem quiser uma disciplina própria de Gás. Nenhuma remapeia sozinha:
 * só a configuração do projeto manda uma categoria para outra disciplina.
 */
export const CATEGORIAS_DE_PECA: readonly CategoriaDePeca[] = [
  { id: 'extintor', nome: 'Extintores', familias: ['fam_inc_extintor_pqs', 'fam_inc_extintor_co2', 'fam_inc_extintor_agua'] },
  { id: 'hidrante', nome: 'Hidrantes e mangotinhos', familias: ['fam_inc_hidrante_abrigo', 'fam_inc_hidrante_mangotinho', 'fam_inc_hidrante_recalque'] },
  { id: 'chuveiro', nome: 'Chuveiros automáticos', familias: ['fam_inc_sprinkler_pendente'] },
  { id: 'detector', nome: 'Detectores', familias: ['fam_inc_detector_fumaca', 'fam_inc_detector_temperatura'] },
  { id: 'alarme', nome: 'Alarme', familias: ['fam_inc_acionador_manual', 'fam_inc_avisador_sonoro', 'fam_inc_central_alarme'] },
  { id: 'emergencia', nome: 'Iluminação de emergência', familias: ['fam_inc_bloco_emergencia'] },
  { id: 'placas', nome: 'Placas de sinalização', familias: ['fam_inc_placa_saida', 'fam_inc_placa_extintor', 'fam_inc_placa_hidrante', 'fam_inc_placa_alarme', 'fam_inc_placa_seta', 'fam_inc_voce_aqui', 'fam_inc_ponto_encontro'] },
  { id: 'abrigoGas', nome: 'Abrigo de gás', familias: ['fam_inc_abrigo_gas'] },  { id: 'ventilacaoPermanente', nome: 'Ventilação permanente', familias: ['fam_inc_ventilacao_permanente'] },  { id: 'suporteExtintor', nome: 'Suportes de extintor', familias: ['fam_inc_suporte_extintor'] },  { id: 'gas', nome: 'Rede de gás', familias: ['fam_tubo_gas', 'fam_gas_joelho90', 'fam_gas_joelho45', 'fam_gas_te', 'fam_gas_luva', 'fam_gas_uniao', 'fam_gas_reducao', 'fam_gas_registro', 'fam_gas_ponto', 'fam_prumada_gas'] },
];

export const chaveDePeca = (idCategoria: string): ChaveDePeca => `${PREFIXO_CHAVE_DE_PECA}${idCategoria}`;

/** A chave é de uma categoria de peça CONHECIDA? (predicado; aceita valor desconhecido) */
export const ehChaveDePeca = (x: unknown): x is ChaveDePeca =>
  typeof x === 'string' && x.startsWith(PREFIXO_CHAVE_DE_PECA) && CATEGORIAS_DE_PECA.some((c) => chaveDePeca(c.id) === x);

const POR_FAMILIA: ReadonlyMap<string, ChaveDePeca> = new Map(CATEGORIAS_DE_PECA.flatMap((c) => c.familias.map((f): [string, ChaveDePeca] => [f, chaveDePeca(c.id)])));

/** Chave da categoria de peça da família, ou `undefined` quando a família não está em nenhuma. */
export const chaveDePecaDaFamilia = (familyId: string): ChaveDePeca | undefined => POR_FAMILIA.get(familyId);

/**
 * Disciplina PADRÃO de uma categoria de peça (sem remapeamento): a disciplina base da primeira família dela na biblioteca,
 * ou Arquitetura. É o que o configurador mostra como "padrão" e para onde a categoria volta ao tirar o remapeamento.
 */
export function disciplinaPadraoDaPeca(chave: ChaveDePeca): string {
  const categoria = CATEGORIAS_DE_PECA.find((c) => chaveDePeca(c.id) === chave);
  for (const id of categoria?.familias ?? []) {
    const d = familiaDaBiblioteca(id)?.disciplina;
    if (isBuiltinDiscipline(d)) return d;
  }
  return DEFAULT_DISCIPLINE;
}
