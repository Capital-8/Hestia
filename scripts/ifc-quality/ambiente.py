"""Ambiente Python da conferência: reinicia o script no venv preparado por `bsi-setup.sh`, quando ele existe."""
import os
import sys

VENV = os.environ.get("BSI_VENV", os.path.expanduser("~/.cache/hestia/bsi-venv-oficial"))


def usar_venv() -> None:
    python = os.environ.get("HESTIA_IFC_PYTHON") or os.path.join(VENV, "bin", "python")
    if not os.path.exists(python) or os.environ.get("HESTIA_IFC_NO_VENV"):
        return
    os.environ["HESTIA_IFC_NO_VENV"] = "1"
    sys.stdout.flush()
    os.execv(python, [python, "-u", *sys.argv])
