import { compilar } from './expressao.ts';
import { idReservado, idValido, idsOcupados, lista, usosDoNomeEm } from './edicaoApoio.ts';
import {
  LIMITES,
  type CotaPlano,
  type Expr,
  type Familia,
  type PlanoReferencia,
} from './tipos.ts';
import type { AlvoTravaCorpo, Corpo, TravaCorpo } from './tiposCorpo.ts';

/*
 * Edição de planos de referência, cotas entre planos e cadeados de corpos (F4).
 * Convive com `caixariaCadeado.ts` (que gerencia móveis paramétricos) e grava fórmulas compatíveis com o resolvedor.
 */

const ORIGEM = 'origem';

export function adicionarPlano(f: Familia, plano: PlanoReferencia): string | null {
  if (!plano || typeof plano !== 'object') return 'plano inválido';
  if (!Array.isArray(f.planos)) return 'a família não tem lista de planos';
  if (!idValido(plano.id)) return `id inválido: “${String(plano.id)}”`;
  if (idReservado(plano.id)) return `id reservado: “${plano.id}”`;
  if (idsOcupados(f).has(plano.id)) return `id repetido: “${plano.id}”`;
  if (f.planos.length >= LIMITES.planos) return `limite de ${LIMITES.planos} planos atingido`;
  if (plano.eixo !== 'x' && plano.eixo !== 'y' && plano.eixo !== 'z') return 'eixo de plano inválido';
  const limpo = plano.posicao.trim();
  if (limpo === '') return 'informe a posição do plano';
  const c = compilar(limpo);
  if ('erro' in c) return `fórmula inválida: ${c.erro.message}`;
  f.planos.push({ ...plano, posicao: limpo });
  return null;
}

export function editarPlano(f: Familia, id: string, patch: Partial<Omit<PlanoReferencia, 'id'>>): string | null {
  const plano = lista<PlanoReferencia>(f.planos).find((p) => p?.id === id);
  if (!plano) return `plano “${id}” não existe`;
  if (patch.posicao !== undefined) {
    const limpo = patch.posicao.trim();
    if (limpo === '') return 'informe a posição do plano';
    const c = compilar(limpo);
    if ('erro' in c) return `fórmula inválida: ${c.erro.message}`;
    plano.posicao = limpo;
  }
  if (patch.nome !== undefined) {
    const nm = patch.nome.trim();
    if (nm === '') return 'o plano precisa de um nome';
    plano.nome = nm;
  }
  if (patch.eixo !== undefined) plano.eixo = patch.eixo;
  if ('trava' in patch) {
    if (patch.trava) plano.trava = true;
    else delete plano.trava;
  }
  return null;
}

export function excluirPlano(f: Familia, id: string): string | null {
  if (!Array.isArray(f.planos)) return 'a família não tem lista de planos';
  const idx = f.planos.findIndex((p) => p?.id === id);
  if (idx < 0) return `plano “${id}” não existe`;
  const usos = usosDoNomeEm(f, id).filter((o) => !o.startsWith(`plano:${id}.`));
  if (usos.length > 0) return `em uso: ${usos.slice(0, 3).join(', ')}`;
  f.planos.splice(idx, 1);
  if (Array.isArray(f.cotasPlano)) {
    f.cotasPlano = f.cotasPlano.filter((c) => c.dePlanoId !== id && c.atePlanoId !== id);
  }
  return null;
}

export function vincularCotaPlano(f: Familia, cota: CotaPlano): string | null {
  const ate = lista<PlanoReferencia>(f.planos).find((p) => p?.id === cota.atePlanoId);
  if (!ate) return `plano destino “${cota.atePlanoId}” não existe`;
  if (ate.eixo !== cota.eixo) return 'os planos da cota precisam estar no mesmo eixo';
  if (cota.dePlanoId !== ORIGEM) {
    const de = lista<PlanoReferencia>(f.planos).find((p) => p?.id === cota.dePlanoId);
    if (!de) return `plano origem “${cota.dePlanoId}” não existe`;
    if (de.eixo !== cota.eixo) return 'os planos da cota precisam estar no mesmo eixo';
    if (de.id === ate.id) return 'escolha dois planos diferentes';
  }
  if (cota.parametro !== undefined) {
    const param = lista(f.parametros).find((p) => p?.id === cota.parametro);
    if (!param) return `parâmetro “${cota.parametro}” não existe`;
    ate.posicao = cota.dePlanoId === ORIGEM ? cota.parametro : `${cota.dePlanoId} + ${cota.parametro}`;
  }
  const listaCotas = Array.isArray(f.cotasPlano) ? [...f.cotasPlano] : [];
  const i = listaCotas.findIndex((x) => x.id === cota.id);
  const copia: CotaPlano = { ...cota };
  if (i >= 0) listaCotas[i] = copia;
  else listaCotas.push(copia);
  f.cotasPlano = listaCotas;
  return null;
}

export function removerCotaPlano(f: Familia, cotaId: string): string | null {
  if (!Array.isArray(f.cotasPlano)) return null;
  f.cotasPlano = f.cotasPlano.filter((c) => c.id !== cotaId);
  return null;
}

function expressaoParaPlano(planoId: string, deslocamento?: Expr): string {
  const d = deslocamento?.trim() ?? '';
  if (d === '' || d === '0') return planoId;
  return `${planoId} + (${d})`;
}

function aplicarTravaNaForma(corpo: Corpo, alvo: AlvoTravaCorpo, expr: string): string | null {
  if (alvo === 'origemX' || alvo === 'origemY' || alvo === 'origemZ') {
    const ix = alvo === 'origemX' ? 0 : alvo === 'origemY' ? 1 : 2;
    corpo.quadro.origem[ix] = expr;
    return null;
  }
  const forma = corpo.forma;
  if (forma.tipo === 'malha' || forma.tipo === 'malhaEditavel') {
    if (alvo === 'largura') { forma.largura = expr; return null; }
    if (alvo === 'comprimento') { forma.profundidade = expr; return null; }
    if (alvo === 'altura') { forma.altura = expr; return null; }
    return `o alvo “${alvo}” não se aplica a este corpo`;
  }
  if (alvo === 'comprimento') {
    if (forma.tipo === 'extrusao' || forma.tipo === 'transicao') {
      forma.comprimento = expr;
      return null;
    }
    return `a forma “${forma.tipo}” não tem comprimento único`;
  }
  if (forma.tipo === 'extrusao' || forma.tipo === 'revolucao' || forma.tipo === 'varredura') {
    const perf = forma.perfil;
    if (alvo === 'largura' && 'largura' in perf) { perf.largura = expr; return null; }
    if (alvo === 'altura' && 'altura' in perf) { perf.altura = expr; return null; }
  }
  return `o alvo “${alvo}” não se aplica a este corpo`;
}

/** Trava (cadeado) origem/medida de um corpo a um plano de referência, reescrevendo sua fórmula para acompanhar o plano. */
export function travarCorpoAoPlano(f: Familia, corpoId: string, trava: TravaCorpo): string | null {
  const corpo = lista<Corpo>(f.corpos).find((c) => c?.id === corpoId);
  if (!corpo) return `corpo “${corpoId}” não existe`;
  const plano = lista<PlanoReferencia>(f.planos).find((p) => p?.id === trava.planoId);
  if (!plano) return `plano “${trava.planoId}” não existe`;
  if (trava.deslocamento !== undefined && trava.deslocamento.trim() !== '') {
    const c = compilar(trava.deslocamento);
    if ('erro' in c) return `fórmula inválida: ${c.erro.message}`;
  }
  const expr = expressaoParaPlano(trava.planoId, trava.deslocamento);
  const erro = aplicarTravaNaForma(corpo, trava.alvo, expr);
  if (erro !== null) return erro;
  const atuais = (corpo.travas ?? []).filter((t) => t.alvo !== trava.alvo);
  corpo.travas = [...atuais, { ...trava }];
  return null;
}

export function destravarCorpoDoPlano(f: Familia, corpoId: string, alvo: AlvoTravaCorpo): string | null {
  const corpo = lista<Corpo>(f.corpos).find((c) => c?.id === corpoId);
  if (!corpo) return `corpo “${corpoId}” não existe`;
  const restantes = (corpo.travas ?? []).filter((t) => t.alvo !== alvo);
  if (restantes.length === 0) delete corpo.travas;
  else corpo.travas = restantes;
  return null;
}

/**
 * Arrasta o plano para `novaPosicaoMm` (no sistema da família). Se existir cota ligada a um parâmetro editável
 * (sem fórmula), atualiza o parâmetro mantendo todos os corpos travados sincronizados; senão atualiza `plano.posicao`.
 */
export function arrastarPlano(
  f: Familia,
  planoId: string,
  novaPosicaoMm: number,
  valoresPlanosMm?: Readonly<Record<string, number>>,
): string | null {
  if (!Number.isFinite(novaPosicaoMm)) return 'posição inválida';
  const plano = lista<PlanoReferencia>(f.planos).find((p) => p?.id === planoId);
  if (!plano) return `plano “${planoId}” não existe`;
  if (plano.trava === true) return 'o plano está fixado por cadeado';

  const posMm = Math.round(novaPosicaoMm * 1000) / 1000;
  const cota = (f.cotasPlano ?? []).find((c) => c.atePlanoId === planoId);
  if (cota?.travada && !cota.parametro) return 'a cota do plano está travada';

  if (cota?.parametro) {
    const param = lista(f.parametros).find((p) => p?.id === cota.parametro);
    if (param && param.formula === undefined && typeof param.padrao === 'number') {
      const baseMm = cota.dePlanoId === ORIGEM ? 0 : (valoresPlanosMm?.[cota.dePlanoId] ?? 0);
      let delta = posMm - baseMm;
      if (param.min !== undefined) delta = Math.max(param.min, delta);
      if (param.max !== undefined) delta = Math.min(param.max, delta);
      const val = Math.round(delta * 1000) / 1000;
      param.padrao = val;
      const tipo = f.tipoPadrao ? f.tipos.find((t) => t.id === f.tipoPadrao) : undefined;
      if (tipo && Object.prototype.hasOwnProperty.call(tipo.valores, param.id)) tipo.valores[param.id] = val;
      return null;
    }
  }

  plano.posicao = String(posMm);
  return null;
}
