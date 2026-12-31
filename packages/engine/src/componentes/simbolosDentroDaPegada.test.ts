import {
  BIBLIOTECA_BASE,
  BIBLIOTECA_MEP,
  GERADORES_CORTINA,
  GERADORES_MOVEIS,
  tentar,
  type Env,
  type Familia,
  type Valor,
} from '@hestia/model';
import { describe, expect, it } from 'vitest';
import { resolverFamilia } from './resolver.ts';
import type { PrimitivoResolvido, SimboloResolvido } from './corposTipos.ts';
import { resolverSimbolos } from './simbolosResolvidos.ts';

/*
 * Todos os símbolos de planta de tamanho real (louças, metais, móveis, eletrodomésticos, equipamentos e instalações) cabem
 * na pegada das peças ou dos corpos (com 2 cm de folga), em todos os tipos, nos valores mínimo e máximo de cada parâmetro
 * numérico, em rotação 0/90 e espelhados. Símbolos convencionais (elétricos e de incêndio) que avançam de propósito para
 * fora da pegada entram em `EXCECOES`, uma linha por família, com o motivo escrito. Famílias só com corpos usam a caixa dos
 * corpos como pegada; se nem isso for possível, o id fica em `SEM_PEGADA`.
 */

type Retangulo = { x0: number; y0: number; x1: number; y1: number };
type Ponto = [number, number];

const FOLGA = 0.02;
/** Exceções convencionais que saem da pegada de propósito (cada linha diz o motivo por família). */
const EXCECOES: Readonly<Record<string, string>> = {
  fam_tomada: 'símbolo elétrico convencional de tomada avança da parede para o ambiente',
  fam_interruptor: 'símbolo elétrico convencional de interruptor avança da parede para o ambiente',
  fam_tomada_2p_t: 'símbolo elétrico convencional de tomada avança da parede para o ambiente',
  fam_interruptor_simples: 'símbolo elétrico convencional de interruptor avança da parede para o ambiente',
  fam_tomada_dupla_4x2: 'símbolo elétrico convencional de tomada avança da parede para o ambiente',
  fam_tomada_tripla_4x2: 'símbolo elétrico convencional de tomada avança da parede para o ambiente',
  fam_interruptor_1_tomada_4x2: 'símbolo elétrico convencional de interruptor avança da parede para o ambiente',
  fam_interruptor_2_tomadas_4x2: 'símbolo elétrico convencional de interruptor avança da parede para o ambiente',
  fam_tomada_dupla: 'símbolo elétrico convencional de tomada dupla avança da parede para o ambiente',
  fam_tomada_especifica: 'símbolo elétrico convencional de tomada de uso específico avança da parede para o ambiente',
  fam_interruptor_paralelo: 'símbolo elétrico convencional de interruptor paralelo avança da parede para o ambiente',
  fam_ponto_tv: 'símbolo elétrico convencional de ponto de TV avança da parede para o ambiente',
  fam_ponto_dados: 'símbolo elétrico convencional de ponto de dados avança da parede para o ambiente',
  fam_ponto_telefone: 'símbolo elétrico convencional de ponto de telefone avança da parede para o ambiente',
  fam_sensor_presenca: 'símbolo elétrico convencional de sensor de presença avança da parede para o ambiente',
  fam_tomada_tv: 'símbolo elétrico convencional de tomada de TV avança da parede para o ambiente',
  fam_tomada_dados: 'símbolo elétrico convencional de tomada de dados avança da parede para o ambiente',
  fam_tomada_telefone: 'símbolo elétrico convencional de tomada de telefone avança da parede para o ambiente',
  fam_tomada_cabo: 'símbolo elétrico convencional de saída de cabo avança da parede para o ambiente',
  fam_interruptor_dimmer: 'símbolo elétrico convencional de interruptor dimerizador avança da parede para o ambiente',
  fam_interruptor_bipolar: 'símbolo elétrico convencional de interruptor bipolar avança da parede para o ambiente',
  fam_sensor_presenca_placa: 'símbolo elétrico convencional de sensor de presença avança da parede para o ambiente',
  fam_interruptor_duplo: 'símbolo elétrico convencional de interruptor duplo avança da parede para o ambiente',
  fam_interruptor_triplo: 'símbolo elétrico convencional de interruptor triplo avança da parede para o ambiente',
  fam_inc_placa_saida: 'símbolo convencional de placa de saída de emergência (retângulo L × P com texto)',
  fam_inc_placa_extintor: 'símbolo convencional de placa de extintor (retângulo L × P com texto)',
  fam_inc_placa_hidrante: 'símbolo convencional de placa de hidrante (retângulo L × P com texto)',
  fam_inc_placa_alarme: 'símbolo convencional de placa de acionador de alarme (retângulo L × P com texto)',
  fam_inc_placa_seta: 'símbolo convencional de placa de seta de rota de fuga (retângulo L × P com texto)',
  fam_inc_voce_aqui: 'símbolo convencional do plano de emergência (marcador "você está aqui")',
  fam_inc_ponto_encontro: 'símbolo convencional do plano de emergência (marcador de ponto de encontro)',
  fam_box_canto: 'arco de giro da porta de abrir avança para dentro do box, como em qualquer porta em planta',
  fam_lampada: 'símbolo elétrico convencional de lâmpada com raio fixo de grafismo, não limitado ao bulbo',
};

/** Famílias só com corpos em que nem a caixa dos corpos pôde ser usada como pegada (conferida pelo teste). */
const SEM_PEGADA: readonly string[] = [
  // (nenhuma: todas as famílias só com corpos da biblioteca resolvem a caixa dos corpos)
];

const TODAS: readonly Familia[] = (() => {
  const porId = new Map<string, Familia>();
  for (const f of [...BIBLIOTECA_BASE, ...BIBLIOTECA_MEP, ...GERADORES_MOVEIS, ...GERADORES_CORTINA]) {
    if (!porId.has(f.id)) porId.set(f.id, f);
  }
  return [...porId.values()];
})();

const COM_SIMBOLOS = TODAS.filter((f) => (f.simbolos ?? []).length > 0);

function numero(src: string, env: Env): number {
  const r = tentar(src, env);
  if (!r.ok || typeof r.valor !== 'number' || !Number.isFinite(r.valor)) throw new Error(`fórmula não numérica: ${src}`);
  return r.valor;
}

function ambiente(f: Familia, tipoId: string | null, overrides: Readonly<Record<string, Valor>> = {}): Env {
  const tipo = tipoId === null ? undefined : f.tipos.find((t) => t.id === tipoId);
  const env: Record<string, Valor> = {};
  for (const p of f.parametros) {
    if (overrides[p.id] !== undefined) env[p.id] = overrides[p.id]!;
    else env[p.id] = tipo?.valores[p.id] ?? p.padrao;
  }
  for (const p of f.parametros) {
    if (p.tipo === 'chapa') env[`${p.id}.esp`] = Number(/(\d+)$/.exec(String(env[p.id]))?.[1] ?? 18);
  }
  for (let rodada = 0; rodada <= f.parametros.length; rodada++) {
    for (const p of f.parametros) {
      if (p.formula === undefined) continue;
      const r = tentar(p.formula, env);
      if (r.ok) env[p.id] = r.valor;
    }
  }
  return env;
}

function dentroDoRetangulo(x: number, y: number, r: Retangulo): boolean {
  return x >= r.x0 - FOLGA && x <= r.x1 + FOLGA && y >= r.y0 - FOLGA && y <= r.y1 + FOLGA;
}

/** Famílias cujo corpo vive no plano XZ local (conexões de calha/leito e tê de eletroduto): o símbolo usa (u, v) = (z, x). */
const CORPO_NO_PLANO_XZ_DO_SIMBOLO = new Set<string>([
  'fam_eletrocalha_curva', 'fam_eletrocalha_curva45', 'fam_eletrocalha_te',
  'fam_eletrocalha_perfurada_curva', 'fam_eletrocalha_perfurada_curva45', 'fam_eletrocalha_perfurada_te',
  'fam_leito_cabos_curva', 'fam_leito_cabos_curva45', 'fam_leito_cabos_te',
  'fam_eletrocalha_perfurada_cruzamento', 'fam_eletroduto_te_real',
]);
/** Retas de calha/leito: corpo ao longo de Z (comprimento), largura em Y, altura em X; o símbolo de planta usa (u, v) = (z, y). */
const CORPO_NO_PLANO_ZY_DO_SIMBOLO = new Set<string>([
  'fam_eletrocalha_perfurada_reta', 'fam_leito_cabos_reta',
]);

/** Retângulos da pegada das peças não vazias (caixa local no plano XY), no ambiente dado. */
function pegada(f: Familia, env: Env): Retangulo[] {
  const out: Retangulo[] = [];
  const avaliarPeca = (p: Familia['pecas'][number], e: Env): void => {
    if (p.quando !== undefined) {
      const q = tentar(p.quando, e);
      if (!q.ok ? false : typeof q.valor === 'string' ? q.valor === '' : !q.valor) return;
    }
    if (p.vazio === true) return;
    const ox = numero(p.origem[0], e) / 1000;
    const oy = numero(p.origem[1], e) / 1000;
    const a = numero(p.tamanho[0], e) / 1000;
    const b = numero(p.tamanho[1], e) / 1000;
    const esp = numero(p.espessura, e) / 1000;
    if (p.eixo === 'x') out.push({ x0: ox, y0: oy, x1: ox + esp, y1: oy + a });
    else if (p.eixo === 'y') out.push({ x0: ox, y0: oy, x1: ox + a, y1: oy + esp });
    else out.push({ x0: ox, y0: oy, x1: ox + a, y1: oy + b });
  };
  for (const p of f.pecas) {
    if (p.repetir === undefined) {
      avaliarPeca(p, env);
      continue;
    }
    const n = Math.max(0, Math.floor(numero(p.repetir, env)));
    for (let k = 1; k <= n; k++) avaliarPeca(p, { ...env, i: k, n });
  }
  return out;
}

/** Caixa dos corpos resolvidos (plano XY local) como pegada de famílias sem peças; configurações inválidas devolvem `erros > 0`. */
function caixaDosCorpos(
  f: Familia,
  tipoId: string | null,
  valores: Readonly<Record<string, Valor>>,
): { caixa: Retangulo | null; erros: number } {
  const r = resolverFamilia(f, { ...(tipoId === null ? {} : { tipoId }), valores: { ...valores } });
  if (r.erros.length > 0 || r.caixaCorpos == null) return { caixa: null, erros: r.erros.length };
  const { min, max } = r.caixaCorpos;
  const caixa = CORPO_NO_PLANO_XZ_DO_SIMBOLO.has(f.id)
    ? { x0: min[2], y0: min[0], x1: max[2], y1: max[0] }
    : CORPO_NO_PLANO_ZY_DO_SIMBOLO.has(f.id)
      ? { x0: min[2], y0: min[1], x1: max[2], y1: max[1] }
      : { x0: min[0], y0: min[1], x1: max[0], y1: max[1] };
  return { caixa, erros: 0 };
}

type Transformacao = { rot: 0 | 90; espelho: boolean };
function transformar([x, y]: Ponto, t: Transformacao): Ponto {
  const sx = t.espelho ? -x : x;
  return t.rot === 90 ? [-y, sx] : [sx, y];
}
function transformarRetangulo(r: Retangulo, t: Transformacao): Retangulo {
  const cantos: Ponto[] = [[r.x0, r.y0], [r.x1, r.y0], [r.x1, r.y1], [r.x0, r.y1]].map((q) => transformar(q as Ponto, t));
  return {
    x0: Math.min(...cantos.map((q) => q[0])),
    x1: Math.max(...cantos.map((q) => q[0])),
    y0: Math.min(...cantos.map((q) => q[1])),
    y1: Math.max(...cantos.map((q) => q[1])),
  };
}

function amostraSegmento(a: Ponto, b: Ponto): Ponto[] {
  const dist = Math.hypot(b[0] - a[0], b[1] - a[1]);
  const n = Math.max(1, Math.ceil(dist / 0.05));
  const out: Ponto[] = [];
  for (let i = 0; i <= n; i++) out.push([a[0] + ((b[0] - a[0]) * i) / n, a[1] + ((b[1] - a[1]) * i) / n]);
  return out;
}

function pontosDoPrimitivo(prim: PrimitivoResolvido): Ponto[] {
  switch (prim.tipo) {
    case 'linha':
      return amostraSegmento(prim.de, prim.ate);
    case 'polilinha': {
      const pts: Ponto[] = [];
      const n = prim.pontos.length;
      const pares = prim.fechada ? n : n - 1;
      for (let i = 0; i < pares; i++) {
        const a = prim.pontos[i]!;
        const b = prim.pontos[(i + 1) % n]!;
        pts.push(...amostraSegmento(a, b));
      }
      return pts;
    }
    case 'circulo': {
      const pts: Ponto[] = [];
      const passos = 64;
      for (let i = 0; i < passos; i++) {
        const a = (2 * Math.PI * i) / passos;
        pts.push([prim.centro[0] + prim.raio * Math.cos(a), prim.centro[1] + prim.raio * Math.sin(a)]);
      }
      return pts;
    }
    case 'arco': {
      const pts: Ponto[] = [];
      const varrido = Math.abs(prim.fimRad - prim.inicioRad);
      const passos = Math.max(2, Math.ceil((varrido / (Math.PI / 18)) * 4));
      for (let i = 0; i <= passos; i++) {
        const a = prim.inicioRad + ((prim.fimRad - prim.inicioRad) * i) / passos;
        pts.push([prim.centro[0] + prim.raio * Math.cos(a), prim.centro[1] + prim.raio * Math.sin(a)]);
      }
      return pts;
    }
    case 'mascara': {
      if (!prim.borda) return [];
      const pts: Ponto[] = [];
      const n = prim.pontos.length;
      for (let i = 0; i < n; i++) {
        const a = prim.pontos[i]!;
        const b = prim.pontos[(i + 1) % n]!;
        pts.push(...amostraSegmento(a, b));
      }
      return pts;
    }
    case 'texto':
      return [];
  }
}

function variacoes(f: Familia, tipoId: string | null): Array<{ nome: string; valores: Record<string, Valor> }> {
  const out: Array<{ nome: string; valores: Record<string, Valor> }> = [{ nome: 'padrão', valores: {} }];
  for (const p of f.parametros) {
    if (p.formula !== undefined) continue;
    if (p.tipo !== 'comprimento' && p.tipo !== 'numero' && p.tipo !== 'inteiro' && p.tipo !== 'angulo') continue;
    if (typeof p.min !== 'number' || typeof p.max !== 'number') continue;
    out.push({ nome: `${p.id}=min(${p.min})`, valores: { [p.id]: p.min } });
    out.push({ nome: `${p.id}=max(${p.max})`, valores: { [p.id]: p.max } });
  }
  void tipoId;
  return out;
}

function simbolosDePlanta(f: Familia, env: Env): SimboloResolvido[] {
  const r = resolverSimbolos(f, env);
  return r.simbolos.filter((s) => s.vistas.includes('planta'));
}

const TRANSFORMACOES: readonly Transformacao[] = [
  { rot: 0, espelho: false },
  { rot: 90, espelho: false },
  { rot: 0, espelho: true },
];

describe.each(COM_SIMBOLOS.map((f) => [f.id, f] as const))('%s — símbolo de planta dentro da pegada', (id, f) => {
  it('todos os tipos, mínimos/máximos dos parâmetros, rotação 0/90 e espelhado', () => {
    if (EXCECOES[id] !== undefined) return;
    const tipos: Array<string | null> = f.tipos.length === 0 ? [null] : f.tipos.map((t) => t.id);
    const erros: string[] = [];
    for (const tipoId of tipos) {
      for (const v of variacoes(f, tipoId)) {
        const env = ambiente(f, tipoId, v.valores);
        let rets = pegada(f, env);
        if (rets.length === 0) {
          const corpo = caixaDosCorpos(f, tipoId, v.valores);
          // Corpo sem geometria válida (ex.: combinação mínima/máxima impossível): não há pegada a conferir nesse caso.
          if (corpo.erros > 0) continue;
          if (corpo.caixa !== null) rets = [corpo.caixa];
          else {
            if (!SEM_PEGADA.includes(id)) erros.push(`${id}: sem peça e sem caixa dos corpos (incluir em SEM_PEGADA)`);
            continue;
          }
        }
        for (const simb of simbolosDePlanta(f, env)) {
          for (const tr of TRANSFORMACOES) {
            const retsT = rets.map((r) => transformarRetangulo(r, tr));
            for (const prim of simb.primitivos) {
              for (const pt of pontosDoPrimitivo(prim)) {
                const [x, y] = transformar(pt, tr);
                if (retsT.some((r) => dentroDoRetangulo(x, y, r))) continue;
                erros.push(
                  `${id}/${tipoId ?? 'sem-tipo'} ${v.nome} ${simb.id} rot=${tr.rot} espelho=${tr.espelho} ${prim.tipo} pt=(${x.toFixed(3)},${y.toFixed(3)}) fora da pegada`,
                );
                break;
              }
            }
          }
        }
      }
    }
    expect(erros.slice(0, 40)).toEqual([]);
  });
});

describe('símbolos convencionais avançam da parede para o ambiente', () => {
  const CONVENCIONAIS = [
    'fam_tomada',
    'fam_tomada_2p_t',
    'fam_interruptor',
    'fam_interruptor_simples',
    'fam_tomada_dupla',
    'fam_tomada_dupla_4x2',
    'fam_ponto_tv',
    'fam_ponto_dados',
    'fam_ponto_telefone',
    'fam_sensor_presenca',
  ] as const;

  it.each(CONVENCIONAIS)('%s: símbolo avança pelo menos 100 mm para fora da parede no tipo padrão', (id) => {
    const f = COM_SIMBOLOS.find((x) => x.id === id)!;
    const tipoId = f.tipoPadrao ?? f.tipos[0]?.id ?? null;
    const env = ambiente(f, tipoId);
    const paredeY = numero('P', env) / 1000;
    const ys = simbolosDePlanta(f, env).flatMap((s) => s.primitivos.flatMap((p) => pontosDoPrimitivo(p).map(([, y]) => y)));
    expect(ys.length).toBeGreaterThan(0);
    expect(Math.min(...ys)).toBeLessThanOrEqual(paredeY - 0.1);
  });
});

describe('exceções e famílias só com corpos', () => {
  it('todas as exceções são famílias da biblioteca e têm motivo escrito', () => {
    const ids = new Set(TODAS.map((f) => f.id));
    for (const [id, motivo] of Object.entries(EXCECOES)) {
      expect(ids.has(id), id).toBe(true);
      expect(motivo.trim().length, id).toBeGreaterThan(0);
    }
  });

  it('SEM_PEGADA confere exatamente as famílias só com corpos que não resolvem a caixa dos corpos', () => {
    const puladas: string[] = [];
    for (const f of COM_SIMBOLOS) {
      if (EXCECOES[f.id] !== undefined || f.pecas.length > 0) continue;
      const tipoId = f.tipoPadrao ?? f.tipos[0]?.id ?? null;
      const { caixa, erros } = caixaDosCorpos(f, tipoId, {});
      if (caixa === null && erros === 0) puladas.push(f.id);
    }
    expect(puladas.sort()).toEqual([...SEM_PEGADA].sort());
  });
});


describe('símbolo e corpo coincidem nas famílias de calha, leito, tê de eletroduto e caixa octogonal', () => {
  const IDS = [
    'fam_eletrocalha_curva', 'fam_eletrocalha_perfurada_curva', 'fam_leito_cabos_curva',
    'fam_eletrocalha_curva45', 'fam_eletrocalha_perfurada_curva45', 'fam_leito_cabos_curva45',
    'fam_eletrocalha_te', 'fam_eletrocalha_perfurada_te', 'fam_leito_cabos_te',
    'fam_eletrocalha_perfurada_cruzamento',
    'fam_eletrocalha_perfurada_reta', 'fam_leito_cabos_reta',
    'fam_eletroduto_te_real', 'fam_caixa_octogonal',
  ] as const;

  it.each(IDS)('%s: caixa do símbolo e caixa do corpo diferem até 20 mm no tipo padrão', (id) => {
    const f = COM_SIMBOLOS.find((x) => x.id === id);
    expect(f, id).toBeDefined();
    const tipoId = f!.tipoPadrao ?? f!.tipos[0]?.id ?? null;
    const env = ambiente(f!, tipoId);
    const { caixa, erros } = caixaDosCorpos(f!, tipoId, {});
    expect(erros, id).toBe(0);
    expect(caixa, id).not.toBeNull();
    const pontos = simbolosDePlanta(f!, env).flatMap((s) => s.primitivos.flatMap((p) => pontosDoPrimitivo(p)));
    expect(pontos.length, `${id} sem símbolo de planta`).toBeGreaterThan(0);
    const xs = pontos.map((p) => p[0]);
    const ys = pontos.map((p) => p[1]);
    const sx0 = Math.min(...xs), sx1 = Math.max(...xs), sy0 = Math.min(...ys), sy1 = Math.max(...ys);
    const tol = 0.02;
    expect(Math.abs(sx0 - caixa!.x0), `${id} x0 símbolo ${sx0} corpo ${caixa!.x0}`).toBeLessThanOrEqual(tol);
    expect(Math.abs(sx1 - caixa!.x1), `${id} x1 símbolo ${sx1} corpo ${caixa!.x1}`).toBeLessThanOrEqual(tol);
    expect(Math.abs(sy0 - caixa!.y0), `${id} y0 símbolo ${sy0} corpo ${caixa!.y0}`).toBeLessThanOrEqual(tol);
    expect(Math.abs(sy1 - caixa!.y1), `${id} y1 símbolo ${sy1} corpo ${caixa!.y1}`).toBeLessThanOrEqual(tol);
  });
});

describe('banheira oval de apoio: símbolo elíptico alongado com borda externa, interna e ralo', () => {
  const f = COM_SIMBOLOS.find((x) => x.id === 'fam_banheira_apoio')!;

  it('contorno externo e interno cabem em L × P e têm o eixo maior em P (não dois círculos cruzados)', () => {
    for (const t of f.tipos) {
      const env = ambiente(f, t.id);
      const L = numero('L', env) / 1000;
      const P = numero('P', env) / 1000;
      const simb = simbolosDePlanta(f, env)[0]!;
      const mascara = simb.primitivos.find((p): p is Extract<typeof p, { tipo: 'mascara' }> => p.tipo === 'mascara')!;
      const xs = mascara.pontos.map((p) => p[0]);
      const ys = mascara.pontos.map((p) => p[1]);
      expect(Math.min(...xs)).toBeCloseTo(0, 6);
      expect(Math.max(...xs)).toBeCloseTo(L, 6);
      expect(Math.min(...ys)).toBeCloseTo(0, 6);
      expect(Math.max(...ys)).toBeCloseTo(P, 6);
      expect(Math.max(...xs) - Math.min(...xs)).toBeLessThan(Math.max(...ys) - Math.min(...ys));
      expect(P).toBeGreaterThan(L);
    }
  });

  it('tem borda interna fechada e ralo circular no centro', () => {
    const env = ambiente(f, 'padrao');
    const L = numero('L', env) / 1000;
    const P = numero('P', env) / 1000;
    const simb = simbolosDePlanta(f, env)[0]!;
    const polilinha = simb.primitivos.find((p): p is Extract<typeof p, { tipo: 'polilinha' }> => p.tipo === 'polilinha')!;
    expect(polilinha.fechada).toBe(true);
    const px = polilinha.pontos.map((p) => p[0]);
    const py = polilinha.pontos.map((p) => p[1]);
    expect(Math.min(...px)).toBeGreaterThan(0);
    expect(Math.max(...px)).toBeLessThan(L);
    expect(Math.min(...py)).toBeGreaterThan(0);
    expect(Math.max(...py)).toBeLessThan(P);
    const ralo = simb.primitivos.find((p): p is Extract<typeof p, { tipo: 'circulo' }> => p.tipo === 'circulo')!;
    expect(ralo.centro[0]).toBeCloseTo(L / 2, 6);
    expect(ralo.centro[1]).toBeCloseTo(P / 2, 6);
    expect(ralo.raio).toBeCloseTo(0.03, 6);
  });
});
