import { conferirCorrecao, diagnosticarRede, planejarCorrecao, type Diagnostico } from '@hestia/engine';
import { ProjectStore, type Id, type Project } from '@hestia/model';
import type { ToolEnv } from './types.ts';

/*
 * Aplicação da correção guiada dos avisos da Verificar rede (fase 4, ficha F10). `planejarCorrecao` (engine, pura) devolve o plano; aqui
 * ele é ENSAIADO num projeto descartável (`conferirCorrecao`: o aviso some e nenhum defeito de conexão novo aparece; rede pior = não grava e
 * devolve o motivo) e gravado numa única transação (um passo de desfazer por correção). É o equivalente de `aplicarPlanoTrecho` para
 * planos que já vêm só com comandos, e que a interface usa sem ter um `ToolEnv` inteiro.
 */

export type AmbienteCorrecao = Pick<ToolEnv, 'project' | 'exec' | 'transaction'>;

export type ResultadoCorrecaoAplicada =
  | { ok: true; descricao: string; alertas: string[] }
  | { ok: false; motivo: string; tracar?: { componentId: Id; ligacaoId: string } };

/** Corrige um aviso: planeja, ensaia e grava em UM passo de desfazer. Sem correção segura devolve o motivo e não grava nada. */
export function corrigirAviso(env: AmbienteCorrecao, d: Diagnostico): ResultadoCorrecaoAplicada {
  const r = planejarCorrecao(env.project(), d);
  if (!r.ok) return r;
  const falha = conferirCorrecao(env.project(), r.plano.comandos, d);
  if (falha !== null) return { ok: false, motivo: `A rede ficaria pior: ${falha}.` };
  env.transaction(`Corrigir: ${r.plano.descricao}`, () => {
    for (const c of r.plano.comandos) env.exec(c);
  });
  return { ok: true, descricao: r.plano.descricao, alertas: r.plano.alertas };
}

export interface ResumoCorrigirTudo {
  corrigidos: number;
  /** Avisos que ficaram sem correção automática (inclui as correções que pedem decisão do usuário). */
  semCorrecao: number;
  avisosAntes: number;
  avisosDepois: number;
  /** `true` se parou porque a próxima correção aumentaria o número de avisos. */
  parou: boolean;
  descricoes: string[];
}

const chave = (d: Diagnostico): string => `${d.codigo}|${d.elementId}|${d.ligacaoId ?? ''}|${d.outroId ?? ''}|${d.circuitoId ?? ''}`;

/** Projeto depois do plano (ensaio), para contar os avisos sem gravar. */
function depoisDe(p: Project, comandos: Parameters<ProjectStore['exec']>[0][]): number | null {
  const s = new ProjectStore(p);
  try {
    for (const c of comandos) s.exec(c);
    return diagnosticarRede(s.project).length;
  } catch {
    return null;
  }
}

/**
 * Corrige em sequência tudo o que tem correção automática segura (planos `automatico`; tampão, ligação desfeita e peça removida ficam de
 * fora, pedem decisão). Recalcula o diagnóstico a cada correção (uma transação por correção) e PARA se a próxima correção aumentaria o
 * número de avisos. Cada aviso é tentado uma vez (o que a correção recusa não entra em laço).
 */
export function corrigirTudoSeguro(env: AmbienteCorrecao): ResumoCorrigirTudo {
  const avisosAntes = diagnosticarRede(env.project()).length;
  const tentados = new Set<string>();
  const descricoes: string[] = [];
  let parou = false;
  for (let i = 0; i < avisosAntes * 2 + 5 && !parou; i++) {
    const p = env.project();
    const lista = diagnosticarRede(p);
    let feito = false;
    for (const d of lista) {
      if (tentados.has(chave(d))) continue;
      tentados.add(chave(d));
      const r = planejarCorrecao(p, d);
      if (!r.ok || !r.plano.automatico || conferirCorrecao(p, r.plano.comandos, d) !== null) continue;
      const n = depoisDe(p, r.plano.comandos);
      if (n === null) continue;
      if (n > lista.length) {
        parou = true;
        break;
      }
      env.transaction(`Corrigir: ${r.plano.descricao}`, () => {
        for (const c of r.plano.comandos) env.exec(c);
      });
      descricoes.push(r.plano.descricao);
      feito = true;
      break;
    }
    if (!feito) break;
  }
  const depois = diagnosticarRede(env.project());
  const semCorrecao = depois.filter((d) => { const r = planejarCorrecao(env.project(), d); return !r.ok || !r.plano.automatico; }).length;
  return { corrigidos: descricoes.length, semCorrecao, avisosAntes, avisosDepois: depois.length, parou, descricoes };
}
