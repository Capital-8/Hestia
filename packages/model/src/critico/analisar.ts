import type { Lang } from '../i18n.ts';
import type { Id, Project } from '../types.ts';
import { plantaAnalisavel, type EntradaGeometria } from './plantaAnalisavel.ts';
import type { PerfilCritico } from './perfis.ts';
import { PERFIL_PADRAO } from './perfis.ts';
import { TODAS_AS_REGRAS } from './regras/index.ts';
import { FAMILIAS, type FamiliaRegra, type PlantaAnalisavel, type ProblemaCritico, type Regra, type ResultadoAnalise, type Severidade } from './tipos.ts';

/** Peso de cada problema na nota. */
export const PESO_SEVERIDADE: Record<Severidade, number> = { grave: 1, importante: 0.4, observacao: 0.1 };

/** Capacidade de absorção: projetos maiores toleram mais problemas absolutos antes de a nota cair. */
const capacidade = (nAmbientes: number): number => 3 + 0.6 * nAmbientes;

export function notaDe(problemas: readonly ProblemaCritico[], nAmbientes: number): number {
  const soma = problemas.reduce((s, p) => s + PESO_SEVERIDADE[p.nivel], 0);
  let nota = 10 * (1 - Math.min(1, soma / capacidade(nAmbientes)));
  // Defeito que reprova não se dilui em projeto grande; cada um a mais tira um pouco.
  const tetos = problemas.flatMap((p) => (p.tetoNota === undefined ? [] : [p.tetoNota]));
  if (tetos.length > 0) nota = Math.min(nota, Math.max(4, Math.min(...tetos) - 0.3 * (tetos.length - 1)));
  return Math.round(nota * 10) / 10;
}

/** Analisa a planta com o perfil dado. Pura: não altera nada. */
export function analisarPlanta(planta: PlantaAnalisavel, perfil: PerfilCritico = PERFIL_PADRAO, regras: readonly Regra[] = TODAS_AS_REGRAS, lang?: Lang): ResultadoAnalise {
  const ctx = { planta, perfil, ...(lang ? { lang } : {}) };
  const aplicadas = regras.filter((r) => r.aplica(ctx));
  const problemas = aplicadas.flatMap((r) => r.verifica(ctx));
  const ordem: Record<Severidade, number> = { grave: 0, importante: 1, observacao: 2 };
  problemas.sort((a, b) => ordem[a.nivel] - ordem[b.nivel] || a.pavimentoId.localeCompare(b.pavimentoId) || a.regraId.localeCompare(b.regraId));
  const nAmb = planta.pavimentos.reduce((s, p) => s + p.ambientes.length, 0);
  const notasPorFamilia = {} as Record<FamiliaRegra, number | null>;
  for (const f of FAMILIAS) {
    notasPorFamilia[f] = aplicadas.some((r) => r.familia === f) ? notaDe(problemas.filter((p) => p.familia === f), nAmb) : null;
  }
  const porPavimento = planta.pavimentos
    .filter((p) => p.ambientes.length > 0)
    .map((pv) => {
      const meus = problemas.filter((p) => p.pavimentoId === pv.id);
      return {
        pavimentoId: pv.id as Id,
        nome: pv.nome,
        nota: notaDe(meus, pv.ambientes.length),
        grave: meus.filter((p) => p.nivel === 'grave').length,
        importante: meus.filter((p) => p.nivel === 'importante').length,
        observacao: meus.filter((p) => p.nivel === 'observacao').length,
      };
    });
  return { perfilId: perfil.id, problemas, notaGeral: notaDe(problemas, nAmb), notasPorFamilia, porPavimento, regrasAplicadas: aplicadas.map((r) => r.id) };
}

/**
 * Atalho: monta o resumo da planta e analisa. A geometria resolvida (contornos dos ambientes) vem do chamador; no app,
 * o adaptador do motor (`analisarProjetoResolvido`, em @hestia/engine) a calcula.
 */
export function analisarProjeto(p: Project, perfil: PerfilCritico = PERFIL_PADRAO, geo: EntradaGeometria, lang?: Lang): ResultadoAnalise & { planta: PlantaAnalisavel } {
  const planta = plantaAnalisavel(p, geo);
  return { ...analisarPlanta(planta, perfil, TODAS_AS_REGRAS, lang), planta };
}
