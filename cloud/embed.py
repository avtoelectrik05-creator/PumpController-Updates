from pathlib import Path
import base64,hashlib,json,re
root=Path(__file__).parent
html=(root/'panel.html').read_text(encoding='utf-8')
script=re.search(r'<script>(.*?)</script>',html,re.S).group(1)
digest=base64.b64encode(hashlib.sha256(script.encode()).digest()).decode()
(root/'worker.mjs').write_text('const PANEL='+json.dumps(html,ensure_ascii=False)+';\nconst SCRIPT_HASH='+json.dumps(digest)+';\n'+(root/'worker-core.mjs').read_text(),encoding='utf-8')
