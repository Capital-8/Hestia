"""Roda as regras normativas do IFC (ifc-gherkin-rules) num ou mais IFC, localmente e sem login.

Uso: python scripts/ifc-quality/bsi-rules.py arquivo.ifc [outro.ifc ...] [--warnings-fail] [--permitir=GRF003,...] [--verbose]

É o mesmo motor do serviço oficial de validação (camadas "Normative IFC Rules" e "Industry Practices"), mais o que ele
confere e o repositório das regras não traz: o formato do `OriginatingSystem` no cabeçalho, o ciclo entre grupos e o
aviso de entidades fora da vista declarada. Roda em modo TESTING (sem banco de dados).

REGRA QUEBRADA NÃO É REGRA APROVADA: regra que levanta exceção, que não roda ou um behave que não termina reprovam o
arquivo com a mensagem "QUEBRA" (diferente de regra violada, "ERROR"). A única quebra aceita está em `EXCECOES`.

Sai com código 1 se houver erro ou quebra (ou aviso, com --warnings-fail; `--permitir=CODIGOS` isenta avisos de regras
com decisão registrada em docs/ifc/ESTADO-validacao.md), e 2 se as regras não estiverem instaladas.
Prepare com `scripts/ifc-quality/bsi-setup.sh`; `BSI_GHERKIN_DIR` aponta a pasta.
"""
import base64
import collections
import glob
import json
import os
import re
import shutil
import subprocess
import sys
import tempfile

from ambiente import usar_venv

GHERKIN = os.environ.get("BSI_GHERKIN_DIR", os.path.expanduser("~/.cache/hestia/ifc-gherkin-rules"))

# (início do nome da regra, tipo da exceção, texto que a mensagem tem de conter)
# GRP001: a tabela da própria regra só conhece a classe `IfcGroup` e levanta KeyError para os subtipos (o serviço oficial
# a dá como aprovada). O que ela confere (grupo que não pertence a si mesmo) é refeito em `ciclos_de_grupo`, para todos.
EXCECOES = [
    ("GRP001 ", "KeyError", "KeyError: 'IfcDistributionCircuit'"),
    ("GRP001 ", "KeyError", "KeyError: 'IfcDistributionSystem'"),
]

# A tabela de conjuntos do padrão é lida pela regra trocando apóstrofo por aspas, o que quebra nas definições que têm
# apóstrofo no texto (PSE001 morria no meio, sem conferir o resto). Na CÓPIA usada aqui a leitura é a correta.
CONSERTOS = [("features/steps/steps/propertysets_qtys_units.py", """json.loads(s.replace("'", '"'))""", "__import__('ast').literal_eval(s)")]

VISTA_REFERENCIA_FORA = (
    "IfcFacetedBrep", "IfcClosedShell", "IfcPolyLoop", "IfcFaceOuterBound", "IfcPolyline", "IfcMaterialLayerSetUsage",
    "IfcMaterialDefinitionRepresentation", "IfcStyledRepresentation", "IfcRelConnectsElements", "IfcAnnotation",
)

ORIGEM = re.compile(r"^[^-\s][^-]*[^-\s] - [^-\s][^-]* - [^-\s][^-]*$|^[^-\s] - [^-\s][^-]* - [^-\s][^-]*$")


def copia_das_regras(destino: str) -> str:
    copia = os.path.join(destino, "regras")
    shutil.copytree(GHERKIN, copia, ignore=shutil.ignore_patterns(".git", "__pycache__"))
    for arquivo, antes, depois in CONSERTOS:
        caminho = os.path.join(copia, arquivo)
        with open(caminho, encoding="utf-8") as f:
            texto = f.read()
        with open(caminho, "w", encoding="utf-8") as f:
            f.write(texto.replace(antes, depois))
    return copia


def regras_esperadas(pasta: str) -> set[str]:
    """Arquivos de regra que têm de aparecer no resultado (os `@disabled` ficam de fora)."""
    esperadas = set()
    for caminho in glob.glob(os.path.join(pasta, "features", "rules", "**", "*.feature"), recursive=True):
        with open(caminho, encoding="utf-8") as f:
            cabeca = f.read().split("Feature:", 1)[0]
        if "@disabled" not in cabeca.split():
            esperadas.add(os.path.relpath(caminho, pasta))
    return esperadas


def quebra(regra: str, motivo: str) -> dict:
    return {"rule": regra, "sev": "QUEBRA", "instance_id": None, "observed": motivo}


def decodificar(elemento: dict, chave: str) -> list:
    return [o for bloco in elemento.get(chave) or [] for o in json.loads(base64.b64decode(bloco["data"]))]


def ler_resultado(features: list, esperadas: set[str]) -> list[dict]:
    """Violações (ERROR/WARNING) e quebras do resultado do behave."""
    achados, vistas = [], set()
    for feat in features:
        nome = feat["name"]
        vistas.add(feat.get("location", "").rsplit(":", 1)[0])
        elementos = [feat, *feat.get("elements", [])]
        saidas = [o for el in elementos for o in decodificar(el, "validation_outcomes")]
        violacoes = []
        for o in saidas:
            sev = str(o.get("severity", "")).upper()
            if "ERR" in sev or "WARN" in sev:
                violacoes.append({"rule": nome, "sev": "ERROR" if "ERR" in sev else "WARNING", **{k: v for k, v in o.items() if k != "severity"}})
        achados += violacoes
        mensagens = [
            "\n".join(m) if isinstance(m := s.get("result", {}).get("error_message"), list) else str(m or "")
            for el in feat.get("elements", []) for s in el.get("steps", [])
        ]
        # Exceção capturada com tipo `NoneType` é só o registro de um passo com violação.
        excecoes = [x for el in elementos for x in decodificar(el, "caught_exceptions") if x.get("error_type") != "NoneType"]
        quebrou = False
        for x in excecoes:
            tipo = x.get("error_type", "?")
            if any(nome.startswith(r) and tipo == t and any(texto in m for m in mensagens) for r, t, texto in EXCECOES):
                continue
            quebrou = True
            achados.append(quebra(nome, f"{tipo} em {str(x.get('location'))[:80]}"))
        status = feat.get("status")
        if status not in ("passed", "skipped", "failed", "untested"):
            achados.append(quebra(nome, f"status {status}"))
        elif status == "failed" and not violacoes and not excecoes and not quebrou:
            achados.append(quebra(nome, "falhou sem apontar violação: " + " ".join(mensagens)[-160:]))
    for falta in sorted(esperadas - vistas):
        achados.append(quebra(os.path.basename(falta), "a regra não rodou"))
    return achados


def rodar_regras(path: str, pasta: str, esperadas: set[str]) -> list[dict]:
    saida = os.path.join(os.path.dirname(pasta), "resultado.json")
    if os.path.exists(saida):
        os.unlink(saida)
    with tempfile.TemporaryFile(mode="w+") as log:
        rc = subprocess.run(
            [sys.executable, "-m", "behave", "--tags=-disabled",
             "--define", f"input={os.path.abspath(path)}",
             "--define", "execution_mode=ExecutionMode.TESTING",
             "--define", "max_outcomes_per_rule=10",
             "--define", "purepythonparser=False",
             "-f", "outcome_embedding_json", "-o", saida],
            cwd=pasta, stdout=log, stderr=subprocess.STDOUT, check=False).returncode
        log.seek(0)
        fim = log.read()[-400:].strip().replace("\n", " | ")
    try:
        with open(saida, encoding="utf-8") as f:
            features = json.load(f)
    except (OSError, ValueError):
        return [quebra("behave", f"não produziu resultado (código {rc}): {fim}")]
    achados = ler_resultado(features, esperadas)
    if rc not in (0, 1):
        achados.append(quebra("behave", f"terminou com código {rc}: {fim}"))
    return achados


def conferir_cabecalho(modelo) -> list[dict]:
    origem = modelo.header.file_name.originating_system or ""
    if ORIGEM.match(origem) and origem == origem.strip():
        return []
    return [{"rule": 'HDR - OriginatingSystem "Empresa - Aplicativo - Versão"', "sev": "ERROR", "instance_id": None, "observed": origem}]


def ciclos_de_grupo(modelo) -> list[dict]:
    """Grupo (de qualquer subtipo) que pertence a si mesmo por `IfcRelAssignsToGroup`, direta ou indiretamente."""
    pais = collections.defaultdict(set)
    for rel in modelo.by_type("IfcRelAssignsToGroup"):
        for objeto in rel.RelatedObjects or ():
            if objeto.is_a("IfcGroup"):
                pais[objeto.id()].add(rel.RelatingGroup.id())
    achados = []
    for grupo in list(pais):
        vistos, pilha = set(), list(pais[grupo])
        while pilha:
            atual = pilha.pop()
            if atual == grupo:
                achados.append({"rule": "GRP - ciclo entre grupos", "sev": "ERROR", "instance_id": grupo, "observed": modelo.by_id(grupo).is_a()})
                break
            if atual not in vistos:
                vistos.add(atual)
                pilha.extend(pais.get(atual, ()))
    return achados


def fora_da_vista(modelo) -> list[dict]:
    """Aviso IFC400: entidades que a ReferenceView declarada no cabeçalho não admite."""
    if not any("ReferenceView" in d for d in modelo.header.file_description.description):
        return []
    achados = []
    for classe in VISTA_REFERENCIA_FORA:
        instancias = modelo.by_type(classe, include_subtypes=False)
        if instancias:
            achados.append({"rule": "IFC400 - entidade fora da ReferenceView", "sev": "WARNING", "instance_id": instancias[0].id(), "observed": f"{classe} x{len(instancias)}"})
    return achados


def conferir_alem_das_regras(path: str) -> list[dict]:
    import ifcopenshell

    try:
        modelo = ifcopenshell.open(path)
        return conferir_cabecalho(modelo) + ciclos_de_grupo(modelo) + fora_da_vista(modelo)
    except Exception as erro:  # arquivo ilegível ou conferência nossa quebrada: reprova
        return [quebra("conferências do Hestia", f"{type(erro).__name__}: {erro}")]


def main() -> int:
    args = [a for a in sys.argv[1:] if not a.startswith("--")]
    if not args or not os.path.isdir(GHERKIN):
        print(__doc__)
        print(f"(pasta das regras: {GHERKIN} {'não existe: rode bsi-setup.sh' if not os.path.isdir(GHERKIN) else ''})")
        return 2
    verbose = "--verbose" in sys.argv
    permitidos = tuple(c for a in sys.argv[1:] if a.startswith("--permitir=") for c in a.split("=", 1)[1].split(",") if c)
    # IFC400 é decisão registrada (docs/ifc/ESTADO-validacao.md): aparece, mas não derruba a conferência.
    permitidos += ("IFC400",)
    bad = False
    with tempfile.TemporaryDirectory(prefix="hestia-bsi-") as temp:
        pasta = copia_das_regras(temp)
        esperadas = regras_esperadas(pasta)
        for path in args:
            found = rodar_regras(path, pasta, esperadas) + conferir_alem_das_regras(path)
            by = collections.defaultdict(list)
            for o in found:
                by[(o["sev"], o["rule"])].append(o)
            count = collections.Counter(o["sev"] for o in found)
            print(f"{path}: {count['ERROR']} erro(s), {count['QUEBRA']} quebra(s), {count['WARNING']} aviso(s) em {len(by)} regra(s)")
            for (sev, rule), items in sorted(by.items()):
                first = items[0]
                print(f"  {sev:7} {rule[:78]}  x{len(items)}  #{first.get('instance_id')}  {str(first.get('observed'))[:200 if sev == 'QUEBRA' else 90]}")
                if verbose:
                    print(f"          esperado: {str(first.get('expected'))[:140]}")
            warns_contam = sum(1 for o in found if o["sev"] == "WARNING" and not o["rule"].startswith(permitidos))
            if count["ERROR"] or count["QUEBRA"] or ("--warnings-fail" in sys.argv and warns_contam):
                bad = True
    return 1 if bad else 0


if __name__ == "__main__":
    usar_venv()
    sys.exit(main())
