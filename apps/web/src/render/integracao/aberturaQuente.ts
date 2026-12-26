/**
 * Abertura "quente" do render (W10): pré-aquecimento do sidecar e cache da cena, fora do arquivo da integração.
 *
 * Junta três peças que só existem para a abertura não pagar spawn + `ModelScene`:
 * - `PreAquecimento` (sidecar no ocioso, mantido vivo depois de fechar a aba e encerrado por ociosidade);
 * - `CacheDeCena` (conteúdo por projeto/visibilidade; câmera, revisão e `projectId` da abertura vêm por cima);
 * - `prepararTexturasDaCena` (gravação das texturas pendentes, inclusive sem aba aberta).
 *
 * Sem GPU e sem rede aqui: montar a cena é CPU e o download/gravação de texturas já existe em `texturas*.ts`.
 */

import type { Project } from '@hestia/model';
import { encodeSceneSnapshotBinary, type RenderCamera, type SceneSnapshot } from '@hestia/plugin-api';
import { editor } from '../../editor/controller.ts';
import { lerCena3D } from '../../editor/vista3dAoVivo.ts';
import { cameraInicial } from '../camera/orbit.ts';
import type { Relogio } from '../supervisor.ts';
import { CacheDeCena, chaveDaCena, reutilizarCena } from './cacheCena.ts';
import { cenaEmWorkerDisponivel, chaveDeVisibilidade, estadoDaVistaDeRender, montarCenaDoProjeto, montarCenaDoProjetoAsync } from './cenaHost.ts';
import { diag } from './diagRender.ts';
import { PreAquecimento, type FasePreAquecimento, type JanelaDeSaida, type SupervisorAquecivel } from './preAquecimento.ts';
import { prepararTexturasParaSidecar, temTexturaDeVegetacaoPendente, temTexturaProceduralPendente } from './texturasLocais.ts';
import { prepararTexturasDeBlocos, temTexturaDeBlocoPendente } from './texturasBlocos.ts';
import { prepararTexturasDaVegetacao } from './texturasVegetacao.ts';

/** `projectId` do contrato: pasta da biblioteca ou `projeto:<nome>` (o mesmo que `montarCenaDoProjeto` usa). */
export function projectIdDoProjeto(p: Project): string {
  const id = editor.pastaNaBiblioteca;
  return id && id !== '' ? id : `projeto:${p.name}`;
}

const PRAZO_DO_ENVIO_PARCIAL_MS = 300;

/**
 * Grava as texturas ainda provisórias (blocos/procedurais antes do catálogo) e devolve a cena pronta para o envio.
 * Nunca publica na sessão: quem decide reenviar é `prepararTexturas`. Sem pendência devolve o próprio objeto.
 *
 * `parcial` recebe a cena só com as plantas resolvidas quando o resto ainda vai demorar: sem o mapa, o cartão de folha
 * sai como um quadrado inteiro, e as texturas procedurais/remotas podem levar muito mais que os arquivos das plantas.
 */
export async function prepararTexturasDaCena(cena: SceneSnapshot, projeto: Project, parcial?: (cena: SceneSnapshot) => void): Promise<SceneSnapshot> {
  const remotas = cena.textures.some((texture) => /^https:\/\//i.test(texture.uri));
  const blocos = temTexturaDeBlocoPendente(cena);
  const procedurais = temTexturaProceduralPendente(cena);
  const vegetacao = temTexturaDeVegetacaoPendente(cena);
  if (!remotas && !blocos && !procedurais && !vegetacao) return cena;
  diag(`texturas: preparar begin (remotas=${remotas} blocos=${blocos} procedurais=${procedurais} vegetacao=${vegetacao})`);
  const aviso = (mensagem: string) => globalThis.console?.warn?.('[render] texturas:', mensagem);
  // W9: as texturas embutidas dos blocos (bytes no projeto) são gravadas antes das do catálogo (rede).
  // B3.5: as procedurais são geradas/gravadas pelo armazém antes das do catálogo (rede). A vegetação local segue o mesmo
  // caminho (arquivo empacotado no app -> cache do render com BLAKE3).
  const resto = async (base: SceneSnapshot): Promise<SceneSnapshot> => {
    const pronta = blocos || procedurais || vegetacao ? await prepararTexturasDeBlocos(base, projeto, { aviso }) : base;
    return remotas ? prepararTexturasParaSidecar(pronta, { aviso }) : pronta;
  };
  if (!parcial || !vegetacao || !(blocos || procedurais || remotas)) return resto(cena);
  const plantas = await prepararTexturasDaVegetacao(cena, { aviso });
  const definitiva = resto(plantas);
  // Com o resto já em cache não há o que antecipar: um envio a menos.
  const prazo = new Promise<null>((r) => setTimeout(r, PRAZO_DO_ENVIO_PARCIAL_MS, null));
  if ((await Promise.race([definitiva, prazo])) === null) parcial(plantas);
  return definitiva;
}

/**
 * Reenvia a cena à medida que as texturas ficam prontas, enquanto ela ainda for a vigente (`revisaoAtual` devolve
 * `null` com a view fechada). Devolve a cena definitiva quando ela foi enviada.
 */
export async function republicarComTexturas(cena: SceneSnapshot, projeto: Project, revisaoAtual: () => number | null, enviar: (cena: SceneSnapshot) => void): Promise<SceneSnapshot | null> {
  let revisao: number | null = cena.revision;
  const reenviar = (texturizada: SceneSnapshot): boolean => {
    if (revisaoAtual() !== revisao) return false;
    enviar(texturizada);
    revisao = revisaoAtual();
    return true;
  };
  const pronta = await prepararTexturasDaCena(cena, projeto, reenviar);
  return pronta !== cena && reenviar(pronta) ? pronta : null;
}

export interface OpcoesAberturaQuente {
  perfil: 'desktop' | 'web';
  /** Sessão dublê (testes): nem agenda pré-aquecimento nem cria supervisor real. */
  sessaoInjetada: boolean;
  janela: JanelaDeSaida | null;
  /** `supervisorDaView('render')`; função para não criar o singleton em teste. */
  supervisor(): SupervisorAquecivel;
  relogio: Relogio;
  emDesktop(): boolean;
  /** A aba Render está aberta? (aquecer a cena com a aba aberta seria trabalho duplicado). */
  viewAberta(): boolean;
}

export class AberturaQuente {
  private readonly cache = new CacheDeCena();
  private preaquecimento: PreAquecimento | null = null;
  private preCodificada: { projeto: Project; chave: string; bytes: number } | null = null;
  private readonly opcoes: OpcoesAberturaQuente;

  constructor(opcoes: OpcoesAberturaQuente) {
    this.opcoes = opcoes;
  }

  /** Chave do conteúdo cacheado: visibilidade da vista 3D + origem (cena viva ou headless). */
  chaveAtual(): string {
    const visibilidade = estadoDaVistaDeRender(editor.project);
    return chaveDaCena(chaveDeVisibilidade(visibilidade), lerCena3D() !== null);
  }

  /** Agenda o pré-aquecimento do sidecar e da cena. Idempotente; no web ou com sessão injetada não faz nada. */
  agendar(): void {
    if (!this.preaquecimento) {
      if (this.opcoes.sessaoInjetada || this.opcoes.perfil !== 'desktop') return;
      this.preaquecimento = new PreAquecimento({
        supervisor: this.opcoes.supervisor(),
        emDesktop: this.opcoes.emDesktop,
        relogio: this.opcoes.relogio,
        aoAquecer: () => this.aquecerCena(),
        janela: this.opcoes.janela,
        diag,
      });
    }
    this.preaquecimento.agendar();
  }

  estado(): FasePreAquecimento {
    return this.preaquecimento?.estado() ?? 'parado';
  }

  aoAbrirView(): void {
    this.preaquecimento?.aoAbrirView();
  }

  aoFecharView(): void {
    this.preaquecimento?.aoFecharView();
  }

  encerrar(): void {
    this.preaquecimento?.encerrar();
  }

  /** Teardown (logout/teste): solta o sidecar e esquece a cena. */
  descartar(): void {
    this.preaquecimento?.encerrar();
    this.preaquecimento = null;
    this.preCodificada = null;
    this.cache.invalidar();
  }

  /** Depois de uma falha: a próxima abertura monta a cena de novo. */
  esquecerCena(): void {
    this.preCodificada = null;
    this.cache.invalidar();
  }

  /** `true` quando a cena do projeto atual já foi montada e pré-codificada antes da abertura. */
  cenaPreAquecida(projeto: Project): boolean {
    const chave = this.chaveAtual();
    return Boolean(this.cache.obter(projeto, chave))
      || (this.preCodificada !== null && this.preCodificada.projeto === projeto && this.preCodificada.chave === chave);
  }

  /** A cena cacheada (pré-aquecida), ou monta na hora e guarda. Câmera/revisão/`projectId` vêm da abertura. */
  cenaDaAbertura(projeto: Project, opcoes: { camera: RenderCamera; revision: number; projectId: string }): SceneSnapshot {
    const chave = this.chaveAtual();
    const cacheada = this.cache.obter(projeto, chave);
    if (cacheada) {
      diag('abertura: cena do cache (pré-aquecida)');
      return reutilizarCena(cacheada, opcoes);
    }
    const cena = montarCenaDoProjeto(projeto, opcoes);
    this.cache.guardar(projeto, chave, cena);
    return cena;
  }

  /** Guarda uma cena publicada (ou preparada) sob a chave da visibilidade de quando foi montada. */
  guardar(projeto: Project, chave: string, cena: SceneSnapshot): void {
    this.cache.guardar(projeto, chave, cena);
  }

  /** Trabalho do ocioso: monta a cena do projeto e deixa as texturas prontas, sem publicar nada. */
  private aquecerCena(): void {
    if (this.opcoes.viewAberta()) return;
    const projeto = editor.project;
    const chave = this.chaveAtual();
    if (this.cache.obter(projeto, chave)) return;
    const opcoes = { camera: cameraInicial(null), revision: 1, projectId: projectIdDoProjeto(projeto) };
    // Com worker de cena a geometria sai da thread principal; sem ele monta aqui, como antes.
    if (!cenaEmWorkerDisponivel()) {
      try {
        this.aquecerCenaMontada(projeto, chave, montarCenaDoProjeto(projeto, opcoes));
      } catch {
        // Sem cena no cache a abertura monta na hora; o pré-aquecimento não pode falhar por causa disso.
      }
      return;
    }
    montarCenaDoProjetoAsync(projeto, opcoes).then(
      (cena) => {
        // O projeto mudou enquanto montava: a cena já não vale para a chave de agora.
        if (editor.project === projeto) this.aquecerCenaMontada(projeto, chave, cena);
      },
      () => undefined,
    );
  }

  private aquecerCenaMontada(projeto: Project, chave: string, cena: SceneSnapshot): void {
    this.cache.guardar(projeto, chave, cena);
    // Pré-codifica em segundo plano o empacotamento binário para eliminar custo na abertura.
    try {
      const pacote = encodeSceneSnapshotBinary(cena);
      const bytes = pacote.frames.reduce((acc, f) => acc + f.byteLength, 0);
      this.preCodificada = { projeto, chave, bytes };
      diag(`pré-aquecimento: cena montada e pré-codificada (entidades=${cena.entities.length}, bytes=${bytes})`);
    } catch {
      diag(`pré-aquecimento: cena montada (entidades=${cena.entities.length})`);
    }
    // Texturas pendentes são CPU/IO: grava em segundo plano e deixa o cache com a cena completa.
    void prepararTexturasDaCena(cena, projeto)
      .then((pronta) => {
        if (pronta !== cena && editor.project === projeto) this.cache.guardar(projeto, chave, pronta);
      })
      .catch(() => undefined);
  }
}
