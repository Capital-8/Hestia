import type { CircuitoEletrico } from './circuitosEletricos.ts';
import { totalDoCircuito } from './circuitosEletricos.ts';
import type { Id, Project } from './types.ts';
import type { CurvaDisjuntor, FaseModulo, ModuloQuadro, TipoModuloQuadro } from './quadroModulos.ts';
import { capacidadesEfetivasDosTrilhos, dimensoesModuloQuadro, disporModulosQuadro } from './quadroModulos.ts';
import { calcularEquilibrioFases, configuracaoDeMontagem, dimensoesMontagemDoQuadro, polosOcupados, polosPelaTensao } from './quadroMontagem.ts';
import { CORRENTES_CAIXA_MOLDADA, capacidadeInterrupcaoPadraoKa } from './moduloDinPotenciaDados.ts';
import { posicaoLivreParaPotencia } from './moduloDinPotenciaMontagem.ts';
import { tabelasDoProjeto } from './tabelasDimensionamentoPadrao.ts';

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
    .sort((a, b) => {
    const ax = a.nome.match(/\d+|\D+/g) ?? [];
    const bx = b.nome.match(/\d+|\D+/g) ?? [];
    for (let i = 0; i < Math.min(ax.length, bx.length); i++) {
      const x = ax[i]!, y = bx[i]!;
      if (/^\d+$/.test(x) && /^\d+$/.test(y)) { const d = Number(x) - Number(y); if (d !== 0) return d; }
      else { const d = x.localeCompare(y); if (d !== 0) return d; }
    }
    return ax.length - bx.length || (a.id < b.id ? -1 : 1);
  });
  const tabela = tabelasDoProjeto(p).disjuntoresA;
  const avisos: string[] = [];
  const modulos: ModuloQuadro[] = [];
  let seq = 0;
  const novoId = (): string => `m${++seq}`;

  // Geral à esquerda: corrente total calculada = soma das correntes dos circuitos. Acima de 125 A usa disjuntor de
  // caixa moldada (regra visível e desativável); geral trifásico com caixa moldada usa 4 polos (3 fases + neutro).
  const cargaTotal = circuitos.reduce((s, c) => s + totalDoCircuito(c), 0);
  const tensaoGeral = circuitos.find((c) => c.tensao > 0)?.tensao ?? 127;
  const tensoes = circuitos.map((c) => c.tensao).filter((v) => v > 0);
  const maiorTensao = tensoes.length > 0 ? Math.max(...tensoes) : 127;
  // A corrente geral vem da carga total do quadro pela maior tensão de alimentação (nas redes mistas de 127/220 V,
  // dividir pela tensão de linha evita somar correntes de ramais em fases diferentes como se fossem série).
  const ibGeral = maiorTensao > 0 ? cargaTotal / maiorTensao : 0;
  const correnteTotalCalculada = ibGeral;
  const trifasico = tensaoGeral >= 300 || (circuitos.length > 0 && circuitos.every((c) => c.tensao >= 300));
  const bifasico = circuitos.some((c) => polosPelaTensao(c.tensao) >= 2) || tensaoGeral >= 200;
  if (usarMoldada && correnteTotalCalculada > 125) {
    const correnteMoldada = [...CORRENTES_CAIXA_MOLDADA].find((x) => x >= Math.max(correnteTotalCalculada, 100) - 1e-9)
      ?? CORRENTES_CAIXA_MOLDADA[CORRENTES_CAIXA_MOLDADA.length - 1] ?? 630;
    const polosGeral = trifasico ? 4 : bifasico ? 3 : 2;
    modulos.push({
      id: novoId(), tipo: 'CAIXA_MOLDADA', polos: polosGeral, corrente: correnteMoldada, curva: 'C', ligado: true,
      fase: 'R', rotulo: 'Geral', capacidadeInterrupcaoKa: capacidadeInterrupcaoPadraoKa('CAIXA_MOLDADA', correnteMoldada),
    });
  } else {
    const correnteGeral = [...tabela].filter((x) => x > 0).sort((a, b) => a - b).find((x) => x >= Math.max(ibGeral, 40) - 1e-9) ?? [...tabela].sort((a, b) => b - a)[0] ?? 63;
    const polosGeral = trifasico ? 4 : 3;
    modulos.push({ id: novoId(), tipo: 'GERAL', polos: polosGeral, corrente: correnteGeral, curva: 'C', ligado: true, fase: 'R', rotulo: 'Geral' });
  }

  // DPS de 2 polos (proteção de entrada) quando há circuitos.
  if (circuitos.length > 0) modulos.push({ id: novoId(), tipo: 'DPS', polos: 2, corrente: 20, curva: 'C', ligado: true, rotulo: 'DPS' });

  // Disjuntores por circuito, com curva B para iluminação/alarme/emergência e C para tomadas. A fase é atribuída depois
  // do encaixe nos trilhos, pelo método guloso da maior carga primeiro, só entre os módulos que realmente couberam.
  let disjuntores = 0;
  const circuitosElegiveisDr: CircuitoEletrico[] = [];
  for (const cir of circuitos) {
    const polos = polosPelaTensao(cir.tensao);
    const corrente = correnteDoCircuito(p, cir, tabela);
    const curva: CurvaDisjuntor = cir.tipo === 'iluminacao' || cir.tipo === 'alarme' || cir.tipo === 'emergencia' ? 'B' : 'C';
    modulos.push({
      id: novoId(), tipo: `${polos}P` as TipoModuloQuadro, polos, corrente, curva,
      ligado: true, circuitoId: cir.id, rotulo: cir.nome,
    });
    disjuntores += 1;
    if (circuitoEhTomadaOuMolhado(cir)) circuitosElegiveisDr.push(cir);
  }

  // DR agrupando tomadas/áreas molhadas em grupos de até 4 circuitos (2P até 2 circuitos, 4P acima).
  const drs: ModuloQuadro[] = [];
  for (let i = 0; i < circuitosElegiveisDr.length; i += 4) {
    const grupo = circuitosElegiveisDr.slice(i, i + 4);
    const polosDr = grupo.length <= 2 ? 2 : 4;
    const maxCorrente = Math.max(...grupo.map((c) => correnteDoCircuito(p, c, tabela)));
    drs.push({
      id: novoId(), tipo: polosDr === 2 ? 'DR2P' : 'DR4P', polos: polosDr,
      corrente: [...tabela].filter((x) => x > 0).sort((a, b) => a - b).find((x) => x >= maxCorrente - 1e-9) ?? maxCorrente,
      curva: 'C', ligado: true, circuitoId: grupo[0]!.id, circuitosIds: grupo.map((c) => c.id),
      rotulo: grupo.map((c) => c.nome).join(' / '),
    });
  }
  // Insere os DR depois do DPS e antes dos disjuntores.
  const posDps = modulos.findIndex((m) => m.tipo === 'DPS');
  modulos.splice(posDps >= 0 ? posDps + 1 : 1, 0, ...drs);

  // Posiciona em ordem nos trilhos, respeitando a capacidade física efetiva (largura útil, altura e trilhos configurados).
  const posicionados: ModuloQuadro[] = [];
  const capacidades = capacidadesEfetivasDosTrilhos(d.modulosDIN, {
    L: d.L, A: d.A, trilhos: d.trilhos, posicoesPorTrilho: d.posicoesPorTrilho,
    ...(d.trilhosConfig ? { trilhosConfig: d.trilhosConfig } : {}),
  });
  const capacidadeTotal = capacidades.reduce((s, c) => s + c, 0);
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
  const faltantes: Array<{ rotulo: string; polos: number }> = [];
  for (const m of modulos) {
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
  const reservas: ModuloQuadro[] = [];
  while (polosReserva > 0) {
    const polos = Math.min(4, polosReserva);
    if (!avancarAteCaber(polos)) break;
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
    const pos = posicaoLivreParaPotencia(d, dim.larguraMm, dim.alturaMm, ocupados);
    if (!pos.ok) {
      avisos.push(`O disjuntor de caixa moldada como geral não coube na placa de montagem (${dim.larguraMm} × ${dim.alturaMm} mm); escolha uma posição de potência ou aumente o quadro.`);
      continue;
    }
    comPotenciaSegura.push({ ...m, posicaoPotenciaMm: { x: pos.x, z: pos.z } });
  }
  posicionados.length = 0;
  posicionados.push(...comPotenciaSegura);
  // Fases: guloso pela maior carga primeiro (LPT), só com os disjuntores que couberam no quadro. O 3P reparte a
  // potência igualmente entre as três fases; 1P/2P vão para a fase menos carregada. O DR herda a fase do primeiro
  // circuito do grupo (não soma carga de novo no cálculo de equilíbrio).
  const carga: Record<FaseModulo, number> = { R: 0, S: 0, T: 0 };
  const fasePorCircuito = new Map<string, FaseModulo>();
  const disjuntoresComCircuito = posicionados
    .filter((m) => (m.tipo === '1P' || m.tipo === '2P' || m.tipo === '3P') && m.circuitoId !== undefined)
    .map((m) => {
      const cir = p.circuitosEletricos?.[m.circuitoId!];
      return { modulo: m, va: cir ? Math.max(0, totalDoCircuito(cir)) : 0, nome: cir?.nome ?? m.rotulo ?? m.id };
    })
    .sort((a, b) => b.va - a.va || a.nome.localeCompare(b.nome, 'pt', { numeric: true }) || (a.modulo.id < b.modulo.id ? -1 : 1));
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
