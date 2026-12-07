import { useRef, useState } from 'react';
import { ErrorText, Modal } from './ui.jsx';

export function ComposerAction({ kind, api, group, topic, close, send }) {
  const poll = kind === 'poll';
  const [question, setQuestion] = useState('');
  const [options, setOptions] = useState(['', '']);
  const [bot, setBot] = useState('');
  const [query, setQuery] = useState('');
  const [results, setResults] = useState(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const attempt = useRef(null);
  async function run(work) {
    if (busy) return;
    setBusy(true); setError('');
    try { await work(); } catch (e) { setError(e.message); }
    finally { setBusy(false); }
  }
  async function deliver(selection) {
    const signature = JSON.stringify(selection);
    if (attempt.current?.signature !== signature) attempt.current = { signature,
      nonce: (crypto.getRandomValues(new BigUint64Array(1))[0] >> 1n).toString() };
    await send(selection, attempt.current.nonce);
    close();
  }
  return <Modal title={poll ? 'Create a poll' : 'Apps'} close={() => { if (!busy) close(); }}>
    <form onSubmit={event => {
      event.preventDefault();
      void run(async () => poll ? deliver({ kind: 'poll', question: question.trim(), options: options.map(value => value.trim()) }) :
        setResults(await api.inlineResults(group, topic, bot, query)));
    }}>
      {poll ? <>
        <label>Question<input required maxLength={300} value={question} onChange={event => setQuestion(event.target.value)} /></label>
        {options.map((value, i) => <label key={i}>Answer {i + 1}<input required value={value} maxLength={100}
          onChange={event => setOptions(options.map((option, index) => index === i ? event.target.value : option))} /></label>)}
        {options.length < 10 && <button type="button" className="text-button" onClick={() => setOptions([...options, ''])}>Add an answer</button>}
      </> : <>
        <label>Telegram inline bot<input placeholder="@username" required autoCapitalize="none" autoCorrect="off" maxLength={33} value={bot}
          onChange={event => { setBot(event.target.value); setResults(null); }} /></label>
        <label>Search<input maxLength={250} value={query} onChange={event => { setQuery(event.target.value); setResults(null); }} /></label>
      </>}
      <ErrorText>{error}</ErrorText>
      <div className="dialog-actions"><button className="primary" disabled={busy || (poll && (!question.trim() || options.some(value => !value.trim())))}>{poll ? 'Send poll' : 'Find results'}</button></div>
    </form>
    {!poll && results && <div className="search-results">
      {!results.items.length && <p>No results from this app.</p>}
      {results.items.map(item => <button key={item.id} disabled={busy} aria-label={'Send ' + item.name} onClick={() => run(() =>
        deliver({ kind: 'inline', queryId: results.queryId, id: item.id }))}><span><strong>{item.name}</strong><small>{item.description || 'Send to this conversation'}</small></span></button>)}
    </div>}
  </Modal>;
}

export function MessagePoll({ poll, vote }) {
  const [choice, setChoice] = useState([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const voted = poll.answers.some(answer => answer.chosen);
  async function submit(options) {
    setBusy(true); setError('');
    try { await vote(options); setChoice([]); } catch (e) { setError(e.message); }
    finally { setBusy(false); }
  }
  return <section className="message-poll" aria-label="Poll">
    <strong>{poll.question}</strong>
    {poll.answers.map(answer => <button key={answer.option} type="button" aria-pressed={answer.chosen || choice.includes(answer.option)}
      disabled={busy || poll.closed || voted} onClick={() => {
        if (!poll.multiple) { void submit([answer.option]); return; }
        setChoice(choice.includes(answer.option) ? choice.filter(x => x !== answer.option) : [...choice, answer.option]);
      }}><span>{answer.text}</span>{(voted || poll.closed) && <small>{answer.count}</small>}</button>)}
    {poll.multiple && !poll.closed && !voted && <button disabled={busy || !choice.length} onClick={() => submit(choice)}>Vote</button>}
    <small>{poll.total} {poll.total === 1 ? 'vote' : 'votes'}{poll.closed && ' · Closed'}</small><ErrorText>{error}</ErrorText>
  </section>;
}
