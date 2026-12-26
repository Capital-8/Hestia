import { familiaDaBiblioteca, isComponent, isGeneric, type Id, type Project, type ProjectStore } from '@hestia/model';
import {
  aplicarFamiliasAosGenericos,
  chaveReconhecimento,
  type AlvoFamiliaGenericos,
  type GrupoReconhecimento,
} from '@hestia/io';
import { create } from 'zustand';

/** Aba/ordem da janela de conferência: "Em dúvida" primeiro; depois "Reconhecidos" e "Sem família". */
export type CategoriaConferencia = 'duvida' | 'reconhecidos' | 'semFamilia';
export const CATEGORIAS_CONFERENCIA: readonly CategoriaConferencia[] = ['duvida', 'reconhecidos', 'semFamilia'];

/** Escolha de uma linha: família/tipo ou manter o objeto genérico. */
export type AlvoConferencia = { familyId: string; typeId: string | null } | 'generico';

export interface LinhaConferencia {
  chave: string;
  texto: string;
  classe: string;
  quantidade: number;
  elementoIds: Id[];
  familyId: string | null;
  typeId: string | null;
  categoria: CategoriaConferencia;
  motivo: string;
  temGenericos: boolean;
  temComponentes: boolean;
}

export interface ResumoConferencia {
  reconhecidos: number;
  duvida: number;
  semFamilia: number;
  total: number;
}

export interface ConferenciaAgrupada {
  linhas: LinhaConferencia[];
  porCategoria: Record<CategoriaConferencia, LinhaConferencia[]>;
  resumo: ResumoConferencia;
}

interface Acumulado {
  chave: string;
  texto: string;
  classe: string;
  quantidade: number;
  elementoIds: Id[];
  familyId: string | null;
  typeId: string | null;
  motivo: string;
  temFamilia: boolean;
  todasCertas: boolean;
}

function familiaDoProjeto(project: Project, familyId: string) {
  return project.componentFamilies?.[familyId] ?? familiaDaBiblioteca(familyId);
}

function tipoPadraoDa(familia: { tipoPadrao?: string; tipos: readonly { id: string }[] } | undefined): string | null {
  return familia?.tipoPadrao ?? familia?.tipos[0]?.id ?? null;
}

/**
 * Agrupa o relatório de reconhecimento em UMA linha por texto+classe (mesmo que o relatório traga mais de uma
 * entrada), já separando por aba e somando os itens do resumo. Função pura; não altera o projeto.
 */
export function agruparConferencia(project: Project | undefined, grupos: readonly GrupoReconhecimento[] | undefined): ConferenciaAgrupada {
  const mapa = new Map<string, Acumulado & { idsVistos: Set<Id> }>();
  for (const g of grupos ?? []) {
    if (!g || g.quantidade <= 0) continue;
    const chave = g.chave || chaveReconhecimento(g.classe, g.texto);
    let acc = mapa.get(chave);
    if (!acc) {
      acc = {
        chave,
        texto: g.texto,
        classe: g.classe,
        quantidade: 0,
        elementoIds: [],
        idsVistos: new Set<Id>(),
        familyId: null,
        typeId: null,
        motivo: g.motivo,
        temFamilia: false,
        todasCertas: true,
      };
      mapa.set(chave, acc);
    }
    acc.quantidade += g.quantidade;
    for (const id of g.elementoIds) {
      if (!acc.idsVistos.has(id)) {
        acc.idsVistos.add(id);
        acc.elementoIds.push(id);
      }
    }
    if (g.familyId) {
      acc.temFamilia = true;
      if (!acc.familyId) {
        acc.familyId = g.familyId;
        acc.typeId = g.typeId;
      } else if (g.confianca === 'certa' && acc.familyId) {
        // Uma entrada certa vence uma sugestão em dúvida do mesmo texto+classe.
        const famAtual = project ? familiaDoProjeto(project, acc.familyId) : familiaDaBiblioteca(acc.familyId);
        if (famAtual && g.familyId !== acc.familyId) acc.motivo = g.motivo;
      }
    }
    if (g.confianca !== 'certa' || !g.familyId) acc.todasCertas = false;
  }

  const linhas: LinhaConferencia[] = [];
  for (const acc of mapa.values()) {
    let temGenericos = false;
    let temComponentes = false;
    if (project) {
      for (const id of acc.elementoIds) {
        const el = project.elements[id];
        if (isGeneric(el)) temGenericos = true;
        else if (isComponent(el)) temComponentes = true;
      }
    }
    const categoria: CategoriaConferencia = !acc.temFamilia
      ? 'semFamilia'
      : acc.todasCertas
        ? 'reconhecidos'
        : 'duvida';
    linhas.push({
      chave: acc.chave,
      texto: acc.texto,
      classe: acc.classe,
      quantidade: acc.quantidade,
      elementoIds: acc.elementoIds,
      familyId: acc.familyId,
      typeId: acc.typeId,
      categoria,
      motivo: acc.motivo,
      temGenericos,
      temComponentes,
    });
  }

  const porCategoria: Record<CategoriaConferencia, LinhaConferencia[]> = {
    duvida: linhas.filter((l) => l.categoria === 'duvida'),
    reconhecidos: linhas.filter((l) => l.categoria === 'reconhecidos'),
    semFamilia: linhas.filter((l) => l.categoria === 'semFamilia'),
  };
  const resumo: ResumoConferencia = {
    reconhecidos: porCategoria.reconhecidos.reduce((n, l) => n + l.quantidade, 0),
    duvida: porCategoria.duvida.reduce((n, l) => n + l.quantidade, 0),
    semFamilia: porCategoria.semFamilia.reduce((n, l) => n + l.quantidade, 0),
    total: linhas.reduce((n, l) => n + l.quantidade, 0),
  };
  return { linhas, porCategoria, resumo };
}

function normalizarAlvo(project: Project, alvo: AlvoConferencia | { familyId: string; typeId?: string | null }): AlvoConferencia | null {
  if (alvo === 'generico') return 'generico';
  const familia = familiaDoProjeto(project, alvo.familyId);
  if (!familia) return null;
  const pedido = alvo.typeId ?? null;
  const typeId = pedido && familia.tipos.some((t) => t.id === pedido) ? pedido : tipoPadraoDa(familia);
  return { familyId: familia.id, typeId };
}

/** Alvo inicial da linha: preferência lembrada válida, senão o componente atual, senão a família sugerida. */
export function alvoInicialDaLinha(
  linha: LinhaConferencia,
  project: Project,
  lembradas: Readonly<Record<string, AlvoConferencia | { familyId: string; typeId?: string | null }>> = {},
): AlvoConferencia {
  const lembrada = lembradas[linha.chave];
  if (lembrada) {
    const valido = normalizarAlvo(project, lembrada);
    if (valido) return valido;
  }
  if (linha.temComponentes) {
    for (const id of linha.elementoIds) {
      const el = project.elements[id];
      if (!isComponent(el)) continue;
      const alvo = normalizarAlvo(project, { familyId: el.familyId, typeId: el.typeId });
      if (alvo) return alvo;
    }
  }
  if (linha.familyId) {
    const alvo = normalizarAlvo(project, { familyId: linha.familyId, typeId: linha.typeId });
    if (alvo) return alvo;
  }
  return 'generico';
}

export function alvosIniciais(
  project: Project,
  linhas: readonly LinhaConferencia[],
  lembradas: Readonly<Record<string, AlvoConferencia | { familyId: string; typeId?: string | null }>> = {},
): Record<string, AlvoConferencia> {
  const out: Record<string, AlvoConferencia> = {};
  for (const linha of linhas) out[linha.chave] = alvoInicialDaLinha(linha, project, lembradas);
  return out;
}

/** Escolhe a aba inicial: a primeira não vazia na ordem fixa (Em dúvida, Reconhecidos, Sem família). */
export function abaInicial(agrupada: ConferenciaAgrupada): CategoriaConferencia {
  return CATEGORIAS_CONFERENCIA.find((c) => agrupada.porCategoria[c].length > 0) ?? 'duvida';
}

export interface ResultadoAplicarConferencia {
  ok: boolean;
  elementos: number;
  erro?: string;
}

/**
 * Aplica todas as escolhas da janela num ÚNICO comando `batch` (um passo de desfazer/refazer). Linhas em
 * "Manter como objeto" não entram. Devolve a contagem de elementos envolvidos.
 */
export function aplicarConferencia(
  store: ProjectStore,
  linhas: readonly LinhaConferencia[],
  escolhas: Readonly<Record<string, AlvoConferencia>>,
  label = 'Aplicar famílias do IFC',
): ResultadoAplicarConferencia {
  const alvos: AlvoFamiliaGenericos[] = [];
  const ids = new Set<Id>();
  for (const linha of linhas) {
    const alvo = escolhas[linha.chave];
    if (!alvo || alvo === 'generico') continue;
    const valido = normalizarAlvo(store.project, alvo);
    if (!valido || valido === 'generico') continue;
    alvos.push({ elementoIds: linha.elementoIds, familyId: valido.familyId, typeId: valido.typeId });
    for (const id of linha.elementoIds) ids.add(id);
  }
  if (alvos.length === 0) return { ok: true, elementos: 0 };
  try {
    const cmd = aplicarFamiliasAosGenericos(store.project, alvos);
    let comandos = 0;
    for (const _c of cmd) comandos++;
    if (comandos === 0) return { ok: true, elementos: 0 };
    store.exec(cmd, label);
    return { ok: true, elementos: ids.size };
  } catch (e) {
    return { ok: false, elementos: 0, erro: e instanceof Error ? e.message : String(e) };
  }
}

export interface CaixaPlanta {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
}

/** Caixa em planta (m) dos itens de um grupo, para o botão "Localizar na planta" (componentes e genéricos). */
export function caixaDosElementos(project: Project, ids: readonly Id[]): CaixaPlanta | null {
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  const incluir = (x: number, y: number): void => {
    if (!Number.isFinite(x) || !Number.isFinite(y)) return;
    if (x < minX) minX = x;
    if (y < minY) minY = y;
    if (x > maxX) maxX = x;
    if (y > maxY) maxY = y;
  };
  for (const id of ids) {
    const el = project.elements[id];
    if (!el) continue;
    if (isGeneric(el)) {
      const p = el.mesh.positions;
      const passo = Math.max(3, Math.floor(p.length / 3000) * 3);
      for (let i = 0; i + 1 < p.length; i += passo) incluir(p[i]!, p[i + 1]!);
    } else if (isComponent(el)) {
      incluir(el.x, el.y);
    } else if ('boundary' in el && Array.isArray(el.boundary)) {
      for (const p of el.boundary as Array<{ x: number; y: number }>) incluir(p.x, p.y);
    } else if ('a' in el && 'b' in el) {
      const a = (el as { a: { x: number; y: number } }).a;
      const b = (el as { b: { x: number; y: number } }).b;
      if (a && b) { incluir(a.x, a.y); incluir(b.x, b.y); }
    }
  }
  if (minX === Infinity) return null;
  // Ponto/objeto minúsculo: garante uma janela legível no zoom (1 m).
  if (maxX - minX < 1) {
    const cx = (minX + maxX) / 2;
    minX = cx - 0.5;
    maxX = cx + 0.5;
  }
  if (maxY - minY < 1) {
    const cy = (minY + maxY) / 2;
    minY = cy - 0.5;
    maxY = cy + 0.5;
  }
  return { minX, minY, maxX, maxY };
}

interface EstadoConferenciaIfc {
  grupos: GrupoReconhecimento[];
  aberta: boolean;
}

/** Estado de sessão da janela "Famílias do arquivo importado" (limpo quando outro projeto é carregado). */
export const useConferenciaIfc = create<EstadoConferenciaIfc>(() => ({ grupos: [], aberta: false }));

/** Abre a janela com os grupos do relatório; arquivo sem itens reconhecidos/em dúvida não abre nada. */
export function abrirConferenciaIfc(grupos: readonly GrupoReconhecimento[] | null | undefined): boolean {
  if (!grupos || grupos.length === 0) {
    useConferenciaIfc.setState({ grupos: [], aberta: false });
    return false;
  }
  useConferenciaIfc.setState({
    grupos: grupos.map((g) => ({ ...g, elementoIds: [...g.elementoIds] })),
    aberta: true,
  });
  return true;
}

export function abrirConferenciaDoRelatorio(report: { reconhecimento?: readonly GrupoReconhecimento[] } | null | undefined): boolean {
  return abrirConferenciaIfc(report?.reconhecimento);
}

/** Fecha sem aplicar ("Agora não"), mantendo os grupos para reabrir pelo menu enquanto o projeto estiver aberto. */
export function fecharConferenciaIfc(): void {
  useConferenciaIfc.setState({ aberta: false });
}

/** Reabre a janela do arquivo importado, se ainda houver grupos e o projeto não tiver sido trocado. */
export function reabrirConferenciaIfc(): boolean {
  const s = useConferenciaIfc.getState();
  if (s.grupos.length === 0) return false;
  useConferenciaIfc.setState({ aberta: true });
  return true;
}

/** Limpa o estado ao carregar outro projeto (novo, aberto ou importado antes de abrir a janela de novo). */
export function limparConferenciaIfc(): void {
  useConferenciaIfc.setState({ grupos: [], aberta: false });
}
