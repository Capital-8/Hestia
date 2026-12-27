import { definirPerfil, editarCorpo, type AncoraMalha, type Corpo, type FormaCorpo, type Perfil, type Ponto2 } from '@hestia/model';
import { useRef, useState, type ReactElement } from 'react';
import { useT } from '../../editor/i18n.ts';
import { Lista } from '../kit/index.ts';
import { importarArquivoParaMalha } from './importarMalhaCorpo.ts';
import { FamiliaMalhaEditor } from './FamiliaMalhaEditor.tsx';
import { FamiliaCorpoCaminho } from './FamiliaCorpoCaminho.tsx';
import { CampoCorpo } from './FamiliaCorpoCampo.tsx';
import { GrelhaEditor, SecoesEditor } from './FamiliaCorpoFormasNovas.tsx';
import {
  CAMPOS_PERFIL,
  ROTULO_PERFIL,
  TIPOS_PERFIL,
  campoOpcional,
  comCampo,
  criarPerfilPadrao,
  executarCorpo,
  lerCampo,
  pontosParaTexto,
  textoParaPontos,
  type TipoPerfil,
} from './familiaCorpo.ts';

/*
 * Seção "Forma" do corpo: o perfil (com seletor de tipo e campos por tipo) e as medidas de cada forma. Transição tem dois
 * perfis (A e B) e o desvio opcional. Campos de fórmula gravam pelo modelo; a recusa fica no campo.
 */

interface Props {
  corpo: Corpo;
}

export function FamiliaCorpoForma({ corpo }: Props): ReactElement {
  const { t } = useT();
  const forma = corpo.forma;
  const id = corpo.id;

  const gravarForma = (rotulo: string, campo: string, texto: string): string | null =>
    executarCorpo(rotulo, (f) => editarCorpo(f, id, { forma: comCampo(forma, campo, texto) }));

  const campo = (nome: string, rotulo: string, opcional = false): ReactElement => (
    <CampoCorpo
      key={`${nome}:${lerCampo(forma, nome)}`}
      id={`fcf-${id}-${nome}`}
      rotulo={rotulo}
      valor={lerCampo(forma, nome)}
      gravar={(texto) => gravarForma('Editar medida', nome, texto)}
      opcional={opcional}
    />
  );

  switch (forma.tipo) {
    case 'extrusao':
      return (
        <>
          <PerfilEditor corpoId={id} titulo={t('fam_corpo_perfil')} perfil={forma.perfil} />
          <div className="fam-grp"><div className="fam-gh">{t('fam_corpo_medidas')}</div>
            {campo('comprimento', t('fam_corpo_comprimento'))}
            {campo('arredondarArestas', t('fam_corpo_arredondar_arestas'), true)}
            {campo('chanfrarArestas', t('fam_corpo_chanfrar_arestas'), true)}
          </div>
        </>
      );
    case 'revolucao':
      return (
        <>
          <PerfilEditor corpoId={id} titulo={t('fam_corpo_perfil')} perfil={forma.perfil} />
          <div className="fam-grp"><div className="fam-gh">{t('fam_corpo_medidas')}</div>
            {campo('angulo', t('fam_corpo_angulo'))}
            {campo('afastamento', 'afastamento', true)}
            {campo('segmentos', 'segmentos', true)}
          </div>
        </>
      );
    case 'varredura':
      return (
        <>
          <PerfilEditor corpoId={id} titulo={t('fam_corpo_perfil')} perfil={forma.perfil} />
          <CaminhoEditor corpoId={id} forma={forma} />
        </>
      );
    case 'varreduraMesclada':
      return (
        <>
          <PerfilEditor corpoId={id} lado="A" titulo={t('fam_corpo_perfil_a')} perfil={forma.perfilA} />
          <PerfilEditor corpoId={id} lado="B" titulo={t('fam_corpo_perfil_b')} perfil={forma.perfilB} />
          <CaminhoEditor corpoId={id} forma={forma} />
        </>
      );
    case 'transicao':
      return <TransicaoEditor corpoId={id} forma={forma} />;
    case 'secoes':
      return <SecoesEditor corpoId={id} forma={forma} />;
    case 'grelha':
      return <GrelhaEditor corpoId={id} forma={forma} />;
    case 'malhaEditavel':
      return <FamiliaMalhaEditor corpo={corpo} />;
    case 'malha':
      return <MalhaImportadaEditor corpoId={id} forma={forma} gravarMedida={(campo, texto) => gravarForma('Editar medida', campo, texto)} />;
  }
}

const EIXOS_ANCORA: readonly (keyof AncoraMalha)[] = ['xMin', 'xMax', 'yMin', 'yMax', 'zMin', 'zMax'];

function MalhaImportadaEditor({
  corpoId,
  forma,
  gravarMedida,
}: {
  corpoId: string;
  forma: Extract<FormaCorpo, { tipo: 'malha' }>;
  gravarMedida: (campo: string, texto: string) => string | null;
}): ReactElement {
  const { t } = useT();
  const arqRef = useRef<HTMLInputElement | null>(null);
  const [lendo, setLendo] = useState(false);
  const [erro, setErro] = useState<string | null>(null);

  const gravarAncora = (chave: keyof AncoraMalha, texto: string): string | null => {
    const v = Number(texto.replace(',', '.'));
    if (!Number.isFinite(v) || v < 0 || v > 1) return 'Informe fração entre 0 e 1.';
    const ancoras: AncoraMalha = { ...(forma.ancoras ?? {}), [chave]: Math.round(v * 1000) / 1000 };
    return executarCorpo('Editar âncora da malha', (f) => editarCorpo(f, corpoId, { forma: { ...forma, ancoras } }));
  };

  return (
    <>
      <div className="fam-grp">
        <div className="fam-gh">{t('fam_corpo_malha')}</div>
        <input
          ref={arqRef}
          type="file"
          className="fam-arquivo-oculto"
          accept=".glb,.gltf,.obj,.skp"
          onChange={async (e) => {
            const arq = e.target.files?.[0];
            e.target.value = '';
            if (!arq) return;
            setLendo(true);
            setErro(null);
            const r = await importarArquivoParaMalha(arq);
            setLendo(false);
            if (typeof r === 'string') { setErro(r); return; }
            const motivo = executarCorpo('Importar malha', (f) => editarCorpo(f, corpoId, { forma: r }));
            if (motivo) setErro(motivo);
          }}
        />
        <button type="button" className="fam-bt" disabled={lendo} onClick={() => arqRef.current?.click()}>
          {lendo ? t('fam_corpo_malha_lendo') : t('fam_corpo_malha_importar')}
        </button>
        {forma.origemArquivo && <div className="fam-hint">{forma.origemArquivo}</div>}
        {erro && <div className="fam-aviso-erro" role="alert">{erro}</div>}
      </div>
      <div className="fam-grp">
        <div className="fam-gh">{t('fam_corpo_medidas')}</div>
        <CampoCorpo key={`larg:${forma.largura}`} id={`fcf-${corpoId}-largura`} rotulo={t('fam_corpo_malha_largura')} valor={forma.largura} gravar={(txt) => gravarMedida('largura', txt)} />
        <CampoCorpo key={`prof:${forma.profundidade}`} id={`fcf-${corpoId}-profundidade`} rotulo={t('fam_corpo_malha_profundidade')} valor={forma.profundidade} gravar={(txt) => gravarMedida('profundidade', txt)} />
        <CampoCorpo key={`alt:${forma.altura}`} id={`fcf-${corpoId}-altura`} rotulo={t('fam_corpo_malha_altura')} valor={forma.altura} gravar={(txt) => gravarMedida('altura', txt)} />
      </div>
      <div className="fam-grp">
        <div className="fam-gh">{t('fam_corpo_malha_ancoras')}</div>
        {EIXOS_ANCORA.map((chave) => (
          <CampoCorpo
            key={`${chave}:${forma.ancoras?.[chave] ?? ''}`}
            id={`fcf-${corpoId}-${chave}`}
            rotulo={chave}
            valor={String(forma.ancoras?.[chave] ?? (chave.endsWith('Min') ? 0 : 1))}
            formula={false}
            gravar={(txt) => gravarAncora(chave, txt)}
          />
        ))}
      </div>
    </>
  );
}

function CaminhoEditor({
  corpoId,
  forma,
}: {
  corpoId: string;
  forma: Extract<FormaCorpo, { tipo: 'varredura' | 'varreduraMesclada' }>;
}): ReactElement {
  return (
    <div className="fam-grp">
      <FamiliaCorpoCaminho corpoId={corpoId} caminho={forma.caminho} />
      <CampoCorpo
        key={`segmentosPorCurva:${forma.caminho.segmentosPorCurva ?? ''}`}
        id={`fcf-${corpoId}-segmentosPorCurva`}
        rotulo="segmentosPorCurva"
        valor={forma.caminho.segmentosPorCurva ?? ''}
        opcional
        gravar={(texto) => executarCorpo('Editar segmentos da curva', (f) => editarCorpo(f, corpoId, {
          forma: { ...forma, caminho: comCampo(forma.caminho, 'segmentosPorCurva', texto) },
        }))}
      />
    </div>
  );
}

function TransicaoEditor({ corpoId, forma }: { corpoId: string; forma: Extract<FormaCorpo, { tipo: 'transicao' }> }): ReactElement {
  const { t } = useT();
  const desvio = forma.desvio;

  const gravarDesvio = (eixo: 0 | 1, texto: string): string | null => {
    const par: [string, string] = [desvio?.[0] ?? '', desvio?.[1] ?? ''];
    par[eixo] = texto;
    const novo: Ponto2 | undefined = par[0].trim() === '' && par[1].trim() === '' ? undefined : [par[0] || '0', par[1] || '0'];
    const novaForma: FormaCorpo = {
      tipo: 'transicao',
      perfilA: forma.perfilA,
      perfilB: forma.perfilB,
      comprimento: forma.comprimento,
      ...(novo === undefined ? {} : { desvio: novo }),
    };
    return executarCorpo('Editar desvio', (f) => editarCorpo(f, corpoId, { forma: novaForma }));
  };

  return (
    <>
      <PerfilEditor corpoId={corpoId} lado="A" titulo={t('fam_corpo_perfil_a')} perfil={forma.perfilA} />
      <PerfilEditor corpoId={corpoId} lado="B" titulo={t('fam_corpo_perfil_b')} perfil={forma.perfilB} />
      <div className="fam-grp"><div className="fam-gh">{t('fam_corpo_medidas')}</div>
        <CampoCorpo key={`comprimento:${forma.comprimento}`} id={`fcf-${corpoId}-comprimento`} rotulo={t('fam_corpo_comprimento')} valor={forma.comprimento} gravar={(texto) => executarCorpo('Editar medida', (f) => editarCorpo(f, corpoId, { forma: comCampo(forma, 'comprimento', texto) }))} />
        <CampoCorpo key={`desvioX:${desvio?.[0] ?? ''}`} id={`fcf-${corpoId}-desvioX`} rotulo={`${t('fam_corpo_desvio')} x`} valor={desvio?.[0] ?? ''} opcional gravar={(texto) => gravarDesvio(0, texto)} />
        <CampoCorpo key={`desvioY:${desvio?.[1] ?? ''}`} id={`fcf-${corpoId}-desvioY`} rotulo={`${t('fam_corpo_desvio')} y`} valor={desvio?.[1] ?? ''} opcional gravar={(texto) => gravarDesvio(1, texto)} />
      </div>
    </>
  );
}

interface PerfilProps {
  corpoId: string;
  titulo: string;
  perfil: Perfil;
  /** Lado do perfil na transição ('A' ou 'B'); ausente nas outras formas. */
  lado?: 'A' | 'B';
}

/** Perfil com seletor de tipo e os campos do tipo; o polígono edita a lista de pontos. */
function PerfilEditor({ corpoId, titulo, perfil, lado }: PerfilProps): ReactElement {
  const { t } = useT();
  const prefixo = `fcp-${corpoId}-${lado ?? 'p'}`;

  const trocarTipo = (tipo: TipoPerfil): void => {
    if (tipo === perfil.tipo) return;
    executarCorpo('Trocar perfil', (f) => definirPerfil(f, corpoId, criarPerfilPadrao(tipo), lado));
  };

  const gravarCampo = (nome: string, texto: string): string | null =>
    executarCorpo('Editar perfil', (f) => definirPerfil(f, corpoId, comCampo(perfil, nome, texto), lado));

  const gravarPontos = (texto: string): string | null => {
    const pontos = textoParaPontos(texto);
    if (typeof pontos === 'string') return pontos;
    const base = perfil.tipo === 'poligono' ? { ...perfil, pontos } : { tipo: 'poligono' as const, pontos };
    return executarCorpo('Editar pontos do perfil', (f) => definirPerfil(f, corpoId, base, lado));
  };

  return (
    <div className="fam-grp">
      <div className="fam-gh">{titulo}</div>
      <div className="fam-row"><label htmlFor={`${prefixo}-tipo`}>{t('fam_corpo_tipo_perfil')}</label>
        <Lista id={`${prefixo}-tipo`} value={perfil.tipo} opcoes={TIPOS_PERFIL.map((tipo) => ({ valor: tipo, rotulo: t(ROTULO_PERFIL[tipo]) }))} onChange={(v) => trocarTipo(v as TipoPerfil)} />
      </div>
      {CAMPOS_PERFIL[perfil.tipo].map((nome) => (
        <CampoCorpo
          key={`${nome}:${lerCampo(perfil, nome)}`}
          id={`${prefixo}-${nome}`}
          rotulo={nome}
          valor={lerCampo(perfil, nome)}
          opcional={campoOpcional(nome)}
          gravar={(texto) => gravarCampo(nome, texto)}
        />
      ))}
      {perfil.tipo === 'poligono' && (
        <CampoCorpo
          key={pontosParaTexto(perfil.pontos)}
          id={`${prefixo}-pontos`}
          rotulo="pontos"
          valor={pontosParaTexto(perfil.pontos)}
          formula={false}
          gravar={gravarPontos}
        />
      )}
      {perfil.tipo === 'contorno' && <div className="fam-hint">{t('fam_corpo_desenho_leitura')}</div>}
      {perfil.tipo === 'poligono' && <div className="fam-hint">{t('fam_corpo_pontos_poligono')}</div>}
    </div>
  );
}
