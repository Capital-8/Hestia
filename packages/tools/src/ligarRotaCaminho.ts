import {
  CONEXOES_POR_DOMINIO,
  diagnosticarRede,
  familiasAlternativasDaSerie,
  familiasDeReducaoEspeciais,
  regrasDoTubo,
  tipoDaFamiliaDeTubo,
  TIPOS_TUBULACAO,
} from '@hestia/engine';
import { familiaDaBiblioteca, isComponent, ProjectStore, type Familia, type Id, type Project } from '@hestia/model';
import { declividadeDaLigacao, type AlternativaLigacao } from './ligarRota.ts';
import { ambienteEnsaioRota, passoDaVerificacao } from './ligarRotaGravar.ts';
import { dnNominalDaPonta, pontasDoTubo, temConexoes, type ContextoTraco, type LigacaoAberta } from './tuboApoio.ts';
import { extremosDoTubo, type PontoTubo } from './tuboGeometria.ts';
import { bloqueio, ensaiarPlano, planoVazio } from './tuboPegadoresPlano.ts';
import { conferirCadeia, type EntradaRota } from './tuboRota.ts';

/*
 * Planejador de caminho explícito sobre o motor M12 (ficha M54): converte uma polilinha 3D
 * (como a rota pela laje de `calcularCaminhoPelaLaje`) em uma `AlternativaLigacao` verificada e gravável.
 */

function familiaExiste(p: Project, id: string): Familia | null {
  return p.componentFamilies?.[id] ?? familiaDaBiblioteca(id) ?? null;
}

function hidratarFamilias(p: Project, famId: Id, dom: string): Project {
  const regras = regrasDoTubo(famId, dom);
  let extra: Record<string, Familia> | null = null;
  for (const id of [famId, ...(regras ? Object.values(regras) : []), ...(regras ? familiasDeReducaoEspeciais(regras.tubo) : []), ...(regras ? familiasAlternativasDaSerie(regras.tubo) : [])]) {
    if (!id || p.componentFamilies?.[id] !== undefined) continue;
    const f = familiaDaBiblioteca(id);
    if (f) (extra ??= {})[id] = f;
  }
  return extra ? { ...p, componentFamilies: { ...p.componentFamilies, ...extra } } : p;
}

function resolverFamiliaEletroduto(p: Project, dom: string, diamOrig: number, preferida?: Id): string | null {
  if (preferida && familiaExiste(p, preferida)) return preferida;
  const dn = Math.round(diamOrig * 1000);
  const compativel = (id: string): boolean => {
    const f = familiaExiste(p, id);
    const pt = f ? pontasDoTubo(f, dn) : null;
    return pt !== null && Math.abs(pt.inicio.diametro - diamOrig) <= 0.0005;
  };
  const projIds = Object.keys(p.componentFamilies ?? {}).filter((id) => tipoDaFamiliaDeTubo(id)?.dominio === dom);
  const doProjeto = projIds.find(compativel) ?? projIds[0];
  if (doProjeto) return doProjeto;
  const cands = [CONEXOES_POR_DOMINIO[dom]?.tubo, ...TIPOS_TUBULACAO.filter((t) => t.dominio === dom).map((t) => t.regras.tubo)].filter((x): x is string => Boolean(x));
  return cands.find(compativel) ?? cands[0] ?? null;
}

function pontoDaLigacao(p: Project, l: LigacaoAberta, famTuboId: string): PontoTubo {
  const dono = p.elements[l.componentId];
  const cat = isComponent(dono) ? p.componentFamilies?.[dono.familyId]?.categoria : undefined;
  const ehTubo = isComponent(dono) && dono.familyId === famTuboId && extremosDoTubo(p, dono) !== null;
  const comEntrada = cat !== 'eletroduto' && cat !== 'tubulacao' && cat !== 'conexao_tubo';
  const dir = l.lig.direcaoMundo;
  return {
    xyz: [...l.lig.posicaoMundo],
    alvo: { componentId: l.componentId, ligacaoId: l.lig.id },
    ...(comEntrada ? { direcao: dir } : {}),
    ...(ehTubo ? { saidaDeTubo: [dir[0] ?? 0, dir[1] ?? 0, dir[2] ?? 0] as [number, number, number] } : {}),
  };
}

const CODIGOS_ESTRUTURA = new Set(['conexao_afastada', 'incompativel', 'conexoes_coladas', 'ligacao_incompativel', 'conexao_invalida', 'curvatura_fechada']);

function somenteBitolaDePonta(pAntes: Project, alt: AlternativaLigacao, idOrig: Id, idDest: Id): boolean {
  const rasc = new ProjectStore(pAntes);
  const envEns = ambienteEnsaioRota(pAntes);
  let ok = true;
  const avisos: string[] = [];
  const envGravar = {
    ...envEns,
    project: () => rasc.project,
    exec: (c: Parameters<typeof rasc.exec>[0]) => rasc.exec(c),
    transaction: (l: string, fn: () => void) => rasc.transaction(l, fn),
  };
  for (const passo of alt.passos ?? []) {
    if (!passo(envGravar as never, avisos)) { ok = false; break; }
  }
  if (!ok) return false;
  const antesSet = new Set(
    diagnosticarRede(pAntes)
      .filter((d) => CODIGOS_ESTRUTURA.has(d.codigo))
      .map((d) => `${d.codigo}|${d.elementId}|${d.ligacaoId ?? ''}`),
  );
  const novos = diagnosticarRede(rasc.project).filter(
    (d) => CODIGOS_ESTRUTURA.has(d.codigo) && !antesSet.has(`${d.codigo}|${d.elementId}|${d.ligacaoId ?? ''}`),
  );
  if (novos.length === 0) return true;
  return novos.every((d) => d.codigo === 'incompativel' && d.motivo === 'bitolas diferentes' && (d.elementId === idOrig || d.elementId === idDest || d.outroId === idOrig || d.outroId === idDest));
}

/** Constrói e valida uma `AlternativaLigacao` seguindo os vértices 3D informados em `caminho`. */
export function planejarLigacaoPorCaminho(
  p: Project,
  orig: LigacaoAberta,
  dest: LigacaoAberta,
  caminho: readonly [number, number, number][],
  opts: { dn?: number; familiaId?: Id; declividade?: number; ignorarBitolaPonta?: boolean } = {},
): AlternativaLigacao {
  const aXyz: [number, number, number] = [...orig.lig.posicaoMundo];
  const bXyz: [number, number, number] = [...dest.lig.posicaoMundo];
  const compO = p.elements[orig.componentId];
  const levelId = isComponent(compO) ? compO.levelId : (p.levels[0]?.id ?? 'lv_0');
  const dom = orig.lig.dominio;
  const dnOrig = dnNominalDaPonta(p, orig);
  const dnDest = dnNominalDaPonta(p, dest);
  const diamIguais = Math.abs(dnOrig - dnDest) <= 0.5;
  const dnPorta = dnOrig;
  const dn = diamIguais ? dnPorta : Math.round(opts.dn ?? dnPorta);
  const famId = resolverFamiliaEletroduto(p, dom, dn / 1000, opts.familiaId);
  if (!famId) return { ...bloqueio('Sem família de eletroduto compatível.', null, aXyz, bXyz), rotuloPeca: 'Direto', trechos: 0, comprimento: 0 };

  const pPlan = hidratarFamilias(p, famId, dom);
  const familia = pPlan.componentFamilies?.[famId];
  const regras = regrasDoTubo(famId, dom);
  const pontas = familia ? pontasDoTubo(familia, dn) : null;
  if (!familia || !pontas) return { ...bloqueio('A família de eletroduto não tem as duas pontas esperadas.', null, aXyz, bXyz), rotuloPeca: 'Direto', trechos: 0, comprimento: 0 };

  const ctx: ContextoTraco = { familia, pontas };
  const luvaEmLinha = dom === 'eletroduto';
  const a = pontoDaLigacao(pPlan, orig, famId);
  const b = pontoDaLigacao(pPlan, dest, famId);
  const internos = caminho.length >= 2 ? caminho.slice(1, -1) : [];
  const pts: PontoTubo[] = [a, ...internos.map((xyz): PontoTubo => ({ xyz: [xyz[0], xyz[1], xyz[2]], alvo: null })), b];
  const entrada: EntradaRota = {
    projeto: pPlan,
    ctx,
    regras,
    levelId,
    dn,
    modo: 'subir_primeiro',
    declividade: declividadeDaLigacao(p, famId, dn, dom, orig.lig.fluxo, dest.lig.fluxo, opts.declividade),
    luvaEmLinha,
    respeitaEntradas: true,
    embutido: true,
  };
  const dns = pts.slice(1).map(() => dn);
  const v = conferirCadeia(entrada, { pts, dns }, [], Boolean(regras && temConexoes(pPlan, regras)));
  if (v.bloqueio) {
    return { ...bloqueio(v.bloqueio.motivo, v.bloqueio.sugestao, aXyz, bXyz), rotuloPeca: 'Direto', trechos: 0, comprimento: 0 };
  }
  const fantasmas = v.pts.slice(1).map((q, k) => ({ a: (v.pts[k] as PontoTubo).xyz, b: q.xyz, dn: v.dns?.[k] ?? dn }));
  const comp = fantasmas.reduce((s, f) => s + Math.hypot(f.b[0] - f.a[0], f.b[1] - f.a[1], f.b[2] - f.a[2]), 0);
  const alt: AlternativaLigacao = {
    ...planoVazio({ passos: [passoDaVerificacao(ctx, levelId, regras, dn, v, luvaEmLinha)], fantasmas }),
    rotuloPeca: 'Direto',
    trechos: Math.max(1, v.pts.length - 1),
    comprimento: comp,
  };
  const ensaio = ensaiarPlano(ambienteEnsaioRota(pPlan) as never, alt, 'Ligar');
  if (!ensaio.ok) {
    if (opts.ignorarBitolaPonta && !diamIguais && somenteBitolaDePonta(pPlan, alt, orig.componentId, dest.componentId)) return alt;
    return { ...bloqueio(ensaio.motivo, null, aXyz, bXyz), rotuloPeca: 'Direto', trechos: 0, comprimento: 0 };
  }
  return alt;
}
