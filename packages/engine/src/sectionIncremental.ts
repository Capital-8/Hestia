import { machineNumber } from '@hestia/geom';
import { sectionLineOf, type Id, type Project } from '@hestia/model';
import { assinaturasDoProjeto, hashTexto } from './assinaturasNivel.ts';
import { assembleSection, sectionLevelPart, type SectionLevelPart, type SectionLine, type SectionResult } from './section.ts';
import { despachoPronto, gerenciadorDoKernel, kernelPendente } from './kernelDespacho.ts';

/** Estado do kernel Rust/geometria neste processo: uma parte calculada sem o kernel pronto não pode ser reaproveitada depois. */
export type EstadoKernelCorte = 'pendente' | 'pronto';
/**
 * Pronto inclui o despacho instalado (wasm das fatias carregado) e o gerenciador global (serviços de terreno, guarda-corpo,
 * cortina e massa). Enquanto um deles não estiver ligado, o estado é pendente e a parte do corte não é reaproveitada
 * quando ele chegar. Sem kernel nenhum (testes/oráculo TS), o estado fica pendente e estável: o cache funciona igual.
 */
export const estadoDoKernelCorte = (): EstadoKernelCorte =>
  kernelPendente() || !(despachoPronto() || gerenciadorDoKernel()?.ligado === true) ? 'pendente' : 'pronto';

/**
 * Corte incremental: guarda a parte de cada pavimento (`sectionLevelPart`) e a refaz só quando o conteúdo que ela lê muda.
 * A parte de um pavimento depende da linha, do bloco global do projeto (tipos, materiais, cotas), dos pisos, lajes,
 * escadas, rampas e telhados de qualquer pavimento (os cortadores os leem), do conteúdo do próprio pavimento e dos
 * vizinhos por cota (como a chave de nível da 3D) e, com parede anexada ao telhado, dos telhados. O resultado final é
 * igual ao de `computeSection`: as partes não mudam, só a união e a oclusão (`assembleSection`) rodam de novo.
 */
let totalMontagensSecao = 0;

/** Quantas montagens completas (`assembleSection`) ocorreram desde o último reset (diagnóstico e testes). */
export function estatisticasSecaoIncremental(): { montagens: number } {
  return { montagens: totalMontagensSecao };
}

export function zerarEstatisticasSecaoIncremental(): void {
  totalMontagensSecao = 0;
}

function estimarBytesMultiPoly(mp: readonly (readonly (readonly unknown[])[])[] | undefined): number {
  if (!mp) return 0;
  let n = 0;
  for (let i = 0; i < mp.length; i++) {
    const poly = mp[i]!;
    for (let j = 0; j < poly.length; j++) n += poly[j]!.length;
  }
  return n * 16;
}

function estimarBytesResultadoSecao(res: SectionResult): number {
  let bytes = 64;
  for (const c of res.cut ?? []) bytes += estimarBytesMultiPoly(c.polygons);
  for (const b of res.beyond ?? []) bytes += estimarBytesMultiPoly(b.polygons);
  for (const o of res.openings ?? []) bytes += estimarBytesMultiPoly(o.polygons);
  bytes += estimarBytesMultiPoly(res.silhouette);
  return bytes;
}

export class SecaoIncremental {
  private readonly partes = new Map<Id, { chave: string; parte: SectionLevelPart }>();
  private ultimoResultado: { chaveTotal: string; resultado: SectionResult } | null = null;
  bytesEstimados = 0;
  /** Quantos pavimentos foram recalculados na última chamada (diagnóstico e testes). */
  recalculados = 0;

  calcular(p: Project, line: SectionLine, levelIds: Id[] = p.levels.map((l) => l.id), estadoKernel: EstadoKernelCorte = estadoDoKernelCorte()): SectionResult {
    const chaves = chavesDoCorte(p, line, estadoKernel);
    const chaveTotal = hashTexto(levelIds.map((id) => `${id}:${chaves.get(id) ?? '-'}`).join('|'));
    if (this.ultimoResultado && this.ultimoResultado.chaveTotal === chaveTotal) {
      this.recalculados = 0;
      return this.ultimoResultado.resultado;
    }
    const partes: SectionLevelPart[] = [];
    this.recalculados = 0;
    for (const id of levelIds) {
      const chave = chaves.get(id) ?? `?${Math.random()}`;
      const hit = this.partes.get(id);
      if (hit && hit.chave === chave) {
        partes.push(hit.parte);
        continue;
      }
      const parte = sectionLevelPart(p, id, line);
      this.partes.set(id, { chave, parte });
      this.recalculados++;
      partes.push(parte);
    }
    for (const id of [...this.partes.keys()]) if (!levelIds.includes(id)) this.partes.delete(id);
    totalMontagensSecao++;
    const resultado = assembleSection(p, line, partes);
    this.ultimoResultado = { chaveTotal, resultado };
    let b = estimarBytesResultadoSecao(resultado);
    for (const entry of this.partes.values()) {
      const pt = entry.parte as unknown as {
        cuts?: Array<{ polygon: readonly (readonly unknown[])[] }>;
        beyond?: Array<{ polygons: readonly (readonly (readonly unknown[])[])[] }>;
      };
      for (const c of pt.cuts ?? []) for (const r of c.polygon ?? []) b += r.length * 16;
      for (const by of pt.beyond ?? []) b += estimarBytesMultiPoly(by.polygons);
    }
    this.bytesEstimados = b;
    return resultado;
  }
}

/** Chave de conteúdo da parte de cada pavimento no corte da linha. */
export function chavesDoCorte(p: Project, line: SectionLine, estadoKernel: EstadoKernelCorte = estadoDoKernelCorte()): Map<Id, string> {
  const a = assinaturasDoProjeto(p);
  const conteudo = (id: Id): string => a.nivel.get(id) ?? '-';
  const telhados = a.comTelhado.map((id) => conteudo(id)).join('|');
  const vertices = (line.vertices ?? []).map((v) => `${machineNumber(v.x, 9)}:${machineNumber(v.y, 9)}`).join(';');
  const linha = `${[line.a.x, line.a.y, line.b.x, line.b.y, line.depth].map((v) => machineNumber(v, 9)).join(',')}|${vertices}`;
  const out = new Map<Id, string>();
  a.ordem.forEach((id, i) => {
    const abaixo = i > 0 ? conteudo(a.ordem[i - 1]!) : '-';
    const acima = i < a.ordem.length - 1 ? conteudo(a.ordem[i + 1]!) : '-';
    const deTelhado = a.anexadosAoTelhado.has(id) ? telhados : '-';
    out.set(id, hashTexto([linha, a.global, a.horizontais, abaixo, conteudo(id), acima, deTelhado, `kernel:${estadoKernel}`].join('|')));
  });
  return out;
}

/** Corte de uma vista do projeto, com o estado incremental guardado por vista (no worker, vive com ele). */
const TETO_POR_VISTA = 24;
export const TETO_BYTES_SECOES = 48 * 1024 * 1024;
const porVista = new Map<Id, SecaoIncremental>();
let bytesPorVista = 0;

/** Limpa o estado incremental de todas as vistas de corte/elevação (usado ao trocar/fechar projeto). */
export function limparSecoesIncrementais(): void {
  porVista.clear();
  bytesPorVista = 0;
}

/** Quantidade de vistas atualmente retidas no cache incremental (diagnóstico e testes). */
export function tamanhoCacheSecoesIncrementais(): number {
  return porVista.size;
}

/** Bytes estimados retidos no cache incremental de seções (diagnóstico e testes). */
export function bytesCacheSecoesIncrementais(): number {
  return bytesPorVista;
}

export function calcularCorteDaVista(p: Project, viewId: Id): SectionResult | null {
  const view = p.views.find((v) => v.id === viewId);
  if (!view) {
    const antiga = porVista.get(viewId);
    if (antiga) {
      bytesPorVista -= antiga.bytesEstimados;
      porVista.delete(viewId);
    }
    return null;
  }
  let inc = porVista.get(viewId);
  if (inc) {
    porVista.delete(viewId);
    porVista.set(viewId, inc);
  } else {
    inc = new SecaoIncremental();
    porVista.set(viewId, inc);
  }
  const antes = inc.bytesEstimados;
  const resultado = inc.calcular(p, sectionLineOf(p, view));
  bytesPorVista += inc.bytesEstimados - antes;
  while (porVista.size > TETO_POR_VISTA || (porVista.size > 1 && bytesPorVista > TETO_BYTES_SECOES)) {
    const first = porVista.keys().next().value;
    if (first === undefined) break;
    const rem = porVista.get(first);
    if (rem) bytesPorVista -= rem.bytesEstimados;
    porVista.delete(first);
  }
  return resultado;
}
