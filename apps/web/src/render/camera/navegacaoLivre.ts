/**
 * Navegação livre da view Render (W28-C1): gestos de rato/roda e andar por teclado.
 *
 * Este módulo isola o estado dos gestos do dono do teclado (`input.ts`), que fica só com o
 * roteamento de eventos e com os modos legados (`orbit`/`fly`, mantidos por compatibilidade).
 * Os números vêm de `NAVEGACAO_ENSCAPE`; a suavização e a inércia são as de `fly.ts`/`inercia.ts`
 * e o piso é o de `piso.ts` — nada de física nova.
 *
 * W44: o delta do rato é acumulado e aplicado no `quadro`, junto com o teclado, e a pose sai uma
 * única vez por quadro (olhar + andar ao mesmo tempo, sem duas revisões que se sobrescrevem).
 *
 * Coordenadas: pixels do **buffer** da prévia (a entrada converte do CSS). `cena` é opcional: sem
 * snapshot o raio não acerta nada e o pivô cai nos 10 m à frente da câmera.
 */

import type { SceneCamera, Vec3 } from '@hestia/plugin-api';
import { comprimento, escalar, normalizar, somar, subtrair, vec3 } from './orbit.ts';
import { multiplicadorDeVelocidade, olhar, velocidadeSuavizada, voarInercial } from './fly.ts';
import { inerciaParada, passoInercia, TAU_NAVEGACAO_MS, type EstadoInercia } from './inercia.ts';
import { deslocarComPiso, elevarAoPiso, type OpcoesPiso } from './piso.ts';
import {
  GIRO_SETAS_RAD_S,
  OLHAR,
  ORBITAR,
  PAN,
  PIVO_SEM_ACERTO_M,
  orbitarEmTornoDeAngulo,
  panNaTela,
  passoRoda,
} from './navegacao.ts';
import { IndicePickCena, pontoSobPonteiro, raioDaCamera, type CenaPick } from './pick.ts';
import { NavegacaoCaminhada } from './caminhada.ts';

export interface ContextoLivre {
  camera(): SceneCamera;
  cena(): CenaPick | null;
  aoCamera(camera: SceneCamera): void;
  /** Converte `clientX/clientY` para pixels do buffer da prévia. */
  coordenada(evento: { clientX: number; clientY: number }): { x: number; y: number };
  largura(): number;
  altura(): number;
  piso: OpcoesPiso;
  agora(): number;
  /** Índice compartilhado com a caminhada (W28-C2); sem ele, cria um próprio. */
  indice?: IndicePickCena;
}

type GestoRato = 'olhar' | 'orbitar' | 'pan' | null;

const INERCIA_PARADA_RAD = 1e-4;
const INTERVALO_NOMINAL_MS = 1000 / 60;

/** Um ponto do raio com a distância usada pelos gestos (pivô/pan/roda). */
interface AlvoRato {
  ponto: Vec3;
  direcao: Vec3;
  distancia: number;
}

export class NavegacaoLivre {
  private gesto: GestoRato = null;
  private ultimoX = 0;
  private ultimoY = 0;
  private ultimoInstante: number | null = null;
  private pivo: Vec3 | null = null;
  private pivoInercia: Vec3 | null = null;
  private distanciaPan = PIVO_SEM_ACERTO_M;
  /**
   * Deslocamento do rato ainda não publicado: `x`/`y` são radianos no olhar/órbita e pixels no
   * pan. O quadro consome o acumulado junto com o teclado e publica **uma** pose por quadro.
   */
  private pendente = vec3();
  /** `true` quando o botão soltou mas o último delta ainda será aplicado no próximo quadro. */
  private soltando = false;
  private inerciaAngular: EstadoInercia = inerciaParada();
  private inerciaVoo = vec3();
  private velocidadeAtual = 0;
  private readonly indice: IndicePickCena;
  /** W28-C2: sub-modo de caminhada (voo ↔ caminhada pela barra de espaço). */
  private readonly caminhada: NavegacaoCaminhada;
  private caminhando = false;

  constructor(private readonly ctx: ContextoLivre) {
    this.indice = ctx.indice ?? new IndicePickCena();
    this.caminhada = new NavegacaoCaminhada({
      camera: ctx.camera,
      cena: ctx.cena,
      aoCamera: ctx.aoCamera,
      piso: ctx.piso,
      indice: this.indice,
    });
  }

  /** Liga/desliga o sub-modo de caminhada; ao entrar, põe os olhos no piso via `aoCamera`. */
  definirCaminhada(ativa: boolean, entrarNoPiso = true): void {
    this.caminhando = ativa;
    this.caminhada.reiniciar();
    if (ativa && entrarNoPiso) this.ctx.aoCamera(this.caminhada.entrar(this.ctx.camera()));
  }

  /** Gesto de rato em andamento (`null` = solto). */
  ativo(): boolean {
    return this.gesto !== null;
  }

  /** Diagnóstico/teste: construções do BVH (uma por versão de cena). */
  construcoesDoIndice(): number {
    return this.indice.construcoes;
  }

  /** `pointerdown`: escolhe o gesto pela tabela e captura o ponto sob o mouse. */
  iniciar(botao: number, xPx: number, yPx: number): boolean {
    this.ultimoX = xPx;
    this.ultimoY = yPx;
    this.ultimoInstante = this.ctx.agora();
    this.pendente = vec3();
    this.soltando = false;
    this.inerciaAngular = inerciaParada();
    this.pivoInercia = null;
    if (this.caminhando) {
      // Qualquer botão arrastado olha em volta; o passo é do WASD.
      this.gesto = 'olhar';
      this.pivo = null;
      return true;
    }
    if (botao === OLHAR.botao) {
      this.gesto = 'olhar';
      this.pivo = null;
      return true;
    }
    if (botao === ORBITAR.botao) {
      this.gesto = 'orbitar';
      this.pivo = this.alvoDoRato(xPx, yPx).ponto;
      return true;
    }
    if (botao === PAN.botao) {
      this.gesto = 'pan';
      this.pivo = null;
      this.distanciaPan = this.alvoDoRato(xPx, yPx).distancia;
      return true;
    }
    this.gesto = null;
    return false;
  }

  /**
   * `pointermove`: acumula o delta do gesto (rad no olhar/órbita, px no pan) e a velocidade angular
   * para a inércia. A câmera **não** é publicada aqui: `quadro` consome o acumulado junto com o
   * teclado, garantindo uma pose por quadro mesmo com vários eventos de ponteiro no mesmo quadro.
   */
  mover(xPx: number, yPx: number): void {
    if (this.gesto === null) return;
    const dx = xPx - this.ultimoX;
    const dy = yPx - this.ultimoY;
    this.ultimoX = xPx;
    this.ultimoY = yPx;
    if (dx === 0 && dy === 0) return;
    const agora = this.ctx.agora();
    const intervalo = Math.max(
      this.ultimoInstante === null ? INTERVALO_NOMINAL_MS : agora - this.ultimoInstante,
      INTERVALO_NOMINAL_MS / 4,
    );
    this.ultimoInstante = agora;
    if (this.gesto === 'olhar') {
      const sensibilidade = OLHAR.sensibilidadePx ?? 0.003;
      const dYaw = -dx * sensibilidade;
      const dPitch = -dy * sensibilidade;
      this.pendente = somar(this.pendente, vec3(dYaw, dPitch, 0));
      this.inerciaAngular = {
        velocidade: escalar(vec3(dYaw, dPitch, 0), 1000 / intervalo),
        deslocamento: vec3(),
      };
      return;
    }
    if (this.gesto === 'orbitar' && this.pivo) {
      const sensibilidade = ORBITAR.sensibilidadePx ?? 0.006;
      const dAzimute = -dx * sensibilidade;
      const dElevacao = dy * sensibilidade;
      this.pendente = somar(this.pendente, vec3(dAzimute, dElevacao, 0));
      this.inerciaAngular = {
        velocidade: escalar(vec3(dAzimute, dElevacao, 0), 1000 / intervalo),
        deslocamento: vec3(),
      };
      this.pivoInercia = this.pivo;
      return;
    }
    if (this.gesto === 'pan') this.pendente = somar(this.pendente, vec3(dx, dy, 0));
  }

  /** Aplica o delta acumulado à câmera uma única vez (ou devolve a mesma se não há nada). */
  private aplicarPendente(camera: SceneCamera): SceneCamera {
    const p = this.pendente;
    if (this.gesto === null) return camera;
    if (p.x === 0 && p.y === 0) {
      if (this.soltando) this.encerrarGesto();
      return camera;
    }
    this.pendente = vec3();
    let aplicada = camera;
    if (this.gesto === 'olhar') aplicada = olhar(camera, p.x, p.y);
    else if (this.gesto === 'orbitar' && this.pivo) {
      aplicada = orbitarEmTornoDeAngulo(camera, this.pivo, p.x, p.y, this.ctx.piso);
    } else if (this.gesto === 'pan') {
      aplicada = panNaTela(camera, p.x, p.y, this.distanciaPan, this.ctx.altura(), this.ctx.piso);
    }
    if (this.soltando) this.encerrarGesto();
    return aplicada;
  }

  /** Encerra o gesto (soltou o botão); o delta pendente já foi entregue ao quadro. */
  private encerrarGesto(): void {
    this.gesto = null;
    this.pivo = null;
    this.soltando = false;
  }

  /**
   * `pointerup`: encerra o gesto; olhar/orbitar continuam pela inércia. Se ainda há delta não
   * aplicado, ele é entregue no próximo `quadro` (junto com o teclado), nunca como pose extra.
   */
  soltar(): void {
    if (this.gesto === null) {
      this.pendente = vec3();
      this.soltando = false;
      return;
    }
    if (this.gesto === 'pan') this.inerciaAngular = inerciaParada();
    if (this.gesto === 'olhar') this.pivoInercia = null;
    this.ultimoInstante = null;
    if (this.pendente.x === 0 && this.pendente.y === 0) this.encerrarGesto();
    else this.soltando = true;
  }

  /** Perda de foco/modo: descarta gesto, delta pendente, inércia e velocidades sem tocar na pose. */
  reiniciar(): void {
    this.gesto = null;
    this.pivo = null;
    this.pivoInercia = null;
    this.pendente = vec3();
    this.soltando = false;
    this.ultimoInstante = null;
    this.inerciaAngular = inerciaParada();
    this.inerciaVoo = vec3();
    this.velocidadeAtual = 0;
    this.caminhada.reiniciar();
  }

  /** Roda: anda na direção do mouse uma fração da distância do ponto; diante dele, o passo seguinte atravessa. */
  roda(deltaY: number, xPx: number, yPx: number): void {
    // Na caminhada a roda não anda nem muda a velocidade (W28-C2).
    if (this.caminhando) return;
    const camera = this.ctx.camera();
    const alvo = this.alvoDoRato(xPx, yPx);
    const passo = passoRoda(alvo.distancia, deltaY);
    if (passo === 0) return;
    const { camera: movida } = deslocarComPiso(camera, escalar(alvo.direcao, passo), this.ctx.piso);
    if (movida !== camera) this.ctx.aoCamera(movida);
  }

  /**
   * Um quadro: aplica o delta do rato acumulado, a inércia angular, as setas de virar e o andar por
   * W/A/S/D + setas/Q/E com a velocidade suavizada — tudo sobre a **mesma** pose, publicada uma
   * única vez em `aoCamera`. Devolve `true` enquanto ainda há movimento a animar.
   */
  quadro(
    dtMs: number,
    teclas: ReadonlySet<string>,
    modificadores: { shift: boolean; alt: boolean; ctrl: boolean },
    velocidadeBase: number,
  ): boolean {
    if (!(dtMs > 0)) return false;
    const original = this.ctx.camera();
    if (this.caminhando) {
      const olhada = this.aplicarPendente(original);
      const resultado = this.caminhada.avancar(olhada, dtMs, teclas, modificadores, velocidadeBase);
      if (olhada !== original || resultado.mudou) this.ctx.aoCamera(resultado.camera);
      return resultado.continua || this.gesto !== null;
    }
    let camera = elevarAoPiso(original, this.ctx.piso);
    const recemSolto = this.soltando;
    camera = this.aplicarPendente(camera);
    let continua = this.gesto !== null;
    if (comprimento(this.inerciaAngular.velocidade) >= INERCIA_PARADA_RAD) continua = true;
    const dtSegundos = dtMs / 1000;

    // A inércia só age depois de soltar: durante o arrasto o próprio delta do rato gira a câmera.
    if (!recemSolto && this.gesto === null && comprimento(this.inerciaAngular.velocidade) >= INERCIA_PARADA_RAD) {
      const passo = passoInercia(this.inerciaAngular, vec3(), dtSegundos, TAU_NAVEGACAO_MS);
      this.inerciaAngular = passo;
      if (comprimento(passo.deslocamento) >= 1e-12) {
        camera = this.pivoInercia
          ? orbitarEmTornoDeAngulo(camera, this.pivoInercia, passo.deslocamento.x, passo.deslocamento.y, this.ctx.piso)
          : olhar(camera, passo.deslocamento.x, passo.deslocamento.y);
        continua = true;
      }
      if (comprimento(this.inerciaAngular.velocidade) >= INERCIA_PARADA_RAD) continua = true;
    }

    const virar = (teclas.has('arrowright') ? 1 : 0) - (teclas.has('arrowleft') ? 1 : 0);
    if (virar !== 0) {
      camera = olhar(camera, virar * GIRO_SETAS_RAD_S * dtSegundos, 0);
      continua = true;
    }

    const eixos = {
      frente:
        (teclas.has('w') || teclas.has('arrowup') ? 1 : 0) -
        (teclas.has('s') || teclas.has('arrowdown') ? 1 : 0),
      direita: (teclas.has('d') ? 1 : 0) - (teclas.has('a') ? 1 : 0),
      cima: (teclas.has('e') ? 1 : 0) - (teclas.has('q') ? 1 : 0),
    };
    const pressionado = eixos.frente !== 0 || eixos.direita !== 0 || eixos.cima !== 0;
    if (!pressionado && comprimento(this.inerciaVoo) < INERCIA_PARADA_RAD) {
      this.inerciaVoo = vec3();
      this.velocidadeAtual = 0;
      if (camera !== original) this.ctx.aoCamera(camera);
      return continua;
    }
    if (pressionado) {
      const alvo = Math.max(
        0,
        velocidadeBase * multiplicadorDeVelocidade(modificadores.shift, modificadores.alt, modificadores.ctrl),
      );
      this.velocidadeAtual = velocidadeSuavizada(this.velocidadeAtual || alvo, alvo, dtMs);
    }
    const resultado = voarInercial(
      camera,
      { velocidade: this.inerciaVoo, deslocamento: vec3() },
      eixos,
      dtSegundos,
      this.velocidadeAtual,
      { ...this.ctx.piso, tauMs: TAU_NAVEGACAO_MS },
    );
    this.inerciaVoo = resultado.estado.velocidade;
    this.velocidadeAtual = comprimento(this.inerciaVoo);
    camera = resultado.camera;
    if (camera !== original) this.ctx.aoCamera(camera);
    return true;
  }

  /**
   * Ponto do mundo sob o pixel (duplo clique): raio da câmera + BVH da versão de cena.
   * `null` sem cena ou quando o raio não acerta nada (o "ir ao ponto" não inventa alvo).
   */
  pontoSob(xPx: number, yPx: number): Vec3 | null {
    // Na caminhada o duplo clique não teleporta: os pés seguem no piso atual.
    if (this.caminhando) return null;
    const cena = this.ctx.cena();
    if (!cena) return null;
    const acerto = pontoSobPonteiro(
      this.ctx.camera(),
      cena,
      this.indice,
      xPx,
      yPx,
      this.ctx.largura(),
      this.ctx.altura(),
    );
    return acerto?.ponto ?? null;
  }

  /**
   * Distância (m) até a primeira superfície visível sob o pixel (BVH da cena).
   * `null` sem cena ou sem acerto. Usado também pela órbita para aproximar/atravessar paredes.
   */
  distanciaSob(xPx: number, yPx: number): number | null {
    const cena = this.ctx.cena();
    if (!cena) return null;
    const acerto = pontoSobPonteiro(
      this.ctx.camera(),
      cena,
      this.indice,
      xPx,
      yPx,
      this.ctx.largura(),
      this.ctx.altura(),
    );
    return acerto?.distancia ?? null;
  }

  /** Ponto sob o pixel: raio da câmera + BVH da versão; sem acerto, 10 m à frente. */
  private alvoDoRato(xPx: number, yPx: number): AlvoRato {
    const camera = this.ctx.camera();
    const raio = raioDaCamera(camera, xPx, yPx, this.ctx.largura(), this.ctx.altura());
    const frente = normalizar(subtrair(camera.target, camera.position), vec3(0, 0, -1));
    const direcao = raio?.direcao ?? frente;
    const cena = this.ctx.cena();
    if (cena && raio) {
      this.indice.atualizar(cena);
      const acerto = this.indice.raio(raio.origem, raio.direcao);
      if (acerto) return { ponto: acerto.ponto, direcao, distancia: acerto.distancia };
    }
    return {
      ponto: somar(camera.position, escalar(direcao, PIVO_SEM_ACERTO_M)),
      direcao,
      distancia: PIVO_SEM_ACERTO_M,
    };
  }
}
