import { useEffect, useRef, useState } from 'react';
import { IdentificationCard, Camera, ShieldCheck, Lock } from '@phosphor-icons/react';
import { api, ok, errText, DEMO } from '../lib/api';
import { Btn, Field, Note } from '../lib/ui';

function Selfie({ onShot }: { onShot: (b64: string) => void }) {
  const video = useRef<HTMLVideoElement>(null); const stream = useRef<MediaStream | undefined>(undefined); const [err, setErr] = useState('');
  useEffect(() => {
    navigator.mediaDevices?.getUserMedia({ video: { facingMode: 'user', width: { ideal: 720 }, height: { ideal: 720 } } })
      .then((s) => { stream.current = s; if (video.current) { video.current.srcObject = s; video.current.play(); } })
      .catch(() => setErr('Allow camera access to take your verification selfie.'));
    return () => stream.current?.getTracks().forEach((t) => t.stop());
  }, []);
  function shoot() {
    const v = video.current; if (!v) return;
    const s = Math.min(v.videoWidth, v.videoHeight), c = document.createElement('canvas'); c.width = c.height = 640;
    c.getContext('2d')!.drawImage(v, (v.videoWidth - s) / 2, (v.videoHeight - s) / 2, s, s, 0, 0, 640, 640);
    onShot(c.toDataURL('image/jpeg', 0.85).split(',')[1]);
  }
  return (<>
    <div className="cam">{err ? <Camera size={56} weight="duotone" className="mut" /> : <video ref={video} playsInline muted />}</div>
    {err && <Note kind="bad">{err}</Note>}
    <Btn onClick={DEMO && err ? () => onShot('x'.repeat(1200)) : shoot} disabled={!!err && !DEMO}><Camera size={22} weight="bold" />{DEMO && err ? 'Use sample photo' : 'Take selfie'}</Btn>
  </>);
}

export default function Kyc({ onDone }: { onDone: () => void }) {
  const [step, setStep] = useState<'bvn' | 'selfie'>('bvn'); const [bvn, setBvn] = useState(''); const [agree, setAgree] = useState(false);
  const [busy, setBusy] = useState(false); const [err, setErr] = useState('');

  async function submit(selfie: string) {
    setBusy(true); setErr('');
    const r = await api.call('/api/kyc/verify', { bvn: await api.sealField(bvn, 'bvn'), selfie: await api.sealField(selfie, 'selfie') });
    if (ok(r)) { if (!r.data.provisioned) await api.call('/api/kyc/provision'); return onDone(); }
    setBusy(false); setStep('selfie');
    setErr(r.data?.locked || r.data?.error === 'locked' ? 'Too many attempts. Please try again in an hour.' : errText(r.data?.error));
  }
  return (
    <div className="app flow">
      <div className="head"><div className="avatar" style={{ width: 52, height: 52 }}><IdentificationCard size={28} weight="duotone" /></div><h1>Verify your identity</h1></div>
      {step === 'bvn' ? (<>
        <p className="lead">We verify your BVN with a quick selfie. It takes about a minute and keeps your money safe.</p>
        <Field label="Bank Verification Number (BVN)"><input className="input" inputMode="numeric" maxLength={11} value={bvn} onChange={(e) => setBvn(e.target.value.replace(/\D/g, ''))} placeholder="11 digits" autoComplete="off" /></Field>
        <Note kind="info" icon={<Lock size={22} weight="duotone" />}>Your BVN and selfie are encrypted on your device before they leave it. We never store your selfie and never show your BVN.</Note>
        <label className="row" style={{ marginBottom: 22, alignItems: 'flex-start' }}><input type="checkbox" checked={agree} onChange={(e) => setAgree(e.target.checked)} style={{ width: 22, height: 22, marginTop: 2 }} /><span className="mut" style={{ lineHeight: 1.4 }}>I agree to my BVN and selfie being used to verify my identity.</span></label>
        <Btn disabled={bvn.length !== 11 || !agree} onClick={() => setStep('selfie')}>Continue</Btn>
      </>) : (<>
        <p className="lead">Look straight at the camera in good light. Remove glasses or a hat if you can.</p>
        {err && <Note kind="bad">{err}</Note>}
        {busy ? <Btn busy>Verifying</Btn> : <Selfie onShot={submit} />}
        {!busy && <Btn variant="ghost" onClick={() => { setStep('bvn'); setErr(''); }}>Change BVN</Btn>}
        <p className="center mut" style={{ fontSize: 13 }}><ShieldCheck size={16} weight="fill" style={{ verticalAlign: -3 }} /> Verified by Dojah</p>
      </>)}
    </div>
  );
}
