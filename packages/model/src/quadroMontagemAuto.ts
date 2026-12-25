import type { CircuitoEletrico } from './circuitosEletricos.ts';
import { totalDoCircuito } from './circuitosEletricos.ts';
import type { Component, Id, Project } from './types.ts';
import type { CurvaDisjuntor, FaseModulo, ModuloQuadro, TipoModuloQuadro } from './quadroModulos.ts';
import { capacidadesEfetivasDosTrilhos, dimensoesModuloQuadro, disporModulosQuadro } from './quadroModulos.ts';
import { calcularEquilibrioFases, configuracaoDeMontagem, dimensoesMontagemDoQuadro, faixasDosBarramentosDoQuadro, polosOcupados, polosPelaTensao } from './quadroMontagem.ts';
import { correnteGeralDoQuadro } from './correnteQuadro.ts';
import { compararNomeEmOrdemNumerica } from './ordemNatural.ts';
import { CORRENTES_CAIXA_MOLDADA, capacidadeInterrupcaoPadraoKa, correntesPadraoDoTipo } from './moduloDinPotenciaDados.ts';
import { posicaoLivreParaPotencia } from './moduloDinPotenciaMontagem.ts';
import { tabelasDoProjeto } from './tabelasDimensionamentoPadrao.ts';
import { capacidadeDaSecaoA } from './quadroLigacoes.ts';
import { avaliarCargaDoDr, type AvaliacaoCargaDr } from './quadroDrCarga.ts';

/*
 * Auto-montagem do quadro de distribuição (ficha elet-quadro-montagem): proposta pura a partir dos circuitos do
 * projeto, separada de `quadroMontagem.ts` para manter o módulo pequeno.
 */

export interface ResumoAutoMontagem {
  circuitos: number;
  disjuntores: number;
  drs: number;
  dps: number;
  geral: number;
  reservas: number;
  polosUsados: number;
  polosReserva: number;
  posicoesLivres: number;
  faseR: number;
  faseS: number;
  faseT: number;
  trilhosUsados: number;
  /** Quantidade de disjuntores de caixa moldada usados como geral (regra acima de 125 A). */
  caixaMoldada: number;
}

export interface ResultadoAutoMontagem {
  quadroId: Id;
  modulos: ModuloQuadro[];
  resumo: ResumoAutoMontagem;
  avisos: string[];
}

function correnteDoCircuito(p: Project, cir: CircuitoEletrico, tabela: readonly number[]): number {
  const escolhida = p.dimensionamentoEletrico?.escolhas?.[cir.id]?.disjuntorA;
  if (typeof escolhida === 'number' && Number.isFinite(escolhida) && escolhida > 0) return escolhida;
  const va = totalDoCircuito(cir);
  const ib = cir.tensao > 0 ? va / cir.tensao : 0;
  const lista = [...tabela].filter((x) => Number.isFinite(x) && x > 0).sort((a, b) => a - b);
  const achado = lista.find((x) => x >= ib - 1e-9);
  if (achado !== undefined) return achado;
  return lista[lista.length - 1] ?? Math.max(16, Math.ceil(ib));
}

export { avaliarCargaDoDr, avaliarCargaDoDrNoQuadro, condutoresDoCircuitoNoDr, type AvaliacaoCargaDr, type CondutorDr } from './quadroDrCarga.ts';

/** Seção do condutor de alimentação do quadro (mm²): ligações/fios de entrada do próprio componente; null sem dado. */
export function secaoAlimentacaoDoQuadro(_p: Project, componente: Component): number | null {
  let maior = 0;
  const considerar = (valor: unknown): void => {
    if (typeof valor === 'number' && Number.isFinite(valor) && valor > maior) maior = valor;
  };
  for (const l of componente.ligacoesQuadro ?? []) {
    if (!/entrada_geral|alimentador|alimentacao/i.test(`${l.origem} ${l.destino}`)) continue;
    considerar(l.secaoMm2);
  }
  for (const f of componente.fiosQuadro ?? componente.fios ?? []) {
    if (!/entrada_geral|alimentador|alimentacao/i.test(`${f.de} ${f.para}`)) continue;
    considerar(f.secaoMm2);
  }
  return maior > 0 ? maior : null;
}

/** Capacidade (A) do condutor de alimentação pelas tabelas do projeto (ou tabela típica quando a seção não consta). */
export function capacidadeAlimentacaoDoQuadro(p: Project, componente: Component): number | null {
  const secao = secaoAlimentacaoDoQuadro(p, componente);
  if (secao === null) return null;
  const tabela = tabelasDoProjeto(p).correntePorSecao.filter((l) => Number.isFinite(l.secaoMm2) && Number.isFinite(l.correnteA) && l.secaoMm2 > 0 && l.correnteA > 0);
  const exata = tabela.find((l) => Math.abs(l.secaoMm2 - secao) < 1e-9);
  if (exata) return exata.correnteA;
  const tipica = capacidadeDaSecaoA(secao);
  if (tipica > 0) return tipica;
  const menorIgual = tabela.filter((l) => l.secaoMm2 <= secao + 1e-9).sort((a, b) => b.secaoMm2 - a.secaoMm2)[0];
  return menorIgual?.correnteA ?? null;
}

/** Escolha do disjuntor geral automático: corrente do quadro <= geral <= capacidade do condutor de alimentação. */
export function escolherGeralAutomatico(
  _p: Pick<Project, 'dimensionamentoEletrico'>,
  correnteQuadroA: number,
  capacidadeCondutorA: number | null,
  usarMoldada: boolean,
  tabelaDisjuntores: readonly number[],
): { tipo: 'GERAL' | 'CAIXA_MOLDADA'; corrente: number } {
  const tabela: number[] = [...tabelaDisjuntores].filter((x) => Number.isFinite(x) && x > 0).sort((a, b) => a - b);
  const moldadas: number[] = [...CORRENTES_CAIXA_MOLDADA].filter((x) => Number.isFinite(x) && x > 0).sort((a, b) => a - b);
  if (capacidadeCondutorA === null || !Number.isFinite(capacidadeCondutorA) || capacidadeCondutorA <= 0) {
    if (usarMoldada && correnteQuadroA > 125) {
      const corrente = moldadas.find((x) => x >= Math.max(correnteQuadroA, 100) - 1e-9) ?? moldadas[moldadas.length - 1] ?? 630;
      return { tipo: 'CAIXA_MOLDADA', corrente };
    }
    const corrente = tabela.find((x) => x >= Math.max(correnteQuadroA, 40) - 1e-9) ?? tabela[tabela.length - 1] ?? 63;
    return { tipo: 'GERAL', corrente };
  }
  const candidatos = [...new Set([...tabela, ...moldadas])].sort((a, b) => a - b);
  const cabe = candidatos.filter((x) => x <= capacidadeCondutorA + 1e-9);
  const compativeis = cabe.filter((x) => x >= Math.max(correnteQuadroA, 40) - 1e-9);
  if (compativeis.length > 0) {
    const corrente = compativeis[0]!;
    const ehMoldada = moldadas.includes(corrente) && !tabela.includes(corrente);
    const tipo = usarMoldada && correnteQuadroA > 125 ? 'CAIXA_MOLDADA' : ehMoldada ? 'CAIXA_MOLDADA' : 'GERAL';
    return { tipo, corrente };
  }
  // Carga acima da capacidade do condutor: não há disjuntor que cumpra as duas pontas; mantém o maior que o condutor suporta.
  const maior = cabe[cabe.length - 1] ?? tabela[0] ?? 40;
  return { tipo: moldadas.includes(maior) && !tabela.includes(maior) ? 'CAIXA_MOLDADA' : 'GERAL', corrente: maior };
}

function circuitoEhTomadaOuMolhado(cir: CircuitoEletrico): boolean {
  if (cir.tipo === 'tomadas_uso_geral' || cir.tipo === 'tomadas_uso_especifico') return true;
  const nome = cir.nome.toLowerCase();
  return /(banho|banheiro|cozinha|servi|lavand|area molhada|área molhada|chuveiro|torneira|pia|tanque|maquina|máquina|wc)/.test(nome);
}

/**
 * Gera a montagem automática a partir dos circuitos do quadro: um disjuntor por circuito (corrente e polos pela tensão),
 * geral à esquerda, DPS, DR agrupando tomadas/áreas molhadas, reserva de 20% em blocos cegos, equilíbrio de fases
 * (R/S/T) e preenchimento dos trilhos em ordem. Devolve só a proposta; aplicar é papel do comando/interface.
 */
export function gerarAutoMontagem(p: Project, quadroId: Id, opcoes: { usarCaixaMoldadaAcima125A?: boolean } = {}): ResultadoAutoMontagem {
  const componente = p.elements[quadroId];
  if (componente?.kind !== 'component') throw new Error(`Quadro inexistente: ${quadroId}`);
  const d = dimensoesMontagemDoQuadro(p, componente);
  const cfg = configuracaoDeMontagem(p, componente);
  const usarMoldada = opcoes.usarCaixaMoldadaAcima125A ?? cfg.usarCaixaMoldadaAcima125A;
  const circuitos = Object.values(p.circuitosEletricos ?? {})
    .filter((c) => c.quadroId === quadroId)
    .sort((a, b) => compararNomeEmOrdemNumerica(a.nome, b.nome) || (a.id < b.id ? -1 : 1));
  const tabela = tabelasDoProjeto(p).disjuntoresA;
  const avisos: string[] = [];
  const modulos: ModuloQuadro[] = [];
  let seq = 0;
  const novoId = (): string => `m${++seq}`;

  // Geral à esquerda: corrente total calculada pela carga e pelo tipo de rede de cada circuito (uma, duas ou três fases;
  // nas monofásicas de 127 V distribuídas em fases, vale a fase mais carregada). Acima de 125 A usa disjuntor de caixa
  // moldada (regra visível e desativável); geral trifásico com caixa moldada usa 4 polos (3 fases + neutro).
  const tensaoGeral = circuitos.find((c) => c.tensao > 0)?.tensao ?? 127;
  const ibGeral = correnteGeralDoQuadro(circuitos.map((c) => ({ tensao: c.tensao, potenciaVA: totalDoCircuito(c) })));
  const correnteTotalCalculada = ibGeral;
  const trifasico = tensaoGeral >= 300 || (circuitos.length > 0 && circuitos.every((c) => c.tensao >= 300));
  const bifasico = circuitos.some((c) => polosPelaTensao(c.tensao) >= 2) || tensaoGeral >= 200;
  const capacidadeAlimentador = capacidadeAlimentacaoDoQuadro(p, componente);
  const geralAuto = escolherGeralAutomatico(p, correnteTotalCalculada, capacidadeAlimentador, usarMoldada, tabela);
  if (geralAuto.tipo === 'CAIXA_MOLDADA') {
    const polosGeral = trifasico ? 4 : bifasico ? 3 : 2;
    modulos.push({
      id: novoId(), tipo: 'CAIXA_MOLDADA', polos: polosGeral, corrente: geralAuto.corrente, curva: 'C', ligado: true,
      fase: 'R', rotulo: 'Geral', capacidadeInterrupcaoKa: capacidadeInterrupcaoPadraoKa('CAIXA_MOLDADA', geralAuto.corrente),
    });
  } else {
    const polosGeral = trifasico ? 4 : 3;
    modulos.push({ id: novoId(), tipo: 'GERAL', polos: polosGeral, corrente: geralAuto.corrente, curva: 'C', ligado: true, fase: 'R', rotulo: 'Geral' });
  }

  // DPS de 2 polos (proteção de entrada) quando há circuitos.
  if (circuitos.length > 0) modulos.push({ id: novoId(), tipo: 'DPS', polos: 2, corrente: 20, curva: 'C', ligado: true, rotulo: 'DPS' });

  // Disjuntores por circuito, com curva B para iluminação/alarme/emergência e C para tomadas. A fase é atribuída depois
  // do encaixe nos trilhos, pelo método guloso da maior carga primeiro, só entre os módulos que realmente couberam.
  let disjuntores = 0;
  const circuitosElegiveisDr: CircuitoEletrico[] = [];
  const modulosDisjuntores: ModuloQuadro[] = [];
  for (const cir of circuitos) {
    const polos = polosPelaTensao(cir.tensao);
    const corrente = correnteDoCircuito(p, cir, tabela);
    const curva: CurvaDisjuntor = cir.tipo === 'iluminacao' || cir.tipo === 'alarme' || cir.tipo === 'emergencia' ? 'B' : 'C';
    modulosDisjuntores.push({
      id: novoId(), tipo: `${polos}P` as TipoModuloQuadro, polos, corrente, curva,
      ligado: true, circuitoId: cir.id, rotulo: cir.nome,
    });
    disjuntores += 1;
    if (circuitoEhTomadaOuMolhado(cir)) circuitosElegiveisDr.push(cir);
  }

  // DR agrupando tomadas/áreas molhadas em grupos de até 4 circuitos. A carga e os polos saem das fases reais dos
  // disjuntores já posicionados: 127 V soma na fase e no neutro; 220 V soma nas duas fases; sem fator de demanda.
  // O valor comercial nunca fica abaixo da carga nem do maior disjuntor; se o grupo passa do maior DR comercial,
  // ele é dividido em mais de um DR (o que não couber nos trilhos segue o aviso normal de falta de módulo).
  const correntesDr = [...new Set(correntesPadraoDoTipo('DR2P'))].filter((x) => Number.isFinite(x) && x > 0).sort((a, b) => a - b);
  const maiorCorrenteDr = correntesDr[correntesDr.length - 1] ?? 125;
  interface EspecDr {
    id: Id;
    polos: 2 | 4;
    corrente: number;
    circuitoId: Id;
    circuitosIds: Id[];
    rotulo: string;
  }
  const idsDr = new Map<string, Id>();
  const idDoGrupoDr = (grupo: readonly CircuitoEletrico[]): Id => {
    const chave = grupo.map((c) => c.id).join('|');
    let id = idsDr.get(chave);
    if (id === undefined) { id = novoId(); idsDr.set(chave, id); }
    return id;
  };
  const moduloDeDr = (s: EspecDr): ModuloQuadro => ({
    id: s.id, tipo: s.polos === 2 ? 'DR2P' : 'DR4P', polos: s.polos,
    corrente: s.corrente, curva: 'C', ligado: true, circuitoId: s.circuitoId, circuitosIds: [...s.circuitosIds],
    rotulo: s.rotulo,
  });
  // Proposta inicial pela regra antiga (só para posicionar e descobrir as fases reais dos disjuntores).
  const especsProvisorias: EspecDr[] = [];
  for (let i = 0; i < circuitosElegiveisDr.length; i += 4) {
    const grupo = circuitosElegiveisDr.slice(i, i + 4);
    const polos: 2 | 4 = grupo.length <= 2 ? 2 : 4;
    const correntes = grupo.map((c) => correnteDoCircuito(p, c, tabela));
    const somaCorrentes = correntes.reduce((soma, x) => soma + x, 0);
    const maxCorrente = Math.max(somaCorrentes, ...correntes);
    const corrente = correntesDr.find((x) => x >= maxCorrente - 1e-9) ?? Math.max(maxCorrente, maiorCorrenteDr);
    especsProvisorias.push({
      id: idDoGrupoDr(grupo), polos, corrente,
      circuitoId: grupo[0]!.id, circuitosIds: grupo.map((c) => c.id), rotulo: grupo.map((c) => c.nome).join(' / '),
    });
  }

  const capacidades = capacidadesEfetivasDosTrilhos(d.modulosDIN, {
    L: d.L, A: d.A, trilhos: d.trilhos, posicoesPorTrilho: d.posicoesPorTrilho,
    ...(d.trilhosConfig ? { trilhosConfig: d.trilhosConfig } : {}),
  });
  const capacidadeTotal = capacidades.reduce((s, c) => s + c, 0);

  const posicionarModulos = (lista: readonly ModuloQuadro[]): {
    posicionados: ModuloQuadro[];
    faltantes: Array<{ rotulo: string; polos: number }>;
    fim: { trilho: number; slot: number };
  } => {
    const posicionados: ModuloQuadro[] = [];
    const faltantes: Array<{ rotulo: string; polos: number }> = [];
    let trilho = 1;
    let slot = 0;
    const avancarAteCaber = (polos: number): boolean => {
      while (trilho <= capacidades.length) {
        const cap = capacidades[trilho - 1] ?? 0;
        if (slot + polos <= cap) return true;
        trilho += 1;
        slot = 0;
      }
      return false;
    };
    for (const m of lista) {
      if (m.tipo === 'CAIXA_MOLDADA') {
        posicionados.push({ ...m });
        continue;
      }
      const polos = polosOcupados(m);
      if (!avancarAteCaber(polos)) {
        faltantes.push({ rotulo: m.rotulo ?? m.id, polos });
        continue;
      }
      posicionados.push({ ...m, trilho, slot });
      slot += polos;
    }
    return { posicionados, faltantes, fim: { trilho, slot } };
  };

  const atribuirFases = (posicionados: ModuloQuadro[]): Map<Id, FaseModulo> => {
    const carga: Record<FaseModulo, number> = { R: 0, S: 0, T: 0 };
    const fasePorCircuito = new Map<Id, FaseModulo>();
    const disjuntoresComCircuito = posicionados
      .filter((m) => (m.tipo === '1P' || m.tipo === '2P' || m.tipo === '3P') && m.circuitoId !== undefined)
      .map((m) => {
        const cir = p.circuitosEletricos?.[m.circuitoId!];
        return { modulo: m, va: cir ? Math.max(0, totalDoCircuito(cir)) : 0, nome: cir?.nome ?? m.rotulo ?? m.id };
      })
      .sort((a, b) => b.va - a.va || compararNomeEmOrdemNumerica(a.nome, b.nome) || (a.modulo.id < b.modulo.id ? -1 : 1));
    for (const { modulo, va } of disjuntoresComCircuito) {
      const fase = (['R', 'S', 'T'] as const).reduce((menor, f) => (carga[f] < carga[menor] ? f : menor), 'R');
      modulo.fase = fase;
      if (modulo.tipo === '3P') {
        carga.R += va / 3;
        carga.S += va / 3;
        carga.T += va / 3;
      } else {
        carga[fase] += va;
      }
      if (modulo.circuitoId !== undefined) fasePorCircuito.set(modulo.circuitoId, fase);
    }
    for (const m of posicionados) {
      if (m.tipo !== 'DR2P' && m.tipo !== 'DR4P') continue;
      const ids = [m.circuitoId, ...(m.circuitosIds ?? [])].filter((x): x is Id => typeof x === 'string');
      m.fase = ids.map((id) => fasePorCircuito.get(id)).find((x): x is FaseModulo => x !== undefined)
        ?? (['R', 'S', 'T'] as const).reduce((menor, f) => (carga[f] < carga[menor] ? f : menor), 'R');
    }
    return fasePorCircuito;
  };

  const fasesBase = atribuirFases(modulosDisjuntores.map((m) => ({ ...m })));
  const especsFinaisDe = (fases: ReadonlyMap<Id, FaseModulo>): EspecDr[] => {
    // Circuito cujo disjuntor não coube no quadro ainda conta no DR: usa a fase prevista para ele fora do recorte
    // de ocupação, para o dimensionamento não oscilar com o número de módulos que cabem.
    const fasesCompletas = new Map<Id, FaseModulo>(fasesBase);
    for (const [id, fase] of fases) fasesCompletas.set(id, fase);
    const avaliar = (lista: readonly CircuitoEletrico[]): AvaliacaoCargaDr =>
      avaliarCargaDoDr(lista, fasesCompletas, (cir) => correnteDoCircuito(p, cir, tabela));
    const out: EspecDr[] = [];
    for (let i = 0; i < circuitosElegiveisDr.length; i += 4) {
      const grupo = circuitosElegiveisDr.slice(i, i + 4);
      const subgrupos: CircuitoEletrico[][] = [];
      let atual: CircuitoEletrico[] = [];
      for (const cir of grupo) {
        const candidato = [...atual, cir];
        if (atual.length === 0 || avaliar(candidato).necessariaA <= maiorCorrenteDr + 1e-9) {
          atual.push(cir);
        } else {
          subgrupos.push(atual);
          atual = [cir];
        }
      }
      if (atual.length > 0) subgrupos.push(atual);
      for (const subgrupo of subgrupos) {
        const av = avaliar(subgrupo);
        const corrente = correntesDr.find((x) => x >= av.necessariaA - 1e-9) ?? maiorCorrenteDr;
        out.push({
          id: idDoGrupoDr(subgrupo), polos: av.polos, corrente,
          circuitoId: subgrupo[0]!.id, circuitosIds: subgrupo.map((c) => c.id),
          rotulo: subgrupo.map((c) => c.nome).join(' / '),
        });
      }
    }
    return out;
  };
  const mesmaEstruturaDr = (a: readonly EspecDr[], b: readonly EspecDr[]): boolean =>
    a.length === b.length && a.every((x, i) => {
      const y = b[i]!;
      return x.id === y.id && x.polos === y.polos && x.circuitoId === y.circuitoId
        && x.circuitosIds.length === y.circuitosIds.length && x.circuitosIds.every((id, j) => id === y.circuitosIds[j]);
    });

  let especsAtuais = especsProvisorias;
  let especsFinais = especsProvisorias;
  let corePosicionados: ModuloQuadro[] = [];
  let coreFaltantes: Array<{ rotulo: string; polos: number }> = [];
  let fimDoNucleo = { trilho: 1, slot: 0 };
  let convergiu = false;
  for (let volta = 0; volta < 12; volta += 1) {
    const lista = [
      ...modulos,
      ...especsAtuais.map(moduloDeDr),
      ...modulosDisjuntores.map((m) => ({ ...m })),
    ];
    const r = posicionarModulos(lista);
    const fases = atribuirFases(r.posicionados);
    const novas = especsFinaisDe(fases);
    corePosicionados = r.posicionados;
    coreFaltantes = r.faltantes;
    fimDoNucleo = r.fim;
    especsFinais = novas;
    if (mesmaEstruturaDr(especsAtuais, novas)) {
      const porId = new Map(novas.map((s) => [s.id, s]));
      for (const m of corePosicionados) {
        if (m.tipo !== 'DR2P' && m.tipo !== 'DR4P') continue;
        const s = porId.get(m.id);
        if (!s) continue;
        m.tipo = s.polos === 2 ? 'DR2P' : 'DR4P';
        m.polos = s.polos;
        m.corrente = s.corrente;
        m.circuitoId = s.circuitoId;
        m.circuitosIds = [...s.circuitosIds];
        m.rotulo = s.rotulo;
      }
      convergiu = true;
      break;
    }
    especsAtuais = novas;
  }
  if (!convergiu) {
    const lista = [
      ...modulos,
      ...especsFinais.map(moduloDeDr),
      ...modulosDisjuntores.map((m) => ({ ...m })),
    ];
    const r = posicionarModulos(lista);
    atribuirFases(r.posicionados);
    corePosicionados = r.posicionados;
    coreFaltantes = r.faltantes;
    fimDoNucleo = r.fim;
  }
  const drs = especsFinais.map(moduloDeDr);
  const posicionados: ModuloQuadro[] = corePosicionados;
  const faltantes = coreFaltantes;

  if (faltantes.length > 0) {
    const polosFaltando = faltantes.reduce((soma, f) => soma + f.polos, 0);
    const posicoes = `${polosFaltando} ${polosFaltando === 1 ? 'posição' : 'posições'} DIN`;
    avisos.push(faltantes.length === 1
      ? `Falta 1 módulo (${posicoes}) para caber tudo no quadro de ${capacidadeTotal} posições.`
      : `Faltam ${faltantes.length} módulos (${posicoes}) para caber tudo no quadro de ${capacidadeTotal} posições.`);
    for (const f of faltantes) {
      avisos.push(`O módulo "${f.rotulo}" ficou de fora: o quadro de ${capacidadeTotal} posições não tem mais espaço.`);
    }
  }

  // Reserva de 20% em blocos cegos (módulos vazios), limitada ao espaço livre real dos trilhos.
  const polosUsados = posicionados.reduce((s, m) => s + polosOcupados(m), 0);
  const reservaAlvo = polosUsados > 0 ? Math.ceil(polosUsados * 0.2) : 0;
  const livres = Math.max(0, capacidadeTotal - polosUsados);
  let polosReserva = Math.min(reservaAlvo, livres);
  let { trilho, slot } = fimDoNucleo;
  const avancarReserva = (polos: number): boolean => {
    while (trilho <= capacidades.length) {
      const cap = capacidades[trilho - 1] ?? 0;
      if (slot + polos <= cap) return true;
      trilho += 1;
      slot = 0;
    }
    return false;
  };
  const reservas: ModuloQuadro[] = [];
  while (polosReserva > 0) {
    const polos = Math.min(4, polosReserva);
    if (!avancarReserva(polos)) break;
    const bloco: ModuloQuadro = { id: novoId(), tipo: 'CEGO', polos, corrente: 16, curva: 'C', ligado: true, trilho, slot, rotulo: 'Reserva' };
    posicionados.push(bloco);
    reservas.push(bloco);
    slot += polos;
    polosReserva -= polos;
  }
  if (reservaAlvo > polosReserva && polosReserva > 0) avisos.push('A reserva de 20% não coube inteira no quadro; complete com um quadro maior.');

  // Posição de potência da caixa moldada: procura lugar livre no espelho (inferior/lateral), sem sobrepor trilhos/módulos.
  // Quando não há lugar livre, a caixa moldada fica de fora com aviso (nunca devolve posição inválida).
  const comPotenciaSegura: ModuloQuadro[] = [];
  for (const m of posicionados) {
    if (m.tipo !== 'CAIXA_MOLDADA') {
      comPotenciaSegura.push(m);
      continue;
    }
    const dim = dimensoesModuloQuadro(m.tipo, m.polos, m);
    const semPotencia = posicionados.filter((x) => x.tipo !== 'CAIXA_MOLDADA');
    const dispostos = disporModulosQuadro(semPotencia, d);
    const ocupados = dispostos.map((x) => ({ x: x.xInicioMm, z: x.zCentroMm - x.alturaMm / 2, largura: x.larguraMm, altura: x.alturaMm }));
    const pos = posicaoLivreParaPotencia(d, dim.larguraMm, dim.alturaMm, [...ocupados, ...faixasDosBarramentosDoQuadro(p, componente)]);
    if (!pos.ok) {
      avisos.push(`O disjuntor de caixa moldada como geral não coube na placa de montagem (${dim.larguraMm} × ${dim.alturaMm} mm); escolha uma posição de potência ou aumente o quadro.`);
      continue;
    }
    comPotenciaSegura.push({ ...m, posicaoPotenciaMm: { x: pos.x, z: pos.z } });
  }
  posicionados.length = 0;
  posicionados.push(...comPotenciaSegura);

  const usadosTrilhos = new Set(posicionados.map((m) => m.trilho).filter((t) => t !== undefined));
  const eq = calcularEquilibrioFases(p, posicionados);
  const polosReservaFinal = reservas.reduce((s, m) => s + polosOcupados(m), 0);
  const polosEquipamentos = posicionados.reduce((s, m) => s + polosOcupados(m), 0) - polosReservaFinal;
  const resumo: ResumoAutoMontagem = {
    circuitos: circuitos.length,
    disjuntores,
    drs: drs.length,
    dps: posicionados.filter((m) => m.tipo === 'DPS').length,
    geral: posicionados.filter((m) => m.tipo === 'GERAL' || m.tipo === 'CAIXA_MOLDADA').length,
    reservas: reservas.length,
    polosUsados: polosEquipamentos,
    polosReserva: polosReservaFinal,
    posicoesLivres: Math.max(0, capacidadeTotal - polosEquipamentos - polosReservaFinal),
    faseR: eq.porFase.R, faseS: eq.porFase.S, faseT: eq.porFase.T,
    trilhosUsados: usadosTrilhos.size,
    caixaMoldada: posicionados.filter((m) => m.tipo === 'CAIXA_MOLDADA').length,
  };
  return { quadroId, modulos: posicionados, resumo, avisos };
}
