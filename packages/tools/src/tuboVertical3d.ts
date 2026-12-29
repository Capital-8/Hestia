import { ligacoesDoComponenteNoMundo, resolverComponente, tipoSemConexoes } from '@hestia/engine';
import { isComponent, type Id, type Project } from '@hestia/model';
import { ehFamiliaDeTrechoDeTubo } from './tuboApoio.ts';
import { paraAbsoluto } from './quadroZ.ts';
import { langOf, t as translate } from './i18n.ts';
import type { PontoTubo } from './tuboGeometria.ts';
import { ferramentaDeRota, regrasDoTrecho, trechoDoProjeto } from './tuboTrecho.ts';
import type { ToolEnv } from './types.ts';

/*
 * Alça vertical no 3D: a partir de uma ponta livre de um trecho de tubo ou eletroduto, estender na vertical (Z) gera o joelho do
 * tipo e o trecho vertical pelo MESMO motor do traçado (`TuboTool.gravarRota`: planoSemDerivacao/planejarPrumada), com as
 * peças do tipo inseridas igual à planta. `pontoLocal` fica no quadro do nível do tubo (z relativo ao nível); o z absoluto é
 * derivado por `paraAbsoluto` (ver `quadroZ.ts`).
 */

export interface PontaLivre3d {
  componentId: Id;
  ligacaoId: string;
  pontoLocal: [number, number, number];
  pontoAbs: [number, number, number];
  direcao: [number, number, number];
  nivelId: Id;
}

/** Pontas livres (ligações abertas) de um trecho de tubo/eletroduto, no quadro do nível do trecho e em z absoluto. */
export function pontasLivresDoTrecho3d(p: Project, componentId: Id): PontaLivre3d[] {
  const c = p.elements[componentId];
  if (!isComponent(c)) return [];
  const fam = p.componentFamilies?.[c.familyId];
  if (!fam || !ehFamiliaDeTrechoDeTubo(fam)) return [];
  const res = resolverComponente(p, c);
  const out: PontaLivre3d[] = [];
  for (const l of ligacoesDoComponenteNoMundo(res, c)) {
    if (c.ligacoes?.[l.id] !== undefined) continue;
    const ponto: [number, number, number] = [l.posicaoMundo[0], l.posicaoMundo[1], l.posicaoMundo[2]];
    out.push({
      componentId,
      ligacaoId: l.id,
      pontoLocal: ponto,
      pontoAbs: paraAbsoluto(p, c.levelId, ponto),
      direcao: [l.direcaoMundo[0] ?? 0, l.direcaoMundo[1] ?? 0, l.direcaoMundo[2] ?? 0],
      nivelId: c.levelId,
    });
  }
  return out;
}

/**
 * Estende a ponta livre `ligacaoId` do trecho `componentId` em `deltaZ` metros na vertical (positivo sobe, negativo desce),
 * gravando pelo motor do Tubo (joelho + trecho vertical, mesma rota da prumada em planta). `z` é absoluto? Não: `deltaZ` é
 * sempre relativo à ponta, então o resultado em z absoluto é `pontoAbs.z + deltaZ` (nível do tubo + z local).
 */
export function estenderPontaNaVertical(env: ToolEnv, componentId: Id, ligacaoId: string, deltaZ: number): boolean {
  if (!Number.isFinite(deltaZ) || Math.abs(deltaZ) < 1e-4) return false;
  const p = env.project();
  const c = p.elements[componentId];
  if (!isComponent(c)) return false;
  const ponta = pontasLivresDoTrecho3d(p, componentId).find((q) => q.ligacaoId === ligacaoId);
  if (!ponta) return false;
  const t = trechoDoProjeto(p, componentId);
  if (!t) return false;
  // O traçado roda no quadro do nível do próprio tubo (o z local do novo trecho é relativo a esse nível).
  const envNivel: ToolEnv = { ...env, levelId: () => c.levelId };
  const ferramenta = ferramentaDeRota(envNivel, c, t.tubo);
  const de: PontoTubo = {
    xyz: [ponta.pontoLocal[0], ponta.pontoLocal[1], ponta.pontoLocal[2]],
    alvo: { componentId, ligacaoId },
  };
  const para: PontoTubo = {
    xyz: [ponta.pontoLocal[0], ponta.pontoLocal[1], ponta.pontoLocal[2] + deltaZ],
    alvo: null,
  };
  const ok = ferramenta.gravarRota(de, para);
  if (ok) {
    const regras = regrasDoTrecho(t.tubo, env.project());
    if (!regras || tipoSemConexoes(c.familyId) !== undefined) env.say(translate(langOf(env), 'tl_3d_vertical_no_piece'));
  }
  return ok;
}
