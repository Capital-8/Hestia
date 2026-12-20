import { describe, expect, it } from 'vitest';
import { tentar, type Env } from '../expressao.ts';
import type { Familia, Peca, Valor } from '../tipos.ts';
import type { Caminho, Corpo, Perfil } from '../tiposCorpo.ts';
import { BIBLIOTECA_BASE, BIBLIOTECA_MEP } from './index.ts';

/*
 * Portão permanente das ligações elétricas e preventivas (ficha elet-ligacoes-auditoria).
 *
 * Toda família elétrica, de dados/iluminação/comando, eletrodutos/calhas e preventivo precisa entregar pontos de entrada
 * e de saída nos lugares físicos reais (bornes, furos, knockouts, extremidades). A auditoria roda UMA VEZ por módulo:
 * as famílias são carregadas da biblioteca e analisadas em `ANALISE`, sem tocar no desenho nem na seleção do editor.
 *
 * Regras conferidas para cada família (exceto as isenções explícitas de `EXENTAS_DE_LIGACAO`):
 * - pelo menos uma ligação de entrada (ou ambos) e uma de saída (ou ambos), salvo papéis terminais (lâmpada, chuveiro
 *   automático, placa iluminada e chuveiro elétrico, que só recebem alimentação);
 * - ids estáveis, únicos e no formato minúsculo com `_`;
 * - domínio coerente com o papel da família (eletroduto, eletrocalha, eletricidade, incêndio, gás ou misto água+elétrica);
 *   luminária precisa de alimentação elétrica e detecção/alarme precisa de laço/sinal no domínio incêndio;
 * - fluxo coerente com o nome/id e, nos aparelhos de proteção/comando de trilho, entrada em cima e saída embaixo;
 * - cada ligação dentro ou na superfície da caixa envolvente da geometria resolvida (tolerância de 2 mm), com a
 *   direção apontando para fora da face;
 * - nenhuma ligação coincidente duplicada (mesma posição e mesmo sentido).
 *
 * `LACUNAS_CONHECIDAS` guarda só o que já falha HOJE (nome da família + o que falta): o teste não falha por elas, mas
 * falha se uma família nova (fora de EXENTAS e LACUNAS) não cumprir e falha se uma família listada em
 * LACUNAS_CONHECIDAS já cumprir (a lista só pode diminuir).
 */

/** Isenção explícita: família sem ligação elétrica, com o motivo visível. */
const EXENTAS_DE_LIGACAO: Readonly<Record<string, string>> = {
  fam_inc_extintor_pqs: 'Extintor portátil de piso: sem ligação elétrica nem de rede; equipamento de combate manual.',
  fam_inc_extintor_co2: 'Extintor portátil de piso: sem ligação elétrica nem de rede; equipamento de combate manual.',
  fam_inc_extintor_agua: 'Extintor portátil de piso: sem ligação elétrica nem de rede; equipamento de combate manual.',
  fam_inc_suporte_extintor: 'Suporte passivo de parede ou piso: sem ligação elétrica ou de rede; só sustenta o extintor.',
  fam_inc_ventilacao_permanente: 'Abertura de ventilação permanente em parede: sem ligação elétrica; elemento passivo.',
  fam_inc_voce_aqui: 'Painel passivo do plano de emergência: sem ligação elétrica nem de rede; só sinaliza no papel/parede.',
  fam_inc_ponto_encontro: 'Marco passivo externo de ponto de encontro: sem ligação elétrica nem de rede.',
  fam_inc_abrigo_gas: 'Abrigo de gás com rede própria (domínio gás): sem ligação elétrica; não é elemento elétrico/preventivo de alarme.',
};

/** Lacunas conhecidas de hoje: não falham ainda; a lista só diminui quando a ficha irmã corrigir. */
const LACUNAS_CONHECIDAS: Readonly<Record<string, string>> = {
  fam_chuveiro_eletrico: 'forca e eletroduto em z = 2000 mm, fora da caixa envolvente do corpo (2080..2164 mm).',
  fam_disjuntor_entrada: 'ligações coincidentes duplicadas nos bornes/cabos: cabo_entrada × eletroduto_topo e cabo_saida × eletroduto_base.',
  fam_haste_aterramento: 'ligações coincidentes duplicadas no conector do topo: cabo × eletroduto.',
  fam_inc_placa_alarme: 'sem ligações: falta alimentação na variante iluminada (a fotoluminescente é passiva).',
  fam_inc_placa_extintor: 'sem ligações: falta alimentação na variante iluminada (a fotoluminescente é passiva).',
  fam_inc_placa_hidrante: 'sem ligações: falta alimentação na variante iluminada (a fotoluminescente é passiva).',
  fam_inc_placa_saida: 'sem ligações: falta alimentação na variante iluminada (a fotoluminescente é passiva).',
  fam_inc_placa_seta: 'sem ligações: falta alimentação na variante iluminada (a fotoluminescente é passiva).',
  fam_inc_detector_fumaca: 'falta borne de laço/sinal no domínio incêndio (só tem alimentação e eletroduto).',
  fam_inc_detector_temperatura: 'falta borne de laço/sinal no domínio incêndio (só tem alimentação e eletroduto).',
  fam_inc_acionador_manual: 'falta borne de laço/sinal no domínio incêndio (só tem alimentação e eletroduto).',
  fam_inc_avisador_sonoro: 'falta borne de laço/sinal no domínio incêndio (só tem alimentação e eletroduto).',
  fam_inc_central_alarme: 'falta borne de laço/sinal no domínio incêndio (só tem alimentação e eletroduto).',
  fam_inc_bloco_emergencia: 'falta borne de laço/sinal no domínio incêndio (só tem alimentação e eletroduto).',
  fam_luminaria_linear: 'ligações coincidentes duplicadas: eletroduto_esq × forca (mesma posição e sentido).',
  fam_luminaria_teto: 'ligações coincidentes duplicadas: eletroduto × forca (mesma posição e sentido).',
  fam_luz_arandela: 'falta alimentação elétrica (domínio eletrica_forca): só tem entrada de eletroduto.',
  fam_luz_fita_led: 'falta alimentação elétrica (domínio eletrica_forca): só tem entrada de eletroduto.',
  fam_luz_lustre: 'falta alimentação elétrica (domínio eletrica_forca): só tem entrada de eletroduto.',
  fam_luz_painel_led: 'falta alimentação elétrica (domínio eletrica_forca): só tem entrada de eletroduto.',
  fam_luz_pendente: 'falta alimentação elétrica (domínio eletrica_forca): só tem entrada de eletroduto.',
  fam_luz_piso: 'falta alimentação elétrica (domínio eletrica_forca): só tem entrada de eletroduto.',
  fam_luz_plafon: 'falta alimentação elétrica (domínio eletrica_forca): só tem entrada de eletroduto.',
  fam_luz_spot_embutir: 'falta alimentação elétrica (domínio eletrica_forca): só tem entrada de eletroduto.',
  fam_quadro_distribuicao: 'sem ligação de saída/ambos: só tem uma entrada de eletroduto.',
};

/** Famílias que só recebem alimentação (carga terminal), sem saída física. */
const SO_ENTRADA = new Set([
  'fam_lampada',
  'fam_inc_sprinkler_pendente',
  'fam_chuveiro_eletrico',
  'fam_inc_placa_saida',
  'fam_inc_placa_extintor',
  'fam_inc_placa_hidrante',
  'fam_inc_placa_alarme',
  'fam_inc_placa_seta',
]);

/** Detecção e alarme: precisam de alimentação e de laço/sinal no domínio incêndio. */
const ALARME = new Set([
  'fam_inc_detector_fumaca',
  'fam_inc_detector_temperatura',
  'fam_inc_acionador_manual',
  'fam_inc_avisador_sonoro',
  'fam_inc_central_alarme',
  'fam_inc_bloco_emergencia',
]);

/** Aparelhos de proteção/comando de trilho: entrada em cima, saída embaixo. */
const PAPEL_TRILHO = /disjuntor|modulo|_dr($|_)|dps|contator|rele|seccionador|fusivel/;

const TOLERANCIA_MM = 2;
const TOLERANCIA_FACE_MM = 0.05;

type V3 = [number, number, number];
type P2 = [number, number];
type Caixa = { min: V3; max: V3 };
type QuadroMovel = { T: V3; N: V3; B: V3 };

interface LigacaoResolvida {
  id: string;
  fluxo: string;
  dominio: string;
  pos: V3;
  dir: V3;
}

interface ResultadoFamilia {
  id: string;
  problemas: string[];
}

/** Família elétrica, de dados/iluminação/comando, eletroduto/calha ou preventivo (inclui a rede de incêndio). */
function ehEletricaOuPreventiva(f: Familia): boolean {
  return (
    f.disciplina === 'eletrico' ||
    f.categoria === 'eletroduto' ||
    f.categoria === 'dispositivo_eletrico' ||
    f.categoria === 'luminaria' ||
    f.id.startsWith('fam_inc_') ||
    f.id.startsWith('fam_tubo_inc') ||
    f.id === 'fam_prumada_inc' ||
    f.id === 'fam_chuveiro_eletrico'
  );
}

/** Biblioteca deduplicada por id e filtrada uma vez; o teste nunca recalcula a biblioteca inteira. */
const FAMILIAS: readonly Familia[] = [...new Map([...BIBLIOTECA_BASE, ...BIBLIOTECA_MEP].map((f) => [f.id, f] as const)).values()]
  .filter(ehEletricaOuPreventiva)
  .sort((a, b) => a.id.localeCompare(b.id));

/** Ambiente do tipo: valores do tipo (ou padrão) e fórmulas avaliadas até estabilizar. */
function ambiente(f: Familia, tipoId: string | undefined): Record<string, Valor> {
  const tipo = f.tipos.find((t) => t.id === (tipoId ?? f.tipoPadrao)) ?? f.tipos.find((t) => t.id === f.tipoPadrao);
  const env: Record<string, Valor> = {};
  for (const p of f.parametros) env[p.id] = tipo?.valores[p.id] ?? p.padrao;
  for (let rodada = 0; rodada <= f.parametros.length + 2; rodada++) {
    let mudou = false;
    for (const p of f.parametros) {
      if (p.formula === undefined) continue;
      const r = tentar(p.formula, env);
      if (!r.ok) continue;
      if (env[p.id] !== r.valor) mudou = true;
      env[p.id] = r.valor;
    }
    if (!mudou) break;
  }
  return env;
}

function numero(expr: string, env: Env, onde: string): number {
  const r = tentar(expr, env);
  if (!r.ok) throw new Error(`${onde}: ${r.erro.message}`);
  if (typeof r.valor !== 'number' || !Number.isFinite(r.valor)) throw new Error(`${onde}: fórmula não numérica`);
  return r.valor;
}

function vetor3(expr: readonly string[], env: Env, onde: string): V3 {
  const lidos = expr.map((e, k) => numero(e, env, `${onde}[${k}]`));
  return [lidos[0] ?? NaN, lidos[1] ?? NaN, lidos[2] ?? NaN];
}

function verdadeiro(valor: number | string | boolean): boolean {
  return typeof valor === 'string' ? valor !== '' : Boolean(valor);
}

function quandoVerdadeiro(quando: string | undefined, env: Env, onde: string): boolean {
  if (quando === undefined) return true;
  const r = tentar(quando, env);
  if (!r.ok) throw new Error(`${onde}: ${r.erro.message}`);
  return verdadeiro(r.valor);
}

// ───────────────────────── perfis, rotação e caixa envolvente ─────────────────────────

function pontosDoPerfil(perfil: Perfil, env: Env, onde: string): P2[] {
  const d = (e: string): number => numero(e, env, onde);
  switch (perfil.tipo) {
    case 'circulo': {
      const r = d(perfil.diametro) / 2;
      return Array.from({ length: 16 }, (_, k): P2 => {
        const a = (k * Math.PI) / 8;
        return [r * Math.cos(a), r * Math.sin(a)];
      });
    }
    case 'anel': {
      const r = d(perfil.diametroExterno) / 2;
      return Array.from({ length: 16 }, (_, k): P2 => {
        const a = (k * Math.PI) / 8;
        return [r * Math.cos(a), r * Math.sin(a)];
      });
    }
    case 'retangulo':
    case 'retanguloOco': {
      const w = d(perfil.largura) / 2;
      const h = d(perfil.altura) / 2;
      return [[-w, -h], [w, -h], [w, h], [-w, h]];
    }
    case 'poligono':
      return perfil.pontos.map(([u, v], k): P2 => [numero(u, env, `${onde}.u${k}`), numero(v, env, `${onde}.v${k}`)]);
    case 'perfilI':
    case 'perfilU':
    case 'perfilT': {
      const w = d(perfil.largura) / 2;
      const h = d(perfil.altura) / 2;
      return [[-w, -h], [w, -h], [w, h], [-w, h]];
    }
    case 'perfilL': {
      const a = d(perfil.abaA) / 2;
      const b = d(perfil.abaB) / 2;
      return [[-b, -a], [b, -a], [b, a], [-b, a]];
    }
  }
}

function matrizRotacao(graus: readonly [number, number, number]): number[] {
  const [rx, ry, rz] = graus.map((g) => (g * Math.PI) / 180) as [number, number, number];
  const [cx, sx] = [Math.cos(rx), Math.sin(rx)];
  const [cy, sy] = [Math.cos(ry), Math.sin(ry)];
  const [cz, sz] = [Math.cos(rz), Math.sin(rz)];
  const Rx = [1, 0, 0, 0, cx, -sx, 0, sx, cx];
  const Ry = [cy, 0, sy, 0, 1, 0, -sy, 0, cy];
  const Rz = [cz, -sz, 0, sz, cz, 0, 0, 0, 1];
  const mul = (a: number[], b: number[]): number[] =>
    Array.from({ length: 9 }, (_, k) => {
      const i = Math.floor(k / 3);
      const j = k % 3;
      return (a[i * 3] ?? 0) * (b[j] ?? 0) + (a[i * 3 + 1] ?? 0) * (b[3 + j] ?? 0) + (a[i * 3 + 2] ?? 0) * (b[6 + j] ?? 0);
    });
  return mul(Rz, mul(Ry, Rx));
}

function aplicarRotacao(R: readonly number[], p: V3): V3 {
  return [
    (R[0] ?? 0) * p[0] + (R[1] ?? 0) * p[1] + (R[2] ?? 0) * p[2],
    (R[3] ?? 0) * p[0] + (R[4] ?? 0) * p[1] + (R[5] ?? 0) * p[2],
    (R[6] ?? 0) * p[0] + (R[7] ?? 0) * p[1] + (R[8] ?? 0) * p[2],
  ];
}

function caixaVazia(): Caixa {
  return { min: [Infinity, Infinity, Infinity], max: [-Infinity, -Infinity, -Infinity] };
}

function incluirPonto(caixa: Caixa, p: V3): void {
  for (let k = 0; k < 3; k++) {
    const v = p[k] ?? 0;
    caixa.min[k] = Math.min(caixa.min[k] ?? 0, v);
    caixa.max[k] = Math.max(caixa.max[k] ?? 0, v);
  }
}

function caixaDaPeca(p: Peca, env: Env, caixa: Caixa): void {
  const o = vetor3(p.origem, env, `${p.id}.origem`);
  const a = numero(p.tamanho[0], env, `${p.id}.tamanho[0]`);
  const b = numero(p.tamanho[1], env, `${p.id}.tamanho[1]`);
  const e = numero(p.espessura, env, `${p.id}.espessura`);
  const ext: V3 = p.eixo === 'x' ? [e, a, b] : p.eixo === 'y' ? [a, e, b] : [a, b, e];
  incluirPonto(caixa, o);
  incluirPonto(caixa, [o[0] + ext[0], o[1] + ext[1], o[2] + ext[2]]);
}

interface CaminhoAmostrado {
  pontos: V3[];
  dirs: V3[];
  quadros: QuadroMovel[];
}

function sub(a: V3, b: V3): V3 {
  return [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
}
function soma(a: V3, b: V3): V3 {
  return [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
}
function escala(a: V3, k: number): V3 {
  return [a[0] * k, a[1] * k, a[2] * k];
}
function produtoEscalar(a: V3, b: V3): number {
  return a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
}
function produtoVetorial(a: V3, b: V3): V3 {
  return [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
}
function norma(a: V3): number {
  return Math.hypot(a[0], a[1], a[2]);
}
function unitario(a: V3, padrao: V3 = [0, 0, 1]): V3 {
  const n = norma(a);
  return n < 1e-12 ? padrao : [a[0] / n, a[1] / n, a[2] / n];
}
function girar(v: V3, eixo: V3, angulo: number): V3 {
  const c = Math.cos(angulo);
  const s = Math.sin(angulo);
  const kv = produtoVetorial(eixo, v);
  const kd = produtoEscalar(eixo, v) * (1 - c);
  return [
    v[0] * c + kv[0] * s + eixo[0] * kd,
    v[1] * c + kv[1] * s + eixo[1] * kd,
    v[2] * c + kv[2] * s + eixo[2] * kd,
  ];
}
function transportar(n: V3, de: V3, para: V3): V3 {
  const eixo = produtoVetorial(de, para);
  const sen = norma(eixo);
  const cos = produtoEscalar(de, para);
  if (sen < 1e-9) {
    if (cos > 0) return n;
    return girar(n, unitario(produtoVetorial(de, n), n), Math.PI);
  }
  return girar(n, [eixo[0] / sen, eixo[1] / sen, eixo[2] / sen], Math.atan2(sen, cos));
}

/** Caminho com cantos arredondados (arcos tangentes) e quadros móveis, como na geometria resolvida. */
function amostrarCaminho(caminho: Caminho, env: Env, onde: string): CaminhoAmostrado {
  const brutos = caminho.pontos.map((p, k) => vetor3(p, env, `${onde}.pontos[${k}]`));
  const raios = (caminho.raios ?? []).map((e, k) => numero(e, env, `${onde}.raios[${k}]`));
  const segs = caminho.segmentosPorCurva === undefined ? 12 : Math.max(2, Math.round(numero(caminho.segmentosPorCurva, env, `${onde}.segmentos`)));
  if (brutos.length < 2) throw new Error(`${onde}: caminho precisa de ao menos 2 pontos`);
  const direcoes: V3[] = [];
  for (let i = 0; i + 1 < brutos.length; i++) {
    const d = sub(brutos[i + 1]!, brutos[i]!);
    const c = norma(d);
    if (c < 1e-9) throw new Error(`${onde}: segmento ${i + 1} tem comprimento zero`);
    direcoes.push(escala(d, 1 / c));
  }
  const curvas = Array.from({ length: brutos.length - 2 }, (_, k) => {
    const i = k + 1;
    const d1 = direcoes[i - 1]!;
    const d2 = direcoes[i]!;
    const r = raios[i - 1] ?? 0;
    const phi = Math.acos(Math.max(-1, Math.min(1, produtoEscalar(d1, d2))));
    const ativo = r > 0 && phi >= 1e-6;
    return { t: ativo ? r * Math.tan(phi / 2) : 0, raio: ativo ? r : 0, phi, d1, d2 };
  });
  const pontos: V3[] = [];
  for (let i = 0; i < brutos.length; i++) {
    const p = brutos[i]!;
    const c = curvas[i - 1];
    if (!c || c.raio === 0) {
      pontos.push(p);
      continue;
    }
    const a = sub(p, escala(c.d1, c.t));
    const perp = sub(c.d2, escala(c.d1, produtoEscalar(c.d2, c.d1)));
    const nrm = unitario(perp);
    const centro = soma(a, escala(nrm, c.raio));
    for (let s = 0; s <= segs; s++) {
      const theta = (c.phi * s) / segs;
      pontos.push(soma(centro, soma(escala(nrm, -c.raio * Math.cos(theta)), escala(c.d1, c.raio * Math.sin(theta)))));
    }
  }
  const dirsBrutas: Array<V3 | null> = [];
  for (let i = 0; i + 1 < pontos.length; i++) {
    const d = sub(pontos[i + 1]!, pontos[i]!);
    dirsBrutas.push(norma(d) < 1e-7 ? null : unitario(d));
  }
  let anterior: V3 = dirsBrutas.find((d): d is V3 => d !== null) ?? [0, 0, 1];
  const dirs = dirsBrutas.map((d) => {
    anterior = d ?? anterior;
    return anterior;
  });
  const primeira = dirs[0];
  if (!primeira) return { pontos, dirs, quadros: [] };
  const paraleloZ = norma(produtoVetorial(primeira, [0, 0, 1])) < 1e-12;
  let normal: V3 = paraleloZ ? [1, 0, 0] : unitario(produtoVetorial([0, 0, 1], primeira));
  const quadros: QuadroMovel[] = [];
  const empurrar = (T: V3, N: V3): void => {
    quadros.push({ T, N, B: produtoVetorial(T, N) });
  };
  empurrar(primeira, normal);
  for (let i = 1; i < pontos.length - 1; i++) {
    const d1 = dirs[i - 1]!;
    const d2 = dirs[i]!;
    const bissetor = unitario(soma(d1, d2), d2);
    const naJunta = transportar(normal, d1, bissetor);
    empurrar(bissetor, naJunta);
    normal = transportar(naJunta, bissetor, d2);
  }
  empurrar(dirs[dirs.length - 1]!, normal);
  return { pontos, dirs, quadros };
}

function caixaDoCorpo(c: Corpo, env: Env, caixa: Caixa): void {
  const origem = vetor3(c.quadro.origem, env, `${c.id}.origem`);
  const graus = vetor3(c.quadro.rotacao ?? ['0', '0', '0'], env, `${c.id}.rotacao`);
  const R = matrizRotacao(graus);
  const transformar = (p: V3): V3 => {
    const r = aplicarRotacao(R, p);
    return [origem[0] + r[0], origem[1] + r[1], origem[2] + r[2]];
  };
  const forma = c.forma;
  switch (forma.tipo) {
    case 'extrusao': {
      const pontos = pontosDoPerfil(forma.perfil, env, `${c.id}.perfil`);
      const L = numero(forma.comprimento, env, `${c.id}.comprimento`);
      for (const [u, v] of pontos) {
        incluirPonto(caixa, transformar([u, v, 0]));
        incluirPonto(caixa, transformar([u, v, L]));
      }
      break;
    }
    case 'transicao': {
      const pa = pontosDoPerfil(forma.perfilA, env, `${c.id}.perfilA`);
      const pb = pontosDoPerfil(forma.perfilB, env, `${c.id}.perfilB`);
      const L = numero(forma.comprimento, env, `${c.id}.comprimento`);
      const desvio: P2 = forma.desvio === undefined
        ? [0, 0]
        : [numero(forma.desvio[0], env, `${c.id}.desvio[0]`), numero(forma.desvio[1], env, `${c.id}.desvio[1]`)];
      for (const [u, v] of pa) incluirPonto(caixa, transformar([u, v, 0]));
      for (const [u, v] of pb) incluirPonto(caixa, transformar([u + desvio[0], v + desvio[1], L]));
      break;
    }
    case 'revolucao': {
      const pontos = pontosDoPerfil(forma.perfil, env, `${c.id}.perfil`);
      const centrado = forma.perfil.tipo !== 'poligono';
      const minU = Math.min(...pontos.map((p) => p[0]));
      const afastamento = forma.afastamento === undefined ? 0 : numero(forma.afastamento, env, `${c.id}.afastamento`);
      const angulo = (numero(forma.angulo, env, `${c.id}.angulo`) * Math.PI) / 180;
      const passos = Math.max(8, Math.min(32, Math.round(numero(forma.segmentos ?? '32', env, `${c.id}.segmentos`))));
      for (const [u0, v] of pontos) {
        const u = centrado ? u0 - minU + afastamento : u0 + afastamento;
        const total = angulo >= 2 * Math.PI - 1e-6 ? passos : passos + 1;
        for (let k = 0; k < total; k++) {
          const a = angulo >= 2 * Math.PI - 1e-6 ? (2 * Math.PI * k) / passos : (angulo * k) / passos;
          incluirPonto(caixa, transformar([u * Math.cos(a), u * Math.sin(a), v]));
        }
      }
      break;
    }
    case 'varredura':
    case 'varreduraMesclada': {
      const perfil = forma.tipo === 'varredura' ? forma.perfil : forma.perfilA;
      const pontosPerfil = pontosDoPerfil(perfil, env, `${c.id}.perfil`);
      const amostrado = amostrarCaminho(forma.caminho, env, `${c.id}.caminho`);
      for (let k = 0; k < amostrado.pontos.length; k++) {
        const q = amostrado.quadros[k];
        if (!q) continue;
        let fator = 1;
        let eixoJunta: V3 = [0, 0, 0];
        if (k > 0 && k < amostrado.pontos.length - 1) {
          const d1 = amostrado.dirs[k - 1];
          const d2 = amostrado.dirs[k];
          if (d1 && d2) {
            const diff = sub(d2, d1);
            const nDiff = norma(diff);
            if (nDiff >= 1e-9) {
              const cosMeio = norma(soma(d1, d2)) / 2;
              fator = 1 / Math.max(cosMeio, 1e-3);
              eixoJunta = escala(diff, 1 / nDiff);
            }
          }
        }
        for (const [u, v] of pontosPerfil) {
          let w: V3 = [
            q.N[0] * u + q.B[0] * v,
            q.N[1] * u + q.B[1] * v,
            q.N[2] * u + q.B[2] * v,
          ];
          if (fator !== 1) {
            const proj = produtoEscalar(w, eixoJunta) * (fator - 1);
            w = [w[0] + eixoJunta[0] * proj, w[1] + eixoJunta[1] * proj, w[2] + eixoJunta[2] * proj];
          }
          const p = amostrado.pontos[k]!;
          incluirPonto(caixa, transformar([p[0] + w[0], p[1] + w[1], p[2] + w[2]]));
        }
      }
      break;
    }
    case 'malha':
    case 'malhaEditavel':
      throw new Error(`${c.id}: forma de malha não suportada na auditoria`);
  }
}

/** Caixa envolvente da geometria resolvida (peças + corpos sólidos, com repetições e condições do tipo). */
function caixaDaFamilia(f: Familia, env: Env): Caixa | null {
  const caixa = caixaVazia();
  for (const p of f.pecas) {
    if (p.vazio) continue;
    const n = p.repetir === undefined ? 1 : Math.max(0, Math.floor(numero(p.repetir, env, `${f.id}/${p.id}.repetir`)));
    for (let i = 1; i <= n; i++) {
      const e = n > 1 ? { ...env, i, n } : env;
      if (!quandoVerdadeiro(p.quando, e, `${f.id}/${p.id}.quando`)) continue;
      caixaDaPeca(p, e, caixa);
    }
  }
  for (const c of f.corpos ?? []) {
    if (c.vazio) continue;
    const n = c.repetir === undefined ? 1 : Math.max(0, Math.floor(numero(c.repetir, env, `${f.id}/${c.id}.repetir`)));
    for (let i = 1; i <= n; i++) {
      const e = c.repetir !== undefined ? { ...env, i, n } : env;
      if (!quandoVerdadeiro(c.quando, e, `${f.id}/${c.id}.quando`)) continue;
      caixaDoCorpo(c, e, caixa);
    }
  }
  return caixa.min[0] === Infinity ? null : caixa;
}

function ligacoesResolvidas(f: Familia, env: Env): LigacaoResolvida[] {
  const saida: LigacaoResolvida[] = [];
  for (const l of f.ligacoes ?? []) {
    if (!quandoVerdadeiro(l.quando, env, `${f.id}/${l.id}.quando`)) continue;
    const pos = vetor3(l.posicao, env, `${f.id}/${l.id}.posicao`);
    const bruta = vetor3(l.direcao, env, `${f.id}/${l.id}.direcao`);
    const n = norma(bruta);
    if (!(n > 0)) throw new Error(`${f.id}/${l.id}: direção nula`);
    saida.push({
      id: l.id,
      fluxo: l.fluxo,
      dominio: l.dominio,
      pos,
      dir: [bruta[0] / n, bruta[1] / n, bruta[2] / n],
    });
  }
  return saida;
}

function dominiosPermitidos(f: Familia): ReadonlySet<string> {
  if (f.id === 'fam_chuveiro_eletrico') return new Set(['agua_fria', 'eletrica_forca', 'eletroduto']);
  if (f.id === 'fam_eletroduto_entrada_ponteira') return new Set(['eletroduto', 'eletrica_forca']);
  if (f.categoria === 'eletroduto') {
    return new Set(/calha|leito/.test(f.id) || f.id.startsWith('fam_eletrocalha') ? ['eletrocalha'] : ['eletroduto']);
  }
  if (f.id === 'fam_inc_abrigo_gas') return new Set(['gas']);
  if (
    /^fam_inc_(hidrante|sprinkler)/.test(f.id) ||
    f.id === 'fam_tubo_inc' ||
    f.id === 'fam_prumada_inc' ||
    /^fam_inc_(joelho|te$|luva$|reducao$|uniao$|registro_gaveta$)/.test(f.id)
  ) {
    return new Set(['incendio']);
  }
  return new Set(['eletrica_forca', 'eletrica_dados', 'eletroduto', 'eletrocalha', 'incendio']);
}

function analisarFamilia(f: Familia): ResultadoFamilia {
  if (EXENTAS_DE_LIGACAO[f.id] !== undefined) return { id: f.id, problemas: [] };
  const problemas = new Set<string>();
  const ids = (f.ligacoes ?? []).map((l) => l.id);
  if (new Set(ids).size !== ids.length) problemas.add('id de ligação duplicado');
  for (const id of ids) {
    if (!/^[a-z0-9_]+$/.test(id)) problemas.add(`id de ligação instável: “${id}”`);
  }
  const permitidos = dominiosPermitidos(f);
  for (const l of f.ligacoes ?? []) {
    if (!permitidos.has(l.dominio)) problemas.add(`${l.id}: domínio incoerente “${l.dominio}”`);
    const texto = `${l.id} ${l.nome}`.toLowerCase();
    const falaSaida = /sa[ií]da|passagem/.test(texto) && !/entrada/.test(texto);
    const falaEntrada = /entrada/.test(texto) && !/sa[ií]da/.test(texto);
    if (falaSaida && l.fluxo === 'entrada') problemas.add(`${l.id}: fluxo de entrada em ligação de saída`);
    if (falaEntrada && l.fluxo === 'saida') problemas.add(`${l.id}: fluxo de saída em ligação de entrada`);
  }
  if (f.categoria === 'luminaria' && !(f.ligacoes ?? []).some((l) => l.dominio === 'eletrica_forca')) {
    problemas.add('falta alimentação elétrica (domínio eletrica_forca)');
  }
  if (ALARME.has(f.id) && !(f.ligacoes ?? []).some((l) => l.dominio === 'incendio')) {
    problemas.add('falta laço/sinal (domínio incendio)');
  }

  const tipos = f.tipos.length > 0 ? f.tipos.map((t) => t.id) : [undefined];
  const resolvidasPorId = new Map<string, LigacaoResolvida>();
  for (const tipoId of tipos) {
    let env: Record<string, Valor>;
    let caixa: Caixa | null;
    let ligs: LigacaoResolvida[];
    try {
      env = ambiente(f, tipoId);
      caixa = caixaDaFamilia(f, env);
      ligs = ligacoesResolvidas(f, env);
    } catch (erro) {
      problemas.add(`fórmula inválida: ${erro instanceof Error ? erro.message : String(erro)}`);
      continue;
    }
    for (const l of ligs) if (!resolvidasPorId.has(l.id)) resolvidasPorId.set(l.id, l);
    if (caixa === null) {
      problemas.add('sem geometria resolvida');
      continue;
    }
    for (const l of ligs) {
      const fora: string[] = [];
      for (let k = 0; k < 3; k++) {
        const posK = l.pos[k] ?? 0;
        if (posK < (caixa.min[k] ?? 0) - TOLERANCIA_MM || posK > (caixa.max[k] ?? 0) + TOLERANCIA_MM) fora.push('xyz'[k] ?? '?');
      }
      if (fora.length > 0) {
        problemas.add(`${l.id}: fora da caixa envolvente (eixo ${fora.join('/')})`);
        continue;
      }
      const faces: Array<{ eixo: number; sinal: 1 | -1 }> = [];
      for (let k = 0; k < 3; k++) {
        const posK = l.pos[k] ?? 0;
        if (Math.abs(posK - (caixa.min[k] ?? 0)) <= TOLERANCIA_FACE_MM) faces.push({ eixo: k, sinal: -1 });
        if (Math.abs(posK - (caixa.max[k] ?? 0)) <= TOLERANCIA_FACE_MM) faces.push({ eixo: k, sinal: 1 });
      }
      if (faces.length > 0) {
        if (!faces.some((face) => (l.dir[face.eixo] ?? 0) * face.sinal > 0.01)) {
          problemas.add(`${l.id}: direção não aponta para fora da face`);
        }
      } else {
        const centro: V3 = [
          (caixa.min[0] + caixa.max[0]) / 2,
          (caixa.min[1] + caixa.max[1]) / 2,
          (caixa.min[2] + caixa.max[2]) / 2,
        ];
        const afastar = produtoEscalar(l.dir, sub(l.pos, centro));
        if (afastar <= 0) problemas.add(`${l.id}: direção não aponta para fora`);
      }
      for (const outra of ligs) {
        if (outra.id <= l.id) continue;
        const dpos = Math.hypot(outra.pos[0] - l.pos[0], outra.pos[1] - l.pos[1], outra.pos[2] - l.pos[2]);
        const alinhamento = produtoEscalar(l.dir, outra.dir);
        if (dpos < 0.5 && alinhamento > 0.999) {
          const par = [l.id, outra.id].sort().join(' × ');
          problemas.add(`ligações coincidentes duplicadas: ${par}`);
        }
      }
    }
    if (PAPEL_TRILHO.test(f.id) && ligs.length > 0) {
      const zs = ligs.map((l) => l.pos[2]);
      const zMin = Math.min(...zs);
      const zMax = Math.max(...zs);
      if (zMax - zMin > 1e-6) {
        const meio = (zMin + zMax) / 2;
        const cima = ligs.filter((l) => l.pos[2] > meio);
        const baixo = ligs.filter((l) => l.pos[2] < meio);
        if (cima.length > 0 && !cima.some((l) => l.fluxo === 'entrada' || l.fluxo === 'ambos')) {
          problemas.add('proteção/comando sem entrada na parte de cima');
        }
        if (baixo.length > 0 && !baixo.some((l) => l.fluxo === 'saida' || l.fluxo === 'ambos')) {
          problemas.add('proteção/comando sem saída na parte de baixo');
        }
      }
    }
  }

  const todas = [...resolvidasPorId.values()];
  if (todas.length === 0) {
    problemas.add('sem ligações');
  } else {
    if (!todas.some((l) => l.fluxo === 'entrada' || l.fluxo === 'ambos')) problemas.add('sem ligação de entrada/ambos');
    if (!SO_ENTRADA.has(f.id) && !todas.some((l) => l.fluxo === 'saida' || l.fluxo === 'ambos')) {
      problemas.add('sem ligação de saída/ambos');
    }
  }
  return { id: f.id, problemas: [...problemas].sort() };
}

/** Auditoria calculada UMA VEZ por módulo (carrega a biblioteca e resolve cada família uma só vez). */
const ANALISE: readonly ResultadoFamilia[] = FAMILIAS.map(analisarFamilia);
const POR_ID = new Map(ANALISE.map((r) => [r.id, r] as const));

describe('auditoria das ligações elétricas e preventivas', () => {
  it('a lista cobre as famílias elétricas, de eletroduto/calha e preventivas da biblioteca', () => {
    expect(FAMILIAS.length).toBeGreaterThanOrEqual(150);
    const ids = new Set(FAMILIAS.map((f) => f.id));
    for (const obrigatoria of [
      'fam_tomada_2p_t',
      'fam_interruptor_simples',
      'fam_luminaria_plafon_redondo',
      'fam_quadro_distribuicao_eletrico',
      'fam_disjuntor_entrada',
      'fam_eletroduto_rigido',
      'fam_eletrocalha_reta',
      'fam_inc_detector_fumaca',
      'fam_inc_hidrante_abrigo',
      'fam_inc_sprinkler_pendente',
      'fam_inc_extintor_pqs',
    ]) {
      expect(ids.has(obrigatoria), obrigatoria).toBe(true);
    }
    expect(new Set(ids).size).toBe(FAMILIAS.length);
  });

  it('famílias fora de EXENTAS_DE_LIGACAO e LACUNAS_CONHECIDAS cumprem todas as regras (portão para famílias novas)', () => {
    const falhasNovas: string[] = [];
    for (const resultado of ANALISE) {
      if (EXENTAS_DE_LIGACAO[resultado.id] !== undefined) continue;
      if (LACUNAS_CONHECIDAS[resultado.id] !== undefined) continue;
      if (resultado.problemas.length > 0) falhasNovas.push(`${resultado.id}: ${resultado.problemas.join('; ')}`);
    }
    expect(falhasNovas).toEqual([]);
  });

  it('LACUNAS_CONHECIDAS imprime as lacunas de hoje e falha se alguma família listada já cumprir', () => {
    const linhas: string[] = [];
    const corrigidas: string[] = [];
    for (const [id, motivo] of Object.entries(LACUNAS_CONHECIDAS)) {
      const resultado = POR_ID.get(id);
      expect(resultado, `lacuna listada não está no escopo: ${id}`).toBeDefined();
      if (resultado === undefined) continue;
      if (resultado.problemas.length === 0) corrigidas.push(id);
      linhas.push(`- ${id}: ${motivo}${resultado.problemas.length > 0 ? ` [hoje: ${resultado.problemas.join('; ')}]` : ' [JÁ CUMPRE]'}`);
    }
    console.log(`LACUNAS_CONHECIDAS (${linhas.length}):\n${linhas.join('\n')}`);
    expect(corrigidas, `já cumprem; remova de LACUNAS_CONHECIDAS: ${corrigidas.join(', ')}`).toEqual([]);
  });

  it('EXENTAS_DE_LIGACAO têm motivo explícito de sem ligação elétrica, existem e não cruzam as lacunas', () => {
    for (const [id, motivo] of Object.entries(EXENTAS_DE_LIGACAO)) {
      expect(POR_ID.has(id), `isenção de família fora do escopo: ${id}`).toBe(true);
      expect(motivo.toLowerCase()).toContain('sem ligação elétrica');
      expect(motivo.length).toBeGreaterThan(30);
      expect(LACUNAS_CONHECIDAS[id], `família isenta e lacuna ao mesmo tempo: ${id}`).toBeUndefined();
    }
  });

  it('ids de ligação são estáveis, únicos e minúsculos com sublinhado em toda família auditada', () => {
    for (const f of FAMILIAS) {
      const ids = (f.ligacoes ?? []).map((l) => l.id);
      expect(new Set(ids).size, `${f.id}: id duplicado`).toBe(ids.length);
      for (const id of ids) expect(id, `${f.id}: id instável`).toMatch(/^[a-z0-9_]+$/);
    }
  });

  it('posição e direção de todas as ligações ficam na caixa envolvente; só as lacunas conhecidas falham', () => {
    const problemasGeometricos = ANALISE.filter((r) => !EXENTAS_DE_LIGACAO[r.id] && r.problemas.some((p) => /fora da caixa|direção|coincidentes/.test(p)));
    const naoLacunas = problemasGeometricos.filter((r) => LACUNAS_CONHECIDAS[r.id] === undefined).map((r) => r.id);
    expect(naoLacunas).toEqual([]);
    expect(problemasGeometricos.map((r) => r.id).sort()).toEqual([
      'fam_chuveiro_eletrico',
      'fam_disjuntor_entrada',
      'fam_haste_aterramento',
      'fam_luminaria_linear',
      'fam_luminaria_teto',
    ]);
  });

  it('domínio e fluxo são coerentes; entrada em cima e saída embaixo nos aparelhos de trilho', () => {
    const problemasDeFluxoOuDominio = ANALISE.filter(
      (r) => !EXENTAS_DE_LIGACAO[r.id] && r.problemas.some((p) => /domínio|fluxo|entrada na parte de cima|saída na parte de baixo|entrada\/ambos|saída\/ambos|laço\/sinal|alimentação elétrica|sem ligações/.test(p)),
    ).map((r) => r.id);
    expect(problemasDeFluxoOuDominio.sort()).toEqual(
      [
        'fam_inc_acionador_manual',
        'fam_inc_avisador_sonoro',
        'fam_inc_bloco_emergencia',
        'fam_inc_central_alarme',
        'fam_inc_detector_fumaca',
        'fam_inc_detector_temperatura',
        'fam_inc_placa_alarme',
        'fam_inc_placa_extintor',
        'fam_inc_placa_hidrante',
        'fam_inc_placa_saida',
        'fam_inc_placa_seta',
        'fam_luz_arandela',
        'fam_luz_fita_led',
        'fam_luz_lustre',
        'fam_luz_painel_led',
        'fam_luz_pendente',
        'fam_luz_piso',
        'fam_luz_plafon',
        'fam_luz_spot_embutir',
        'fam_quadro_distribuicao',
      ].sort(),
    );
  });
});
