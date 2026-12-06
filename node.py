"""Experimental QBX node. Trusted local RPC; explicit peer synchronization."""
import argparse,json,os,pathlib,tempfile,threading,urllib.request
from http.server import BaseHTTPRequestHandler,ThreadingHTTPServer
import qbx
MAX=16*1024*1024
class Node:
 def __init__(self,path):
  self.path=pathlib.Path(path); self.lock=threading.RLock(); self.blocks=json.loads(self.path.read_text()) if self.path.exists() else []; qbx.validate(self.blocks); self.pool=[]
 def save(self,blocks):
  qbx.validate(blocks); self.path.parent.mkdir(parents=True,exist_ok=True)
  with tempfile.NamedTemporaryFile(mode='w',dir=self.path.parent,delete=False) as f:
   json.dump(blocks,f); f.flush(); os.fsync(f.fileno()); name=f.name
  os.replace(name,self.path); self.blocks=blocks; self.pool=[]
 def submit(self,t):
  with self.lock:
   balances,nonces,_=qbx.validate(self.blocks)
   for tx in self.pool+[t]:
    if not qbx.verify(tx) or not qbx.validaddr(tx['to']) or type(tx['amount']) is not int or not 0<tx['amount']<=qbx.CAP or type(tx['nonce']) is not int: raise ValueError('invalid transaction')
    a=qbx.address(tx['pub']); b=tx['to']; n=nonces.get(a,0)
    if tx['nonce']!=n or balances.get(a,0)<tx['amount']: raise ValueError('balance or nonce')
    balances[a]-=tx['amount']; balances[b]=balances.get(b,0)+tx['amount']; nonces[a]=n+1
   if len(self.pool)>=100: raise ValueError('pool full')
   self.pool.append(t)
 def adopt(self,blocks):
  with self.lock:
   if not isinstance(blocks,list) or len(blocks)<=len(self.blocks): return False
   self.save(blocks); return True
 def mine(self,address):
  with self.lock:
   b=qbx.mine(self.blocks,address,self.pool); self.save(self.blocks+[b]); return b
 def status(self):
  with self.lock:
   _,_,s=qbx.validate(self.blocks); return dict(height=len(self.blocks),supply=s,tip=qbx.digest(self.blocks[-1]) if self.blocks else None,pending=len(self.pool))
def request(url,data=None):
 r=urllib.request.Request(url,data=None if data is None else qbx.encode(data),headers={'Content-Type':'application/json'}); 
 with urllib.request.urlopen(r,timeout=30) as f:
  raw=f.read(MAX+1)
  if len(raw)>MAX: raise ValueError('response too large')
  return json.loads(raw)
def serve(n,port):
 class Handler(BaseHTTPRequestHandler):
  def reply(self,obj,code=200):
   raw=qbx.encode(obj); self.send_response(code); self.send_header('Content-Type','application/json'); self.send_header('Content-Length',str(len(raw))); self.end_headers(); self.wfile.write(raw)
  def do_GET(self):
   with n.lock:
    if self.path=='/status': self.reply(n.status())
    elif self.path=='/chain': self.reply(n.blocks)
    elif self.path.startswith('/balance/'):
     a=self.path.split('/')[-1]; b,k,_=qbx.validate(n.blocks); self.reply(dict(balance=b.get(a,0),nonce=k.get(a,0)))
    else: self.reply({'error':'not found'},404)
  def do_POST(self):
   try:
    size=int(self.headers.get('Content-Length','0'))
    if not 0<size<=MAX: raise ValueError('size')
    self.connection.settimeout(10); data=json.loads(self.rfile.read(size))
    if self.path=='/tx': n.submit(data); result={'accepted':True}
    elif self.path=='/mine': result=n.mine(data['address'])
    elif self.path=='/sync': result={'adopted':n.adopt(data)}
    else: return self.reply({'error':'not found'},404)
    self.reply(result)
   except Exception as e: self.reply({'error':str(e)},400)
 ThreadingHTTPServer(('127.0.0.1',port),Handler).serve_forever()
def main():
 p=argparse.ArgumentParser(); p.add_argument('--url',default='http://127.0.0.1:3003'); s=p.add_subparsers(dest='cmd',required=True)
 a=s.add_parser('serve'); a.add_argument('--port',type=int,default=3003); a.add_argument('--data',default='chain.json')
 a=s.add_parser('wallet'); a.add_argument('path'); a=s.add_parser('mine'); a.add_argument('address'); a=s.add_parser('balance'); a.add_argument('address'); a=s.add_parser('send'); a.add_argument('wallet'); a.add_argument('to'); a.add_argument('units',type=int); a=s.add_parser('sync'); a.add_argument('peer'); s.add_parser('status')
 x=p.parse_args(); u=x.url
 if x.cmd=='serve': return serve(Node(x.data),x.port)
 if x.cmd=='wallet': result=qbx.wallet(x.path)
 elif x.cmd=='mine': result=request(u+'/mine',{'address':x.address})
 elif x.cmd=='balance': result=request(u+'/balance/'+x.address)
 elif x.cmd=='status': result=request(u+'/status')
 elif x.cmd=='sync': result=request(u+'/sync',request(x.peer+'/chain'))
 elif x.cmd=='send':
  a=qbx.address((pathlib.Path(x.wallet)/'public.der').read_bytes().hex()); nonce=request(u+'/balance/'+a)['nonce']; result=request(u+'/tx',qbx.sign(x.wallet,x.to,x.units,nonce))
 print(json.dumps(result,indent=2))
if __name__=='__main__': main()
