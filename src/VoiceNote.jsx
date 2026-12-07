import { useEffect, useRef, useState } from 'react';
import { ErrorText, Modal } from './ui.jsx';

export function VoiceNote({ close, choose }) {
  const [state, setState] = useState('ready');
  const [error, setError] = useState('');
  const [seconds, setSeconds] = useState(0);
  const recorder = useRef(null);
  const alive = useRef(false);
  const timer = useRef(null);
  const result = useRef(null);
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
      clearInterval(timer.current);
      if (recorder.current?.state === 'recording') recorder.current.stop();
      recorder.current?.stream.getTracks().forEach(track => track.stop());
      if (result.current) URL.revokeObjectURL(result.current.url);
    };
  }, []);

  async function record() {
    setError(''); setState('pending');
    let stream;
    try {
      const mime = ['audio/ogg;codecs=opus', 'audio/mp4;codecs=mp4a.40.2', 'audio/mp4']
        .find(type => window.MediaRecorder?.isTypeSupported(type));
      if (!mime || !navigator.mediaDevices?.getUserMedia) throw new Error('Voice recording is unavailable in this browser.');
      stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } });
      if (!alive.current) { stream.getTracks().forEach(track => track.stop()); return; }
      const input = new MediaRecorder(stream, { mimeType: mime, audioBitsPerSecond: 48000 });
      recorder.current = input;
      const chunks = [];
      let size = 0;
      input.ondataavailable = event => {
        if (event.data.size) { chunks.push(event.data); size += event.data.size; }
        if (size >= 19 * 1024 * 1024 && input.state === 'recording') input.stop();
      };
      const started = performance.now();
      input.onstop = () => {
        clearInterval(timer.current);
        stream.getTracks().forEach(track => track.stop());
        if (!alive.current) return;
        if (!size) { setError('No audio was recorded.'); setState('ready'); return; }
        const duration = Math.min(300, Math.max(1, Math.round((performance.now() - started) / 1000)));
        const file = new File(chunks, mime.includes('ogg') ? 'Voice message.ogg' : 'Voice message.m4a', { type: mime.split(';')[0] });
        result.current = { name: 'Voice message', recording: file, duration, url: URL.createObjectURL(file) };
        setSeconds(duration); setState('preview');
      };
      input.start(350); setState('recording');
      timer.current = setInterval(() => {
        const elapsed = Math.floor((performance.now() - started) / 1000);
        if (alive.current) setSeconds(elapsed);
        if (elapsed >= 300 && input.state === 'recording') input.stop();
      }, 250);
    } catch (problem) {
      stream?.getTracks().forEach(track => track.stop());
      if (alive.current) { setError(problem.message); setState('ready'); }
    }
  }

  return <Modal title="Voice message" close={close}>
    <ErrorText>{error}</ErrorText>
    {state === 'recording' && <p role="timer">Recording {Math.floor(seconds / 60)}:{String(seconds % 60).padStart(2, '0')}</p>}
    {state === 'preview' && <audio aria-label="Preview voice message" controls src={result.current.url} />}
    <div className="dialog-actions"><button className="secondary" onClick={close}>Cancel</button>
      {state === 'preview' ? <button className="primary" onClick={() => choose(result.current)}>Attach voice message</button> :
        state === 'recording' ? <button className="primary" onClick={() => recorder.current.stop()}>Stop recording</button> :
          <button className="primary" disabled={state === 'pending'} onClick={record}>Record</button>}</div>
  </Modal>;
}
