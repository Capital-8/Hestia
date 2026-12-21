/**
 * Consulta `projeto.criticar`: executa a análise arquitetônica multi-pavimento pelo motor resolvido
 * (`analisarProjetoResolvido`) e devolve nota geral, resumo por pavimento e lista priorizada de achados.
 */

import type { ActionContext, ActionDef, ActionResult, JsonValue } from '@hestia/action-api';
import { analisarProjetoResolvido } from '@hestia/engine';
import { PERFIL_PADRAO, TODAS_AS_REGRAS, type Project } from '@hestia/model';

const MAX_ACHADOS_RESPOSTA = 40;
const TITULO_POR_REGRA = new Map(TODAS_AS_REGRAS.map((r) => [r.id, r.titulo]));

function lerProjeto(ctx: ActionContext): Project {
  return ctx.read() as unknown as Project;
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

    const resultado = {
      notaGeral: res.notaGeral,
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
