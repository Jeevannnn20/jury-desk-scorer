import os
from pathlib import Path
import json,sys,subprocess,zipfile,shutil
root=Path(os.environ['JURY_RUN_DIR'])
sid=sys.argv[1];folder=root/'materials'/sid
state=json.loads((folder/'acquisition.json').read_text())
result={'id':sid,'notes':[]}
try:
 if not state.get('deck'):raise ValueError('The submitted deck could not be downloaded.')
 src=folder/state['deck']['file'];ext=state['deck']['extension']
 if ext=='pdf':
  if b'%PDF-' not in src.read_bytes()[:1024]:raise ValueError('The deck link did not return a PDF.')
  result['file']=str(src.relative_to(root));result['status']='ready'
 elif ext in ['html','htm']:
  target=folder/'deck-html-text.json'
  p=subprocess.run([sys.executable,str(Path(__file__).resolve().parent/'extract-deck-text.py'),str(src),str(target)],capture_output=True,text=True,timeout=30)
  if p.returncode or not target.exists():raise ValueError('No readable business-case deck in the submitted HTML; it may be an application shell.')
  result.update(file=str(src.relative_to(root)),textFile=str(target),status='ready');result['notes'].append('Scored existing HTML slide text in original order; scripts and visual styling are not assessed.')
 elif ext in ['pptx','ppt','docx','doc','odp','odt','key']:
  converted=folder/'converted';converted.mkdir(exist_ok=True)
  target=converted/(src.stem+'.pdf')
  if not target.exists():
   p=subprocess.run([os.environ.get('SOFFICE_BINARY') or shutil.which('soffice') or '/Applications/LibreOffice.app/Contents/MacOS/soffice','--headless','--norestore','--convert-to','pdf','--outdir',str(converted),str(src)],capture_output=True,text=True,timeout=120)
   if p.returncode or not target.exists():raise ValueError('The submitted presentation/document could not be converted to a readable PDF.')
  result.update(file=str(target.relative_to(root)),status='ready');result['notes'].append('Converted the existing '+ext.upper()+' to PDF locally; source retained.')
 elif ext in ['png','jpg','jpeg']:
  from PIL import Image
  target=folder/'image-deck.pdf'
  if not target.exists():
   with Image.open(src) as im:im.convert('RGB').save(target,'PDF',resolution=144)
  result.update(file=str(target.relative_to(root)),status='ready');result['notes'].append('A submitted image is treated as a one-page deck; no additional slides were reconstructed.')
 elif ext=='zip':
  with zipfile.ZipFile(src) as z:
   names=[i for i in z.infolist() if not i.is_dir() and Path(i.filename).suffix.lower() in ['.pdf','.pptx','.ppt','.odp','.docx','.doc','.odt'] and '__MACOSX' not in i.filename and i.file_size<30_000_000]
   if len(names)!=1:raise ValueError('The archive does not identify a unique business-case document; no deck was inferred from code.')
   item=names[0]
   if item.file_size>max(1,item.compress_size)*100:raise ValueError('Unusual archive expansion was not processed.')
   document_ext=Path(item.filename).suffix.lower();target=folder/('archived-deck'+document_ext);target.write_bytes(z.read(item))
   if document_ext!='.pdf':
    converted=folder/'converted';converted.mkdir(exist_ok=True);rendered=converted/'archived-deck.pdf'
    if not rendered.exists():
     p=subprocess.run([os.environ.get('SOFFICE_BINARY') or shutil.which('soffice') or '/Applications/LibreOffice.app/Contents/MacOS/soffice','--headless','--norestore','--convert-to','pdf','--outdir',str(converted),str(target)],capture_output=True,text=True,timeout=120)
     if p.returncode or not rendered.exists():raise ValueError('The archived presentation/document could not be converted to a readable PDF.')
    target=rendered
   result.update(file=str(target.relative_to(root)),status='ready');result['notes'].append('Read the unique existing '+document_ext[1:].upper()+' from the submitted archive and converted locally where needed; no project source code executed.')
 else:raise ValueError('No usable deck: the deck field contains '+ext.upper()+', rather than a PDF or presentation/document.')
except Exception as e:
 result.update(status='unavailable',error=str(e))
(folder/'deck-ready.json').write_text(json.dumps(result,indent=2))
print(json.dumps({'id':sid,'status':result['status'],'error':result.get('error')}))
