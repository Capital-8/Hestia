import type { Valor } from './familia/tipos.ts';
import { isComponent, type Component, type Id, type Project } from './types.ts';
import { wallThicknessOf } from './wallType.ts';
import { wallsOnLevel } from './queries.ts';
import { valoresComTipicosDoQuadro } from './quadroModulos.ts';

/*
 * Porta articulada do quadro de distribuição (0.3.1, ficha elet-quadro-porta): leitura dos parâmetros da
 * instância, ângulo efetivo da porta (0 = fechada; `mostrarInterior` continua abrindo a porta como antes), e uma
 * verificação simples de colisão do giro da porta com paredes do mesmo nível e com o piso. As medidas em mm vêm dos
 * parâmetros editáveis da família; o teste de colisão é uma aproximação plana (sem bloquear a edição).
 */

export const ANGULO_PORTA_QUADRO_MAX = 120;
/** Abertura usada pelo botão de um clique e pelo legado `mostrarInterior` (graus). */
export const ANGULO_PORTA_ABERTA_PADRAO = 90;

export type LadoDobradicaQuadro = 'esquerda' | 'direita';

export interface ValoresPortaQuadro {
  anguloPorta: number;
  /** Ângulo que a geometria usa: 0 fechada; `mostrarInterior` com ângulo 0 abre 90°. */
  anguloEfetivo: number;
  ladoDobradica: LadoDobradicaQuadro;
  portaTransparente: boolean;
  mostrarInterior: boolean;
  L: number;
  A: number;
  P: number;
}

function valorBruto(p: Project, c: Component, id: string): Valor | undefined {
  const familia = p.componentFamilies?.[c.familyId];
  const tipo = familia?.tipos.find((x) => x.id === (c.typeId ?? familia.tipoPadrao));
  return c.values?.[id] ?? tipo?.valores[id] ?? familia?.parametros.find((x) => x.id === id)?.padrao;
}

function numero(p: Project, c: Component, id: string, padrao: number): number {
  const bruto = valorBruto(p, c, id);
  const n = typeof bruto === 'number' ? bruto : Number(bruto);
  return Number.isFinite(n) ? n : padrao;
}

function texto(p: Project, c: Component, id: string): string {
  const bruto = valorBruto(p, c, id);
  return typeof bruto === 'string' ? bruto : '';
}

function booleano(p: Project, c: Component, id: string, padrao: boolean): boolean {
  const bruto = valorBruto(p, c, id);
  return typeof bruto === 'boolean' ? bruto : padrao;
}

/** Valores da porta do quadro lidos da instância, do tipo ou do padrão da família. */
export function valoresDaPortaDoQuadro(p: Project, c: Component): ValoresPortaQuadro {
  const mostrarInterior = booleano(p, c, 'mostrarInterior', false);
  const anguloPorta = Math.min(ANGULO_PORTA_QUADRO_MAX, Math.max(0, numero(p, c, 'anguloPorta', 0)));
  const ladoDobradica: LadoDobradicaQuadro = texto(p, c, 'ladoDobradica') === 'direita' ? 'direita' : 'esquerda';
  const anguloEfetivo = anguloPorta > 0 ? anguloPorta : mostrarInterior ? ANGULO_PORTA_ABERTA_PADRAO : 0;
  const familia = p.componentFamilies?.[c.familyId];
  const tipicos = familia ? valoresComTipicosDoQuadro(familia, { typeId: c.typeId, values: c.values }) : c.values;
  const dim = (id: 'L' | 'A' | 'P', padrao: number): number => {
    const bruto = tipicos?.[id] ?? valorBruto(p, c, id);
    const n = typeof bruto === 'number' ? bruto : Number(bruto);
    return Number.isFinite(n) ? n : padrao;
  };
  return {
    anguloPorta,
    anguloEfetivo,
    ladoDobradica,
    portaTransparente: booleano(p, c, 'portaTransparente', false),
    mostrarInterior,
    L: dim('L', 400),
    A: dim('A', 500),
    P: dim('P', 120),
  };
}

type P2 = { x: number; y: number };

function pontoLocalNoMundo(c: Pick<Component, 'x' | 'y' | 'rotation' | 'mirrored'>, p: P2): P2 {
  const lx = c.mirrored ? -p.x : p.x;
  const cos = Math.cos(c.rotation);
  const sen = Math.sin(c.rotation);
  return { x: c.x + lx * cos - p.y * sen, y: c.y + lx * sen + p.y * cos };
}

function pontoDoMundoNoLocal(c: Pick<Component, 'x' | 'y' | 'rotation' | 'mirrored'>, p: P2): P2 {
  const dx = p.x - c.x;
  const dy = p.y - c.y;
  const cos = Math.cos(-c.rotation);
  const sen = Math.sin(-c.rotation);
  let lx = dx * cos - dy * sen;
  const ly = dx * sen + dy * cos;
  if (c.mirrored) lx = -lx;
  return { x: lx, y: ly };
}

function pontoSegDist(q: P2, a: P2, b: P2): number {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const l2 = dx * dx + dy * dy;
  const t = l2 <= 1e-18 ? 0 : Math.max(0, Math.min(1, ((q.x - a.x) * dx + (q.y - a.y) * dy) / l2));
  return Math.hypot(q.x - (a.x + t * dx), q.y - (a.y + t * dy));
}

function segSegDist(a1: P2, a2: P2, b1: P2, b2: P2): number {
  const cruza = (u1: P2, u2: P2, v1: P2, v2: P2): boolean => {
    const d = (u2.x - u1.x) * (v2.y - v1.y) - (u2.y - u1.y) * (v2.x - v1.x);
    if (Math.abs(d) < 1e-15) return false;
    const t = ((v1.x - u1.x) * (v2.y - v1.y) - (v1.y - u1.y) * (v2.x - v1.x)) / d;
    const s = ((v1.x - u1.x) * (u2.y - u1.y) - (v1.y - u1.y) * (u2.x - u1.x)) / d;
    return t >= 0 && t <= 1 && s >= 0 && s <= 1;
  };
  if (cruza(a1, a2, b1, b2)) return 0;
  return Math.min(pontoSegDist(a1, b1, b2), pontoSegDist(a2, b1, b2), pontoSegDist(b1, a1, a2), pontoSegDist(b2, a1, a2));
}

export interface ColisaoPortaQuadro {
  colide: boolean;
  motivo: 'parede' | 'piso' | null;
  paredeId?: Id;
}

/**
 * Colisão simples do giro da porta: verifica se algum raio do leque aberto (de 0 ao ângulo efetivo, com o raio igual à
 * largura da porta) penetra a espessura de uma parede do mesmo nível, ou se o quadro está abaixo do piso. Não altera o
 * projeto e não bloqueia: alimenta só o aviso do painel.
 */
export function colisaoDaPortaDoQuadro(p: Project, c: Component): ColisaoPortaQuadro {
  const v = valoresDaPortaDoQuadro(p, c);
  if (v.anguloEfetivo <= 0.01) return { colide: false, motivo: null };
  if (c.z < -1e-4) return { colide: true, motivo: 'piso' };
  const L = Math.max(1, v.L) / 1000;
  const hx = v.ladoDobradica === 'direita' ? L : 0;
  const sx = v.ladoDobradica === 'direita' ? -1 : 1;
  const ang = (Math.min(ANGULO_PORTA_QUADRO_MAX, v.anguloEfetivo) * Math.PI) / 180;
  const passos = Math.max(6, Math.ceil((ang * 180) / Math.PI / 4));
  const origemMundo = pontoLocalNoMundo(c, { x: hx, y: 0 });
  const raios: Array<[P2, P2]> = [];
  for (let i = 1; i <= passos; i++) {
    const a = (ang * i) / passos;
    const local: P2 = { x: hx + sx * Math.cos(a) * L, y: -Math.sin(a) * L };
    raios.push([origemMundo, pontoLocalNoMundo(c, local)]);
  }
  for (const w of wallsOnLevel(p, c.levelId)) {
    const tipo = p.wallTypes[w.typeId] ?? p.wallTypes[p.defaults.wallTypeId];
    if (!tipo) continue;
    const meia = Math.max(0.001, wallThicknessOf(tipo) / 2);
    const a = pontoDoMundoNoLocal(c, { x: w.a.x, y: w.a.y });
    const b = pontoDoMundoNoLocal(c, { x: w.b.x, y: w.b.y });
    for (const [r1, r2] of raios) {
      if (segSegDist(r1, r2, a, b) <= meia - 1e-4) return { colide: true, motivo: 'parede', paredeId: w.id };
    }
  }
  return { colide: false, motivo: null };
}

/** O elemento é um componente de quadro de distribuição (tem os parâmetros da porta)? */
export function ehComponenteQuadroPorta(p: Pick<Project, 'componentFamilies'>, c: Pick<Component, 'familyId'>): boolean {
  const f = p.componentFamilies?.[c.familyId];
  return !!f && f.parametros.some((x) => x.id === 'anguloPorta');
}

/** Conveniência para o duplo clique: só age quando o id é um componente de quadro com porta articulada. */
export function componenteDaPortaPorId(p: Project, id: Id): Component | null {
  const e = p.elements[id];
  return isComponent(e) && ehComponenteQuadroPorta(p, e) ? e : null;
}

const PARAMETROS_DO_ESPELHO = new Set(['anguloEspelho', 'ladoEspelho', 'espelhoInterno']);
/** Corpos da tampa interna retirada e da fiação decorativa fixa que só aparecia com ela aberta. */
const CORPO_DO_ESPELHO = /^(espelho(Recortes|Janela\w+|Moldura\w+)|fiacao[123])$/;

/**
 * O quadro não tem mais espelho (tampa interna): projetos salvos antes carregam a cópia antiga da família, da qual se
 * tiram os parâmetros e os corpos dele. Os valores já gravados nas instâncias ficam e são ignorados. Idempotente.
 */
export function retirarEspelhoDosQuadros(p: Project): Project {
  const familias = p.componentFamilies;
  if (!familias) return p;
  let mudou = false;
  const saida: NonNullable<Project['componentFamilies']> = {};
  for (const [id, f] of Object.entries(familias)) {
    saida[id] = f;
    if (!f?.parametros?.some((x) => x.id === 'anguloPorta')) continue;
    if (!f.parametros.some((x) => PARAMETROS_DO_ESPELHO.has(x.id)) && !f.corpos?.some((c) => CORPO_DO_ESPELHO.test(c.id))) continue;
    mudou = true;
    saida[id] = {
      ...f,
      parametros: f.parametros.filter((x) => !PARAMETROS_DO_ESPELHO.has(x.id)),
      ...(f.corpos ? { corpos: f.corpos.filter((c) => !CORPO_DO_ESPELHO.test(c.id)) } : {}),
    };
  }
  return mudou ? { ...p, componentFamilies: saida } : p;
}
