import type { Corpo, FormaCorpo, Ponto3 } from '../tiposCorpo.ts';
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
import { materialDoCondutor } from '../../quadroLigacoes.ts';
import { comprimentoDoBarramentoMm, nomeDaEntradaDoBarramento } from '../../quadroBarramentos.ts';
import { ehComponenteQuadroPorta } from '../../quadroPorta.ts';

/*
 * Geometria 3D própria do interior configurável do quadro (ficha elet-quadro-trilhos): trilhos livres, barramentos pente,
 * barramentos de neutro/terra/fase com terminais e parafusos de cabeça fenda, isoladores de apoio, etiqueta N/PE,
 * símbolo/terminal de aterramento da carcaça e condutores em tubo fino com curva suave. TODA a geometria nova mora
 * aqui; `mepCorposEletrica.ts` e `quadroDistribuicao.ts` não são reescritos. As origens somam um deslocamento base único
 * (`DESLOCAMENTO_BASE_INTERIOR_QUADRO_MM`) que outra frente pode ajustar depois.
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

function origemComBase(x: number, y: number, z: number): Ponto3 {
  const b = DESLOCAMENTO_BASE_INTERIOR_QUADRO_MM;
  return [mm(x + b[0]), mm(y + b[1]), mm(z + b[2])];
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
): Corpo {
  const dx = pos(x1 - x0);
  const dy = pos(y1 - y0);
  const dz = pos(z1 - z0);
  return corpo(
    id,
    nome,
    papel,
    { tipo: 'extrusao', perfil: { tipo: 'retangulo', largura: mm(dx), altura: mm(dz), raioCanto: '0.6' }, comprimento: mm(dy) },
    origemComBase((x0 + x1) / 2, y0, (z0 + z1) / 2),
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
): Corpo {
  return corpo(
    id,
    nome,
    'generico',
    { tipo: 'extrusao', perfil: { tipo: 'circulo', diametro: mm(pos(diametro)), segmentos: '10' }, comprimento: mm(pos(y1 - y0)) },
    origemComBase(cx, y0, cz),
    material,
    FACE,
  );
}

export interface InteriorInstanciaQuadro {
  trilhosQuadro?: TrilhoQuadro[];
  barramentosQuadro?: BarramentoQuadro[];
  ligacoesQuadro?: LigacaoInternaQuadro[];
  pentesQuadro?: PenteQuadro[];
  coresLigacoesQuadro?: CoresLigacoesQuadro;
}

/** O quadro tem algum dado de interior configurável gravado na instância? */
export function temInteriorQuadroExplicito(interior: InteriorInstanciaQuadro | undefined): boolean {
  return !!interior && (
    interior.trilhosQuadro !== undefined ||
    interior.barramentosQuadro !== undefined ||
    interior.ligacoesQuadro !== undefined ||
    interior.pentesQuadro !== undefined
  );
}

/** Ids dos corpos do interior antigo (estático da família) que a geometria configurável substitui. */
export function corpoInteriorLegadoSubstituido(id: string, interior: InteriorInstanciaQuadro): boolean {
  if (interior.trilhosQuadro !== undefined || interior.pentesQuadro !== undefined) {
    if (/^trilho[1-5]$/.test(id) || /^trilho[1-5]Rasgos$/.test(id) || id === 'barramentoPente' || id === 'barramentoPente1' || id === 'barramentoPente2' || /^pente[12]$/.test(id)) return true;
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
        x0, x1, yTrilho, yTrilho + 7.5, t.z - altura / 2, t.z + altura / 2, 'perfil',
      ));
      saida.push(caixa(
        `qint_trilho_${t.id}_rasgo`,
        `Rasgo do trilho ${n}`,
        'comp_rasgo_trilho_escuro',
        x0 + 2, x1 - 2, yTrilho - 0.8, yTrilho, t.z - 1.5, t.z + 1.5, 'generico',
      ));
      void xC;
    });
    for (const pe of dados.pentes) {
      const t = dados.trilhos[pe.trilho - 1];
      if (!t || pe.comprimento <= 0) continue;
      const largura = Math.max(4, pe.comprimento * 18 - 8);
      const x0 = t.recuoEsquerdo + pe.inicio * 18 + 4;
      const zC = t.z + 36;
      saida.push(caixa(
        `qint_pente_${pe.trilho}`,
        `Barramento pente configurável do trilho ${pe.trilho} (${pe.comprimento} posições)`,
        'comp_cobre_barramento_pente',
        x0, x0 + largura, Math.max(10, P - 14), Math.max(14, P - 9.5), zC - 3, zC + 3, 'perfil',
      ));
    }
  }

  // Barramentos configurados: barra, terminais com parafuso de cabeça fenda, isoladores, listra e etiqueta N/PE.
  if (interior.barramentosQuadro !== undefined) {
    for (const b of dados.barramentos) {
      const info = dados.informacoesDeBarramento.get(b.id);
      if (!info) continue;
      const r = info.retangulo;
      const comp = Math.max(1, comprimentoDoBarramentoMm(b.terminais));
      const y0 = Math.max(2, info.yCentroMm - info.profundidadeMm / 2);
      const y1 = y0 + info.profundidadeMm;
      const yFrente = y0 - 0.8;
      const materialBarra = b.funcao === 'terra' ? 'comp_barramento_terra_verde' : 'comp_latao';
      const rotulo = b.rotulo?.trim() || b.id;
      saida.push(caixa(
        `qint_barra_${b.id}`,
        `Barramento ${b.funcao} ${rotulo} (${b.terminais} terminais)`,
        materialBarra,
        r.x, r.x + r.largura, y0, y1, r.z, r.z + r.altura, 'perfil',
      ));
      if (b.funcao === 'terra') {
        // Listra verde-amarela ao longo do corpo da barra.
        const faixas = Math.max(2, Math.min(6, Math.round(comp / 45)));
        for (let k = 0; k < faixas; k++) {
          const t0 = (k + 0.25) / faixas;
          const t1 = (k + 0.75) / faixas;
          if (info.eixo === 'x') {
            const xa = r.x + t0 * comp;
            const xb = r.x + t1 * comp;
            saida.push(caixa(`qint_barra_${b.id}_listra_${k + 1}`, `Listra verde-amarela ${k + 1} do barramento de terra`, 'comp_barramento_terra_faixa_amarela', xa, xb, yFrente, y0, r.z + 2, r.z + r.altura - 2, 'generico'));
          } else {
            const za = r.z + t0 * comp;
            const zb = r.z + t1 * comp;
            saida.push(caixa(`qint_barra_${b.id}_listra_${k + 1}`, `Listra verde-amarela ${k + 1} do barramento de terra`, 'comp_barramento_terra_faixa_amarela', r.x + 2, r.x + r.largura - 2, yFrente, y0, za, zb, 'generico'));
          }
        }
      }
      // Terminais (poste de latão + parafuso com fenda) distribuídos no eixo da barra.
      const pontos = dados.pontosDeBarramento.get(b.id) ?? [];
      for (const pt of pontos) {
        if (pt.entrada) continue;
        const n = pt.terminal ?? 1;
        const px = pt.posicao[0];
        const pz = pt.posicao[2];
        saida.push(caixa(
          `qint_barra_${b.id}_terminal_${n}`,
          `Terminal ${pt.nome} do barramento ${b.funcao}`,
          'comp_latao',
          px - 2.4, px + 2.4, yFrente - 1, y0 + 0.5, pz - 2.4, pz + 2.4, 'generico',
        ));
        saida.push(caixa(
          `qint_barra_${b.id}_fenda_${n}`,
          `Parafuso de cabeça fenda do terminal ${pt.nome}`,
          'comp_fenda_borne_escura',
          px - 1.6, px + 1.6, yFrente - 1.3, yFrente - 1, pz - 0.35, pz + 0.35, 'generico',
        ));
      }
      // Isoladores de apoio (2) nas montagens fixas no fundo e na lateral; neutro usa azul-claro, os demais cinza-claro.
      if (b.montagem !== 'trilho') {
        const materialIsolador = b.funcao === 'neutro' ? 'comp_isolador_azul_claro' : 'comp_isolador_cinza_claro';
        const posicoes = [0.25, 0.75];
        posicoes.forEach((frac, k) => {
          if (info.eixo === 'x') {
            const px = r.x + frac * r.largura;
            saida.push(caixa(
              `qint_barra_${b.id}_isolador_${k + 1}`,
              `Isolador de apoio ${k + 1} do barramento ${b.funcao}${b.funcao === 'neutro' ? ' (azul-claro)' : ' (cinza-claro)'}`,
              materialIsolador,
              px - 4, px + 4, Math.max(1, y1 - 2), y1 + Math.max(3, info.profundidadeMm * 0.8), r.z + r.altura * 0.25, r.z + r.altura * 0.75, 'generico',
            ));
          } else {
            const pz = r.z + frac * r.altura;
            saida.push(caixa(
              `qint_barra_${b.id}_isolador_${k + 1}`,
              `Isolador de apoio ${k + 1} do barramento ${b.funcao}${b.funcao === 'neutro' ? ' (azul-claro)' : ' (cinza-claro)'}`,
              materialIsolador,
              r.x + r.largura * 0.2, r.x + r.largura * 0.8, Math.max(1, y1 - 2), y1 + Math.max(3, info.profundidadeMm * 0.8), pz - 4, pz + 4, 'generico',
            ));
          }
        });
      }
      // Etiqueta impressa N/PE/F junto a uma ponta da barra.
      const letra = b.funcao === 'neutro' ? 'N' : b.funcao === 'terra' ? 'PE' : 'F';
      const etqX = info.eixo === 'x' ? r.x + Math.min(10, r.largura * 0.25) : r.x + r.largura / 2;
      const etqZ = info.eixo === 'x' ? r.z + r.altura / 2 : r.z + Math.min(10, r.altura * 0.25);
      saida.push(caixa(
        `qint_barra_${b.id}_etiqueta`,
        `Etiqueta ${letra} impressa do barramento ${b.id}`,
        'comp_etiqueta_modulo_branca',
        etqX - 5, etqX + 5, yFrente - 0.5, yFrente, etqZ - 3.5, etqZ + 3.5, 'generico',
      ));
      saida.push(caixa(
        `qint_barra_${b.id}_letra`,
        `Letra ${letra} impressa na etiqueta do barramento ${b.id}`,
        'comp_fenda_borne_escura',
        etqX - 2.8, etqX + 2.8, yFrente - 0.7, yFrente - 0.5, etqZ - 1.8, etqZ + 1.8, 'generico',
      ));
      void nomeDaEntradaDoBarramento;
    }
  }

  // Símbolo e terminal de aterramento da carcaça/fundo metálico (sempre que houver condutores/barramentos configurados).
  if (interior.ligacoesQuadro !== undefined || interior.barramentosQuadro !== undefined) {
    const x = L - 14;
    const y = Math.max(4, P - 10) - 2;
    const z = 12;
    saida.push(caixa('qint_terra_carcaca_simbolo', 'Símbolo de aterramento da carcaça', 'comp_barramento_terra_verde', x - 0.8, x + 0.8, y, y + 1.2, z - 10, z + 2, 'generico'));
    for (let k = 0; k < 3; k++) {
      const meia = 6 - k * 1.8;
      saida.push(caixa(`qint_terra_carcaca_barra_${k + 1}`, `Barra ${k + 1} do símbolo de terra`, 'comp_barramento_terra_verde', x - meia, x + meia, y, y + 1.2, z - 10 - k * 3, z - 9.2 - k * 3, 'generico'));
    }
    saida.push(cilindro('qint_terra_carcaca_terminal', 'Terminal de aterramento da carcaça', 'comp_latao', x, y - 1.5, y, z + 1, 4));
  }

  // Fiação interna configurada: tubo fino com curva suave seguindo a rota ortogonal sem atravessar módulos.
  if (interior.ligacoesQuadro !== undefined) {
    for (const l of dados.ligacoes) {
      const rota = dados.rotas.get(l.id);
      if (!rota || rota.pontos.length < 2) continue;
      const material = materialDoCondutor({ coresLigacoesQuadro: interior.coresLigacoesQuadro }, l.tipo);
      const diametro = Math.max(0.9, Math.min(3.2, Math.sqrt(Math.max(0.5, l.secaoMm2)) * 0.9));
      const pontos = rota.pontos.slice(0, 64);
      const raios = rota.raios.slice(0, Math.max(0, pontos.length - 2));
      const b = DESLOCAMENTO_BASE_INTERIOR_QUADRO_MM;
      saida.push(corpo(
        `qint_fio_${l.id}`,
        `Condutor ${l.tipo} (${l.secaoMm2} mm²) da ligação ${l.id}`,
        'tubo',
        {
          tipo: 'varredura',
          perfil: { tipo: 'circulo', diametro: mm(diametro), segmentos: '6' },
          caminho: {
            pontos: pontos.map((p) => [mm(p[0] + b[0]), mm(p[1] + b[1]), mm(p[2] + b[2])] as Ponto3),
            ...(raios.length > 0 ? { raios: raios.map((r) => mm(r)) } : {}),
            segmentosPorCurva: '4',
          },
        },
        origemComBase(0, 0, 0),
        material,
      ));
    }
  }
  return saida;
}
