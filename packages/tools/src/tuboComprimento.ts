import type { Id, Project } from '@hestia/model';
import { vizinhoDaPonta, planoVazio, bloqueio, planejarPonta, problemasNovos, projetoCom, type PlanoTrecho, type V3 } from './tuboPegadoresPlano.ts';
import { trechoDoProjeto } from './tuboTrecho.ts';
import type { ToolEnv } from './types.ts';

/*
 * Comprimento digitável do trecho (ficha F6a, PARTE 2): o campo `L` do painel de propriedades do tubo ou eletroduto selecionado estica
 * (ou encurta) UMA ponta ao longo do eixo atual. A ponta é a que a pessoa pede (`fim`, a mesma que o pegador move); sem pedido, a
 * ponta livre; com as duas livres ou as duas ligadas, a ponta B. A ponta ligada a uma conexão leva a conexão junto (planejador da F4).
 */

/** Ponta que o campo de comprimento move quando a pessoa não escolheu: a livre; senão a B. */
export function pontaDoComprimento(p: Project, id: Id): 'a' | 'b' {
  const t = trechoDoProjeto(p, id);
  if (!t) return 'b';
  const livreB = vizinhoDaPonta(p, t.tubo.c, t.tubo.idB) === undefined;
  const livreA = vizinhoDaPonta(p, t.tubo.c, t.tubo.idA) === undefined;
  return !livreB && livreA ? 'a' : 'b';
}

/** Plano de levar o trecho `id` ao comprimento `mm` esticando a ponta `fim` ao longo do eixo. */
export function planejarComprimento(p: Project, id: Id, mm: number, fim?: 'a' | 'b'): PlanoTrecho {
  const t = trechoDoProjeto(p, id);
  if (!t) return planoVazio();
  if (!(mm > 0)) return bloqueio('O comprimento precisa ser maior que zero.', null, t.a, t.b);
  const f = fim ?? pontaDoComprimento(p, id);
  const fixa: V3 = f === 'a' ? t.b : t.a;
  const E: V3 = f === 'a' ? t.a : t.b;
  const eixo: V3 = [E[0] - fixa[0], E[1] - fixa[1], E[2] - fixa[2]];
  const n = Math.hypot(...eixo);
  if (n < 1e-9) return bloqueio('O trecho não tem direção para esticar.', null, t.a, t.b);
  const atual = n * 1000;
  if (Math.abs(atual - mm) < 0.5) return planoVazio();
  const k = mm / 1000 / n;
  const dest: V3 = [fixa[0] + eixo[0] * k, fixa[1] + eixo[1] * k, fixa[2] + eixo[2] * k];
  return planejarPonta(p, id, f, { x: dest[0], y: dest[1] }, { cota: dest[2] });
}

/** O componente `id` é um trecho reto de tubo ou eletroduto (o campo de comprimento só age nele). */
export const ehTrechoDeTubo = (p: Project, id: Id): boolean => trechoDoProjeto(p, id) !== null;

export type AmbienteComprimento = Pick<ToolEnv, 'project' | 'exec' | 'transaction'>;
export type ResultadoComprimento = { ok: true; mensagens: string[] } | { ok: false; motivo: string };

/** Planeja, ensaia (rede sem afastada, incompatível ou colada a mais) e grava em UM passo de desfazer. */
export function aplicarComprimento(env: AmbienteComprimento, id: Id, mm: number, fim?: 'a' | 'b'): ResultadoComprimento {
  const antes = env.project();
  const plano = planejarComprimento(antes, id, mm, fim);
  if (plano.bloqueado !== undefined) return { ok: false, motivo: plano.bloqueado + (plano.sugestao ? ' ' + plano.sugestao : '') };
  if (plano.comandos.length === 0) return { ok: true, mensagens: [] };
  const ens = projetoCom(antes, plano.comandos);
  if (ens.p === null) return { ok: false, motivo: ens.erro };
  const novos = problemasNovos(antes, ens.p);
  if (novos.length > 0) return { ok: false, motivo: `A rede ficaria com problema: ${novos[0]}` };
  env.transaction('Alterar comprimento do trecho', () => {
    for (const c of plano.comandos) env.exec(c);
  });
  return { ok: true, mensagens: plano.alertas.map((a) => a.motivo) };
}
