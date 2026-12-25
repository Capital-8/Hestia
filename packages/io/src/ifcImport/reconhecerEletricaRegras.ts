import { familiaDaBiblioteca } from '@hestia/model';
import {
  PORTAS_POR_CLASSE,
  TABELA,
  TABELA_POR_CLASSE,
  familiaMemo,
  tipoDaFamilia,
  tipoDnMedido,
  valoresPadrao,
  type ContextoRegra,
  type MedidasReconhecimento,
  type ResultadoReconhecimento,
  type ValorReconhecimento,
} from './reconhecerEletricaRegrasTabela.ts';
import {
  alturaDeBruto,
  coletarEntrada,
  normalizarTexto,
  type PropriedadesReconhecimento,
  type TextosReconhecimento,
} from './reconhecerEletricaRegrasTexto.ts';

export * from './reconhecerEletricaRegrasTabela.ts';
export * from './reconhecerEletricaRegrasTexto.ts';

function resultadoSemCorrespondencia(): ResultadoReconhecimento {
  return { familyId: null, typeId: null, valores: {}, confianca: 'duvida', motivo: 'sem correspondência na tabela de elétrica' };
}

function resultadoPadraoDaClasse(classe: string, ctx: ContextoRegra): ResultadoReconhecimento {
  if (classe === 'IFCLIGHTFIXTURE') {
    const familia = familiaMemo('fam_luz_plafon');
    return {
      familyId: 'fam_luz_plafon',
      typeId: familia?.tipoPadrao ?? familia?.tipos[0]?.id ?? null,
      valores: {},
      confianca: 'duvida',
      motivo: 'luminária sem pista de família: plafon apenas sugerido',
    };
  }
  if (classe === 'IFCCABLECARRIERSEGMENT') {
    const familyId = 'fam_eletroduto_rigido';
    ctx.familiaId = familyId;
    const typeId = tipoDaFamilia(familyId, tipoDnMedido(ctx, 'dn20')) ?? 'dn20';
    const familia = familiaMemo(familyId);
    const valores = valorValidoNoTipo(familia, typeId, valoresPadrao(ctx, familyId, typeId));
    return { familyId, typeId, valores, confianca: 'certa', motivo: 'conduto elétrico pela classe IFC' };
  }
  return resultadoSemCorrespondencia();
}

/** Núcleo puro: classe IFC + PredefinedType + textos + propriedades + medidas → família/tipo sugeridos. */
export function reconhecer(
  classe: string,
  predefinedType?: string | null,
  textos?: TextosReconhecimento,
  propriedades?: PropriedadesReconhecimento,
  medidas?: MedidasReconhecimento,
): ResultadoReconhecimento {
  const classeUpper = String(classe ?? '').trim().toUpperCase();
  const pre = String(predefinedType ?? '').trim();
  const entrada = coletarEntrada(textos, propriedades);
  const porChave = entrada.porChave;
  const textosNorm = entrada.textos.map((t) => normalizarTexto(t));
  const preNorm = normalizarTexto(pre);
  const textoNorm = preNorm ? `${textosNorm.filter(Boolean).join(' ')} ${preNorm}`.trim() : textosNorm.filter(Boolean).join(' ');
  const textoComEspacos = ` ${textoNorm} `;
  const ctx: ContextoRegra = {
    classe: classeUpper,
    predefinedType: pre,
    texto: textoNorm,
    bruto: entrada.bruto,
    textos: entrada.textos,
    propriedades: porChave,
    porChave,
    medidas: medidas ?? {},
    alturaM: alturaDeBruto(entrada.bruto),
  };
  const regrasClasse = TABELA_POR_CLASSE.get(classeUpper);
  if (!regrasClasse) return resultadoSemCorrespondencia();
  const porta = PORTAS_POR_CLASSE.get(classeUpper);
  if (porta && !porta.test(textoNorm)) return resultadoPadraoDaClasse(classeUpper, ctx);

  for (const regra of regrasClasse) {
    if (regra.todos) {
      let todosOk = true;
      for (const re of regra.todos) {
        if (!re.test(textoNorm)) {
          todosOk = false;
          break;
        }
      }
      if (!todosOk) continue;
    }
    if (regra.termosBusca.length > 0) {
      let casa = false;
      for (const termo of regra.termosBusca) {
        if (textoComEspacos.includes(termo)) {
          casa = true;
          break;
        }
      }
      if (!casa) continue;
    }
    if (regra.algum) {
      let casa = false;
      for (const re of regra.algum) {
        // Padrões de forma/tipo curtos (`^spot$`) olham cada texto isolado; os demais olham o texto combinado.
        if (re.source.charCodeAt(0) === 94 && re.source.endsWith('$')) {
          if (re.test(preNorm) || textosNorm.some((t) => re.test(t))) {
            casa = true;
            break;
          }
        } else if (re.test(textoNorm)) {
          casa = true;
          break;
        }
      }
      if (!casa) continue;
    }
    const familyIdBruto = typeof regra.familyId === 'function' ? regra.familyId(ctx) : regra.familyId;
    if (!familyIdBruto) continue;
    const familyId = familyIdBruto;
    const familia = familiaMemo(familyId);
    if (!familia) continue;
    ctx.familiaId = familyId;
    const typeIdBruto = typeof regra.typeId === 'function' ? regra.typeId(ctx) : regra.typeId ?? familia.tipoPadrao ?? familia.tipos[0]?.id ?? null;
    const typeId = tipoDaFamilia(familyId, typeIdBruto);
    const confianca = typeof regra.confianca === 'function' ? regra.confianca(ctx) : regra.confianca ?? 'certa';
    const valores = { ...valoresPadrao(ctx, familyId, typeId ?? ''), ...(regra.valores?.(ctx) ?? {}) };
    return {
      familyId,
      typeId,
      valores: valorValidoNoTipo(familia, typeId, valores),
      confianca,
      motivo: regra.motivo,
    };
  }
  return { familyId: null, typeId: null, valores: {}, confianca: 'duvida', motivo: 'sem correspondência na tabela de elétrica' };
}

function valorValidoNoTipo(familia: ReturnType<typeof familiaDaBiblioteca>, typeId: string | null, valores: Record<string, ValorReconhecimento>): Record<string, ValorReconhecimento> {
  if (!familia) return {};
  const ids = new Set(familia.parametros.map((p) => p.id));
  const out: Record<string, ValorReconhecimento> = {};
  for (const [k, v] of Object.entries(valores)) {
    if (!ids.has(k)) continue;
    if (typeof v === 'number' && !Number.isFinite(v)) continue;
    out[k] = v;
  }
  void typeId;
  return out;
}

/** Tabela exportada para testes de completude (toda família/tipo citado tem de existir na biblioteca). */
export const TABELA_RECONHECIMENTO_ELETRICA: readonly {
  id: string;
  familyIdsFixos: readonly string[];
}[] = TABELA.map((r) => ({
  id: r.id,
  familyIdsFixos: typeof r.familyId === 'string' ? [r.familyId] : [],
}));
