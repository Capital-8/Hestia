import {
  barraLivreDasPecas,
  barramentosDoQuadro,
  chegadaDoQuadro,
  dimensoesMontagemDoQuadro,
  infoDoBarramento,
  lugaresDaBarraDeDistribuicao,
  ocupacaoDosModulos,
  trilhosDoQuadro,
  type Id,
  type ProjectStore,
} from '@hestia/model';
import { quadroDe } from '../quadroInteriorComum.ts';
import { atualizarBarramentoDoQuadro } from '../quadroInteriorAcoes.ts';

/** Leva a barra de distribuição recém-criada para o vão abaixo de quem a alimenta; sem lugar, fica onde nasceu. */
export function assentarNoVao(store: ProjectStore, quadroId: Id, barraId: string): void {
  const c = quadroDe(store, quadroId);
  const barra = barramentosDoQuadro(c).find((b) => b.id === barraId);
  if (!barra) return;
  const d = dimensoesMontagemDoQuadro(store.project, c);
  const fonte = (c.modulos ?? []).find((m) => (barra.origemDrId !== undefined ? m.id === barra.origemDrId : m.tipo === 'GERAL' || m.tipo === 'SECCIONADOR'));
  const trilho = fonte ? ocupacaoDosModulos(c.modulos ?? [], d).get(fonte.id)?.trilho : undefined;
  const trilhos = trilhosDoQuadro(store.project, c);
  // Sem trilhos gravados, a conferência do modelo usaria outras alturas: grava os que a janela e o 3D já desenham.
  if (!c.trilhosQuadro) store.exec({ type: 'setTrilhosQuadro', quadroId, trilhos });
  const comTrilhos = { ...c, trilhosQuadro: trilhos };
  const lugares = lugaresDaBarraDeDistribuicao(d.L, trilhos, barra.funcao, barra.terminais, chegadaDoQuadro(store.project, c).fases, trilho ?? 1);
  for (const lugar of lugares) {
    const nova = { ...barra, ...lugar };
    const caixa = infoDoBarramento(store.project, c, nova, trilhos).retangulo;
    const sobreOutra = barramentosDoQuadro(c).some((o) => {
      if (o.id === barraId) return false;
      const r = infoDoBarramento(store.project, c, o, trilhos).retangulo;
      return r.x < caixa.x + caixa.largura && caixa.x < r.x + r.largura && r.z < caixa.z + caixa.altura && caixa.z < r.z + r.altura;
    });
    if (sobreOutra || !barraLivreDasPecas(store.project, comTrilhos, nova)) continue;
    if (atualizarBarramentoDoQuadro(store, quadroId, barraId, lugar).ok) return;
  }
}
