import type { Command } from './commands.ts';
import { applyCommand } from './commands.ts';
import { chaveDePeca, chaveDePecaDaFamilia } from './categoriasDePeca.ts';
import { disciplinaExiste } from './disciplineProfile.ts';
import type { Lang } from './i18n.ts';
import type { FiltroSistemasVista } from './mep029Tipos.ts';
import type { PlanView } from './planView.ts';
import { planViewForDiscipline } from './planViewCommands.ts';
import { planViewsOf } from './planView.ts';
import type { Id, Project } from './types.ts';

/*
 * PREVENTIVO DE INCÊNDIO COMO CONFIGURAÇÃO (0.2.9). O preventivo é uma disciplina COMUM do projeto (`Project.disciplines`), criada
 * pelo modelo de projeto ou pela ação "Adicionar disciplina Preventivo", e as peças de incêndio (extintor, hidrante, chuveiro,
 * detector, alarme, emergência, placas) vão para ela pelo remapeamento `Project.categoryDiscipline['peca:<categoria>']`
 * (`categoriasDePeca.ts`). O usuário renomeia, muda a cor ou apaga a disciplina no gerenciador como qualquer outra; apagar devolve as
 * peças à disciplina de origem. A tubulação de incêndio continua na hidráulica e é destacada pelo filtro de sistemas da planta.
 * Nada aqui é regra de código: `PRESET_PREVENTIVO` é um dado de configuração, e a planta da disciplina sai do mesmo caminho de
 * qualquer outra (`plantaDisciplina.ts`).
 * Projetos antigos (sem a disciplina) abrem iguais: o caminho antigo (planta "<Pavimento> - Incêndio" hidrossanitária com filtro) continua
 * valendo para eles, e a planta antiga que já existe é reaberta, nunca duplicada.
 */

/** Filtro da planta de incêndio: oculta os domínios hidráulicos que não são de incêndio, deixa `incendio` normal e põe a rede elétrica em meio-tom. */
const FILTRO_DO_PREVENTIVO: FiltroSistemasVista = {
  'dominio:agua_fria': { oculto: true },
  'dominio:agua_quente': { oculto: true },
  'dominio:esgoto': { oculto: true },
  'dominio:ventilacao': { oculto: true },
  'dominio:pluvial': { oculto: true },
  'dominio:gas': { oculto: true },
  'dominio:incendio': { tom: 'normal' },
  'dominio:eletroduto': { tom: 'halftone' },
  'dominio:eletrica_forca': { tom: 'halftone' },
};

/** Dados da disciplina Preventivo de incêndio: id estável, nome em cada idioma, cor, categorias de peça que ela recebe e filtro da planta. */
export const PRESET_PREVENTIVO = {
  id: 'preventivo',
  nomes: {
    pt: 'Preventivo de incêndio',
    en: 'Fire protection',
    es: 'Protección contra incendios',
    de: 'Brandschutz',
    fr: 'Protection incendie',
    it: 'Antincendio',
    pl: 'Ochrona przeciwpożarowa',
  } satisfies Record<Lang, string>,
  cor: '#d6402b',
  /** Ids das categorias de peça (`categoriasDePeca.ts`) que vão para a disciplina. */
  categoriasDePeca: ['extintor', 'hidrante', 'chuveiro', 'detector', 'alarme', 'emergencia', 'placas', 'abrigoGas', 'ventilacaoPermanente', 'suporteExtintor'],
  filtro: FILTRO_DO_PREVENTIVO,
} as const;

export const FILTRO_PLANTA_INCENDIO: Readonly<FiltroSistemasVista> = PRESET_PREVENTIVO.filtro;

/**
 * Comandos que configuram a disciplina Preventivo no projeto: cria a disciplina (se não existe) e manda para ela as categorias de peça
 * que ainda não têm remapeamento. Idempotente: com tudo já configurado devolve lista vazia. Os comandos entram na mesma transação.
 */
export function comandosDoPresetPreventivo(p: Pick<Project, 'disciplines' | 'categoryDiscipline'>, lang: Lang = 'pt'): Command[] {
  const out: Command[] = [];
  if (!disciplinaExiste(p, PRESET_PREVENTIVO.id)) {
    out.push({ type: 'addProjectDiscipline', discipline: { id: PRESET_PREVENTIVO.id, name: PRESET_PREVENTIVO.nomes[lang], color: PRESET_PREVENTIVO.cor } });
  }
  for (const id of PRESET_PREVENTIVO.categoriasDePeca) {
    const chave = chaveDePeca(id);
    if (p.categoryDiscipline?.[chave] === undefined) out.push({ type: 'setCategoryDiscipline', category: chave, discipline: PRESET_PREVENTIVO.id });
  }
  return out;
}

/** Aplica `comandosDoPresetPreventivo` direto num projeto (rascunho ou projeto de teste). Devolve quantos comandos aplicou. */
export function aplicarPresetPreventivo(p: Project, lang: Lang = 'pt'): number {
  const comandos = comandosDoPresetPreventivo(p, lang);
  for (const c of comandos) applyCommand(p, c, lang);
  return comandos.length;
}

/**
 * Comandos de configuração que uma peça de incêndio (extintor, hidrante, placa...) pede ao ser colocada: a disciplina Preventivo e o
 * remapeamento das categorias, para a peça NUNCA cair em Hidrossanitário (a disciplina de origem da família). Vazio quando a família não
 * é peça de incêndio, quando o projeto já está configurado ou quando o nível usa a planta de incêndio do caminho antigo (hidrossanitária:
 * lá a peça é editável como sempre). Idempotente e pura.
 */
export function comandosPresetParaPeca(
  p: Pick<Project, 'disciplines' | 'categoryDiscipline' | 'levels' | 'planViews'>,
  familiaId: string,
  nivelId: Id,
  lang: Lang = 'pt',
): Command[] {
  const chave = chaveDePecaDaFamilia(familiaId);
  if (chave === undefined || !PRESET_PREVENTIVO.categoriasDePeca.some((c) => chaveDePeca(c) === chave)) return [];
  const antiga = acharPlantaIncendio(p, nivelId);
  if (antiga !== undefined && antiga.discipline !== PRESET_PREVENTIVO.id) return [];
  return comandosDoPresetPreventivo(p, lang);
}

/** A disciplina Preventivo existe no projeto (criada pelo modelo ou pela ação)? */
export const temDisciplinaPreventivo = (p: Pick<Project, 'disciplines'>): boolean => disciplinaExiste(p, PRESET_PREVENTIVO.id);

/** Nome da planta de incêndio (caminho antigo) de um pavimento. */
export const nomePlantaIncendio = (nomeDoNivel: string): string => `${nomeDoNivel} - Incêndio`;

/**
 * Planta de incêndio já existente no nível, ou `undefined`: a do caminho antigo (pelo nome e pela disciplina hidrossanitária) ou a da
 * disciplina Preventivo configurada (a primeira do nível, qualquer que seja o nome que o usuário deu).
 */
export function acharPlantaIncendio(p: Pick<Project, 'levels' | 'planViews'>, nivelId: Id): PlanView | undefined {
  const nivel = p.levels.find((l) => l.id === nivelId);
  if (!nivel) return undefined;
  const nome = nomePlantaIncendio(nivel.name);
  const antiga = planViewsOf(p).find((v) => v.levelId === nivelId && v.discipline === 'hidrossanitario' && v.name === nome);
  return antiga ?? planViewsOf(p).find((v) => v.levelId === nivelId && v.discipline === PRESET_PREVENTIVO.id);
}

/** O que o preset faz: reabre a planta que existe ou cria uma nova com o filtro. */
export interface PlanoPresetIncendio {
  plantaId: Id;
  criada: boolean;
  nome: string;
  /** Vazio quando a planta já existe (idempotente). */
  comandos: Command[];
}

/** Planejamento puro do caminho antigo: não altera o projeto e não lança (nível inexistente devolve `null`). */
export function planejarPresetIncendio(p: Pick<Project, 'levels' | 'planViews'>, nivelId: Id, novoId?: Id): PlanoPresetIncendio | null {
  const nivel = p.levels.find((l) => l.id === nivelId);
  if (!nivel) return null;
  const existente = acharPlantaIncendio(p, nivelId);
  if (existente) return { plantaId: existente.id, criada: false, nome: existente.name, comandos: [] };
  const base = planViewForDiscipline(p, nivelId, 'hidrossanitario', { name: nomePlantaIncendio(nivel.name), ...(novoId !== undefined ? { id: novoId } : {}) });
  const plan: PlanView = { ...base, sistemas: structuredClone(FILTRO_PLANTA_INCENDIO) as FiltroSistemasVista };
  return { plantaId: plan.id, criada: true, nome: plan.name, comandos: [{ type: 'addPlanView', plan }] };
}

/**
 * Aplica o caminho antigo DIRETO num projeto (um rascunho ou um projeto de teste): cria ou localiza a planta e grava o filtro.
 * Idempotente. No app a aplicação passa por `plantaDisciplina.ts` e por uma transação do histórico.
 */
export function aplicarPresetIncendio(p: Project, nivelId: Id, novoId?: Id): { plantaId: Id; criada: boolean } | null {
  const plano = planejarPresetIncendio(p, nivelId, novoId);
  if (!plano) return null;
  for (const c of plano.comandos) applyCommand(p, c);
  return { plantaId: plano.plantaId, criada: plano.criada };
}
