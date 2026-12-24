import { superficiePadraoDoMaterial, type PadraoSuperficie, type TamanhoPeca } from './materialSuperficie.ts';
import type { HatchKind, Material } from './types.ts';

/**
 * Blocos opcionais do `Material` (decisão 0056). Ausente = comportamento anterior; nenhum projeto antigo muda.
 * Regra de precedência (UMA só, em `materialEfetivo`): o que o TIPO do elemento define (ex.: hachura do tipo de
 * piso/forro) ganha do material; o material ganha do padrão do tema. Dentro do material, `graficos`/`aparencia`
 * ganham de `color`/`hatch`/`gloss`/`opacity`, que continuam sendo o valor de reserva.
 */

export interface MaterialIdentidade {
  descricao?: string;
  classe?: string;
  comentarios?: string;
  fabricante?: string;
  modelo?: string;
  url?: string;
  palavrasChave?: string[];
}

/** Padrão + cor. `cor` ausente = o render escolhe o valor padrão (mistura da cor do material com preto/branco). */
export interface PadraoCor {
  padrao?: HatchKind;
  cor?: string;
  /** Tamanho real da peça (metros): padrão de modelo (tamanho real), distinto do de papel. Aditivo. */
  tamanho?: TamanhoPeca;
}

export interface CamadasGraficas {
  primeiroPlano?: PadraoCor;
  planoDeFundo?: PadraoCor;
}

export interface MaterialGraficos {
  sombreamento?: { cor?: string; /** 0 = opaco … 1 = invisível. */ transparencia?: number; usarAparenciaRender?: boolean };
  /** Superfície visível (piso, forro, cobertura em planta). */
  superficie?: CamadasGraficas;
  /** Elemento cortado (parede, laje em planta e corte). */
  corte?: CamadasGraficas;
}

/** Tipo render do editor profissional de materiais (`G-profissional`). */
export type MaterialTipoRender = 'generico' | 'vidro' | 'agua' | 'tecido' | 'vegetacao' | 'emissivo' | 'metal';

/** Tipo de mapa de relevo (`G-profissional`). */
export type MaterialRelevoTipo = 'normal' | 'altura';

/** Ajustes finos no canal de cor/albedo (`G-profissional`, aditivo). */
export interface MaterialAjusteCor {
  /** Tonalidade multiplicadora `#rrggbb`. */
  tonalidade?: string;
  /** Ajuste de brilho `-1..1` (ausente = `0`). */
  brilho?: number;
  /** Ajuste de contraste `-1..1` (ausente = `0`). */
  contraste?: number;
}

/** Textura de imagem com mapeamento em metros no mundo e opção anti-repetição (`variacao`). */
export interface MaterialTextura {
  imagemId: string;
  escalaMetros: number;
  /** Escala vertical em metros quando destravada (`travarEscala === false`). Aditivo (`G-profissional`). */
  escalaMetrosY?: number;
  /** Travar proporção X/Y da escala (`ausente` = `true`). Aditivo (`G-profissional`). */
  travarEscala?: boolean;
  rotacao: number;
  deslocamento: [number, number];
  repetir: boolean;
  /** Anti-repetição (stochastic tiling) no render; ausente/false = tiling regular (imagem de antes). */
  variacao?: boolean;
}

export interface MaterialAparencia {
  /** Tipo semântico para organização dos canais e predefinições (`G-profissional`, aditivo). */
  tipo?: MaterialTipoRender;
  cor?: string;
  /** Ajustes de tonalidade/brilho/contraste no canal Albedo (`G-profissional`, aditivo). */
  ajusteCor?: MaterialAjusteCor;
  /** 0 liso … 1 áspero. */
  rugosidade?: number;
  /** Mapa explícito de rugosidade (catálogo `basica:*`, imagem ou usuário). Aditivo (`G-profissional`). */
  rugosidadeMapa?: string;
  /** Inverter canal de rugosidade (gloss ↔ roughness). Aditivo (`G-profissional`). */
  rugosidadeInverter?: boolean;
  metal?: number;
  opacidade?: number;
  /** Modo de relevo: mapa normal ou mapa de altura (`G-profissional`, aditivo). */
  relevoTipo?: MaterialRelevoTipo;
  /** Mapa explícito de relevo (normal ou altura). Aditivo (`G-profissional`). */
  relevoMapa?: string;
  /** Intensidade do mapa normal (0..4; ausente = 1). Aditivo (`G-materiais-vivo`). */
  normalEscala?: number;
  /** Índice de refração simples para vidros/transparência (1.0..2.5; ausente = 1.5). Aditivo (`G-materiais-vivo`). */
  ior?: number;
  /** Espessura óptica do vidro/água em milímetros (`0.5..500`). Aditivo (`G-profissional`). */
  espessuraMm?: number;
  /** Cor/tinta óptica da transparência/vidro `#rrggbb`. Aditivo (`G-profissional`). */
  transparenciaCor?: string;
  /** Brilho próprio (emissivo): cor `#rrggbb` + força `0..1000`. Ausente = desligado (`G-materiais-vivo`). */
  emissivo?: { cor: string; forca: number };
  textura?: MaterialTextura;
  /** W55: sheen de tecido (aditivo; ausente = a categoria decide). */
  sheen?: { cor?: string; rugosidade?: number; intensidade?: number };
  /** 0.2.9: tecido sem o lóbulo de sheen (couro: especular suave e relevo de poros). Ausente = categoria decide. */
  semSheen?: boolean;
  /** 0.2.9: transmissão difusa 0..1 (voil: parte da luz atravessa o tecido e sai espalhada). Ausente = sem transmissão. */
  transmissao?: number;
  /** 0.2.9: folha fina desenhada dos dois lados (cortina): não some com a normal invertida. Ausente = um lado só. */
  duplaFace?: boolean;
  /** 0.2.9: absorção por profundidade (Beer–Lambert): `cor` é o que sobra depois de `distanciaM` metros no meio. */
  absorcao?: { cor: string; distanciaM: number };
  /** 0.2.9: ondulação da superfície da água: altura (m), comprimento de onda (m) e fase (rad, parâmetro de animação). */
  ondas?: { amplitudeM: number; comprimentoM?: number; fase?: number };
  /** W55: anisotropia de metal escovado (aditivo; ausente = a categoria decide). */
  anisotropia?: { forca?: number; rotacaoGraus?: number };
  /** W55: relevo do POM em metros (aditivo; sem textura de altura o render não o aplica). */
  altura?: { escalaMetros?: number };
}

/** Só dados, para uso futuro. */
export interface MaterialFisico {
  densidade?: number;
  resistenciaCompressao?: number;
  resistenciaTracao?: number;
  moduloElasticidade?: number;
  condutividade?: number;
  dilatacao?: number;
}

/** Só dados. TODO(etapa futura): cálculo térmico no kernel Rust. */
export interface MaterialTermico {
  condutividadeTermica?: number;
  calorEspecifico?: number;
  densidade?: number;
  emissividade?: number;
  porosidade?: number;
  permeabilidade?: number;
}

/** Camada resolvida: sempre com padrão; `cor` pode ficar indefinida (= valor padrão do render). */
export interface CamadaEfetiva {
  padrao: HatchKind;
  cor: string | undefined;
  /** Tamanho real em metros quando o padrão tem peça/trama (ou foi escolhido pelo usuário). */
  tamanho?: TamanhoPeca;
}

export interface MaterialEfetivo {
  sombreamento: { cor: string; transparencia: number; usarAparenciaRender: boolean };
  superficie: { primeiroPlano: CamadaEfetiva; planoDeFundo: { padrao: HatchKind; cor: string } };
  corte: { primeiroPlano: CamadaEfetiva; planoDeFundo: { padrao: HatchKind; cor: string } };
  aparencia: { cor: string; rugosidade: number; metal: number; opacidade: number; textura: MaterialTextura | undefined };
}

const HEX = /^#[0-9a-fA-F]{6}$/;
const corOu = (c: string | undefined, reserva: string): string => (c !== undefined && HEX.test(c) ? c : reserva);
const corOuNada = (c: string | undefined): string | undefined => (c !== undefined && HEX.test(c) ? c : undefined);
const unit = (n: number | undefined, reserva: number): number => (typeof n === 'number' && Number.isFinite(n) ? Math.min(1, Math.max(0, n)) : reserva);

function camada(c: PadraoCor | undefined, padraoReserva: HatchKind, tamanhoReserva?: TamanhoPeca): CamadaEfetiva {
  const padrao = c?.padrao ?? padraoReserva;
  const out: CamadaEfetiva = { padrao, cor: corOuNada(c?.cor) };
  const tamanho = c?.tamanho ?? (padrao === 'none' ? undefined : tamanhoReserva);
  if (tamanho) out.tamanho = { larguraM: tamanho.larguraM, alturaM: tamanho.alturaM };
  return out;
}

function fundo(c: PadraoCor | undefined, corReserva: string): { padrao: HatchKind; cor: string } {
  return { padrao: c?.padrao ?? 'solid', cor: corOu(c?.cor, corReserva) };
}

/**
 * Resolve o material com todos os campos preenchidos. Sem blocos novos, devolve exatamente o que o render lia antes:
 * fundo sólido com `color`, primeiro plano com `hatch` (cor indefinida = mistura padrão), aparência com color/opacity
 * e rugosidade `1 - gloss * 0.75` (a mesma do 3D de hoje).
 * O chamador aplica a precedência do tipo do elemento: se o tipo define a hachura, ela substitui `primeiroPlano.padrao`.
 */
export function materialEfetivo(m: Material): MaterialEfetivo {
  const g = m.graficos;
  const a = m.aparencia;
  const usarRender = g?.sombreamento?.usarAparenciaRender ?? false;
  // Com `usarAparenciaRender`, o sombreamento acompanha a aparência; senão cai em color/opacity (comportamento anterior).
  const sombCor = corOu(g?.sombreamento?.cor, usarRender ? corOu(a?.cor, m.color) : m.color);
  // Superfície: escolha explícita em graficos.superficie vence; sem ela, a decisão única do material (nunca a hachura de corte).
  const supPadrao: PadraoSuperficie = superficiePadraoDoMaterial(m);
  return {
    sombreamento: {
      cor: sombCor,
      transparencia: unit(g?.sombreamento?.transparencia, 1 - (usarRender ? unit(a?.opacidade, m.opacity) : m.opacity)),
      usarAparenciaRender: usarRender,
    },
    superficie: {
      primeiroPlano: camada(g?.superficie?.primeiroPlano, supPadrao.padrao, supPadrao.tamanho),
      planoDeFundo: fundo(g?.superficie?.planoDeFundo, sombCor),
    },
    corte: { primeiroPlano: camada(g?.corte?.primeiroPlano, m.hatch), planoDeFundo: fundo(g?.corte?.planoDeFundo, sombCor) },
    aparencia: {
      cor: corOu(a?.cor, m.color),
      rugosidade: unit(a?.rugosidade, 1 - m.gloss * 0.75),
      metal: unit(a?.metal, 0),
      opacidade: unit(a?.opacidade, m.opacity),
      textura: a?.textura,
    },
  };
}

const HATCHES: ReadonlySet<string> = new Set(['solid', 'diagonal', 'cross', 'dots', 'gesso', 'none', 'brick', 'concrete', 'timber', 'insulation', 'earth', 'cmu', 'exposedBrick', 'rcConcrete', 'stone', 'gravel', 'sand', 'eps', 'woolZigzag', 'gypsum', 'timberEnd', 'steel', 'horizontal', 'vertical', 'fill', 'grass', 'glass', 'aluminum', 'water', 'tileGrid', 'planks']);

/** Tamanho real (m) de uma peça do padrão: largura e altura positivas e finitas; inválido é descartado. */
function limpaTamanho(raw: unknown): TamanhoPeca | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const o = raw as Record<string, unknown>;
  const larguraM = o.larguraM;
  const alturaM = o.alturaM;
  if (typeof larguraM !== 'number' || !Number.isFinite(larguraM) || larguraM <= 0) return undefined;
  if (typeof alturaM !== 'number' || !Number.isFinite(alturaM) || alturaM <= 0) return undefined;
  return { larguraM, alturaM };
}

function limpaCamada(c: unknown): PadraoCor | undefined {
  if (!c || typeof c !== 'object') return undefined;
  const o = c as Record<string, unknown>;
  const out: PadraoCor = {};
  if (typeof o.padrao === 'string' && HATCHES.has(o.padrao)) out.padrao = o.padrao as HatchKind;
  if (typeof o.cor === 'string' && HEX.test(o.cor)) out.cor = o.cor;
  const tamanho = limpaTamanho(o.tamanho);
  if (tamanho) out.tamanho = tamanho;
  return Object.keys(out).length ? out : undefined;
}

function limpaCamadas(c: unknown): CamadasGraficas | undefined {
  if (!c || typeof c !== 'object') return undefined;
  const o = c as Record<string, unknown>;
  const out: CamadasGraficas = {};
  const pp = limpaCamada(o.primeiroPlano);
  const pf = limpaCamada(o.planoDeFundo);
  if (pp) out.primeiroPlano = pp;
  if (pf) out.planoDeFundo = pf;
  return Object.keys(out).length ? out : undefined;
}

function numeros<K extends string>(raw: unknown, chaves: readonly K[]): Partial<Record<K, number>> | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const o = raw as Record<string, unknown>;
  const out: Partial<Record<K, number>> = {};
  for (const k of chaves) if (typeof o[k] === 'number' && Number.isFinite(o[k])) out[k] = o[k] as number;
  return Object.keys(out).length ? out : undefined;
}

/** W55 — sheen de tecido: cor `#rrggbb` (ausente = cor do material) e pesos grampeados em 0..1. */
function limpaSheen(raw: unknown): MaterialAparencia['sheen'] {
  if (!raw || typeof raw !== 'object') return undefined;
  const o = raw as Record<string, unknown>;
  const out: NonNullable<MaterialAparencia['sheen']> = {};
  if (typeof o.cor === 'string' && HEX.test(o.cor)) out.cor = o.cor;
  if (typeof o.rugosidade === 'number' && Number.isFinite(o.rugosidade)) out.rugosidade = unit(o.rugosidade, 0);
  if (typeof o.intensidade === 'number' && Number.isFinite(o.intensidade)) out.intensidade = unit(o.intensidade, 0);
  return Object.keys(out).length ? out : undefined;
}

/** 0.2.9 — absorção por profundidade: cor `#rrggbb` e distância em (0, 100] m; inválida é descartada. */
function limpaAbsorcao(raw: unknown): MaterialAparencia['absorcao'] {
  if (!raw || typeof raw !== 'object') return undefined;
  const o = raw as Record<string, unknown>;
  if (typeof o.cor !== 'string' || !HEX.test(o.cor)) return undefined;
  if (typeof o.distanciaM !== 'number' || !Number.isFinite(o.distanciaM) || o.distanciaM <= 0) return undefined;
  return { cor: o.cor, distanciaM: Math.min(100, o.distanciaM) };
}

/** 0.2.9 — ondulação: altura em [0, 0,05] m, comprimento em [0,05; 5] m e fase finita. */
function limpaOndas(raw: unknown): MaterialAparencia['ondas'] {
  if (!raw || typeof raw !== 'object') return undefined;
  const o = raw as Record<string, unknown>;
  if (typeof o.amplitudeM !== 'number' || !Number.isFinite(o.amplitudeM)) return undefined;
  const out: NonNullable<MaterialAparencia['ondas']> = { amplitudeM: Math.min(0.05, Math.max(0, o.amplitudeM)) };
  if (typeof o.comprimentoM === 'number' && Number.isFinite(o.comprimentoM)) out.comprimentoM = Math.min(5, Math.max(0.05, o.comprimentoM));
  if (typeof o.fase === 'number' && Number.isFinite(o.fase)) out.fase = o.fase;
  return out;
}

/** W55 — anisotropia do metal escovado: força 0..1 e rotação na faixa do contrato (−360..360). */
function limpaAnisotropia(raw: unknown): MaterialAparencia['anisotropia'] {
  if (!raw || typeof raw !== 'object') return undefined;
  const o = raw as Record<string, unknown>;
  const out: NonNullable<MaterialAparencia['anisotropia']> = {};
  if (typeof o.forca === 'number' && Number.isFinite(o.forca)) out.forca = unit(o.forca, 0);
  if (typeof o.rotacaoGraus === 'number' && Number.isFinite(o.rotacaoGraus)) {
    out.rotacaoGraus = Math.min(360, Math.max(-360, o.rotacaoGraus));
  }
  return Object.keys(out).length ? out : undefined;
}

const TIPOS_RENDER: ReadonlySet<string> = new Set([
  'generico',
  'vidro',
  'agua',
  'tecido',
  'vegetacao',
  'emissivo',
  'metal',
]);

function limpaAjusteCor(raw: unknown): MaterialAjusteCor | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const o = raw as Record<string, unknown>;
  const out: MaterialAjusteCor = {};
  if (typeof o.tonalidade === 'string' && HEX.test(o.tonalidade)) out.tonalidade = o.tonalidade;
  if (typeof o.brilho === 'number' && Number.isFinite(o.brilho)) out.brilho = Math.min(1, Math.max(-1, o.brilho));
  if (typeof o.contraste === 'number' && Number.isFinite(o.contraste)) out.contraste = Math.min(1, Math.max(-1, o.contraste));
  return Object.keys(out).length ? out : undefined;
}

/** W55 — relevo do POM: só escala positiva, no teto do contrato (0,2 m). */
function limpaAltura(raw: unknown): MaterialAparencia['altura'] {
  if (!raw || typeof raw !== 'object') return undefined;
  const o = raw as Record<string, unknown>;
  if (typeof o.escalaMetros !== 'number' || !Number.isFinite(o.escalaMetros) || o.escalaMetros <= 0) return undefined;
  return { escalaMetros: Math.min(0.2, o.escalaMetros) };
}

/**
 * Validação defensiva de um material vindo de arquivo: descarta valores inválidos dos blocos opcionais em vez de
 * rejeitar o projeto. Projeto antigo (sem blocos) passa intacto, mesma referência.
 */
export function normalizarMaterial(m: Material): Material {
  const r = m as unknown as Record<string, unknown>;
  if (r.identidade === undefined && r.graficos === undefined && r.aparencia === undefined && r.fisico === undefined && r.termico === undefined) return m;
  const { identidade: _i, graficos: _g, aparencia: _a, fisico: _f, termico: _t, ...base } = r;
  const out: Record<string, unknown> = { ...base };

  const id = r.identidade as Record<string, unknown> | undefined;
  if (id && typeof id === 'object') {
    const ident: MaterialIdentidade = {};
    for (const k of ['descricao', 'classe', 'comentarios', 'fabricante', 'modelo', 'url'] as const) if (typeof id[k] === 'string') ident[k] = id[k] as string;
    if (Array.isArray(id.palavrasChave)) ident.palavrasChave = id.palavrasChave.filter((x): x is string => typeof x === 'string');
    if (Object.keys(ident).length) out.identidade = ident;
  }

  const g = r.graficos as Record<string, unknown> | undefined;
  if (g && typeof g === 'object') {
    const graf: MaterialGraficos = {};
    const s = g.sombreamento as Record<string, unknown> | undefined;
    if (s && typeof s === 'object') {
      const sb: NonNullable<MaterialGraficos['sombreamento']> = {};
      if (typeof s.cor === 'string' && HEX.test(s.cor)) sb.cor = s.cor;
      if (typeof s.transparencia === 'number' && Number.isFinite(s.transparencia)) sb.transparencia = unit(s.transparencia, 0);
      if (typeof s.usarAparenciaRender === 'boolean') sb.usarAparenciaRender = s.usarAparenciaRender;
      if (Object.keys(sb).length) graf.sombreamento = sb;
    }
    const sup = limpaCamadas(g.superficie);
    const cor = limpaCamadas(g.corte);
    if (sup) graf.superficie = sup;
    if (cor) graf.corte = cor;
    if (Object.keys(graf).length) out.graficos = graf;
  }

  const a = r.aparencia as Record<string, unknown> | undefined;
  if (a && typeof a === 'object') {
    const ap: MaterialAparencia = { ...(numeros(a, ['rugosidade', 'metal', 'opacidade'] as const) ?? {}) };
    for (const k of ['rugosidade', 'metal', 'opacidade'] as const) if (ap[k] !== undefined) ap[k] = unit(ap[k], 0);
    if (typeof a.tipo === 'string' && TIPOS_RENDER.has(a.tipo)) ap.tipo = a.tipo as MaterialTipoRender;
    if (typeof a.cor === 'string' && HEX.test(a.cor)) ap.cor = a.cor;
    const ajusteCor = limpaAjusteCor(a.ajusteCor);
    if (ajusteCor) ap.ajusteCor = ajusteCor;
    if (typeof a.rugosidadeMapa === 'string' && a.rugosidadeMapa.trim().length > 0) ap.rugosidadeMapa = a.rugosidadeMapa.trim();
    if (a.rugosidadeInverter === true) ap.rugosidadeInverter = true;
    if (a.relevoTipo === 'normal' || a.relevoTipo === 'altura') ap.relevoTipo = a.relevoTipo;
    if (typeof a.relevoMapa === 'string' && a.relevoMapa.trim().length > 0) ap.relevoMapa = a.relevoMapa.trim();
    const t = a.textura as Record<string, unknown> | undefined;
    if (t && typeof t === 'object' && typeof t.imagemId === 'string' && typeof t.escalaMetros === 'number' && t.escalaMetros > 0) {
      const d = Array.isArray(t.deslocamento) && t.deslocamento.length === 2 && t.deslocamento.every((x) => typeof x === 'number') ? (t.deslocamento as [number, number]) : ([0, 0] as [number, number]);
      ap.textura = {
        imagemId: t.imagemId,
        escalaMetros: t.escalaMetros,
        ...(typeof t.escalaMetrosY === 'number' && Number.isFinite(t.escalaMetrosY) && t.escalaMetrosY > 0
          ? { escalaMetrosY: t.escalaMetrosY }
          : {}),
        ...(typeof t.travarEscala === 'boolean' ? { travarEscala: t.travarEscala } : {}),
        rotacao: typeof t.rotacao === 'number' && Number.isFinite(t.rotacao) ? t.rotacao : 0,
        deslocamento: d,
        repetir: t.repetir !== false,
        ...(t.variacao === true ? { variacao: true } : {}),
      };
    }
    // W55: os blocos aditivos também sobrevivem à carga (dado inválido é descartado, projeto não é recusado).
    const sheen = limpaSheen(a.sheen);
    const anisotropia = limpaAnisotropia(a.anisotropia);
    const altura = limpaAltura(a.altura);
    if (sheen) ap.sheen = sheen;
    if (a.semSheen === true) ap.semSheen = true;
    if (typeof a.transmissao === 'number' && Number.isFinite(a.transmissao) && a.transmissao >= 0) ap.transmissao = unit(a.transmissao, 0);
    if (a.duplaFace === true) ap.duplaFace = true;
    const absorcao = limpaAbsorcao(a.absorcao);
    const ondas = limpaOndas(a.ondas);
    if (absorcao) ap.absorcao = absorcao;
    if (ondas) ap.ondas = ondas;
    if (anisotropia) ap.anisotropia = anisotropia;
    if (altura) ap.altura = altura;
    if (typeof a.normalEscala === 'number' && Number.isFinite(a.normalEscala)) {
      ap.normalEscala = Math.min(4, Math.max(0, a.normalEscala));
    }
    if (typeof a.ior === 'number' && Number.isFinite(a.ior)) {
      ap.ior = Math.min(2.5, Math.max(1, a.ior));
    }
    if (typeof a.espessuraMm === 'number' && Number.isFinite(a.espessuraMm)) {
      ap.espessuraMm = Math.min(500, Math.max(0.5, a.espessuraMm));
    }
    if (typeof a.transparenciaCor === 'string' && HEX.test(a.transparenciaCor)) {
      ap.transparenciaCor = a.transparenciaCor;
    }
    const em = a.emissivo as Record<string, unknown> | undefined;
    if (em && typeof em === 'object' && typeof em.cor === 'string' && HEX.test(em.cor) && typeof em.forca === 'number' && Number.isFinite(em.forca) && em.forca >= 0) {
      ap.emissivo = { cor: em.cor, forca: Math.min(1000, em.forca) };
    }
    if (Object.keys(ap).length) out.aparencia = ap;
  }

  const f = numeros(r.fisico, ['densidade', 'resistenciaCompressao', 'resistenciaTracao', 'moduloElasticidade', 'condutividade', 'dilatacao'] as const);
  if (f) out.fisico = f;
  const t = numeros(r.termico, ['condutividadeTermica', 'calorEspecifico', 'densidade', 'emissividade', 'porosidade', 'permeabilidade'] as const);
  if (t) out.termico = t;
  return out as unknown as Material;
}
