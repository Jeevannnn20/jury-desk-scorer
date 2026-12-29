import os
from pathlib import Path
import json,sys,subprocess,shutil
folder=Path(os.environ['JURY_RUN_DIR'])/'materials'/sys.argv[1]
state=json.loads((folder/'acquisition.json').read_text());proto=state['prototype'];src=folder/proto['file'];kind=proto['kind']
if kind=='image':
 from PIL import Image
 target=folder/'prototype-image.pdf'
 if not target.exists():
  with Image.open(src) as image:image.convert('RGB').save(target,'PDF',resolution=144)
elif kind=='document':
 if src.suffix.lower()=='.pdf':target=src
 else:
  output=folder/'converted-prototype';output.mkdir(exist_ok=True);target=output/(src.stem+'.pdf')
  if not target.exists():
   process=subprocess.run([os.environ.get('SOFFICE_BINARY') or shutil.which('soffice') or '/Applications/LibreOffice.app/Contents/MacOS/soffice','--headless','--norestore','--convert-to','pdf','--outdir',str(output),str(src)],capture_output=True,timeout=120)
   if process.returncode or not target.exists():raise ValueError('Submitted prototype presentation could not be rendered locally.')
else:target=src
(folder/'prototype-ready.json').write_text(json.dumps({'kind':kind,'file':str(target),'source':str(src)},indent=2))
print(json.dumps({'id':sys.argv[1],'kind':kind,'ready':True}))
