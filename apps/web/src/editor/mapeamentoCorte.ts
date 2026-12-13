import type { Vec2 } from '@hestia/geom';
import { planoDaVista, mundoDoPlano, tDoMundo, type PlanoCorte } from '@hestia/tools';
import { screenToWorld, worldToScreen, type Viewport } from '@hestia/render';

/**
 * Mapeamento único tela <-> modelo das vistas de corte e elevação. O desenho trabalha em `(t, z)`: `t` ao longo da
 * linha do corte e `z` a cota absoluta; a planta trabalha em `(x, y)`.
 *
 * A tela usa o `Viewport` da vista (`screenToWorld`/`worldToScreen`, com y da tela invertido) e a parte do modelo é a
 * mesma do pacote `tools` (`@hestia/tools/mapeamentoCorte`), usada pelas ferramentas Porta/Janela, Viga e pelas alças
 * de altura. Nenhuma dessas ferramentas refaz a conta por conta própria.
 */
export interface PontoDaVista {
  /** Distância ao longo da linha do corte (m). */
  t: number;
  /** Cota absoluta (m). */
  z: number;
}

/** Plano da vista ativa a partir da linha `a→b` da `SectionView`. */
export function planoDaVistaDeCorte(view: { a: Vec2; b: Vec2 }): PlanoCorte | null {
  return planoDaVista(view);
}

/** Ponto de tela (px) para o ponto `(t, z)` do desenho. */
export function telaParaModelo(viewport: Viewport, tela: Vec2): PontoDaVista {
  const p = screenToWorld(viewport, tela);
  return { t: p.x, z: p.y };
}

/** Ponto `(t, z)` do desenho para a tela (px). */
export function modeloParaTela(viewport: Viewport, ponto: PontoDaVista): Vec2 {
  return worldToScreen(viewport, { x: ponto.t, y: ponto.z });
}

/** Ponto de tela (px) para o ponto `(t, z)` no formato de `Vec2` do desenho (`x = t`, `y = z`). */
export function telaParaDesenho(viewport: Viewport, tela: Vec2): Vec2 {
  const p = telaParaModelo(viewport, tela);
  return { x: p.t, y: p.z };
}

/** Ponto do plano da vista em planta (o `z` do desenho não entra: a planta só tem x e y). */
export function telaParaPlanta(view: { a: Vec2; b: Vec2 }, viewport: Viewport, tela: Vec2): Vec2 | null {
  const plano = planoDaVista(view);
  return plano ? mundoDoPlano(plano, telaParaModelo(viewport, tela).t) : null;
}

/** `t` do desenho para um ponto de planta, no plano da vista. */
export function plantaParaT(view: { a: Vec2; b: Vec2 }, ponto: Vec2): number | null {
  const plano = planoDaVista(view);
  return plano ? tDoMundo(plano, ponto) : null;
}
