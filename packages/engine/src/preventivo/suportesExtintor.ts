import { isComponent, type Component, type Id, type Project } from '@hestia/model';
import { resolverComponente } from '../componentes/instancia.ts';
import { notaPreventivo } from './notas.ts';
import type { AvisoPreventivo } from './tipos.ts';

/*
 * SUPORTE DE EXTINTOR (0.3.0): suportes de parede e de piso. O programa CONFERE a altura de instalação `hInst` do extintor
 * apoiado contra as notas editáveis de mínimo e máximo. Códigos: `suporte_extintor_abaixo_do_minimo` e
 * `suporte_extintor_acima_do_maximo` (valor = hInst em mm, limite = nota em mm). Função pura; nunca lança.
 */

export const FAMILIA_SUPORTE_EXTINTOR = 'fam_inc_suporte_extintor';

const numero = (v: unknown): number | undefined => (typeof v === 'number' && Number.isFinite(v) ? v : undefined);

/** Suportes de extintor do nível. */
export function suportesDeExtintorDoNivel(p: Project, nivelId: Id): Component[] {
  return Object.values(p.elements).filter((e): e is Component => isComponent(e) && e.levelId === nivelId && e.familyId === FAMILIA_SUPORTE_EXTINTOR);
}

/** Altura de instalação (mm) do extintor apoiado no suporte: `hInst` resolvido ou gravado na instância. */
function alturaDoSuporte(p: Project, c: Component): number | undefined {
  const env = resolverComponente(p, c).env;
  return numero(env.hInst) ?? numero(c.values?.hInst);
}

/** Confere a altura de instalação dos suportes de extintor do nível. Valores em mm; nunca lança. */
export function verificarSuportesExtintor(p: Project, nivelId: Id): AvisoPreventivo[] {
  const out: AvisoPreventivo[] = [];
  try {
    const suportes = suportesDeExtintorDoNivel(p, nivelId);
    if (suportes.length === 0) return out;
    const min = notaPreventivo(p, 'incendio.suporteExtintor.alturaMin');
    const max = notaPreventivo(p, 'incendio.suporteExtintor.alturaMax');
    for (const c of suportes) {
      const h = alturaDoSuporte(p, c);
      if (h === undefined) continue;
      if (h < min) out.push({ codigo: 'suporte_extintor_abaixo_do_minimo', nivelId, elementId: c.id, valor: h, limite: min });
      if (h > max) out.push({ codigo: 'suporte_extintor_acima_do_maximo', nivelId, elementId: c.id, valor: h, limite: max });
    }
  } catch {
    return out;
  }
  return out;
}
