/**
 * Modo caminhada da view Render (W28-C2): andar no plano com olhos a 1,60 m do piso.
 *
 * Regras (ficha W28-C2), todas com valor literal neste módulo:
 * - a altura dos olhos é `ALTURA_OLHOS_M` acima do piso **sob os pés**, achado por raycast para
 *   baixo na cena; sem acerto, o piso é o `pisoZ` de `piso.ts` (o mesmo plano do voo);
 * - degraus de até `DEGRAU_MAX_M` sobem sozinhos (escada/rampa): o piso novo dentro da faixa vira o
 *   novo pé; acima disso o avanço é recusado (a parede/espelho é bloqueada nas alturas do joelho e
 *   do peito, com o raio do corpo);
 * - ao sair de uma borda o pé não desce por teleporte: a gravidade acelera o pé até o piso abaixo;
 * - parede bloqueia o avanço e o movimento restante desliza ao longo dela (dois passos por quadro),
 *   sem grudar;
 * - Q/E não têm efeito: o eixo vertical é da gravidade, não do teclado.
 *
 * Tudo é matemática pura sobre `SceneCamera` + o BVH de `pick.ts`; a câmera sai por `aoCamera` do
 * contexto e o alvo acompanha a posição (olhar preservado), sem React e sem estado por quadro.
 */

import type { SceneCamera, Vec3 } from '@hestia/plugin-api';
import { comprimento, escalar, normalizar, somar, subtrair, vec3 } from './orbit.ts';
import { olhar, multiplicadorDeVelocidade } from './fly.ts';
import { GIRO_SETAS_RAD_S } from './navegacao.ts';
import { IndicePickCena, type AcertoPick, type CenaPick } from './pick.ts';
import type { OpcoesPiso } from './piso.ts';

/** Altura dos olhos acima do piso sob os pés (m) — literal da ficha W28-C2. */
export const ALTURA_OLHOS_M = 1.6;
/** Raio do corpo usado contra paredes (m). */
export const RAIO_CORPO_M = 0.25;
/** Alturas das sondagens horizontais de parede, acima dos pés (m): joelho e peito. */
export const ALTURA_JOELHO_M = 0.5;
export const ALTURA_PEITO_M = 1.3;
/** Degrau máximo que sobe sozinho (m); acima disso o avanço é recusado. */
export const DEGRAU_MAX_M = 0.4;
/** Gravidade da queda ao sair de uma borda (m/s²). */
export const GRAVIDADE_M_S2 = 9.81;
/** Velocidade terminal da queda (m/s), para o passo nunca atravessar o piso. */
export const VELOCIDADE_QUEDA_MAX_M_S = 20;
/** Alcance da sonda vertical (m): acha o piso muito abaixo sem limitar a queda de laje. */
export const SONDA_VERTICAL_M = 1000;
/** Folga numérica das comparações de piso (m). */
const FOLGA = 1e-4;
/** Passos de deslizamento por quadro (direção original + tangente da parede). */
const PASSOS_DESLIZE = 2;

export interface ContextoCaminhada {
  camera(): SceneCamera;
  cena(): CenaPick | null;
  aoCamera(camera: SceneCamera): void;
  piso: OpcoesPiso;
  /** Índice compartilhado com a navegação livre; sem ele, cria um próprio. */
  indice?: IndicePickCena;
}

export interface ResultadoAndar {
  /** Deslocamento horizontal efetivo (z sempre 0). */
  delta: Vec3;
  /** `true` quando parede/degrau recusou parte do avanço. */
  bloqueado: boolean;
  /** Normal horizontal orientada contra o movimento, quando houve contato. */
  normal: Vec3 | null;
}

/** Um quadro da caminhada sem efeito colateral: o dono da entrada decide quando publicar a pose. */
export interface ResultadoQuadroCaminhada {
  camera: SceneCamera;
  /** `true` quando a pose final difere da câmera recebida. */
  mudou: boolean;
  /** `true` enquanto há andar, virar ou queda a animar. */
  continua: boolean;
}

/** Piso sob um ponto: cota do acerto para baixo ou o `pisoZ` de `piso.ts` (sem raycast). */
export interface Solo {
  z: number;
  acerto: AcertoPick | null;
}

/** O conjunto mais próximo atingido pelos raios de joelho e peito (parede). */
function acertoParede(
  indice: IndicePickCena,
  x: number,
  y: number,
  pesZ: number,
  direcao: Vec3,
  alcance: number,
): AcertoPick | null {
  let melhor: AcertoPick | null = null;
  for (const altura of [ALTURA_JOELHO_M, ALTURA_PEITO_M]) {
    const acerto = indice.raio({ x, y, z: pesZ + altura }, direcao, alcance);
    if (acerto && (!melhor || acerto.distancia < melhor.distancia)) melhor = acerto;
  }
  return melhor;
}

/** Normal do triângulo projetada no plano XY e orientada contra `direcao` (nula em piso horizontal). */
function normalDaParede(acerto: AcertoPick, direcao: Vec3): Vec3 {
  const plano = { x: acerto.normal.x, y: acerto.normal.y, z: 0 };
  const tamanho = Math.hypot(plano.x, plano.y);
  if (tamanho < 1e-6) return vec3();
  const unitaria = { x: plano.x / tamanho, y: plano.y / tamanho, z: 0 };
  const contra = unitaria.x * direcao.x + unitaria.y * direcao.y;
  return contra > 0 ? { x: -unitaria.x, y: -unitaria.y, z: 0 } : unitaria;
}

/**
 * Folga ao longo do raio para o corpo encostar na parede: `raio / |d·n|`. Só é `raio` no choque de
 * frente; na diagonal o centro anda mais para ficar a `raio` **perpendicular** do plano.
 */
function folgaDoCorpo(acerto: AcertoPick, direcao: Vec3): number {
  const normal = normalDaParede(acerto, direcao);
  const cosseno = Math.abs(direcao.x * normal.x + direcao.y * normal.y);
  return RAIO_CORPO_M / Math.max(cosseno, 1e-6);
}

/**
 * Piso sob o ponto, com o raio descendo de `topoZ`. Sem cena/sem acerto vale o plano de `piso.ts`
 * (`pisoZ`, padrão 0) — o mesmo fallback do voo.
 */
export function soloAbaixo(
  indice: IndicePickCena | null,
  x: number,
  y: number,
  topoZ: number,
  opcoes: OpcoesPiso = {},
): Solo {
  const acerto = indice?.raio({ x, y, z: topoZ }, vec3(0, 0, -1), SONDA_VERTICAL_M) ?? null;
  return { z: acerto ? acerto.ponto.z : opcoes.pisoZ ?? 0, acerto };
}

/**
 * Avanço horizontal de uma caminhada com o raio do corpo (W28-C2).
 *
 * O raio é lançado a partir do eixo do corpo (joelho e peito) e o contato acontece quando a parede
 * chega a `RAIO_CORPO_M` do eixo; o que sobra do passo vira deslizamento na tangente da parede
 * (segundo raio). Sem cena, o passo é livre. Devolve o deslocamento efetivo (nunca ultrapassa o
 * pedido) e a normal do contato para diagnóstico/teste.
 */
export function andarNoPlano(
  indice: IndicePickCena | null,
  x: number,
  y: number,
  pesZ: number,
  direcao: Vec3,
  distancia: number,
): ResultadoAndar {
  const semPasso: ResultadoAndar = { delta: vec3(), bloqueado: false, normal: null };
  if (!indice || !(distancia > 0)) return semPasso;
  const inicial = normalizar(vec3(direcao.x, direcao.y, 0), vec3(0, 0, 0));
  if (comprimento(inicial) < 1e-9) return semPasso;
  let sentido = inicial;
  let restante = distancia;
  let bloqueado = false;
  let normal: Vec3 | null = null;
  let px = x;
  let py = y;
  for (let passo = 0; passo < PASSOS_DESLIZE && restante > 1e-9; passo += 1) {
    const acerto = acertoParede(indice, px, py, pesZ, sentido, restante + RAIO_CORPO_M + FOLGA);
    if (!acerto) {
      px += sentido.x * restante;
      py += sentido.y * restante;
      restante = 0;
      break;
    }
    const livre = Math.max(0, acerto.distancia - folgaDoCorpo(acerto, sentido));
    px += sentido.x * livre;
    py += sentido.y * livre;
    restante -= livre;
    bloqueado = true;
    const contato = normalDaParede(acerto, sentido);
    normal = contato;
    const contra = sentido.x * contato.x + sentido.y * contato.y;
    if (contra >= -1e-6) break;
    const tangente = { x: sentido.x - contato.x * contra, y: sentido.y - contato.y * contra };
    const tamanho = Math.hypot(tangente.x, tangente.y);
    if (!(tamanho > 1e-6)) break;
    sentido = { x: tangente.x / tamanho, y: tangente.y / tamanho, z: 0 };
  }
  return { delta: { x: px - x, y: py - y, z: 0 }, bloqueado, normal };
}

/** Eixos horizontais do olhar (Z para cima; frente achatada, direita = frente × up). */
function baseNoPlano(camera: SceneCamera): { frente: Vec3; direita: Vec3 } {
  const frente = normalizar(vec3(camera.target.x - camera.position.x, camera.target.y - camera.position.y, 0), vec3(1, 0, 0));
  const direita = normalizar(vec3(frente.y, -frente.x, 0), vec3(0, -1, 0));
  return { frente, direita };
}

/** Câmera com os pés em `pesZ`: olhos a `ALTURA_OLHOS_M`, direção e distância do alvo preservadas. */
function comPes(camera: SceneCamera, pesZ: number): SceneCamera {
  const bruto = subtrair(camera.target, camera.position);
  const distancia = Math.max(comprimento(bruto), camera.near * 2);
  const direcao = normalizar(bruto, vec3(1, 0, 0));
  const position = { x: camera.position.x, y: camera.position.y, z: pesZ + ALTURA_OLHOS_M };
  return { ...camera, position, target: somar(position, escalar(direcao, distancia)) };
}

/** Estado da caminhada: pé atual, contato com o chão e velocidade vertical. */
export class NavegacaoCaminhada {
  private pesZ: number | null = null;
  private noChao = true;
  private velocidadeVertical = 0;
  private readonly indice: IndicePickCena;

  constructor(private readonly ctx: ContextoCaminhada) {
    this.indice = ctx.indice ?? new IndicePickCena();
  }

  /** Pé atual (m) para diagnóstico/teste; `null` antes do primeiro passo. */
  alturaDosPes(): number | null {
    return this.pesZ;
  }

  /** Sai da caminhada: o próximo quadro volta a achar o piso por raycast. */
  reiniciar(): void {
    this.pesZ = null;
    this.noChao = true;
    this.velocidadeVertical = 0;
  }

  /**
   * Entra na caminhada: acha o piso abaixo da câmera (raycast para baixo; sem acerto, `pisoZ`) e
   * põe os olhos a `ALTURA_OLHOS_M` dele, preservando a direção do olhar.
   */
  entrar(camera: SceneCamera): SceneCamera {
    const solo = soloAbaixo(this.indiceAtual(), camera.position.x, camera.position.y, camera.position.z, this.ctx.piso);
    this.pesZ = solo.z;
    this.noChao = true;
    this.velocidadeVertical = 0;
    return comPes(camera, solo.z);
  }

  /**
   * Um quadro sobre a câmera recebida (o dono da entrada compõe o olhar do rato antes): virar
   * (setas ←/→), andar (W/A/S/D e ↑/↓) com parede/degrau e a gravidade. Sem `aoCamera`: quem
   * publica a pose é o chamador, uma única vez por quadro.
   */
  avancar(
    cameraBase: SceneCamera,
    dtMs: number,
    teclas: ReadonlySet<string>,
    modificadores: { shift: boolean; alt: boolean; ctrl: boolean },
    velocidadeBase: number,
  ): ResultadoQuadroCaminhada {
    if (!(dtMs > 0)) return { camera: cameraBase, mudou: false, continua: false };
    const dtSegundos = dtMs / 1000;
    const original = cameraBase;
    let camera = this.pesZ === null ? this.entrar(original) : original;
    const indice = this.indiceAtual();

    const virar = (teclas.has('arrowright') ? 1 : 0) - (teclas.has('arrowleft') ? 1 : 0);
    if (virar !== 0) camera = olhar(camera, virar * GIRO_SETAS_RAD_S * dtSegundos, 0);

    const frente = (teclas.has('w') || teclas.has('arrowup') ? 1 : 0) - (teclas.has('s') || teclas.has('arrowdown') ? 1 : 0);
    const direita = (teclas.has('d') ? 1 : 0) - (teclas.has('a') ? 1 : 0);
    let andou = false;
    const antes = { x: camera.position.x, y: camera.position.y };
    if (frente !== 0 || direita !== 0) {
      const eixos = baseNoPlano(camera);
      const bruto = vec3(
        eixos.frente.x * frente + eixos.direita.x * direita,
        eixos.frente.y * frente + eixos.direita.y * direita,
        0,
      );
      const velocidade = Math.max(0, velocidadeBase * multiplicadorDeVelocidade(modificadores.shift, modificadores.alt, modificadores.ctrl));
      const passo = andarNoPlano(indice, camera.position.x, camera.position.y, this.pesAtual(camera), bruto, velocidade * dtSegundos);
      camera = { ...camera, position: { x: antes.x + passo.delta.x, y: antes.y + passo.delta.y, z: camera.position.z } };
      andou = passo.delta.x !== 0 || passo.delta.y !== 0;
    }

    // Piso sob a posição final: degrau baixo sobe/desce, borda inicia a queda, degrau alto recusa.
    const solo = soloAbaixo(indice, camera.position.x, camera.position.y, this.pesAtual(camera) + DEGRAU_MAX_M + FOLGA, this.ctx.piso);
    if (this.noChao) {
      if (solo.z > this.pesAtual(camera) + DEGRAU_MAX_M) {
        // Acima do degrau máximo (a face passou por baixo do raio do joelho): não sobe.
        camera = { ...camera, position: { ...camera.position, x: antes.x, y: antes.y } };
        andou = false;
      } else if (solo.z < this.pesAtual(camera) - DEGRAU_MAX_M) {
        this.noChao = false;
        this.velocidadeVertical = 0;
      } else {
        this.pesZ = solo.z;
        this.velocidadeVertical = 0;
      }
    } else {
      this.velocidadeVertical = Math.max(-VELOCIDADE_QUEDA_MAX_M_S, this.velocidadeVertical - GRAVIDADE_M_S2 * dtSegundos);
      this.pesZ = this.pesAtual(camera) + this.velocidadeVertical * dtSegundos;
      if (this.pesZ <= solo.z) {
        this.pesZ = solo.z;
        this.velocidadeVertical = 0;
        this.noChao = true;
      }
    }

    const final = comPes(camera, this.pesAtual(camera));
    const mudou =
      final.position.x !== original.position.x ||
      final.position.y !== original.position.y ||
      final.position.z !== original.position.z ||
      comprimento(subtrair(final.target, original.target)) > 1e-9;
    return { camera: final, mudou, continua: andou || virar !== 0 || !this.noChao };
  }

  /**
   * Um quadro que publica a pose final (compatibilidade com os testes e chamadas antigas).
   * Devolve `true` enquanto há movimento a animar (tecla pressionada ou queda em andamento).
   */
  quadro(
    dtMs: number,
    teclas: ReadonlySet<string>,
    modificadores: { shift: boolean; alt: boolean; ctrl: boolean },
    velocidadeBase: number,
  ): boolean {
    const camera = this.ctx.camera();
    const resultado = this.avancar(camera, dtMs, teclas, modificadores, velocidadeBase);
    if (resultado.mudou) this.ctx.aoCamera(resultado.camera);
    return resultado.continua;
  }

  /** Pé conhecido; antes do primeiro quadro, o que a câmera atual implica. */
  private pesAtual(camera: SceneCamera): number {
    return this.pesZ ?? camera.position.z - ALTURA_OLHOS_M;
  }

  private indiceAtual(): IndicePickCena | null {
    const cena = this.ctx.cena();
    if (!cena) return null;
    this.indice.atualizar(cena);
    return this.indice;
  }
}
