import { listarOpcoesQuadroDeCargas } from '@hestia/engine';
import { DEFAULT_DISCIPLINE, disciplinasDoProjeto, isDisciplineId, projectSheets, projectView3DPoints, type Discipline, type Id, type Level, type Project, type SheetViewSource } from '@hestia/model';
import { safeGet, safeSet } from '../../editor/storage.ts';
import { viewKey } from '../../editor/viewIdentity.ts';

/**
 * Organização do navegador de vistas (0.2.9): os três modos do seletor, a lista única de vistas do projeto (para busca,
 * contagem e filtro de prancha) e a preferência de modo lembrada por projeto. Funções puras; a árvore só as apresenta.
 */

/** Modos do seletor: por tipo de vista (o de sempre), por disciplina e por pavimento. */
export type ModoNavegador = 'tipo' | 'disciplina' | 'pavimento';

/** Tipo de uma vista na lista única (o "tipo" do seletor é a categoria de apresentação, não este campo). */
export type TipoVista = 'plano' | 'planta' | 'cobertura' | 'area' | 'corte' | 'elevacao' | '3d' | 'vista3d' | 'ponto3d' | 'unifilar';

/** Vista do projeto descrita por referência estável (a mesma chave de `viewIdentity`). */
export interface ItemVista {
  /** Chave da vista (`plan:<nível>`, `pv:<id>`, `section:<id>`, `3d:<id>`…). */
  id: string;
  /** Nome mostrado e usado pela busca. */
  nome: string;
  tipo: TipoVista;
  disciplina: Discipline;
  nivelId?: Id;
  /** A vista já está em alguma prancha do projeto (filtro "Só vistas fora de prancha"). */
  emPrancha: boolean;
  /** Origem na prancha (quando a vista pode ser arrastada/inserida nela). */
  alvo: AlvoVista;
}

export type AlvoVista =
  | { kind: 'plano'; levelId: Id }
  | { kind: 'planta'; planId: Id; levelId: Id }
  | { kind: 'cobertura'; levelId: Id }
  | { kind: 'area'; planId: Id; levelId: Id }
  | { kind: 'secao'; viewId: Id }
  | { kind: '3d' }
  | { kind: 'vista3d'; viewId: Id }
  | { kind: 'ponto3d'; pointId: Id }
  | { kind: 'unifilar'; quadroId: Id | null };

/** Disciplina da planta padrão de um nível: a declarada nele ou, ausente/inválida, Arquitetura (como `planOf`). */
export function disciplinaDoNivel(level: Pick<Level, 'discipline'>): Discipline {
  return isDisciplineId(level.discipline) ? level.discipline : DEFAULT_DISCIPLINE;
}

/** Disciplina gravada num dado (planta, vista 3D) normalizada; valor inválido cai em Arquitetura. */
function disciplinaGravada(d: unknown): Discipline {
  return isDisciplineId(d) ? d : DEFAULT_DISCIPLINE;
}

/** Fontes de vista de todas as pranchas do projeto, para saber o que já foi colocado numa prancha. */
function fontesEmPranchas(p: Project): SheetViewSource[] {
  return projectSheets(p).flatMap((s) => s.viewports.map((v) => v.view));
}

/** A vista (pela origem) já está em alguma prancha? Vista 3D salva não é origem de prancha e conta como fora. */
export function fonteEmPrancha(fontes: readonly SheetViewSource[], alvo: AlvoVista): boolean {
  switch (alvo.kind) {
    case 'plano':
      return fontes.some((f) => f.kind === 'plan' && f.levelId === alvo.levelId && !f.planId);
    case 'planta':
      return fontes.some((f) => f.kind === 'plan' && f.levelId === alvo.levelId && f.planId === alvo.planId);
    case 'cobertura':
      // A origem de prancha não distingue cobertura da planta de piso do mesmo nível.
      return fontes.some((f) => f.kind === 'plan' && f.levelId === alvo.levelId && !f.planId);
    case 'area':
      return fontes.some((f) => f.kind === 'areaPlan' && f.planId === alvo.planId);
    case 'secao':
      return fontes.some((f) => f.kind === 'section' && f.sectionId === alvo.viewId);
    case '3d':
      return fontes.some((f) => f.kind === '3d' && !f.pointId);
    case 'ponto3d':
      return fontes.some((f) => f.kind === '3d' && f.pointId === alvo.pointId);
    case 'vista3d':
      return false;
    case 'unifilar':
      return fontes.some((f) => f.kind === 'unifilar' && (f.quadroId ?? null) === alvo.quadroId);
  }
}

/**
 * Todas as vistas do projeto numa lista única, na ordem estável do navegador: por nível, plantas padrão, plantas de
 * disciplina, coberturas e áreas; depois cortes/elevações e as vistas 3D. A disciplina de cortes, elevações e do 3D
 * padrão sem disciplina é Arquitetura (a vista de trabalho padrão).
 */
export function vistasDoProjeto(p: Project): ItemVista[] {
  const fontes = fontesEmPranchas(p);
  const out: ItemVista[] = [];
  for (const level of p.levels) {
    const alvo: AlvoVista = { kind: 'plano', levelId: level.id };
    out.push({ id: viewKey({ kind: 'plan', levelId: level.id }), nome: level.name, tipo: 'plano', disciplina: disciplinaDoNivel(level), nivelId: level.id, emPrancha: fonteEmPrancha(fontes, alvo), alvo });
  }
  for (const plan of p.planViews ?? []) {
    const alvo: AlvoVista = { kind: 'planta', planId: plan.id, levelId: plan.levelId };
    out.push({ id: viewKey({ kind: 'plan', levelId: plan.levelId, planViewId: plan.id }), nome: plan.name, tipo: 'planta', disciplina: disciplinaGravada(plan.discipline), nivelId: plan.levelId, emPrancha: fonteEmPrancha(fontes, alvo), alvo });
  }
  for (const level of p.levels) {
    const alvo: AlvoVista = { kind: 'cobertura', levelId: level.id };
    out.push({ id: viewKey({ kind: 'plan', levelId: level.id, planKind: 'roof' }), nome: level.name, tipo: 'cobertura', disciplina: disciplinaDoNivel(level), nivelId: level.id, emPrancha: fonteEmPrancha(fontes, alvo), alvo });
  }
  for (const area of p.areaPlans ?? []) {
    const nivel = p.levels.find((l) => l.id === area.levelId);
    const alvo: AlvoVista = { kind: 'area', planId: area.id, levelId: area.levelId };
    out.push({ id: viewKey({ kind: 'plan', levelId: area.levelId, planKind: 'area', areaPlanId: area.id }), nome: area.name, tipo: 'area', disciplina: nivel ? disciplinaDoNivel(nivel) : DEFAULT_DISCIPLINE, nivelId: area.levelId, emPrancha: fonteEmPrancha(fontes, alvo), alvo });
  }
  for (const view of p.views) {
    const alvo: AlvoVista = { kind: 'secao', viewId: view.id };
    out.push({ id: viewKey({ kind: 'section', viewId: view.id }), nome: view.name, tipo: view.kind === 'elevation' ? 'elevacao' : 'corte', disciplina: DEFAULT_DISCIPLINE, emPrancha: fonteEmPrancha(fontes, alvo), alvo });
  }
  const disco3d = disciplinaGravada(p.view3d?.discipline);
  out.push({ id: viewKey({ kind: '3d' }), nome: '3D', tipo: '3d', disciplina: disco3d, emPrancha: fonteEmPrancha(fontes, { kind: '3d' }), alvo: { kind: '3d' } });
  for (const view of p.view3dViews ?? []) {
    out.push({ id: viewKey({ kind: '3d', viewId: view.id }), nome: view.name, tipo: 'vista3d', disciplina: disciplinaGravada(view.discipline), emPrancha: false, alvo: { kind: 'vista3d', viewId: view.id } });
  }
  for (const point of projectView3DPoints(p)) {
    const alvo: AlvoVista = { kind: 'ponto3d', pointId: point.id };
    out.push({ id: `v3d:${point.id}`, nome: point.name, tipo: 'ponto3d', disciplina: DEFAULT_DISCIPLINE, emPrancha: fonteEmPrancha(fontes, alvo), alvo });
  }
  for (const quadro of listarOpcoesQuadroDeCargas(p)) {
    const alvo: AlvoVista = { kind: 'unifilar', quadroId: quadro.quadroId };
    out.push({
      id: `unif:${quadro.quadroId ?? 'sem-quadro'}`,
      nome: quadro.nome,
      tipo: 'unifilar',
      disciplina: 'eletrico',
      emPrancha: fonteEmPrancha(fontes, alvo),
      alvo,
    });
  }
  return out;
}

/** Modo inicial: "Por disciplina" quando há vistas de mais de uma disciplina; senão "Por tipo de vista". */
export function modoInicial(p: Project): ModoNavegador {
  const disciplinas = new Set(vistasDoProjeto(p).map((v) => v.disciplina));
  return disciplinas.size > 1 ? 'disciplina' : 'tipo';
}

/** Disciplinas das vistas na ordem do projeto (as embutidas primeiro), seguidas de ids fora da lista, se houver. */
export function ordenarDisciplinas(p: Project, itens: readonly ItemVista[], lang: string): Discipline[] {
  const presentes = new Set(itens.map((v) => v.disciplina));
  const ordem = disciplinasDoProjeto(p).map((d) => d.id);
  const conhecidas = ordem.filter((d) => presentes.has(d));
  const extras = [...presentes].filter((d) => !ordem.includes(d)).sort((a, b) => a.localeCompare(b, lang));
  return [...conhecidas, ...extras];
}

/** Cor declarada da disciplina do projeto (as embutidas não têm cor e usam a marca da classe CSS). */
export function corDaDisciplina(p: Project, d: Discipline): string | undefined {
  return disciplinasDoProjeto(p).find((x) => x.id === d)?.color;
}

/** Marca de cor de uma vista (a disciplina; a cor só existe quando o projeto a declara). */
export function marcaDaDisciplina(p: Project, d: Discipline): { cor?: string; disciplina: string } {
  const cor = corDaDisciplina(p, d);
  return cor ? { cor, disciplina: d } : { disciplina: d };
}

/** Texto normalizado para a busca: sem acentos, minúsculo e sem espaços nas pontas. */
export function normalizarBusca(texto: string): string {
  return texto.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLocaleLowerCase().trim();
}

/** O nome casa com o termo digitado (vazio casa tudo). */
export function combinaBusca(nome: string, termo: string): boolean {
  const alvo = normalizarBusca(termo);
  return alvo === '' || normalizarBusca(nome).includes(alvo);
}

/** A vista passa pela busca e pelo filtro "Só vistas fora de prancha". */
export function itemVisivel(item: ItemVista, termo: string, soForaDePrancha: boolean): boolean {
  return (!soForaDePrancha || !item.emPrancha) && combinaBusca(item.nome, termo);
}

/** Rótulo de grupo com a contagem entre parênteses ("Cortes (3)"). */
export function rotuloComContagem(rotulo: string, n: number): string {
  return `${rotulo} (${n})`;
}

/** Preferência de modo por projeto (arquivo + nome do projeto), guardada no navegador. */
const PREF_MODO = 'hestia.navegador.vistas.v1';

export function chaveDaPreferencia(nomeDoProjeto: string, arquivo: string): string {
  return `${arquivo}::${nomeDoProjeto}`;
}

export function lerModoDeNavegacao(chave: string): ModoNavegador | null {
  const valor = safeGet(`${PREF_MODO}:${chave}`);
  return valor === 'tipo' || valor === 'disciplina' || valor === 'pavimento' ? valor : null;
}

export function gravarModoDeNavegacao(chave: string, modo: ModoNavegador): void {
  safeSet(`${PREF_MODO}:${chave}`, modo);
}
