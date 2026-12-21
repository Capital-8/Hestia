import {
  apoiosIntermediariosDaViga,
  beamLength,
  comEstriboNoVao,
  comNegativaNoApoio,
  comReforcoPositivoNoVao,
  conferirNegativas,
  espacamentoDoEstriboNoVao,
  findBeamType,
  isBeam,
  negativaSugerida,
  reconciliarNegativas,
  reforcoPositivoDoVao,
  vaosDaViga,
  type ApoioIntermediarioViga,
  type ArmaduraDef,
  type Beam,
  type Id,
  type NegativaApoio,
  type Project,
  type ProjectStore,
  type SituacaoNegativa,
  type VaoViga,
} from '@hestia/model';

/** Linha do painel "Vãos e apoios": um apoio intermediário com a negativa lançada sobre ele (ou nenhuma). */
export interface LinhaApoio {
  apoio: ApoioIntermediarioViga;
  negativa: NegativaApoio | null;
  situacao: SituacaoNegativa | null;
  /** Valores de partida (1/4 do vão adjacente de cada lado) para o botão de lançar. */
  sugerida: NegativaApoio;
}

export interface LinhaVao {
  vao: VaoViga;
  estriboCm: number | null;
  positiva: { quantidade: number; bitolaMm: number } | null;
}

export interface DadosVaosApoios {
  beam: Beam;
  comprimentoM: number;
  apoios: LinhaApoio[];
  vaos: LinhaVao[];
  /** Negativas cujo apoio não existe mais (removido): aparecem para o usuário apagar. */
  orfas: NegativaApoio[];
}

const regrasBase = (project: Project, beam: Beam): ArmaduraDef[] => {
  const tipo = findBeamType(project, beam.typeId) as { armadura?: ArmaduraDef[] };
  return (beam.armadura ?? tipo.armadura ?? []) as ArmaduraDef[];
};

/** Dados do painel: apoios intermediários (pilar ou viga de apoio), vãos derivados e o que já foi lançado em cada um. */
export function dadosVaosApoios(project: Project, beamId: Id): DadosVaosApoios | null {
  const beam = project.elements[beamId];
  if (!beam || !isBeam(beam)) return null;
  const apoios = apoiosIntermediariosDaViga(project, beam);
  const conferidas = conferirNegativas(beam, apoios);
  const regras = regrasBase(project, beam);
  const L = beamLength(beam);
  const estribo = regras.find((r) => r.papel === 'estribo' && !r.observacao);
  return {
    beam,
    comprimentoM: L,
    apoios: apoios.map((apoio, i) => {
      const c = conferidas.find((x) => x.apoio?.id === apoio.id);
      return { apoio, negativa: c?.negativa ?? null, situacao: c?.situacao ?? null, sugerida: negativaSugerida(beam, apoios, i) };
    }),
    vaos: vaosDaViga(beam, apoios).map((vao) => {
      const p = reforcoPositivoDoVao(regras, vao);
      return {
        vao,
        estriboCm: estribo ? (espacamentoDoEstriboNoVao(estribo, vao.de, vao.ate) ?? null) : null,
        positiva: p ? { quantidade: p.quantidade ?? 0, bitolaMm: p.bitolaMm ?? 0 } : null,
      };
    }),
    orfas: conferidas.filter((c) => c.situacao === 'apoio-removido').map((c) => c.negativa),
  };
}

const arred5 = (m: number): number => Math.max(0, Math.round(m * 20) / 20);

/** Lança, altera (com `patch`) ou remove (`null`) a negativa de um apoio; um passo de desfazer. */
export function editarNegativaDoApoio(store: ProjectStore, beamId: Id, apoio: Pick<ApoioIntermediarioViga, 'id' | 's'> & Partial<ApoioIntermediarioViga>, patch: Partial<NegativaApoio> | 'sugerida' | null, rotulo = 'negativa'): boolean {
  const project = store.project;
  const beam = project.elements[beamId];
  if (!beam || !isBeam(beam)) return false;
  const apoios = apoiosIntermediariosDaViga(project, beam);
  const idx = apoios.findIndex((a) => a.id === apoio.id);
  const atual = (beam.negativasApoio ?? []).find((n) => (n.apoioId ? n.apoioId === apoio.id : Math.abs(n.s - apoio.s) <= 0.05)) ?? null;
  let nova: NegativaApoio | null;
  if (patch === null) nova = null;
  else if (patch === 'sugerida') nova = idx >= 0 ? negativaSugerida(beam, apoios, idx) : null;
  else {
    const base = atual ?? (idx >= 0 ? negativaSugerida(beam, apoios, idx) : null);
    if (!base) return false;
    nova = {
      ...base,
      ...patch,
      quantidade: Math.max(1, Math.round(patch.quantidade ?? base.quantidade)),
      bitolaMm: patch.bitolaMm !== undefined && patch.bitolaMm > 0 ? patch.bitolaMm : base.bitolaMm,
      esquerdaM: arred5(patch.esquerdaM ?? base.esquerdaM),
      direitaM: arred5(patch.direitaM ?? base.direitaM),
    };
  }
  const lista = comNegativaNoApoio(beam.negativasApoio, apoio, nova);
  store.exec({ type: 'updateElements', ids: [beamId], patch: { negativasApoio: lista.length > 0 ? lista : undefined } as never }, rotulo);
  return true;
}

/** Remove as negativas de apoios que não existem mais e leva ao novo ponto as de apoio movido. */
export function reconciliarNegativasDaViga(store: ProjectStore, beamId: Id, rotulo = 'negativa'): void {
  const project = store.project;
  const beam = project.elements[beamId];
  if (!beam || !isBeam(beam) || !beam.negativasApoio) return;
  const lista = reconciliarNegativas(beam, apoiosIntermediariosDaViga(project, beam));
  store.exec({ type: 'updateElements', ids: [beamId], patch: { negativasApoio: lista.length > 0 ? lista : undefined } as never }, rotulo);
}

/** Espaçamento do estribo só neste vão (zona própria); a armadura do tipo é copiada para a viga na primeira edição. */
export function editarEstriboDoVao(store: ProjectStore, beamId: Id, vao: Pick<VaoViga, 'de' | 'ate'>, espacamentoCm: number, rotulo = 'estribo'): boolean {
  const project = store.project;
  const beam = project.elements[beamId];
  if (!beam || !isBeam(beam) || !(espacamentoCm > 0)) return false;
  const regras = comEstriboNoVao(regrasBase(project, beam), vao, espacamentoCm, beamLength(beam));
  store.exec({ type: 'updateElements', ids: [beamId], patch: { armadura: regras } as never }, rotulo);
  return true;
}

/** Reforço positivo só neste vão (barras inferiores entre os apoios); quantidade 0 remove. */
export function editarPositivaDoVao(store: ProjectStore, beamId: Id, vao: Pick<VaoViga, 'de' | 'ate'>, quantidade: number, bitolaMm: number, rotulo = 'positiva'): boolean {
  const project = store.project;
  const beam = project.elements[beamId];
  if (!beam || !isBeam(beam)) return false;
  const regras = comReforcoPositivoNoVao(regrasBase(project, beam), vao, quantidade, bitolaMm);
  store.exec({ type: 'updateElements', ids: [beamId], patch: { armadura: regras } as never }, rotulo);
  return true;
}
