import { useState } from 'react';
import { LockKey } from '@phosphor-icons/react';
import { api, ok, errText } from '../lib/api';
import { PinPrompt } from '../lib/ui';

// Create (or change) the transaction PIN. `current` is asked first when changing.
export default function PinSetup({ changing, onDone, onClose }: { changing?: boolean; onDone: () => void; onClose?: () => void }) {
  const [step, setStep] = useState<'current' | 'new' | 'confirm'>(changing ? 'current' : 'new');
  const [cur, setCur] = useState(''); const [first, setFirst] = useState('');
  const titles = { current: ['Current PIN', 'Enter your current PIN'], new: ['Create your PIN', 'Choose 6 digits you will remember'], confirm: ['Confirm your PIN', 'Enter the same 6 digits again'] }[step];

  const submit = async (pin: string): Promise<string | null> => {
    if (step === 'current') { setCur(pin); setStep('new'); return null; }
    if (step === 'new') { setFirst(pin); setStep('confirm'); return null; }
    if (pin !== first) { setStep('new'); setFirst(''); return 'PINs did not match. Start again.'; }
    const r = await api.call('/api/pin/set', { pin: await api.sealField(pin, 'pin'), current: changing ? await api.sealField(cur, 'pin-current') : undefined });
    if (ok(r)) { onDone(); return null; }
    if (r.data?.error === 'weak_pin') { setStep('new'); setFirst(''); return 'Too easy to guess (like 123456). Pick another.'; }
    if (changing) { setStep('current'); return r.data?.error === 'wrong_pin' ? 'Current PIN was incorrect.' : errText(r.data?.error); }
    return errText(r.data?.error);
  };
  return (
    <div className="app flow center" style={{ paddingTop: '14vh' }}>
      <div className="avatar" style={{ margin: '0 auto 20px' }}><LockKey size={30} weight="duotone" /></div>
      <h1 style={{ margin: '0 0 6px', letterSpacing: -.5 }}>{changing ? 'Change PIN' : 'Secure your money'}</h1>
      <p className="lead">Your PIN approves every withdrawal and purchase.</p>
      <PinPrompt inline key={step} title={titles[0]} subtitle={titles[1]} onSubmit={submit} onClose={onClose ?? (() => {})} />
    </div>
  );
}
