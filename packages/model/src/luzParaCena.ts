/*
 * Conversão do bloco `luz` da família para a luz do contrato de cena (`LUMINARIA §3`, `render-scene/1.3`). Função pura:
 * units-ok: comentario tecnico sobre unidade de catalogo e contrato de cena
 * a família fala em lúmens/kelvin/graus/milímetros (o que o usuário lê no catálogo); a cena fala em candelas, cd/m²,
 * metros e cor `#rrggbb` em sRGB. Nada aqui altera a família, o componente ou os valores da instância.
 *
 * Ordem de unidades (`LUMINARIA §3`): pontual `I = Φ/(4π)`; spot `I = Φ/(2π(1 − cos(θ_ext/2)))`; área `L = Φ/(π·A)`.
 * A cor kelvin sai de Planck integrado nas funções CIE 1931 (aproximação analítica de Wyman et al. 2013), passada a
 * sRGB linear e normalizada em luminância Y = 1 antes de um único encode sRGB para o hex.
 */

import type { SceneLight, SceneLightKind, Vec3 } from '@hestia/plugin-api';
import { resolverFonteDeLuz, validarFonteDeLuz, type FonteDeLuz } from './fonteDeLuz.ts';
import { perfilDeLuzParaContrato } from './iesParser.ts';
import { dimmerDaLuzDaInstancia, luzDaInstanciaAcesa } from './luzInstancia.ts';
import type { Component } from './types.ts';

/** O contrato de cena é o formato do fio; o alias existe para o leitor da conversão. */
export type SceneLightDados = SceneLight;

/** Campos da instância que a conversão usa (posição no plano, altura, rotação, espelho, overrides `luz.*` e liga/dimmer). */
export type ComponenteDeLuz = Pick<
  Component,
  'id' | 'x' | 'y' | 'z' | 'rotation' | 'mirrored' | 'values' | 'lightOn' | 'lightDimmer'
>;

export interface CorLinearSrgb { r: number; g: number; b: number }

// ───────────────────────── cor ─────────────────────────

/** Lobo gaussiano assimétrico da aproximação analítica do observador padrão CIE 1931. */
function gaussiana(lambdaNm: number, media: number, sigmaEsquerda: number, sigmaDireita: number): number {
  const sigma = lambdaNm < media ? sigmaEsquerda : sigmaDireita;
  const t = (lambdaNm - media) / sigma;
  return Math.exp(-0.5 * t * t);
}

function xyzDaCmf(lambdaNm: number): CorLinearSrgb {
  return {
    r: 1.056 * gaussiana(lambdaNm, 599.8, 37.9, 31.0) + 0.362 * gaussiana(lambdaNm, 442.0, 16.0, 26.7) -
      0.065 * gaussiana(lambdaNm, 501.1, 20.4, 26.2),
    g: 0.821 * gaussiana(lambdaNm, 568.8, 46.9, 40.5) + 0.286 * gaussiana(lambdaNm, 530.9, 16.3, 31.1),
    b: 1.217 * gaussiana(lambdaNm, 437.0, 11.8, 36.0) + 0.681 * gaussiana(lambdaNm, 459.0, 26.0, 13.8),
  };
}

/** Radiação espectral de Planck, em escala relativa (constantes que só escalam a integral são omitidas). */
function radiacaoDePlanck(lambdaNm: number, kelvin: number): number {
  const lambda = lambdaNm * 1e-9;
  // spec: LUMINARIA §3 — c2 = 1,4388 × 10⁻² m·K
  return 1 / (lambda ** 5 * (Math.exp(1.4388e-2 / (lambda * kelvin)) - 1));
}

/**
 * Cor de corpo negro em sRGB **linear**, normalizada em luminância Y = 1 (0,2126R + 0,7152G + 0,0722B).
 * Integra Planck de 380 a 780 nm em passos de 1 nm contra a CIE 1931, sem tabelas nem aleatoriedade.
 */
export function corLinearDeKelvin(kelvin: number): CorLinearSrgb {
  let X = 0;
  let Y = 0;
  let Z = 0;
  for (let nm = 380; nm <= 780; nm += 1) {
    const planck = radiacaoDePlanck(nm, kelvin);
    const cmf = xyzDaCmf(nm);
    X += planck * cmf.r;
    Y += planck * cmf.g;
    Z += planck * cmf.b;
  }
  // spec: LUMINARIA §3 — normalizada em luminância 1 antes do encode.
  if (!(Y > 0)) return { r: 1, g: 1, b: 1 };
  const x = X / Y;
  const z = Z / Y;
  let r = 3.2406 * x - 1.5372 - 0.4986 * z;
  let g = -0.9689 * x + 1.8758 + 0.0415 * z;
  let b = 0.0557 * x - 0.2040 + 1.0570 * z;
  r = Math.max(0, r);
  g = Math.max(0, g);
  b = Math.max(0, b);
  const luminancia = 0.2126 * r + 0.7152 * g + 0.0722 * b;
  if (!(luminancia > 0)) return { r: 1, g: 1, b: 1 };
  return { r: r / luminancia, g: g / luminancia, b: b / luminancia };
}

/** Encode sRGB exato (EOTF inversa por partes), sem `pow(2.2)`. */
function canalSrgb(c: number): string {
  const v = Math.max(0, Math.min(1, c));
  const codificado = v <= 0.0031308 ? 12.92 * v : 1.055 * v ** (1 / 2.4) - 0.055;
  return Math.round(codificado * 255).toString(16).padStart(2, '0');
}

/** Converte sRGB linear normalizado para o hex `#rrggbb` do contrato (um único encode sRGB). */
export function hexDeCorLinear(cor: CorLinearSrgb): string {
  return `#${canalSrgb(cor.r)}${canalSrgb(cor.g)}${canalSrgb(cor.b)}`;
}

function corDaFonte(cor: FonteDeLuz['cor']): string {
  // `rgb` é direto (já está em sRGB); kelvin passa por Planck → sRGB linear → hex.
  if (cor.modo === 'rgb' && typeof cor.rgb === 'string') return cor.rgb;
  return hexDeCorLinear(corLinearDeKelvin(cor.kelvin ?? 6500));
}

// ───────────────────────── fotometria ─────────────────────────

/** Ângulo sólido de um cone uniforme de abertura total `graus`: 2π(1 − cos(θ/2)). */
function anguloSolidoDoCone(graus: number): number {
  return 2 * Math.PI * (1 - Math.cos((graus * Math.PI) / 360));
}

interface MedidasDeArea { areaM2: number; width: number; height: number }

// units-ok: comentario tecnico de campo em m² do contrato de cena
/** Área emissora em m² e as medidas do contrato em metros (`largura` é o diâmetro em disco e a espessura é 1 cm). */
function medidasDeArea(luz: FonteDeLuz): MedidasDeArea {
  const tamanho = luz.tamanhoMm;
  const largura = (tamanho?.largura ?? 0) / 1000;
  switch (luz.forma ?? 'retangulo') {
    case 'linha':
      return { areaM2: largura * 0.01, width: largura, height: 0.01 };
    case 'disco':
      return { areaM2: Math.PI * (largura / 2) ** 2, width: largura, height: largura };
    case 'esfera': {
      const diametro = (2 * (tamanho?.raio ?? 0)) / 1000;
      return { areaM2: 4 * Math.PI * (diametro / 2) ** 2, width: diametro, height: diametro };
    }
    default: {
      const altura = (tamanho?.altura ?? 0) / 1000;
      return { areaM2: largura * altura, width: largura, height: altura };
    }
  }
}

// units-ok: comentario tecnico sobre unidades do contrato de cena
/** Intensidade na unidade do contrato: cd para pontual/spot, cd/m² para área. */
function intensidadeNaUnidade(luz: FonteDeLuz): number {
  if (luz.tipo === 'spot') {
    // Sem cone informado o feixe vale um hemisfério (θ_ext = 180°); os campos do cone continuam ausentes.
    return luz.fluxoLm / anguloSolidoDoCone(luz.conesGraus?.externo ?? 180);
  }
  if (luz.tipo === 'area') return luz.fluxoLm / (Math.PI * medidasDeArea(luz).areaM2);
  // Pontual e hemisférica: I = Φ/(4π). TODO(E9): hemisférica vira luz de área com perfil próprio no renderizador.
  return luz.fluxoLm / (4 * Math.PI);
}

// ───────────────────────── pose ─────────────────────────

/** `R(rotação)·espelho` sobre um vetor local (Z para cima); o espelho inverte o X local. */
function girarEEspelhar(v: Vec3, componente: ComponenteDeLuz): Vec3 {
  const x = componente.mirrored ? -v.x : v.x;
  const c = Math.cos(componente.rotation);
  const s = Math.sin(componente.rotation);
  return { x: x * c - v.y * s, y: x * s + v.y * c, z: v.z };
}

function normalizar(v: Vec3): Vec3 {
  const comprimento = Math.hypot(v.x, v.y, v.z);
  if (!(comprimento > 1e-9)) return { x: 0, y: 0, z: -1 };
  return { x: v.x / comprimento, y: v.y / comprimento, z: v.z / comprimento };
}

function posicaoDaFonte(luz: FonteDeLuz, componente: ComponenteDeLuz): Vec3 {
  const local = luz.posicaoLocalMm ?? { x: 0, y: 0, z: 0 };
  const girado = girarEEspelhar({ x: local.x / 1000, y: local.y / 1000, z: local.z / 1000 }, componente);
  return { x: girado.x + componente.x, y: girado.y + componente.y, z: girado.z + componente.z };
}

function direcaoDaFonte(luz: FonteDeLuz, componente: ComponenteDeLuz): Vec3 {
  const local = normalizar(luz.direcaoLocal ?? { x: 0, y: 0, z: -1 });
  return normalizar(girarEEspelhar(local, componente));
}

function tipoDaCena(luz: FonteDeLuz): Exclude<SceneLightKind, 'unsupported'> {
  if (luz.tipo === 'spot') return 'spot';
  if (luz.tipo === 'area') return 'area';
  return 'point';
}

// ───────────────────────── conversão ─────────────────────────

function raioLampadaEmMetros(luz: FonteDeLuz, kind: Exclude<SceneLightKind, 'unsupported'>): number {
  const tam = luz.tamanhoMm;
  if (tam?.raio !== undefined && Number.isFinite(tam.raio) && tam.raio > 0) return tam.raio / 1000;
  if (tam?.largura !== undefined && Number.isFinite(tam.largura) && tam.largura > 0) return tam.largura / 2000;
  if (kind === 'spot') return 0.035;
  if (kind === 'area') return 0.05;
  return 0.04;
}

/**
 * Luz de cena de uma instância de família com `luz`, ou `null` se a família não tem luz, o bloco resolvido é inválido
 * ou a instância está desligada (`lightOn: false`). Overrides `luz.*` de `Component.values` entram antes da validação e
 * o dimmer da instância (`lightDimmer`, 0..1) multiplica a intensidade; a instância nunca é alterada.
 */
export function luzDaInstancia(
  componente: ComponenteDeLuz,
  familia: { luz?: FonteDeLuz },
): SceneLightDados | null {
  if (!familia.luz) return null;
  if (!luzDaInstanciaAcesa(componente)) return null;
  const luz = resolverFonteDeLuz(familia, componente.values);
  if (validarFonteDeLuz(luz).length > 0) return null;

  const kind = tipoDaCena(luz);
  const dimmer = dimmerDaLuzDaInstancia(componente);
  const dados: SceneLightDados = {
    id: `luz-${componente.id}`,
    kind,
    position: posicaoDaFonte(luz, componente),
    color: corDaFonte(luz.cor),
    // spec: LUMINARIA §3 — dimmer da instância multiplica a intensidade convertida (ficha W67).
    intensity: intensidadeNaUnidade(luz) * dimmer,
    unit: kind === 'area' ? 'cd/m2' : 'cd',
    castShadow: luz.projetaSombra,
  };
  if (luz.alcanceM !== undefined) dados.range = luz.alcanceM;
  if (kind === 'spot' || kind === 'area') dados.direction = direcaoDaFonte(luz, componente);
  if (kind === 'spot' && luz.conesGraus) {
    dados.innerConeDeg = luz.conesGraus.interno;
    dados.outerConeDeg = luz.conesGraus.externo;
  }
  if (kind === 'area') {
    const medidas = medidasDeArea(luz);
    dados.width = medidas.width;
    dados.height = medidas.height;
  }
  if (luz.ies?.caminho) dados.ies = luz.ies.caminho;
  if (luz.perfil !== undefined) dados.iesProfile = perfilDeLuzParaContrato(luz.perfil);
  if (luz.iesTexto !== undefined) dados.iesData = luz.iesTexto;
  if (luz.lampadaVisivel === true && dimmer > 0) {
    dados.visibleLamp = true;
    dados.lampRadius = raioLampadaEmMetros(luz, kind);
    dados.diffuserColor = luz.corDifusor ?? dados.color;
  }
  return dados;
}
