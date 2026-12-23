/* eslint-disable max-lines -- traçado de tubos, eletrodutos, dutos e eletrocalhas com os mesmos motores das ferramentas. */
/**
 * Ações de traçado de instalações: tubos (água fria/quente, esgoto, ventilação, pluvial, gás), eletrodutos, dutos e
 * eletrocalhas. Todas usam o MESMO motor `TuboTool` das ferramentas de desenho (com a configuração da ferramenta
 * equivalente); a rota, as curvas/joelhos, os tês, as reduções e os aparos são exatamente os do desenho à mão.
 */

import { ActionError, type ActionContext, type ActionResult, type JsonValue, type ParamSchema } from '@hestia/action-api';
import {
  familiaDeTuboParaDominio,
  extremosDoTubo,
  ligacoesAbertas,
  ligacoesAbertasDoDominio,
  planejarLigacao,
  ligacaoProxima,
  pontasDoTubo,
  podeEncaixeDnNaPorta,
  semOrigem,
  type ConfigTraco,
  type PontoTubo,
} from '@hestia/tools';
import {
  BandejaTool,
  CONFIG_BANDEJA,
  CONFIG_DUTO,
  CONFIG_ELETRODUTO,
  CONFIG_TUBO,
  DutoTool,
  EletrodutoTool,
  TuboTool,
  type OpcoesTraco,
} from '@hestia/tools';
import { familiaDaBiblioteca, isComponent, type Familia, type Id, type Project } from '@hestia/model';
import {
  bitolaPermitida,
  dominioDaFamiliaDeTubo,
  regrasDoTubo,
  type SecaoDuto,
} from '@hestia/engine';
import {
  criarMotor,
  erroDeFerramenta,
  finalizarMotor,
  idsCriados,
  nivelDoPedido,
  numeroOpcionalDe,
  objetoDe,
  textoDe,
  type MotorInstalacao,
} from './comum.ts';
import { ligarTodasAsPortas } from '@hestia/tools';

export const DOMINIOS_TUBO = ['agua_fria', 'agua_quente', 'esgoto', 'ventilacao', 'pluvial', 'gas'] as const;
export type DominioTubo = (typeof DOMINIOS_TUBO)[number];
export const DOMINIOS_DUTO = ['ar_insuflamento', 'ar_retorno'] as const;
export type DominioDuto = (typeof DOMINIOS_DUTO)[number];

const FAMILIA_PADRAO_DOMINIO: Readonly<Record<string, Id>> = {
  agua_fria: 'fam_tubo_agua_fria',
  agua_quente: 'fam_tubo_aq',
  esgoto: 'fam_tubo_esgoto',
  ventilacao: 'fam_tubo_vent',
  pluvial: 'fam_tubo_pluvial',
  gas: 'fam_tubo_gas',
  eletroduto: 'fam_eletrica_tubo_corte',
  eletrocalha: 'fam_eletrocalha_reta',
  ar_insuflamento: 'fam_duto_redondo',
  ar_retorno: 'fam_duto_redondo',
};

const PONTO_TUBO_SCHEMA = {
  type: 'object',
  properties: {
    x: { type: 'number', minimum: -100000, maximum: 100000 },
    y: { type: 'number', minimum: -100000, maximum: 100000 },
    z: { type: 'number', minimum: -1000, maximum: 1000 },
  },
  required: ['x', 'y'],
  additionalProperties: false,
} as const;

const PONTO_SCHEMA = {
  type: 'object',
  properties: {
    x: { type: 'number' },
    y: { type: 'number' },
    z: { type: 'number' },
  },
  required: ['x', 'y'],
  additionalProperties: false,
} as const;

const PARAMS_BASE: ParamSchema = {
  type: 'object',
  properties: {
    levelId: { type: 'string', minLength: 1 },
    a: PONTO_TUBO_SCHEMA,
    b: PONTO_TUBO_SCHEMA,
    pontos: {
      type: 'array',
      description: { pt: 'Polilinha 3D do traçado (m); alternativa a "a" e "b".', en: '3D route polyline (m); alternative to "a" and "b".' },
      items: PONTO_TUBO_SCHEMA,
      minItems: 2,
      maxItems: 64,
    },
    dn: { type: 'number', minimum: 1, maximum: 2000 },
    cota: { type: 'number', minimum: -1000, maximum: 1000, description: { pt: 'Cota base (m) dos pontos sem z.', en: 'Base elevation (m) for points without z.' } },
    z: { type: 'number', minimum: -1000, maximum: 1000 },
    subida: {
      type: 'number',
      minimum: -1000,
      maximum: 1000,
      description: { pt: 'Deslocamento vertical (m) no ponto final; positivo sobe.', en: 'Vertical rise (m) at the end point; positive rises.' },
    },
    declividade: { type: 'number', minimum: -100, maximum: 100 },
    modoCota: { type: 'string', enum: ['subir_primeiro', 'andar_primeiro', 'diagonal'] },
    conectar: {
      type: 'boolean',
      description: { pt: 'Liga as pontas às portas abertas compatíveis (padrão: verdadeiro).', en: 'Connects ends to compatible open ports (default: true).' },
    },
    familiaId: { type: 'string', minLength: 1 },
  },
  additionalProperties: false,
};

export const PARAMS_TUBO: ParamSchema = {
  type: 'object',
  properties: {
    dominio: {
      type: 'string',
      enum: [...DOMINIOS_TUBO],
      description: { pt: 'Sistema: agua_fria, agua_quente, esgoto, ventilacao, pluvial ou gas.', en: 'System: cold water, hot water, sewage, vent, rainwater or gas.' },
    },
    sistema: { type: 'string', enum: [...DOMINIOS_TUBO], description: { pt: 'Alias de "dominio".', en: 'Alias of "dominio".' } },
    ...PARAMS_BASE.properties,
  },
  required: ['dominio'],
  additionalProperties: false,
};

const PARAMS_ELETRODUTO: ParamSchema = {
  type: 'object',
  properties: {
    ...PARAMS_BASE.properties,
    embutido: { type: 'boolean', description: { pt: 'Percorre embutido dentro da parede (padrão do Eletroduto).', en: 'Runs embedded inside walls (conduit default).' } },
    mostrarConexoes: { type: 'boolean' },
  },
  additionalProperties: false,
};

const PARAMS_DUTO: ParamSchema = {
  type: 'object',
  properties: {
    ...PARAMS_BASE.properties,
    dominio: { type: 'string', enum: [...DOMINIOS_DUTO] },
    largura: { type: 'number', minimum: 10, maximum: 5000, description: { pt: 'Largura (mm) do duto retangular.', en: 'Rectangular duct width (mm).' } },
    altura: { type: 'number', minimum: 10, maximum: 5000, description: { pt: 'Altura (mm) do duto retangular.', en: 'Rectangular duct height (mm).' } },
  },
  additionalProperties: false,
};

const PARAMS_ELETROCALHA: ParamSchema = {
  type: 'object',
  properties: {
    ...PARAMS_BASE.properties,
    largura: { type: 'number', minimum: 10, maximum: 5000, description: { pt: 'Largura (mm) da eletrocalha.', en: 'Cable tray width (mm).' } },
  },
  additionalProperties: false,
};

const PARAMS_LIGAR: ParamSchema = {
  type: 'object',
  properties: {
    levelId: { type: 'string', minLength: 1 },
    ids: { type: 'array', items: { type: 'string', minLength: 1 }, maxItems: 1000 },
    roomId: { type: 'string', minLength: 1 },
    redeDestinoId: { type: 'string', minLength: 1 },
    declividade: { type: 'number', minimum: -100, maximum: 100 },
  },
  additionalProperties: false,
};

interface PontoEntrada {
  readonly x: number;
  readonly y: number;
  readonly z?: number;
}

function lerPonto(valor: JsonValue | undefined, campo: string): PontoEntrada {
  const o = objetoDe(valor, campo);
  const x = numeroOpcionalDe(o.x, `${campo}.x`);
  const y = numeroOpcionalDe(o.y, `${campo}.y`);
  if (x === undefined || y === undefined) throw new ActionError('invalid_params', `"${campo}" precisa de x e y`);
  return { x, y, ...(o.z !== undefined ? { z: numeroOpcionalDe(o.z, `${campo}.z`) } : {}) };
}

function lerPontos(params: Readonly<Record<string, JsonValue>>): PontoEntrada[] {
  const temPontos = params.pontos !== undefined;
  const temAB = params.a !== undefined || params.b !== undefined;
  if (temPontos && temAB) throw new ActionError('invalid_params', 'use "pontos" OU "a" e "b", não os dois');
  if (temPontos) {
    if (!Array.isArray(params.pontos) || params.pontos.length < 2) {
      throw new ActionError('invalid_params', '"pontos" precisa de pelo menos 2 pontos');
    }
    return params.pontos.map((p, i) => lerPonto(p, `pontos[${i}]`));
  }
  if (params.a === undefined || params.b === undefined) throw new ActionError('invalid_params', 'informe "a" e "b" ou "pontos"');
  return [lerPonto(params.a, 'a'), lerPonto(params.b, 'b')];
}

function normalizarPontos(params: Readonly<Record<string, JsonValue>>): { x: number; y: number; z: number }[] {
  const cru = lerPontos(params);
  const cota = numeroOpcionalDe(params.cota ?? params.z, params.cota !== undefined ? 'cota' : 'z') ?? 0;
  const subida = numeroOpcionalDe(params.subida, 'subida');
  const out = cru.map((p, i) => ({
    x: p.x,
    y: p.y,
    z: p.z ?? cota,
    ...(i === cru.length - 1 && subida !== undefined && p.z === undefined ? { z: (p.z ?? cota) + subida } : {}),
  }));
  for (let i = 1; i < out.length; i++) {
    if (Math.hypot(out[i]!.x - out[i - 1]!.x, out[i]!.y - out[i - 1]!.y, out[i]!.z - out[i - 1]!.z) < 1e-6) {
      throw new ActionError('invalid_params', 'os pontos do traçado precisam ser distintos');
    }
  }
  return out;
}

function dominioDeTubo(params: Readonly<Record<string, JsonValue>>): DominioTubo {
  const valor = params.dominio ?? params.sistema;
  if (typeof valor !== 'string' || !(DOMINIOS_TUBO as readonly string[]).includes(valor)) {
    throw new ActionError('invalid_params', `"dominio" inválido: "${String(valor ?? '')}" (use ${DOMINIOS_TUBO.join(', ')})`);
  }
  return valor as DominioTubo;
}

function familiaPara(p: Project, dominio: string, familiaId: string | undefined, padrao?: string): { id: Id; familia: Familia } {
  const id = familiaId ?? padrao ?? FAMILIA_PADRAO_DOMINIO[dominio] ?? familiaDeTuboParaDominio(p, dominio as never);
  if (!id) throw new ActionError('invalid_params', `não há família de tubulação para o domínio "${dominio}"`);
  const familia = p.componentFamilies?.[id] ?? familiaDaBiblioteca(id);
  if (!familia) throw new ActionError('not_found', `família de tubulação inexistente: "${id}"`, { familiaId: id });
  return { id, familia };
}

function bitolaPadrao(dominio: string): number {
  if (dominio === 'esgoto') return 100;
  if (dominio === 'eletroduto') return 20;
  if (dominio === 'ventilacao') return 50;
  if (dominio === 'pluvial') return 100;
  if (dominio === 'gas') return 20;
  if (dominio === 'agua_quente') return 22;
  if (dominio === 'ar_insuflamento' || dominio === 'ar_retorno') return 200;
  if (dominio === 'eletrocalha') return 100;
  return 25;
}

function secaoDeDuto(familia: Familia, params: Readonly<Record<string, JsonValue>>, opcoes: OpcoesTraco): SecaoDuto | undefined {
  if (familia.categoria !== 'duto') return undefined;
  const largura = params.largura !== undefined ? numeroOpcionalDe(params.largura, 'largura') : undefined;
  const altura = params.altura !== undefined ? numeroOpcionalDe(params.altura, 'altura') : undefined;
  if (largura !== undefined) opcoes.dutoLargura = largura;
  if (altura !== undefined) opcoes.dutoAltura = altura;
  const retangular = /retangular/i.test(familia.id) || largura !== undefined || altura !== undefined;
  if (retangular) {
    const L = largura ?? opcoes.dutoLargura ?? numeroOpcionalDe(params.dn, 'dn') ?? 300;
    const A = altura ?? opcoes.dutoAltura ?? 200;
    opcoes.dutoLargura = L;
    opcoes.dutoAltura = A;
    return { L, A };
  }
  const d = numeroOpcionalDe(params.dn, 'dn') ?? 200;
  return { L: d, A: d };
}

function configDaFerramenta(
  tipo: 'tubo' | 'eletroduto' | 'duto' | 'eletrocalha',
  familiaId: Id,
  params: Readonly<Record<string, JsonValue>>,
  dominio: string,
): OpcoesTraco {
  const base = tipo === 'eletroduto' ? CONFIG_ELETRODUTO : tipo === 'duto' ? CONFIG_DUTO : tipo === 'eletrocalha' ? CONFIG_BANDEJA : CONFIG_TUBO;
  const opc: OpcoesTraco = { ...base.opcoes };
  opc.familiaId = familiaId;
  const dn = numeroOpcionalDe(params.dn, 'dn') ?? bitolaPadrao(dominio);
  opc.dn = tipo === 'eletrocalha' && params.largura !== undefined ? numeroOpcionalDe(params.largura, 'largura') ?? dn : dn;
  if (params.cota !== undefined) opc.z = numeroOpcionalDe(params.cota, 'cota') ?? 0;
  else if (params.z !== undefined) opc.z = numeroOpcionalDe(params.z, 'z') ?? 0;
  if (params.modoCota !== undefined) {
    const m = textoDe(params.modoCota, 'modoCota');
    if (m !== 'subir_primeiro' && m !== 'andar_primeiro' && m !== 'diagonal') {
      throw new ActionError('invalid_params', `"modoCota" inválido: "${m}"`);
    }
    opc.modoCota = m;
  }
  if (params.declividade !== undefined) {
    opc.declividade = numeroOpcionalDe(params.declividade, 'declividade') ?? 0;
    opc.usarDeclividadePadrao = false;
  } else if (tipo === 'tubo') {
    opc.usarDeclividadePadrao = true;
  }
  if (tipo === 'eletroduto') {
    if (params.embutido !== undefined) {
      if (typeof params.embutido !== 'boolean') throw new ActionError('invalid_params', '"embutido" deve ser booleano');
      opc.embutido = params.embutido;
    }
    if (params.mostrarConexoes !== undefined) {
      if (typeof params.mostrarConexoes !== 'boolean') throw new ActionError('invalid_params', '"mostrarConexoes" deve ser booleano');
      opc.mostrarConexoes = params.mostrarConexoes;
    }
  }
  return opc;
}

function pontosComPortas(
  m: MotorInstalacao,
  pontos: readonly { x: number; y: number; z: number }[],
  dominio: string,
  familia: Familia,
  dn: number,
  secao: SecaoDuto | undefined,
  conectar: boolean,
  tolerancia: number,
): PontoTubo[] {
  const pontas = pontasDoTubo(familia, dn, secao);
  if (!pontas) throw new ActionError('invalid_params', `a família "${familia.id}" precisa de duas ligações (início e fim)`);
  const regras = regrasDoTubo(familia.id, dominio, m.store.project);
  const reducao = regras?.reducao ? (m.store.project.componentFamilies?.[regras.reducao] ?? familiaDaBiblioteca(regras.reducao)) : undefined;
  const bitolaLivre = reducao !== undefined && regras?.reducao !== '';
  const comDn = (p: typeof pontas.inicio) => ({ ...p, dnNominal: dn });
  const alvoDe = (pt: { x: number; y: number; z: number }, ehFim: boolean): PontoTubo => {
    const ponto = { xyz: [pt.x, pt.y, pt.z] as [number, number, number], alvo: null as null | { componentId: Id; ligacaoId: string } };
    if (!conectar) return ponto;
    const ponta = ehFim ? comDn(pontas.fim) : comDn(pontas.inicio);
    const abertas = semOrigem(ligacoesAbertasDoDominio(m.store.project, dominio), undefined);
    const achada = ligacaoProxima(pt.x, pt.y, ponta, abertas, tolerancia, bitolaLivre, pt.z, (id) => podeEncaixeDnNaPorta(m.store.project, id));
    if (achada) {
      const p = achada.lig.posicaoMundo;
      const dono = m.store.project.elements[achada.componentId];
      const famDono = isComponent(dono) ? m.store.project.componentFamilies?.[dono.familyId] ?? familiaDaBiblioteca(dono.familyId) : undefined;
      const cat = famDono?.categoria;
      const comEntrada = cat !== 'eletroduto' && cat !== 'tubulacao' && cat !== 'conexao_tubo';
      const ehTrecho = isComponent(dono) && famDono !== undefined && famDono.id !== familia.id && extremosDoTubo(m.store.project, dono) !== null;
      return {
        xyz: [p[0], p[1], p[2]],
        alvo: { componentId: achada.componentId, ligacaoId: achada.lig.id },
        ...(comEntrada ? { direcao: achada.lig.direcaoMundo } : {}),
        ...(ehTrecho ? { saidaDeTubo: [achada.lig.direcaoMundo[0] ?? 0, achada.lig.direcaoMundo[1] ?? 0, achada.lig.direcaoMundo[2] ?? 0] as [number, number, number] } : {}),
      };
    }
    // Ponto exatamente sobre uma porta de outro sistema/bitola é erro claro, não ponta aberta silenciosa.
    const mesma = ligacoesAbertas(m.store.project).find((l) => {
      const p = l.lig.posicaoMundo;
      return Math.hypot(p[0] - pt.x, p[1] - pt.y) <= tolerancia && Math.abs(p[2] - pt.z) <= Math.max(tolerancia, 0.05);
    });
    if (mesma) {
      const dono = m.store.project.elements[mesma.componentId];
      const nome = isComponent(dono) ? m.store.project.componentFamilies?.[dono.familyId]?.nome ?? dono.familyId : mesma.componentId;
      throw new ActionError(
        'invalid_params',
        `não foi possível ligar o trecho em ${nome}: a porta ${mesma.lig.id} é ${mesma.lig.dominio} DN ${Math.round(mesma.lig.diametro * 1000)} mm e não aceita a bitola/sistema do trecho (${dominio} DN ${dn} mm)`,
        { componentId: mesma.componentId, ligacaoId: mesma.lig.id, dominio: mesma.lig.dominio, dn: Math.round(mesma.lig.diametro * 1000) },
      );
    }
    return ponto;
  };
  const out: PontoTubo[] = [];
  if (pontos.length === 1) return [alvoDe(pontos[0]!, false)];
  for (let i = 0; i < pontos.length; i++) {
    out.push(alvoDe(pontos[i]!, i === pontos.length - 1));
  }
  return out;
}

/**
 * Traçado entre duas portas abertas: usa o MESMO planejador da ferramenta Ligar (`planejarLigacao`, de `@hestia/tools`), que
 * respeita a direção das bocas, abre a rota, insere reduções e encaixa o DN pedido. Fora das duas portas (pontos livres ou
 * polilinha), o traçado segue pela ferramenta Tubo/Eletroduto normal.
 */
function tentarTracoPortaAPorta(
  m: MotorInstalacao,
  pts: readonly PontoTubo[],
  dominio: string,
  familiaId: Id,
  dn: number,
  declividade: number | undefined,
): boolean {
  if (pts.length !== 2) return false;
  const a = pts[0]!;
  const b = pts[1]!;
  if (!a.alvo || !b.alvo) return false;
  const abertas = ligacoesAbertas(m.store.project);
  const orig = abertas.find((l) => l.componentId === a.alvo!.componentId && l.lig.id === a.alvo!.ligacaoId);
  const dest = abertas.find((l) => l.componentId === b.alvo!.componentId && l.lig.id === b.alvo!.ligacaoId);
  if (!orig || !dest) return false;
  const portDn = orig.lig.dnNominal ?? Math.round(orig.lig.diametro * 1000);
  const u = orig.lig.direcaoMundo;
  const n = Math.hypot(u[0], u[1], u[2]) || 1;
  const folga = Math.abs(dn - portDn) > 0.5 ? 1 : 0;
  const pos = [orig.lig.posicaoMundo[0] + (u[0] / n) * folga, orig.lig.posicaoMundo[1] + (u[1] / n) * folga, orig.lig.posicaoMundo[2] + (u[2] / n) * folga] as [number, number, number];
  const origDn = { ...orig, lig: { ...orig.lig, posicaoMundo: pos, diametro: dn / 1000, dnNominal: dn } };
  const alts = planejarLigacao(m.store.project, origDn, { tipo: 'porta', alvo: dest }, {
    ...(familiaId ? { familiaId } : {}),
    ...(declividade !== undefined ? { declividade } : {}),
  });
  const alt = alts.find((x) => x.bloqueado === undefined);
  if (!alt) {
    const motivo = alts[0]?.bloqueado ?? 'não há rota viável entre as duas portas';
    throw new ActionError('invalid_params', `não foi possível ligar o trecho (${dominio}): ${motivo}`, { dominio, familiaId, dn });
  }
  const avisos: string[] = [];
  let gravou = true;
  try {
    for (const cmd of alt.comandos) m.env.exec(cmd);
    for (const passo of alt.passos ?? []) if (!passo(m.env, avisos)) gravou = false;
    for (const final of alt.finais ?? []) if (!final(m.env, avisos)) gravou = false;
  } catch (e) {
    throw new ActionError('invalid_params', `não foi possível ligar o trecho (${dominio}): ${e instanceof Error ? e.message : String(e)}`, { dominio, familiaId, dn });
  }
  if (!gravou) {
    const motivo = avisos[0] ?? 'a ferramenta recusou o traçado';
    throw new ActionError('invalid_params', `não foi possível ligar o trecho (${dominio}): ${motivo}`, { dominio, familiaId, dn });
  }
  m.falas.push(...avisos);
  return true;
}

type TipoTraco = 'tubo' | 'eletroduto' | 'duto' | 'eletrocalha';

function executarTraco(
  ctx: ActionContext,
  params: Readonly<Record<string, JsonValue>>,
  tipo: TipoTraco,
): ActionResult {
  const base = ctx.read() as unknown as Project;
  const levelId = nivelDoPedido(base, params.levelId);
  const dominio =
    tipo === 'tubo'
      ? dominioDeTubo(params)
      : tipo === 'eletroduto'
        ? 'eletroduto'
        : tipo === 'duto'
          ? (() => {
              const d = params.dominio === undefined ? 'ar_insuflamento' : textoDe(params.dominio, 'dominio');
              if (!(DOMINIOS_DUTO as readonly string[]).includes(d)) {
                throw new ActionError('invalid_params', `"dominio" de duto inválido: "${d}"`);
              }
              return d;
            })()
          : 'eletrocalha';
  const familiaInformada = params.familiaId === undefined ? undefined : textoDe(params.familiaId, 'familiaId');
  const padrao =
    tipo === 'duto' && (params.largura !== undefined || params.altura !== undefined || /retangular/i.test(familiaInformada ?? ''))
      ? 'fam_duto_retangular'
      : FAMILIA_PADRAO_DOMINIO[dominio];
  const { id: familiaId, familia } = familiaPara(base, dominio, familiaInformada, padrao);
  const domFam = dominioDaFamiliaDeTubo(familia.id, base) ?? familia.ligacoes?.[0]?.dominio ?? null;
  const dutoCompativel = tipo === 'duto' && domFam !== null && (DOMINIOS_DUTO as readonly (string | null)[]).includes(domFam) && (DOMINIOS_DUTO as readonly string[]).includes(dominio);
  if (domFam !== null && domFam !== dominio && !dutoCompativel) {
    throw new ActionError('invalid_params', `a família "${familia.id}" é do domínio "${domFam}", não de "${dominio}"`, { familiaId, dominio, dominioFamilia: domFam });
  }
  const opcoes = configDaFerramenta(tipo, familiaId, params, dominio);
  const dn = opcoes.dn;
  if (tipo !== 'duto' && tipo !== 'eletrocalha') {
    const b = bitolaPermitida(familia.id, dn, base);
    if (!b.ok) throw new ActionError('invalid_params', `bitola DN ${dn} não permitida na família "${familiaId}": ${b.motivo}`, { familiaId, dn });
  }
  const m = criarMotor(ctx, { levelId });
  const secao = secaoDeDuto(familia, params, opcoes);
  const pontos = normalizarPontos(params);
  const conectar = params.conectar === undefined ? true : params.conectar === true;
  if (params.conectar !== undefined && typeof params.conectar !== 'boolean') {
    throw new ActionError('invalid_params', '"conectar" deve ser booleano');
  }
  const tol = 0.05;
  const pts = pontosComPortas(m, pontos, dominio, familia, dn, secao, conectar, tol);
  if ((tipo === 'tubo' || tipo === 'eletroduto') && tentarTracoPortaAPorta(m, pts, dominio, familiaId, dn, opcoes.usarDeclividadePadrao === true ? undefined : opcoes.declividade)) {
    const criados = idsCriados(m);
    return finalizarMotor(m, ctx, { ids: criados, trechos: criados.length, dominio, familiaId, dn, nivel: levelId });
  }
  const cfgBase = tipo === 'eletroduto' ? CONFIG_ELETRODUTO : tipo === 'duto' ? CONFIG_DUTO : tipo === 'eletrocalha' ? CONFIG_BANDEJA : CONFIG_TUBO;
  const cfg: ConfigTraco = { ...cfgBase, opcoes, familiaInicial: () => familiaId };
  const ferramenta = tipo === 'eletroduto'
    ? new EletrodutoTool(m.env, cfg)
    : tipo === 'duto'
      ? new DutoTool(m.env, cfg)
      : tipo === 'eletrocalha'
        ? new BandejaTool(m.env, cfg)
        : new TuboTool(m.env, cfg);
  ferramenta.start();
  const antes = new Set(idsCriados(m));
  for (let i = 1; i < pts.length; i++) {
    const de = i === 1 ? pts[0]! : pts[i - 1]!;
    const para = pts[i]!;
    m.falas.length = 0;
    const ok = ferramenta.gravarRota(de, para);
    if (!ok) erroDeFerramenta(m, 'não foi possível criar o traçado', 'a ferramenta recusou o trecho');
  }
  ferramenta.cancel();
  const criados = idsCriados(m).filter((id) => !antes.has(id));
  return finalizarMotor(m, ctx, {
    ids: criados,
    trechos: criados.length,
    dominio,
    familiaId,
    dn,
    nivel: levelId,
  });
}

export function executarTubo(ctx: ActionContext, params: Readonly<Record<string, JsonValue>>): ActionResult {
  return executarTraco(ctx, params, 'tubo');
}
export function executarEletroduto(ctx: ActionContext, params: Readonly<Record<string, JsonValue>>): ActionResult {
  return executarTraco(ctx, params, 'eletroduto');
}
export function executarDuto(ctx: ActionContext, params: Readonly<Record<string, JsonValue>>): ActionResult {
  return executarTraco(ctx, params, 'duto');
}
export function executarEletrocalha(ctx: ActionContext, params: Readonly<Record<string, JsonValue>>): ActionResult {
  return executarTraco(ctx, params, 'eletrocalha');
}

export function executarLigar(ctx: ActionContext, params: Readonly<Record<string, JsonValue>>): ActionResult {
  const base = ctx.read() as unknown as Project;
  const levelId = nivelDoPedido(base, params.levelId);
  const m = criarMotor(ctx, { levelId });
  const ids = params.ids === undefined ? undefined : (() => {
    if (!Array.isArray(params.ids)) throw new ActionError('invalid_params', '"ids" deve ser uma lista');
    return params.ids.map((v, i) => textoDe(v, `ids[${i}]`));
  })();
  const declividade = numeroOpcionalDe(params.declividade, 'declividade');
  const res = ligarTodasAsPortas(m.env, {
    nivelId: levelId,
    ...(ids !== undefined ? { ids } : {}),
    ...(params.roomId !== undefined ? { roomId: textoDe(params.roomId, 'roomId') } : {}),
    ...(params.redeDestinoId !== undefined ? { redeDestinoId: textoDe(params.redeDestinoId, 'redeDestinoId') } : {}),
    ...(declividade !== undefined ? { declividade } : {}),
  });
  if (res.ligadas === 0 && res.pendentes > 0) {
    const primeiro = res.itens.find((i) => i.estado === 'pendente');
    const motivo = primeiro?.motivo ?? 'nenhuma porta compatível encontrada';
    throw new ActionError('invalid_params', `não foi possível ligar: ${motivo}`, {
      pendentes: res.pendentes,
      ...(primeiro?.sugestao ? { sugestao: primeiro.sugestao } : {}),
    });
  }
  return finalizarMotor(m, ctx, {
    ligadas: res.ligadas,
    pendentes: res.pendentes,
    itens: res.itens,
    levelId,
  });
}

export const tubosActions: readonly import('@hestia/action-api').ActionDef[] = [
  {
    id: 'tubo.criar',
    group: 'model',
    title: { pt: 'Criar tubo', en: 'Create pipe' },
    note: {
      pt: 'Use para água fria/quente, esgoto, ventilação, pluvial e gás. Informe domínio e pontos (m) com cota; confira a rede e as ligações abertas no diagnóstico devolvido.',
      en: 'Use for cold/hot water, sewage, vent, rainwater and gas. Give the domain and points (m) with elevation; check the network and open connections in the returned diagnostic.',
    },
    description: {
      pt: 'Traça um ou mais trechos com o MESMO motor da ferramenta Tubo (cota, subida, declividade, curvas, tês e reduções).',
      en: 'Draws one or more runs with the SAME engine as the Pipe tool (elevation, rise, slope, bends, tees and reducers).',
    },
    params: PARAMS_TUBO,
    headless: true,
    mutates: true,
    run: executarTubo,
  },
  {
    id: 'eletroduto.criar',
    group: 'model',
    title: { pt: 'Criar eletroduto', en: 'Create conduit' },
    note: {
      pt: 'Use para conduzir cabos entre caixas, pontos e quadro. Traça com o motor do Eletroduto e liga as pontas às caixas; confira as portas e o diagnóstico.',
      en: 'Use to route cables between boxes, points and the panel. Draws with the Conduit tool engine and connects ends to boxes; check ports and the diagnostic.',
    },
    description: {
      pt: 'Traça eletroduto com cota, subida, curvas, luva e entradas de caixa (mesmo motor da ferramenta Eletroduto).',
      en: 'Draws conduit with elevation, rise, bends, coupling and box entries (same engine as the Conduit tool).',
    },
    params: PARAMS_ELETRODUTO,
    headless: true,
    mutates: true,
    run: executarEletroduto,
  },
  {
    id: 'duto.criar',
    group: 'model',
    title: { pt: 'Criar duto', en: 'Create duct' },
    note: {
      pt: 'Use para dutos de ar (insuflamento/retorno), redondos ou retangulares. Informe largura/altura em mm; confira o trecho e o diagnóstico.',
      en: 'Use for air ducts (supply/return), round or rectangular. Give width/height in mm; check the run and the diagnostic.',
    },
    description: {
      pt: 'Traça duto redondo ou retangular com o mesmo motor do Tubo (configuração Duto).',
      en: 'Draws a round or rectangular duct with the same engine as the Pipe tool (Duct configuration).',
    },
    params: PARAMS_DUTO,
    headless: true,
    mutates: true,
    run: executarDuto,
  },
  {
    id: 'eletrocalha.criar',
    group: 'model',
    title: { pt: 'Criar eletrocalha', en: 'Create cable tray' },
    note: {
      pt: 'Use para eletrocalha e leito de cabos; informe a largura (mm) e confira curvas, tês e o diagnóstico.',
      en: 'Use for cable trays and cable ladders; give the width (mm) and check bends, tees and the diagnostic.',
    },
    description: {
      pt: 'Traça eletrocalha com o mesmo motor do Tubo (configuração Bandeja).',
      en: 'Draws a cable tray with the same engine as the Pipe tool (Tray configuration).',
    },
    params: PARAMS_ELETROCALHA,
    headless: true,
    mutates: true,
    run: executarEletrocalha,
  },
  {
    id: 'instalacao.ligar',
    group: 'model',
    title: { pt: 'Ligar portas de instalações', en: 'Connect MEP ports' },
    note: {
      pt: 'Use para ligar portas abertas de aparelhos, caixas e pontos à rede compatível. Confira pendentes e o diagnóstico; erro claro quando nada pode ser ligado.',
      en: 'Use to connect open ports of fixtures, boxes and points to the compatible network. Check pending items and the diagnostic; clear error when nothing can be connected.',
    },
    description: {
      pt: 'Liga portas abertas (da seleção, do ambiente ou de todo o nível) pela mesma rota automática da ferramenta Ligar.',
      en: 'Connects open ports (selection, room or whole level) through the same automatic route as the Connect tool.',
    },
    params: PARAMS_LIGAR,
    headless: true,
    mutates: true,
    run: executarLigar,
  },
];

export { PONTO_SCHEMA };
