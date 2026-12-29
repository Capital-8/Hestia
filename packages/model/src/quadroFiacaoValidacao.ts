import type { Component, Project } from './types.ts';
import type { ProblemaInteriorQuadro } from './quadroTrilhos.ts';
import { papelDoTipoBarramento } from './quadroBarramentos.ts';
import type { PontoLigacaoQuadro } from './quadroLigacoes.ts';
import {
  CORES_FIO_QUADRO,
  FUNCOES_FIO_QUADRO,
  COMPRIMENTO_PONTEIRA_MAX_MM,
  COMPRIMENTO_PONTEIRA_MIN_MM,
  SECOES_FIO_QUADRO,
  normalizarFioQuadro,
  validarConfiguracaoFiacaoQuadro,
} from './quadroFiacao.ts';
import { resultadoFiacaoDoQuadro } from './quadroFiacaoVista.ts';

/*
 * Validação da fiação física do quadro (ficha elet-quadro-fiacao): pontas, terminais, seções, cores, ponteiras,
 * neutro×terra (direto e por caminho), terminal sem fio/múltiplo, cruzamentos e canal cheio. Pura e determinística.
 */

/** Validação dos fios físicos: pontas, terminais, seções, cores, ponteiras, neutro×terra, cruzamentos e canal cheio. */
export function validarFiosDoQuadro(
  p: Pick<Project, 'componentFamilies' | 'circuitosEletricos'>,
  c: Component,
): ProblemaInteriorQuadro[] {
  const out: ProblemaInteriorQuadro[] = [];
  const res = resultadoFiacaoDoQuadro(p, c);
  const configGravada = c.configFiacaoQuadro;
  for (const msg of validarConfiguracaoFiacaoQuadro(configGravada)) {
    out.push({ codigo: 'quadro-fio-config', severidade: 'erro', mensagem: msg });
  }
  const fios = res.fios;
  const pontos = res.pontos;
  const porId = new Map<string, PontoLigacaoQuadro>(pontos);
  for (const s of res.pontosSaida) {
    porId.set(s.id, {
      id: s.id, nome: s.nome, categoria: 'eletroduto', papel: 'fase', posicao: s.posicao, direcao: s.direcao, fuga: s.fuga,
    });
  }
  const vistos = new Set<string>();
  const pares = new Map<string, string>();
  const usoPorPonto = new Map<string, string[]>();
  const adj = new Map<string, Set<string>>();
  const papelDe = (id: string): 'fase' | 'neutro' | 'terra' | undefined => {
    const pt = porId.get(id);
    if (!pt) return undefined;
    return pt.papel;
  };
  const ligarGrafo = (a: string, b: string): void => {
    let sa = adj.get(a);
    if (!sa) { sa = new Set(); adj.set(a, sa); }
    sa.add(b);
    let sb = adj.get(b);
    if (!sb) { sb = new Set(); adj.set(b, sb); }
    sb.add(a);
  };
  for (const bruto of fios) {
    const f = normalizarFioQuadro(bruto, out.length);
    const rotulo = f.id || 'fio';
    if (f.id.trim() === '') out.push({ codigo: 'quadro-fio-id', severidade: 'erro', mensagem: 'O fio precisa de um id.', ligacaoId: f.id });
    else if (vistos.has(f.id)) out.push({ codigo: 'quadro-fio-id-duplicado', severidade: 'erro', mensagem: `Id de fio repetido: ${f.id}.`, ligacaoId: f.id });
    else vistos.add(f.id);
    if (!(FUNCOES_FIO_QUADRO as readonly string[]).includes(f.funcao)) {
      out.push({ codigo: 'quadro-fio-funcao', severidade: 'erro', mensagem: `O fio "${rotulo}" tem função inválida.`, ligacaoId: f.id });
    }
    if (!(SECOES_FIO_QUADRO as readonly number[]).includes(f.secaoMm2) || !(f.secaoMm2 > 0)) {
      out.push({ codigo: 'quadro-fio-secao', severidade: 'erro', mensagem: `O fio "${rotulo}" precisa de uma seção comercial maior que zero (mm²).`, ligacaoId: f.id }); // units-ok: seção de condutor em mm², unidade fixa de bitola; sem número
    }
    if (f.cor !== undefined && !(CORES_FIO_QUADRO as readonly string[]).includes(f.cor)) {
      out.push({ codigo: 'quadro-fio-cor', severidade: 'erro', mensagem: `O fio "${rotulo}" tem cor fora do catálogo de isolamento.`, ligacaoId: f.id });
    }
    const comp = f.ponteira?.comprimentoMm;
    if (comp !== undefined && (!Number.isFinite(comp) || comp < COMPRIMENTO_PONTEIRA_MIN_MM - 1e-6 || comp > COMPRIMENTO_PONTEIRA_MAX_MM + 1e-6)) {
      out.push({ codigo: 'quadro-fio-ponteira', severidade: 'erro', mensagem: `O fio "${rotulo}" tem comprimento de ponteira fora de ${COMPRIMENTO_PONTEIRA_MIN_MM} a ${COMPRIMENTO_PONTEIRA_MAX_MM} mm.`, ligacaoId: f.id });
    }
    if (f.ponteira?.cor !== undefined && !(CORES_FIO_QUADRO as readonly string[]).includes(f.ponteira.cor)) {
      out.push({ codigo: 'quadro-fio-ponteira', severidade: 'erro', mensagem: `O fio "${rotulo}" tem cor de ponteira inválida.`, ligacaoId: f.id });
    }
    const o = porId.get(f.de);
    const d = porId.get(f.para);
    if (!f.para.trim() || !d) {
      out.push({ codigo: 'quadro-fio-sem-destino', severidade: 'erro', mensagem: `O fio "${rotulo}" está sem destino válido (${f.para || 'vazio'}).`, ligacaoId: f.id });
      if (f.de.trim()) for (const ponto of [f.de, f.para].filter((x) => x.trim() !== '')) usoPorPonto.set(ponto, [...(usoPorPonto.get(ponto) ?? []), f.id]);
      continue;
    }
    if (!f.de.trim() || !o) {
      out.push({ codigo: 'quadro-fio-sem-origem', severidade: 'erro', mensagem: `O fio "${rotulo}" está sem origem válida (${f.de || 'vazio'}).`, ligacaoId: f.id });
      continue;
    }
    if (f.de === f.para) {
      out.push({ codigo: 'quadro-fio-ponta', severidade: 'erro', mensagem: `O fio "${rotulo}" liga um terminal nele mesmo.`, ligacaoId: f.id });
      continue;
    }
    const chave = [f.de, f.para].sort().join('|');
    if (pares.has(chave)) out.push({ codigo: 'quadro-fio-duplicado', severidade: 'erro', mensagem: `Fio duplicado entre "${o.nome}" e "${d.nome}" (já existe "${pares.get(chave)}").`, ligacaoId: f.id });
    else pares.set(chave, f.id);
    usoPorPonto.set(f.de, [...(usoPorPonto.get(f.de) ?? []), f.id]);
    usoPorPonto.set(f.para, [...(usoPorPonto.get(f.para) ?? []), f.id]);
    ligarGrafo(f.de, f.para);
    // Função do fio coerente com o papel das pontas (neutro×terra nunca ligados entre si).
    const po = o.papel;
    const pd = d.papel;
    const neutroTerra = (po === 'neutro' && pd === 'terra') || (po === 'terra' && pd === 'neutro') ||
      (f.funcao === 'neutro' && (pd === 'terra' || po === 'terra')) || (f.funcao === 'terra' && (pd === 'neutro' || po === 'neutro'));
    if (neutroTerra && o.funcaoBarramento !== 'ponte' && d.funcaoBarramento !== 'ponte' && o.funcaoBarramento !== 'outro' && d.funcaoBarramento !== 'outro') {
      out.push({ codigo: 'quadro-ponte-neutro-terra', severidade: 'aviso', mensagem: `Ponte indevida: neutro e terra não podem ser ligados entre si dentro do quadro (${o.nome} × ${d.nome}).`, ligacaoId: f.id });
    }
  }
  // Terminal com mais de um fio.
  for (const [ponto, lista] of usoPorPonto) {
    if (lista.length > 1) {
      const pt = porId.get(ponto);
      out.push({
        codigo: 'quadro-fio-terminal-multiplo', severidade: 'aviso',
        mensagem: `O terminal "${pt?.nome ?? ponto}" recebe ${lista.length} fios (${lista.join(', ')}); use um fio por terminal.`,
        ligacaoId: lista[0],
      });
    }
  }
  // Terminal sem fio nos módulos ativos (entrada, saída, neutro e terra).
  const passivos = new Set(['CEGO', 'ESPACADOR', 'TAMPA']);
  for (const m of c.modulos ?? []) {
    if (passivos.has(m.tipo)) continue;
    const bornes: Array<[string, string]> = [
      [`borne_entrada_${m.id}`, `a entrada do módulo "${m.id}"`],
      [`borne_saida_${m.id}`, `a saída do módulo "${m.id}"`],
      [`borne_neutro_${m.id}`, `o neutro do módulo "${m.id}"`],
      [`borne_terra_${m.id}`, `o terra do módulo "${m.id}"`],
    ];
    for (const [id, nome] of bornes) {
      if (!porId.has(id)) continue;
      if (!usoPorPonto.has(id)) {
        out.push({ codigo: 'quadro-fio-terminal-sem-fio', severidade: 'aviso', mensagem: `Terminal sem fio: ${nome} (${id}).`, moduloId: m.id });
      }
    }
  }
  // Neutro e terra ligados entre si por caminho de fios (também indireto por barramentos).
  const explorados = new Set<string>();
  const componente: string[] = [];
  const comNeutro = new Set<string>();
  const comTerra = new Set<string>();
  const acharComponente = (inicio: string): void => {
    if (explorados.has(inicio)) return;
    explorados.add(inicio);
    componente.length = 0;
    comNeutro.clear();
    comTerra.clear();
    const pilha = [inicio];
    while (pilha.length > 0) {
      const atual = pilha.pop()!;
      componente.push(atual);
      const pt = porId.get(atual);
      const papel = papelDe(atual) ?? (pt?.funcaoBarramento ? papelDoTipoBarramento(pt.funcaoBarramento) : undefined);
      if (papel === 'neutro') comNeutro.add(atual);
      if (papel === 'terra') comTerra.add(atual);
      for (const viz of adj.get(atual) ?? []) {
        if (!explorados.has(viz)) {
          explorados.add(viz);
          pilha.push(viz);
        }
      }
    }
    if (comNeutro.size > 0 && comTerra.size > 0) {
      // Ignora componentes de ponte/equipotencial que existem de propósito.
      const temPonte = componente.some((id) => {
        const pt = porId.get(id);
        return pt?.funcaoBarramento === 'ponte' || pt?.funcaoBarramento === 'equipotencial' || pt?.funcaoBarramento === 'outro';
      });
      if (!temPonte) {
        const a = [...comNeutro][0]!;
        const b = [...comTerra][0]!;
        out.push({
          codigo: 'quadro-ponte-neutro-terra', severidade: 'aviso',
          mensagem: `Neutro e terra estão ligados entre si por fios (${porId.get(a)?.nome ?? a} × ${porId.get(b)?.nome ?? b}).`,
        });
      }
    }
  };
  for (const id of porId.keys()) {
    if ((usoPorPonto.get(id)?.length ?? 0) > 0) acharComponente(id);
  }
  // Avisos do roteador: fio sem rota, canal cheio e cruzamentos.
  for (const a of res.avisos) {
    if (a.codigo === 'canal-cheio') {
      out.push({ codigo: 'quadro-fio-canal-cheio', severidade: 'aviso', mensagem: a.mensagem });
    } else if (a.codigo.startsWith('fio-sem')) {
      out.push({ codigo: `quadro-${a.codigo}`, severidade: a.severidade === 'erro' ? 'erro' : 'aviso', mensagem: a.mensagem, ...(a.fioId ? { ligacaoId: a.fioId } : {}) });
    } else {
      out.push({ codigo: `quadro-${a.codigo}`, severidade: a.severidade, mensagem: a.mensagem, ...(a.fioId ? { ligacaoId: a.fioId } : {}) });
    }
  }
  if (res.cruzamentos.length > 0) {
    out.push({
      codigo: 'quadro-fio-cruzamentos', severidade: 'aviso',
      mensagem: `${res.cruzamentos.length} cruzamento(s) inevitável(is) entre fios; use o deslocamento de camada de um diâmetro para indicar quem passa por cima.`,
    });
  }
  return out;
}

