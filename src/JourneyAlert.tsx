import {useEffect, useRef} from 'react';

import {alertPreview} from './alertPreview';

export type AlertDetail = {title: string; body: string; summary?:string};

export default function JourneyAlert({detail, onDismiss}: {detail: AlertDetail; onDismiss: () => void}) {
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const element = dialog.current;
    element?.showModal();
    return () => element?.close();
  }, []);
  const summary=detail.summary??alertPreview(detail.title,detail.body);
  return <dialog ref={dialog} className="journey-alert-screen" onCancel={onDismiss}
    aria-labelledby="journey-alert-title" aria-describedby="journey-alert-body">
    <article>
      
      <h1 id="journey-alert-title">{detail.title}</h1>
      <p id="journey-alert-body">{summary}</p>
      {summary!==detail.body&&<details key={detail.body}><summary>Train details</summary><p>{detail.body}</p></details>}
      <button className="primary-action" onClick={onDismiss} autoFocus>Back to journey</button>
    </article>
  </dialog>;
}
