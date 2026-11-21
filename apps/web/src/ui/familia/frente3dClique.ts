import {
  areasSeSobrepoem,
  decisaoDoClique,
  definirFrente,
  definirLinhaExtra,
  encaixeNaDivisoria,
  folhaDoVaoNaGrade,
  frenteDoClique,
  gradeDaCaixaria,
  resolverVaosCaixaria,
  sincronizarCaixaria,
  type AreaFrente,
  type Caixaria,
  type Familia,
  type FolhaVao,
  type VaoResolvido,
} from '@hestia/model';
import { executarPeca } from './familiaPecaAviso.ts';
import { useFamilia } from './familiaStore.ts';
import { medidasParaGrade, novoIdLinha, type MedidasGrade } from './frentesTela.ts';

/*
 * Clique do modo "Frente" no 3D (F3D-2): o primeiro clique cria a frente vazia ('nenhuma') do vão; o segundo, em
 * outro vão, cria a frente que cobre os vãos entre os dois (F3D-1). Cada criação é UM passo de desfazer.
 *
 * A área é calculada na grade FÍSICA (só divisórias, sem linhas extras) para que dois vãos lado a lado continuem na
 * mesma linha mesmo depois de o primeiro clique gravar uma linha horizontal. Depois a área é expandida para a grade
 * real (com as linhas extras), sem deixar buraco.
 */

/** O que o clique do 3D entrega ao modo Frente (o restante do `CliqueVao3D` não importa aqui). */
export interface CliqueFrente3D {
  vaoId: string;
  posicaoNormalizada: number;
}

type GradeMm = { xs: number[]; zs: number[] };

/** Grade só com as divisórias físicas: as linhas extras do registro de frentes ficam de fora. */
function gradeFisica(cx: Caixaria, medidas: MedidasGrade): GradeMm {
  return gradeDaCaixaria(
    { ...cx, frentes: { linhasExtras: [], frentes: [] } },
    medidas.L,
    medidas.A,
    medidas.P,
    medidas.esp,
  );
}

/** Vãos folha resolvidos como células da grade física (um vão sem divisão ocupa uma célula). */
function folhasDaFamilia(f: Familia, env: Record<string, unknown>, grade: GradeMm): FolhaVao[] {
  const folhas: FolhaVao[] = [];
  for (const vao of resolverVaosCaixaria(f, env)) {
    if (!vao.folha) continue;
    const folha = folhaDoVaoNaGrade(
      {
        id: vao.id,
        x0: vao.min[0] * 1000,
        x1: vao.max[0] * 1000,
        z0: vao.min[2] * 1000,
        z1: vao.max[2] * 1000,
      },
      grade,
    );
    if (folha !== null) folhas.push(folha);
  }
  return folhas;
}

/** Índice da linha da grade real que coincide com a posição da grade física. */
function indiceDaLinha(linhas: readonly number[], valor: number | undefined): number {
  return valor === undefined ? -1 : linhas.findIndex((linha) => Math.abs(linha - valor) <= 0.5);
}

/** Expande uma área da grade física para a grade real (com as linhas extras). */
function expandirArea(area: AreaFrente, fisica: GradeMm, atual: GradeMm): AreaFrente | string {
  const c0 = indiceDaLinha(atual.xs, fisica.xs[area.c0]);
  const c1Fim = indiceDaLinha(atual.xs, fisica.xs[area.c1 + 1]);
  const r0 = indiceDaLinha(atual.zs, fisica.zs[area.r0]);
  const r1Fim = indiceDaLinha(atual.zs, fisica.zs[area.r1 + 1]);
  if (c0 < 0 || c1Fim < 0 || r0 < 0 || r1Fim < 0) return 'área fora da grade';
  return { id: `area-c${c0}-r${r0}`, c0, c1: c1Fim - 1, r0, r1: r1Fim - 1 };
}

/** Centros das faixas de divisória (células que medem a espessura), onde o clique encaixa. */
function centrosDeDivisoria(linhas: readonly number[], esp: number): number[] {
  const centros: number[] = [];
  for (let k = 0; k + 1 < linhas.length; k++) {
    if (Math.abs(linhas[k + 1]! - linhas[k]! - esp) <= 0.5) centros.push((linhas[k]! + linhas[k + 1]!) / 2);
  }
  return centros;
}

/**
 * Cria a linha horizontal no meio do vão, na altura clicada: encaixa na divisória mais próxima (até 6 mm) e, se já
 * houver linha ali, não cria nada. `null` quando não precisa criar (ou deu certo).
 */
function criarLinhaDoClique(
  cx: Caixaria,
  vao: VaoResolvido,
  posicaoNormalizada: number,
  medidas: MedidasGrade,
): string | null {
  const grade = gradeDaCaixaria(cx, medidas.L, medidas.A, medidas.P, medidas.esp);
  const fracao = Math.max(0, Math.min(1, posicaoNormalizada));
  const z = (vao.min[2] + (vao.max[2] - vao.min[2]) * fracao) * 1000;
  const centros = centrosDeDivisoria(grade.zs, medidas.esp);
  const alvo = encaixeNaDivisoria(z, centros, 6);
  const z0 = vao.min[2] * 1000;
  const z1 = vao.max[2] * 1000;
  const jaExiste = grade.zs.some((linha) => Math.abs(linha - alvo) <= 0.5)
    || centros.some((centro) => Math.abs(centro - alvo) <= 0.5);
  if (jaExiste || alvo <= z0 + 0.5 || alvo >= z1 - 0.5) return null;
  const usados = (cx.frentes?.linhasExtras ?? []).map((linha) => linha.id);
  const valor = alvo - (grade.zs[0] ?? 0);
  return definirLinhaExtra(cx, { id: novoIdLinha('z', usados), eixo: 'z', modo: 'fixo_inicio', valor }, medidas);
}

/**
 * Aplica o clique no modo Frente. Devolve o motivo da recusa (com aviso já publicado) ou `null`. O primeiro clique
 * grava uma frente 'nenhuma' no vão e fica pendente; o segundo, em outro vão, grava a frente que cobre o meio.
 */
export function tratarCliqueFrente(clique: CliqueFrente3D, env: Record<string, unknown>): string | null {
  const s = useFamilia.getState();
  const inicio = s.frenteVaoInicio;
  const decisao = decisaoDoClique(inicio, clique.vaoId);
  if (decisao === 'cancelar') {
    s.set({ frenteVaoInicio: null });
    return null;
  }

  const motivo = executarPeca('Criar frente', (f) => {
    const cx = f.caixaria;
    if (!cx) return 'família sem caixaria';
    const medidas = medidasParaGrade(env, f.parametros ?? []);
    const vao = resolverVaosCaixaria(f, env).find((item) => item.id === clique.vaoId);
    if (vao === undefined) return 'vão não existe';

    const fisica = gradeFisica(cx, medidas);
    const areaFisica = frenteDoClique(
      clique.vaoId,
      decisao === 'criar-entre' ? inicio : null,
      folhasDaFamilia(f, env, fisica),
    );
    if (typeof areaFisica === 'string') return areaFisica;

    if (decisao === 'criar') {
      const erroLinha = criarLinhaDoClique(cx, vao, clique.posicaoNormalizada, medidas);
      if (erroLinha !== null) return erroLinha;
    }

    const atual = gradeDaCaixaria(cx, medidas.L, medidas.A, medidas.P, medidas.esp);
    const area = expandirArea(areaFisica, fisica, atual);
    if (typeof area === 'string') return area;

    if (cx.frentes === undefined) cx.frentes = { linhasExtras: [], frentes: [] };
    cx.frentes.frentes = cx.frentes.frentes.filter((frente) => !areasSeSobrepoem(frente.area, area));
    const erro = definirFrente(cx, { id: area.id, area, tipo: 'nenhuma' }, atual.xs.length - 1, atual.zs.length - 1);
    if (erro !== null) return erro;
    sincronizarCaixaria(f);
    return null;
  });

  if (motivo === null) {
    s.set({ frenteVaoInicio: decisao === 'criar' ? clique.vaoId : null, vaoSel: clique.vaoId });
  } else {
    s.set({ frenteVaoInicio: null });
  }
  return motivo;
}
