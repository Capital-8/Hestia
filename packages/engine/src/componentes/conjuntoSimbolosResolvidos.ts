import type { Component, DesenhoSimbolo, Familia, PrimitivoDesenhoSimbolo, Project } from '@hestia/model';
import { desenhoDaFamilia, type ConjuntoSimbolos } from '@hestia/model';
import type { PrimitivoResolvido, SimboloResolvido } from './corposTipos.ts';
import { resolverFamilia } from './resolver.ts';

/*
 * Conjuntos de símbolos (0.2.9): ponte entre o desenho do usuário (milímetros literais) e o `SimboloResolvido` que o
 * render já consome (metros e radianos). Sem fórmulas e sem estado. No modo `papel`, as medidas do desenho são
 * milímetros de papel e o plano da vista multiplica por N (escala 1:N) para virar milímetro de modelo — imprimir
 * devolve o mesmo tamanho. `null` = a família não tem desenho no conjunto e usa o próprio símbolo.
 */

const mm = (v: number): number => Math.round(v * 1000) / 1000;
const metros = (v: number): number => Math.round(v * 1e6) / 1e6;

/** Fator que leva milímetro do desenho a milímetro de modelo: 1 no modo modelo; N no modo papel. */
export function fatorDoConjunto(conjunto: ConjuntoSimbolos, escalaVista: number | undefined): number {
  if (conjunto.escala !== 'papel') return 1;
  return Number.isFinite(escalaVista) && (escalaVista ?? 0) > 0 ? escalaVista! : 1;
}

function pontosDoResolvido(p: PrimitivoResolvido): Array<[number, number]> {
  switch (p.tipo) {
    case 'linha': return [p.de, p.ate];
    case 'polilinha':
    case 'mascara': return p.pontos;
    case 'circulo':
    case 'arco': return [[p.centro[0] - p.raio, p.centro[1] - p.raio], [p.centro[0] + p.raio, p.centro[1] + p.raio]];
    case 'texto': return [p.posicao];
  }
}

/** Desenho do editor a partir de um símbolo resolvido da família (cópia para editar). */
function desenhoDoSimbolo(simbolo: SimboloResolvido, familiaId: string, nome: string): DesenhoSimbolo {
  const primitivos: PrimitivoDesenhoSimbolo[] = [];
  const graus = (rad: number): number => mm((rad * 180) / Math.PI);
  const ponto = (q: [number, number]): [number, number] => [mm(q[0] * 1000), mm(q[1] * 1000)];
  for (const p of simbolo.primitivos) {
    switch (p.tipo) {
      case 'linha':
        primitivos.push({ tipo: 'linha', de: ponto(p.de), ate: ponto(p.ate) });
        break;
      case 'circulo':
        primitivos.push({ tipo: 'arco', centro: ponto(p.centro), raio: mm(p.raio * 1000), deGraus: 0, ateGraus: 180 });
        primitivos.push({ tipo: 'arco', centro: ponto(p.centro), raio: mm(p.raio * 1000), deGraus: 180, ateGraus: 360 });
        break;
      case 'arco':
        primitivos.push({ tipo: 'arco', centro: ponto(p.centro), raio: mm(p.raio * 1000), deGraus: graus(p.inicioRad), ateGraus: graus(p.fimRad) });
        break;
      case 'polilinha':
      case 'mascara': {
        const pts = p.pontos;
        for (let i = 0; i + 1 < pts.length; i++) primitivos.push({ tipo: 'linha', de: ponto(pts[i]!), ate: ponto(pts[i + 1]!) });
        if ((p.tipo === 'polilinha' && p.fechada) || p.tipo === 'mascara') primitivos.push({ tipo: 'linha', de: ponto(pts[pts.length - 1]!), ate: ponto(pts[0]!) });
        break;
      }
      case 'texto':
        primitivos.push({ tipo: 'texto', posicao: ponto(p.posicao), texto: p.texto, altura: mm(p.altura * 1000) });
        break;
    }
    if (primitivos.length >= 256) break;
  }
  return {
    id: `desenho_${familiaId}`,
    nome,
    vistas: [...simbolo.vistas],
    plano: simbolo.plano,
    primitivos: primitivos.length > 0 ? primitivos : [{ tipo: 'linha', de: [-40, 0], ate: [40, 0] }],
    ...(simbolo.substituiGeometria ? { substituiGeometria: true } : {}),
  };
}

/** Primeiro símbolo da família que serve para a vista pedida (sem instância: usa o tipo padrão da família). */
function simboloDaFamilia(familia: Familia, vista: 'planta' | 'corte' | 'elevacao', plano?: 'xy' | 'xz' | 'yz'): SimboloResolvido | undefined {
  const simbolos = resolverFamilia(familia, {}).simbolos ?? [];
  return simbolos.find((s) => s.vistas.includes(vista) && (plano === undefined || s.plano === plano)) ?? simbolos[0];
}

/**
 * Cópia de um símbolo da família para o editor. Sem símbolo na família devolve `null`. Círculo vira dois arcos e
 * polilinha/máscara viram linhas, porque o editor simples só desenha linhas, arcos e textos.
 */
export function copiarDesenhoDaFamilia(familia: Familia, simboloId?: string): DesenhoSimbolo | null {
  const simbolos = resolverFamilia(familia, {}).simbolos ?? [];
  const simbolo = (simboloId === undefined ? undefined : simbolos.find((s) => s.id === simboloId)) ?? simboloDaFamilia(familia, 'planta', 'xy');
  if (!simbolo) return null;
  return desenhoDoSimbolo(simbolo, familia.id, familia.nome?.trim() || simbolo.nome || familia.id);
}

/** Resolve o desenho do conjunto para o render. `null` = não há desenho próprio (o chamador usa a família). */
export function simbolosDoConjunto(
  p: Pick<Project, 'conjuntosSimbolos'>,
  familiaId: string,
  conjunto: ConjuntoSimbolos,
  escalaVista?: number,
): SimboloResolvido[] | null {
  const d = desenhoDaFamilia(p, conjunto.id, familiaId);
  if (!d) return null;
  return [desenhoParaSimboloResolvido(d, fatorDoConjunto(conjunto, escalaVista))];
}

/** Desenho + fator → `SimboloResolvido` (metros, radianos). Determinístico e sem diagnóstico. */
export function desenhoParaSimboloResolvido(d: DesenhoSimbolo, fator: number): SimboloResolvido {
  const f = Number.isFinite(fator) && fator > 0 ? fator : 1;
  const pt = (q: [number, number]): [number, number] => [metros((q[0] * f) / 1000), metros((q[1] * f) / 1000)];
  const primitivos: PrimitivoResolvido[] = d.primitivos.map((p): PrimitivoResolvido => {
    switch (p.tipo) {
      case 'linha': return { tipo: 'linha', de: pt(p.de), ate: pt(p.ate) };
      case 'arco': return {
        tipo: 'arco',
        centro: pt(p.centro),
        raio: metros((p.raio * f) / 1000),
        inicioRad: (p.deGraus * Math.PI) / 180,
        fimRad: (p.ateGraus * Math.PI) / 180,
      };
      case 'texto': return { tipo: 'texto', posicao: pt(p.posicao), texto: p.texto, altura: metros((p.altura * f) / 1000) };
    }
  });
  return {
    id: d.id,
    nome: d.nome,
    vistas: [...d.vistas],
    plano: d.plano,
    detalhe: null,
    substituiGeometria: d.substituiGeometria === true,
    primitivos,
  };
}

/** Símbolo padrão da família (primeiro de planta ou o primeiro que houver), para a legenda. */
export function simboloDeLegendaDaFamilia(p: Pick<Project, 'componentFamilies'>, familiaId: string): SimboloResolvido | null {
  const familia = p.componentFamilies?.[familiaId];
  if (!familia) return null;
  return simboloDaFamilia(familia, 'planta', 'xy') ?? null;
}

/** Símbolo que a legenda deve desenhar: o do conjunto ativo quando existe; senão, o da família. */
export function simboloAtivoParaLegenda(
  p: Project,
  familiaId: string,
  conjunto: ConjuntoSimbolos,
): SimboloResolvido | null {
  const proprio = simbolosDoConjunto(p, familiaId, conjunto, 1);
  if (proprio && proprio.length > 0) return proprio[0]!;
  return simboloDeLegendaDaFamilia(p, familiaId);
}

/** Símbolos do componente já com o conjunto ativo aplicado (planta). `null` = usar `resolverComponente`. */
export function simbolosDoComponenteNoConjunto(p: Project, c: Component, conjunto: ConjuntoSimbolos, escalaVista?: number): SimboloResolvido[] | null {
  return simbolosDoConjunto(p, c.familyId, conjunto, escalaVista);
}

/** Caixa (em metros) que envolve todos os pontos de um símbolo; `null` quando vazio. */
export function caixaDoSimbolo(simbolo: SimboloResolvido): { minX: number; minY: number; maxX: number; maxY: number } | null {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const p of simbolo.primitivos) {
    for (const [x, y] of pontosDoResolvido(p)) {
      if (!Number.isFinite(x) || !Number.isFinite(y)) continue;
      minX = Math.min(minX, x);
      minY = Math.min(minY, y);
      maxX = Math.max(maxX, x);
      maxY = Math.max(maxY, y);
    }
  }
  return Number.isFinite(minX) ? { minX, minY, maxX, maxY } : null;
}
