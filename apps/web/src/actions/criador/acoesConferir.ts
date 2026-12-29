/** Ações de conferir o móvel e de achar a superfície de uma parte (para encostar outra nela). */

import { ActionError, type ActionDef, type ActionResult, type JsonValue, type ParamSchema } from '@hestia/action-api';
import { lerProjeto, numeroOpcional, texto, textoOpcional } from '../content/common.ts';
import { lerFamilia } from './apoio.ts';
import { conferir } from './conferir.ts';
import { solidosDe } from './geometria.ts';
import { malhaMm, naSuperficie } from './malha.ts';

const ID: ParamSchema = { type: 'string', minLength: 1, maxLength: 64 };

const LADOS = { baixo: [2, 'menor'], cima: [2, 'maior'], frente: [1, 'menor'], tras: [1, 'maior'], esq: [0, 'menor'], dir: [0, 'maior'] } as const;

export const conferirActions: readonly ActionDef[] = [
  {
    id: 'criador.conferir',
    group: 'query',
    title: { pt: 'Conferir o móvel', en: 'Check the furniture' },
    description: {
      pt: 'Conferência numérica: peça solta, peça atravessando outra, apoio pequeno, medida total, triângulos e material. Chame depois de montar e corrija o que vier em "avisos". "intencionais": pares de ids que se cruzam de propósito. "ligacoes": true devolve cada par ligado com a penetração ou a folga em mm.',
      en: 'Numeric check: loose or crossing parts, weak support, overall size, triangle count and materials.',
    },
    params: { type: 'object', properties: { familiaId: ID, toleranciaMm: { type: 'number' }, intencionais: { type: 'array' }, ligacoes: { type: 'boolean' } }, required: ['familiaId'], additionalProperties: false },
    headless: true,
    mutates: false,
    run(ctx, params): ActionResult {
      const f = lerFamilia(ctx, params.familiaId);
      const toleranciaMm = numeroOpcional(params.toleranciaMm, 'toleranciaMm');
      const intencionais = Array.isArray(params.intencionais) ? (params.intencionais.filter(Array.isArray) as string[][]) : [];
      const r = conferir(f, { ...(toleranciaMm === undefined ? {} : { toleranciaMm }), intencionais, medirLigacoes: params.ligacoes === true, materiaisProjeto: lerProjeto(ctx).materials ?? {} });
      return { result: JSON.parse(JSON.stringify({ familiaId: f.id, aprovado: r.avisos.length === 0, ...r })) as JsonValue };
    },
  },
  {
    id: 'criador.superficie',
    group: 'query',
    title: { pt: 'Achar a superfície de uma parte', en: 'Find a part surface' },
    description: {
      pt: 'Onde fica a superfície de um corpo ou peça ("ref") vista de um "lado" (baixo, cima, frente, tras, esq, dir), nos "pontos" dados pelas outras duas coordenadas na ordem x,y,z (baixo/cima: [x,y]; frente/tras: [x,z]; esq/dir: [y,z]). Devolve [x,y,z] ou null. Serve para encostar pés, fixações e almofadas em superfícies curvas.',
      en: 'Surface position of a body seen from one side, at the given points. Use it to attach parts to curved surfaces.',
    },
    params: {
      type: 'object',
      properties: { familiaId: ID, ref: ID, lado: { type: 'string', enum: Object.keys(LADOS) }, pontos: { type: 'array' } },
      required: ['familiaId', 'ref', 'lado', 'pontos'],
      additionalProperties: false,
    },
    headless: true,
    mutates: false,
    run(ctx, params): ActionResult {
      const f = lerFamilia(ctx, params.familiaId);
      const ref = texto(params.ref, 'ref');
      const lado = textoOpcional(params.lado, 'lado') as keyof typeof LADOS;
      const [eixo, sentido] = LADOS[lado];
      const malhas = solidosDe(f).solidos.filter((s) => s.id === ref).map(malhaMm);
      if (malhas.length === 0) throw new ActionError('not_found', `corpo ou peça "${ref}" não existe. Consulte criador.ler.`);
      const pontos = (params.pontos as JsonValue[]).map((p, i) => {
        if (!Array.isArray(p) || p.length !== 2 || !p.every((n) => typeof n === 'number')) {
          throw new ActionError('invalid_params', `pontos[${i}] precisa ter 2 números em mm`);
        }
        const [a, b] = p as [number, number];
        const valores = malhas.map((m) => naSuperficie(m, eixo, sentido, a, b)).filter((v): v is number => v !== null);
        if (valores.length === 0) return null;
        const v = Math.round((sentido === 'menor' ? Math.min(...valores) : Math.max(...valores)) * 10) / 10;
        const xyz = [a, b];
        xyz.splice(eixo, 0, v);
        return xyz;
      });
      return { result: { pontos } };
    },
  },
];
