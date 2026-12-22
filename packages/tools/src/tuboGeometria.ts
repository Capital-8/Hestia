import { dominioDaFamiliaDeTubo, ligacaoNoMundo, resolverComponente, type PontoSegmento, type SecaoDuto } from '@hestia/engine';
import { isComponent, levelElevation, type Component, type Id, type Project } from '@hestia/model';
import { ehFamiliaDeTrechoDeTubo } from './tuboApoio.ts';

/* Geometria dos tubos do projeto usada pela ferramenta Tubo e pela verificação de viabilidade (extraída do `tuboTool.ts` na ficha B2). */

/** Ponto escolhido: coordenadas do mundo (m) e, se encaixou numa ligação aberta, quem é ela; `derivacao` = caiu no meio de um tubo. */
export interface PontoTubo {
  xyz: [number, number, number];
  alvo: { componentId: Id; ligacaoId: string } | null;
  derivacao?: boolean;
  /** Direção (unitária, para fora) da entrada de caixa ou dispositivo em que o ponto encaixou (ficha C8a): o trecho tem de chegar de frente para ela. */
  direcao?: [number, number, number];
  /** Ponto de EMENDA entre barras (F6b/031): luva, bolsa direta ou, no trecho contínuo sem peça de emenda, 'sem_peca'. */
  emenda?: 'luva' | 'bolsa_direta' | 'sem_peca';
  /** Direção (unitária, para fora) da PONTA de um tubo do mesmo tipo em que o ponto encaixou (F6b: desvio entre eixos paralelos). */
  saidaDeTubo?: [number, number, number];
  /** Cota (m) do canto da prumada pedida num trecho com declividade (ver `tuboCota.ts`). */
  patamar?: number;
}

/** Extremos de um tubo do projeto no mundo (m), o DN (mm) e os ids das ligações do início (`idA`) e do fim (`idB`). */
export interface ExtremosTubo {
  a: PontoSegmento;
  b: PontoSegmento;
  dn: number;
  idA: string;
  idB: string;
  /** Duto: seção real L × A (mm) resolvida da instância; ausente nos tubos comuns. */
  secao?: SecaoDuto;
}

/** Extremos da instância de tubo `c`; null se a família não tem duas ligações. */
export function extremosDoTubo(p: Project, c: Component): ExtremosTubo | null {
  const res = resolverComponente(p, c);
  const ligs = [...(res.ligacoes ?? [])].sort((x, y) => x.posicao[2] - y.posicao[2]);
  const i = ligs[0];
  const f = ligs[ligs.length - 1];
  if (ligs.length < 2 || !i || !f) return null;
  const l = res.env.L;
  const a = res.env.A;
  const secao: SecaoDuto | undefined = res.categoria === 'duto' && typeof l === 'number' && typeof a === 'number' && l > 0 && a > 0 ? { L: l, A: a } : undefined;
  return { a: ligacaoNoMundo(i, c).posicaoMundo, b: ligacaoNoMundo(f, c).posicaoMundo, dn: typeof c.values?.DN === 'number' ? c.values.DN : 0, idA: i.id, idB: f.id, ...(secao ? { secao } : {}) };
}

/** Tubo indexado pelo sistema: a instância e os extremos já resolvidos uma vez por projeto. */
export interface TuboIndexado {
  c: Component;
  ext: ExtremosTubo;
}

const INDICE_TUBOS = new WeakMap<Project, Map<string, readonly TuboIndexado[]>>();

function chaveDeFamilia(p: Project, familiaId: string): { chave: string; dominio: string | null } {
  const dominio = dominioDaFamiliaDeTubo(familiaId, p);
  return { chave: dominio === null ? `familia:${familiaId}` : `dominio:${dominio}`, dominio };
}

function tubosDaChave(p: Project, chave: string, dominio: string | null, familiaId?: string): readonly TuboIndexado[] {
  let mapa = INDICE_TUBOS.get(p);
  if (!mapa) {
    mapa = new Map();
    INDICE_TUBOS.set(p, mapa);
  }
  const guardado = mapa.get(chave);
  if (guardado) return guardado;
  const lista: TuboIndexado[] = [];
  const dominiosPorFamilia = new Map<string, string | null>();
  for (const e of Object.values(p.elements)) {
    if (!isComponent(e)) continue;
    if (dominio === null) {
      if (e.familyId !== familiaId) continue;
    } else {
      let dom = dominiosPorFamilia.get(e.familyId);
      if (dom === undefined) {
        dom = dominioDaFamiliaDeTubo(e.familyId, p);
        dominiosPorFamilia.set(e.familyId, dom);
      }
      // Filtra pelo sistema ANTES de resolver a geometria do componente.
      if (dom !== dominio) continue;
    }
    const fam = p.componentFamilies?.[e.familyId];
    if (fam && !ehFamiliaDeTrechoDeTubo(fam)) continue;
    const ext = extremosDoTubo(p, e);
    if (ext) lista.push({ c: e, ext });
  }
  mapa.set(chave, lista);
  return lista;
}

/** Tubos do projeto do mesmo sistema da família `familiaId` (índice memoizado por projeto; nunca varre o projeto a cada movimento). */
export function tubosDoMesmoSistema(p: Project, familiaId: string): readonly TuboIndexado[] {
  const { chave, dominio } = chaveDeFamilia(p, familiaId);
  return tubosDaChave(p, chave, dominio, familiaId);
}

/** Tubos do projeto do domínio `dominio` (para o snap 3D filtrar por sistema antes da geometria). */
export function tubosDoDominio(p: Project, dominio: string): readonly TuboIndexado[] {
  return tubosDaChave(p, `dominio:${dominio}`, dominio);
}

/** Tubo do sistema da família `familiaId` que passa a até `tol` (m) de `ponto`, longe `margem` (m) das duas pontas; devolve o ponto projetado no eixo. */
export function tuboSob(p: Project, familiaId: string, ponto: PontoSegmento, tol: number, margem: number, excluir?: Id): { c: Component; ext: ExtremosTubo; xyz: [number, number, number] } | null {
  for (const { c: e, ext } of tubosDoMesmoSistema(p, familiaId)) {
    if (e.id === excluir) continue;
    const [dx, dy, dz] = [ext.b[0] - ext.a[0], ext.b[1] - ext.a[1], ext.b[2] - ext.a[2]];
    const h2 = dx * dx + dy * dy;
    if (h2 < 1e-12) continue;
    const t = ((ponto[0] - ext.a[0]) * dx + (ponto[1] - ext.a[1]) * dy) / h2;
    const L = Math.hypot(dx, dy, dz);
    if (t * L < margem || (1 - t) * L < margem) continue;
    const xyz: [number, number, number] = [ext.a[0] + t * dx, ext.a[1] + t * dy, ext.a[2] + t * dz];
    if (Math.hypot(xyz[0] - ponto[0], xyz[1] - ponto[1]) > tol || Math.abs(xyz[2] - ponto[2]) > tol) continue;
    return { c: e, ext, xyz };
  }
  return null;
}


/** Extremos do tubo em z ABSOLUTO (elevação do nível do tubo somada); o resto é igual a `extremosDoTubo`. Usar nos cálculos do 3D. */
export function extremosDoTuboAbs(p: Project, c: Component): ExtremosTubo | null {
  const ext = extremosDoTubo(p, c);
  if (!ext) return null;
  const dz = levelElevation(p, c.levelId);
  return dz === 0 ? ext : { ...ext, a: [ext.a[0], ext.a[1], ext.a[2] + dz], b: [ext.b[0], ext.b[1], ext.b[2] + dz] };
}
