import type { Component, Id, Project } from './types.ts';
import type { Familia, Valor } from './familia/tipos.ts';
import type { ModuloQuadro } from './quadroModulos.ts';
import {
  CENTRO_PRIMEIRO_TRILHO_MM,
  ESPACAMENTO_TRILHOS_MM,
  MODULOS_DIN,
  dimensoesModuloQuadro,
  dimensoesTipicasDaInstancia,
  dimensoesTipicasQuadro,
  ehMedidaDeTabelaDoQuadro,
  parametrosDeMontagemDoQuadro,
  posicoesPorTrilhoDe,
  trilhosPorModulosDin,
  valoresComTipicosDoQuadro,
  type MontagemQuadro,
} from './quadroModulos.ts';
import { LARGURA_MODULO_DIN_MM, larguraUtilDoTrilho, margemLateralTotalQuadroMm, passoMinimoEntreFileiras, posicoesQueCabemNoTrilho } from './quadroCapacidade.ts';
import {
  distribuirAlturasDosTrilhos,
  limitesDaCaixaParaTrilho,
  recuoCentralDoTrilhoMm,
  trilhosDistribuidosDoQuadro,
} from './quadroTrilhosDistribuicao.ts';
export { larguraUtilDoTrilhoMm, recuoCentralDoTrilhoMm, xInicioDoTrilhoMm } from './quadroTrilhosDistribuicao.ts';
import {
  ALTURA_TRILHO_POR_TIPO_MM,
  TIPOS_TRILHO_QUADRO,
  type TipoTrilhoQuadro,
  type TrilhoQuadro,
} from './quadroTipos.ts';
export { removerTrilhoQuadro, type ResultadoRemocaoTrilho } from './quadroTrilhosRealocacao.ts';

/*
 * Trilhos configuráveis do quadro de distribuição (ficha elet-quadro-trilhos). A lista de trilhos é dado da instância
 * (`Component.trilhosQuadro`); quadros antigos recebem a lista padrão por leitura, derivada do número de módulos DIN.
 * As funções são puras e não alteram o projeto: medem, validam, sugerem e devolvem listas novas.
 */

export interface ProblemaInteriorQuadro {
  codigo: string;
  severidade: 'erro' | 'aviso';
  mensagem: string;
  trilho?: number;
  barramentoId?: string;
  ligacaoId?: string;
  moduloId?: Id;
}

export interface DimensoesBasicasQuadro {
  L: number;
  A: number;
  P: number;
  modulosDIN: number;
  montagem: MontagemQuadro;
  trilhos: number;
  posicoesPorTrilho: number;
  posicoes: number;
}

function valorDe(familia: Familia | undefined, c: Pick<Component, 'familyId' | 'typeId' | 'values'>, id: string): unknown {
  const tipo = familia?.tipos.find((t) => t.id === (c.typeId ?? familia.tipoPadrao));
  return c.values?.[id] ?? tipo?.valores[id] ?? familia?.parametros.find((x) => x.id === id)?.padrao;
}

/** Dimensões efetivas do quadro lidas da instância (mesma regra de `dimensoesMontagemDoQuadro`, sem depender dele). */
export function dimensoesBasicasDoQuadro(p: Pick<Project, 'componentFamilies'>, c: Pick<Component, 'familyId' | 'typeId' | 'values'>): DimensoesBasicasQuadro {
  const { modulosDIN, montagem } = parametrosDeMontagemDoQuadro(p, c);
  const familia = p.componentFamilies?.[c.familyId];
  const tipicos = familia ? valoresComTipicosDoQuadro(familia, { typeId: c.typeId, values: c.values }) : c.values;
  const tip = dimensoesTipicasDaInstancia(modulosDIN, montagem, c.values);
  const n = (id: 'L' | 'A' | 'P', padrao: number): number => {
    const bruto = tipicos?.[id] ?? valorDe(familia, c, id);
    const v = typeof bruto === 'number' ? bruto : Number(bruto);
    return Number.isFinite(v) ? v : padrao;
  };
  const inteiro = (bruto: unknown): number | undefined => {
    const v = typeof bruto === 'number' ? bruto : Number(bruto);
    return Number.isFinite(v) && v >= 1 ? Math.round(v) : undefined;
  };
  const trilhos = inteiro(c.values?.trilhos) ?? tip.trilhos ?? trilhosPorModulosDin(modulosDIN);
  const posicoesPorTrilho = inteiro(c.values?.posicoesPorTrilho) ?? tip.posicoesPorTrilho ?? posicoesPorTrilhoDe(modulosDIN);
  return {
    L: n('L', tip.L),
    A: n('A', tip.A),
    P: n('P', tip.P),
    modulosDIN,
    montagem,
    trilhos,
    posicoesPorTrilho,
    posicoes: (MODULOS_DIN as readonly number[]).includes(modulosDIN) ? modulosDIN : tip.posicoes,
  };
}

/**
 * Trilhos padrão para a quantidade de módulos DIN do quadro: distribuídos por igual na altura útil da caixa
 * (margem de topo, faixa de base para barramentos/bornes e altura dos módulos), nunca todos no alto.
 */
export function trilhosPadraoDoQuadro(dim: Pick<DimensoesBasicasQuadro, 'L' | 'A' | 'modulosDIN'>): TrilhoQuadro[] {
  return trilhosDistribuidosDoQuadro(dim);
}

/** Trilhos da instância: os gravados quando existem; senão a lista padrão derivada do quadro (leitura de quadro antigo). */
export function trilhosDoQuadro(p: Pick<Project, 'componentFamilies'>, c: Pick<Component, 'trilhosQuadro'> & Component): TrilhoQuadro[] {
  if (Array.isArray(c.trilhosQuadro)) return c.trilhosQuadro;
  return trilhosPadraoDoQuadro(dimensoesBasicasDoQuadro(p, c));
}

/** Trilhos gravados na instância, sem gerar padrão (para validar e decidir geometria nova). */
export function trilhosGravadosDoQuadro(c: Pick<Component, 'trilhosQuadro'>): TrilhoQuadro[] | undefined {
  return Array.isArray(c.trilhosQuadro) ? c.trilhosQuadro : undefined;
}

/** O quadro tem trilhos configuráveis gravados na instância? */
export function temTrilhosConfigurados(c: Pick<Component, 'trilhosQuadro'>): boolean {
  return Array.isArray(c.trilhosQuadro);
}

export function trilhoPorNumero(trilhos: readonly TrilhoQuadro[], numero: number): TrilhoQuadro | undefined {
  return Number.isInteger(numero) && numero >= 1 && numero <= trilhos.length ? trilhos[numero - 1] : undefined;
}

export function alturaDoTrilhoMm(tipo: TipoTrilhoQuadro | string | undefined): number {
  return ALTURA_TRILHO_POR_TIPO_MM[(tipo ?? 'din35') as TipoTrilhoQuadro] ?? ALTURA_TRILHO_POR_TIPO_MM.din35;
}

export function proximoIdTrilhoQuadro(trilhos: readonly Pick<TrilhoQuadro, 'id'>[]): string {
  const usados = new Set(trilhos.map((t) => t.id));
  let n = 1;
  while (usados.has(`t${n}`)) n += 1;
  return `t${n}`;
}

export function polosOcupadosDoModulo(m: Pick<ModuloQuadro, 'tipo' | 'polos'>): number {
  return Math.max(1, Math.ceil(dimensoesModuloQuadro(m.tipo, m.polos).larguraMm / LARGURA_MODULO_DIN_MM));
}

/** Trilho padrão para "adicionar trilho": abaixo do último quando cabe na caixa; senão acima do primeiro. */
export function novoTrilhoPadrao(
  trilhos: readonly TrilhoQuadro[],
  dim: Pick<DimensoesBasicasQuadro, 'L' | 'A' | 'modulosDIN'>,
  opcoes: { id?: string; rotulo?: string; comprimentoModulos?: number } = {},
): TrilhoQuadro {
  const porTrilho = opcoes.comprimentoModulos ?? (trilhos[trilhos.length - 1]?.comprimentoModulos ?? posicoesPorTrilhoDe(dim.modulosDIN));
  const comprimentoModulos = Math.max(1, Math.min(54, Math.round(porTrilho)));
  const recuo = recuoCentralDoTrilhoMm(dim.L, comprimentoModulos);
  const existentes = trilhos.map((t) => t.z);
  const menor = existentes.length > 0 ? Math.min(...existentes) : dim.A - CENTRO_PRIMEIRO_TRILHO_MM;
  const maior = existentes.length > 0 ? Math.max(...existentes) : dim.A - CENTRO_PRIMEIRO_TRILHO_MM;
  const caixa = limitesDaCaixaParaTrilho(dim.A, 'din35');
  const minimo = caixa.min;
  const maximo = caixa.max;
  const abaixo = menor - ESPACAMENTO_TRILHOS_MM;
  const acima = maior + ESPACAMENTO_TRILHOS_MM;
  let z: number;
  if (existentes.length === 0) z = distribuirAlturasDosTrilhos(dim.A, 1)[0] ?? dim.A - CENTRO_PRIMEIRO_TRILHO_MM;
  else if (abaixo >= minimo && abaixo <= maximo) z = abaixo;
  else if (acima >= minimo) z = Math.min(maximo, acima);
  else z = Math.max(minimo, abaixo);
  return {
    id: opcoes.id ?? proximoIdTrilhoQuadro(trilhos),
    z,
    recuoEsquerdo: recuo,
    recuoDireito: recuo,
    comprimentoModulos,
    tipo: 'din35',
    rotulo: opcoes.rotulo ?? '',
  };
}

/** O trilho cabe na caixa? Chave, comprimento, recuos e eixo do perfil. */
export function trilhoCabeNaCaixa(t: TrilhoQuadro, dim: Pick<DimensoesBasicasQuadro, 'L' | 'A'>): boolean {
  if (!Number.isFinite(t.z) || !Number.isFinite(t.recuoEsquerdo) || !Number.isFinite(t.recuoDireito)) return false;
  if (!Number.isInteger(t.comprimentoModulos) || t.comprimentoModulos < 1 || t.comprimentoModulos > 54) return false;
  const largura = t.comprimentoModulos * LARGURA_MODULO_DIN_MM;
  const margem = margemLateralTotalQuadroMm() / 2;
  if (t.recuoEsquerdo < margem - 1e-6 || t.recuoDireito < margem - 1e-6) return false;
  if (largura > larguraUtilDoTrilho(dim.L) + 1e-6) return false;
  if (t.recuoEsquerdo + largura + t.recuoDireito > dim.L + 1e-6) return false;
  const h = alturaDoTrilhoMm(t.tipo);
  return t.z - h / 2 >= -1e-6 && t.z + h / 2 <= dim.A + 1e-6;
}

/** Validação dos trilhos configuráveis: dados, caixa, comprimento e distância mínima entre eixos. */
export function validarTrilhosQuadro(p: Pick<Project, 'componentFamilies'>, c: Component, trilhos: readonly TrilhoQuadro[] = trilhosDoQuadro(p, c)): ProblemaInteriorQuadro[] {
  const out: ProblemaInteriorQuadro[] = [];
  if (!Array.isArray(trilhos)) {
    return [{ codigo: 'quadro-trilhos-invalido', severidade: 'erro', mensagem: 'A lista de trilhos do quadro precisa ser uma lista.' }];
  }
  const dim = dimensoesBasicasDoQuadro(p, c);
  if (trilhos.length === 0) {
    out.push({ codigo: 'quadro-sem-trilhos', severidade: 'aviso', mensagem: 'O quadro está sem trilhos: adicione ao menos um trilho.' });
    return out;
  }
  const ids = new Set<string>();
  trilhos.forEach((t, i) => {
    if (!t || typeof t !== 'object') {
      out.push({ codigo: 'quadro-trilho-invalido', severidade: 'erro', mensagem: `Trilho ${i + 1} inválido.`, trilho: i + 1 });
      return;
    }
    const nome = t.rotulo?.trim() || `trilho ${i + 1}`;
    if (typeof t.id !== 'string' || t.id.trim() === '') {
      out.push({ codigo: 'quadro-trilho-id', severidade: 'erro', mensagem: `${nome}: o trilho precisa de um id.`, trilho: i + 1 });
    } else if (ids.has(t.id)) {
      out.push({ codigo: 'quadro-trilho-id-duplicado', severidade: 'erro', mensagem: `${nome}: id de trilho repetido "${t.id}".`, trilho: i + 1 });
    } else ids.add(t.id);
    if (!TIPOS_TRILHO_QUADRO.includes(t.tipo as TipoTrilhoQuadro)) {
      out.push({ codigo: 'quadro-trilho-tipo', severidade: 'erro', mensagem: `${nome}: tipo de trilho inválido.`, trilho: i + 1 });
    }
    if (typeof t.rotulo !== 'string') {
      out.push({ codigo: 'quadro-trilho-rotulo', severidade: 'erro', mensagem: `${nome}: o rótulo do trilho precisa ser texto.`, trilho: i + 1 });
    }
    if (!Number.isInteger(t.comprimentoModulos) || t.comprimentoModulos < 1 || t.comprimentoModulos > 54) {
      out.push({ codigo: 'quadro-trilho-comprimento', severidade: 'erro', mensagem: `${nome}: o comprimento útil precisa ser de 1 a 54 módulos DIN.`, trilho: i + 1 });
    }
    if (!Number.isFinite(t.z) || !Number.isFinite(t.recuoEsquerdo) || !Number.isFinite(t.recuoDireito) || t.recuoEsquerdo < 0 || t.recuoDireito < 0) {
      out.push({ codigo: 'quadro-trilho-limites', severidade: 'erro', mensagem: `${nome}: posição e recuos precisam ser números não negativos.`, trilho: i + 1 });
      return;
    }
    if (!trilhoCabeNaCaixa(t, dim)) {
      out.push({
        codigo: 'quadro-trilho-fora-caixa',
        severidade: 'erro',
        mensagem: `${nome} não cabe na largura útil da caixa de ${Math.round(dim.L)} × ${Math.round(dim.A)} mm (${Math.round(larguraUtilDoTrilho(dim.L))} mm, até ${posicoesQueCabemNoTrilho(dim.L)} posições por trilho).`,
        trilho: i + 1,
      });
    } else {
      const caixa = limitesDaCaixaParaTrilho(dim.A, t.tipo);
      if (t.z < caixa.min - 1e-6 || t.z > caixa.max + 1e-6) {
        out.push({
          codigo: 'quadro-trilho-fora-espelho',
          severidade: 'erro',
          mensagem: `${nome} fica a ${Math.round(t.z * 10) / 10} mm da base e não deixa a altura do módulo e a folga dos bornes dentro da área útil da caixa (${Math.round(caixa.min * 10) / 10} a ${Math.round(caixa.max * 10) / 10} mm).`,
          trilho: i + 1,
        });
      }
    }
  });
  // Distância entre eixos: mínimo = altura do módulo + canal acima e abaixo (passoMinimoEntreFileiras). Compara por z.
  const minimoEntreEixos = passoMinimoEntreFileiras();
  const validos = trilhos
    .map((t, i) => ({ t, n: i + 1 }))
    .filter((x) => x.t && Number.isFinite(x.t.z))
    .sort((a, b) => a.t.z - b.t.z);
  for (let i = 1; i < validos.length; i++) {
    const a = validos[i - 1]!;
    const b = validos[i]!;
    const dist = Math.abs(b.t.z - a.t.z);
    if (dist < minimoEntreEixos - 1e-6) {
      out.push({
        codigo: 'quadro-trilhos-proximos',
        severidade: 'erro',
        mensagem: `Os trilhos ${a.n} e ${b.n} ficam a ${Math.round(dist * 10) / 10} mm entre eixos; o mínimo é ${minimoEntreEixos} mm para a altura do módulo e dos canais de fio.`,
        trilho: b.n,
      });
    }
  }
  return out;
}

/** Próximo tamanho típico de quadro que comporta os trilhos atuais (para o botão de aumentar o quadro). */
export interface ProximoQuadroTamanho {
  modulosDIN: number;
  L: number;
  A: number;
  P: number;
  montagem: MontagemQuadro;
}

export function proximoQuadroQueComporta(
  p: Pick<Project, 'componentFamilies'>,
  c: Component,
  trilhos: readonly TrilhoQuadro[] = trilhosDoQuadro(p, c),
): ProximoQuadroTamanho | null {
  const atual = dimensoesBasicasDoQuadro(p, c);
  const inicio = MODULOS_DIN.findIndex((n) => n >= atual.modulosDIN);
  const candidatos = inicio >= 0 ? MODULOS_DIN.slice(inicio) : [...MODULOS_DIN].reverse();
  for (const n of candidatos) {
    const tip = dimensoesTipicasQuadro(n, atual.montagem);
    if (n === atual.modulosDIN && currentCabe(trilhos, { L: atual.L, A: atual.A })) {
      return { modulosDIN: n, L: atual.L, A: atual.A, P: atual.P, montagem: atual.montagem };
    }
    if (n > atual.modulosDIN || (n === atual.modulosDIN && !currentCabe(trilhos, { L: atual.L, A: atual.A }))) {
      if (currentCabe(trilhos, { L: tip.L, A: tip.A })) {
        return { modulosDIN: n, L: tip.L, A: tip.A, P: tip.P, montagem: atual.montagem };
      }
    }
  }
  // Último recurso: maior quadro típico, mantendo as posições dos trilhos como estão.
  const maior = dimensoesTipicasQuadro(54, atual.montagem);
  if (currentCabe(trilhos, { L: maior.L, A: maior.A }) && atual.modulosDIN !== 54) {
    return { modulosDIN: 54, L: maior.L, A: maior.A, P: maior.P, montagem: atual.montagem };
  }
  return null;
}

function currentCabe(trilhos: readonly TrilhoQuadro[], dim: { L: number; A: number }): boolean {
  return trilhos.every((t) => trilhoCabeNaCaixa(t, dim));
}

/** O quadro não comporta o trilho? Devolve o próximo tamanho típico que comporta (ou null). */
export function aumentoSugeridoParaTrilhos(
  p: Pick<Project, 'componentFamilies'>,
  c: Component,
  trilhos: readonly TrilhoQuadro[] = trilhosDoQuadro(p, c),
): ProximoQuadroTamanho | null {
  const dim = dimensoesBasicasDoQuadro(p, c);
  if (trilhos.every((t) => trilhoCabeNaCaixa(t, dim))) return null;
  return proximoQuadroQueComporta(p, c, trilhos);
}

/** Valores de instância para aplicar o próximo tamanho típico do quadro (L/A/P só mudam se ainda eram o típico). */
export function valoresDoProximoQuadroTamanho(
  p: Pick<Project, 'componentFamilies'>,
  c: Component,
  destino: ProximoQuadroTamanho,
): Record<string, Valor> {
  const familia = p.componentFamilies?.[c.familyId];
  const atual = dimensoesBasicasDoQuadro(p, c);
  const antigo = dimensoesTipicasQuadro(atual.modulosDIN, atual.montagem);
  const values: Record<string, Valor> = { ...(c.values ?? {}) };
  values.modulosDIN = destino.modulosDIN;
  for (const dim of ['L', 'A', 'P'] as const) {
    const explicito = c.values?.[dim];
    const eraTipico = explicito === undefined || (typeof explicito === 'number' && ehMedidaDeTabelaDoQuadro(atual.modulosDIN, atual.montagem, dim, explicito));
    if (eraTipico) values[dim] = destino[dim];
  }
  const posExplicita = c.values?.posicoes;
  if (posExplicita === undefined || (typeof posExplicita === 'number' && posExplicita === antigo.posicoes)) {
    const tip = dimensoesTipicasQuadro(destino.modulosDIN, destino.montagem);
    values.posicoes = tip.posicoes;
  }
  void familia;
  return values;
}

/** Atualiza um trilho pelo id (lista nova; o histórico cuida do desfazer). */
export function atualizarTrilhoQuadro(trilhos: readonly TrilhoQuadro[], id: string, patch: Partial<Omit<TrilhoQuadro, 'id'>>): TrilhoQuadro[] {
  return trilhos.map((t) => (t.id === id ? { ...t, ...patch, id: t.id } : t));
}

/**
 * Redimensiona a quantidade de trilhos e as posições por trilho (dentro dos limites calculados de largura/altura):
 * mantém ids, tipo e rótulo das fileiras existentes; as novas nascem com o perfil DIN 35 mm padrão.
 */
export function redimensionarTrilhosDoQuadro(
  trilhosAtuais: readonly TrilhoQuadro[],
  dim: { L: number; A: number },
  pedido: { trilhos: number; posicoesPorTrilho: number },
): TrilhoQuadro[] {
  const posicoesMax = Math.max(1, posicoesQueCabemNoTrilho(dim.L));
  const n = Math.max(1, Math.min(54, Math.round(Number.isFinite(pedido.trilhos) ? pedido.trilhos : 1)));
  const p = Math.max(1, Math.min(posicoesMax, Math.round(Number.isFinite(pedido.posicoesPorTrilho) ? pedido.posicoesPorTrilho : 1)));
  const recuo = Math.max(0, (dim.L - p * LARGURA_MODULO_DIN_MM) / 2);
  const alturas = distribuirAlturasDosTrilhos(dim.A, n);
  const usadosIds = new Set(trilhosAtuais.map((t) => t.id));
  const lista: TrilhoQuadro[] = [];
  for (let i = 0; i < n; i++) {
    const antigo = trilhosAtuais[i];
    let id = antigo?.id;
    if (id === undefined) {
      let seq = 1;
      while (usadosIds.has(`t${seq}`) || lista.some((t) => t.id === `t${seq}`)) seq += 1;
      id = `t${seq}`;
    }
    usadosIds.add(id);
    lista.push({
      id,
      z: alturas[i] ?? dim.A / 2,
      recuoEsquerdo: recuo,
      recuoDireito: recuo,
      comprimentoModulos: p,
      tipo: antigo?.tipo ?? 'din35',
      rotulo: antigo?.rotulo ?? '',
    });
  }
  return lista;
}

/**
 * Duplica um trilho: copia posição/recuos/comprimento/tipo e desloca o eixo em um passo mínimo entre fileiras
 * (`passoMinimoEntreFileiras`), só dentro da caixa e sem encostar nos trilhos existentes.
 */
export function duplicarTrilhoQuadro(
  trilhos: readonly TrilhoQuadro[],
  id: string,
  dim: Pick<DimensoesBasicasQuadro, 'L' | 'A' | 'modulosDIN'>,
): TrilhoQuadro | null {
  const origem = trilhos.find((t) => t.id === id);
  if (!origem) return null;
  const idNovo = proximoIdTrilhoQuadro(trilhos);
  const candidato = (z: number): TrilhoQuadro => ({ ...origem, id: idNovo, z });
  const caixa = limitesDaCaixaParaTrilho(dim.A, origem.tipo);
  const passo = passoMinimoEntreFileiras();
  const livre = (z: number): boolean => {
    if (!Number.isFinite(z) || z < caixa.min - 1e-6 || z > caixa.max + 1e-6) return false;
    if (trilhos.some((t) => Number.isFinite(t.z) && Math.abs(z - t.z) < passo - 1e-6)) return false;
    return trilhoCabeNaCaixa(candidato(z), dim);
  };
  const candidatosZ = [
    origem.z - passo,
    origem.z + passo,
    ...distribuirAlturasDosTrilhos(dim.A, trilhos.length + 1),
    caixa.min,
    caixa.max,
  ];
  for (const z of candidatosZ) {
    if (livre(z)) return candidato(z);
  }
  return null;
}

