import { importIfc, type EscolhasReconhecimento, type IfcImportProgress, type IfcImportStage, type ImportReport, type ImportResult } from '@hestia/io';
import { editor } from './controller.ts';
import { desempacotarProjetoIfc } from './ifcMalha.ts';
import type { ResultadoWorker } from './ifcWorker.ts';
import { t, useI18n, type Dict, type Lang } from './i18n.ts';
import { escolhasParaImportacao } from './ifcConferenciaPreferencias.ts';
import { abrirConferenciaDoRelatorio } from './ifcConferencia.ts';

/** Fase da importação vista pela janela: a leitura do arquivo mais as fases do importador. */
export type FaseImportacao = IfcImportStage | 'read';

/** Progresso pronto para a barra: fase, fração de 0 a 1 já ponderada e contagem da fase (quando houver). */
export interface ProgressoImportacao {
  fase: FaseImportacao;
  fracao: number;
  feito: number;
  total: number;
}

export interface OpcoesImportacaoIfc {
  onProgress?: (progresso: ProgressoImportacao) => void;
  sinal?: AbortSignal;
  /** Idioma dos avisos do importador; ausente = o ativo. */
  lang?: Lang;
  /** Escolhas por chave texto+classe; ausente = as escolhas lembradas nas preferências do programa. */
  escolhas?: EscolhasReconhecimento;
}

/**
 * Importação IFC pela interface (menu Arquivo → Importar IFC…). O importador do `@hestia/io` monta um projeto
 * novo; aqui ele entra no editor como um arquivo aberto, para as próximas edições e o Salvar valerem para o Hestia.
 */
export async function importIfcFile(file: File, opcoes: OpcoesImportacaoIfc = {}): Promise<{ name: string; report: ImportReport }> {
  opcoes.onProgress?.({ fase: 'read', fracao: 0, feito: 0, total: file.size });
  const lerFeito = (): void => opcoes.onProgress?.({ fase: 'read', fracao: FAIXAS.read[1], feito: file.size, total: file.size });
  const escolhas = opcoes.escolhas ?? escolhasParaImportacao();
  const { project, report } = await importIfcFonte(file, opcoes.onProgress, opcoes.sinal, opcoes.lang ?? useI18n.getState().lang, lerFeito, escolhas);
  const name = nomeDoProjeto(file.name);
  editor.load(project, name);
  // A janela de conferência abre sozinha só quando o arquivo trouxe itens reconhecidos/em dúvida; vazia não abre.
  abrirConferenciaDoRelatorio(report);
  return { name, report };
}

/**
 * Tempo máximo que a janela espera pelo worker. O arquivo de 50 MB leva poucos segundos; o teto existe só para uma
 * promessa que nunca resolve se o worker travar (um bug), e agora a barra mostra o andamento em vez de parecer parado.
 */
const LIMITE_WORKER_MS = 120_000;

/**
 * Teto proporcional ao arquivo: num IFC de ~90 MB só a leitura do disco levou ~60 s e o importador ~35 s (1 GB de RAM),
 * então 120 s fixos cancelavam importações que estavam andando. Soma 6 s por MB ao mínimo de 120 s.
 */
export function limiteWorkerMs(bytes: number): number {
  return LIMITE_WORKER_MS + Math.round(Math.max(0, bytes) / 1048576) * 6_000;
}

/** O que o `ifcWorker` devolve: progresso, o resultado empacotado ou a mensagem do erro que ele lançou. */
type RespostaIfcWorker = { progress: IfcImportProgress } | { result: ResultadoWorker } | { error: string };

/** O worker não pôde ser criado nem carregado: vale repetir na thread principal (o resultado é o mesmo). */
class WorkerIndisponivel extends Error {}

/** O importador falhou dentro do worker: repetir na thread principal daria o mesmo erro. */
class FalhaImportacao extends Error {}

/** O worker estourou o tempo: repetir na thread principal travaria a janela pelo mesmo tempo. */
class TempoEsgotado extends Error {}

/** O usuário cancelou a importação. */
class Cancelada extends Error {}

/**
 * Cada fase ocupa uma faixa da barra, proporcional ao que ela pesa num IFC grande (o parsing domina, a geometria
 * genérica vem em seguida). A fração da fase é distribuída dentro da faixa.
 */
const FAIXAS: Record<FaseImportacao, [number, number]> = {
  read: [0, 0.04],
  parse: [0.04, 0.3],
  relations: [0.3, 0.33],
  levels: [0.33, 0.37],
  walls: [0.37, 0.47],
  openings: [0.47, 0.55],
  slabs: [0.55, 0.63],
  generic: [0.63, 0.98],
  finish: [0.98, 1],
};

/** Converte o progresso cru do importador em fração da barra inteira. */
function paraBarra(p: IfcImportProgress): ProgressoImportacao {
  const [inicio, fim] = FAIXAS[p.stage];
  const parte = p.total > 0 ? Math.max(0, Math.min(1, p.done / p.total)) : 0;
  return { fase: p.stage, fracao: inicio + (fim - inicio) * parte, feito: p.done, total: p.total };
}

/**
 * Roda o `importIfc` num worker dedicado (`ifcWorker.ts`) para o arquivo grande não congelar a interface.
 * Rejeita com `WorkerIndisponivel`, `FalhaImportacao`, `TempoEsgotado` ou `Cancelada`; `importIfcText` decide o fallback.
 */
function importarNoWorker(fonte: string | File, onLido: (() => void) | undefined, onProgress?: (p: ProgressoImportacao) => void, sinal?: AbortSignal, lang: Lang = useI18n.getState().lang, escolhas?: EscolhasReconhecimento): Promise<ImportResult> {
  return new Promise<ImportResult>((resolve, reject) => {
    let worker: Worker;
    try {
      // O Vite (dev e build) reconhece o `new URL(..., import.meta.url)` e empacota o worker à parte.
      worker = new Worker(new URL('./ifcWorker.ts', import.meta.url), { type: 'module' });
    } catch (erro) {
      reject(new WorkerIndisponivel(erro instanceof Error ? erro.message : String(erro)));
      return;
    }

    const limiteMs = limiteWorkerMs(typeof fonte === 'string' ? fonte.length : fonte.size);
    let encerrado = false;
    let lido = false;
    /** Termina o worker uma única vez, qualquer que seja o desfecho. */
    const encerrar = (): boolean => {
      if (encerrado) return false;
      encerrado = true;
      clearTimeout(timer);
      sinal?.removeEventListener('abort', abortar);
      worker.terminate();
      return true;
    };
    const abortar = (): void => {
      if (encerrar()) reject(new Cancelada(t(useI18n.getState().lang, 'edc_ifc_cancelled')));
    };

    // Só é chamado depois desta linha (pelo estouro do tempo ou por uma resposta), então o `const` abaixo já existe.
    const timer = setTimeout(() => {
      if (encerrar()) reject(new TempoEsgotado(t(useI18n.getState().lang, 'edc_ifc_timeout', { n: Math.round(limiteMs / 1000) })));
    }, limiteMs);

    if (sinal) {
      if (sinal.aborted) {
        abortar();
        return;
      }
      sinal.addEventListener('abort', abortar, { once: true });
    }

    worker.onmessage = (evento: MessageEvent<RespostaIfcWorker>) => {
      const resposta = evento.data;
      // A primeira resposta do worker prova que ele já leu o arquivo do disco (a leitura é dele, não da janela).
      if (onLido && !lido) {
        lido = true;
        onLido();
      }
      if ('progress' in resposta) {
        onProgress?.(paraBarra(resposta.progress));
        return;
      }
      if (!encerrar()) return;
      if ('error' in resposta) reject(new FalhaImportacao(resposta.error));
      else resolve({ project: desempacotarProjetoIfc(resposta.result), report: resposta.result.report });
    };

    // Script do worker que não carrega (ou worker que morre): a janela ainda pode importar na thread principal.
    // Resposta que não se desserializa (memória esgotada ao clonar o resultado): sem isto a janela esperaria o teto inteiro.
    worker.onmessageerror = () => {
      if (encerrar()) reject(new FalhaImportacao(t(useI18n.getState().lang, 'edc_ifc_worker_failed')));
    };
    worker.onerror = (evento) => {
      if (encerrar()) reject(new WorkerIndisponivel(evento.message || t(useI18n.getState().lang, 'edc_ifc_worker_failed')));
    };

    // `File` é clonável sem copiar os bytes: o texto (dezenas de MB) nasce dentro do worker, sem passar pela janela.
    worker.postMessage(typeof fonte === 'string' ? { text: fonte, lang, escolhas } : { file: fonte, lang, escolhas });
  });
}

/**
 * Importa um IFC (texto ou `File`). Com `Worker` (navegador), o trabalho pesado sai da thread principal e um `File` é
 * lido dentro do worker; sem ele (Node, testes) ou se o worker não puder ser criado/carregado, cai no `importIfc`
 * síncrono — mesmo resultado.
 */
async function importIfcFonte(
  fonte: string | File,
  onProgress: ((p: ProgressoImportacao) => void) | undefined,
  sinal: AbortSignal | undefined,
  lang: Lang,
  onLido: (() => void) | undefined,
  escolhas: EscolhasReconhecimento,
): Promise<ImportResult> {
  const opcoesImportador = Object.keys(escolhas).length > 0 ? { escolhas } : undefined;
  const local = async (): Promise<ImportResult> => {
    const text = typeof fonte === 'string' ? fonte : await fonte.text();
    if (typeof fonte !== 'string') onLido?.();
    return importIfc(text, undefined, onProgress ? (p) => onProgress(paraBarra(p)) : undefined, lang, opcoesImportador);
  };
  if (typeof Worker === 'undefined') return local();
  try {
    return await importarNoWorker(fonte, typeof fonte === 'string' ? undefined : onLido, onProgress, sinal, lang, opcoesImportador?.escolhas);
  } catch (erro) {
    if (erro instanceof WorkerIndisponivel) return local();
    throw erro;
  }
}

/** Importa o texto de um IFC já lido (ver `importIfcFonte`). */
export async function importIfcText(
  text: string,
  onProgress?: (p: ProgressoImportacao) => void,
  sinal?: AbortSignal,
  lang: Lang = useI18n.getState().lang,
  escolhas: EscolhasReconhecimento = escolhasParaImportacao(),
): Promise<ImportResult> {
  const r = await importIfcFonte(text, onProgress, sinal, lang, undefined, escolhas);
  abrirConferenciaDoRelatorio(r.report);
  return r;
}

/** "casa.ifc" vira "casa.hestia.json": o IFC original não é sobrescrito pelo Salvar. */
export function nomeDoProjeto(nome: string): string {
  const base = nome.trim().replace(/\.ifc$/i, '');
  return `${base || 'projeto'}.hestia.json`;
}

/** Resumo legível do relatório do importador, para a faixa do menu Arquivo e a barra de status. */
export interface ResumoImportacao {
  /** O que entrou, na ordem das categorias: "13 paredes, 5 portas, 11 janelas · 2 níveis". */
  texto: string;
  /** O que a v1 não representa, por classe IFC: "IFCSTAIR: 3". */
  ignorados: string[];
  /** Formas aproximadas e avisos do importador (o primeiro item pode resumir as aproximações). */
  avisos: string[];
}

/** Ordem das categorias do relatório no resumo (as chaves são as que o importador usa). */
const CATEGORIAS = ['paredes', 'portas', 'janelas', 'pisos', 'lajes', 'forros', 'ambientes', 'grades'] as const;

/** Chaves do singular/plural de cada categoria do relatório. */
const CATEGORIA_CHAVES: Readonly<Record<string, readonly [keyof Dict, keyof Dict]>> = {
  paredes: ['edc_ifc_wall_one', 'edc_ifc_wall_many'],
  portas: ['edc_ifc_door_one', 'edc_ifc_door_many'],
  janelas: ['edc_ifc_window_one', 'edc_ifc_window_many'],
  pisos: ['edc_ifc_floor_one', 'edc_ifc_floor_many'],
  lajes: ['edc_ifc_slab_one', 'edc_ifc_slab_many'],
  forros: ['edc_ifc_ceiling_one', 'edc_ifc_ceiling_many'],
  ambientes: ['edc_ifc_room_one', 'edc_ifc_room_many'],
  grades: ['edc_ifc_grid_one', 'edc_ifc_grid_many'],
};

const nomesDe = (categoria: string, lang: Lang): readonly [string, string] => {
  const chaves = CATEGORIA_CHAVES[categoria];
  return chaves ? [t(lang, chaves[0]), t(lang, chaves[1])] : [categoria, categoria];
};

const contar = (n: number, nomes: readonly [string, string], lang: Lang): string => t(lang, 'edc_ifc_count', { n, name: n === 1 ? nomes[0] : nomes[1] });

/** Contagens na ordem das categorias; chaves fora da lista entram depois, em ordem alfabética. */
function partesDe(contagem: Record<string, number>, lang: Lang): string[] {
  const conhecidas = CATEGORIAS.filter((c) => (contagem[c] ?? 0) > 0).map((c) => contar(contagem[c] ?? 0, nomesDe(c, lang), lang));
  const extras = Object.entries(contagem)
    .filter(([c, n]) => n > 0 && !(CATEGORIAS as readonly string[]).includes(c))
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([c, n]) => contar(n, [c, c], lang));
  return [...conhecidas, ...extras];
}

/** Resumo do relatório, sem tocar no DOM. `report.levels` já vem do importador (sempre ao menos 1). */
export function resumoImportacao(report: ImportReport, lang: Lang = 'pt'): ResumoImportacao {
  const elementos = partesDe(report.imported, lang);
  const niveis = report.levels > 0 ? contar(report.levels, [t(lang, 'edc_ifc_level_one'), t(lang, 'edc_ifc_level_many')], lang) : '';
  const texto = [elementos.length ? elementos.join(', ') : t(lang, 'edc_ifc_none'), niveis].filter(Boolean).join(' · ');
  const ignorados = Object.entries(report.skipped)
    .filter(([, n]) => n > 0)
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([classe, n]) => `${classe}: ${n}`);
  const aproximadas = partesDe(report.approximate, lang);
  const geometria = Object.entries(report.geometry)
    .filter(([, n]) => n > 0)
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([motivo, n]) => `${motivo}: ${n}`);
  const avisos = [
    ...(aproximadas.length ? [`${t(lang, 'edc_ifc_approximate')}: ${aproximadas.join(', ')}`] : []),
    ...(geometria.length ? [`${t(lang, 'edc_ifc_geometry')}: ${geometria.join(', ')}`] : []),
    ...report.warnings,
  ];
  return { texto, ignorados, avisos };
}
