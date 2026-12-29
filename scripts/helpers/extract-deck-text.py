import os
from pathlib import Path
from html.parser import HTMLParser
import json,sys
class Slides(HTMLParser):
 def __init__(self):super().__init__();self.depth=0;self.active=None;self.buf=[];self.slides=[];self.hidden=0;self.all=[]
 def handle_starttag(self,tag,attrs):
  a=dict(attrs)
  if tag in ['script','style']:self.hidden+=1
  if tag not in ['br','hr','img','meta','link','input','source','wbr','area','base','embed','param','track','col']:
   self.depth+=1
   if 'slide' in a.get('class','').split() and self.active is None:self.active=self.depth;self.buf=[]
 def handle_endtag(self,tag):
  if tag in ['script','style']:self.hidden=max(0,self.hidden-1)
  if self.active==self.depth and self.active is not None:
   self.slides.append(' '.join(self.buf));self.active=None;self.buf=[]
  self.depth=max(0,self.depth-1)
 def handle_data(self,data):
  data=' '.join(data.split())
  if data and not self.hidden:
   self.all.append(data)
   if self.active is not None:self.buf.append(data)
source=Path(sys.argv[1]);target=Path(sys.argv[2])
if source.suffix.lower() in ['.html','.htm']:
 parser=Slides();parser.feed(source.read_text(errors='replace'));pages=parser.slides
 if not pages:
  text=' '.join(parser.all)
  if len(text)<800:raise ValueError('No readable slide deck in HTML; the file is an application shell or lacks business-case text.')
  pages=[text]
 method='Original HTML slide-container text; scripts were not executed. Visual design was not assessed.'
else:
 from pypdf import PdfReader
 document=PdfReader(source);pages=[page.extract_text() or '' for page in document.pages]
 method='Secondary local PDF text extraction used because the primary PDF reader could not establish readable competition text.'
output={'count':len(pages),'images':[{'page':i+1,'text':s[:2000],'truncated':len(s)>2000} for i,s in enumerate(pages[:5])],'method':method}
target.write_text(json.dumps(output,indent=2));print(json.dumps({'pages':len(pages),'characters':sum(len(x['text']) for x in output['images'])}))
