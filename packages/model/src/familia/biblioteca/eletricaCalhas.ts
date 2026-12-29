import type { Familia, Tipo } from '../tipos.ts';
import type { Ligacao } from '../tiposLigacao.ts';
import { derivado } from './novosApoio.ts';
import { corpoEletrico, dimensao, ESPESSURA_CALHA, familiaEletrica, ligacaoCalha, MATERIAL_ELETRICO } from './eletricaApoio.ts';
import { simboloCalhaCurva, simboloCalhaTe } from './eletricaReais031Apoio.ts';
import { corposCurvaCalha, corposTeCalha, perfilUReta } from './eletricaCalhaForma.ts';

/*
 * Eletrocalhas (ficha F5): reta, curva de 90° e tê. A seção é um U aberto em cima (largura P, altura A, chapa `e` com aba de
 * reforço; CONFERIR: a calha perfurada não é modelada aqui). Eixos e orientação: ver `eletricaCalhaForma.ts`.
 * A reta vai de z = 0 a z = L, com ligações em A (0,0,0) e B (0,0,L). A curva é a REVOLUÇÃO do perfil em torno do centro do
 * arco, de raio Rc = 2 P (CONFERIR). O tê tem o principal de −Ce a +Ce em Z e o ramal saindo para +X (Ce = 2 P, CONFERIR).
 */

/** Boca de tê: as barras retas terminam na própria boca (recuo = distância do centro), não no centro da peça. */
const PONTA: Partial<Ligacao> = { encaixe: { tipo: 'ponta', aceitaMesmoTipo: true } };
const ESPESSURA = derivado('e', 'Espessura da chapa', ESPESSURA_CALHA);
const RAIO_CALHA = derivado('Rc', 'Raio de curva', '2 * P');
const DISTANCIA_CALHA = derivado('Ce', 'Distância do centro à ponta', '2 * P');

/** Tipos por largura: 100, 150 e 200 mm, com altura de 50 mm e o comprimento nominal `L` dado (fórmula por largura). */
function tiposCalha(lado: (w: number) => number): Tipo[] {
  return [100, 150, 200].map((w) => ({ id: `l${w}`, nome: `Eletrocalha ${w} × 50`, valores: { P: w, A: 50, L: lado(w) } }));
}

export const FAMILIA_ELETROCALHA_RETA: Familia = familiaEletrica({
  id: 'fam_eletrocalha_reta',
  nome: 'Eletrocalha reta',
  categoria: 'eletroduto',
  descricao: 'Eletrocalha reta de chapa: perfil em U aberto em cima (chapa dobrada com aba) de largura P e altura A, ao longo do comprimento L (mm). Ligação retangular em cada ponta. CONFERIR: calha perfurada e perfil U.',
  parametros: [dimensao('L', 'Comprimento', 2000), dimensao('A', 'Altura', 50), dimensao('P', 'Largura', 100), ESPESSURA],
  corpos: [
    corpoEletrico('calha', 'Eletrocalha', 'tubo', { tipo: 'extrusao', perfil: perfilUReta(), comprimento: 'L' }, { origem: ['0', '0', '0'] }),
  ],
  ligacoes: [ligacaoCalha('a', 'Ponta A', ['0', '0', '0'], ['0', '0', '-1']), ligacaoCalha('b', 'Ponta B', ['0', '0', 'L'], ['0', '0', '1'])],
  ifc: { classe: 'IFCCABLECARRIERSEGMENT', tipoPredefinido: 'CABLELADDERSEGMENT' },
  tipos: tiposCalha(() => 2000),
  tipoPadrao: 'l100',
});

export const FAMILIA_ELETROCALHA_CURVA: Familia = familiaEletrica({
  id: 'fam_eletrocalha_curva',
  nome: 'Curva 90° de eletrocalha',
  categoria: 'eletroduto',
  descricao: 'Curva de 90° de eletrocalha: revolução do perfil em U aberto em cima, de largura P e altura A, sobre um arco de raio Rc = 2 P. Ponta A na origem (sai para −Z) e ponta B em (Rc, 0, Rc) (sai para +X). CONFERIR raio.',
  parametros: [dimensao('L', 'Largura', 250), dimensao('A', 'Altura', 50), dimensao('P', 'Largura da calha', 100), ESPESSURA, RAIO_CALHA],
  corpos: corposCurvaCalha(MATERIAL_ELETRICO, 90),
  ligacoes: [ligacaoCalha('a', 'Ponta A', ['0', '0', '0'], ['0', '0', '-1']), ligacaoCalha('b', 'Ponta B', ['Rc', '0', 'Rc'], ['1', '0', '0'])],
  ifc: { classe: 'IFCCABLECARRIERFITTING', tipoPredefinido: 'BEND' },
  tipos: tiposCalha((w) => 2.5 * w),
  tipoPadrao: 'l100',
  simbolos: [simboloCalhaCurva(90)],
});

export const FAMILIA_ELETROCALHA_TE: Familia = familiaEletrica({
  id: 'fam_eletrocalha_te',
  nome: 'Tê de eletrocalha',
  categoria: 'eletroduto',
  descricao: 'Tê de eletrocalha: principal ao longo de Z (pontas A e B) e ramal saindo em +X (ponta C) da face do principal. Seção em U aberto em cima de largura P e altura A, com a boca do ramal aberta. CONFERIR dimensões.',
  parametros: [dimensao('L', 'Comprimento do principal', 400), dimensao('A', 'Altura', 50), dimensao('P', 'Largura', 100), ESPESSURA, DISTANCIA_CALHA],
  corpos: corposTeCalha(MATERIAL_ELETRICO),
  ligacoes: [
    ligacaoCalha('a', 'Ponta A', ['0', '0', '0 - Ce'], ['0', '0', '-1'], PONTA),
    ligacaoCalha('b', 'Ponta B', ['0', '0', 'Ce'], ['0', '0', '1'], PONTA),
    ligacaoCalha('c', 'Ramal C', ['Ce', '0', '0'], ['1', '0', '0'], PONTA),
  ],
  ifc: { classe: 'IFCCABLECARRIERFITTING', tipoPredefinido: 'TEE' },
  tipos: tiposCalha((w) => 4 * w),
  tipoPadrao: 'l100',
  simbolos: [simboloCalhaTe()],
});

/** Curva 45° da eletrocalha (ficha 031): 45° na planta, mesma seção e raio da curva de 90°. */
export const FAMILIA_ELETROCALHA_CURVA45: Familia = familiaEletrica({
  id: 'fam_eletrocalha_curva45',
  nome: 'Curva 45° de eletrocalha',
  categoria: 'eletroduto',
  descricao: 'Curva de 45° de eletrocalha: revolução do perfil em U aberto em cima, de largura P e altura A, sobre um arco de 45° de raio Rc = 2 P. Ponta A na origem (sai para −Z) e ponta B desviada 45° (sai na direção de 45°). CONFERIR raio.',
  parametros: [dimensao('L', 'Largura', 250), dimensao('A', 'Altura', 50), dimensao('P', 'Largura da calha', 100), ESPESSURA, RAIO_CALHA, derivado('T45', 'Tangente da curva de 45°', 'Rc * tan(22.5)')],
  corpos: corposCurvaCalha(MATERIAL_ELETRICO, 45),
  ligacoes: [
    ligacaoCalha('a', 'Ponta A', ['0', '0', '0'], ['0', '0', '-1']),
    ligacaoCalha('b', 'Ponta B', ['T45 * sin(45)', '0', 'T45 + T45 * cos(45)'], ['sin(45)', '0', 'cos(45)']),
  ],
  ifc: { classe: 'IFCCABLECARRIERFITTING', tipoPredefinido: 'BEND' },
  tipos: tiposCalha((w) => 2.5 * w),
  tipoPadrao: 'l100',
  simbolos: [simboloCalhaCurva(45)],
});

/** Eletrocalhas do ramo elétrico (ficha F5): reta, curva e tê. */
export const CALHAS: Familia[] = [FAMILIA_ELETROCALHA_RETA, FAMILIA_ELETROCALHA_CURVA, FAMILIA_ELETROCALHA_TE];

/** Peças novas de eletrocalha (ficha 031), fora de ELETRICA para manter a lista de 13 famílias do cadastro. */
export const CALHAS_PECAS_031: Familia[] = [FAMILIA_ELETROCALHA_CURVA45];
