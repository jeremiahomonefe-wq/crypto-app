import { useState } from 'react';
import { CaretDown } from '@phosphor-icons/react';
import { Header } from '../lib/ui';

const ARTICLES: [string, string][] = [
  ['How selling crypto works', 'Open Assets, pick a crypto and get your own permanent deposit address. Send that crypto there from any wallet or exchange. When the network confirms it, we convert it to naira at the rate of that moment and add it to your balance. You can then withdraw to your bank.'],
  ['Choose the right network', 'The same coin can exist on several networks (for example USDT on Tron, Ethereum or Solana). The address and the network must match exactly. Sending on the wrong network can mean your funds are lost or delayed, so check the network name on the asset page before you send.'],
  ['Minimum deposits', 'Every asset has a minimum deposit, shown on its page. Smaller deposits are held for review instead of being credited immediately. If you are below the minimum, send a little more to the same address and the held amount is released.'],
  ['Rates and fees', 'The rate is fixed when your deposit is confirmed, not when you send it, so it can move while the transaction is on the network. Use the converter for an estimate. Withdrawal fees, if any, are shown before you confirm.'],
  ['Buying crypto', 'Pick an asset and an amount, and we show the naira price locked for 60 seconds. Choose one of your saved addresses and confirm with your PIN. The network fee is deducted from the amount sent, so you receive slightly less than the amount you bought.'],
  ['Keep your account safe', 'We never ask for your PIN, password or verification codes. New bank accounts and crypto addresses unlock after 24 hours, and so do withdrawals after a PIN change. Turn on balance hiding in public, review where you are signed in under Security, and sign out of shared devices.'],
  ['What if I sent the wrong asset?', 'Do not send again. Contact support with the transaction hash. Some wrong-asset deposits can be recovered, and any recovered amount is credited to your balance once processed.'],
  ['Levels and daily limits', 'You earn points when you sell or buy crypto. As your level rises, your daily withdrawal limit rises with it. See the benefits table under Rewards.'],
];
export default function Learn({ onBack }: { onBack: () => void }) {
  const [open, setOpen] = useState<number | null>(0);
  return (<><Header title="Learn" onBack={onBack} /><p className="lead">Short guides to get the most out of your wallet.</p>
    {ARTICLES.map(([t, b], i) => (<div className="article" key={t}><button className="row" style={{ width: '100%', justifyContent: 'space-between' }} onClick={() => setOpen(open === i ? null : i)} aria-expanded={open === i}><h3 style={{ margin: 0, textAlign: 'left' }}>{t}</h3><CaretDown size={18} weight="bold" style={{ transform: open === i ? 'rotate(180deg)' : undefined, transition: 'transform .2s', flex: 'none' }} /></button>{open === i && <p style={{ marginTop: 10 }}>{b}</p>}</div>))}</>);
}
