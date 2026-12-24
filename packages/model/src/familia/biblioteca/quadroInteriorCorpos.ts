import type { Corpo, FormaCorpo, Ponto3 } from '../tiposCorpo.ts';
import { RECUO_DO_TERRA_DA_CAIXA_MM } from '../../quadroLigacoes.ts';
import type { Env } from '../expressao.ts';
import type { Familia, Valor } from '../tipos.ts';
import type { Component, Project } from '../../types.ts';
import type { ModuloQuadro } from '../../quadroModulos.ts';
import {
  ALTURA_TRILHO_POR_TIPO_MM,
  type BarramentoQuadro,
  type CoresLigacoesQuadro,
  type LigacaoInternaQuadro,
  type PenteQuadro,
  type TrilhoQuadro,
} from '../../quadroTipos.ts';
import { interiorDoQuadro } from '../../quadroInterior.ts';
import { corposDosBarramentosDoInterior } from './quadroBarramentosCorpos.ts';
import { corposDaFiacaoDoQuadro } from './quadroFiacaoCorpos.ts';
import type { ConfigFiacaoQuadro, FioQuadro } from '../../quadroFiacao.ts';
import { ehComponenteQuadroPorta } from '../../quadroPorta.ts';

/*
 * Geometria 3D própria do interior configurável do quadro (ficha elet-quadro-trilhos): trilhos livres, barramentos pente,
 * barramentos de neutro/terra/fase com terminais e parafusos de cabeça fenda, isoladores de apoio, etiqueta N/PE,
 * símbolo/terminal de aterramento da carcaça e condutores em tubo fino com curva suave. TODA a geometria nova mora
 * aqui; `mepCorposEletrica.ts` e `quadroDistribuicao.ts` não são reescritos. As origens somam o deslocamento base único
 * (`DESLOCAMENTO_BASE_INTERIOR_QUADRO_MM`) e o deslocamento da instância em hInst (piso → centro) e montagem, o mesmo do
 * resto da geometria do quadro.
 * Medidas típicas de mercado em mm (conferir); sem marcas nem nomes de normas.
 */

/** Deslocamento base único (mm) somado a todas as origens desta geometria nova (x, y, z). */
export const DESLOCAMENTO_BASE_INTERIOR_QUADRO_MM: readonly [number, number, number] = [0, 0, 0];

const MEDIO_FINO: ('medio' | 'fino')[] = ['medio', 'fino'];
const FACE: Ponto3 = ['-90', '0', '0'];

const mm = (v: number): string => {
  const r = Math.round(v * 1000) / 1000;
  return Object.is(r, -0) ? '0' : String(r);
};
const pos = (v: number): number => (v > 0.2 ? v : 0.2);

function corpo(
  id: string,
  nome: string,
  papel: Corpo['papel'],
  forma: FormaCorpo,
  origem: Ponto3,
  material: string,
  rotacao?: Ponto3,
  extras?: Pick<Corpo, 'quando' | 'repetir'>,
): Corpo {
  return {
    id,
    nome,
    papel,
    forma,
    quadro: { origem, ...(rotacao ? { rotacao } : {}) },
    material,
    ...(extras?.quando !== undefined ? { quando: extras.quando } : {}),
    ...(extras?.repetir !== undefined ? { repetir: extras.repetir } : {}),
    detalhe3d: MEDIO_FINO,
  };
}

function origemComBase(x: number, y: number, z: number, base: readonly [number, number, number]): Ponto3 {
  const b = DESLOCAMENTO_BASE_INTERIOR_QUADRO_MM;
  return [mm(x + b[0] + base[0]), mm(y + b[1] + base[1]), mm(z + b[2] + base[2])];
}

function caixa(
  id: string,
  nome: string,
  material: string,
  x0: number,
  x1: number,
  y0: number,
  y1: number,
  z0: number,
  z1: number,
  papel: Corpo['papel'] = 'generico',
  base: readonly [number, number, number] = [0, 0, 0],
): Corpo {
  const dx = pos(x1 - x0);
  const dy = pos(y1 - y0);
  const dz = pos(z1 - z0);
  return corpo(
    id,
    nome,
    papel,
    { tipo: 'extrusao', perfil: { tipo: 'retangulo', largura: mm(dx), altura: mm(dz), raioCanto: '0.6' }, comprimento: mm(dy) },
    origemComBase((x0 + x1) / 2, y0, (z0 + z1) / 2, base),
    material,
    FACE,
  );
}

function cilindro(
  id: string,
  nome: string,
  material: string,
  cx: number,
  y0: number,
  y1: number,
  cz: number,
  diametro: number,
  base: readonly [number, number, number] = [0, 0, 0],
): Corpo {
  return corpo(
    id,
    nome,
    'generico',
    { tipo: 'extrusao', perfil: { tipo: 'circulo', diametro: mm(pos(diametro)), segmentos: '10' }, comprimento: mm(pos(y1 - y0)) },
    origemComBase(cx, y0, cz, base),
    material,
    FACE,
  );
}

export interface InteriorInstanciaQuadro {
  trilhosQuadro?: TrilhoQuadro[];
  barramentosQuadro?: BarramentoQuadro[];
  ligacoesQuadro?: LigacaoInternaQuadro[];
  fiosQuadro?: FioQuadro[];
  fios?: FioQuadro[];
  configFiacaoQuadro?: ConfigFiacaoQuadro;
  pentesQuadro?: PenteQuadro[];
  coresLigacoesQuadro?: CoresLigacoesQuadro;
  /** Entrada de eletroduto (id do ponto) por onde sai cada circuito ligado no modelo. */
  portasCircuitos?: Record<string, string>;
  /** Nome de cada circuito, para o número das anilhas. */
  rotulosCircuitos?: Record<string, string>;
}

/** O quadro tem algum dado de interior configurável gravado na instância? */
export function temInteriorQuadroExplicito(interior: InteriorInstanciaQuadro | undefined): boolean {
  return !!interior && (
    interior.trilhosQuadro !== undefined ||
    interior.barramentosQuadro !== undefined ||
    interior.ligacoesQuadro !== undefined ||
    interior.fiosQuadro !== undefined ||
    interior.fios !== undefined ||
    interior.configFiacaoQuadro !== undefined ||
    interior.pentesQuadro !== undefined
  );
}

/** Ids dos corpos do interior antigo (estático da família) que a geometria configurável substitui. */
export function corpoInteriorLegadoSubstituido(id: string, interior: InteriorInstanciaQuadro): boolean {
  if (interior.trilhosQuadro !== undefined || interior.pentesQuadro !== undefined) {
    if (/^trilho[1-5]$/.test(id) || /^rasgosTrilho[1-5]$/.test(id) || /^trilho[1-5]Rasgos$/.test(id) || id === 'barramentoPente' || id === 'barramentoPente1' || id === 'barramentoPente2' || /^pente[12]$/.test(id)) return true;
  }
  if (interior.barramentosQuadro !== undefined) {
    if (
      id === 'barramentoNeutro' || id === 'barramentoTerra' || id === 'terminaisNeutro' || id === 'terminaisTerra' ||
      id === 'parafusosNeutro' || id === 'parafusosTerra' || id === 'barramentoTerraFaixas' || id.startsWith('terminalFase_')
    ) return true;
  }
  if (interior.ligacoesQuadro !== undefined) {
    if (/^fiacao[1-3]$/.test(id)) return true;
  }
  return false;
}

/** Remove do resultado estático os corpos de interior que a instância configurável passou a gerar. */
export function filtrarCorposInteriorLegado<T extends { id: string }>(corpos: readonly T[], interior: InteriorInstanciaQuadro | undefined): T[] {
  if (!interior || !temInteriorQuadroExplicito(interior)) return [...corpos];
  return corpos.filter((c) => !corpoInteriorLegadoSubstituido(c.id, interior));
}

function valoresDoAmbiente(env: Env): Record<string, Valor> {
  const out: Record<string, Valor> = {};
  for (const [k, v] of Object.entries(env)) {
    if (typeof v === 'number' || typeof v === 'string' || typeof v === 'boolean') out[k] = v;
  }
  return out;
}

function numeroDoEnv(env: Env, id: string, padrao: number): number {
  const v = env[id];
  return typeof v === 'number' && Number.isFinite(v) ? v : typeof v === 'string' && Number.isFinite(Number(v)) ? Number(v) : padrao;
}

/** Deslocamento local da instância (mm): altura de instalação até o centro e montagem embutir/sobrepor. */
function baseDoInterior(env: Env, A: number, P: number): readonly [number, number, number] {
  const hInst = numeroDoEnv(env, 'hInst', 0);
  const y = env.montagem === 'sobrepor' ? -P : 0;
  return [0, y, hInst - A / 2];
}

/** Geometria 3D do interior configurável da instância (só chamar com o interior aberto). */
export function corposDoInteriorQuadroConfiguravel(
  familia: Familia,
  env: Env,
  modulos: readonly ModuloQuadro[] | undefined,
  interior: InteriorInstanciaQuadro,
): Corpo[] {
  if (!temInteriorQuadroExplicito(interior)) return [];
  const L = numeroDoEnv(env, 'L', 400);
  const A = numeroDoEnv(env, 'A', 500);
  const P = numeroDoEnv(env, 'P', 120);
  const base = baseDoInterior(env, A, P);
  const fakeValues = { ...valoresDoAmbiente(env), L, A, P };
  const fakeComponent: Component = {
    id: '__quadro_interior__',
    kind: 'component',
    familyId: familia.id,
    typeId: null,
    levelId: 'lv_0',
    order: 0,
    x: 0,
    y: 0,
    z: 0,
    rotation: 0,
    mirrored: false,
    mark: '',
    values: fakeValues,
    ...(modulos && modulos.length > 0 ? { modulos: [...modulos] } : {}),
    ...(interior.trilhosQuadro !== undefined ? { trilhosQuadro: interior.trilhosQuadro } : {}),
    ...(interior.barramentosQuadro !== undefined ? { barramentosQuadro: interior.barramentosQuadro } : {}),
    ...(interior.ligacoesQuadro !== undefined ? { ligacoesQuadro: interior.ligacoesQuadro } : {}),
    ...(interior.fiosQuadro !== undefined ? { fiosQuadro: interior.fiosQuadro } : {}),
    ...(interior.fios !== undefined ? { fios: interior.fios } : {}),
    ...(interior.configFiacaoQuadro !== undefined ? { configFiacaoQuadro: interior.configFiacaoQuadro } : {}),
    ...(interior.pentesQuadro !== undefined ? { pentesQuadro: interior.pentesQuadro } : {}),
    ...(interior.coresLigacoesQuadro !== undefined ? { coresLigacoesQuadro: interior.coresLigacoesQuadro } : {}),
  };
  const fakeProject = { componentFamilies: { [familia.id]: familia } } as unknown as Project;
  if (!ehComponenteQuadroPorta(fakeProject, fakeComponent)) return [];
  const dados = interiorDoQuadro(fakeProject, fakeComponent);
  const saida: Corpo[] = [];
  const yTrilho = Math.max(8, P - 16);

  // Trilhos configuráveis (só quando trilhosQuadro/pentesQuadro são da instância).
  if (interior.trilhosQuadro !== undefined || interior.pentesQuadro !== undefined) {
    dados.trilhos.forEach((t, i) => {
      const n = i + 1;
      const altura = ALTURA_TRILHO_POR_TIPO_MM[t.tipo] ?? 35;
      const largura = Math.max(0, Math.round(t.comprimentoModulos)) * 18;
      const x0 = t.recuoEsquerdo;
      const x1 = x0 + largura;
      const xC = (x0 + x1) / 2;
      saida.push(caixa(
        `qint_trilho_${t.id}`,
        `Trilho configurável ${t.rotulo.trim() || n} (${t.tipo}, ${Math.round(largura)} mm)`,
        'comp_aco_zincado_trilho',
        x0, x1, yTrilho, yTrilho + 7.5, t.z - altura / 2, t.z + altura / 2, 'perfil', base,
      ));
      saida.push(caixa(
        `qint_trilho_${t.id}_rasgo`,
        `Rasgo do trilho ${n}`,
        'comp_rasgo_trilho_escuro',
        x0 + 2, x1 - 2, yTrilho - 0.8, yTrilho, t.z - 1.5, t.z + 1.5, 'generico', base,
      ));
      void xC;
    });
    // Com a fiação à vista o pente desenhado é o montado (dentes nos bornes); esta faixa é só a reserva no trilho.
    const comFiacao = env.mostrarFiacao !== false && env.mostrarFiacao !== 'false' && env.mostrarFiacao !== 0
      && (interior.ligacoesQuadro !== undefined || interior.fiosQuadro !== undefined || interior.fios !== undefined);
    for (const pe of comFiacao ? [] : dados.pentes) {
      const t = dados.trilhos[pe.trilho - 1];
      if (!t || pe.comprimento <= 0) continue;
      const largura = Math.max(4, pe.comprimento * 18 - 8);
      const x0 = t.recuoEsquerdo + pe.inicio * 18 + 4;
      const zC = t.z + 36;
      saida.push(caixa(
        `qint_pente_${pe.trilho}`,
        `Barramento pente configurável do trilho ${pe.trilho} (${pe.comprimento} posições)`,
        'comp_cobre_barramento_pente',
        x0, x0 + largura, Math.max(10, P - 14), Math.max(14, P - 9.5), zC - 3, zC + 3, 'perfil', base,
      ));
    }
  }

  // Barramentos configurados: geometria própria em quadroBarramentosCorpos.ts (materiais do catálogo único por tipo).
  if (interior.barramentosQuadro !== undefined) {
    saida.push(...corposDosBarramentosDoInterior(dados, [
      DESLOCAMENTO_BASE_INTERIOR_QUADRO_MM[0] + base[0],
      DESLOCAMENTO_BASE_INTERIOR_QUADRO_MM[1] + base[1],
      DESLOCAMENTO_BASE_INTERIOR_QUADRO_MM[2] + base[2],
    ]));
  }

  // Símbolo e terminal de aterramento da carcaça/fundo metálico (sempre que houver condutores/barramentos configurados).
  if (interior.ligacoesQuadro !== undefined || interior.barramentosQuadro !== undefined) {
    // Junto do terminal da carcaça, por onde o fio chega, e inteiro dentro das paredes.
    const xTerminal = L - RECUO_DO_TERRA_DA_CAIXA_MM;
    const x = xTerminal - 16;
    const y = Math.max(4, P - 10) - 2;
    const terraEmCima = interior.barramentosQuadro?.find((b) => b.funcao === 'terra' && b.lado === 'topo');
    const zTerminal = terraEmCima ? A - (terraEmCima.distanciaMm ?? 38) - 18 : 14;
    const z = terraEmCima ? zTerminal : 32;
    saida.push(caixa('qint_terra_carcaca_simbolo', 'Símbolo de aterramento da carcaça', 'comp_barramento_terra_verde', x - 0.8, x + 0.8, y, y + 1.2, z - 10, z + 2, 'generico', base));
    for (let k = 0; k < 3; k++) {
      const meia = 6 - k * 1.8;
      saida.push(caixa(`qint_terra_carcaca_barra_${k + 1}`, `Barra ${k + 1} do símbolo de terra`, 'comp_barramento_terra_verde', x - meia, x + meia, y, y + 1.2, z - 10 - k * 3, z - 9.2 - k * 3, 'generico', base));
    }
    // O terminal fica na ponta de um prisioneiro, na profundidade em que o condutor chega.
    const yTerminal = Math.max(4, P - 26);
    // Chapa do terminal atrás da ponta do cabo e, à frente dela, a cabeça do parafuso que a aperta (fenda em cruz).
    const zParafuso = zTerminal + 4;
    saida.push(caixa('qint_terra_carcaca_sapata', 'Sapata do cabo de terra', 'comp_latao', xTerminal - 8, xTerminal + 8, yTerminal + 2, yTerminal + 4, zTerminal - 1, zTerminal + 13, 'generico', base));
    saida.push(cilindro('qint_terra_carcaca_terminal', 'Terminal de aterramento da carcaça', 'comp_latao', xTerminal, yTerminal - 9, yTerminal - 6.5, zParafuso, 6.5, base));
    saida.push(caixa('qint_terra_carcaca_fenda_h', 'Fenda do parafuso de terra', 'comp_aco_zincado_trilho', xTerminal - 4.5, xTerminal + 4.5, yTerminal - 9.4, yTerminal - 9, zParafuso - 1, zParafuso + 1, 'generico', base));
    saida.push(caixa('qint_terra_carcaca_fenda_v', 'Fenda do parafuso de terra', 'comp_aco_zincado_trilho', xTerminal - 1, xTerminal + 1, yTerminal - 9.4, yTerminal - 9, zParafuso - 4.5, zParafuso + 4.5, 'generico', base));
    // Aba que passa por cima do cabo e liga a cabeça à chapa dos dois lados.
    for (const lado of [-1, 1]) saida.push(caixa(`qint_terra_carcaca_aba_${lado}`, 'Aba da sapata de terra', 'comp_latao', xTerminal + lado * 6.5 - 1.5, xTerminal + lado * 6.5 + 1.5, yTerminal - 6.5, yTerminal + 2, zTerminal - 1, zTerminal + 9, 'generico', base));
    saida.push(cilindro('qint_terra_carcaca_haste', 'Prisioneiro do aterramento da carcaça', 'comp_latao', xTerminal, yTerminal + 2, Math.max(yTerminal + 3, y), zTerminal, 2, base));
  }

  const mostrarFiacao = env.mostrarFiacao !== false && env.mostrarFiacao !== 'false' && env.mostrarFiacao !== 0;
  // Fiação física (ficha elet-quadro-fiacao): tubos agrupados por cor + ponteiras, mesma rota do 2D.
  if (mostrarFiacao && (interior.ligacoesQuadro !== undefined || interior.fiosQuadro !== undefined || interior.fios !== undefined || interior.configFiacaoQuadro !== undefined)) {
    // A fiação física é roteada no plano do espelho (z 0..A, y local): leva o mesmo deslocamento de instância
    // (hInst − A/2 e montagem) dos trilhos, barramentos e módulos.
    const b = DESLOCAMENTO_BASE_INTERIOR_QUADRO_MM;
    saida.push(...corposDaFiacaoDoQuadro(fakeProject, fakeComponent, [b[0] + base[0], b[1] + base[1], b[2] + base[2]], {
      ...(interior.portasCircuitos ? { portas: interior.portasCircuitos } : {}),
      ...(interior.rotulosCircuitos ? { rotulos: interior.rotulosCircuitos } : {}),
    }));
  }
  return saida;
}
