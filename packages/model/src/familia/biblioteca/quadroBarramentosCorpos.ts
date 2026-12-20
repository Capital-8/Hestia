import type { Corpo, FormaCorpo, Ponto3 } from '../tiposCorpo.ts';
import type { BarramentoQuadro } from '../../quadroTipos.ts';
import type { InfoBarramentoQuadro } from '../../quadroBarramentosPosicao.ts';
import { comprimentoDoBarramentoMm, materialDoBarramento } from '../../quadroBarramentosPosicao.ts';
import { prefixoDoBarramento, type PontoBarramentoQuadro } from '../../quadroBarramentos.ts';

/*
 * Geometria 3D própria dos barramentos do quadro (ficha elet-quadro-trilhos2): barra no material do catálogo único
 * conforme o tipo (neutro azul-claro, terra verde-amarelo listrado, fases nas cores do catálogo, ponte em cobre,
 * genérico na cor escolhida), terminais de latão com parafuso de cabeça fenda, isoladores de apoio, etiqueta e letra.
 * Medidas típicas de mercado em mm (conferir); sem marcas nem nomes de normas.
 */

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
): Corpo {
  return {
    id,
    nome,
    papel,
    forma,
    quadro: { origem, ...(rotacao ? { rotacao } : {}) },
    material,
    detalhe3d: MEDIO_FINO,
  };
}

function comBase(origem: Ponto3, base: readonly [number, number, number]): Ponto3 {
  return [mm(Number(origem[0]) + base[0]), mm(Number(origem[1]) + base[1]), mm(Number(origem[2]) + base[2])];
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
  base: readonly [number, number, number],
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
    comBase([mm((x0 + x1) / 2), mm(y0), mm((z0 + z1) / 2)], base),
    material,
    FACE,
  );
}

export interface DadosCorposBarramentosQuadro {
  barramentos: readonly BarramentoQuadro[];
  informacoesDeBarramento: ReadonlyMap<string, InfoBarramentoQuadro>;
  pontosDeBarramento: ReadonlyMap<string, readonly PontoBarramentoQuadro[]>;
}

/** Corpos 3D dos barramentos da instância (barra, listras do terra, terminais/parafusos, isoladores e etiqueta). */
export function corposDosBarramentosDoInterior(
  dados: DadosCorposBarramentosQuadro,
  base: readonly [number, number, number] = [0, 0, 0],
): Corpo[] {
  const saida: Corpo[] = [];
  for (const b of dados.barramentos) {
    const info = dados.informacoesDeBarramento.get(b.id);
    if (!info) continue;
    const r = info.retangulo;
    const comp = Math.max(1, comprimentoDoBarramentoMm(b.terminais));
    const y0 = Math.max(2, info.yCentroMm - info.profundidadeMm / 2);
    const y1 = y0 + info.profundidadeMm;
    const yFrente = y0 - 0.8;
    const materialBarra = materialDoBarramento(b);
    const rotulo = b.rotulo?.trim() || b.id;
    saida.push(caixa(
      `qint_barra_${b.id}`,
      `Barramento ${b.funcao} ${rotulo} (${b.terminais} terminais)`,
      materialBarra,
      r.x, r.x + r.largura, y0, y1, r.z, r.z + r.altura, base, 'perfil',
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
          saida.push(caixa(`qint_barra_${b.id}_listra_${k + 1}`, `Listra verde-amarela ${k + 1} do barramento de terra`, 'comp_barramento_terra_faixa_amarela', xa, xb, yFrente, y0, r.z + 2, r.z + r.altura - 2, base));
        } else {
          const za = r.z + t0 * comp;
          const zb = r.z + t1 * comp;
          saida.push(caixa(`qint_barra_${b.id}_listra_${k + 1}`, `Listra verde-amarela ${k + 1} do barramento de terra`, 'comp_barramento_terra_faixa_amarela', r.x + 2, r.x + r.largura - 2, yFrente, y0, za, zb, base));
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
        px - 2.4, px + 2.4, yFrente - 1, y0 + 0.5, pz - 2.4, pz + 2.4, base,
      ));
      saida.push(caixa(
        `qint_barra_${b.id}_fenda_${n}`,
        `Parafuso de cabeça fenda do terminal ${pt.nome}`,
        'comp_fenda_borne_escura',
        px - 1.6, px + 1.6, yFrente - 1.3, yFrente - 1, pz - 0.35, pz + 0.35, base,
      ));
    }
    // Isoladores de apoio (2) nas montagens fixas no fundo e na lateral.
    if (b.montagem !== 'trilho') {
      const materialIsolador = b.funcao === 'neutro' ? 'comp_isolador_azul_claro' : 'comp_isolador_cinza_claro';
      const posicoes = [0.25, 0.75];
      posicoes.forEach((frac, k) => {
        if (info.eixo === 'x') {
          const px = r.x + frac * r.largura;
          saida.push(caixa(
            `qint_barra_${b.id}_isolador_${k + 1}`,
            `Isolador de apoio ${k + 1} do barramento ${b.funcao}`,
            materialIsolador,
            px - 4, px + 4, Math.max(1, y1 - 2), y1 + Math.max(3, info.profundidadeMm * 0.8), r.z + r.altura * 0.25, r.z + r.altura * 0.75, base,
          ));
        } else {
          const pz = r.z + frac * r.altura;
          saida.push(caixa(
            `qint_barra_${b.id}_isolador_${k + 1}`,
            `Isolador de apoio ${k + 1} do barramento ${b.funcao}`,
            materialIsolador,
            r.x + r.largura * 0.2, r.x + r.largura * 0.8, Math.max(1, y1 - 2), y1 + Math.max(3, info.profundidadeMm * 0.8), pz - 4, pz + 4, base,
          ));
        }
      });
    }
    // Etiqueta impressa (N/PE/R/S/T/P/O) junto a uma ponta da barra.
    const letra = prefixoDoBarramento(b.funcao);
    const etqX = info.eixo === 'x' ? r.x + Math.min(10, r.largura * 0.25) : r.x + r.largura / 2;
    const etqZ = info.eixo === 'x' ? r.z + r.altura / 2 : r.z + Math.min(10, r.altura * 0.25);
    saida.push(caixa(
      `qint_barra_${b.id}_etiqueta`,
      `Etiqueta ${letra} impressa do barramento ${b.id}`,
      'comp_etiqueta_modulo_branca',
      etqX - 5, etqX + 5, yFrente - 0.5, yFrente, etqZ - 3.5, etqZ + 3.5, base,
    ));
    saida.push(caixa(
      `qint_barra_${b.id}_letra`,
      `Letra ${letra} impressa na etiqueta do barramento ${b.id}`,
      'comp_fenda_borne_escura',
      etqX - 2.8, etqX + 2.8, yFrente - 0.7, yFrente - 0.5, etqZ - 1.8, etqZ + 1.8, base,
    ));
  }
  return saida;
}
