import {useEffect, useRef} from 'react';

export type AlertDetail = {title: string; body: string};

export default function JourneyAlert({detail, onDismiss}: {detail: AlertDetail; onDismiss: () => void}) {
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const element = dialog.current;
    element?.showModal();
    return () => element?.close();
  }, []);
  return <dialog ref={dialog} className="journey-alert-screen" onCancel={onDismiss}
    aria-labelledby="journey-alert-title" aria-describedby="journey-alert-body">
    <article>
      <small>Fog Mode · Journey alert</small>
      <h1 id="journey-alert-title">{detail.title}</h1>
      <p id="journey-alert-body">{detail.body}</p>
      <button className="primary-action" onClick={onDismiss} autoFocus>Back to journey</button>
    </article>
  </dialog>;
}
