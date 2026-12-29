import {
  FAMILIA_PISO_ANTIDERRAPANTE,
  LEGENDA_INCENDIO,
  combinacoesPlaca,
  ehFamiliaPlacaDePlanta,
  familiaDaBiblioteca,
  familiaDoComponente,
  rotuloLegendaPlaca,
  unidadesPisoAntiderrapante,
  type Component,
  type Project,
} from '@hestia/model';
import { relatorioPisoAntiderrapante } from '@hestia/engine';
import { numeroMep } from '../orcamentoMep.ts';

/*
 * Quantitativo do preventivo de incêndio (ficha M99): conta as instâncias das famílias `fam_inc_*` por família e tipo, na ordem da
 * legenda, e soma o comprimento `L` (mm) das instâncias de tubo por DN. Função pura sobre o projeto: não altera nada e não lança.
 * Texto fixo em português, uma linha por item e o total de peças ao final. Só contagem e comprimento de traçado: sem norma.
 */

/** Família do tubo reto de incêndio. */
const ID_TUBO_INCENDIO = 'fam_tubo_inc';
/** Prefixo das famílias de peças e equipamentos de incêndio. */
const PREFIXO_INCENDIO = 'fam_inc_';

export interface LinhaIncendio {
  familiaId: string;
  tipoId: string;
  rotulo: string;
  quantidade: number;
  /** Unidade da linha; ausente = peça contada (ou metro no tubo). `m2` = área de piso antiderrapante por classe. */
  unidade?: 'm2';
  /** Quantidade de elementos (unidades) nas linhas de área do piso antiderrapante. */
  unidades?: number;
  /** Número da combinação (só nas placas: o mesmo da legenda). */
  numero?: number;
  /** Chave da combinação das placas (conteúdo + tecnologia + face + seta + tamanho). */
  chave?: string;
}

/** Ordem da legenda por família. */
const ORDEM_DA_LEGENDA = new Map<string, number>(LEGENDA_INCENDIO.map((item, indice): [string, number] => [item.familiaId, indice]));

/** Rótulo curto da legenda por família. */
const ROTULO_DA_LEGENDA = new Map<string, string>(LEGENDA_INCENDIO.map((item): [string, string] => [item.familiaId, item.rotulo]));

/** Rótulo da linha: o da legenda; para peça fora da legenda (conexões do tubo), o nome da família. */
function rotuloDaFamilia(familiaId: string): string {
  return ROTULO_DA_LEGENDA.get(familiaId) ?? familiaDaBiblioteca(familiaId)?.nome ?? familiaId;
}

/** Tipo da instância: o que ela declara; sem tipo, o padrão da família; sem família, "padrao". */
function tipoDaInstancia(p: Project, e: Component): string {
  return e.typeId ?? (familiaDoComponente(p, e) ?? familiaDaBiblioteca(e.familyId))?.tipoPadrao ?? 'padrao';
}

/** DN (mm) do tubo: o declarado na instância ou o do tipo da família (o tipo guarda o DN); `null` se não há. */
function dnDoTubo(p: Project, e: Component): number | null {
  const direto = e.values?.['DN'];
  if (typeof direto === 'number' && Number.isFinite(direto)) return direto;
  const familia = familiaDoComponente(p, e) ?? familiaDaBiblioteca(e.familyId);
  const tipoId = e.typeId ?? familia?.tipoPadrao;
  if (tipoId === undefined) return null;
  const doTipo = familia?.tipos.find((t) => t.id === tipoId)?.valores['DN'];
  return typeof doTipo === 'number' && Number.isFinite(doTipo) ? doTipo : null;
}

/** Metros com 1 casa, a partir dos milímetros da instância. */
function metrosComUmaCasa(mm: number): number {
  return Math.round(mm / 100) / 10;
}

/** Ordena os tipos: números (DN) em ordem crescente e os demais nomes com número natural (pqs4 antes de pqs12). */
function compararTipo(a: string, b: string): number {
  return a.localeCompare(b, 'pt', { numeric: true });
}

/** Linhas do quantitativo: famílias `fam_inc_*` por (família, tipo) e, ao final, o tubo somado por DN. */
export function quantitativosIncendio(p: Project): LinhaIncendio[] {
  const porFamiliaETipo = new Map<string, LinhaIncendio>();
  const tuboPorDn = new Map<number, number>();

  for (const e of Object.values(p.elements)) {
    if (e.kind !== 'component') continue;
    if (e.familyId === ID_TUBO_INCENDIO) {
      const l = e.values?.['L'];
      if (typeof l !== 'number' || !Number.isFinite(l)) continue; // instância sem L não entra no comprimento
      const dn = dnDoTubo(p, e);
      if (dn === null) continue;
      tuboPorDn.set(dn, (tuboPorDn.get(dn) ?? 0) + l);
      continue;
    }
    if (!e.familyId.startsWith(PREFIXO_INCENDIO)) continue;
    if (ehFamiliaPlacaDePlanta(familiaDoComponente(p, e) ?? familiaDaBiblioteca(e.familyId))) continue;
    const tipoId = tipoDaInstancia(p, e);
    const chave = `${e.familyId}\u0000${tipoId}`;
    const linha = porFamiliaETipo.get(chave);
    if (linha) linha.quantidade += 1;
    else porFamiliaETipo.set(chave, { familiaId: e.familyId, tipoId, rotulo: rotuloDaFamilia(e.familyId), quantidade: 1 });
  }

  const linhas = [...porFamiliaETipo.values()].sort((a, b) => {
    const ordemA = ORDEM_DA_LEGENDA.get(a.familiaId);
    const ordemB = ORDEM_DA_LEGENDA.get(b.familiaId);
    if (ordemA !== undefined || ordemB !== undefined) {
      const dif = (ordemA ?? Number.MAX_SAFE_INTEGER) - (ordemB ?? Number.MAX_SAFE_INTEGER);
      if (dif !== 0) return dif;
    }
    const porFamilia = a.familiaId.localeCompare(b.familiaId);
    return porFamilia !== 0 ? porFamilia : compararTipo(a.tipoId, b.tipoId);
  });

  // Placas: uma linha por combinação (conteúdo + tecnologia + face + seta + tamanho), numerada como a legenda.
  const linhasDePlaca: LinhaIncendio[] = combinacoesPlaca(p).map((comb) => ({
    familiaId: comb.dados.familiaId,
    tipoId: 'combinacao',
    rotulo: rotuloLegendaPlaca(comb, 'pt'),
    quantidade: comb.quantidade,
    numero: comb.numero,
    chave: comb.chave,
  }));

  const linhasDeTubo = [...tuboPorDn.entries()]
    .sort(([dnA], [dnB]) => dnA - dnB)
    .map(([dn, mm]): LinhaIncendio => ({ familiaId: ID_TUBO_INCENDIO, tipoId: String(dn), rotulo: `Tubo de incêndio DN ${dn}`, quantidade: metrosComUmaCasa(mm) }));

  const porClasse = new Map<string, { areaM2: number; unidades: number }>();
  for (const l of relatorioPisoAntiderrapante(p).linhas) {
    const g = porClasse.get(l.classe);
    if (g) {
      g.areaM2 += l.areaM2;
      g.unidades += 1;
    } else porClasse.set(l.classe, { areaM2: l.areaM2, unidades: 1 });
  }
  const linhasPiso = [...porClasse.entries()]
    .sort(([a], [b]) => a.localeCompare(b, 'pt', { numeric: true }))
    .map(([classe, g]): LinhaIncendio => ({
      familiaId: FAMILIA_PISO_ANTIDERRAPANTE,
      tipoId: classe,
      rotulo: 'Piso antiderrapante',
      quantidade: Math.round(g.areaM2 * 100) / 100,
      unidade: 'm2',
      unidades: g.unidades,
    }));

  return [...linhas, ...linhasDePlaca, ...linhasDeTubo, ...linhasPiso];
}

/** Texto do quantitativo: uma linha por item e "Total de peças: N" ao final (o tubo não conta como peça); vazio sem linhas. */
export function quantitativosIncendioTexto(linhas: readonly LinhaIncendio[]): string {
  if (linhas.length === 0) return '';
  let pecas = 0;
  const corpo = linhas.map((l) => {
    if (l.familiaId === ID_TUBO_INCENDIO) return `${numeroMep(l.quantidade, 1)} m × ${l.rotulo}`;
    if (l.unidade === 'm2') return `${numeroMep(l.quantidade, 2)} m² × ${l.rotulo} (${l.tipoId}) · ${unidadesPisoAntiderrapante(l.unidades ?? 0, 'pt')}`; // units-ok: texto montado só para testes e usos sem tela; nenhum chamador na interface
    pecas += l.quantidade;
    if (l.numero !== undefined) return `${numeroMep(l.quantidade, 0)} × ${l.numero}. ${l.rotulo}`;
    return `${numeroMep(l.quantidade, 0)} × ${l.rotulo} (${l.tipoId})`;
  });
  return [...corpo, `Total de peças: ${numeroMep(pecas, 0)}`].join('\n');
}
