import {
  despachoPronto, diagnosticoLocalDoDespacho, gerenciadorDoKernel, kernelPendente, servicoMassa, servicoTerreno,
} from '@hestia/engine';
import type { Project } from '@hestia/model';
import { assinaturaDoKernelDoDesenho, semearViewportParts } from '@hestia/render';

/** A assinatura pronta das duas pontas é a de kernel carregado e terreno/massa/guarda-corpo/cortina prontos (tudo `1`). */
export const ASSINATURA_KERNEL_PRONTA = '111111';
type MotivoRecusaSemear = Exclude<ReturnType<typeof semearViewportParts>, true>;

/** Limite único de espera, desde a primeira recusa de uma vista, até montá-la pelo caminho da tela. */
export const TEMPO_ESPERA_RECUSA_MS = 20_000;

const KERNEL_AINDA_CARREGANDO = 'wasm ainda não carregado';

/**
 * Sinal real de falha (ou de fim de carregamento ruim) no kernel e nos serviços da tela. Sem esse sinal, uma recusa
 * pode ser só carregamento lento e espera o limite único antes de cair no caminho da tela.
 */
export function sinalDeFalhaDaTela(projeto: Project | null, assinatura = assinaturaDoKernelDoDesenho()): boolean {
  const ger = gerenciadorDoKernel();
  if (ger && !ger.ligado && ger.estado().motivoDesligado !== null) return true;
  const diag = diagnosticoLocalDoDespacho();
  if (
    diag && (diag.config.fatiaA || diag.config.fatiaB) && !diag.pronto && !kernelPendente()
    && diag.indisponivel !== null && diag.indisponivel !== KERNEL_AINDA_CARREGANDO
  ) return true;
  if (projeto && servicoTerreno().falhou(projeto) !== null) return true;
  if (servicoMassa().ultimoErro() !== null) return true;
  const kernelLigado = despachoPronto() || ger?.ligado === true;
  return kernelLigado && assinatura !== ASSINATURA_KERNEL_PRONTA;
}

export interface OpcoesControlePrancha {
  /** Avisa quando o limite único de uma vista venceu e ela deve ser montada pelo caminho da tela. */
  aoEsgotarEspera?: (chave: string) => void;
}

interface EsperaDaVista {
  timer: ReturnType<typeof setTimeout>;
  assinatura: string;
}

/**
 * Controle das tentativas de vistas no worker. Uma resposta recusada por assinatura não desliga o worker no primeiro
 * desencontro: só descarta e espera a assinatura da tela mudar (ou o kernel terminar de carregar), com no máximo uma
 * nova tentativa por assinatura. Com as duas pontas prontas e ainda divergentes, faz uma confirmação e só desliga após
 * duas recusas seguidas.
 *
 * Recusa que não pode ser pedida de novo na mesma assinatura (inclusive `vazio` com kernel quebrado) tem um sinal real
 * de falha? Se tiver, a vista cai imediatamente no caminho da tela. Senão, espera um limite único de 20 s contado da
 * primeira recusa da vista; vencido, monta na tela uma vez e só volta ao worker quando a assinatura mudar.
 */
export class ControleDoWorkerDePrancha {
  private readonly ultimaTentativa = new Map<string, string>();
  private readonly confirmacoes = new Set<string>();
  private readonly esperas = new Map<string, EsperaDaVista>();
  private readonly montagemNaTela = new Map<string, string>();
  private divergenciasSeguidas = 0;

  constructor(private readonly opcoes: OpcoesControlePrancha = {}) {}

  limpar(): void {
    for (const espera of this.esperas.values()) clearTimeout(espera.timer);
    this.esperas.clear();
    this.montagemNaTela.clear();
    this.ultimaTentativa.clear();
    this.confirmacoes.clear();
    this.divergenciasSeguidas = 0;
  }

  /** Pode pedir esta vista nesta assinatura? A confirmação pendente consome a única repetição permitida. */
  podeTentar(chave: string, assinatura: string): boolean {
    const ultima = this.ultimaTentativa.get(chave);
    return ultima === undefined || ultima !== assinatura || this.confirmacoes.has(chave);
  }

  registrarTentativa(chave: string, assinatura: string): void {
    this.ultimaTentativa.set(chave, assinatura);
    this.confirmacoes.delete(chave);
    const espera = this.esperas.get(chave);
    if (espera) espera.assinatura = assinatura;
    const vencida = this.montagemNaTela.get(chave);
    if (vencida !== undefined && vencida !== assinatura) this.montagemNaTela.delete(chave);
  }

  aoAceitar(chave: string): void {
    this.ultimaTentativa.delete(chave);
    this.confirmacoes.delete(chave);
    this.cancelarEspera(chave);
    this.montagemNaTela.delete(chave);
    this.divergenciasSeguidas = 0;
  }

  aoRecusar(
    chave: string,
    motivo: MotivoRecusaSemear,
    opcoes: { assinaturaNoEnvio: string; assinaturaAgora: string; kernelPronto: boolean; falhaDaTela?: boolean },
  ): { desligarWorker: boolean } {
    this.confirmacoes.delete(chave);
    if (motivo === 'nao-guardavel') return { desligarWorker: false };
    let desligarWorker = false;
    if (motivo === 'assinatura') {
      if (opcoes.assinaturaNoEnvio !== opcoes.assinaturaAgora || !opcoes.kernelPronto) {
        // Tentativa antiga ou tela ainda carregando: espera a assinatura mudar em vez de contar divergência.
        this.divergenciasSeguidas = 0;
      } else if (++this.divergenciasSeguidas >= 2) {
        // O worker só responde depois de aguardar o kernel; com a tela pronta, as duas pontas estão prontas.
        this.divergenciasSeguidas = 0;
        desligarWorker = true;
      } else {
        this.confirmacoes.add(chave);
      }
    }
    if (desligarWorker) {
      this.cancelarEspera(chave);
      this.montagemNaTela.delete(chave);
      return { desligarWorker: true };
    }
    if (motivo === 'assinatura' || motivo === 'vazio') {
      const falha = opcoes.falhaDaTela ?? sinalDeFalhaDaTela(null, opcoes.assinaturaAgora);
      if (falha) this.marcarMontagemNaTela(chave, opcoes.assinaturaAgora);
      else this.agendarEsperaUnica(chave, opcoes.assinaturaAgora);
    }
    return { desligarWorker: false };
  }

  /** A vista já venceu a espera nesta assinatura e deve ser montada pelo caminho da tela? */
  deveMontarNaTela(assinatura: string): boolean {
    for (const vencida of this.montagemNaTela.values()) if (vencida === assinatura) return true;
    return false;
  }

  /** Há espera em andamento para a vista (ou para alguma vista, sem chave)? */
  estaEsperando(chave?: string): boolean {
    if (chave !== undefined) return this.esperas.has(chave);
    return this.esperas.size > 0;
  }

  private agendarEsperaUnica(chave: string, assinatura: string): void {
    const vencida = this.montagemNaTela.get(chave);
    if (vencida === assinatura) return;
    if (vencida !== undefined) this.montagemNaTela.delete(chave);
    const existente = this.esperas.get(chave);
    if (existente) {
      existente.assinatura = assinatura;
      return;
    }
    const timer = setTimeout(() => {
      const atual = this.esperas.get(chave);
      if (!atual) return;
      this.esperas.delete(chave);
      this.marcarMontagemNaTela(chave, atual.assinatura);
      this.opcoes.aoEsgotarEspera?.(chave);
    }, TEMPO_ESPERA_RECUSA_MS);
    (timer as unknown as { unref?: () => void }).unref?.();
    this.esperas.set(chave, { timer, assinatura });
  }

  private marcarMontagemNaTela(chave: string, assinatura: string): void {
    this.cancelarEspera(chave);
    this.montagemNaTela.set(chave, assinatura);
  }

  private cancelarEspera(chave: string): void {
    const espera = this.esperas.get(chave);
    if (!espera) return;
    clearTimeout(espera.timer);
    this.esperas.delete(chave);
  }
}

/**
 * Executa `fn` imediatamente ou após 1 `requestAnimationFrame` quando `adiar` é verdadeiro (evita clonar o projeto
 * inteiro na mesma tarefa síncrona do 1º quadro). Devolve a função de cancelamento; se cancelado antes do quadro,
 * `fn` nunca é chamada e nenhum estado precisa ser desfeito.
 */
export function agendarDespacho(adiar: boolean, fn: () => void): () => void {
  if (!adiar || typeof requestAnimationFrame !== 'function') {
    fn();
    return () => undefined;
  }
  let ativo = true;
  const raf = requestAnimationFrame(() => {
    if (ativo) {
      ativo = false;
      fn();
    }
  });
  return () => {
    if (!ativo) return;
    ativo = false;
    cancelAnimationFrame(raf);
  };
}
