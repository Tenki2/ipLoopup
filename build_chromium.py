#!/usr/bin/env python3
"""Build ipLoopup for Chromium using only the Python standard library."""
import argparse
import json
import shutil
from pathlib import Path

ROOT = Path(__file__).resolve().parent
parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument('output', type=Path, help='New directory for the unpacked Chromium extension')
args = parser.parse_args()
out = args.output.resolve()
if out.exists():
    parser.error('Output directory already exists; use a new directory.')
shutil.copytree(ROOT / 'extension', out)
for file in (ROOT / 'chromium-support').iterdir():
    shutil.copy2(file, out / file.name)
(out / 'background.js').unlink()
(out / 'lens.svg').unlink()
manifest_path = out / 'manifest.json'
manifest = json.loads(manifest_path.read_text())
manifest.pop('browser_specific_settings', None)
manifest['minimum_chrome_version'] = '127'
manifest['permissions'].append('offscreen')
manifest['background'] = {'service_worker': 'worker.js'}
for config in manifest['content_scripts']:
    config['js'].insert(0, 'compat.js')
manifest['icons'] = {str(size): f'icon-{size}.png' for size in (16, 32, 48, 96, 128)}
manifest['action']['default_icon'] = {str(size): f'icon-{size}.png' for size in (16, 32, 48)}
manifest_path.write_text(json.dumps(manifest, indent=2) + '\n')
settings = out / 'settings.html'
settings.write_text(settings.read_text().replace('<script src="settings.js">', '<script src="compat.js"></script>\n    <script src="settings.js">'))
content = out / 'content.js'
original = """    const caret = document.caretPositionFromPoint(x, y);
    const node = caret?.offsetNode;"""
replacement = """    const caret = document.caretPositionFromPoint?.(x, y);
    const legacy = caret ? null : document.caretRangeFromPoint?.(x, y);
    const node = caret?.offsetNode ?? legacy?.startContainer;"""
code = content.read_text()
if original not in code or 'const offset = caret.offset;' not in code:
    raise RuntimeError('Shared content script changed; update Chromium caret adapter.')
content.write_text(code.replace(original, replacement).replace('const offset = caret.offset;', 'const offset = caret?.offset ?? legacy?.startOffset;').replace('Open ipLoopup from the Firefox toolbar.', 'Open ipLoopup from the browser toolbar.'))
print(out)
