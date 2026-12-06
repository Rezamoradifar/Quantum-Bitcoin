import hashlib,json,subprocess,tempfile,pathlib,os
UNIT=100_000_000
CAP=21_000_000*UNIT
INTERVAL=210_000
DIFFICULTY=3
CHAIN='QBX-testnet-v3'
def encode(x): return json.dumps(x,sort_keys=True,separators=(',',':')).encode()
def digest(x): return hashlib.sha3_512(encode(x)).hexdigest()
def run(*args): return subprocess.run(['openssl',*args],capture_output=True,check=True).stdout
def wallet(path):
 p=pathlib.Path(path); p.mkdir(mode=0o700,parents=True,exist_ok=False)
 run('genpkey','-algorithm','ML-DSA-87','-out',str(p/'private.pem')); os.chmod(p/'private.pem',0o600)
 pub=run('pkey','-in',str(p/'private.pem'),'-pubout','-outform','DER'); (p/'public.der').write_bytes(pub)
 return hashlib.sha3_256(pub).hexdigest()
def address(pub): return hashlib.sha3_256(bytes.fromhex(pub)).hexdigest()
def sign(path,to,amount,nonce):
 p=pathlib.Path(path); tx=dict(chain=CHAIN,pub=(p/'public.der').read_bytes().hex(),to=to,amount=amount,nonce=nonce)
 with tempfile.TemporaryDirectory() as d:
  f=pathlib.Path(d)/'msg'; f.write_bytes(encode(tx)); tx['sig']=run('pkeyutl','-sign','-rawin','-inkey',str(p/'private.pem'),'-in',str(f)).hex()
 return tx
def verify(tx):
 try:
  if set(tx)!= {'chain','pub','to','amount','nonce','sig'} or tx['chain']!=CHAIN: return False
  if len(tx['sig'])!=9254 or len(tx['pub'])>6000: return False
  with tempfile.TemporaryDirectory() as d:
   p=pathlib.Path(d); (p/'pub').write_bytes(bytes.fromhex(tx['pub'])); (p/'sig').write_bytes(bytes.fromhex(tx['sig'])); (p/'msg').write_bytes(encode({k:v for k,v in tx.items() if k!='sig'}))
   info=run('pkey','-pubin','-inform','DER','-in',str(p/'pub'),'-text','-noout')
   if b'ML-DSA-87' not in info: return False
   run('pkeyutl','-verify','-rawin','-pubin','-keyform','DER','-inkey',str(p/'pub'),'-in',str(p/'msg'),'-sigfile',str(p/'sig')); return True
 except (ValueError,TypeError,KeyError,subprocess.CalledProcessError): return False
def validaddr(a): return isinstance(a,str) and len(a)==64 and all(c in '0123456789abcdef' for c in a)
def reward(h): return (50*UNIT) >> min((h-1)//INTERVAL,64)
def validate(blocks):
 balances={}; nonces={}; prev='0'*128; supply=0
 for h,b in enumerate(blocks,1):
  if set(b)!= {'chain','height','prev','miner','txs','nonce'} or b['chain']!=CHAIN or b['height']!=h or b['prev']!=prev or not validaddr(b['miner']) or type(b['nonce']) is not int or b['nonce']<0 or not isinstance(b['txs'],list) or len(b['txs'])>100: raise ValueError('block')
  prev=digest(b)
  if not prev.startswith('0'*DIFFICULTY): raise ValueError('proof of work')
  for t in b['txs']:
   if not verify(t) or not validaddr(t['to']) or type(t['amount']) is not int or not 0<t['amount']<=CAP or type(t['nonce']) is not int: raise ValueError('transaction')
   a=address(t['pub']); n=nonces.get(a,0)
   if t['nonce']!=n or balances.get(a,0)<t['amount']: raise ValueError('balance or replay')
   balances[a]-=t['amount']; balances[t['to']]=balances.get(t['to'],0)+t['amount']; nonces[a]=n+1
  r=reward(h); supply+=r
  if supply>CAP: raise ValueError('supply')
  balances[b['miner']]=balances.get(b['miner'],0)+r
 return balances,nonces,supply
def mine(blocks,miner,txs=()):
 b=dict(chain=CHAIN,height=len(blocks)+1,prev=digest(blocks[-1]) if blocks else '0'*128,miner=miner,txs=list(txs),nonce=0)
 while not digest(b).startswith('0'*DIFFICULTY): b['nonce']+=1
 validate(blocks+[b]); return b
if __name__=='__main__':
 with tempfile.TemporaryDirectory() as d:
  a=wallet(pathlib.Path(d)/'alice'); b=wallet(pathlib.Path(d)/'bob'); chain=[mine([],a)]; t=sign(pathlib.Path(d)/'alice',b,UNIT,0); assert verify(t); assert not verify(dict(t,amount=2*UNIT)); chain.append(mine(chain,a,[t])); balances,_,supply=validate(chain); assert balances[b]==UNIT and balances[a]==99*UNIT and supply==100*UNIT
  for bad in [t,sign(pathlib.Path(d)/'alice',b,1000*UNIT,1)]:
   try: mine(chain,a,[bad])
   except ValueError: pass
   else: raise AssertionError('invalid spend accepted')
  assert sum(reward(1+i*INTERVAL)*INTERVAL for i in range(64))<=CAP
  print('PASS: ML-DSA-87 signature, tamper rejection, PoW, transfer, replay rejection, overspend rejection, supply cap')
