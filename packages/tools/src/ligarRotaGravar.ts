import { avaliarEncontro, dominioDaFamiliaDeTubo, trechoDeTubo, type PontoSegmento, type RegrasConexao } from '@hestia/engine';
import { isComponent, newId, type Component, type Id, type Project } from '@hestia/model';
import { dominioDaPorta, ehFamiliaDeTrechoDeTubo, temConexoes, type ContextoTraco } from './tuboApoio.ts';
import { aparar, derivarNoMeio, garantirFamilias, inserirConexao, type Aparo } from './tuboDerivacao.ts';
import { extremosDoTubo, type PontoTubo } from './tuboGeometria.ts';
import { type PassoDoPlano } from './tuboPegadoresPlano.ts';
import { encaixarDnNaPorta } from './tuboEncaixeDn.ts';
import { type Verificacao } from './tuboRota.ts';

/*
 * Gravação pura da rota escolhida em `ligarRota.ts`: cria cada trecho verificado com as conexões, derivações e
 * aparos de bolsa dentro da transação única do `aplicarPlanoTrecho`.
 */

function ligarPontaDoPlano(
  env: Parameters<PassoDoPlano>[0],
  ctx: ContextoTraco,
  id: Id,
  ponta: 'a' | 'b',
  pt: PontoTubo,
  novo: { a: PontoSegmento; b: PontoSegmento; dn: number },
  regras: RegrasConexao | null,
  luvaEmLinha: boolean,
  aparos: Aparo[],
  avisos: string[],
): void {
  const projeto = env.project();
  const minha = ponta === 'a' ? ctx.pontas.inicio.id : ctx.pontas.fim.id;
  const meuDominio = ctx.pontas.inicio.dominio;
  if (pt.derivacao) {
    if (regras) derivarNoMeio(env, ctx, id, minha, ponta, pt, novo, regras, aparos, avisos);
    return;
  }
  if (!pt.alvo) return;
  const dominioAlvo = dominioDaPorta(projeto, pt.alvo.componentId, pt.alvo.ligacaoId);
  if (dominioAlvo !== null && dominioAlvo !== meuDominio) return;
  const direto = (): void => env.exec({ type: 'connectComponents', a: id, ligacaoA: minha, b: pt.alvo!.componentId, ligacaoB: pt.alvo!.ligacaoId });
  if (pt.emenda === 'sem_peca') {
    direto();
    return;
  }
  const outro = projeto.elements[pt.alvo.componentId];
  const outroFam = isComponent(outro) ? projeto.componentFamilies?.[outro.familyId] : undefined;
  const domOutro = isComponent(outro) ? (dominioDaFamiliaDeTubo(outro.familyId, projeto) ?? dominioAlvo) : null;
  const mesmoSistema = isComponent(outro) && (domOutro === null ? outro.familyId === ctx.familia.id : domOutro === meuDominio);
  const ext = mesmoSistema && outroFam !== undefined && ehFamiliaDeTrechoDeTubo(outroFam) ? extremosDoTubo(projeto, outro) : null;
  if (!ext || !regras) {
    const enc = encaixarDnNaPorta(env, id, minha, { componenteId: pt.alvo.componentId, ligacaoId: pt.alvo.ligacaoId });
    if (enc.tratado) {
      if (enc.aviso) avisos.push(enc.aviso);
      return;
    }
    return direto();
  }
  const domReg = domOutro ?? undefined;
  const r = avaliarEncontro(
    { a: ext.a, b: ext.b, dn: ext.dn, ...(domReg ? { dominio: domReg } : {}) },
    pt.alvo.ligacaoId === ext.idA ? 'a' : 'b',
    { a: novo.a, b: novo.b, dn: novo.dn, dominio: meuDominio },
    ponta,
    regras,
    projeto.componentFamilies,
  );
  if (r.aviso) avisos.push(r.aviso);
  if (!r.conexao) return temConexoes(projeto, regras) ? undefined : direto();
  if (pt.emenda === 'bolsa_direta' || (r.conexao.tipo === 'luva' && !luvaEmLinha && pt.emenda !== 'luva')) return direto();
  const alvos = [{ componentId: pt.alvo.componentId, ligacaoId: pt.alvo.ligacaoId }, { componentId: id, ligacaoId: minha }];
  const pos = inserirConexao(env, r.conexao, pt.xyz, alvos, avisos, 1);
  if (!pos) return direto();
  const rc = pt.emenda === 'luva' || r.conexao.tipo === 'luva' ? pos.recuosComSinal : pos.recuos;
  aparos.push({ id: pt.alvo.componentId, ponta: pt.alvo.ligacaoId === ext.idA ? 'a' : 'b', recuo: rc[0] ?? 0 }, { id, ponta, recuo: rc[1] ?? 0 });
}

/** Passo gravável da alternativa verificada: insere trechos, conexões e derivações no projeto. */
export function passoDaVerificacao(
  ctx: ContextoTraco,
  levelId: Id,
  regras: RegrasConexao | null,
  dn: number,
  v: Verificacao,
  luvaEmLinha: boolean,
): PassoDoPlano {
  return (env, avisos) => {
    const cadeia = v.cadeia.filter((c): c is Component => c !== null);
    if (cadeia.length === 0 || cadeia.length !== v.cadeia.length) return false;
    const { pts } = v;
    const dns = v.dns ?? pts.slice(1).map(() => dn);
    garantirFamilias(env, ctx, regras, true);
    const aparos: Aparo[] = [];
    const criados = cadeia.map((_base, k) => {
      const de = (v.trechos?.[k]?.de ?? pts[k]) as PontoTubo;
      const para = (v.trechos?.[k]?.para ?? pts[k + 1]) as PontoTubo;
      const atualizado = trechoDeTubo(de.xyz, para.xyz, ctx.familia, dns[k] as number, { id: newId('cm'), levelId });
      if (!atualizado) return null;
      env.exec({ type: 'addComponent', component: atualizado });
      return { comp: atualizado, de, para, dn: dns[k] as number };
    });
    if (criados.some((x) => x === null)) return false;
    criados.forEach((item, k) => {
      if (!item) return;
      const ant = criados[k - 1];
      const dePt: PontoTubo = ant
        ? { xyz: item.de.xyz, alvo: { componentId: ant.comp.id, ligacaoId: ctx.pontas.fim.id }, ...(pts[k]?.emenda ? { emenda: pts[k]?.emenda } : {}) }
        : item.de;
      const novo = { a: item.de.xyz, b: item.para.xyz, dn: item.dn };
      ligarPontaDoPlano(env, ctx, item.comp.id, 'a', dePt, novo, regras, luvaEmLinha, aparos, avisos);
      if (k === criados.length - 1) ligarPontaDoPlano(env, ctx, item.comp.id, 'b', item.para, novo, regras, luvaEmLinha, aparos, avisos);
    });
    for (const ap of [...aparos].sort((x, y) => y.recuo - x.recuo)) aparar(env, ap.id, ap.ponta, ap.recuo, avisos);
    return true;
  };
}

/** Ambiente mínimo somente para ensaio puro via `ensaiarPlano` sem efeitos externos. */
export function ambienteEnsaioRota(p: Project): {
  project: () => Project;
  exec: () => void;
  transaction: (_l: string, fn: () => void) => void;
  say: () => void;
  done: () => void;
  levelId: () => Id;
  selection: () => Id[];
  setSelection: () => void;
  gridStep: () => number;
  metersPerPixel: () => number;
  options: () => never;
} {
  return {
    project: () => p,
    exec: () => {},
    transaction: (_l, fn) => fn(),
    say: () => {},
    done: () => {},
    levelId: () => p.levels[0]?.id ?? 'lv_0',
    selection: () => [],
    setSelection: () => {},
    gridStep: () => 0.1,
    metersPerPixel: () => 0.01,
    options: () => ({} as never),
  };
}
