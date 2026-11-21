import {
  areasSeSobrepoem,
  decisaoDoClique,
  definirFrente,
  definirLinhaExtra,
  encaixeNaDivisoria,
  frenteDosMarcados,
  gradeDaCaixaria,
  resolverVaosCaixaria,
  sincronizarCaixaria,
  type AreaFrente,
  type Caixaria,
  type Familia,
  type VaoResolvido,
} from '@hestia/model';
import { executarPeca } from './familiaPecaAviso.ts';
import { folhasDosVaos } from './frenteMarcas.ts';
import { useFamilia } from './familiaStore.ts';
import { medidasParaGrade, novoIdLinha, type MedidasGrade } from './frentesTela.ts';

export { marcarOuDesmarcar } from './frenteMarcas.ts';

/*
 * Modo "Frente" no 3D (F3D-3): clicar num vão MARCA o vão (clicar de novo desmarca) e as marcas acumulam. Enter cria a
 * frente ('nenhuma') que cobre todos os vãos marcados, num passo de desfazer, e limpa a marcação. Alt+clique cria a
 * linha horizontal na altura clicada, sem marcar o vão.
 *
 * A área é calculada na grade FÍSICA (só divisórias, sem linhas extras) para que vãos lado a lado continuem na mesma
 * linha mesmo depois de uma linha horizontal ser gravada. Depois a área é expandida para a grade real (com as linhas
 * extras), sem deixar buraco.
 */

/** O que o clique do 3D entrega ao modo Frente. `alt` é a tecla Alt no momento do clique. */
export interface CliqueFrente3D {
  vaoId: string;
  posicaoNormalizada: number;
  alt?: boolean;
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
function folhasDaFamilia(f: Familia, env: Record<string, unknown>, grade: GradeMm) {
  return folhasDosVaos(resolverVaosCaixaria(f, env), grade);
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
 * Cria a linha horizontal na altura clicada: encaixa na divisória mais próxima (até 6 mm) e, se já houver linha ali,
 * não cria nada. `null` quando não precisa criar (ou deu certo).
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
 * Aplica o clique no modo Frente: marca (ou desmarca) o vão; com Alt, cria a linha horizontal. Devolve o motivo da
 * recusa (com aviso já publicado) ou `null`. Clique fora de vão não faz nada.
 */
export function tratarCliqueFrente(clique: CliqueFrente3D, env: Record<string, unknown>): string | null {
  const s = useFamilia.getState();
  const decisao = decisaoDoClique(clique.vaoId, clique.alt === true);
  if (decisao === 'nada') return null;
  if (decisao === 'marcar') {
    s.marcarVao(clique.vaoId);
    return null;
  }

  return executarPeca('Criar linha', (f) => {
    const cx = f.caixaria;
    if (!cx) return 'família sem caixaria';
    const medidas = medidasParaGrade(env, f.parametros ?? []);
    const vao = resolverVaosCaixaria(f, env).find((item) => item.id === clique.vaoId);
    if (vao === undefined) return 'vão não existe';
    const erro = criarLinhaDoClique(cx, vao, clique.posicaoNormalizada, medidas);
    if (erro === null) sincronizarCaixaria(f);
    return erro;
  });
}

/**
 * Enter no modo Frente: cria a frente 'nenhuma' que cobre os vãos marcados (um passo de desfazer) e limpa a marcação.
 * Sem marcação não faz nada. Marcação que não forma retângulo recusa com aviso e mantém a marcação para ajuste.
 */
export function confirmarFrente(env: Record<string, unknown>): string | null {
  const s = useFamilia.getState();
  const marcados = s.vaosMarcados;
  if (marcados.length === 0) return null;

  const motivo = executarPeca('Criar frente', (f) => {
    const cx = f.caixaria;
    if (!cx) return 'família sem caixaria';
    const medidas = medidasParaGrade(env, f.parametros ?? []);
    const fisica = gradeFisica(cx, medidas);
    const areaFisica = frenteDosMarcados(marcados, folhasDaFamilia(f, env, fisica));
    if (typeof areaFisica === 'string') return areaFisica;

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

  if (motivo === null) s.limparMarcados();
  return motivo;
}
