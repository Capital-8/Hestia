"""
Valida um IFC com o IfcOpenShell e devolve JSON: erros do schema (atributos, enumerações e regras EXPRESS), contagem por
classe e volume/área por produto. Uso: `python scripts/ifc-quality/validate.py arquivo.ifc [--geometry]`.

As regras EXPRESS são divididas em até 3 processos (menos quando falta memória; `HESTIA_IFC_PROCESSOS` fixa o número), sem
deixar regra de fora. Parte que não termina é erro ("QUEBRA"), nunca aprovação.
"""
import builtins
import json
import os
import subprocess
import sys

from ambiente import usar_venv

CLASSES = [
    "IFCPROJECT", "IFCSITE", "IFCBUILDING", "IFCBUILDINGSTOREY",
    "IFCWALL", "IFCDOOR", "IFCWINDOW", "IFCSLAB", "IFCROOF", "IFCSTAIR",
    "IFCSPACE", "IFCGRID", "IFCCOLUMN", "IFCBEAM", "IFCBUILDINGELEMENTPROXY",
    "IFCCOVERING", "IFCPROPERTYSET", "IFCMATERIALLAYERSET", "IFCOPENINGELEMENT",
]

# Memória de um processo das regras por MB de arquivo (medida por cima), para escolher quantos cabem.
MB_POR_MB = 70


def texto(st) -> object:
    if not isinstance(st, dict):
        return str(st)
    return {k: (v if isinstance(v, (str, int, float, bool)) or v is None else str(v)) for k, v in st.items()}


def erros_de_leitura(log: str) -> list:
    """Erros que só saem no log ao abrir o arquivo (ex.: valor que não existe na enumeração)."""
    erros = []
    for linha in log.splitlines():
        try:
            registro = json.loads(linha)
        except ValueError:
            registro = {"level": "Error", "message": linha} if "[Error]" in linha else None
        if registro and str(registro.get("level", "")).lower() == "error":
            erros.append({"type": "leitura", "message": str(registro.get("message", ""))[:300]})
    return erros


def regras_express(modelo, logger, parte: int, partes: int) -> None:
    """Roda a fatia `parte` de `partes` das regras EXPRESS (todas, com uma parte só)."""
    from ifcopenshell.express import rule_executor

    rodadas = []

    def exec_da_parte(codigo, escopo):
        builtins.exec(codigo, escopo)
        nomes = sorted(k for k, v in escopo.items() if isinstance(v, type) and hasattr(v, "SCOPE"))
        for i, nome in enumerate(nomes):
            if i % partes != parte:
                del escopo[nome]
            else:
                rodadas.append(nome)

    rule_executor.exec = exec_da_parte
    rule_executor.run(modelo, logger)
    if not rodadas:
        logger.error("QUEBRA: nenhuma regra EXPRESS rodou nesta parte")


def validar_parte(caminho: str, parte: int, partes: int) -> tuple:
    """Devolve (modelo, erros) da parte: a primeira confere também a leitura e o esquema."""
    import pytest  # noqa: F401  (as regras EXPRESS precisam dele; sem ele o script falha)
    import ifcopenshell
    import ifcopenshell.validate

    ifcopenshell.get_log()
    ifcopenshell.ifcopenshell_wrapper.set_log_format_json()
    modelo = ifcopenshell.open(caminho)
    logger = ifcopenshell.validate.json_logger()
    erros = []
    if parte == 0:
        ifcopenshell.validate.validate(modelo, logger)
    regras_express(modelo, logger, parte, partes)
    # Os atributos são lidos sob demanda: o log só está completo depois de tudo percorrido.
    if parte == 0:
        erros += erros_de_leitura(ifcopenshell.get_log())
    erros += [texto(st) for st in logger.statements if not isinstance(st, dict) or str(st.get("level", "error")).lower() != "info"]
    return modelo, erros


def numero_de_processos(caminho: str) -> int:
    fixo = os.environ.get("HESTIA_IFC_PROCESSOS")
    if fixo:
        return max(1, min(3, int(fixo)))
    try:
        with open("/proc/meminfo", encoding="ascii") as f:
            livre = next(int(l.split()[1]) / 1024 for l in f if l.startswith("MemAvailable"))
    except (OSError, StopIteration):
        return 1
    por_processo = max(300.0, os.path.getsize(caminho) / 1e6 * MB_POR_MB)
    return max(1, min(3, os.cpu_count() or 1, int(livre * 0.8 // por_processo)))


def validar(caminho: str) -> tuple:
    partes = numero_de_processos(caminho)
    outras = [
        subprocess.Popen([sys.executable, os.path.abspath(__file__), caminho, f"--parte={i}/{partes}"], stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True)
        for i in range(1, partes)
    ]
    modelo, erros = validar_parte(caminho, 0, partes)
    for i, processo in enumerate(outras, 1):
        saida, falha = processo.communicate()
        try:
            if processo.returncode != 0:
                raise ValueError(f"código {processo.returncode}")
            erros += json.loads(saida.strip().splitlines()[-1])
        except (ValueError, IndexError) as erro:
            erros.append(f"QUEBRA: a parte {i}/{partes} das regras EXPRESS não terminou ({erro}): {falha[-300:]}")
    return modelo, erros


def main() -> int:
    args = [a for a in sys.argv[1:] if not a.startswith("--")]
    if not args:
        print("uso: python scripts/ifc-quality/validate.py arquivo.ifc [--geometry]", file=sys.stderr)
        return 2
    caminho = args[0]
    parte = next((a.split("=")[1] for a in sys.argv[1:] if a.startswith("--parte=")), None)
    if parte:
        i, n = (int(x) for x in parte.split("/"))
        print(json.dumps(validar_parte(caminho, i, n)[1]))
        return 0
    modelo, erros = validar(caminho)

    contagem = {}
    for classe in CLASSES:
        try:
            contagem[classe] = len(modelo.by_type(classe))
        except Exception:
            contagem[classe] = 0

    resultado = {"arquivo": caminho, "schema": modelo.schema, "erros": erros, "contagem": contagem}

    if "--geometry" in sys.argv[1:]:
        import ifcopenshell.geom
        import ifcopenshell.util.shape

        settings = ifcopenshell.geom.settings()
        settings.set("use-world-coords", True)
        volumes = {}
        for produto in modelo.by_type("IfcProduct"):
            if not getattr(produto, "Representation", None):
                continue
            try:
                forma = ifcopenshell.geom.create_shape(settings, produto)
                volumes[produto.GlobalId] = {
                    "classe": produto.is_a(),
                    "volume": ifcopenshell.util.shape.get_volume(forma.geometry),
                    "area": ifcopenshell.util.shape.get_area(forma.geometry),
                }
            except Exception as erro:  # geometria opcional: um produto ruim não derruba o relatório
                volumes[produto.GlobalId] = {"classe": produto.is_a(), "erro": str(erro)}
        resultado["geometria"] = volumes

    print(json.dumps(resultado, ensure_ascii=False, indent=2))
    return 0 if not resultado["erros"] else 1


if __name__ == "__main__":
    usar_venv()
    raise SystemExit(main())
