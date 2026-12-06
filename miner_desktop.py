"""Experimental desktop miner. Requires local QBX v0.3 node and Tk."""
import tkinter as tk
from tkinter import ttk
import threading, queue
from node import request
from qbx import validaddr, UNIT

URL = "http://127.0.0.1:3003"
root = tk.Tk()
root.title("QBX Miner — TESTNET ONLY")
root.geometry("640x360")
address = tk.StringVar()
status = tk.StringVar(value="Idle — no real funds")
rewards = tk.StringVar(value="0")
events = queue.Queue()
stop = threading.Event()
worker = None

def mine(addr):
    count = 0
    try:
        while not stop.is_set():
            block = request(URL + "/mine", {"address": addr})
            count += 1
            balance = request(URL + "/balance/" + addr)["balance"]
            events.put(("update", count, balance))
            if stop.wait(1): break
    except Exception as exc:
        events.put(("error", str(exc)))
    finally:
        events.put(("done",))

def start():
    global worker
    addr = address.get().strip()
    if not validaddr(addr):
        status.set("Enter a valid QBX testnet address")
        return
    if worker and worker.is_alive(): return
    stop.clear()
    start_button.config(state="disabled")
    stop_button.config(state="normal")
    status.set("Mining on local node")
    worker = threading.Thread(target=mine, args=(addr,), daemon=True)
    worker.start()

def halt():
    stop.set()
    status.set("Stopping after current block request")

def poll():
    while not events.empty():
        event = events.get()
        if event[0] == "update":
            rewards.set(f"{event[2] / UNIT:.8f} QBX (wallet balance)")
            status.set(f"Blocks requested and returned: {event[1]}")
        elif event[0] == "error": status.set(event[1])
        elif event[0] == "done":
            start_button.config(state="normal")
            stop_button.config(state="disabled")
            if stop.is_set(): status.set("Stopped")
    root.after(150, poll)

def close():
    stop.set()
    root.destroy()

ttk.Label(root,text="QBX MINER",font=("TkDefaultFont",24,"bold")).pack(pady=15)
ttk.Label(root,text="Experimental testnet — no monetary value").pack()
ttk.Label(root,text="Local wallet address").pack(pady=(15,3))
ttk.Entry(root,textvariable=address,width=68).pack()
ttk.Label(root,textvariable=rewards,font=("TkDefaultFont",16)).pack(pady=15)
start_button=ttk.Button(root,text="Start mining",command=start)
start_button.pack()
stop_button=ttk.Button(root,text="Stop mining",command=halt,state="disabled")
stop_button.pack(pady=5)
ttk.Label(root,textvariable=status,wraplength=600).pack(pady=10)
root.protocol("WM_DELETE_WINDOW",close)
root.after(150,poll)
root.mainloop()
