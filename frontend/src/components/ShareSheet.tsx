'use client';

import { useEffect, useRef, useState } from 'react';
import { useT } from '../i18n';
import { Icon } from './Icon';

type Kind = 'story' | 'link';
type Picture = { url: string; file: File } | 'failed' | null;

export interface Shared {
  /** the file's name, without its ending */
  name: string;
  title: string;
  /** the page's address with the shared hour in it, and the card a chat shows for it */
  path: string;
  card: string;
  /** draws the picture for a story */
  story: () => Promise<Blob>;
}

/** The share button and its sheet: a tall picture for a story, or the page's link with the card it will carry. */
export function ShareSheet({ shared, label, className = 'btn' }: { shared: Shared; label?: string; className?: string }) {
  const { lang } = useT();
  const th = lang === 'th';
  const dialog = useRef<HTMLDialogElement>(null);
  const [open, setOpen] = useState(false);
  const [kind, setKind] = useState<Kind>('story');
  const [pictures, setPictures] = useState<Record<Kind, Picture>>({ story: null, link: null });
  const [copied, setCopied] = useState(false);
  // what was shared when the sheet opened: the hour may move on behind it
  const [was, setWas] = useState(shared);

  useEffect(() => {
    if (!open) return;
    if (!dialog.current?.open) dialog.current?.showModal();
    let gone = false;
    const urls: string[] = [];
    const load = async (k: Kind, blob: Promise<Blob>, ending: string) => {
      try {
        const file = new File([await blob], `${was.name}${ending}`, { type: ending.endsWith('png') ? 'image/png' : 'image/jpeg' });
        if (gone) return;
        const url = URL.createObjectURL(file);
        urls.push(url);
        setPictures((p) => ({ ...p, [k]: { url, file } }));
      } catch {
        if (!gone) setPictures((p) => ({ ...p, [k]: 'failed' }));
      }
    };
    // both at once, before a button is pressed: Safari shares only straight from the tap
    void load('story', was.story(), '-story.jpg');
    void load('link', fetch(was.card).then((r) => (r.ok ? r.blob() : Promise.reject(new Error(String(r.status))))), '.png');
    return () => {
      gone = true;
      urls.forEach((u) => URL.revokeObjectURL(u));
      setPictures({ story: null, link: null });
      setCopied(false);
    };
  }, [open, was]);

  const picture = pictures[kind];
  const file = picture && picture !== 'failed' ? picture.file : null;
  const canFile = !!file && !!navigator.canShare?.({ files: [file] });
  const canLink = open && typeof navigator.share === 'function';
  const link = open ? new URL(was.path, location.origin).href : '';
  const send = (data: ShareData) => navigator.share(data).catch(() => {}); // closing the system's sheet is not an error
  const save = () => {
    if (!picture || picture === 'failed') return;
    const a = document.createElement('a');
    a.href = picture.url;
    a.download = picture.file.name;
    a.click();
  };

  return (
    <>
      <button
        type="button"
        className={className}
        aria-label={label ? undefined : th ? 'แชร์' : 'Share'}
        onClick={() => {
          setWas(shared);
          setOpen(true);
        }}
      >
        <Icon name="share" />
        {label}
      </button>
      {open && (
        <dialog
          ref={dialog}
          className="share-sheet"
          data-tone="smoke"
          aria-label={th ? `แชร์${was.title}` : `Share ${was.title}`}
          onClose={() => setOpen(false)}
          onClick={(e) => e.target === e.currentTarget && e.currentTarget.close()}
        >
          <div className="share-body">
            <div className="share-head">
              <div className="share-kinds" role="radiogroup" aria-label={th ? 'แบบที่แชร์' : 'What to share'}>
                {(['story', 'link'] as const).map((k) => (
                  <button key={k} type="button" role="radio" aria-checked={kind === k} onClick={() => setKind(k)}>
                    {k === 'story' ? (th ? 'สตอรี่' : 'Story') : th ? 'ลิงก์' : 'Link'}
                  </button>
                ))}
              </div>
              <button type="button" className="icon-btn" aria-label={th ? 'ปิด' : 'Close'} onClick={() => dialog.current?.close()}>
                <Icon name="close" />
              </button>
            </div>

            <div className="share-picture" data-kind={kind} aria-busy={!picture}>
              {picture === 'failed' ? (
                <p>{th ? 'สร้างรูปไม่สำเร็จ ลองเปิดใหม่อีกครั้ง' : 'The picture could not be made. Try again.'}</p>
              ) : (
                picture && <img src={picture.url} alt={kind === 'story' ? (th ? 'รูปสำหรับสตอรี่' : 'Picture for a story') : th ? 'การ์ดที่ขึ้นพร้อมลิงก์' : 'The card shown with the link'} />
              )}
            </div>

            {kind === 'story' ? (
              <div className="share-actions">
                {canFile && (
                  <button type="button" className="btn btn--primary btn--lg" onClick={() => send({ files: [file!] })}>
                    <Icon name="share" /> {th ? 'แชร์รูป' : 'Share picture'}
                  </button>
                )}
                <button type="button" className={`btn btn--lg${canFile ? '' : ' btn--primary'}`} disabled={!file} onClick={save}>
                  <Icon name="download" /> {th ? 'บันทึกรูป' : 'Save picture'}
                </button>
                {canFile && <p className="share-note">{th ? 'เลือก Instagram แล้วกด "สตอรี่"' : 'Pick Instagram, then "Story"'}</p>}
              </div>
            ) : (
              <div className="share-actions">
                {canLink && (
                  <button type="button" className="btn btn--primary btn--lg" onClick={() => send({ title: was.title, url: link })}>
                    <Icon name="share" /> {th ? 'แชร์ลิงก์' : 'Share link'}
                  </button>
                )}
                <button
                  type="button"
                  className={`btn btn--lg${canLink ? '' : ' btn--primary'}`}
                  onClick={() => navigator.clipboard?.writeText(link).then(() => setCopied(true), () => {})}
                >
                  <Icon name={copied ? 'check' : 'link'} /> <span aria-live="polite">{copied ? (th ? 'คัดลอกแล้ว' : 'Copied') : th ? 'คัดลอกลิงก์' : 'Copy link'}</span>
                </button>
                <p className="share-note">{th ? 'ในแชตจะขึ้นเป็นการ์ดนี้ พร้อมข้อมูลของชั่วโมงที่แชร์' : 'Chats show this card, with the forecast of the hour you shared'}</p>
              </div>
            )}
          </div>
        </dialog>
      )}
    </>
  );
}
