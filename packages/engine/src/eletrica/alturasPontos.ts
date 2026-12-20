import { notaDe, type Familia, type Id, type Project } from '@hestia/model';

/*
 * Altura de instalação dos pontos elétricos de parede (ficha M51). A altura que o usuário vê (nota de projeto) é a cota do CENTRO do
 * ponto acima do piso do pavimento; a família guarda a base (`hInst`), então `hInst = centro − A / 2`. O programa só LÊ as notas: o
 * usuário decide cada ponto (nada aqui sugere posição).
 */

/** Altura pedida na inserção: a da nota do ponto, a de bancada (tecla Alt) ou a alta (tecla Shift). Só vale para tomadas. */
export type NivelAltura = 'padrao' | 'media' | 'alta';

/** Chave da nota de altura do ponto, ou `undefined` quando o ponto usa o `hInst` padrão da família (ex.: sensor de presença). */
export function chaveDeAltura(familiaId: string, tipoId: Id | null | undefined, nivel: NivelAltura = 'padrao'): string | undefined {
  if (/^fam_tomada/.test(familiaId)) {
    if (nivel === 'media') return 'altura.tomadaMedia';
    if (nivel === 'alta') return 'altura.tomadaAlta';
    if (familiaId === 'fam_tomada_especifica') {
      if (tipoId === 'ar_condicionado') return 'altura.tomadaArCondicionado';
      if (tipoId === 'forno') return 'altura.tomadaMedia';
    }
    return 'altura.tomadaBaixa';
  }
  if (/^fam_interruptor/.test(familiaId)) return 'altura.interruptor';
  if (/^fam_ponto_(tv|dados|telefone)/.test(familiaId)) return 'altura.pontoTv';
  return undefined;
}

/** Valor numérico (mm) de um parâmetro da família para o tipo: tipo, depois padrão do parâmetro, depois `reserva`. */
export function valorDaFamilia(f: Pick<Familia, 'tipos' | 'tipoPadrao' | 'parametros'>, tipoId: Id | null | undefined, parametro: string, reserva: number): number {
  const tipo = f.tipos.find((t) => t.id === (tipoId ?? f.tipoPadrao));
  const v = tipo?.valores[parametro] ?? f.parametros.find((x) => x.id === parametro)?.padrao;
  return typeof v === 'number' && Number.isFinite(v) ? v : reserva;
}

/**
 * Cota (mm) do CENTRO do ponto: a da nota quando o ponto tem uma; senão o centro que a família já traz (`hInst + A / 2`).
 * Nota ausente ou inválida cai no padrão da família (nunca devolve `NaN`).
 */
export function alturaDoCentro(p: Project, familia: Familia, tipoId: Id | null | undefined, nivel: NivelAltura = 'padrao'): number {
  const A = valorDaFamilia(familia, tipoId, 'A', 80);
  const chave = chaveDeAltura(familia.id, tipoId, nivel);
  const nota = chave === undefined ? Number.NaN : notaDe(p, chave);
  if (Number.isFinite(nota)) return nota;
  return valorDaFamilia(familia, tipoId, 'hInst', 300) + A / 2;
}

/** `hInst` (base, mm) que põe o centro do ponto na cota dada. Nunca negativo. */
export const hInstDoCentro = (centroMm: number, A: number): number => Math.max(0, centroMm - A / 2);
