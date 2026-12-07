"""Package a previously verified production build and the editable source."""
from pathlib import Path
from zipfile import ZipFile, ZIP_DEFLATED
import shutil
import hashlib
import json

root=Path(__file__).resolve().parent.parent
dist=root/'dist'
source_version=json.loads((root/'package.json').read_text())['version']
build_version=json.loads((dist/'version.json').read_text())['version']
if build_version!=source_version:
    raise SystemExit(f'Build is {build_version}, expected {source_version}. Run npm run build before packaging.')
if (dist/'scripts'/'perf').exists():
    raise SystemExit('The player ZIP requires the normal production build.')
release=root/'artifacts'/'release'
release.mkdir(parents=True, exist_ok=True)
web=release/'web'
if web.exists():
    shutil.rmtree(web)
shutil.copytree(dist,web)
for source in (root/'scripts'/'release').iterdir():
    if source.is_file():
        shutil.copy2(source,release/source.name)
with ZipFile(root/'artifacts'/'apex-rush-web.zip','w',ZIP_DEFLATED,compresslevel=8) as archive:
    for file in sorted(release.rglob('*')):
        if file.is_file():
            archive.write(file,Path('APEX-RUSH')/file.relative_to(release))
with ZipFile(root/'artifacts'/'apex-rush-source.zip','w',ZIP_DEFLATED,compresslevel=8) as archive:
    for name in ['src','public','scripts','tests','docs','.github']:
        for file in sorted((root/name).rglob('*')):
            if file.is_file() and '__pycache__' not in file.parts:
                archive.write(file,Path('Racing-game')/file.relative_to(root))
    for file in sorted(root.iterdir()):
        if file.is_file() and (file.suffix in ['.md','.json','.ts','.html','.mjs'] or file.name=='.gitignore'):
            archive.write(file,Path('Racing-game')/file.name)
    evidence = ['imported-art-release.json','imported-art-browser.json','imported-art-review.json','lf-garage.png','lf-mobile.png','imported-city-0.png','imported-city-850.png','imported-city-1270.png','imported-city-1780.png','next-asset-intake.json','neon-streaming-review.json','neon-review.json','streaming-garage.json','streaming-race.json','neon-0.png','neon-270.png','neon-1270.png','neon-1780.png','neon-2320.png','wall-before.txt','collision-review.json','wall-coast-browser.json','wall-city-browser.json','wall-coast-left.png','wall-coast-right.png','wall-city-left.png','wall-city-right.png','browser-rerun.json','ramp-before.txt','ramp-review.json','ramp-coast-browser.json','ramp-city-browser.json','ramp-coast-climb.png','ramp-coast-jump.png','ramp-city-climb.png','ramp-city-jump.png','audio-render.json','engine-demo.wav','bmw-garage.png','bmw-mobile.png','bmw-race.png','sound-contact-review.json','audit-review.json','asset-intake.json','solstice-browser.json','startup-baseline.json','startup-review.json','unit-results.json','browser-results.json','dependency-audit.json','performance.json','production-smoke.json','hosting-smoke.json','visual-review.json',
                'garage-final.png','spectre-final.png','stratos-final.png','solstice-final.png','solstice-rear.png','solstice-mobile.png','garage-final.jpg','ultra-garage.png','race-loading.png','reverse-driving.png','coast-grid.png','city-grid.png','coast-start.png','coast-final.png','city-final.png','mobile-garage.png','mobile-race.png','results.png','production-race.png']
    for name in evidence:
        file=root/'artifacts'/name
        if file.exists():
            archive.write(file,Path('Racing-game')/'artifacts'/name)
    for name in ['phase0-performance.json','phase0-browser.json','phase1-performance.json','phase1-browser.json',
                 'phase1-production-smoke.json','phase1-captures/harbor-before-after.jpg',
                 'phase1-captures/phase1-bonnet.png','phase1-captures/phase1-cockpit.png',
                 'phase2-performance.json','phase2-browser.json','phase2-production-smoke.json',
                 'phase2-wall-city.json','phase2-wall-coast.json',
                 'phase2-perfect-nitro.png','phase2-sprint-results.png','phase3-rival-balance.json',
                 'phase3-browser.json','phase3-performance.json','phase3-production-smoke.json',
                 'phase3-ghost.png','phase3-duel.png','phase4-route-audit.json','phase4-route-performance.json',
                 'phase4-harbor-performance.json','phase4-scenes.json','phase4-browser.json',
                 'phase4-production-smoke.json','phase4-saltline-rain.png','phase4-race-selection.png',
                 'phase5-vehicle-audit.json','phase5-browser.json','phase5-credit-browser.json','phase5-garage-timing.json',
                 'phase5-performance.json','phase5-production-smoke.json',
                 'phase5-garage.png','phase5-photo.png',
                 'phase6-career-economy.json','phase6-browser.json','phase6-replay-browser.json','phase6-performance.json',
                 'phase6-production-smoke.json','public-preview-smoke.json',
                 'phase6-career.png','phase6-mobile-career.png',
                 'phase7-asset-delivery.json','phase7-integrated-soak.json','phase7-performance.json',
                 'phase7-personal-cars.json','phase7-offline-browser.json','phase7-installability.json',
                 'phase7-school-browser.json','phase7-accessibility-browser.json','phase7-public-assets.json',
                 'phase7-performance-verified.json',
                 'phase7-veneno-garage.png',
                 'phase7-cavallo-575-garage.png','phase7-veneno-race.png','phase7-cavallo-575-race.png',
                 'release40-personal-cars.json','release40-performance.json',
                 'release40-forest.png','release40-forest-browser.json']:
        report=root/'artifacts'/name
        if report.is_file():
            archive.write(report,Path('Racing-game')/report.relative_to(root))
checksums=[]
for name in ['apex-rush-web.zip','apex-rush-source.zip']:
    path=root/'artifacts'/name
    with ZipFile(path) as archive:
        assert archive.testzip() is None
        print(name,path.stat().st_size,'bytes',len(archive.namelist()),'files')
    checksums.append(f'{hashlib.sha256(path.read_bytes()).hexdigest()}  {name}')
(root/'artifacts'/'SHA256SUMS.txt').write_text('\n'.join(checksums)+'\n')
