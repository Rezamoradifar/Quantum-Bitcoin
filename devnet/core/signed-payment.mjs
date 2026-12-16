import { CAP, NETWORK, checkTransfer, txid, requireRule } from "./network.mjs";

// A signed file is bearer authorization. Restrict its use to an explicit,
// short review. Nothing leaves the device until the user asks for submission,
// except the sender's public address for the fresh account query.
export async function inspectSigned(file, read, now=Date.now) {
  requireRule(file?.size>0 && file.size<=16384, "Invalid transfer");
  const raw=await file.text();
  let tx;
  try { tx=JSON.parse(raw); } catch { throw Error("Invalid JSON file"); }
  requireRule(raw===JSON.stringify(tx) && tx?.chain===NETWORK,"Invalid transfer");
  const from=checkTransfer(tx,{balance:CAP,nonce:tx.nonce});
  const data=await read({account:from});
  requireRule(data.network===NETWORK && data.account?.address===from,"Chain mismatch");
  checkTransfer(tx,data.account);
  return Object.freeze({from,to:tx.to,nonce:tx.nonce,amount:tx.amount,network:NETWORK,
    signed:Object.freeze(tx),id:txid(tx),expires:now()+120000});
}

export function checkedSubmission(order, account, now=Date.now()) {
  const tx=order.signed;
  requireRule(order.network===NETWORK && account?.address===order.from &&
    Number.isSafeInteger(account.balance) && Number.isSafeInteger(order.expires) &&
    order.expires>now && order.expires<=now+120000 &&
    tx?.to===order.to && tx.amount===order.amount && tx.nonce===order.nonce,
    "Review this transfer again.");
  requireRule(checkTransfer(tx,account)===order.from && txid(tx)===order.id,
    "Invalid transfer");
  return tx;
}
