import type { Component, Id, Project } from './types.ts';
import type { ModuloQuadro } from './quadroModulos.ts';
import type { BarramentoQuadro, LigacaoInternaQuadro } from './quadroTipos.ts';
import { barramentosDoQuadro } from './quadroBarramentos.ts';
import { ligarAutomaticamenteQuadro, pontosDeConexaoDoQuadro, secaoMaximaDoBorne, secaoSugeridaPorCorrenteA, type PontoLigacaoQuadro } from './quadroLigacoes.ts';
import { chegadaDoQuadro, PONTOS_FASE_CHEGADA } from './quadroChegada.ts';
import { capacidadeDoBorne, condutoresNoBorne, contextoDeCapacidade, SECAO_DO_PROTETOR, secaoSomadaNoBorne } from './quadroMontarCapacidade.ts';
import { pontosAlimentados } from './quadroMontarAlimentacao.ts';
import { necessidadesDoQuadro } from './quadroMontarLigacao.ts';
import { drDoModuloQuadro, ehDiferencial, ehEloDePente, fasesPorPosicao, numeracaoDosCircuitos } from './quadroMontarPente.ts';

/*
 * "Ligar o que falta": só acrescenta, nunca apaga nem troca o que a pessoa ligou. Disjuntores vizinhos da mesma fonte
 * recebem um pente; quando uma fonte precisa chegar a mais de um lugar, entra uma barra de distribuição daquela fase.
 * Nenhum borne fica com mais condutores do que aceita.
 */

type ProjetoQuadro = Pick<Project, 'componentFamilies' | 'circuitosEletricos'>;
type FuncaoDeFase = 'faseR' | 'faseS' | 'faseT';

/** Maior seção do dente de um barramento pente e do fio que o alimenta. */
const SECAO_MAXIMA_DO_PENTE = 25;
/** Daqui para cima o cabo ocupa o borne inteiro. */
const SECAO_GROSSA_MM2 = 10;

const FASES: readonly FuncaoDeFase[] = ['faseR', 'faseS', 'faseT'];
const TERMINAL_DE_BARRA = /^bus_(.+)_t(\d+)$/;

export interface BarraPedida {
  funcao: FuncaoDeFase;
  /** A barra fica depois deste DR (sem ele, depois do geral). */
  origemDrId?: Id;
  terminais: number;
}

export interface ResultadoLigarFaltantes {
  /** Todas as ligações: as que já existiam, intactas, mais as novas. */
  ligacoes: LigacaoInternaQuadro[];
  novas: LigacaoInternaQuadro[];
  /** Bornes que continuam sem fio ou sem caminho até a chegada. */
  semSolucao: string[];
  /** Os módulos, com a fase que a posição no pente dá aos que ganharam um. */
  modulos: ModuloQuadro[];
  /** Barras de distribuição que precisam existir (ou crescer) antes de terminar. */
  barrasPedidas: BarraPedida[];
  /** Fios automáticos que saíram da fonte para dar lugar à barra (o destino de cada um é alimentado por ela). */
  removidas: string[];
}

/** Barras de fase depois do geral (sem DR) ou depois de um DR. */
export function barrasDeDistribuicao(c: Component, funcao: FuncaoDeFase, origemDrId: Id | undefined): BarramentoQuadro[] {
  return barramentosDoQuadro(c).filter((b) => (b.funcao === funcao || (funcao === 'faseR' && b.funcao === 'fase')) && b.origemDrId === origemDrId);
}

export function ligarOQueFaltaQuadro(p: ProjetoQuadro, original: Component): ResultadoLigarFaltantes {
  const { fases } = chegadaDoQuadro(p, original);
  const posicoes = fasesPorPosicao(p, original, pontosDeConexaoDoQuadro(p, original), fases);
  const c: Component = { ...original, modulos: posicoes.modulos };
  const modulos = c.modulos ?? [];
  const pontos = pontosDeConexaoDoQuadro(p, c);
  const porId = new Map(pontos.map((x) => [x.id, x]));
  const ctx = contextoDeCapacidade(p, c, pontos);
  const atuais = [...(c.ligacoesQuadro ?? [])];
  const feitas = [...atuais];
  const novas: LigacaoInternaQuadro[] = [];
  const barrasPedidas: BarraPedida[] = [];
  const removidas: string[] = [];
  const ids = new Set(atuais.map((l) => l.id));
  const usados = new Set<string>();
  const pares = new Set<string>();
  const par = (a: string, b: string): string => [a, b].sort().join('|');
  for (const l of atuais) {
    usados.add(l.origem);
    usados.add(l.destino);
    pares.add(par(l.origem, l.destino));
  }
  let n = 1;
  const acrescentar = (modelo: Omit<LigacaoInternaQuadro, 'id' | 'origem' | 'destino'>, origem: string, destino: string): boolean => {
    if (pares.has(par(origem, destino))) return false;
    while (ids.has(`l${n}`)) n += 1;
    const nova = { ...modelo, id: `l${n}`, origem, destino, automatico: true };
    ids.add(nova.id);
    pares.add(par(origem, destino));
    usados.add(origem);
    usados.add(destino);
    feitas.push(nova);
    novas.push(nova);
    return true;
  };
  const moduloDe = (pt: PontoLigacaoQuadro): ModuloQuadro | undefined => modulos.find((m) => m.id === pt.moduloId);
  /** O borne recebe mais este condutor: pela quantidade e pela soma das seções no mesmo aperto. */
  const cabe = (id: string, outro: string, secaoMm2: number): boolean => {
    const pt = porId.get(id);
    if (!pt) return true;
    const com = [...feitas, { origem: id, destino: outro, secaoMm2 }];
    return condutoresNoBorne(ctx, pt, com) <= capacidadeDoBorne(ctx, pt) && secaoSomadaNoBorne(pt, com) <= secaoMaximaDoBorne(pt, moduloDe(pt));
  };
  const barras = new Map(barramentosDoQuadro(c).map((b) => [b.id, b]));
  /** Barras que fazem o mesmo papel (mesma função e mesmo DR): são um barramento só, unido por ponte. */
  const irmas = (barraId: string): BarramentoQuadro[] => {
    const b = barras.get(barraId);
    return b ? [b, ...[...barras.values()].filter((x) => x.id !== b.id && x.funcao === b.funcao && x.origemDrId === b.origemDrId)] : [];
  };
  /** Terminal livre mais próximo do sugerido, na mesma barra; sem vaga nela, numa barra do mesmo papel. */
  const terminalLivre = (id: string, secaoMm2: number): string => {
    const m = TERMINAL_DE_BARRA.exec(id);
    const serve = (t: string): boolean => { const pt = porId.get(t); return !pt || secaoMm2 <= secaoMaximaDoBorne(pt, undefined); };
    if (!m || (!usados.has(id) && serve(id))) return id;
    const quer = Number(m[2]);
    for (const barra of irmas(m[1]!)) {
      for (let d = 0; d < barra.terminais + quer; d += 1) {
        for (const t of [quer + d, quer - d]) {
          if (t >= 1 && t <= barra.terminais && !usados.has(`bus_${barra.id}_t${t}`) && serve(`bus_${barra.id}_t${t}`)) return `bus_${barra.id}_t${t}`;
        }
      }
    }
    return id;
  };

  const geral = modulos.find((m) => m.tipo === 'GERAL') ?? modulos.find((m) => m.tipo === 'SECCIONADOR') ?? modulos.find((m) => m.tipo === 'CAIXA_MOLDADA');
  const semFase = new Set(pontos.filter((x) => x.papel === 'fase' && ((x.funcao === 'faseS' && fases < 2) || (x.funcao === 'faseT' && fases < 3))).map((x) => x.id));
  const pedidos = necessidadesDoQuadro(p, c);

  // Neutro, terra, saídas dos circuitos e a chegada no geral vêm da sugestão geral; a distribuição das fases é daqui.
  // Ficam de fora as sugestões que dependem de uma barra que o quadro ainda não tem.
  const sugeridas = ligarAutomaticamenteQuadro(p, c).ligacoes.filter((l) => porId.has(l.origem) && porId.has(l.destino) && (l.tipo !== 'fase'
    || porId.get(l.destino)!.categoria === 'circuito'
    || (porId.get(l.origem)!.categoria === 'entrada_geral' && geral !== undefined && porId.get(l.destino)!.moduloId === geral.id)));
  const ehDeBarra = (l: LigacaoInternaQuadro): boolean => l.destino.startsWith('bus_') && l.destino.endsWith('_entrada');
  const emOrdem = [...sugeridas.filter(ehDeBarra), ...sugeridas.filter((l) => !ehDeBarra(l))];
  const semFio = new Set(pedidos.filter((x) => !x.atendida && !x.ligada).map((x) => x.pontoId));
  const ligar = (s: LigacaoInternaQuadro): void => {
    const atende = semFio.has(s.origem) ? s.origem : semFio.has(s.destino) ? s.destino : null;
    if (atende === null || semFase.has(s.origem) || semFase.has(s.destino)) return;
    const destino = s.destino === atende ? s.destino : terminalLivre(s.destino, s.secaoMm2);
    const origem = s.origem === atende ? s.origem : terminalLivre(s.origem, s.secaoMm2);
    if (!cabe(origem, destino, s.secaoMm2) || !cabe(destino, origem, s.secaoMm2) || !acrescentar(s, origem, destino)) return;
    semFio.delete(origem);
    semFio.delete(destino);
  };
  for (const s of emOrdem.filter(ehDeBarra)) ligar(s);
  // Barra repetida que ficou sem alimentação recebe a ponte de uma irmã já alimentada.
  for (const barra of barras.values()) {
    const entrada = `bus_${barra.id}_entrada`;
    if (!semFio.has(entrada) || (barra.funcao !== 'neutro' && barra.funcao !== 'terra')) continue;
    for (const irma of irmas(barra.id).slice(1)) {
      if (!usados.has(`bus_${irma.id}_entrada`)) continue;
      const parafuso = Array.from({ length: irma.terminais }, (_, i) => `bus_${irma.id}_t${irma.terminais - i}`).find((id) => !usados.has(id));
      if (parafuso === undefined) continue;
      const alimenta = feitas.find((l) => l.destino === `bus_${irma.id}_entrada`);
      if (acrescentar({ tipo: barra.funcao, secaoMm2: alimenta?.secaoMm2 ?? 10 }, parafuso, entrada)) semFio.delete(entrada);
      break;
    }
  }
  for (const s of emOrdem.filter((l) => !ehDeBarra(l))) ligar(s);

  // Pentes: um por trecho, com o dente mais à esquerda de cada fase recebendo a alimentação.
  const entradasDeFase = (moduloId: Id): PontoLigacaoQuadro[] => pontos.filter((x) => x.moduloId === moduloId && x.categoria === 'modulo_entrada' && x.papel === 'fase');
  const correnteDaFonte = (moduloId: Id): number => {
    const m = modulos.find((q) => q.id === moduloId);
    const fonte = (m ? drDoModuloQuadro(modulos, m) : undefined) ?? geral;
    return fonte?.corrente ?? chegadaDoQuadro(p, c).secaoFaseMm2;
  };
  const idsDePente = new Set(atuais.flatMap((l) => (l.pente ? [l.pente] : [])));
  let k = 1;
  for (const trecho of posicoes.trechos) {
    while (idsDePente.has(`p${k}`)) k += 1;
    const id = `p${k}`;
    const todos = trecho.flatMap(entradasDeFase).filter((x) => !semFase.has(x.id));
    const secaoMm2 = Math.min(SECAO_MAXIMA_DO_PENTE, secaoSugeridaPorCorrenteA(correnteDaFonte(trecho[0]!)));
    for (const funcao of FASES) {
      const [primeiro, ...demais] = todos.filter((x) => x.funcao === funcao).sort((a, b) => a.posicao[2] - b.posicao[2] || a.posicao[0] - b.posicao[0]);
      for (const outro of demais) if (acrescentar({ tipo: 'fase', secaoMm2, pente: id }, primeiro!.id, outro.id)) idsDePente.add(id);
    }
  }

  // Disjuntor novo encostado num pente ganha o seu dente.
  for (const { pente, moduloId } of posicoes.extensoes) {
    const modelo = atuais.find((l) => l.pente === pente)!;
    const dentes = atuais.filter((l) => l.pente === pente).flatMap((l) => [l.origem, l.destino]).flatMap((id) => porId.get(id) ?? []);
    for (const novo of entradasDeFase(moduloId).filter((x) => !semFase.has(x.id))) {
      const ancora = dentes.filter((x) => x.funcao === novo.funcao).sort((a, b) => a.posicao[0] - b.posicao[0])[0];
      if (ancora) acrescentar({ tipo: 'fase', secaoMm2: modelo.secaoMm2, pente }, ancora.id, novo.id);
      else dentes.push(novo);
    }
  }

  // Distribuição das fases: primeiro o que sai do geral (alimenta os DR), depois o que sai de cada DR.
  const fontes: Array<ModuloQuadro | undefined> = [geral, ...modulos.filter((m) => ehDiferencial(m.tipo))];
  const fonteDe = (m: ModuloQuadro): ModuloQuadro | undefined => (ehDiferencial(m.tipo) || m.tipo === 'DPS' ? geral : drDoModuloQuadro(modulos, m) ?? geral);
  /** Borne de peça grande, que aguenta passar adiante a corrente dos vizinhos. */
  const repassa = (pt: PontoLigacaoQuadro): boolean => {
    const m = moduloDe(pt);
    return m !== undefined && (m.id === geral?.id || ehDiferencial(m.tipo));
  };
  /** Liga todos os destinos sem barra. Se algum não couber, não liga nenhum. */
  const emCadeia = (saida: PontoLigacaoQuadro, destinos: readonly PontoLigacaoQuadro[], entradas: readonly PontoLigacaoQuadro[], modelo: (x: PontoLigacaoQuadro | undefined) => Omit<LigacaoInternaQuadro, 'id' | 'origem' | 'destino'>): boolean => {
    const antes = { feitas: feitas.length, novas: novas.length };
    // Primeiro os diferenciais, depois o protetor (fio curto, direto da fonte), por fim os disjuntores.
    const vez = (x: PontoLigacaoQuadro): number => (repassa(x) ? 0 : moduloDe(x)?.tipo === 'DPS' ? 1 : 2);
    const ordem = [...destinos].sort((a, b) => vez(a) - vez(b));
    const alimentados = pontosAlimentados(pontos, fases, feitas);
    const origens = [saida, ...entradas.filter((x) => repassa(x) && alimentados.has(x.id))];
    for (const x of ordem) {
      const fio = modelo(x);
      // Cada borne recebe um só cabo grosso: sem outra saída livre, a fase passa por uma barra de distribuição.
      const dobraria = (o: PontoLigacaoQuadro): boolean => fio.secaoMm2 >= SECAO_GROSSA_MM2
        && feitas.some((l) => !l.pente && l.secaoMm2 >= SECAO_GROSSA_MM2 && (l.origem === o.id || (o.categoria === 'modulo_entrada' && l.destino === o.id)));
      const origem = origens.find((o) => o.id !== x.id && !dobraria(o) && cabe(o.id, x.id, fio.secaoMm2) && cabe(x.id, o.id, fio.secaoMm2));
      if (origem && acrescentar(fio, origem.id, x.id)) {
        if (repassa(x)) origens.push(x);
        continue;
      }
      for (const l of novas.splice(antes.novas)) pares.delete(par(l.origem, l.destino));
      feitas.length = antes.feitas;
      return false;
    }
    return true;
  };
  for (const fonte of fontes) {
    for (let f = 0; f < fases; f += 1) {
      const funcao = FASES[f]!;
      let alimentados = pontosAlimentados(pontos, fases, feitas);
      const entradas = pontos.filter((x) => {
        const m = moduloDe(x);
        return x.categoria === 'modulo_entrada' && x.papel === 'fase' && x.funcao === funcao && m !== undefined && m.id !== geral?.id && fonteDe(m)?.id === fonte?.id;
      }).sort((a, b) => b.posicao[2] - a.posicao[2] || a.posicao[0] - b.posicao[0]);
      // Os dentes de um mesmo pente são um destino só: o primeiro deles.
      const doPente = new Map<string, string>();
      for (const l of feitas) if (ehEloDePente(l)) for (const id of [l.origem, l.destino]) doPente.set(id, l.pente!);
      const vistos = new Set<string>();
      const destinos = entradas.filter((x) => {
        const chave = doPente.get(x.id) ?? x.id;
        if (alimentados.has(x.id) || vistos.has(chave)) return false;
        vistos.add(chave);
        return true;
      });
      if (destinos.length === 0) continue;
      const saida = fonte
        ? pontos.find((x) => x.moduloId === fonte.id && x.categoria === 'modulo_saida' && x.papel === 'fase' && x.funcao === funcao)
        : porId.get(PONTOS_FASE_CHEGADA[f]!);
      if (!saida) continue;
      const origemDrId = fonte && ehDiferencial(fonte.tipo) ? fonte.id : undefined;
      const daFase = barrasDeDistribuicao(c, funcao, origemDrId);
      const ehDps = (x: PontoLigacaoQuadro): boolean => moduloDe(x)?.tipo === 'DPS';
      /** Seção pela proteção acima, sem passar do que o borne de destino recebe; sem destino, é a entrada da barra. */
      const modelo = (x: PontoLigacaoQuadro | undefined): Omit<LigacaoInternaQuadro, 'id' | 'origem' | 'destino'> => {
        const m = x && moduloDe(x);
        const pela = secaoSugeridaPorCorrenteA(fonte?.corrente ?? m?.corrente ?? 16);
        const teto = !x ? pela : m?.tipo === 'DPS' ? SECAO_DO_PROTETOR : secaoMaximaDoBorne(x, m);
        return { tipo: 'fase', secaoMm2: Math.min(pela, teto) };
      };
      // Sem barra, se couber: até dois condutores saem da fonte (somando o que o borne recebe), e o que sobra deriva de
      // um borne grande (o do geral ou o de um DR) que já recebe a mesma fase. Disjuntor pequeno nunca repassa corrente.
      if (daFase.length === 0) {
        const tentativa = emCadeia(saida, destinos, entradas, modelo);
        if (tentativa) continue;
      }
      if (destinos.length === 0) continue;
      const vagasDe = (b: BarramentoQuadro): string[] => Array.from({ length: b.terminais }, (_, i) => `bus_${b.id}_t${i + 1}`).filter((id) => !usados.has(id));
      const livres = daFase.reduce((s, b) => s + vagasDe(b).length, 0);
      const semEntrada = daFase.filter((b) => !usados.has(`bus_${b.id}_entrada`)).length;
      if (livres < destinos.length + Math.max(0, semEntrada - 1)) {
        const ocupados = daFase.reduce((s, b) => s + b.terminais, 0) - livres;
        barrasPedidas.push({ funcao, ...(origemDrId !== undefined ? { origemDrId } : {}), terminais: ocupados + destinos.length + daFase.length + 2 });
        if (daFase.length === 0) continue;
      }
      // Barras da mesma fase são uma só: a primeira vem da fonte e cada outra, de um parafuso da anterior.
      daFase.forEach((barra, i) => {
        const entrada = `bus_${barra.id}_entrada`;
        alimentados = pontosAlimentados(pontos, fases, feitas);
        if (alimentados.has(entrada)) return;
        const fontes = i > 0 ? vagasDe(daFase[i - 1]!).map((id) => porId.get(id)!) : [saida, ...entradas.filter((x) => alimentados.has(x.id) && !ehDps(x))];
        const fio = modelo(undefined);
        const origem = fontes.find((x) => cabe(x.id, entrada, fio.secaoMm2) && (i === 0 || alimentados.has(x.id)));
        if (origem) { acrescentar(fio, origem.id, entrada); return; }
        if (i > 0) return;
        // A fonte encheu com fios que o próprio programa pôs: um deles passa a sair da barra, e a barra toma o lugar.
        for (const velho of feitas.filter((l) => l.automatico && !l.pente && l.origem === saida.id && porId.get(l.destino)?.categoria === 'modulo_entrada')) {
          const antes = feitas.indexOf(velho);
          feitas.splice(antes, 1);
          if (!cabe(saida.id, entrada, fio.secaoMm2)) { feitas.splice(antes, 0, velho); continue; }
          pares.delete(par(velho.origem, velho.destino));
          usados.delete(velho.destino);
          if (novas.includes(velho)) novas.splice(novas.indexOf(velho), 1);
          else removidas.push(velho.id);
          destinos.push(porId.get(velho.destino)!);
          acrescentar(fio, saida.id, entrada);
          return;
        }
      });
      const vagas = daFase.flatMap(vagasDe);
      for (const x of destinos) {
        const vaga = vagas.find((id) => !usados.has(id));
        const fio = modelo(x);
        if (vaga !== undefined && cabe(x.id, vaga, fio.secaoMm2)) acrescentar(fio, vaga, x.id);
      }
    }
  }

  // Bornes com fio que não vem de lugar nenhum (ligados só entre si) recebem a sugestão que os alimenta.
  let alimentados = pontosAlimentados(pontos, fases, feitas);
  const semCaminho = (): string[] => pedidos.filter((x) => !alimentados.has(x.pontoId) || (x.barramentoId === undefined && !usados.has(x.pontoId))).map((x) => x.pontoId);
  for (let mudou = true; mudou;) {
    mudou = false;
    const soltos = new Set(semCaminho());
    for (const s of emOrdem) {
      if (!soltos.has(s.destino) || semFase.has(s.origem) || semFase.has(s.destino)) continue;
      const origem = terminalLivre(s.origem, s.secaoMm2);
      if (!alimentados.has(origem) || !cabe(origem, s.destino, s.secaoMm2) || !cabe(s.destino, origem, s.secaoMm2) || !acrescentar(s, origem, s.destino)) continue;
      alimentados = pontosAlimentados(pontos, fases, feitas);
      mudou = true;
      break;
    }
  }
  // Neutro e terra dos circuitos ocupam as barras na ordem do número do circuito, para o par ser achado na obra.
  const numeros = numeracaoDosCircuitos(p, c);
  const grupos = new Map<string, { nova: LigacaoInternaQuadro; ponta: 'origem' | 'destino'; ordem: number }[]>();
  for (const nova of novas) {
    for (const ponta of ['origem', 'destino'] as const) {
      const barraId = TERMINAL_DE_BARRA.exec(nova[ponta])?.[1];
      const outro = porId.get(nova[ponta === 'origem' ? 'destino' : 'origem']);
      const barra = barraId === undefined ? undefined : barras.get(barraId);
      // O neutro e o terra de um circuito chegam na barra pelo borne do disjuntor dele ou pela própria saída.
      const m = outro && moduloDe(outro);
      const circuitoId = outro?.circuitoId ?? (m && !ehDiferencial(m.tipo) && m.tipo !== 'DPS' ? m.circuitoId : undefined);
      if (!barra || circuitoId === undefined) continue;
      const chave = `${barra.funcao}:${barra.origemDrId ?? ''}`;
      (grupos.get(chave) ?? grupos.set(chave, []).get(chave)!).push({ nova, ponta, ordem: numeros.get(circuitoId) ?? Infinity });
    }
  }
  for (const grupo of grupos.values()) {
    const meus = new Set(grupo.map((x) => x.nova[x.ponta]));
    const ocupados = new Set(feitas.flatMap((l) => [l.origem, l.destino]).filter((id) => !meus.has(id)));
    const primeira = TERMINAL_DE_BARRA.exec(grupo[0]!.nova[grupo[0]!.ponta])![1]!;
    const vagas = irmas(primeira).sort((a, b) => a.id.localeCompare(b.id, undefined, { numeric: true }))
      .flatMap((b) => Array.from({ length: b.terminais }, (_, i) => `bus_${b.id}_t${i + 1}`))
      .filter((id) => !ocupados.has(id));
    for (const x of [...grupo].sort((a, b) => a.ordem - b.ordem)) {
      const i = vagas.findIndex((id) => { const pt = porId.get(id); return !pt || x.nova.secaoMm2 <= secaoMaximaDoBorne(pt, undefined); });
      if (i >= 0) x.nova[x.ponta] = vagas.splice(i, 1)[0]!;
    }
  }
  return { ligacoes: [...atuais.filter((l) => !removidas.includes(l.id)), ...novas], novas, semSolucao: semCaminho(), modulos, barrasPedidas, removidas };
}

