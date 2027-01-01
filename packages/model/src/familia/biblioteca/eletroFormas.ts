import type { Familia, Parametro } from '../tipos.ts';
import type { Corpo, FormaCorpo, Perfil, Ponto3 } from '../tiposCorpo.ts';
import type { Simbolo2D } from '../tiposRepresentacao.ts';
import { enumerado } from './novosApoio.ts';

/*
 * Formas comuns dos eletrodomésticos da Biblioteca: gabinete de chapa com quinas dobradas, frente (porta, painel, vidro) com
 * espessura, junta de borracha, puxador tubular, botão giratório com marca, visor e pé regulável. São atalhos para `Corpo`; tudo em
 * fórmulas (mm), sem cálculo. Convenção: a FRENTE do aparelho fica em y = 0 e a parede em y = P; `yTras` é a face de trás da
 * peça de frente e `esp` a espessura, que cresce para quem olha (-y).
 */

type Ex = string;
type Extra = Partial<Omit<Corpo, 'id' | 'nome' | 'forma' | 'quadro'>>;

/** Ids canônicos de material (os mesmos do 3D do projeto e do editor). */
export const BRANCO = 'comp_branco';
export const INOX = 'comp_inox_escovado';
export const CROMO = 'comp_cromado';
export const PRETO = 'comp_preto_fosco';
export const GRAFITE = 'comp_grafite';
export const FERRO = 'comp_aco_preto_fosco';
export const CINZA = 'comp_pvc_cinza';
export const FUME = 'comp_vidro_fume';
export const VISOR = 'comp_lcd';
export const LED = 'comp_led_laranja';

/** Parâmetro `acab`: cor do gabinete e das portas. O valor é o id do material, lido direto pelos corpos. */
export const acabamentoEletro = (padrao: string = BRANCO): Parametro =>
  enumerado('acab', 'Acabamento', padrao, [[BRANCO, 'Branco'], [INOX, 'Inox'], [GRAFITE, 'Preto']]);

/** Detalhe pequeno: some quando a vista pede pouco detalhe. */
export const FINO: Extra = { detalhe3d: ['fino'] };
export const MEDIO: Extra = { detalhe3d: ['medio', 'fino'] };

const DE_FRENTE: Ponto3 = ['90', '0', '0'];
const c = (e: Ex): Ex => `(${e})`;

export function corpoLivre(id: string, nome: string, forma: FormaCorpo, origem: Ponto3, material: string, rotacao?: Ponto3, extra: Extra = {}): Corpo {
  return { id, nome, papel: 'corpo', forma, quadro: { origem, ...(rotacao ? { rotacao } : {}) }, material, ...extra };
}

/** Caixa de `x`, `y`, `z` com `w` × `d` × `h`: `raio` nas quinas verticais e `aresta` nas bordas de cima e de baixo. */
export function gabinete(id: string, nome: string, x: Ex, y: Ex, z: Ex, w: Ex, d: Ex, h: Ex, raio: Ex, aresta: Ex, material: string, extra: Extra = {}): Corpo {
  return corpoLivre(id, nome, {
    tipo: 'extrusao', perfil: { tipo: 'retangulo', largura: w, altura: d, raioCanto: raio }, comprimento: h, arredondarArestas: aresta,
  }, [`${c(x)} + ${c(w)} / 2`, `${c(y)} + ${c(d)} / 2`, z], material, undefined, extra);
}

/** Perfil qualquer (u = x, v = z) de pé, de frente para quem olha, centrado em (`cx`, `cz`). */
export function perfilDeFrente(id: string, nome: string, perfil: Perfil, cx: Ex, cz: Ex, yTras: Ex, esp: Ex, aresta: Ex, material: string, extra: Extra = {}): Corpo {
  return corpoLivre(id, nome, { tipo: 'extrusao', perfil, comprimento: esp, arredondarArestas: aresta }, [cx, yTras, cz], material, DE_FRENTE, extra);
}

/** Placa de frente (porta, painel, vidro) de `x`, `z` com `w` × `h`: `raio` nas quinas e `aresta` nas bordas. */
export function frente(id: string, nome: string, x: Ex, z: Ex, w: Ex, h: Ex, yTras: Ex, esp: Ex, raio: Ex, aresta: Ex, material: string, extra: Extra = {}): Corpo {
  return perfilDeFrente(id, nome, { tipo: 'retangulo', largura: w, altura: h, raioCanto: raio }, `${c(x)} + ${c(w)} / 2`, `${c(z)} + ${c(h)} / 2`, yTras, esp, aresta, material, extra);
}

/** Moldura de frente (porta com janela, junta de borracha): retângulo vazado de borda `borda`. */
export function moldura(id: string, nome: string, x: Ex, z: Ex, w: Ex, h: Ex, borda: Ex, yTras: Ex, esp: Ex, raio: Ex, aresta: Ex, material: string, extra: Extra = {}): Corpo {
  return perfilDeFrente(id, nome, { tipo: 'retanguloOco', largura: w, altura: h, espessura: borda, raioCanto: raio }, `${c(x)} + ${c(w)} / 2`, `${c(z)} + ${c(h)} / 2`, yTras, esp, aresta, material, extra);
}

/** Disco de frente (visor redondo, base de botão). */
export function disco(id: string, nome: string, cx: Ex, cz: Ex, yTras: Ex, diametro: Ex, esp: Ex, aresta: Ex, material: string, extra: Extra = {}): Corpo {
  return perfilDeFrente(id, nome, { tipo: 'circulo', diametro, segmentos: '40' }, cx, cz, yTras, esp, aresta, material, extra);
}

/** Aro de frente (moldura redonda). */
export function aro(id: string, nome: string, cx: Ex, cz: Ex, yTras: Ex, externo: Ex, interno: Ex, esp: Ex, aresta: Ex, material: string, extra: Extra = {}): Corpo {
  return perfilDeFrente(id, nome, { tipo: 'anel', diametroExterno: externo, diametroInterno: interno, segmentos: '48' }, cx, cz, yTras, esp, aresta, material, extra);
}

/** Botão giratório: espelho fino, manopla com aba de pega e marca de posição. `prof` é quanto a manopla avança. */
export function botaoGiratorio(id: string, nome: string, cx: Ex, cz: Ex, yTras: Ex, d: number, prof: number, material: string, marca: string, extra: Extra = {}): Corpo[] {
  const q = { ...MEDIO, ...extra };
  return [
    disco(`${id}Base`, `${nome}: espelho`, cx, cz, yTras, String(d + 6), '2', '0.8', CROMO, q),
    disco(id, nome, cx, cz, `${c(yTras)} - 1.5`, String(d), String(prof * 0.62), '2', material, q),
    frente(`${id}Pega`, `${nome}: pega`, `${c(cx)} - ${d * 0.15}`, `${c(cz)} - ${d * 0.47}`, String(d * 0.3), String(d * 0.94), `${c(yTras)} - 2`, String(prof - 2), String(d * 0.1), '1.5', material, q),
    frente(`${id}Marca`, `${nome}: marca de posição`, `${c(cx)} - 1`, `${c(cz)} + ${d * 0.12}`, '2', String(d * 0.28), `${c(yTras)} - ${prof - 1}`, '1.4', '0.5', '0', marca, { ...q, ...FINO }),
  ];
}

/** Puxador tubular em U: sai da frente em `yFace`, corre a `dist` dela e volta. `de` e `ate` são os eixos dos dois apoios. */
export function puxador(id: string, nome: string, eixo: 'x' | 'z', de: Ex, ate: Ex, fixo: Ex, yFace: Ex, dist: Ex, d: Ex, material: string, extra: Extra = {}): Corpo {
  const p = (t: Ex, y: Ex): Ponto3 => (eixo === 'x' ? [t, y, fixo] : [fixo, y, t]);
  const fora = `${c(yFace)} - ${c(dist)}`;
  return corpoLivre(id, nome, {
    tipo: 'varredura', perfil: { tipo: 'circulo', diametro: d, segmentos: '16' },
    caminho: { pontos: [p(de, `${c(yFace)} + 1`), p(de, fora), p(ate, fora), p(ate, `${c(yFace)} + 1`)], raios: [`${c(d)} * 0.9`, `${c(d)} * 0.9`], segmentosPorCurva: '6' },
  }, ['0', '0', '0'], material, undefined, extra);
}

/** Pé regulável: sapata larga embaixo e haste até o gabinete (altura total `h`). */
export function peRegulavel(id: string, nome: string, cx: Ex, cy: Ex, h: Ex, d: Ex, material: string, extra: Extra = {}): Corpo {
  const r = `${c(d)} / 2`;
  return corpoLivre(id, nome, {
    tipo: 'revolucao', angulo: '360', segmentos: '20',
    perfil: { tipo: 'poligono', pontos: [['0', '0'], [`${r} - 2`, '0'], [r, '2'], [r, `min(8, ${c(h)} * 0.4)`], [`${r} * 0.55`, `min(11, ${c(h)} * 0.55)`], [`${r} * 0.55`, h], ['0', h]] },
  }, [cx, cy, '0'], material, undefined, { ...MEDIO, ...extra });
}

/** Quatro pés sob o gabinete, a `rx` e `ry` das quinas. */
export const quatroPes = (h: Ex, d: Ex, rx: Ex, ry: Ex, material: string): Corpo[] => ([
  ['peFE', 'Pé frontal esquerdo', rx, ry], ['peFD', 'Pé frontal direito', `L - ${c(rx)}`, ry],
  ['peTE', 'Pé traseiro esquerdo', rx, `P - ${c(ry)}`], ['peTD', 'Pé traseiro direito', `L - ${c(rx)}`, `P - ${c(ry)}`],
] as const).map(([id, nome, x, y]) => peRegulavel(id, nome, x, y, h, d, material));

/** Troca a forma 3D da família pelos corpos (a lista de peças fica igual) e põe o símbolo de planta. */
export function comForma(f: Familia, corpos: Corpo[], simbolos?: Simbolo2D[]): Familia {
  return { ...f, corpos, corposSubstituemPecas3d: true, ...(simbolos === undefined ? {} : { simbolos }) };
}
