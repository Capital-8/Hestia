import type { Expr, Familia, Ferragem, Parametro, Peca, Tipo } from '../tipos.ts';
import type { Corpo, Perfil } from '../tiposCorpo.ts';
import type { Simbolo2D } from '../tiposRepresentacao.ts';
import { comCorposNo3d, MADEIRA, opcao, OPCOES_ESTRUTURA } from './geradoresApoio.ts';
import { basesDaMesa, MAD_BASE, type BaseMesa } from './mesasBases.ts';
import { corposDoTampo, parametroAcabTampo } from './mesasTampo.ts';
import { madeira } from './moveisMadeira.ts';
import { linha, simboloPlantaMovel } from './moveisSimbolos.ts';
import {
  chapaZ, comprimento, contornoElipse, contornoOval, derivado, enumerado, ESP_TAMPO, fitaDoTampo, MATERIAL_TAMPO, nova, TIPOS_TAMPO,
} from './novosApoio.ts';

/*
 * Gerador das mesas da Biblioteca (jantar, centro, lateral, bancada alta, escritório): um tampo (retangular, redondo de 64 lados,
 * oval ou extensível) em madeira, vidro, mármore ou quartzo sobre uma base escolhida (`mesasBases.ts`: 4 pés com saias,
 * pedestal, cavalete, trapézio, cruz, laterais, prateleira). As peças de cada base e de cada tampo só existem quando o
 * `quando` casa, então a caixa externa é sempre o tampo (L × P × A).
 */

export type FormaTampo = 'ret' | 'redonda' | 'oval' | 'ext';
export type { BaseMesa };

const ROTULO_BASE: Record<BaseMesa, string> = {
  pes4: '4 pés', pedestal: 'Pedestal torneado', cavalete: 'Cavalete', trapezio: 'Trapézio', cruz: 'Cruz', laterais: 'Laterais em painel', prateleira: '4 pés com prateleira',
};
const ROTULO_FORMA: Record<FormaTampo, string> = { ret: 'Retangular', redonda: 'Redonda', oval: 'Oval', ext: 'Extensível' };

export interface ConfigMesa {
  id: string;
  nome: string;
  descricao: string;
  formas: FormaTampo[];
  L: [number, number, number];
  A: [number, number, number];
  P: [number, number, number];
  bases: BaseMesa[];
  /** Espessura (mm) das pernas e dos painéis da base. */
  perna: number;
  painel: number;
  extensao?: [number, number, number];
  tipos: Tipo[];
  tipoPadrao: string;
  /** Frases do tipo de uso para a descrição. */
  ferragens?: Ferragem[];
}

const redondo = (f: FormaTampo): boolean => f === 'redonda' || f === 'oval';

function parametros(c: ConfigMesa, ext: boolean): Parametro[] {
  const ps: Parametro[] = [
    comprimento('L', ext ? 'Comprimento fechado' : 'Largura', c.L[0], c.L[1], c.L[2]),
    comprimento('A', 'Altura', c.A[0], c.A[1], c.A[2]),
    comprimento('P', 'Profundidade', c.P[0], c.P[1], c.P[2]),
  ];
  if (ext && c.extensao) ps.push(comprimento('extensao', 'Extensão aberta (total)', c.extensao[0], c.extensao[1], c.extensao[2], 50));
  if (c.formas.length > 1) ps.push(enumerado('formato', 'Formato do tampo', c.formas[0]!, c.formas.map((f) => [f, ROTULO_FORMA[f]] as const)));
  ps.push(enumerado('tipoTampo', 'Tipo de tampo', 'madeira', TIPOS_TAMPO));
  ps.push(parametroAcabTampo());
  ps.push(enumerado('base', 'Base', c.bases[0]!, c.bases.map((b) => [b, ROTULO_BASE[b]] as const)));
  ps.push(opcao(MAD_BASE, 'Acabamento da base', MADEIRA, OPCOES_ESTRUTURA));
  const semRect = c.formas.every(redondo);
  /** Medida para tampo retangular (`a`) ou para tampo de pontas curvas (`b`). */
  const ex = (a: string, b: string): string => (c.formas.length > 1 ? `formato == "ret" ? ${a} : ${b}` : (semRect ? b : a));
  ps.push(
    derivado('espT', 'Espessura do tampo', ESP_TAMPO),
    derivado('hB', 'Altura da base', 'A - espT'),
    derivado('eP', 'Espessura da perna', String(c.perna)),
    derivado('eC', 'Espessura do painel', String(c.painel)),
    derivado('eT', 'Espessura dos painéis do cavalete e do trapézio', String(Math.max(c.painel, 45))),
    derivado('hS', 'Altura da saia', 'clamp(hB * 0.14, 40, 95)'),
    derivado('xo', 'Início do corpo', ext ? 'extensao / 2' : '0'),
    derivado('ix', 'Recuo X dos pés', ex('min(eP, L * 0.1)', 'L * 0.2')),
    derivado('iy', 'Recuo Y dos pés', ex('min(eP, P * 0.1)', 'P * 0.2')),
    derivado('ic', 'Recuo X do painel', ex('min(150, L * 0.15)', 'L * 0.2')),
    derivado('ip', 'Recuo Y do painel', ex('min(80, P * 0.15)', 'P * 0.2')),
  );
  return ps;
}

function tampos(c: ConfigMesa): Peca[] {
  const out: Peca[] = [];
  const multi = c.formas.length > 1;
  for (const f of c.formas) {
    for (const [tipo] of TIPOS_TAMPO) {
      const mat = MATERIAL_TAMPO[tipo]!;
      const q = `tipoTampo == "${tipo}"${multi ? ` && formato == "${f}"` : ''}`;
      const sufixo = multi ? `_${f}` : '';
      const base: Partial<Peca> = { ...fitaDoTampo(tipo), veio: 'a' };
      if (f === 'ret' || f === 'ext') {
        out.push(chapaZ(`tampo_${tipo}${sufixo}`, `Tampo (${tipo})`, 'tampo', 'xo', '0', 'hB', 'L', 'P', 'espT', mat, { ...base, quando: q }));
        if (f === 'ext') out.push(chapaZ(`aba_${tipo}`, `Aba extensível (${tipo})`, 'tampo', '(i - 1) * (xo + L)', '0', 'hB', 'xo', 'P', 'espT', mat, { ...base, quando: `extensao > 0 && ${q}`, repetir: '2' }));
      } else {
        out.push(chapaZ(`tampo_${tipo}${sufixo}`, `Tampo (${tipo})`, 'tampo', '0', '0', 'hB', 'L', 'P', 'espT', mat, { ...base, quando: q, contorno: f === 'redonda' ? contornoElipse('L', 'P') : contornoOval('L', 'P') }));
      }
    }
  }
  return out;
}

/** Pontos do contorno do tampo redondo ou oval. */
function pontosDoContorno(f: FormaTampo): Array<[string, string]> {
  const c = f === 'redonda' ? contornoElipse('L', 'P') : contornoOval('L', 'P');
  return c?.tipo === 'poligono' ? c.pontos : [];
}

/** Tampo no 3D: arestas quebradas e, na extensível, uma fresta de 1 mm entre o centro e as abas. */
function corposDosTampos(c: ConfigMesa): Corpo[] {
  const multi = c.formas.length > 1;
  return c.formas.flatMap((f) => {
    const quando = multi ? { quando: `formato == "${f}"` } : {};
    const id = multi ? `tampo3d_${f}` : 'tampo3d';
    const ret = (w: Expr): Perfil => ({ tipo: 'retangulo', largura: w, altura: 'P', raioCanto: '6' });
    if (f === 'ret') return corposDoTampo(id, ret('L'), ['L / 2', 'P / 2', 'hB'], quando);
    if (f === 'ext') {
      return [
        ...corposDoTampo(id, ret('L - 1'), ['xo + L / 2', 'P / 2', 'hB'], quando),
        ...corposDoTampo('aba3d', ret('xo - 1'), ['(i - 1) * (xo + L) + xo / 2', 'P / 2', 'hB'], { quando: 'extensao > 0', repetir: '2' }),
      ];
    }
    return corposDoTampo(id, { tipo: 'poligono', pontos: pontosDoContorno(f) }, ['0', '0', 'hB'], quando);
  });
}

/** Contorno do tampo em planta; a extensível mostra as emendas das abas. */
function simbolosDaMesa(c: ConfigMesa): Simbolo2D[] {
  return c.formas.map((f) => {
    const quando = c.formas.length > 1 ? `formato == "${f}"` : undefined;
    const w = f === 'ext' ? 'L + extensao' : 'L';
    const pontos = redondo(f) ? pontosDoContorno(f) : [['0', '0'], [w, '0'], [w, 'P'], ['0', 'P']] as Array<[string, string]>;
    const internos = f === 'ext' ? [linha('xo', '0', 'xo', 'P'), linha('xo + L', '0', 'xo + L', 'P')] : [];
    return { ...simboloPlantaMovel(pontos, internos, quando), id: `planta_${f}` };
  });
}

/** Corrediças de madeira da mesa extensível, presas por dentro das saias. */
const TRILHOS = [['trilhoF', 'Corrediça da extensão, frente', 'iy + eP + 24'], ['trilhoT', 'Corrediça da extensão, trás', 'P - iy - eP - 64']].map(([id, nome, y]) =>
  madeira(id!, nome!, 'z', 'xo + ix + eP', y!, 'hB - 35', 'L - 2 * ix - 2 * eP', '40', '35', MAD_BASE, { quando: 'base == "pes4"', raio: '0', aresta: '0' }));

/** Monta a família de mesa a partir da configuração. */
export function gerarMesa(c: ConfigMesa): Familia {
  const ext = c.formas.includes('ext');
  const comPe = c.bases.filter((b) => b === 'pes4' || b === 'prateleira');
  const ferr: Ferragem[] = c.ferragens ?? [
    ...(comPe.length > 0 ? [{ id: 'pe', nome: 'Pé regulável', quantidade: '4', quando: comPe.map((b) => `base == "${b}"`).join(' || ') }] : []),
    { id: 'cavilha', nome: 'Cavilha 8 × 30', quantidade: '8' },
    { id: 'minifix', nome: 'Parafuso minifix', quantidade: '4' },
  ];
  const base = basesDaMesa(c.bases);
  const trilhos = ext ? TRILHOS : [];
  const f = nova({
    id: c.id,
    nome: c.nome,
    categoria: 'mobiliario',
    descricao: c.descricao,
    parametros: parametros(c, ext),
    pecas: [...tampos(c), ...base.pecas, ...trilhos.map((t) => t.peca)],
    corpos: [...corposDosTampos(c), ...base.corpos, ...trilhos.map((t) => t.corpo)],
    ferragens: ferr,
    tipos: c.tipos,
    tipoPadrao: c.tipoPadrao,
  });
  return comCorposNo3d({ ...f, simbolos: simbolosDaMesa(c) });
}
