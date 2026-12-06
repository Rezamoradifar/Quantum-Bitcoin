"""Explicit opt-in CPU miner for a local experimental node."""
import argparse,time
from node import request
from qbx import validaddr,digest
p=argparse.ArgumentParser();p.add_argument('address');p.add_argument('--url',default='http://127.0.0.1:3003');p.add_argument('--blocks',type=int,default=1);p.add_argument('--delay',type=float,default=1);a=p.parse_args()
if not validaddr(a.address) or a.blocks<1 or a.delay<0: p.error('invalid arguments')
for i in range(a.blocks):
 b=request(a.url+'/mine',{'address':a.address}); print('Mined',b['height'],digest(b),flush=True);time.sleep(a.delay)
