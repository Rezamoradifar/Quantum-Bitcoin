"""Independent, integer-only Core 0.7 state machine for the JSONL verifier."""
import re


def check(ok):
    if not ok:
        raise ValueError("invalid Core 0.7 action / 无效的 0.7 版操作")


def u(n):
    return type(n) is int and 0 <= n < 2**53


def match(pattern, s):
    return isinstance(s, str) and re.fullmatch(pattern, s)


TYPES = {
    'pay':'hp', 'token':'nsdp', 'transfer':'hhp', 'burn':'hp',
    'approve':'hhuu', 'spend':'hhhp', 'collection':'nsp', 'mint':'hphh',
    'move':'hph', 'delegate':'hph', 'sell':'hpp', 'list':'hpp',
    'buy':'hp', 'cancel':'h', 'deploy':'nc', 'call':'huu', 'fund':'hp'
}


def program(code, registers=None, env=None, release=None):
    check(type(code) is list and 0 < len(code) <= 64)
    running = env is not None
    stack, changed = [], False
    for op in code:
        check(u(op) or type(op) is str)
        if u(op):
            stack.append(op)
        elif op in ('A','B','HEIGHT','OWNER','FUNDS'):
            stack.append(env[op] if running else 0)
        elif match('GET[0-7]',op):
            stack.append(registers[int(op[3])] if running else 0)
        elif op == 'DUP':
            check(stack)
            stack.append(stack[-1])
        elif op in ('ADD','SUB','MUL','MIN','LT','EQ'):
            check(len(stack) >= 2)
            b, a = stack.pop(), stack.pop()
            result = {'ADD':a+b, 'SUB':a-b, 'MUL':a*b, 'MIN':min(a,b),
                      'LT':int(a<b), 'EQ':int(a==b)}[op] if running else 0
            check(u(result))
            stack.append(result)
        else:
            check(stack)
            n = stack.pop()
            if op == 'ASSERT':
                check(not running or n != 0)
                continue
            changed = True
            if match('SET[0-7]',op):
                if running:
                    registers[int(op[3])] = n
            else:
                check(op in ('REFUND','RELEASE'))
                if running:
                    check(env['FUNDS'] >= n)
                    env['FUNDS'] -= n
                    release(op,n)
        check(len(stack)<=16)
    check(changed and not stack)


def validate(a, fee, length):
    check(type(a) is list and a and type(a[0]) is str and a[0] in TYPES)
    op = a[0]
    check(len(a) == len(TYPES[op])+1 and length <= 512)
    for k,v in zip(TYPES[op],a[1:]):
        if k == 'h': check(match('[0-9a-f]{64}',v))
        if k == 'n': check(match('[A-Za-z0-9][A-Za-z0-9 ._-]{0,31}',v))
        if k == 's': check(match('[A-Z][A-Z0-9]{1,9}',v) and v != 'QBX')
        if k == 'p': check(u(v) and v > 0)
        if k == 'u': check(u(v))
        if k == 'd': check(u(v) and v <= 8)
        if k == 'c': program(v)
    extra = 1000 if op in ('deploy','token','collection') else 640 if op=='call' else 0
    check(u(fee) and fee == 100+2*length+extra)
    return fee + (a[2] if op in ('pay','fund','buy') else 0)


def apply(a, sender, tx, height, accounts, state):
    def credit(who, n):
        if n:
            acct = accounts.setdefault(who, {'balance':0, 'nonce':0})
            acct['balance'] += n
            check(u(acct['balance']))

    def put(k,v):
        if v is None or v == 0:
            state.pop(k,None)
        else:
            state[k] = {'data':v,'balance':0,'nonce':0}

    def value(k):
        return state[k]['data']

    def change(asset, owner, n):
        k = f'units:{asset}:{owner}'
        total = (value(k) if k in state else 0) + n
        check(u(total))
        put(k,total)

    op, key, *args = a
    if op == 'pay':
        check(sender != key)
        credit(key,args[0])
        return
    if op in ('token','collection','deploy'):
        k = 'asset:'+tx
        check(k not in state)
        d = dict(issuer=sender,name=key)
        if op == 'token':
            d.update(kind='QBX-20',symbol=args[0],decimals=args[1],supply=args[2])
            change(tx,sender,args[2])
        elif op == 'collection':
            d.update(kind='QBX-721',symbol=args[0],cap=args[1],minted=0)
        else:
            d.update(kind='QBX-VM1',code=args[0],slots=[0]*8,calls=0)
        put(k,d)
        return
    if op in ('buy','cancel'):
        offer = value('offer:'+key)
        if op == 'buy':
            check(sender != offer['seller'] and args[0] == offer['price'])
            credit(offer['seller'],args[0])
        else:
            check(sender == offer['seller'])
        if offer['kind'] == 'QBX-20':
            change(offer['asset'],sender,offer['units'])
        else:
            nft = value(f"nft:{offer['asset']}:{offer['serial']}")
            check(nft['listing'] == key and nft['owner'] == offer['seller'])
            nft.update(owner=sender,delegate=None,listing=None)
        put('offer:'+key,None)
        return
    k = 'asset:'+key
    asset = value(k)
    if op in ('transfer','burn','approve','spend','sell'):
        check(asset['kind']=='QBX-20')
        if op == 'transfer':
            change(key,sender,-args[1])
            change(key,args[0],args[1])
        elif op == 'burn':
            change(key,sender,-args[0])
            asset['supply'] -= args[0]
        elif op == 'sell':
            change(key,sender,-args[0])
            put('offer:'+tx,dict(seller=sender,asset=key,kind='QBX-20',units=args[0],price=args[1]))
        else:
            owner,delegate = (sender,args[0]) if op == 'approve' else (args[0],sender)
            name = f'allow:{key}:{owner}:{delegate}'
            old = value(name) if name in state else 0
            if op == 'approve':
                check(old==args[1])
                put(name,args[2])
            else:
                check(old>=args[2])
                change(key,owner,-args[2])
                change(key,args[1],args[2])
                put(name,old-args[2])
    elif op in ('mint','move','delegate','list'):
        check(asset['kind']=='QBX-721')
        name = f'nft:{key}:{args[0]}'
        if op == 'mint':
            check(asset['issuer']==sender and asset['minted']<asset['cap'] and name not in state)
            asset['minted'] += 1
            put(name,dict(owner=args[1],digest=args[2],delegate=None,listing=None))
            return
        nft = value(name)
        check(nft['listing'] is None and (sender==nft['owner'] or op=='move' and sender==nft['delegate']))
        if op=='move':
            nft.update(owner=args[1],delegate=None)
        elif op=='delegate':
            nft.update(delegate=None if args[1]==sender else args[1])
        else:
            nft.update(listing=tx,delegate=None)
            put('offer:'+tx,dict(seller=sender,asset=key,kind='QBX-721',serial=args[0],price=args[1]))
    else:
        check(asset['kind']=='QBX-VM1')
        if op=='fund':
            state[k]['balance'] += args[0]
        else:
            check(op=='call')
            env=dict(A=args[0],B=args[1],HEIGHT=height,OWNER=int(sender==asset['issuer']),FUNDS=state[k]['balance'])
            program(asset['code'],asset['slots'],env,
                    lambda op,n:credit(sender if op=='RELEASE' else asset['issuer'],n))
            state[k]['balance']=env['FUNDS']
            asset['calls']+=1

