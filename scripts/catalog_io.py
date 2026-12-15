"""File operations shared by the catalog importers."""

from contextlib import contextmanager
from pathlib import Path
from tempfile import NamedTemporaryFile

from jra.sources import json_text


def atomic_json(path, data):
    path.parent.mkdir(exist_ok=True, parents=True)
    with NamedTemporaryFile(mode="w", encoding="utf-8", newline="\n", dir=path.parent, delete=False) as handle:
        temporary = Path(handle.name)
        handle.write(json_text(data))
    try:
        temporary.replace(path)
    finally:
        temporary.unlink(missing_ok=True)


@contextmanager
def update_lock(path):
    lock = path.with_suffix(".update-lock")
    with lock.open("x", encoding="utf-8"):
        pass
    try:
        yield
    finally:
        lock.unlink()
