/**
 * W72 — contadores CPU da frente "controles sem travar".
 *
 * Serve para medir, sem GPU nem app, quantas vezes um arraste de controles remonta/reenvia a cena e
 * quantos envios de settings saem (e quantos foram coalescidos pelo limitador). O diagnóstico
 * existente (`diagRender.ts`) grava linhas; aqui ficam números para teste/diagnóstico. Nada é
 * exportado no contrato do fio e os contadores não alteram comportamento.
 */

export interface ContadoresDeControles {
  /** `montarCenaDoProjeto` (ModelScene + exportação de malhas) executado de verdade. */
  cenasMontadas: number;
  /** `scene.snapshot`/`scene.delta` publicados na sessão. */
  cenasEnviadas: number;
  /** `render.settings.set` enviados por commit (projeto mudou). */
  settingsEnviados: number;
  /** Prévia do deslizador projetada e enviada (não entra no undo). */
  previasEnviadas: number;
  /** Passos de prévia que o limitador juntou num envio só. */
  previasCoalescidas: number;
}

const zerados = (): ContadoresDeControles => ({
  cenasMontadas: 0,
  cenasEnviadas: 0,
  settingsEnviados: 0,
  previasEnviadas: 0,
  previasCoalescidas: 0,
});

let contadores = zerados();

/** Só teste/diagnóstico: recomeça a contagem. */
export function reiniciarContadoresDeControles(): void {
  contadores = zerados();
}

export function contarCenaMontada(): void {
  contadores.cenasMontadas += 1;
}

export function contarCenaEnviada(): void {
  contadores.cenasEnviadas += 1;
}

export function contarSettingsEnviado(): void {
  contadores.settingsEnviados += 1;
}

export function contarPreviaEnviada(): void {
  contadores.previasEnviadas += 1;
}

export function contarPreviaCoalescida(): void {
  contadores.previasCoalescidas += 1;
}

/** Cópia imutável dos contadores (nunca devolve o objeto interno). */
export function contadoresDeControles(): Readonly<ContadoresDeControles> {
  return { ...contadores };
}

/** Telemetria detalhada do fim da captura (G-estabilidade, sem travar a UI). */
export interface TelemetriaFimCaptura {
  jobId: string;
  oidnMs: number | null;
  encodeMs: number | null;
  writeMs: number | null;
  thumbnailMs: number | null;
  webviewTransferMs: number;
  galleryUpdateMs: number;
  maxUiFrameMs: number;
}

let ultimoFim: TelemetriaFimCaptura | null = null;

/** Registra os tempos medidos ao concluir uma captura. */
export function registrarFimCaptura(dados: TelemetriaFimCaptura): void {
  ultimoFim = { ...dados };
}

/** Última telemetria de conclusão de captura registrada nesta sessão. */
export function ultimoFimCaptura(): TelemetriaFimCaptura | null {
  return ultimoFim ? { ...ultimoFim } : null;
}

/** Telemetria do preparo até o primeiro quadro estável da view Render (Pilar 3). */
export interface TelemetriaPreparoRender {
  totalMs: number;
  etapas: string[];
  cenaPreAquecida: boolean;
}

let ultimoPreparo: TelemetriaPreparoRender | null = null;

/** Registra o tempo até o primeiro quadro pronto. */
export function registrarPreparoRender(dados: TelemetriaPreparoRender): void {
  ultimoPreparo = { ...dados, etapas: [...dados.etapas] };
}

/** Cópia imutável da última telemetria de estabilização do render. */
export function ultimoPreparoRender(): TelemetriaPreparoRender | null {
  return ultimoPreparo ? { ...ultimoPreparo, etapas: [...ultimoPreparo.etapas] } : null;
}
