import { pegadaDoComponente } from '@hestia/engine';
import { coresPorComponente, listarQuadros, vaDoPonto, type Component, type EtiquetasMep, type Lang, type Project } from '@hestia/model';
import { fmtNumLang } from '../i18n.ts';
import { FONTE_ETIQUETA_MM, PRIORIDADE_ETIQUETA, separadorDecimalDoIdioma, type EtiquetaMep } from './planEtiquetasMep.ts';
import type { FillOp, StrokeOp } from './types.ts';

/*
 * Destaque por circuito elétrico na planta (ficha C4): cada componente que pertence a um circuito ganha um véu e um contorno na
 * cor do circuito, por cima do desenho normal. Sem circuitos no projeto não gera nada (custo zero para os demais projetos).
 */

/** Véu e contorno na cor do circuito para os componentes visíveis do nível. */
export function destaquesDeCircuitos(p: Project, levelId: string, hidden: ReadonlySet<string> | undefined): { fills: FillOp[]; strokes: StrokeOp[] } {
  const fills: FillOp[] = [];
  const strokes: StrokeOp[] = [];
  if (!p.circuitosEletricos) return { fills, strokes };
  for (const [id, cor] of coresPorComponente(p)) {
    const e = p.elements[id];
    if (e?.kind !== 'component' || e.levelId !== levelId || hidden?.has(id)) continue;
    const pegada = pegadaDoComponente(p, e);
    if (pegada.length === 0) continue;
    fills.push({ polygons: pegada, color: cor, alpha: 0.35 });
    for (const poly of pegada) for (const ring of poly) strokes.push({ pts: ring, closed: true, widthPx: 2.5, color: cor, alpha: 1 });
  }
  return { fills, strokes };
}

/** Texto da potência considerada do ponto ('100 VA'), com o separador decimal do idioma. */
export function textoEtiquetaPotencia(va: number, lang: Lang): string {
  const casas = Number.isInteger(va) ? 0 : 2;
  const bruto = fmtNumLang(va, casas, separadorDecimalDoIdioma(lang));
  const texto = casas === 0 ? bruto : bruto.replace(/([.,]\d*?)0+$/, '$1').replace(/[.,]$/, '');
  return `${texto} VA`;
}

/** Cache do texto de circuito/potência por instância e ponto: mover, inserir ou apagar outro ponto reaproveita os demais. */
interface EntradaCircuitoCache {
  lang: Lang;
  circuito: WeakMap<object, { fonte: string; texto: string; cor: string }>;
  potencia: WeakMap<object, { fonte: string; texto: string | null; cor: string }>;
}
const CACHE_CIRCUITO = new WeakMap<Component, EntradaCircuitoCache>();
const estatisticasCircuito = { calculos: 0, acertos: 0 };

/** Contadores para os testes de fluidez: decisões de circuito/potência calculadas e reaproveitadas do cache. */
export function estatisticasEtiquetasCircuito(): { calculos: number; acertos: number } {
  return { ...estatisticasCircuito };
}

export function zerarEstatisticasEtiquetasCircuito(): void {
  estatisticasCircuito.calculos = 0;
  estatisticasCircuito.acertos = 0;
}

function cacheDoCircuito(e: Component, lang: Lang): EntradaCircuitoCache {
  const guardado = CACHE_CIRCUITO.get(e);
  if (guardado && guardado.lang === lang) return guardado;
  const novo: EntradaCircuitoCache = { lang, circuito: new WeakMap(), potencia: new WeakMap() };
  CACHE_CIRCUITO.set(e, novo);
  return novo;
}

/**
 * Etiquetas de circuito (C1, na cor do circuito, em cada ponto), de potência considerada ('100 VA') e de quadro (nome e
 * quantidade de circuitos), ficha F8. Ponto oculto pela disciplina não etiqueta; potência zero não etiqueta. Sem as
 * categorias ligadas, não gera nada.
 */
export function etiquetasDeCircuitos(
  p: Project,
  levelId: string,
  hidden: ReadonlySet<string> | undefined,
  escala: number,
  cfg: Pick<EtiquetasMep, 'circuito' | 'quadro' | 'potencia'>,
  lang: Lang = p.lang ?? 'pt',
): EtiquetaMep[] {
  const out: EtiquetaMep[] = [];
  const circuitos = p.circuitosEletricos;
  if (!circuitos) return out;
  const visivel = (id: string): boolean => {
    const e = p.elements[id];
    return e?.kind === 'component' && e.levelId === levelId && !hidden?.has(id);
  };
  if (cfg.circuito) {
    for (const c of Object.values(circuitos)) {
      for (const pt of c.pontos) {
        const e = p.elements[pt.componenteId];
        if (e?.kind !== 'component' || !visivel(e.id)) continue;
        const cache = cacheDoCircuito(e, lang);
        const fonte = `${c.id}|${c.nome}|${c.cor}`;
        let dados = cache.circuito.get(pt);
        if (dados && dados.fonte === fonte) estatisticasCircuito.acertos += 1;
        else {
          estatisticasCircuito.calculos += 1;
          dados = { fonte, texto: c.nome, cor: c.cor };
          cache.circuito.set(pt, dados);
        }
        const label = { at: { x: e.x, y: e.y }, text: dados.texto, color: dados.cor, bold: true, center: true, tone: 'info' as const, papel: { escala, fontMm: FONTE_ETIQUETA_MM, desvio: { mm: 2, ux: 0.7, uy: -0.7 } } };
        out.push({ label, prioridade: PRIORIDADE_ETIQUETA.circuito, componenteId: e.id, campo: 'circuito' });
      }
    }
  }
  if (cfg.potencia) {
    for (const c of Object.values(circuitos)) {
      for (const pt of c.pontos) {
        const e = p.elements[pt.componenteId];
        if (e?.kind !== 'component' || !visivel(e.id)) continue;
        const cache = cacheDoCircuito(e, lang);
        const fonte = `${c.id}|${c.cor}|${pt.componenteId}|${pt.potenciaVA}|${pt.fator ?? ''}`;
        let dados = cache.potencia.get(pt);
        if (dados && dados.fonte === fonte) estatisticasCircuito.acertos += 1;
        else {
          estatisticasCircuito.calculos += 1;
          const va = vaDoPonto(pt);
          const texto = Number.isFinite(va) && va > 0 ? textoEtiquetaPotencia(va, lang) : null;
          dados = { fonte, texto, cor: c.cor };
          cache.potencia.set(pt, dados);
        }
        if (dados.texto === null) continue;
        const label = { at: { x: e.x, y: e.y }, text: dados.texto, color: dados.cor, center: true, tone: 'soft' as const, papel: { escala, fontMm: FONTE_ETIQUETA_MM, desvio: { mm: 2, ux: 0.7, uy: 0.7 } } };
        out.push({ label, prioridade: PRIORIDADE_ETIQUETA.potencia, componenteId: e.id, campo: 'potencia' });
      }
    }
  }
  if (cfg.quadro) {
    for (const q of listarQuadros(p)) {
      if (!visivel(q.componente.id)) continue;
      const n = Object.values(circuitos).filter((c) => c.quadroId === q.id).length;
      const texto = `${q.nome} · ${n} ${n === 1 ? 'circuito' : 'circuitos'}`;
      const label = { at: { x: q.componente.x, y: q.componente.y }, text: texto, bold: true, center: true, tone: 'accent' as const, papel: { escala, fontMm: FONTE_ETIQUETA_MM + 0.5, desvio: { mm: 3, ux: 0, uy: -1 } } };
      out.push({ label, prioridade: PRIORIDADE_ETIQUETA.quadro, componenteId: q.componente.id, campo: 'quadro' });
    }
  }
  return out;
}
