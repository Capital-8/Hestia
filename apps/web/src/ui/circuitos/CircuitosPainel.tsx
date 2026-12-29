import { consultarCircuitos, ehPontoEletrico } from '@hestia/model';
import { useMemo, useState, type ReactElement } from 'react';
import { editor, useProject } from '../../editor/controller.ts';
import { useT } from '../../editor/i18n.ts';
import { useUi } from '../../editor/state.ts';
import { CircuitosView, type AcoesCircuitos } from './CircuitosView.tsx';
import * as acao from './circuitosAcoes.ts';
import { comprimentosDosCircuitos } from './comprimentosMemo.ts';

/** Painel Circuitos (ficha C4): liga a vista aos comandos do projeto. Seleção do desenho = componentes a atribuir. */
export function CircuitosPainel(): ReactElement {
  const project = useProject();
  const { lang } = useT();
  const selecao = useUi((s) => s.selection);
  const [erro, setErro] = useState<string | null>(null);
  const [aviso, setAviso] = useState<string | null>(null);
  const consulta = useMemo(() => consultarCircuitos(project), [project]);
  const comprimentos = useMemo(() => comprimentosDosCircuitos(project, consulta.circuitos), [project, consulta]);
  const selecionados = selecao.filter((id) => ehPontoEletrico(project, project.elements[id])).length;
  const ignorados = selecao.filter((id) => project.elements[id] !== undefined && !ehPontoEletrico(project, project.elements[id])).length;
  const alvo = editor.store;

  const rodar = (fn: () => void): void => {
    setAviso(null);
    setErro(acao.tentarAcao(fn));
  };
  const acoes: AcoesCircuitos = {
    onNovo: () => rodar(() => void acao.novoCircuito(alvo)),
    onRenomear: (id, nome) => rodar(() => acao.renomear(alvo, id, nome)),
    onTipo: (id, tipo) => rodar(() => acao.mudarTipo(alvo, id, tipo)),
    onTensao: (id, tensao) => rodar(() => acao.mudarTensao(alvo, id, tensao)),
    onCor: (id, cor) => rodar(() => acao.mudarCor(alvo, id, cor)),
    onQuadro: (id, quadroId) => rodar(() => acao.mudarQuadro(alvo, id, quadroId)),
    onAtribuir: (id) =>
      rodar(() => {
        const r = acao.atribuirSelecionados(alvo, id, selecao, (cid) => acao.potenciaDePartida(alvo.project, cid, alvo.project.circuitosEletricos?.[id]?.tipo ?? 'iluminacao'));
        setAviso(acao.mensagemDeAtribuicao(r, lang));
      }),
    onApagar: (id) => rodar(() => acao.apagarCircuitoPorId(alvo, id)),
    onPotencia: (circuitoId, componenteId, potenciaVA, fator) => rodar(() => acao.definirPotencia(alvo, circuitoId, { componenteId, potenciaVA, ...(fator !== undefined ? { fator } : {}) })),
    onTirar: (componenteId) => rodar(() => acao.tirarPonto(alvo, componenteId)),
    onRenomearQuadro: (id, nome) => rodar(() => acao.renomearQuadro(alvo, id, nome)),
    onSelecionar: (id) => useUi.setState({ circuitoDestaque: id, moduloDestaque: null }),
  };
  return <CircuitosView consulta={consulta} selecionados={selecionados} ignorados={ignorados} erro={erro} aviso={aviso} acoes={acoes} comprimentos={comprimentos} />;
}
