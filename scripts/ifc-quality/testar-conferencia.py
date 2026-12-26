"""Prova de que a conferência ACUSA: um IFC sintético mínimo por defeito tem de ser reprovado pelo motivo certo, e regra
quebrada nunca pode contar como aprovada. Uso: `python scripts/ifc-quality/testar-conferencia.py` (precisa de
`bsi-setup.sh`). Sai com código 1 se algum defeito passar."""
import base64
import importlib.util
import json
import os
import subprocess
import sys
import tempfile

from ambiente import usar_venv

AQUI = os.path.dirname(os.path.abspath(__file__))
ORIGEM = "Hestia - Hestia - 0.0.0"

BASE = [
    "#1=IFCCARTESIANPOINT((0.,0.,0.));",
    "#2=IFCDIRECTION((1.,0.,0.));",
    "#3=IFCAXIS2PLACEMENT3D(#1,$,$);",
    "#4=IFCGEOMETRICREPRESENTATIONCONTEXT($,'Model',3,0.00001,#3,$);",
    "#5=IFCSIUNIT(*,.LENGTHUNIT.,$,.METRE.);",
    "#6=IFCUNITASSIGNMENT((#5));",
    "#7=IFCPROJECT('0000000000000000000001',$,'p',$,$,$,$,(#4),#6);",
]

# nome -> (entidades, texto que a reprovação tem de conter, qual conferência)
DEFEITOS = {
    "A1 eixo sem Axis": (["#10=IFCAXIS2PLACEMENT3D(#1,$,#2);"], "AxisAndRefDirProvision", "validate"),
    "A2 conjunto ligado a tipo": ([
        "#10=IFCPROPERTYSINGLEVALUE('a',$,IFCINTEGER(1),$);",
        "#11=IFCPROPERTYSET('0000000000000000000011',$,'Hestia_X',$,(#10));",
        "#12=IFCSENSORTYPE('0000000000000000000012',$,'t',$,$,$,$,$,$,.SMOKESENSOR.);",
        "#13=IFCRELDEFINESBYPROPERTIES('0000000000000000000013',$,$,$,(#12),#11);",
    ], "NoRelatedTypeObject", "validate"),
    "A3 painel de janela na ocorrência": ([
        "#10=IFCWINDOW('0000000000000000000010',$,'j',$,$,$,$,$,$,$,$,$,$);",
        "#11=IFCWINDOWPANELPROPERTIES('0000000000000000000011',$,'j',$,.TOPHUNG.,.LEFT.,$,$,$);",
        "#12=IFCRELDEFINESBYPROPERTIES('0000000000000000000012',$,$,$,(#10),#11);",
    ], "ApplicableToType", "validate"),
    "A4 valor RAIL em montante": (["#10=IFCMEMBER('0000000000000000000010',$,$,$,$,$,$,$,.RAIL.);"], "RAIL", "validate"),
    "A4 valor CONDUIT em porta": (["#10=IFCDISTRIBUTIONPORT('0000000000000000000010',$,$,$,$,$,$,.SOURCE.,.CONDUIT.,.ELECTRICAL.);"], "CONDUIT", "validate"),
    "A5 PredefinedType repetido na ocorrência": ([
        "#10=IFCSENSORTYPE('0000000000000000000010',$,'t',$,$,$,$,$,$,.SMOKESENSOR.);",
        "#11=IFCSENSOR('0000000000000000000011',$,'s',$,$,$,$,$,.SMOKESENSOR.);",
        "#12=IFCRELDEFINESBYTYPE('0000000000000000000012',$,$,$,(#11),#10);",
    ], "OJT001", "bsi"),
    "A6 Pset_ fora do padrão": ([
        "#10=IFCPROPERTYSINGLEVALUE('a',$,IFCINTEGER(1),$);",
        "#11=IFCPROPERTYSET('0000000000000000000011',$,'Pset_HestiaFamilia',$,(#10));",
        "#12=IFCSENSOR('0000000000000000000012',$,'s',$,$,$,$,$,$);",
        "#13=IFCRELDEFINESBYPROPERTIES('0000000000000000000013',$,$,$,(#12),#11);",
    ], "PSE001", "bsi"),
    "A7 cabeçalho sem empresa e versão": ([], "OriginatingSystem", "bsi"),
    "dois materiais no mesmo produto": ([
        "#10=IFCMATERIAL('a',$,$);",
        "#11=IFCSHADINGDEVICE('0000000000000000000011',$,'b',$,'BRISE',$,$,$,.USERDEFINED.);",
        "#12=IFCRELASSOCIATESMATERIAL('0000000000000000000012',$,$,$,(#11),#10);",
        "#13=IFCRELASSOCIATESMATERIAL('0000000000000000000013',$,$,$,(#11),#10);",
    ], "Material", "validate"),
    "ciclo entre grupos": ([
        "#10=IFCDISTRIBUTIONCIRCUIT('0000000000000000000010',$,'a',$,$,$,.ELECTRICAL.);",
        "#11=IFCDISTRIBUTIONSYSTEM('0000000000000000000011',$,'b',$,$,$,.ELECTRICAL.);",
        "#12=IFCRELASSIGNSTOGROUP('0000000000000000000012',$,$,$,(#10),$,#11);",
        "#13=IFCRELASSIGNSTOGROUP('0000000000000000000013',$,$,$,(#11),$,#10);",
    ], "ciclo entre grupos", "bsi"),
}


def escrever(pasta: str, nome: str, linhas: list, origem: str) -> str:
    caminho = os.path.join(pasta, f"{nome}.ifc")
    with open(caminho, "w", encoding="ascii") as f:
        f.write("\n".join([
            "ISO-10303-21;", "HEADER;", "FILE_DESCRIPTION(('ViewDefinition [ReferenceView_V1.2]'),'2;1');",
            f"FILE_NAME('t.ifc','2026-01-01T00:00:00',(''),(''),'Hestia','{origem}','');",
            "FILE_SCHEMA(('IFC4'));", "ENDSEC;", "DATA;", *BASE, *linhas, "ENDSEC;", "END-ISO-10303-21;", "",
        ]))
    return caminho


def testar_quebras() -> list:
    """Leitura do resultado do behave: quebra reprova, a exceção registrada não, e regra que não roda reprova."""
    spec = importlib.util.spec_from_file_location("bsi_rules", os.path.join(AQUI, "bsi-rules.py"))
    bsi = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(bsi)

    def bloco(dados):
        return [{"data": base64.b64encode(json.dumps(dados).encode()).decode()}]

    def regra(nome, tipo, mensagem):
        return {"name": nome, "location": "features/rules/x.feature:1", "status": "failed", "elements": [{
            "caught_exceptions": bloco([{"error_type": tipo, "location": "x.py(l#1)"}]),
            "steps": [{"result": {"status": "failed", "error_message": [mensagem]}}],
        }]}

    casos = [
        ("exceção registrada do GRP001", [regra("GRP001 - Acyclic groups", "KeyError", "KeyError: 'IfcDistributionCircuit'")], set(), False),
        ("GRP001 com outro KeyError", [regra("GRP001 - Acyclic groups", "KeyError", "KeyError: 'IfcZone'")], set(), True),
        ("o mesmo KeyError em outra regra", [regra("SPS007 - x", "KeyError", "KeyError: 'IfcDistributionCircuit'")], set(), True),
        ("regra que não rodou", [], {"features/rules/y.feature"}, True),
        ("falha sem violação apontada", [{"name": "Z", "location": "features/rules/z.feature:1", "status": "failed", "elements": []}], set(), True),
    ]
    falhas = []
    for nome, features, esperadas, quebra in casos:
        deu = any(a["sev"] == "QUEBRA" for a in bsi.ler_resultado(features, esperadas))
        print(f"{'ok   ' if deu == quebra else 'FALHA'} {nome}: {'reprova' if deu else 'não reprova'}")
        if deu != quebra:
            falhas.append(nome)
    return falhas


def main() -> int:
    falhas = testar_quebras()
    with tempfile.TemporaryDirectory(prefix="hestia-conf-") as pasta:
        for i, (nome, (linhas, esperado, conferencia)) in enumerate(DEFEITOS.items()):
            caminho = escrever(pasta, f"d{i}", linhas, "Hestia" if nome.startswith("A7") else ORIGEM)
            script = "validate.py" if conferencia == "validate" else "bsi-rules.py"
            r = subprocess.run([sys.executable, os.path.join(AQUI, script), caminho], capture_output=True, text=True, check=False)
            ok = r.returncode == 1 and esperado in r.stdout
            print(f"{'ok   ' if ok else 'FALHA'} {nome}: {script} saiu {r.returncode}{'' if ok else ' | ' + (r.stdout + r.stderr)[-500:]}")
            if not ok:
                falhas.append(nome)
    print("conferência acusa todos os defeitos" if not falhas else f"{len(falhas)} caso(s) falharam")
    return 1 if falhas else 0


if __name__ == "__main__":
    usar_venv()
    sys.exit(main())
