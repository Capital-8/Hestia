import {
  CORES_CIRCUITO,
  TIPO_PADRAO_CIRCUITO,
  tipoSugeridoDaFamilia,
  type ComandoEletrico,
  type CircuitoEletrico,
  type Id,
  type PontoCircuito,
  type TipoCircuito,
  type TipoComandoEletrico,
} from '@hestia/model';
import { isComponent } from '@hestia/model';
import { t } from '../i18n.ts';
import type { Ctx } from './mapping.ts';
import { propertiesOf } from './psets.ts';
import { normalizarTexto } from './reconhecerEletricaRegrasTexto.ts';
import {
  circuitosDasPropriedades,
  ehInterruptor,
  ehLuminaria,
  ehPlaceholder,
  ehQuadroEletrico,
  minusculo,
  nomeQuadroNormalizado,
  potenciaDoPonto,
  tensaoDeTexto,
  type EletricoReconhecido,
} from './reconhecerEletricaDados.ts';
import type { StepEntity } from './step.ts';

/*
 * Circuitos e comandos de luz da importação de elétrica (parte 2). As propriedades Circuito_N/Comando_N/Quadro_N/Tensão_N
 * (com variações e inglês) e as entidades IfcDistributionCircuit alimentam o mesmo construtor: circuitos do projeto com
 * nome, tipo, tensão quando informada e os pontos; mesmo número em quadros diferentes gera circuitos diferentes. O comando
 * (código por circuito) liga os interruptores às luminárias. Circuito sem quadro identificável fica sem quadro e gera aviso.
 */

interface CircuitoEmConstrucao {
  chave: string;
  nomeBase: string;
  tipoTexto: string;
  boardId?: Id;
  boardLabel?: string;
  tensao?: number;
  pontos: Map<Id, number>;
}

interface ComandoEmConstrucao {
  circuitoChave: string;
  codigo: string;
  interruptores: Set<Id>;
  luminarias: Set<Id>;
}

interface QuadroReconhecido {
  id: Id;
  nome: string;
}

function tipoDoCircuito(texto: string, familiasDosPontos: readonly string[]): TipoCircuito {
  const t = minusculo(texto);
  if (/emergencia|emergency/.test(t)) return 'emergencia';
  if (/alarme|alarm/.test(t)) return 'alarme';
  if (/ilumin|lighting|\blight\b|\bluz\b/.test(t)) return 'iluminacao';
  if (/\btue\b|\btues\b|uso especific|especific|chuveiro|ar condicionado|aire acondicionado|motor|forno|aquecedor|aquecimento|piscina|sauna|coifa|secadora|lava roupas|microondas|elevador|caldeira/.test(t)) return 'tomadas_uso_especifico';
  if (/\btug\b|\btugs\b|tomada|tomadas|outlet|enchufe/.test(t)) return 'tomadas_uso_geral';
  for (const fam of familiasDosPontos) {
    const sugerido = tipoSugeridoDaFamilia(fam);
    if (sugerido) return sugerido;
  }
  return TIPO_PADRAO_CIRCUITO;
}

function tipoDoComando(quantidade: number): TipoComandoEletrico {
  return quantidade >= 3 ? 'intermediario' : quantidade === 2 ? 'paralelo' : 'simples';
}

function chaveDoCircuito(boardId: Id | undefined, boardLabel: string | undefined, nome: string): string {
  const b = boardId ?? (boardLabel && !ehPlaceholder(boardLabel) ? `?${normalizarTexto(boardLabel)}` : '');
  return `${b}\0${normalizarTexto(nome)}`;
}

function quadroDoTexto(nome: string | undefined, quadros: readonly QuadroReconhecido[]): QuadroReconhecido | undefined {
  if (!nome || ehPlaceholder(nome)) return undefined;
  const alvo = nomeQuadroNormalizado(nome);
  return quadros.find((q) => nomeQuadroNormalizado(q.nome) === alvo);
}

function propsDoCircuitoIfc(ctx: Ctx, e: StepEntity): { nome?: string; tipoTexto: string; quadro?: string; tensao?: number } {
  const props = propertiesOf(ctx.f, e, ctx.typeOf.get(e.id));
  let nome: string | undefined;
  let quadro: string | undefined;
  let tensao: number | undefined;
  let tipoTexto = '';
  for (const p of props) {
    const n = normalizarTexto(p.name).trim();
    const v = p.value;
    if (v === undefined) continue;
    if (n === 'nome' || n === 'name' || n === 'nombre') { if (!nome && typeof v === 'string') nome = v.trim(); }
    else if (n === 'quadro' || n === 'board' || n === 'panel' || n === 'tablero') { if (!quadro && typeof v === 'string') quadro = v.trim(); }
    else if (n === 'tensao' || n === 'voltage' || n === 'voltaje' || n === 'voltagem' || n === 'tension') { if (tensao === undefined) tensao = tensaoDeTexto(v); }
    else if (n === 'tipo' || n === 'type' || n === 'tipo de circuito' || n === 'circuit type') { if (typeof v === 'string') tipoTexto += ' ' + v; }
  }
  return { ...(nome ? { nome } : {}), tipoTexto: tipoTexto.trim(), ...(quadro ? { quadro } : {}), ...(tensao !== undefined ? { tensao } : {}) };
}

function membrosPorCircuitoIfc(ctx: Ctx): Map<number, number[]> {
  const out = new Map<number, number[]>();
  for (const rel of ctx.f.byType('IFCRELASSIGNSTOGROUP')) {
    const grupo = ctx.f.ref(rel, 6);
    if (grupo === null) continue;
    const lista = out.get(grupo) ?? [];
    for (const obj of ctx.f.list(rel, 4)) lista.push(obj.id);
    out.set(grupo, lista);
  }
  return out;
}

function registrarcircuito(
  mapa: Map<string, CircuitoEmConstrucao>,
  chave: string,
  nomeBase: string,
  boardId: Id | undefined,
  boardLabel: string | undefined,
): CircuitoEmConstrucao {
  let c = mapa.get(chave);
  if (!c) {
    c = {
      chave,
      nomeBase,
      tipoTexto: nomeBase,
      ...(boardId !== undefined ? { boardId } : {}),
      ...(boardLabel ? { boardLabel } : {}),
      pontos: new Map(),
    };
    mapa.set(chave, c);
  }
  return c;
}

/** Cria circuitos e comandos a partir das propriedades e das entidades IfcDistributionCircuit. */
export function criarCircuitosEComandos(ctx: Ctx, reconhecidos: readonly EletricoReconhecido[]): { circuitosCriados: number } {
  const p = ctx.p;
  const quadros: QuadroReconhecido[] = [];
  const porEntidade = new Map<number, EletricoReconhecido>();
  for (const info of reconhecidos) {
    // Produto em vários trechos: o circuito do arquivo leva o primeiro, uma vez só.
    if (!porEntidade.has(info.entidadeId)) porEntidade.set(info.entidadeId, info);
    const comp = p.elements[info.componenteId];
    if (!isComponent(comp) || !ehQuadroEletrico(comp)) continue;
    const nome = info.nomeIfc.trim() || comp.mark.trim() || comp.id;
    quadros.push({ id: comp.id, nome });
  }
  // Preserva o nome do quadro reconhecido no mapa nativo de nomes de quadros.
  if (quadros.length > 0) {
    const atuais = { ...(p.quadrosEletricos ?? {}) };
    let mudou = false;
    for (const q of quadros) {
      if (!atuais[q.id]) { atuais[q.id] = { id: q.id, nome: q.nome }; mudou = true; }
    }
    if (mudou) p.quadrosEletricos = atuais;
  }

  const emConstrucao = new Map<string, CircuitoEmConstrucao>();
  const comandos = new Map<string, ComandoEmConstrucao>();
  const familiasPorChave = new Map<string, string[]>();

  // 1) Entidades IfcDistributionCircuit do arquivo (nome, tipo, quadro, tensão e membros via IfcRelAssignsToGroup).
  const membros = membrosPorCircuitoIfc(ctx);
  for (const circ of ctx.f.byType('IFCDISTRIBUTIONCIRCUIT')) {
    const infoProps = propsDoCircuitoIfc(ctx, circ);
    const nomeBase = ctx.f.text(circ, 2).trim() || infoProps.nome || '';
    if (!nomeBase) continue;
    const boardLabel = ctx.f.text(circ, 4).trim() || infoProps.quadro;
    const quadro = quadroDoTexto(boardLabel, quadros);
    const chave = chaveDoCircuito(quadro?.id, boardLabel, nomeBase);
    const c = registrarcircuito(emConstrucao, chave, nomeBase, quadro?.id, boardLabel);
    const descricao = ctx.f.text(circ, 3).trim();
    if (descricao) c.tipoTexto += ` ${descricao}`;
    if (infoProps.tipoTexto) c.tipoTexto += ` ${infoProps.tipoTexto}`;
    if (infoProps.tensao !== undefined && c.tensao === undefined) c.tensao = infoProps.tensao;
    for (const entId of membros.get(circ.id) ?? []) {
      const info = porEntidade.get(entId);
      if (!info) continue;
      const comp = p.elements[info.componenteId];
      if (!isComponent(comp)) continue;
      c.pontos.set(comp.id, potenciaDoPonto(info.props));
      const fams = familiasPorChave.get(chave) ?? [];
      if (!fams.includes(comp.familyId)) fams.push(comp.familyId);
      familiasPorChave.set(chave, fams);
    }
  }

  // 2) Propriedades Circuito_N/Comando_N/Quadro_N/Tensão_N dos componentes reconhecidos (o quadro em si não é ponto).
  for (const info of reconhecidos) {
    const comp = p.elements[info.componenteId];
    if (!isComponent(comp) || ehQuadroEletrico(comp)) continue;
    const entradas = circuitosDasPropriedades(info.props);
    if (entradas.length === 0) continue;
    const potencia = potenciaDoPonto(info.props);
    for (const entrada of entradas) {
      const nomeBase = entrada.circuito.trim();
      if (!nomeBase) continue;
      const quadro = quadroDoTexto(entrada.quadro, quadros);
      const chave = chaveDoCircuito(quadro?.id, entrada.quadro, nomeBase);
      const c = registrarcircuito(emConstrucao, chave, nomeBase, quadro?.id, entrada.quadro);
      if (entrada.tensao !== undefined && c.tensao === undefined) c.tensao = entrada.tensao;
      c.pontos.set(comp.id, potencia);
      const fams = familiasPorChave.get(chave) ?? [];
      if (!fams.includes(comp.familyId)) fams.push(comp.familyId);
      familiasPorChave.set(chave, fams);
      if (entrada.comando) {
        const chaveCmd = `${chave}\0${normalizarTexto(entrada.comando)}`;
        let g = comandos.get(chaveCmd);
        if (!g) {
          g = { circuitoChave: chave, codigo: entrada.comando.trim(), interruptores: new Set(), luminarias: new Set() };
          comandos.set(chaveCmd, g);
        }
        if (ehInterruptor(comp)) g.interruptores.add(comp.id);
        if (ehLuminaria(comp)) g.luminarias.add(comp.id);
      }
    }
  }

  const existentes = p.circuitosEletricos ?? {};
  const usadosIds = new Set<string>(Object.keys(existentes));
  const usadosNomes = new Set(Object.values(existentes).map((c) => c.nome.trim().toLowerCase()));
  const usadasCores = new Set(Object.values(existentes).map((c) => c.cor.toLowerCase()));
  let procs = Object.keys(existentes).length;
  const criados: Record<Id, CircuitoEletrico> = {};
  const circuitoPorChave = new Map<string, Id>();
  const pontosAtribuidos = new Set<Id>();

  for (const c of emConstrucao.values()) {
    const pontos: PontoCircuito[] = [];
    const idsPontos = [...c.pontos.entries()]
      .filter(([id]) => {
        const el = p.elements[id];
        return isComponent(el) && !pontosAtribuidos.has(id);
      })
      .sort((a, b) => {
        const ea = p.elements[a[0]] as { order?: number } | undefined;
        const eb = p.elements[b[0]] as { order?: number } | undefined;
        return (ea?.order ?? 0) - (eb?.order ?? 0) || (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0);
      });
    if (idsPontos.length === 0) continue;
    let nome = c.nomeBase.trim();
    if (usadosNomes.has(nome.toLowerCase())) {
      const sufixo = c.boardLabel && !ehPlaceholder(c.boardLabel) ? ` (${c.boardLabel.trim()})` : '';
      let tentativa = `${nome}${sufixo}`;
      let n = 2;
      while (usadosNomes.has(tentativa.toLowerCase())) tentativa = `${nome}${sufixo} (${n++})`;
      nome = tentativa;
    }
    usadosNomes.add(nome.toLowerCase());
    let nId = procs + 1;
    while (usadosIds.has(`cir_${nId}`)) nId++;
    procs = nId;
    const id = `cir_${nId}`;
    usadosIds.add(id);
    let cor = CORES_CIRCUITO.find((x) => !usadasCores.has(x.toLowerCase()));
    if (!cor) cor = CORES_CIRCUITO[Object.keys(criados).length % CORES_CIRCUITO.length]!;
    usadasCores.add(cor.toLowerCase());
    for (const [compId, va] of idsPontos) {
      pontos.push({ componenteId: compId, potenciaVA: va });
      pontosAtribuidos.add(compId);
    }
    const famsDosPontos = (familiasPorChave.get(c.chave) ?? []).slice();
    const tipo = tipoDoCircuito(c.tipoTexto, famsDosPontos);
    const circuito: CircuitoEletrico = {
      id,
      nome,
      tipo,
      ...(c.boardId !== undefined ? { quadroId: c.boardId } : {}),
      tensao: c.tensao ?? 127,
      pontos,
      cor,
    };
    criados[id] = circuito;
    circuitoPorChave.set(c.chave, id);
    if (c.boardId === undefined) {
      ctx.warn(t(ctx.lang, 'io_ifc_warn_circuito_sem_quadro', { circuito: nome }));
    }
  }
  if (Object.keys(criados).length > 0) p.circuitosEletricos = { ...existentes, ...criados };

  // Comandos: cada código de comando dentro do circuito liga interruptores e luminárias.
  const comandosExistentes = p.comandosEletricos ?? {};
  const usadosComandoIds = new Set(Object.keys(comandosExistentes));
  const luminariasComComando = new Set<Id>(
    Object.values(comandosExistentes).flatMap((c) => c.luminariaIds),
  );
  const criadosComandos: Record<Id, ComandoEletrico> = {};
  let nCmd = Object.keys(comandosExistentes).length;
  for (const chaveCmd of [...comandos.keys()].sort()) {
    const g = comandos.get(chaveCmd)!;
    const circuitId = circuitoPorChave.get(g.circuitoChave);
    if (!circuitId) continue;
    const interruptores = [...g.interruptores].filter((id) => isComponent(p.elements[id])).sort((a, b) => {
      const ea = p.elements[a] as { order?: number } | undefined;
      const eb = p.elements[b] as { order?: number } | undefined;
      return (ea?.order ?? 0) - (eb?.order ?? 0) || (a < b ? -1 : a > b ? 1 : 0);
    });
    const luminarias = [...g.luminarias].filter((id) => isComponent(p.elements[id]) && !luminariasComComando.has(id)).sort((a, b) => {
      const ea = p.elements[a] as { order?: number } | undefined;
      const eb = p.elements[b] as { order?: number } | undefined;
      return (ea?.order ?? 0) - (eb?.order ?? 0) || (a < b ? -1 : a > b ? 1 : 0);
    });
    if (interruptores.length === 0 || luminarias.length === 0) continue;
    nCmd++;
    while (usadosComandoIds.has(`cmd_${nCmd}`)) nCmd++;
    const id = `cmd_${nCmd}`;
    usadosComandoIds.add(id);
    for (const l of luminarias) luminariasComComando.add(l);
    const principal = interruptores[0]!;
    const extras = interruptores.slice(1);
    criadosComandos[id] = {
      id,
      interruptorId: principal,
      luminariaIds: luminarias,
      tipo: tipoDoComando(interruptores.length),
      ...(g.codigo ? { codigo: g.codigo } : {}),
      ...(extras.length > 0 ? { interruptoresExtras: extras } : {}),
    };
  }
  if (Object.keys(criadosComandos).length > 0) p.comandosEletricos = { ...comandosExistentes, ...criadosComandos };

  return { circuitosCriados: Object.keys(criados).length };
}
