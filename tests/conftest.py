import sys
from pathlib import Path

import pytest

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "scripts"))

import prep  # noqa: E402


def pytest_addoption(parser):
    parser.addoption("--xlsx", type=Path, default=prep.DEFAULT_XLSX,
                     help="Excel del MITECO a validar (por defecto, el de data/raw)")


@pytest.fixture(scope="session")
def xlsx(request):
    return request.config.getoption("--xlsx")


@pytest.fixture(scope="session")
def df(xlsx):
    return prep.read_projects(xlsx)


@pytest.fixture(scope="session")
def geo():
    return prep.build_geometry(prep.DEFAULT_GEOJSON)
