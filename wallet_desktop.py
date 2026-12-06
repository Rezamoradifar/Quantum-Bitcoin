"""Local experimental wallet. Never use for real funds."""
import tkinter as tk
from tkinter import ttk, filedialog, messagebox
from pathlib import Path
from decimal import Decimal
import qbx
from node import request
URL="http://127.0.0.1:3003"
root=tk.Tk()
root.title("QBX Wallet — TESTNET ONLY")
root.geometry("720x420")
path=tk.StringVar()
addr=tk.StringVar()
balance=tk.StringVar(value="Unavailable")
dest=tk.StringVar()
amount=tk.StringVar()
def load(p):
    p=Path(p)
    a=qbx.address((p/"public.der").read_bytes().hex())
    path.set(str(p)); addr.set(a); balance.set("Unavailable")
def guard(fn):
    try: fn()
    except Exception as e: messagebox.showerror("QBX",str(e))
def create():
    p=filedialog.asksaveasfilename(title="Choose a new wallet directory")
    if p:
        qbx.wallet(p); load(p)
def open_wallet():
    p=filedialog.askdirectory()
    if p: load(p)
def refresh():
    if not qbx.validaddr(addr.get()): raise ValueError("Open a wallet first")
    r=request(URL+"/balance/"+addr.get())
    balance.set(str(Decimal(r["balance"])/qbx.UNIT)+" test QBX")
def send():
    if not path.get() or not qbx.validaddr(dest.get()): raise ValueError("Invalid wallet or recipient")
    n=Decimal(amount.get())*qbx.UNIT
    if not n.is_finite() or n!=n.to_integral_value() or not 0<n<=qbx.CAP: raise ValueError("Invalid amount")
    if not messagebox.askyesno("Confirm test transfer",f"Send {amount.get()} test QBX to {dest.get()}?"): return
    nonce=request(URL+"/balance/"+addr.get())["nonce"]
    tx=qbx.sign(path.get(),dest.get(),int(n),nonce)
    request(URL+"/tx",tx)
    messagebox.showinfo("QBX","Submitted to local pending pool; not confirmed until mined.")
def copy():
    root.clipboard_clear(); root.clipboard_append(addr.get())
ttk.Label(root,text="Quantum Bitcoin Wallet",font=("TkDefaultFont",22,"bold")).pack(pady=12)
ttk.Label(root,text="TESTNET ONLY — unencrypted local keys — no real funds").pack()
bar=ttk.Frame(root); bar.pack(pady=10)
for label,fn in [("Create wallet",create),("Open wallet",open_wallet),("Refresh balance",refresh),("Copy address",copy)]:
    ttk.Button(bar,text=label,command=lambda f=fn:guard(f)).pack(side="left",padx=4)
ttk.Entry(root,textvariable=addr,width=70,state="readonly").pack(pady=5)
ttk.Label(root,textvariable=balance,font=("TkDefaultFont",18)).pack(pady=10)
for label,var in [("Recipient testnet address",dest),("Amount in QBX",amount)]:
    ttk.Label(root,text=label).pack()
    ttk.Entry(root,textvariable=var,width=70).pack(pady=4)
ttk.Button(root,text="Send test transaction",command=lambda:guard(send)).pack(pady=12)
root.mainloop()
