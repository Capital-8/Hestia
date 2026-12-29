import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import {
  BIBLIOTECA_MEP,
  createEmptyProject,
  familiaDaBiblioteca,
  isComponent,
  notaDe,
  type Component,
  type Familia,
  type Id,
  type Project,
} from '@hestia/model';
import {
  CONEXOES_POR_DOMINIO,
  categoriaDaFamilia,
  catalogoDoTipo,
  declividadePadraoDoTubo,
  diagnosticarRede,
  ligacaoNoMundo,
  quantitativosHidraulicosDoProjeto,
  resolverComponente,
  resolverFamiliaEmCache,
  tipoDaFamiliaDeTubo,
  TIPOS_TUBULACAO,
} from '@hestia/engine';
import { pontasDoTubo } from './tuboApoio.ts';
import { ehFamiliaDeTuboContinuo, opcoesTubo } from './tuboTool.ts';
import { clickAt, makeEnv, P, tool } from './testEnv.ts';

/*
 * Mapeamento (ficha 031): o que CADA família de tubo/duto/calha da biblioteca faz em cada cenário da ferramenta Tubo.
 * O teste não muda o programa: roda a ferramenta de verdade, registra gravação, componentes, peças, avisos/bloqueios,
 * quantitativo hidráulico e símbolo em planta, e gera docs/mep/MAPEAMENTO-TUBOS-031.md com a matriz e o que falta.
 */

type Ctx = ReturnType<typeof makeEnv>;

const CENARIOS = [
  { id: 'S1', nome: 'Trecho reto no mesmo nível' },
  { id: 'S2', nome: 'Cotas diferentes, subir_primeiro' },
  { id: 'S3', nome: 'Cotas diferentes, andar_primeiro' },
  { id: 'S4', nome: 'Diagonal 45°' },
  { id: 'S5', nome: 'Mudança de direção em planta (90° e 45°)' },
  { id: 'S6', nome: 'Derivação em tê sobre tubo existente' },
  { id: 'S7', nome: 'Mudança de DN no meio (redução)' },
  { id: 'S8', nome: 'Trecho com declividade e cota diferente' },
  { id: 'S9', nome: 'Ponta ligada a porta de aparelho/caixa em cota diferente' },
  { id: 'S10', nome: 'Emenda por luva/barra' },
  { id: 'S11', nome: 'Vertical puro (mesmo XY, em planta e como coluna)' },
] as const;

type CenarioId = (typeof CENARIOS)[number]['id'];
type Status = 'OK' | 'só tubo inclinado' | 'bloqueado' | 'sem peça' | 'não suportado';

interface Resultado {
  familiaId: string;
  familiaNome: string;
  cenarioId: CenarioId;
  cenarioNome: string;
  status: Status;
  gravou: boolean;
  componentes: number;
  tubos: number;
  pecas: Record<string, number>;
  bloqueios: string[];
  avisos: string[];
  quantHidraulico: boolean;
  quantTubos: number;
  quantConexoes: number;
  simboloPlanta: string;
  detalhe: string;
}

interface CenarioBruto {
  status: Status;
  gravou: boolean;
  novos: Component[];
  tubos: Component[];
  pecas: Record<string, number>;
  msgs: string[];
  quantHidraulico: boolean;
  quantTubos: number;
  quantConexoes: number;
  simboloPlanta: string;
  detalhe: string;
}

const ehSegmento = (f: Familia): boolean => {
  if (f.categoria !== 'tubulacao' && f.categoria !== 'eletroduto' && f.categoria !== 'duto') return false;
  const ifc = f.ifc;
  if (!ifc) return false;
  const { classe, tipoPredefinido } = ifc;
  if (classe === 'IFCPIPESEGMENT' || classe === 'IFCDUCTSEGMENT') return (f.ligacoes?.length ?? 0) >= 2;
  if (classe === 'IFCCABLECARRIERSEGMENT') return tipoPredefinido !== 'CABLETRAYSEGMENT' && (f.ligacoes?.length ?? 0) >= 2;
  return false;
};

/** Varredura da biblioteca: ids de BIBLIOTECA_MEP passados por familiaDaBiblioteca, sem lista feita à mão. */
function listarFamiliasDeTubo(): Familia[] {
  const out: Familia[] = [];
  const vistos = new Set<string>();
  for (const base of BIBLIOTECA_MEP) {
    if (vistos.has(base.id)) continue;
    vistos.add(base.id);
    const f = familiaDaBiblioteca(base.id);
    if (f && ehSegmento(f) && ehFamiliaDeTuboContinuo(f.id)) out.push(f);
  }
  return out.sort((a, b) => a.id.localeCompare(b.id));
}

function dominioDaFamilia(f: Familia): string {
  const l = f.ligacoes?.find((q) => Boolean(q.dominio));
  return l?.dominio ?? '';
}

function parametroDnDaFamilia(f: Familia): number | undefined {
  const p = f.parametros.find((q) => q.id === 'DN');
  if (!p) return undefined;
  if (typeof p.padrao === 'number' && p.padrao > 0) return p.padrao;
  if (p.tipo === 'enum' && p.opcoes?.[0]) return Number(p.opcoes[0].valor);
  return undefined;
}

function dnsPossiveis(f: Familia): number[] {
  const tipo = tipoDaFamiliaDeTubo(f.id);
  if (tipo?.bitolas && tipo.bitolas.length > 0) return [...tipo.bitolas];
  const p = f.parametros.find((q) => q.id === 'DN');
  if (p?.tipo === 'enum' && p.opcoes?.length) return p.opcoes.map((o) => Number(o.valor)).filter((n) => Number.isFinite(n) && n > 0);
  const padrao = parametroDnDaFamilia(f);
  return padrao ? [padrao] : [];
}

function dnBase(f: Familia): number {
  const tipo = tipoDaFamiliaDeTubo(f.id);
  if (tipo?.bitolas && tipo.bitolas.length > 0) {
    const b = tipo.bitolas;
    return b.length > 1 ? b[1]! : b[0]!;
  }
  return parametroDnDaFamilia(f) ?? 100;
}

function dnAlternativo(f: Familia, base: number): number {
  const lista = dnsPossiveis(f).filter((d) => d !== base);
  if (lista.length === 0) return base;
  return [...lista].sort((a, b) => Math.abs(a - base) - Math.abs(b - base) || a - b)[0]!;
}

function novoAmbiente(familia: Familia, dn: number) {
  const ctx = makeEnv();
  const msgs: string[] = [];
  ctx.env.say = (m: string) => { msgs.push(m); };
  ctx.env.gridStep = () => 0.01;
  ctx.env.options().componentFamilyId = familia.id;
  opcoesTubo.dn = dn;
  opcoesTubo.z = 0.5;
  opcoesTubo.declividade = 0;
  opcoesTubo.modoCota = 'subir_primeiro';
  opcoesTubo.usarDeclividadePadrao = false;
  return { ctx, msgs };
}

const idsAtuais = (ctx: Ctx): Set<string> => new Set(Object.keys(ctx.store.project.elements));

function novosComponentes(ctx: Ctx, antes: Set<string>): Component[] {
  return Object.values(ctx.store.project.elements).filter((e): e is Component => isComponent(e) && !antes.has(e.id));
}

function funcaoDaPecaPorTexto(familyId: string, nome = ''): string {
  const normal = `${familyId} ${nome}`.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
  const tokens = new Set(normal.replace(/[^a-z0-9]+/g, ' ').trim().split(/\s+/));
  if (/joelho.?45|curva.?45/.test(normal) || tokens.has('joelho45') || tokens.has('curva45')) return 'curva45';
  if (/joelho.?90|curva.?90/.test(normal) || tokens.has('joelho90') || tokens.has('curva90') || tokens.has('curva')) return 'curva90';
  if (tokens.has('juncao') || normalizedHas(normal, 'juncao')) return 'juncao45';
  if (tokens.has('te') || tokens.has('tee')) return 'te';
  if (tokens.has('tampao') || tokens.has('cap')) return 'tampao';
  if (tokens.has('reducao') || tokens.has('bucha')) return 'reducao';
  if (tokens.has('luva') || tokens.has('uniao')) return 'luva';
  if (tokens.has('registro') || tokens.has('valvula')) return 'registro';
  if (tokens.has('adaptador')) return 'adaptador';
  return 'outra';
}

function normalizedHas(normal: string, token: string): boolean {
  return normal.split(/[^a-z0-9]+/).includes(token);
}

function categoriaDaPeca(familyId: string): string {
  const cat = categoriaDaFamilia(familyId);
  if (cat) return cat.categoria;
  const fam = familiaDaBiblioteca(familyId);
  return funcaoDaPecaPorTexto(familyId, fam?.nome ?? '');
}

function contarPecas(novos: Component[], familiaId: string): Record<string, number> {
  const out: Record<string, number> = {};
  for (const c of novos) {
    if (c.familyId === familiaId) continue;
    const k = categoriaDaPeca(c.familyId);
    out[k] = (out[k] ?? 0) + 1;
  }
  return out;
}

function simboloEmPlanta(ctx: Ctx, novos: Component[]): string {
  const nomes = new Set<string>();
  for (const c of novos) {
    for (const s of resolverComponente(ctx.store.project, c).simbolos ?? []) {
      if (s.vistas.includes('planta')) nomes.add(s.nome || s.id);
    }
  }
  return nomes.size > 0 ? [...nomes].sort().join(', ') : 'nenhum (projeção do corpo)';
}

const sucesso = (m: string): boolean => m.startsWith('Tubo criado.') || m.startsWith('Tubo ligado à rede.') || m.startsWith('Tubo: clique') || m.startsWith('Tubo: Polilinha:') || m.startsWith('Tubo no 3D:') || m.startsWith('Tubo: Tubo no 3D:');

function mensagensRelevantes(msgs: string[], extra?: string): string[] {
  const out: string[] = [];
  if (extra) out.push(extra);
  for (const m of msgs) if (!sucesso(m) && !out.includes(m)) out.push(m);
  return out;
}

function diagnosticosRelevantes(p: Project): string[] {
  const uteis = new Set(['conexao_afastada', 'incompativel', 'conexao_invalida', 'conexoes_coladas', 'conexao_sem_peca', 'dn_incoerente', 'curvatura_fechada', 'ligacao_incompativel']);
  const out = new Set<string>();
  for (const d of diagnosticarRede(p)) if (uteis.has(d.codigo)) out.add(d.codigo);
  return [...out].sort();
}

function montarBruto(familia: Familia, ctx: Ctx, antes: Set<string>, msgs: string[], status: Status, detalhe: string, extraMsg?: string): CenarioBruto {
  const novos = novosComponentes(ctx, antes);
  const tubos = novos.filter((c) => c.familyId === familia.id);
  const pecas = contarPecas(novos, familia.id);
  const q = quantitativosHidraulicosDoProjeto(ctx.store.project);
  const quantTubos = q.tubos.reduce((s, l) => s + l.trechos, 0);
  const quantConexoes = q.conexoes.reduce((s, l) => s + l.quantidade, 0);
  const quantHidraulico = q.tubos.some((l) => l.familiaId === familia.id) || (familia.categoria === 'tubulacao' && tubos.length > 0);
  const relevantes = mensagensRelevantes(msgs, extraMsg);
  const diag = diagnosticosRelevantes(ctx.store.project);
  if (diag.length > 0) relevantes.push(`rede: ${diag.join(', ')}`);
  return {
    status,
    gravou: novos.length > 0,
    novos,
    tubos,
    pecas,
    msgs: relevantes,
    quantHidraulico,
    quantTubos,
    quantConexoes,
    simboloPlanta: simboloEmPlanta(ctx, novos),
    detalhe,
  };
}

const temBloqueio = (msgs: string[]): boolean => msgs.some((m) => m.startsWith('Bloqueado:'));

function statusSemGravacao(msgs: string[]): Status {
  return temBloqueio(msgs) ? 'bloqueado' : 'não suportado';
}

function inclinacaoDe(c: Component): number {
  return c.inclinacao?.[0] ?? Math.PI / 2;
}

function eixoDoTubo(c: Component): 'z' | 'x' | 'y' | 'inclinado' {
  const inc = inclinacaoDe(c);
  if (Math.abs(inc) < 1e-6) return 'z';
  const rot = c.rotation;
  const dx = Math.abs(Math.cos(rot));
  const dy = Math.abs(Math.sin(rot));
  const horiz = Math.abs(inc - Math.PI / 2) < 1e-4;
  if (Math.abs(inc) < 1e-6) return 'z';
  if (inc < 1e-5) return 'z';
  if (!horiz) return 'inclinado';
  return dx >= dy ? 'x' : 'y';
}

function comprimentoDoTubo(c: Component): number {
  return Number(c.values?.L ?? c.values?.P ?? 0);
}

function resumirEixos(tubos: Component[]): string {
  return tubos.map((c) => `${eixoDoTubo(c)}(${(comprimentoDoTubo(c) / 1000).toFixed(2)}m)`).sort().join(' + ');
}

function dispositivoCompativel(
  dominio: string,
  secao: string,
  dn: number,
  largura: number,
  altura: number,
  diametro: number,
  familiaId: string,
): { familia: Familia; ligId: string; lig: NonNullable<ReturnType<typeof resolverFamiliaEmCache>['ligacoes']>[number]; valores: Record<string, number | string | boolean> } | null {
  let parcial: { familia: Familia; ligId: string; lig: NonNullable<ReturnType<typeof resolverFamiliaEmCache>['ligacoes']>[number]; valores: Record<string, number | string | boolean> } | null = null;
  for (const base of BIBLIOTECA_MEP) {
    if (base.id === familiaId) continue;
    const f = familiaDaBiblioteca(base.id);
    if (!f || !f.ligacoes?.length) continue;
    if (f.categoria === 'tubulacao' || f.categoria === 'eletroduto' || f.categoria === 'duto' || f.categoria === 'conexao_tubo') continue;
    const valores: Record<string, number | string | boolean> = f.parametros.some((p) => p.id === 'DN') ? { DN: dn } : {};
    let r;
    try {
      r = resolverFamiliaEmCache(f, { valores });
    } catch {
      continue;
    }
    for (const lig of r.ligacoes ?? []) {
      if (lig.dominio !== dominio || lig.secao !== secao) continue;
      const cand = { familia: f, ligId: lig.id, lig, valores };
      const casaDiametro = secao === 'redonda' ? Math.abs(lig.diametro - diametro) <= 0.0005 : false;
      const casaRetangular = secao === 'retangular' && Math.abs(lig.largura - largura) <= 0.0005 && Math.abs(lig.altura - altura) <= 0.0005;
      if (casaDiametro || casaRetangular) return cand;
      parcial ??= cand;
    }
  }
  return parcial;
}

function escolherPorta(familia: Familia, dominio: string, secao: string) {
  const base = dnBase(familia);
  const lista = [base, ...dnsPossiveis(familia).filter((d) => d !== base)];
  for (const dn of lista) {
    const pontas = pontasDoTubo(familia, dn);
    if (!pontas) continue;
    const p = pontas.inicio;
    const d = dispositivoCompativel(dominio, secao, dn, p.largura, p.altura, p.diametro, familia.id);
    if (!d) continue;
    const exato = secao === 'redonda' ? Math.abs(d.lig.diametro - p.diametro) <= 0.0005 : Math.abs(d.lig.largura - p.largura) <= 0.0005 && Math.abs(d.lig.altura - p.altura) <= 0.0005;
    if (exato) return { dn, ...d };
  }
  const pontas = pontasDoTubo(familia, base);
  if (!pontas) return null;
  const p = pontas.inicio;
  const parcial = dispositivoCompativel(dominio, secao, base, p.largura, p.altura, p.diametro, familia.id);
  return parcial ? { dn: base, ...parcial } : null;
}

function prepararPorta(ctx: Ctx, escolha: NonNullable<ReturnType<typeof escolherPorta>>): { deviceId: Id; ligId: string } {
  const fam = structuredClone(escolha.familia);
  if (!ctx.store.project.componentFamilies?.[fam.id]) ctx.store.exec({ type: 'upsertFamily', family: fam });
  const id = 'dispositivo_031';
  const dirLig = escolha.lig.direcao;
  const horizontal = Math.hypot(dirLig[0], dirLig[1]) > 0.1 && Math.abs(dirLig[2]) < 0.1;
  const rotation = horizontal ? Math.PI - Math.atan2(dirLig[1], dirLig[0]) : 0;
  const c = {
    id,
    kind: 'component',
    familyId: fam.id,
    typeId: null,
    levelId: 'lv_0',
    x: 0,
    y: 0,
    z: 0,
    rotation,
    mirrored: false,
    values: escolha.valores,
    mark: '',
    order: 0,
  } as unknown as Component;
  ctx.store.exec({ type: 'addComponent', component: c });
  const criado = ctx.store.project.elements[id] as Component;
  const lig = (resolverComponente(ctx.store.project, criado).ligacoes ?? []).find((q) => q.id === escolha.ligId);
  if (!lig) throw new Error(`ligação ${escolha.ligId} não resolveu em ${fam.id}`);
  const pos = ligacaoNoMundo(lig, criado).posicaoMundo;
  ctx.store.exec({ type: 'updateComponent', id, patch: { x: 5 - pos[0], y: 0 - pos[1], z: 1.5 - pos[2] } });
  return { deviceId: id, ligId: escolha.ligId };
}

function statusCota(tubos: Component[], pecas: Record<string, number>, gravou: boolean, msgs: string[]): Status {
  if (!gravou) return statusSemGravacao(msgs);
  if (tubos.length === 1 && tubos.some((c) => eixoDoTubo(c) === 'inclinado')) return 'só tubo inclinado';
  if ((pecas.curva90 ?? 0) >= 1 && tubos.length >= 2) return 'OK';
  return 'sem peça';
}

function rodarCenario(familia: Familia, cenarioId: CenarioId): CenarioBruto {
  const base = dnBase(familia);
  const dominio = dominioDaFamilia(familia);
  const { ctx, msgs } = novoAmbiente(familia, base);

  if (cenarioId === 'S1') {
    const antes = idsAtuais(ctx);
    const t = tool('tubo', ctx.env);
    clickAt(t, 0, 0);
    clickAt(t, 3, 0);
    const novos = novosComponentes(ctx, antes);
    const status: Status = novos.length === 0 ? statusSemGravacao(msgs) : 'OK';
    return montarBruto(familia, ctx, antes, msgs, status, `tubos: ${resumirEixos(novos.filter((c) => c.familyId === familia.id))}`);
  }

  if (cenarioId === 'S2' || cenarioId === 'S3') {
    opcoesTubo.modoCota = cenarioId === 'S2' ? 'subir_primeiro' : 'andar_primeiro';
    const antes = idsAtuais(ctx);
    const t = tool('tubo', ctx.env);
    opcoesTubo.z = 0;
    clickAt(t, 0, 0);
    opcoesTubo.z = 1.5;
    clickAt(t, 3, 0);
    const novos = novosComponentes(ctx, antes);
    const tubos = novos.filter((c) => c.familyId === familia.id);
    const pecas = contarPecas(novos, familia.id);
    const status = statusCota(tubos, pecas, novos.length > 0, msgs);
    return montarBruto(familia, ctx, antes, msgs, status, `tubos: ${resumirEixos(tubos)}`);
  }

  if (cenarioId === 'S4') {
    opcoesTubo.modoCota = 'diagonal';
    const antes = idsAtuais(ctx);
    const t = tool('tubo', ctx.env);
    opcoesTubo.z = 0;
    clickAt(t, 0, 0);
    opcoesTubo.z = 2;
    clickAt(t, 2, 0);
    const novos = novosComponentes(ctx, antes);
    const status: Status = novos.length === 0 ? statusSemGravacao(msgs) : 'OK';
    return montarBruto(familia, ctx, antes, msgs, status, `tubos: ${resumirEixos(novos.filter((c) => c.familyId === familia.id))}`);
  }

  if (cenarioId === 'S5') {
    const antes = idsAtuais(ctx);
    const t = tool('tubo', ctx.env);
    clickAt(t, 0, 0);
    clickAt(t, 3, 0);
    clickAt(t, 3, 2);
    clickAt(t, 4, 3);
    const novos = novosComponentes(ctx, antes);
    const tubos = novos.filter((c) => c.familyId === familia.id);
    const pecas = contarPecas(novos, familia.id);
    const status: Status = novos.length === 0 ? statusSemGravacao(msgs) : (pecas.curva90 ?? 0) >= 1 && (pecas.curva45 ?? 0) >= 1 ? 'OK' : 'sem peça';
    return montarBruto(familia, ctx, antes, msgs, status, `tubos: ${tubos.length}; peças: ${JSON.stringify(pecas)}`);
  }

  if (cenarioId === 'S6') {
    const baseT = tool('tubo', ctx.env);
    clickAt(baseT, 0, 0);
    clickAt(baseT, 4, 0);
    baseT.cancel();
    msgs.length = 0;
    const antes = idsAtuais(ctx);
    const t = tool('tubo', ctx.env);
    clickAt(t, 2, 0.01);
    clickAt(t, 2, 2);
    const novos = novosComponentes(ctx, antes);
    const pecas = contarPecas(novos, familia.id);
    const status: Status = novos.length === 0 ? statusSemGravacao(msgs) : (pecas.te ?? 0) >= 1 ? 'OK' : 'sem peça';
    return montarBruto(familia, ctx, antes, msgs, status, `tubos novos: ${novos.filter((c) => c.familyId === familia.id).length}`);
  }

  if (cenarioId === 'S7') {
    const dn2 = dnAlternativo(familia, base);
    const temDn = familia.parametros.some((q) => q.id === 'DN') || (tipoDaFamiliaDeTubo(familia.id)?.bitolas?.length ?? 0) > 0;
    const t1 = tool('tubo', ctx.env);
    clickAt(t1, 0, 0);
    clickAt(t1, 2, 0);
    t1.cancel();
    msgs.length = 0;
    const antes = idsAtuais(ctx);
    opcoesTubo.dn = dn2;
    const t = tool('tubo', ctx.env);
    clickAt(t, 2, 0);
    clickAt(t, 4, 0);
    const novos = novosComponentes(ctx, antes);
    const pecas = contarPecas(novos, familia.id);
    const ligado = novos.some((c) => Object.values(c.ligacoes ?? {}).some((l) => {
      const outro = ctx.store.project.elements[l.componenteId];
      return isComponent(outro) && outro.familyId === familia.id;
    }));
    if (!temDn || dn2 === base) {
      const motivo = 'família sem parâmetro DN (seção definida pelo tipo): não há mudança de bitola nem redução a inserir.';
      const status: Status = novos.length === 0 ? statusSemGravacao(msgs) : 'não suportado';
      return montarBruto(familia, ctx, antes, msgs, status, `DN ${base}→${dn2}; tubos novos: ${novos.filter((c) => c.familyId === familia.id).length}; ligado ao anterior: ${ligado}; ${motivo}`, motivo);
    }
    const status: Status = novos.length === 0 ? statusSemGravacao(msgs) : (pecas.reducao ?? 0) >= 1 ? 'OK' : 'sem peça';
    return montarBruto(familia, ctx, antes, msgs, status, `DN ${base}→${dn2}; tubos novos: ${novos.filter((c) => c.familyId === familia.id).length}; ligado ao anterior: ${ligado}`, ligado === false && status === 'sem peça' ? 'o trecho novo não ligou ao anterior nem inseriu redução.' : undefined);
  }

  if (cenarioId === 'S8') {
    opcoesTubo.declividade = 1;
    const antes = idsAtuais(ctx);
    const t = tool('tubo', ctx.env);
    opcoesTubo.z = 0;
    clickAt(t, 0, 0);
    opcoesTubo.z = 1.5;
    clickAt(t, 3, 0);
    const novos = novosComponentes(ctx, antes);
    const status: Status = novos.length === 0 ? statusSemGravacao(msgs) : 'OK';
    return montarBruto(familia, ctx, antes, msgs, status, `tubos: ${resumirEixos(novos.filter((c) => c.familyId === familia.id))}`);
  }

  if (cenarioId === 'S9') {
    const pontas = pontasDoTubo(familia, base);
    const escolha = pontas ? escolherPorta(familia, dominio, pontas.inicio.secao) : null;
    if (!escolha) {
      const antes = idsAtuais(ctx);
      return montarBruto(familia, ctx, antes, msgs, 'não suportado', 'sem porta compatível na biblioteca');
    }
    const porta = prepararPorta(ctx, escolha);
    opcoesTubo.dn = escolha.dn;
    opcoesTubo.z = 0.5;
    msgs.length = 0;
    const antes = idsAtuais(ctx);
    const t = tool('tubo', ctx.env);
    clickAt(t, 0, 0);
    clickAt(t, 5, 0);
    const novos = novosComponentes(ctx, antes);
    const tubos = novos.filter((c) => c.familyId === familia.id);
    const pecas = contarPecas(novos, familia.id);
    const conectou = novos.some((c) => Object.values(c.ligacoes ?? {}).some((l) => l.componenteId === porta.deviceId)) || (ctx.store.project.elements[porta.deviceId] as Component | undefined)?.ligacoes?.[porta.ligId] !== undefined;
    let status: Status;
    if (novos.length === 0) status = statusSemGravacao(msgs);
    else if (!conectou) status = 'não suportado';
    else status = statusCota(tubos, pecas, true, msgs);
    return montarBruto(familia, ctx, antes, msgs, status, `porta: ${escolha.familia.id}.${escolha.ligId} DN ${escolha.dn}; conectou: ${conectou}; tubos: ${resumirEixos(tubos)}`);
  }

  if (cenarioId === 'S10') {
    const antes = idsAtuais(ctx);
    const t = tool('tubo', ctx.env);
    clickAt(t, 0, 0);
    clickAt(t, 7, 0);
    const novos = novosComponentes(ctx, antes);
    const tubos = novos.filter((c) => c.familyId === familia.id);
    const status: Status = novos.length === 0 ? statusSemGravacao(msgs) : tubos.length >= 2 ? 'OK' : 'sem peça';
    return montarBruto(familia, ctx, antes, msgs, status, `tubos: ${tubos.length}; peças: ${JSON.stringify(contarPecas(novos, familia.id))}`);
  }

  if (cenarioId === 'S11') {
    // Planta: dois cliques no mesmo XY, cotas diferentes.
    opcoesTubo.z = 0;
    const antesPlanta = idsAtuais(ctx);
    const tp = tool('tubo', ctx.env);
    clickAt(tp, 0, 0);
    opcoesTubo.z = 2;
    clickAt(tp, 0, 0);
    const novosPlanta = novosComponentes(ctx, antesPlanta);
    const tubosPlanta = novosPlanta.filter((c) => c.familyId === familia.id);
    const statusPlanta: Status = novosPlanta.length === 0 ? statusSemGravacao(msgs) : tubosPlanta.every((c) => eixoDoTubo(c) === 'z') ? 'OK' : 'sem peça';

    // Coluna/3D: raio vertical no mesmo XY com superfícies em cotas diferentes.
    const amb3 = novoAmbiente(familia, base);
    const antes3 = idsAtuais(amb3.ctx);
    const t3 = tool('tubo', amb3.ctx.env);
    const p3 = (z: number) => P(0, 0, {
      ray3d: { origem: [0, 0, z + 10], direcao: [0, 0, -1] },
      superficies3d: [{ elementId: 'lv_0', ponto: [0, 0, z], distancia: 10 }],
      hit3d: 'lv_0',
      hitZ: z,
    });
    t3.move(p3(0.5));
    t3.click(p3(0.5));
    t3.move(p3(2.5));
    t3.click(p3(2.5));
    const novos3 = novosComponentes(amb3.ctx, antes3);
    const tubos3 = novos3.filter((c) => c.familyId === familia.id);
    const status3: Status = novos3.length === 0 ? statusSemGravacao(amb3.msgs) : tubos3.every((c) => eixoDoTubo(c) === 'z') ? 'OK' : 'sem peça';

    const todosNovos = [...novosPlanta, ...novos3];
    const status: Status = statusPlanta === 'OK' && status3 === 'OK' ? 'OK' : statusPlanta !== 'OK' ? statusPlanta : status3;
    const bruto = montarBruto(familia, ctx, antesPlanta, msgs, status, `planta: ${statusPlanta} (${resumirEixos(tubosPlanta)}); coluna 3D: ${status3} (${resumirEixos(tubos3)})`);
    bruto.novos = todosNovos;
    bruto.tubos = [...tubosPlanta, ...tubos3];
    bruto.pecas = { ...bruto.pecas, ...contarPecas(novos3, familia.id) };
    bruto.gravou = todosNovos.length > 0;
    for (const m of mensagensRelevantes(amb3.msgs)) if (!bruto.msgs.includes(`3D: ${m}`)) bruto.msgs.push(`3D: ${m}`);
    return bruto;
  }

  throw new Error(`cenário desconhecido: ${cenarioId}`);
}

function executar(familia: Familia, cenarioId: CenarioId): Resultado {
  const bruto = rodarCenario(familia, cenarioId);
  const bloqueios = bruto.msgs.filter((m) => m.startsWith('Bloqueado:'));
  const avisos = bruto.msgs.filter((m) => !m.startsWith('Bloqueado:'));
  return {
    familiaId: familia.id,
    familiaNome: familia.nome,
    cenarioId,
    cenarioNome: CENARIOS.find((c) => c.id === cenarioId)?.nome ?? cenarioId,
    status: bruto.status,
    gravou: bruto.gravou,
    componentes: bruto.novos.length,
    tubos: bruto.tubos.length,
    pecas: bruto.pecas,
    bloqueios,
    avisos,
    quantHidraulico: bruto.quantHidraulico,
    quantTubos: bruto.quantTubos,
    quantConexoes: bruto.quantConexoes,
    simboloPlanta: bruto.simboloPlanta,
    detalhe: bruto.detalhe,
  };
}

// ───────────────────────── análise do que falta por família ─────────────────────────

interface PecaInventario {
  familiaId: string;
  funcao: string;
  ligacoes: number;
}

const FUNCOES: readonly string[] = ['curva90', 'curva45', 'te', 'juncao45', 'luva', 'reducao', 'tampao'];

const funcaoDePeca = (f: Familia): string => funcaoDaPecaPorTexto(f.id, f.nome);

function inventarioDePecas(): Map<string, PecaInventario[]> {
  const porDominio = new Map<string, PecaInventario[]>();
  for (const base of BIBLIOTECA_MEP) {
    const f = familiaDaBiblioteca(base.id);
    if (!f || !f.ligacoes?.length) continue;
    const cat = f.categoria;
    if (cat === 'tubulacao' || cat === 'eletroduto' || cat === 'duto') {
      if (ehSegmento(f)) continue;
    }
    const classe = f.ifc?.classe;
    if (classe !== 'IFCPIPEFITTING' && classe !== 'IFCCABLECARRIERFITTING' && classe !== 'IFCDUCTFITTING') continue;
    const dominios = new Set<string>(f.ligacoes.map((l) => l.dominio));
    for (const d of dominios) {
      const lista = porDominio.get(d) ?? [];
      if (!lista.some((p) => p.familiaId === f.id)) lista.push({ familiaId: f.id, funcao: funcaoDePeca(f), ligacoes: f.ligacoes.length });
      porDominio.set(d, lista);
    }
  }
  for (const lista of porDominio.values()) lista.sort((a, b) => a.funcao.localeCompare(b.funcao) || a.familiaId.localeCompare(b.familiaId));
  return porDominio;
}

function pecasDoTipo(familia: Familia, projeto: Project): { existentes: string[]; ligadas: string[]; faltam: string[]; vazias: string[] } {
  const tipo = tipoDaFamiliaDeTubo(familia.id, projeto);
  const regras = (tipo?.semConexoes ? tipo.regrasRigidas : tipo?.regras) ?? CONEXOES_POR_DOMINIO[dominioDaFamilia(familia)];
  const ligadas: string[] = [];
  const existentes: string[] = [];
  const faltam: string[] = [];
  const vazias: string[] = [];
  if (!regras) return { existentes, ligadas, faltam, vazias };
  for (const [funcao, id] of Object.entries(regras)) {
    if (!id) {
      if (funcao !== 'tubo') vazias.push(funcao);
      continue;
    }
    const fam = familiaDaBiblioteca(id);
    if (fam) {
      existentes.push(`${funcao}=${id}`);
      ligadas.push(funcao);
    } else {
      faltam.push(`${funcao}=${id} (ausente na biblioteca)`);
    }
  }
  return { existentes, ligadas, faltam, vazias };
}

interface ItemFalta {
  prioridade: number;
  tema: string;
  texto: string;
  custo: 'ligar existente (barato)' | 'criar peça/família (caro)';
}

function analisarFalta(familia: Familia, registros: Resultado[], inventario: Map<string, PecaInventario[]>): ItemFalta[] {
  const projeto = createEmptyProject('map');
  const dominio = dominioDaFamilia(familia);
  const tipo = tipoDaFamiliaDeTubo(familia.id, projeto);
  const regrasTipo = tipo?.regras;
  const regrasDominio = CONEXOES_POR_DOMINIO[dominio];
  const { existentes, ligadas, faltam, vazias } = pecasDoTipo(familia, projeto);
  const inv = inventario.get(dominio) ?? [];
  const funcoesInv = new Set(inv.map((p) => p.funcao));
  const itens: ItemFalta[] = [];

  // 1. Tipo de tubulação com regras e peças.
  const teReducao = inv.filter((p) => /te_reducao|te_de_reducao/.test(p.familiaId));
  const teReducaoTxt = teReducao.length ? `sim (${teReducao.map((p) => p.familiaId).join(', ')})` : 'não';
  if (tipo) {
    if (tipo.semConexoes) {
      const rig = tipo.regrasRigidas ? `; traçado na ferramenta Tubo usa regras rígidas: ${ligadas.join(', ') || 'nenhuma'}` : '';
      itens.push({ prioridade: 1, tema: 'Tipo com regras', texto: `Tipo próprio **${tipo.id}** (${tipo.rotulo}) é sem conexões por projeto (semConexoes=true): na ferramenta Eletroduto não usa curva, luva nem tê${rig}. Peças do domínio na biblioteca: ${inv.length ? inv.map((p) => `${p.funcao}:${p.familiaId}`).join(', ') : 'nenhuma'}; tê de redução na biblioteca: ${teReducaoTxt}.`, custo: 'ligar existente (barato)' });
    } else {
      const texto = `Tipo próprio **${tipo.id}** (${tipo.rotulo}); regras ligadas: ${ligadas.length ? ligadas.join(', ') : 'nenhuma'}; peças do tipo não oferecidas: ${vazias.length ? vazias.join(', ') : 'nenhuma'}; peças citadas ausentes na biblioteca: ${faltam.length ? faltam.join(', ') : 'nenhuma'}. Peças do domínio na biblioteca: ${inv.length ? inv.map((p) => `${p.funcao}:${p.familiaId}`).join(', ') : 'nenhuma'}; tê de redução na biblioteca: ${teReducaoTxt}.`;
      itens.push({ prioridade: 1, tema: 'Tipo com regras', texto, custo: faltam.length === 0 ? 'ligar existente (barato)' : 'criar peça/família (caro)' });
      if (vazias.length > 0) {
        itens.push({ prioridade: 1, tema: 'Peças que o tipo não oferece', texto: `Funções sem peça ligada no tipo: ${vazias.join(', ')}. Existentes na biblioteca do domínio: ${vazias.map((fn) => `${fn}: ${inv.filter((p) => p.funcao === fn).map((p) => p.familiaId).join(', ') || 'nenhuma'}`).join('; ')}.`, custo: vazias.some((fn) => inv.some((p) => p.funcao === fn)) ? 'ligar existente (barato)' : 'criar peça/família (caro)' });
      }
    }
  } else {
    const base = regrasDominio ? `sem tipo próprio; cai nas regras fixas do domínio ${dominio} (${existentes.join(', ') || 'vazias'})` : 'sem tipo próprio e sem regras de conexão do domínio';
    const faltandoFuncoes = FUNCOES.filter((fn) => !funcoesInv.has(fn));
    const nucleo = ['curva90', 'curva45', 'te', 'luva', 'reducao'];
    const temNucleo = nucleo.every((fn) => funcoesInv.has(fn));
    const texto = `${base}; peças do domínio na biblioteca: ${inv.length ? inv.map((p) => `${p.funcao}:${p.familiaId}`).join(', ') : 'nenhuma'}; funções sem peça no domínio: ${faltandoFuncoes.length ? faltandoFuncoes.join(', ') : 'nenhuma'}; tê de redução na biblioteca: ${teReducaoTxt}.`;
    itens.push({ prioridade: 1, tema: 'Tipo com regras', texto, custo: regrasDominio || temNucleo ? 'ligar existente (barato)' : 'criar peça/família (caro)' });
  }

  // 2. Bitolas (DN) por material.
  const bitolas = tipo?.bitolas ?? null;
  const dnsFam = dnsPossiveis(familia);
  if (bitolas) {
    const temCatalogo = catalogoDoTipo(tipo) !== undefined;
    itens.push({ prioridade: 2, tema: 'Bitolas (DN)', texto: `Tipo fixa DN: ${bitolas.join(', ')} mm (linha ${tipo?.linha ?? tipo?.id}${temCatalogo ? '; catálogo da série disponível' : '; catálogo da série não declarado'}).`, custo: temCatalogo ? 'ligar existente (barato)' : 'criar peça/família (caro)' });
  } else {
    const dnsTxt = dnsFam.length === 0 ? 'sem parâmetro DN (seção/dimensões definidas pelos tipos)' : dnsFam.length > 1 ? `DN ${dnsFam.join(', ')}` : `DN ${dnsFam[0]}`;
    itens.push({ prioridade: 2, tema: 'Bitolas (DN)', texto: `Sem restrição de DN no tipo; a família traz ${dnsTxt}.`, custo: 'ligar existente (barato)' });
  }

  // 3. Declividade mínima e ventilação.
  if (dominio === 'esgoto' || dominio === 'pluvial') {
    const decl = tipo ? declividadePadraoDoTubo(familia.id, dnBase(familia), projeto) : null;
    const chave = dominio === 'esgoto' ? (dnBase(familia) <= 75 ? 'decl.esgoto.ateDn75' : 'decl.esgoto.dn100ouMais') : 'decl.pluvial';
    const nota = notaDe(projeto, chave);
    const fallbackEsgoto = decl === null && dominio === 'esgoto';
    const declTxt = decl !== null ? `${decl}% por DN (nota ${chave}=${nota}%, valor típico editável)` : fallbackEsgoto ? `sem tipo: usa a nota ${chave}=${nota}% no fallback do domínio (valor típico editável)` : `não declarada pelo tipo (nota ${chave}=${nota}% disponível no projeto)`;
    const ventPecas = inv.filter((p) => p.funcao === 'adaptador' || p.familiaId.includes('vent') || p.familiaId.includes('terminal'));
    const texto = `Declividade padrão: ${declTxt}; ventilação: ${ventPecas.length ? `peças existentes (${ventPecas.map((p) => p.familiaId).join(', ')})` : 'sem peça de ventilação no domínio'}, regra de ligação ${regrasTipo && regrasTipo.juncao45 ? 'com junção 45° ligada' : 'não ligada no tipo'}.`;
    itens.push({ prioridade: 3, tema: 'Declividade e ventilação', texto, custo: (decl !== null || fallbackEsgoto) && ventPecas.length > 0 ? 'ligar existente (barato)' : 'criar peça/família (caro)' });
  } else if (dominio === 'ventilacao') {
    const decl = tipo ? declividadePadraoDoTubo(familia.id, dnBase(familia), projeto) : null;
    const term = inv.filter((p) => p.familiaId.includes('terminal') || p.familiaId.includes('adaptador'));
    itens.push({ prioridade: 3, tema: 'Declividade e ventilação', texto: `Ramal de ventilação: declividade padrão ${decl === null ? 'não declarada' : `${decl}%`} (nota decl.ventilacao=${notaDe(projeto, 'decl.ventilacao')}%); terminais/adaptadores existentes: ${term.length ? term.map((p) => p.familiaId).join(', ') : 'nenhum'}.`, custo: decl !== null ? 'ligar existente (barato)' : 'criar peça/família (caro)' });
  } else {
    itens.push({ prioridade: 3, tema: 'Declividade e ventilação', texto: `Declividade e ventilação não se aplicam ao domínio ${dominio || 'sem domínio'}.`, custo: 'ligar existente (barato)' });
  }

  // 4. Pontos de ligação das peças.
  const regrasAtuais = regrasTipo ?? regrasDominio;
  const problemasLig: string[] = [];
  if (regrasAtuais) {
    for (const [funcao, id] of Object.entries(regrasAtuais)) {
      if (!id || funcao === 'tubo') continue;
      const f = familiaDaBiblioteca(id);
      if (!f) {
        problemasLig.push(`${funcao}:${id} ausente`);
        continue;
      }
      const n = f.ligacoes?.length ?? 0;
      const esperado = funcao === 'te' ? 3 : funcao === 'tampao' ? 1 : 2;
      if (funcao === 'te' && n < 3) problemasLig.push(`${funcao}:${id} tem ${n} ligações (esperado 3)`);
      else if (funcao === 'tampao' && n < 1) problemasLig.push(`${funcao}:${id} sem ligação`);
      else if (funcao !== 'te' && funcao !== 'tampao' && n < esperado) problemasLig.push(`${funcao}:${id} tem ${n} ligações (esperado 2)`);
    }
  }
  itens.push({
    prioridade: 4,
    tema: 'Pontos de ligação das peças',
    texto: regrasAtuais ? (problemasLig.length ? problemasLig.join('; ') : 'Todas as peças ligadas nas regras têm as ligações físicas esperadas.') : `Sem regras ligadas; peças do domínio na biblioteca têm ${inv.reduce((s, p) => s + p.ligacoes, 0)} ligações somadas.`,
    custo: problemasLig.length === 0 ? 'ligar existente (barato)' : 'criar peça/família (caro)',
  });

  // 5. Símbolo em planta, cortes/elevações.
  const simbolos = familia.simbolos ?? [];
  const vistas = new Set(simbolos.flatMap((s) => s.vistas));
  const temPlanta = vistas.has('planta');
  itens.push({ prioridade: 5, tema: 'Símbolo em planta', texto: temPlanta ? `Símbolo de planta próprio (${simbolos.map((s) => s.id).join(', ')}).` : 'Sem símbolo próprio de planta; hoje depende da projeção do corpo/eixo.', custo: temPlanta ? 'ligar existente (barato)' : 'criar peça/família (caro)' });
  const temCorte = vistas.has('corte') || vistas.has('elevacao');
  itens.push({ prioridade: 6, tema: 'Cortes/elevações', texto: temCorte ? `Símbolo de corte/elevação presente (${[...vistas].join(', ')}).` : `Sem símbolo próprio de corte/elevação (vistas: ${[...vistas].join(', ') || 'nenhuma'}); usar o corpo 3D existente.`, custo: temCorte ? 'ligar existente (barato)' : 'criar peça/família (caro)' });

  // 6. Quantitativo.
  const apareceQuant = registros.some((r) => r.quantHidraulico);
  itens.push({
    prioridade: 7,
    tema: 'Quantitativo',
    texto: familia.categoria === 'tubulacao' ? `Entra no quantitativo hidráulico (${apareceQuant ? 'tubos e conexões contam' : 'não apareceu nos cenários gravados'}).` : `Fora do quantitativo hidráulico por categoria ${familia.categoria}; usar o quantitativo do sistema (${familia.disciplina ?? 'sem disciplina'}).`,
    custo: familia.categoria === 'tubulacao' ? 'ligar existente (barato)' : 'ligar existente (barato)',
  });

  // 7. Migração de ids.
  const irmaos = listarFamiliasDeTubo().filter((f) => f.id !== familia.id && dominioDaFamilia(f) === dominio).map((f) => f.id);
  const tipos = TIPOS_TUBULACAO.filter((t) => t.dominio === dominio).map((t) => `${t.id}→${t.regras.tubo}`);
  itens.push({
    prioridade: 8,
    tema: 'Migração de ids',
    texto: `Famílias do mesmo domínio (${dominio || '—'}): ${irmaos.length ? irmaos.join(', ') : 'só esta'}; tipos: ${tipos.length ? tipos.join(', ') : 'nenhum'}; ${tipo ? 'já tem tipo: mapear/aliases das famílias antigas do domínio para o id canônico' : irmaos.length || tipos.length ? 'sem tipo próprio: decidir id canônico e mapear/aliases' : 'sem id antigo a migrar'}.`,
    custo: 'ligar existente (barato)',
  });

  // 8. Cenários problemáticos observados.
  const ruins = registros.filter((r) => r.status !== 'OK');
  if (ruins.length > 0) {
    const agrup = new Map<string, string[]>();
    for (const r of ruins) agrup.set(r.status, [...(agrup.get(r.status) ?? []), r.cenarioId]);
    const texto = `Cenários que não fecham OK: ${[...agrup.entries()].map(([st, ids]) => `${st} em ${ids.join(', ')}`).join('; ')}.`;
    itens.push({ prioridade: 9, tema: 'Cenários da matriz', texto, custo: 'criar peça/família (caro)' });
  }

  return itens.sort((a, b) => a.prioridade - b.prioridade);
}

function esc(s: string): string {
  return s.replace(/\|/g, '\\|').replace(/\n/g, ' ').replace(/\r/g, ' ');
}

function encurtar(s: string, n = 220): string {
  return s.length > n ? `${s.slice(0, n - 1)}…` : s;
}

function celula(r: Resultado): string {
  const pecas = Object.entries(r.pecas).map(([k, v]) => `${k}×${v}`).join(' ');
  const det = `${r.tubos}t${pecas ? `+${pecas}` : ''}`;
  return `${r.status} (${det})`;
}

function gerarDocumento(familias: Familia[], registros: Resultado[], inventario: Map<string, PecaInventario[]>): string {
  const linhas: string[] = [];
  linhas.push('# Mapeamento dos tubos e dutos — ferramenta Tubo (ficha 031)');
  linhas.push('');
  linhas.push('Documento gerado pelo teste `packages/tools/src/tuboMapeamento031.test.ts`. Ele NÃO corrige o programa: fotografa o que cada família de tubo/duto/calha da biblioteca faz em cada cenário da ferramenta Tubo. Valores são o estado atual; nada aqui é norma nem recomendação de dimensionamento.');
  linhas.push('');
  linhas.push(`- Famílias varridas de \`BIBLIOTECA_MEP\` por \`familiaDaBiblioteca\` (categoria tubulação/eletroduto/duto, classe IFC de segmento, duas pontas): **${familias.length}**.`);
  linhas.push('- Fora do conjunto de famílias da ferramenta Tubo: `fam_eletroduto_entrada_pontalete` (pontalete de entrada) NÃO é um tubo contínuo — é uma peça vertical acabada, com altura própria e abraçadeira, inserida como componente avulso; por isso não entra na varredura do traçado de tubos.');
  linhas.push(`- Cenários: **${CENARIOS.length}**; pares família × cenário: **${familias.length * CENARIOS.length}**.`);
  linhas.push('- Legenda da matriz: **OK** = gravou o esperado do cenário; **só tubo inclinado** = um tubo reto entre cotas diferentes; **sem peça** = gravou a geometria sem a conexão do cenário; **bloqueado** = recusou com motivo; **não suportado** = a família não atendeu (contexto/porta).');
  linhas.push('- Contagem na célula: `Nt` = trechos de tubo gerados; `+peça×N` = peças inseridas. O quantitativo é o hidráulico (`engine/src/componentes/quantitativosHidraulicos.ts`).');
  const contagem = new Map<string, number>();
  for (const r of registros) contagem.set(r.status, (contagem.get(r.status) ?? 0) + 1);
  linhas.push(`- Resultado: ${[...contagem.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([st, n]) => `**${st}** ${n}`).join('; ')}.`);
  linhas.push('');

  linhas.push('## O que ainda não suporta (com motivo)');
  linhas.push('');
  const naoOk = registros.filter((r) => r.status !== 'OK');
  if (naoOk.length === 0) linhas.push('Nenhum par família × cenário fora de OK.');
  else {
    const porFamilia = new Map<string, Resultado[]>();
    for (const r of naoOk) porFamilia.set(r.familiaId, [...(porFamilia.get(r.familiaId) ?? []), r]);
    for (const [fid, lista] of porFamilia) {
      const cenarios = lista.map((r) => {
        const motivo = r.bloqueios[0] ?? r.avisos[0] ?? r.detalhe;
        return `${r.cenarioId} (${r.status}): ${encurtar(motivo, 180)}`;
      }).join('; ');
      linhas.push(`- \`${fid}\` — ${esc(cenarios)}`);
    }
  }
  linhas.push('');

  linhas.push('## Matriz família × cenário');
  linhas.push('');
  linhas.push(`| Família | Tipo de tubulação | ${CENARIOS.map((c) => c.id).join(' | ')} |`);
  linhas.push(`|---|---|${CENARIOS.map(() => '---').join('|')}|`);
  for (const fam of familias) {
    const tipo = tipoDaFamiliaDeTubo(fam.id);
    const celulas = CENARIOS.map((c) => {
      const r = registros.find((q) => q.familiaId === fam.id && q.cenarioId === c.id);
      return r ? esc(celula(r)) : '—';
    });
    linhas.push(`| \`${fam.id}\` — ${esc(fam.nome)} | ${tipo ? `\`${tipo.id}\` (${esc(tipo.rotulo)})` : 'sem tipo próprio'} | ${celulas.join(' | ')} |`);
  }
  linhas.push('');

  linhas.push('## Detalhe por família × cenário');
  linhas.push('');
  linhas.push('| Família | Cenário | Status | Grava | Comp. | Peças | Detalhe | Avisos/bloqueios | Quant. hidráulico | Símbolo em planta |');
  linhas.push('|---|---|---|---|---|---|---|---|---|---|');
  for (const r of registros) {
    const pecas = Object.entries(r.pecas).map(([k, v]) => `${k}×${v}`).join(', ') || '—';
    const msgs = [...r.bloqueios, ...r.avisos].join(' ; ') || '—';
    const quant = r.quantHidraulico ? `sim (${r.quantTubos} trechos, ${r.quantConexoes} conex.)` : 'não';
    linhas.push(`| \`${r.familiaId}\` | ${r.cenarioId} | ${r.status} | ${r.gravou ? 'sim' : 'não'} | ${r.componentes} (${r.tubos} tubos) | ${esc(pecas)} | ${esc(encurtar(r.detalhe, 140))} | ${esc(encurtar(msgs, 200))} | ${quant} | ${esc(encurtar(r.simboloPlanta, 80))} |`);
  }
  linhas.push('');

  linhas.push('## Peças existentes na biblioteca por domínio');
  linhas.push('');
  linhas.push('| Domínio | Peças (função: família; nº de ligações) |');
  linhas.push('|---|---|');
  for (const d of [...inventario.keys()].sort()) {
    const lista = inventario.get(d) ?? [];
    linhas.push(`| ${esc(d)} | ${esc(lista.map((p) => `${p.funcao}: \`${p.familiaId}\` (${p.ligacoes})`).join('; '))} |`);
  }
  linhas.push('');

  linhas.push('## O QUE FALTA (priorizado por família)');
  linhas.push('');
  linhas.push('Cada item traz o custo: **ligar existente (barato)** quando a peça/família já existe na biblioteca e basta ligar em regras/tipo/UI/testes; **criar peça/família (caro)** quando falta família, peça, símbolo ou regra nova.');
  linhas.push('');
  for (const fam of familias) {
    const regs = registros.filter((r) => r.familiaId === fam.id);
    const tipo = tipoDaFamiliaDeTubo(fam.id);
    linhas.push(`### \`${fam.id}\` — ${fam.nome}${tipo ? ` (tipo \`${tipo.id}\`)` : ' (sem tipo próprio)'}`);
    linhas.push('');
    analisarFalta(fam, regs, inventario).forEach((item, i) => {
      linhas.push(`${i + 1}. **${item.tema}** — ${item.texto} — _${item.custo}_`);
    });
    linhas.push('');
  }

  return `${linhas.join('\n')}\n`;
}

// ───────────────────────── execução do teste ─────────────────────────

let familias: Familia[] = [];
let registros: Resultado[] = [];
let inventario = new Map<string, PecaInventario[]>();
let documento = '';

const CAMINHO_DOC = resolve(dirname(fileURLToPath(import.meta.url)), '../../../docs/mep/MAPEAMENTO-TUBOS-031.md');

beforeAll(() => {
  familias = listarFamiliasDeTubo();
  inventario = inventarioDePecas();
  registros = [];
  for (const f of familias) for (const c of CENARIOS) registros.push(executar(f, c.id));
  documento = gerarDocumento(familias, registros, inventario);
  mkdirSync(dirname(CAMINHO_DOC), { recursive: true });
  writeFileSync(CAMINHO_DOC, documento, 'utf8');
}, 180000);

beforeEach(() => {
  opcoesTubo.dn = 50;
  opcoesTubo.z = 0;
  opcoesTubo.declividade = 0;
  opcoesTubo.modoCota = 'subir_primeiro';
});

describe('mapeamento dos tipos de tubulação na ferramenta Tubo (ficha 031)', () => {
  it('varre a biblioteca por familiaDaBiblioteca e encontra as famílias de tubo, duto e calha', () => {
    expect(familias.length).toBeGreaterThanOrEqual(15);
    const ids = new Set(familias.map((f) => f.id));
    for (const id of ['fam_tubo_agua_fria', 'fam_pvc_soldavel_tubo_corte', 'fam_tubo_esgoto', 'fam_tubo_gas', 'fam_eletroduto_corrugado_amarelo', 'fam_eletrocalha_reta', 'fam_leito_cabos_reta', 'fam_duto_redondo']) {
      expect(ids.has(id), id).toBe(true);
    }
    expect(new Set(familias.map((f) => f.id)).size).toBe(familias.length);
  });

  it('registra todos os pares família × cenário com status válido e campos preenchidos', () => {
    const statusValidos = new Set<Status>(['OK', 'só tubo inclinado', 'bloqueado', 'sem peça', 'não suportado']);
    expect(registros).toHaveLength(familias.length * CENARIOS.length);
    for (const r of registros) {
      expect(statusValidos.has(r.status), `${r.familiaId} ${r.cenarioId} ${r.status}`).toBe(true);
      expect(r.componentes).toBeGreaterThanOrEqual(r.tubos);
      expect(r.quantTubos).toBeGreaterThanOrEqual(0);
      expect(r.quantConexoes).toBeGreaterThanOrEqual(0);
      expect(typeof r.simboloPlanta).toBe('string');
      expect(r.simboloPlanta.length).toBeGreaterThan(0);
    }
  });

  it('mantém as referências literais dos casos que motivaram a ficha (novo estado após a ficha 031)', () => {
    const rec = (id: string, c: CenarioId): Resultado => registros.find((r) => r.familiaId === id && r.cenarioId === c)!;
    expect(rec('fam_pvc_soldavel_tubo_corte', 'S2').status).toBe('OK');
    expect(rec('fam_pvc_soldavel_tubo_corte', 'S2').pecas.curva90).toBe(1);
    expect(rec('fam_pvc_soldavel_tubo_corte', 'S2').tubos).toBe(2);
    expect(rec('fam_tubo_agua_fria', 'S2').status).toBe('OK');
    expect(rec('fam_tubo_agua_fria', 'S2').pecas.curva90).toBe(1);
    expect(rec('fam_pvc_soldavel_tubo', 'S2').status).toBe('OK');
    expect(rec('fam_pvc_soldavel_tubo', 'S2').pecas.curva90).toBe(1);
    expect(rec('fam_tubo_esgoto', 'S2').status).toBe('OK');
    expect(rec('fam_tubo_esgoto', 'S2').pecas.curva90).toBe(1);
    expect(rec('fam_eletrica_tubo_corte', 'S7').status).toBe('OK');
    expect(rec('fam_eletrica_tubo_corte', 'S7').pecas.reducao).toBe(1);
    expect(rec('fam_pvc_esgoto_tubo_corte', 'S7').status).toBe('OK');
    expect(rec('fam_pvc_esgoto_tubo_corte', 'S7').pecas.reducao).toBe(1);
    for (const id of ['fam_eletroduto_corrugado_amarelo', 'fam_eletroduto_corrugado_reforcado', 'fam_eletrocalha_perfurada_reta', 'fam_eletrocalha_reta', 'fam_leito_cabos_reta']) {
      expect(rec(id, 'S2').status, `${id} S2`).toBe('OK');
      expect(rec(id, 'S2').pecas.curva90, `${id} S2`).toBe(1);
      expect(rec(id, 'S5').status, `${id} S5`).toBe('OK');
      expect(rec(id, 'S5').pecas.curva90, `${id} S5`).toBe(1);
      expect(rec(id, 'S5').pecas.curva45, `${id} S5`).toBe(1);
      expect(rec(id, 'S9').status, `${id} S9`).toBe('OK');
      expect(rec(id, 'S9').pecas.curva90, `${id} S9`).toBe(1);
    }
    expect(rec('fam_eletrocalha_perfurada_reta', 'S6').status).toBe('OK');
    expect(rec('fam_eletrocalha_perfurada_reta', 'S6').pecas.te).toBe(1);
    expect(rec('fam_eletrocalha_reta', 'S6').status).toBe('OK');
    expect(rec('fam_leito_cabos_reta', 'S6').status).toBe('OK');
    expect(rec('fam_leito_cabos_reta', 'S6').pecas.te).toBe(1);
  });

  it('regressão: pvc_soldavel de 25 mm continua traçando como antes (curva, tê, redução e quantitativo hidráulico)', () => {
    const rec = (id: string, c: CenarioId): Resultado => registros.find((r) => r.familiaId === id && r.cenarioId === c)!;
    expect(rec('fam_pvc_soldavel_tubo_corte', 'S2').status).toBe('OK');
    expect(rec('fam_pvc_soldavel_tubo_corte', 'S2').pecas).toEqual({ curva90: 1 });
    expect(rec('fam_pvc_soldavel_tubo_corte', 'S2').tubos).toBe(2);
    expect(rec('fam_pvc_soldavel_tubo_corte', 'S2').quantHidraulico).toBe(true);
    expect(rec('fam_pvc_soldavel_tubo_corte', 'S5').status).toBe('OK');
    expect(rec('fam_pvc_soldavel_tubo_corte', 'S5').pecas).toEqual({ curva90: 1, curva45: 1 });
    expect(rec('fam_pvc_soldavel_tubo_corte', 'S6').status).toBe('OK');
    expect(rec('fam_pvc_soldavel_tubo_corte', 'S6').pecas).toEqual({ te: 1 });
    expect(rec('fam_pvc_soldavel_tubo_corte', 'S7').status).toBe('OK');
    expect(rec('fam_pvc_soldavel_tubo_corte', 'S7').pecas).toEqual({ reducao: 1 });
    expect(rec('fam_pvc_soldavel_tubo_corte', 'S7').quantTubos).toBe(2);
    expect(rec('fam_pvc_soldavel_tubo_corte', 'S7').quantConexoes).toBe(1);
  });

  it('meta: nenhuma família com peças na biblioteca fica em "sem peça"', () => {
    const semPeca = registros.filter((r) => r.status === 'sem peça');
    expect(semPeca.map((r) => `${r.familiaId}.${r.cenarioId}`)).toEqual([]);
  });

  it('meta: nenhum par família × cenário fica bloqueado por comprimento máximo (0 bloqueados)', () => {
    const bloqueados = registros.filter((r) => r.status === 'bloqueado' || r.bloqueios.some((m) => /comprimento máximo/i.test(m)));
    expect(bloqueados.map((r) => `${r.familiaId}.${r.cenarioId}`)).toEqual([]);
    expect(familias.some((f) => f.id === 'fam_eletroduto_entrada_pontalete')).toBe(false);
    expect(documento).toContain('fam_eletroduto_entrada_pontalete');
    expect(documento).toContain('NÃO é um tubo contínuo');
  });

  it('gera o documento com a matriz completa em docs/mep e a lista do que ainda não suporta no topo', () => {
    expect(documento).toContain('# Mapeamento dos tubos e dutos');
    expect(documento).toContain('## O que ainda não suporta (com motivo)');
    expect(documento).toContain('## Matriz família × cenário');
    expect(documento).toContain('## O QUE FALTA');
    for (const c of CENARIOS) expect(documento).toContain(`| ${c.id} |`);
    expect(documento).toContain('`fam_tubo_agua_fria`');
    expect(documento.indexOf('## O que ainda não suporta')).toBeLessThan(documento.indexOf('## Matriz família × cenário'));
  });
});
