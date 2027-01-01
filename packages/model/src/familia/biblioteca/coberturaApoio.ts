import type { Familia, Parametro, Tipo } from '../tipos.ts';
import type { Corpo, Ponto3 } from '../tiposCorpo.ts';
import type { DominioLigacao, FluxoLigacao, Ligacao } from '../tiposLigacao.ts';
import type { Simbolo2D, Verificacao } from '../tiposRepresentacao.ts';
import { nova } from './novosApoio.ts';

/*
 * Apoio dos equipamentos de cobertura e de entrada (solar térmico, fotovoltaico, recarga, portaria e vigilância). São aparelhos
 * comprados prontos: a família é só de corpos, sem peças, para não sair na lista de corte.
 *
 * Plano da água do telhado: parâmetro `incl` em graus. `s` sobe a água a partir da borda de baixo e `h` se afasta dela, na
 * perpendicular. A borda de baixo fica em y = 0 (o lado do beiral), na altura `hInst`; a cumeeira fica para +Y.
 */

/** Ponto do plano inclinado (x, subida `s`, afastamento `h`), em mm. */
export const noPlano = (x: string, s: string, h: string): Ponto3 => [
  x,
  `(${s}) * cos(incl) - (${h}) * sin(incl)`,
  `hInst + (${s}) * sin(incl) + (${h}) * cos(incl)`,
];

/** Extrusão perpendicular à água: u = x, v = subida. */
export const PERPENDICULAR: Ponto3 = ['incl', '0', '0'];
/** Extrusão ao longo de +X: u = subida, v = afastamento da água. */
export const AO_LONGO_DE_X: Ponto3 = ['90', '0 - incl', '90'];
/** Extrusão subindo a água: u = -x, v = afastamento da água. */
export const SUBINDO: Ponto3 = ['90 - incl', '0', '180'];

/** Ligação redonda com o nome do sistema que chega nela. */
export function ligacaoDe(id: string, nome: string, dominio: DominioLigacao, sistema: string, fluxo: FluxoLigacao, posicao: Ponto3, direcao: Ponto3, diametro: string, extra: Partial<Ligacao> = {}): Ligacao {
  return { id, nome, dominio, sistema, secao: 'redonda', posicao, direcao, diametro, fluxo, ...extra };
}

export interface DadosAparelho {
  id: string;
  nome: string;
  categoria: 'equipamento' | 'reservatorio' | 'dispositivo_eletrico';
  disciplina: 'hidrossanitario' | 'eletrico';
  descricao: string;
  hospedagem: 'nivel' | 'parede';
  parametros: Parametro[];
  corpos: Corpo[];
  ligacoes: Ligacao[];
  simbolos: Simbolo2D[];
  ifc: NonNullable<Familia['ifc']>;
  tipos: Tipo[];
  tipoPadrao: string;
  verificacoes?: Verificacao[];
}

/** Aparelho pronto: só corpos, ligações e símbolo; sem peças e sem conectores de móvel. */
export function familiaAparelho(d: DadosAparelho): Familia {
  const base = nova({
    id: d.id, nome: d.nome, categoria: d.categoria, disciplina: d.disciplina, descricao: d.descricao, hospedagem: d.hospedagem,
    parametros: d.parametros, pecas: [], conectores: [], tipos: d.tipos, tipoPadrao: d.tipoPadrao,
  });
  return { ...base, corpos: d.corpos, ligacoes: d.ligacoes, simbolos: d.simbolos, ifc: d.ifc, ...(d.verificacoes ? { verificacoes: d.verificacoes } : {}) };
}
