import type { Corpo, Deformador, EixoGeometrico, Espelho, Familia, Matriz, Peca } from '@hestia/model';
import {
  adicionarDeformador,
  adicionarMatriz,
  ativarEspelho,
  definirEspelho,
  definirMatriz,
  definirPontoGrade,
  editarDeformador,
  removerDeformador,
  somarDeslocamento,
  type AlvoTransformacao,
} from '@hestia/model';
import { useState, type ReactElement } from 'react';
import { useT, type Dict } from '../../editor/i18n.ts';
import { Abas, Alternar, Aviso, Botao, CampoTexto, Dica, LinhaCampo, Lista, Secao } from '../kit/index.ts';
import { useCorpoSel } from './familiaCorpo.ts';
import { useFamilia, type AbaTransformar } from './familiaStore.ts';
import { FamiliaGradeTela } from './FamiliaGradeTela.tsx';
import type { PlanoGrade } from './gradeArrasto.ts';
import './familiaTransformar.css';

/*
 * Abas "Deformar" e "Repetir/espelhar" do editor de móveis (0.2.9, etapa B). Tudo é fórmula de texto: o painel grava no
 * modelo e a resolução refaz o móvel. Os campos usam SÓ o kit (Lista, CampoTexto, Botao, Secao, Abas), sem controle nativo.
 */

const EIXOS: ReadonlyArray<{ valor: EixoGeometrico; rotulo: string }> = [
  { valor: 'x', rotulo: 'X' },
  { valor: 'y', rotulo: 'Y' },
  { valor: 'z', rotulo: 'Z' },
];

const TIPOS_DEFORMADOR_UI: ReadonlyArray<{ valor: Deformador['tipo']; rotulo: keyof Dict }> = [
  { valor: 'curvar', rotulo: 'fam_tr_curvar' },
  { valor: 'afunilar', rotulo: 'fam_tr_afunilar' },
  { valor: 'torcer', rotulo: 'fam_tr_torcer' },
  { valor: 'inflar', rotulo: 'fam_tr_inflar' },
  { valor: 'grade', rotulo: 'fam_tr_grade' },
];

const TIPOS_MATRIZ_UI: ReadonlyArray<{ valor: Matriz['tipo']; rotulo: keyof Dict }> = [
  { valor: 'linear', rotulo: 'fam_tr_matriz_linear' },
  { valor: 'circular', rotulo: 'fam_tr_matriz_circular' },
  { valor: 'curva', rotulo: 'fam_tr_matriz_curva' },
];

/** Texto de uma expressão em mm; o campo aceita fórmula. */
function texto(v: string | undefined): string {
  return v ?? '';
}

/** Ponto de uma grade 3×3×3 editado na interface. */
function PontoGrade({ rotulo, ponto, valores, aoMudar }: {
  rotulo: string;
  ponto: number;
  valores: [string, string, string];
  aoMudar: (ponto: number, eixo: 0 | 1 | 2, valor: string) => void;
}): ReactElement {
  const { t } = useT();
  return (
    <div className="fam-tr-ponto">
      <span className="fam-tr-ponto-rot">{rotulo}</span>
      {([0, 1, 2] as const).map((eixo) => (
        <label key={eixo} className="fam-tr-ponto-campo">
          <span>{t(eixo === 0 ? 'fam_tr_ponto_x' : eixo === 1 ? 'fam_tr_ponto_y' : 'fam_tr_ponto_z')}</span>
          <CampoTexto value={valores[eixo]} onCommit={(v) => aoMudar(ponto, eixo, v)} />
        </label>
      ))}
    </div>
  );
}

export interface FamiliaTransformarPainelProps {
  /** Família para renderização estática/teste; ausente = a do editor. */
  familia?: Familia;
  /** Seleção para renderização estática/teste; só vale com `familia`. */
  alvo?: AlvoTransformacao | null;
  /** Aba para renderização estática/teste; ausente = a do editor. */
  aba?: AbaTransformar;
}

export function FamiliaTransformarPainel(props: FamiliaTransformarPainelProps = {}): ReactElement | null {
  const { t } = useT();
  const familiaLoja = useFamilia((s) => s.historico.atual);
  const selLoja = useFamilia((s) => s.sel);
  const corpoSelLoja = useCorpoSel((s) => s.id);
  const abaLoja = useFamilia((s) => s.abaTransformar);
  const [novoTipo, setNovoTipo] = useState<Deformador['tipo']>('curvar');
  const [novoMatriz, setNovoMatriz] = useState<Matriz['tipo']>('linear');
  const [novoEspelho, setNovoEspelho] = useState<EixoGeometrico>('x');
  const [camada, setCamada] = useState(0);
  const [planoGrade, setPlanoGrade] = useState<PlanoGrade>('xy');
  const [erro, setErro] = useState<string | null>(null);
  const familia = props.familia ?? familiaLoja;
  const aba = props.aba ?? abaLoja;
  const sel = props.familia !== undefined ? null : selLoja;
  const corpoSel = props.familia !== undefined ? null : corpoSelLoja;

  const alvo: AlvoTransformacao | null = props.familia !== undefined
    ? (props.alvo ?? null)
    : corpoSel !== null && sel === null
      ? { tipo: 'corpo', id: corpoSel }
      : sel !== null ? { tipo: 'peca', id: sel } : null;
  if (alvo === null) return null;
  const item: Peca | Corpo | undefined = alvo.tipo === 'peca'
    ? familia.pecas.find((p) => p.id === alvo.id)
    : familia.corpos?.find((c) => c.id === alvo.id);
  if (item === undefined) return null;

  const executar = (rotulo: string, receita: (f: Familia) => string | null): void => {
    setErro(useFamilia.getState().executar(rotulo, receita));
  };
  const deformar = item.deformar ?? [];
  const matriz = item.matriz;
  const espelho = item.espelho;

  const mudar = (k: number, patch: Record<string, unknown>): void =>
    executar('Editar deformador', (f) => editarDeformador(f, alvo, k, patch));

  const mudarMatriz = (patch: Partial<Matriz>): void => {
    if (matriz === undefined) return;
    executar('Editar matriz', (f) => definirMatriz(f, alvo, { ...matriz, ...patch } as Matriz));
  };

  const mudarEspelho = (patch: Partial<Espelho>): void => {
    if (espelho === undefined) return;
    executar('Editar espelho', (f) => definirEspelho(f, alvo, { ...espelho, ...patch }));
  };

  const painelDeformar = (
    <>
      <Secao titulo={t('fam_tr_deformadores')}>
        {deformar.length === 0 && <Dica>{t('fam_tr_sem_deformador')}</Dica>}
        {deformar.map((d, k) => {
          const rotulo = t(TIPOS_DEFORMADOR_UI.find((x) => x.valor === d.tipo)?.rotulo ?? 'fam_tr_grade');          return (
            <Secao key={k} titulo={`${rotulo} ${k + 1}`} acoes={<Botao variante="small" onClick={() => executar('Remover deformador', (f) => removerDeformador(f, alvo, k))}>{t('fam_tr_remover')}</Botao>}>
              {d.tipo !== 'grade' && (
                <LinhaCampo rotulo={t('fam_tr_eixo')}>
                  {(id) => <Lista id={id} value={d.eixo} opcoes={EIXOS} onChange={(v) => mudar(k, { eixo: v })} ariaLabel={t('fam_tr_eixo')} />}
                </LinhaCampo>
              )}
              {d.tipo === 'curvar' && (
                <>
                  <LinhaCampo rotulo={t('fam_tr_para')}>
                    {(id) => <Lista id={id} value={d.para ?? 'x'} opcoes={EIXOS} onChange={(v) => mudar(k, { para: v })} ariaLabel={t('fam_tr_para')} />}
                  </LinhaCampo>
                  <LinhaCampo rotulo={t('fam_tr_angulo')}>
                    {(id) => <CampoTexto id={id} value={d.angulo} onCommit={(v) => mudar(k, { angulo: v })} />}
                  </LinhaCampo>
                </>
              )}
              {d.tipo === 'afunilar' && (
                <LinhaCampo rotulo={t('fam_tr_escala')}>
                  {(id) => <CampoTexto id={id} value={d.escala} onCommit={(v) => mudar(k, { escala: v })} />}
                </LinhaCampo>
              )}
              {d.tipo === 'torcer' && (
                <LinhaCampo rotulo={t('fam_tr_angulo')}>
                  {(id) => <CampoTexto id={id} value={d.angulo} onCommit={(v) => mudar(k, { angulo: v })} />}
                </LinhaCampo>
              )}
              {d.tipo === 'inflar' && (
                <LinhaCampo rotulo={t('fam_tr_distancia')}>
                  {(id) => <CampoTexto id={id} value={d.distancia} onCommit={(v) => mudar(k, { distancia: v })} />}
                </LinhaCampo>
              )}
              {d.tipo === 'grade' && (
                <>
                  <Dica>{t('fam_tr_grade_dica')}</Dica>
                  <LinhaCampo rotulo={t('fam_tr_grade_camada')}>
                    {(id) => (
                      <Lista
                        id={id}
                        value={String(camada)}
                        opcoes={[0, 1, 2].map((n) => ({ valor: String(n), rotulo: String(n + 1) }))}
                        onChange={(v) => setCamada(Number(v))}
                        ariaLabel={t('fam_tr_grade_camada')}
                      />
                    )}
                  </LinhaCampo>
                  <LinhaCampo rotulo={t('fam_tr_tipo')}>
                    {(id) => (
                      <Lista
                        id={id}
                        value={planoGrade}
                        opcoes={[{ valor: 'xy', rotulo: 'X/Y' }, { valor: 'xz', rotulo: 'X/Z' }, { valor: 'yz', rotulo: 'Y/Z' }]}
                        onChange={(v) => setPlanoGrade(v as PlanoGrade)}
                        ariaLabel={t('fam_tr_tipo')}
                      />
                    )}
                  </LinhaCampo>
                  <FamiliaGradeTela
                    divisoes={[3, 3, 3]}
                    camada={camada}
                    plano={planoGrade}
                    pontos={d.pontos ?? []}
                    aoArrastar={(indice, delta) => {
                      const atual = (d.pontos ?? [])[indice] ?? ['0', '0', '0'];
                      const novo: [string, string, string] = [
                        somarDeslocamento(atual[0] ?? '0', delta[0]),
                        somarDeslocamento(atual[1] ?? '0', delta[1]),
                        somarDeslocamento(atual[2] ?? '0', delta[2]),
                      ];
                      executar('Mover ponto da grade', (f) => definirPontoGrade(f, alvo, k, indice, novo));
                    }}
                  />
                  <div className="fam-tr-grade">
                    {Array.from({ length: 9 }, (_, j) => {
                      const ponto = j + 9 * camada;
                      const atual = (d.pontos ?? [])[ponto] ?? ['0', '0', '0'];
                      return (
                        <PontoGrade
                          key={ponto}
                          rotulo={t('fam_tr_grade_ponto', { n: ponto + 1 })}
                          ponto={ponto}
                          valores={atual}
                          aoMudar={(p, eixo, valor) => {
                            const pontos = [...(d.pontos ?? [])];
                            const base = pontos[p] ?? ['0', '0', '0'];
                            const novo: [string, string, string] = [base[0] ?? '0', base[1] ?? '0', base[2] ?? '0'];
                            novo[eixo] = valor;
                            executar('Mover ponto da grade', (f) => definirPontoGrade(f, alvo, k, p, novo));
                          }}
                        />
                      );
                    })}
                  </div>
                </>
              )}
            </Secao>
          );
        })}
        <div className="fam-tr-add">
          <Lista
            value={novoTipo}
            opcoes={TIPOS_DEFORMADOR_UI.map((x) => ({ valor: x.valor, rotulo: t(x.rotulo) }))}
            onChange={(v) => setNovoTipo(v as Deformador['tipo'])}
            ariaLabel={t('fam_tr_tipo')}
          />
          <Botao variante="small" onClick={() => executar('Adicionar deformador', (f) => adicionarDeformador(f, alvo, novoTipo))}>{t('fam_tr_adicionar')}</Botao>
        </div>
      </Secao>
    </>
  );

  const painelRepetir = (
    <>
      <Secao titulo={t('fam_tr_matriz')}>
        {matriz === undefined ? (
          <>
            <Dica>{t('fam_tr_sem_matriz')}</Dica>
            <div className="fam-tr-add">
              <Lista
                value={novoMatriz}
                opcoes={TIPOS_MATRIZ_UI.map((x) => ({ valor: x.valor, rotulo: t(x.rotulo) }))}
                onChange={(v) => setNovoMatriz(v as Matriz['tipo'])}
                ariaLabel={t('fam_tr_tipo')}
              />
              <Botao variante="small" onClick={() => executar('Criar matriz', (f) => adicionarMatriz(f, alvo, novoMatriz))}>{t('fam_tr_criar_matriz')}</Botao>
            </div>
          </>
        ) : (
          <>
            <LinhaCampo rotulo={t('fam_tr_tipo')}>
              {(id) => (
                <Lista
                  id={id}
                  value={matriz.tipo}
                  opcoes={TIPOS_MATRIZ_UI.map((x) => ({ valor: x.valor, rotulo: t(x.rotulo) }))}
                  onChange={(v) => executar('Trocar matriz', (f) => adicionarMatriz(f, alvo, v as Matriz['tipo']))}
                  ariaLabel={t('fam_tr_tipo')}
                />
              )}
            </LinhaCampo>
            <LinhaCampo rotulo={t('fam_tr_quantidade')}>
              {(id) => <CampoTexto id={id} value={matriz.quantidade} onCommit={(v) => mudarMatriz({ quantidade: v } as Partial<Matriz>)} />}
            </LinhaCampo>
            {matriz.tipo === 'linear' && (
              <LinhaCampo rotulo={t('fam_tr_passo')}>
                {() => (
                  <div className="fam-tr-triplo">
                    {([0, 1, 2] as const).map((i) => (
                      <CampoTexto key={i} value={matriz.passo[i] ?? '0'} ariaLabel={`${t('fam_tr_passo')} ${EIXOS[i]!.rotulo}`} onCommit={(v) => {
                        const passo: [string, string, string] = [matriz.passo[0], matriz.passo[1], matriz.passo[2]];
                        passo[i] = v;
                        mudarMatriz({ passo } as Partial<Matriz>);
                      }} />
                    ))}
                  </div>
                )}
              </LinhaCampo>
            )}
            {matriz.tipo === 'circular' && (
              <>
                <LinhaCampo rotulo={t('fam_tr_eixo')}>
                  {(id) => <Lista id={id} value={matriz.eixo} opcoes={EIXOS} onChange={(v) => mudarMatriz({ eixo: v as EixoGeometrico } as Partial<Matriz>)} ariaLabel={t('fam_tr_eixo')} />}
                </LinhaCampo>
                <LinhaCampo rotulo={t('fam_tr_angulo_total')}>
                  {(id) => <CampoTexto id={id} value={texto(matriz.angulo)} onCommit={(v) => mudarMatriz({ angulo: v } as Partial<Matriz>)} />}
                </LinhaCampo>
                <LinhaCampo rotulo={t('fam_tr_centro')}>
                  {() => (
                    <div className="fam-tr-triplo">
                      {([0, 1, 2] as const).map((i) => (
                        <CampoTexto key={i} value={matriz.centro?.[i] ?? '0'} ariaLabel={`${t('fam_tr_centro')} ${EIXOS[i]!.rotulo}`} onCommit={(v) => {
                          const centro: [string, string, string] = [matriz.centro?.[0] ?? '0', matriz.centro?.[1] ?? '0', matriz.centro?.[2] ?? '0'];
                          centro[i] = v;
                          mudarMatriz({ centro } as Partial<Matriz>);
                        }} />
                      ))}
                    </div>
                  )}
                </LinhaCampo>
              </>
            )}
            {matriz.tipo === 'curva' && (
              <>
                <LinhaCampo rotulo={t('fam_tr_pontos_curva')}>
                  {() => (
                    <div className="fam-tr-triplo">
                      {matriz.pontos.map((p, k) => (
                        <div key={k} className="fam-tr-ponto-linha">
                          {([0, 1, 2] as const).map((i) => (
                            <CampoTexto key={i} value={p[i] ?? '0'} ariaLabel={`${t('fam_tr_pontos_curva')} ${k + 1} ${EIXOS[i]!.rotulo}`} onCommit={(v) => {
                              const pontos = matriz.pontos.map((q) => [...q] as [string, string, string]);
                              pontos[k]![i] = v;
                              mudarMatriz({ pontos } as Partial<Matriz>);
                            }} />
                          ))}
                        </div>
                      ))}
                    </div>
                  )}
                </LinhaCampo>
                <LinhaCampo rotulo={t('fam_tr_alinhar')}>
                  {(id) => <Alternar id={id} checked={matriz.alinhar === true} onChange={(v) => mudarMatriz({ alinhar: v } as Partial<Matriz>)}>{t('fam_tr_alinhar')}</Alternar>}
                </LinhaCampo>
              </>
            )}
            <Botao variante="small" onClick={() => executar('Remover matriz', (f) => definirMatriz(f, alvo, null))}>{t('fam_tr_remover_matriz')}</Botao>
          </>
        )}
      </Secao>

      <Secao titulo={t('fam_tr_espelho')}>
        {espelho === undefined ? (
          <>
            <Dica>{t('fam_tr_sem_espelho')}</Dica>
            <div className="fam-tr-add">
              <Lista value={novoEspelho} opcoes={EIXOS} onChange={(v) => setNovoEspelho(v as EixoGeometrico)} ariaLabel={t('fam_tr_eixo')} />
              <Botao variante="small" onClick={() => executar('Espelhar', (f) => ativarEspelho(f, alvo, novoEspelho))}>{t('fam_tr_espelhar')}</Botao>
            </div>
          </>
        ) : (
          <>
            <LinhaCampo rotulo={t('fam_tr_eixo')}>
              {(id) => <Lista id={id} value={espelho.eixo} opcoes={EIXOS} onChange={(v) => mudarEspelho({ eixo: v as EixoGeometrico })} ariaLabel={t('fam_tr_eixo')} />}
            </LinhaCampo>
            <LinhaCampo rotulo={t('fam_tr_posicao_plano')}>
              {(id) => <CampoTexto id={id} value={texto(espelho.posicao)} onCommit={(v) => mudarEspelho({ posicao: v })} />}
            </LinhaCampo>
            <LinhaCampo rotulo={t('fam_tr_espelho_vivo')} dica={t('fam_tr_espelho_dica')}>
              {(id) => <Alternar id={id} checked={espelho.vivo !== false} onChange={(v) => mudarEspelho({ vivo: v })}>{t('fam_tr_espelho_vivo')}</Alternar>}
            </LinhaCampo>
            <Botao variante="small" onClick={() => executar('Remover espelho', (f) => definirEspelho(f, alvo, null))}>{t('fam_tr_remover_espelho')}</Botao>
          </>
        )}
      </Secao>
    </>
  );

  return (
    <div className="fam-tr">
      {erro !== null && <Aviso nivel="erro">{t('fam_tr_erro', { motivo: erro })}</Aviso>}
      <Abas
        abas={[
          { id: 'deformar', rotulo: t('fam_tr_aba_deformar'), icone: 'style' },
          { id: 'repetir', rotulo: t('fam_tr_aba_repetir'), icone: 'component' },
        ]}
        ativa={aba}
        onChange={(id) => useFamilia.getState().set({ abaTransformar: id as AbaTransformar })}
        ariaLabel={t('fam_tr_alvo', { nome: item.nome })}
      >
        {aba === 'deformar' ? painelDeformar : painelRepetir}
      </Abas>
    </div>
  );
}
