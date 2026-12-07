"""Package a root-mounted public build for the existing Pages download."""
from pathlib import Path
from zipfile import ZipFile, ZIP_DEFLATED
import sys

web, destination = map(Path, sys.argv[1:])
assert '/Racing-game/preview/' not in (web/'drive.html').read_text()
assert (web/'sw.js').is_file()
files = [path for path in sorted(web.rglob('*')) if path.is_file()]
assert not any(any(term in path.name.lower() for term in ['bmw', 'cavallo','veneno','private-credits']) for path in files)
launcher = Path(__file__).resolve().parent/'release'
with ZipFile(destination,'w',ZIP_DEFLATED,compresslevel=8) as bundle:
    for path in files:
        bundle.write(path,Path('APEX-RUSH/web')/path.relative_to(web))
    for path in launcher.iterdir():
        bundle.write(path,Path('APEX-RUSH')/path.name)
with ZipFile(destination) as bundle:
    assert bundle.testzip() is None
