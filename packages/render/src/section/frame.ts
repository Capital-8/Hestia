import { mapaCorteAterroLigado, type SectionResult } from '@hestia/engine';
import type { Apresentacao, GraphicsCategory, Id, Project, Tone } from '@hestia/model';
import { resolverLista } from '../plan/zoomOps.ts';
import type { PlanDrawList, PlanTheme } from '../plan/types.ts';
import type { Viewport } from '../viewport.ts';
import type { Lang } from '../i18n.ts';
import { assinaturaDoKernelDoDesenho } from '../kernelPronto.ts';
import { buildSectionDrawList } from './build.ts';
import type { SectionArmadurasOptions } from './armaduras.ts';

/**
 * Quadro da vista de corte/elevação (R4, Fase 2.5).
 *
 * A lista de desenho do corte não depende mais do pan/zoom: as espessuras vão com o peso de papel (`papel`) e a hachura
 * com `zoomMin`, então o shader aplica o zoom corrente. Com isso a lista é montada **uma vez** por
 * projeto+vista+tema+seleção e reaproveitada em todos os quadros seguintes; pan e zoom só mexem na câmera e no uniform
 * de zoom da cena. A geometria do corte (o `SectionResult` do motor) continua a mesma, e o caminho CPU resolve a lista
 * para o zoom corrente com `resolverLista` (mesmas contas de antes).
 */

/** Entrada do quadro: tudo o que muda a lista, menos a vista (pan, zoom e tamanho). */
export interface SectionFrameInput {
  project: Project;
  /** Versão do projeto no histórico (`editor.store.version`): muda a cada edição. */
  version: number | string;
  sectionId: Id;
  section: SectionResult;
  theme: PlanTheme;
  dark: boolean;
  showGrid: boolean;
  hidden?: ReadonlySet<Id>;
  revealed?: ReadonlySet<Id>;
  annotations?: import('@hestia/model').SectionAnnotations;
  /** Cotas com o texto suprimido (campo de valor aberto); entra na chave, então mudar o conjunto refaz a lista. */
  textoCotaOculto?: ReadonlySet<Id>;
  levelExtents?: Record<Id, { a: number; b: number }>;
  levelHeads?: Record<Id, { dx: number; dy: number }>;
  highlight?: { selection: Id[]; hover: Id | null; aviso?: Id[]; ligacao?: { componentId: Id; ligacaoId: string } | null };
  thinLines?: boolean;
  /** Tom por categoria da disciplina de trabalho: muda as cores/visibilidade do desenho, então entra na chave. */
  toneCategories?: Partial<Record<GraphicsCategory, Tone>>;
  /** Apresentação por categoria (tom, clareamento e opacidade): muda cores/alphas do desenho, então entra na chave. */
  apresentacoes?: Partial<Record<GraphicsCategory, Apresentacao>>;
  /** Idioma dos textos do desenho (marca da divisa do lote). */
  lang?: Lang;
  /** Armaduras 2D na vista (modo do store `armadurasVisiveis`); ausente/`off` não muda o desenho. */
  armaduras?: SectionArmadurasOptions;
}

/** Contadores do caminho de corte, para a bancada (`?debug=1`). */
export interface SectionFrameStats {
  /** Listas montadas na CPU. */
  builds: number;
  /** Quadros que reaproveitaram a lista (pan, zoom, cursor, nova renderização). */
  reuses: number;
  /** Tempo da última montagem e o acumulado (ms). */
  ultimoBuildMs: number;
  totalBuildMs: number;
  /** Listas resolvidas para o zoom corrente (só no caminho CPU). */
  resolvidos: number;
}

/**
 * Identidade do resultado do corte. O cálculo roda em segundo plano: o commit já subiu a versão do projeto e a tela
 * desenhou o resultado anterior; quando o novo chega, projeto e versão continuam os mesmos. Sem esta identidade na
 * chave, o quadro reutilizaria a lista antiga e a janela alinhada só apareceria no próximo movimento/tecla.
 */
let proximoNumeroDeSecao = 1;
const numeroDaSecao = new WeakMap<SectionResult, number>();
function identidadeDaSecao(section: SectionResult): number {
  let id = numeroDaSecao.get(section);
  if (id === undefined) {
    id = proximoNumeroDeSecao++;
    numeroDaSecao.set(section, id);
  }
  return id;
}

/**
 * Cache do desenho do corte por vista. A chave não tem `cx`, `cy`, `zoom`, `width` nem `height`: mudar a vista não refaz
 * nada. O fundo entra pela cor do tema, e a seleção/cursor pelos ids, como no `PlanFrame` da planta.
 */
const TETO_CACHE_SECTION_FRAME = 6;
const TETO_BYTES_SECTION_FRAME = 24 * 1024 * 1024;

function estimarBytesListaDesenho(dl: PlanDrawList): number {
  let bytes = 0;
  for (let i = 0; i < dl.fills.length; i++) {
    const f = dl.fills[i]!;
    for (let j = 0; j < f.polygons.length; j++) {
      const p = f.polygons[j]!;
      for (let k = 0; k < p.length; k++) bytes += p[k]!.length * 16;
    }
  }
  for (let i = 0; i < dl.strokes.length; i++) bytes += dl.strokes[i]!.pts.length * 16;
  return bytes;
}

export class SectionFrame {
  private project: Project | null = null;
  private base: PlanDrawList | null = null;
  private key = '';
  private zoom = Number.NaN;
  private resolved: PlanDrawList | null = null;
  private readonly cache = new Map<string, { project: Project; sectionId: Id; base: PlanDrawList; bytes: number }>();
  private cacheBytes = 0;
  private builds = 0;
  private reuses = 0;
  private resolvidos = 0;
  private ultimoBuildMs = 0;
  private totalBuildMs = 0;

  /** Esquece a lista: o próximo quadro monta tudo de novo (troca de dispositivo, saída da vista). */
  reset(): void {
    this.project = null;
    this.base = null;
    this.key = '';
    this.zoom = Number.NaN;
    this.resolved = null;
    this.cache.clear();
    this.cacheBytes = 0;
  }

  stats(): SectionFrameStats {
    return { builds: this.builds, reuses: this.reuses, ultimoBuildMs: this.ultimoBuildMs, totalBuildMs: this.totalBuildMs, resolvidos: this.resolvidos };
  }

  /** Chave da geometria: projeto, vista, tema, opções de desenho e o que a seleção/cursor acrescentam. */
  static keyOf(i: SectionFrameInput): string {
    const hl = i.highlight;
    const sel = hl && hl.selection.length > 0 ? hl.selection.join(',') : '';
    const hid = i.hidden?.size ? `h:${[...i.hidden].sort().join(',')}` : '';
    const rev = i.revealed?.size ? `r:${[...i.revealed].sort().join(',')}` : '';
    const ann = i.annotations ? JSON.stringify(i.annotations) : '';
    const txt = i.textoCotaOculto?.size ? `t:${[...i.textoCotaOculto].sort().join(',')}` : '';
    const ext = (i.levelExtents ? JSON.stringify(i.levelExtents) : '') + (i.levelHeads ? `|${JSON.stringify(i.levelHeads)}` : '');
    // O mapa de tons é objeto novo a cada quadro: a chave é a forma estável (categoria:tom em ordem).
    const tons = i.toneCategories ? Object.entries(i.toneCategories).sort(([a], [b]) => a.localeCompare(b)).map(([c, tom]) => `${c}:${tom}`).join(',') : '';
    // A apresentação inclui clareamento/opacidade (e o tom), então entra na chave pela forma estável.
    const aps = i.apresentacoes ? Object.entries(i.apresentacoes).sort(([a], [b]) => a.localeCompare(b)).map(([c, ap]) => `${c}:${ap.tone}:${ap.clareamento ?? ''}:${ap.opacidade ?? ''}`).join(',') : '';
    const lig = hl?.ligacao ? `${hl.ligacao.componentId}:${hl.ligacao.ligacaoId}` : '';
    const arm = i.armaduras && i.armaduras.modo !== 'off'
      ? [
          i.armaduras.modo,
          i.armaduras.mostrarOcultas ? 'o' : '-',
          i.armaduras.janela ? JSON.stringify(i.armaduras.janela) : '',
          i.armaduras.cores ? JSON.stringify(i.armaduras.cores) : '',
          i.armaduras.modoVista ?? '',
        ].join(':')
      : '';
    return [i.version, i.sectionId, identidadeDaSecao(i.section), i.theme.bg, i.theme.ink, i.dark ? 'd' : 'l', i.showGrid ? 'g' : '-', i.thinLines ? 't' : '-', mapaCorteAterroLigado() ? 'm' : '-', assinaturaDoKernelDoDesenho(), tons, aps, i.lang ?? 'pt', hid, rev, ann, txt, ext, sel, hl?.hover ?? '', (hl?.aviso ?? []).join(','), lig, arm].join('|');
  }

  /**
   * Lista de desenho da vista. Com GPU, a lista base volta como está: o shader aplica `papel`/`zoomMin` com o zoom
   * corrente. Sem GPU, o Canvas2D recebe a lista já resolvida para o zoom (e ela é cacheada por zoom).
   */
  drawList(input: SectionFrameInput, v: Viewport, gpu: boolean): PlanDrawList {
    const key = SectionFrame.keyOf(input);
    const fast = this.base !== null && this.project === input.project && this.key === key;
    const hit = fast ? { project: this.project!, base: this.base! } : this.cache.get(key);
    if (!hit || hit.project !== input.project) {
      const t0 = performance.now();
      this.project = input.project;
      this.key = key;
      this.base = buildSectionDrawList({
        project: input.project,
        section: input.section,
        // O zoom só entra no `widthPx` de segurança: quem manda na espessura é `papel` (GPU e `larguraEmPx`).
        viewport: v,
        theme: input.theme,
        dark: input.dark,
        showGrid: input.showGrid,
        hidden: input.hidden,
        revealed: input.revealed,
        annotations: input.annotations,
        textoCotaOculto: input.textoCotaOculto,
        levelExtents: input.levelExtents,
        levelHeads: input.levelHeads,
        highlight: input.highlight,
        thinLines: input.thinLines,
        toneCategories: input.toneCategories,
        apresentacoes: input.apresentacoes,
        ...(input.lang ? { lang: input.lang } : {}),
        view: input.project.views.find((v) => v.id === input.sectionId),
        ...(input.armaduras && input.armaduras.modo !== 'off' ? { armaduras: input.armaduras } : {}),
      });
      // Remove versões obsoletas do mesmo corte quando o projeto muda (evita reter dezenas de milhares de pontos).
      for (const [k, entry] of [...this.cache.entries()]) {
        if (k === key || (entry.sectionId === input.sectionId && entry.project !== input.project)) {
          this.cacheBytes -= entry.bytes;
          this.cache.delete(k);
        }
      }
      const bytes = estimarBytesListaDesenho(this.base);
      this.cache.set(key, { project: input.project, sectionId: input.sectionId, base: this.base, bytes });
      this.cacheBytes += bytes;
      while (this.cache.size > TETO_CACHE_SECTION_FRAME || (this.cache.size > 1 && this.cacheBytes > TETO_BYTES_SECTION_FRAME)) {
        const first = this.cache.keys().next().value;
        if (first === undefined) break;
        const rem = this.cache.get(first);
        if (rem) this.cacheBytes -= rem.bytes;
        this.cache.delete(first);
      }
      this.ultimoBuildMs = performance.now() - t0;
      this.totalBuildMs += this.ultimoBuildMs;
      this.builds++;
      this.zoom = Number.NaN;
      this.resolved = null;
    } else {
      if (!fast && 'bytes' in hit) {
        this.project = hit.project;
        this.key = key;
        this.base = hit.base;
        this.cache.delete(key);
        this.cache.set(key, hit);
        this.zoom = Number.NaN;
        this.resolved = null;
      }
      this.reuses++;
    }
    if (gpu) return this.base!;
    if (this.resolved === null || this.zoom !== v.zoom) {
      this.resolved = resolverLista(this.base!, v.zoom);
      this.zoom = v.zoom;
      this.resolvidos++;
    }
    return this.resolved;
  }
}

/** Cache da vista de corte do app (uma só: a tela mostra uma vista por vez). */
export const sectionFrame = new SectionFrame();
