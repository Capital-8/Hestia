/**
 * Consulta `projeto.criticar`: executa a análise arquitetônica multi-pavimento pelo motor resolvido
 * (`analisarProjetoResolvido`) e devolve nota geral, resumo por pavimento e lista priorizada de achados.
 */

import type { ActionContext, ActionDef, ActionResult, JsonValue } from '@hestia/action-api';
import { analisarProjetoResolvido } from '@hestia/engine';
import { PERFIL_PADRAO, TODAS_AS_REGRAS, type Project, notaArquitetonicaDoProjeto } from '@hestia/model';

const MAX_ACHADOS_RESPOSTA = 40;
const TITULO_POR_REGRA = new Map(TODAS_AS_REGRAS.map((r) => [r.id, r.titulo]));

function lerProjeto(ctx: ActionContext): Project {
  return ctx.read() as unknown as Project;
}

/** Projeto vazio: não há o que elogiar — nota zero e um achado grave. */
function semConstrucao(lang: Project['lang']): JsonValue {
  const regra = TODAS_AS_REGRAS.find((r) => r.id === 'constr.sem_construcao')!;
  const pt = (lang ?? 'pt') === 'pt';
  const achado = {
    regraId: regra.id,
    familia: regra.familia,
    nivel: regra.nivelPadrao,
    titulo: regra.titulo,
    mensagem: pt ? 'O projeto não tem construção para avaliar: nenhuma parede, laje ou estrutura.' : 'The project has no construction to review: no walls, slabs or structure.',
    sugestao: pt ? 'Criar a casa (casa.criar ou sobrado.criar) antes de avaliar.' : 'Create the house (casa.criar or sobrado.criar) before reviewing.',
    elementoIds: [],
  };
  return { notaGeral: 0, grave: 1, importante: 0, observacao: 0, porPavimento: [], achados: [achado] };
}

export const criticoQueryAction: ActionDef = {
  id: 'projeto.criticar',
  group: 'query',
  title: { pt: 'Avaliação arquitetônica do projeto', en: 'Project architectural review' },
  description: {
    pt: 'Analisa planta e ligações entre pavimentos com o crítico arquitetônico, devolvendo nota geral, resumo por pavimento e achados acionáveis.',
    en: 'Analyzes plan and multi-floor links using the architectural critic, returning overall score, floor summaries and actionable findings.',
  },
  headless: true,
  mutates: false,
  run(ctx): ActionResult {
    const p = lerProjeto(ctx);
    if (!Object.values(p.elements).some((e) => e.kind === 'wall' || e.kind === 'slab' || e.kind === 'column' || e.kind === 'beam' || e.kind === 'roof' || e.kind === 'floor')) {
      return { result: semConstrucao(p.lang) };
    }
    const res = analisarProjetoResolvido(p, PERFIL_PADRAO, p.lang, { construtivo: true });
    // Os achados construtivos graves entram sempre no relatório (mesmo em projeto grande com muitos outros achados).
    const construtivosGraves = res.problemas.filter((prob) => prob.familia === 'construtivo' && prob.nivel === 'grave');
    const restantes = res.problemas.filter((prob) => !construtivosGraves.includes(prob));
    const selecionados = [...construtivosGraves, ...restantes].slice(0, MAX_ACHADOS_RESPOSTA);
    const achados = selecionados.map((prob) => ({
      regraId: prob.regraId,
      familia: prob.familia,
      nivel: prob.nivel,
      pavimentoId: prob.pavimentoId,
      pavimentoNome: prob.pavimentoNome,
      titulo: TITULO_POR_REGRA.get(prob.regraId) ?? prob.regraId,
      mensagem: prob.mensagem,
      sugestao: prob.sugestao,
      elementoIds: prob.elementoIds,
    }));

    // Moradias ganham também a nota arquitetônica, com as medidas que a justificam.
    const arquitetura = notaArquitetonicaDoProjeto(p, res.planta);
    const resultado = {
      notaGeral: res.notaGeral,
      ...(arquitetura
        ? { arquitetura: { nota: arquitetura.nota, itens: arquitetura.itens, medidas: arquitetura.medidas, achados: arquitetura.achados.slice(0, 12).map((a) => a.texto) } }
        : {}),
      grave: res.problemas.filter((x) => x.nivel === 'grave').length,
      importante: res.problemas.filter((x) => x.nivel === 'importante').length,
      observacao: res.problemas.filter((x) => x.nivel === 'observacao').length,
      porPavimento: res.porPavimento.map((pv) => ({
        pavimentoId: pv.pavimentoId,
        nome: pv.nome,
        nota: pv.nota,
        grave: pv.grave,
        importante: pv.importante,
        observacao: pv.observacao,
      })),
      achados,
    };

    return { result: resultado as unknown as JsonValue };
  },
};
