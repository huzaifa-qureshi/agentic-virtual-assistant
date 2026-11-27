import { useEffect, useRef, useState, type ReactNode } from 'react';
import { FileArchive, FileCode2, FileText, File as FileIcon, Globe, Play } from 'lucide-react';
import { api, type BoardItem } from '../api';
import { youtubeId } from '../../../src/core/board';

/** Tints for notes and sections (picked in the card's hover bar). */
export const NOTE_COLORS = ['#F2C94C', '#F2994A', '#EB5757', '#B67DF2', '#4F8EF7', '#3DBE7A'];

/** Resolve a board file to something <img>/<video> can load (an API URL, or an object URL in the browser app). */
export function useAssetUrl(projectId: string, file?: string) {
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    let live = true;
    if (!file) return;
    api.boardAssetUrl(projectId, file).then((u) => live && setUrl(u), () => live && setUrl(null));
    return () => {
      live = false;
    };
  }, [projectId, file]);
  return url;
}

/** A small Markdown subset for notes: headings, bullets, checkboxes, bold, italics, code and links. */
export function NoteText({ text }: { text: string }) {
  const lines = text.split('\n');
  const inline = (s: string, key: number): ReactNode => {
    const parts: ReactNode[] = [];
    const re = /(\*\*[^*]+\*\*|`[^`]+`|\*[^*]+\*|https?:\/\/[^\s)]+)/g;
    let last = 0;
    let m: RegExpExecArray | null;
    while ((m = re.exec(s))) {
      if (m.index > last) parts.push(s.slice(last, m.index));
      const t = m[0];
      if (t.startsWith('**')) parts.push(<b key={m.index}>{t.slice(2, -2)}</b>);
      else if (t.startsWith('`')) parts.push(<code key={m.index}>{t.slice(1, -1)}</code>);
      else if (t.startsWith('*')) parts.push(<i key={m.index}>{t.slice(1, -1)}</i>);
      else
        parts.push(
          <a key={m.index} href={t} target="_blank" rel="noopener" onPointerDown={(e) => e.stopPropagation()}>
            {t.replace(/^https?:\/\//, '').slice(0, 40)}
          </a>,
        );
      last = m.index + t.length;
    }
    parts.push(s.slice(last));
    return <span key={key}>{parts}</span>;
  };
  return (
    <div className="note-text">
      {lines.map((l, i) => {
        if (/^#{1,3}\s/.test(l)) return <div key={i} className="note-h">{inline(l.replace(/^#{1,3}\s/, ''), i)}</div>;
        if (/^\s*[-*]\s\[( |x)\]\s/i.test(l)) {
          const done = /\[x\]/i.test(l);
          return (
            <div key={i} className={done ? 'note-li done' : 'note-li'}>
              <span className="note-check">{done ? '■' : '□'}</span>
              {inline(l.replace(/^\s*[-*]\s\[( |x)\]\s/i, ''), i)}
            </div>
          );
        }
        if (/^\s*[-*]\s/.test(l)) return <div key={i} className="note-li"><span className="note-bullet" />{inline(l.replace(/^\s*[-*]\s/, ''), i)}</div>;
        if (!l.trim()) return <div key={i} className="note-gap" />;
        return <div key={i}>{inline(l, i)}</div>;
      })}
    </div>
  );
}

export function NoteBody({ item, editing, onDone }: { item: BoardItem; editing: boolean; onDone: (text: string, height?: number) => void }) {
  const ref = useRef<HTMLTextAreaElement>(null);
  const [draft, setDraft] = useState(item.text ?? '');
  useEffect(() => {
    if (editing) {
      setDraft(item.text ?? '');
      requestAnimationFrame(() => {
        const t = ref.current;
        if (t) {
          t.focus();
          t.setSelectionRange(t.value.length, t.value.length);
        }
      });
    }
  }, [editing]); // eslint-disable-line react-hooks/exhaustive-deps
  if (editing) {
    return (
      <textarea
        ref={ref}
        className="note-edit"
        value={draft}
        placeholder="Write something…"
        onChange={(e) => setDraft(e.target.value)}
        onPointerDown={(e) => e.stopPropagation()}
        onKeyDown={(e) => {
          e.stopPropagation();
          if (e.key === 'Escape' || (e.key === 'Enter' && (e.ctrlKey || e.metaKey))) (e.target as HTMLTextAreaElement).blur();
        }}
        onBlur={(e) => onDone(draft, e.currentTarget.scrollHeight + 28)}
      />
    );
  }
  return item.text?.trim() ? <NoteText text={item.text} /> : <div className="note-empty">Empty note</div>;
}

export function ImageBody({ projectId, item }: { projectId: string; item: BoardItem }) {
  const url = useAssetUrl(projectId, item.file);
  return url ? <img className="board-img" src={url} alt={item.text || item.name || ''} draggable={false} /> : <div className="board-img loading" />;
}

export function VideoBody({ projectId, item }: { projectId: string; item: BoardItem }) {
  const url = useAssetUrl(projectId, item.file);
  return url ? (
    <video className="board-video" src={url} controls preload="metadata" onPointerDown={(e) => e.stopPropagation()} />
  ) : (
    <div className="board-img loading" />
  );
}

export function LinkBody({ item }: { item: BoardItem }) {
  const [playing, setPlaying] = useState(false);
  const url = item.url ?? '';
  const yt = youtubeId(url);
  let host = url;
  try {
    host = new URL(url).hostname.replace(/^www\./, '');
  } catch {}
  const title = item.text || item.meta?.title || host;
  const image = yt ? `https://i.ytimg.com/vi/${yt}/hqdefault.jpg` : item.meta?.image;
  return (
    <div className="link-card">
      {yt && playing ? (
        <iframe
          className="link-embed"
          src={`https://www.youtube-nocookie.com/embed/${yt}?autoplay=1`}
          title={title}
          allow="autoplay; encrypted-media; picture-in-picture"
          allowFullScreen
        />
      ) : image ? (
        <div className="link-thumb" style={{ backgroundImage: `url("${image}")` }}>
          {yt && (
            <button
              className="link-play"
              title="Play"
              onPointerDown={(e) => e.stopPropagation()}
              onClick={(e) => {
                e.stopPropagation();
                setPlaying(true);
              }}
            >
              <Play size={18} fill="currentColor" />
            </button>
          )}
        </div>
      ) : null}
      <div className="link-meta">
        <img className="link-favicon" src={`https://${host}/favicon.ico`} alt="" onError={(e) => (e.currentTarget.style.visibility = 'hidden')} />
        <div className="link-text">
          <div className="link-title">{title}</div>
          {item.meta?.description && !image && <div className="link-desc">{item.meta.description}</div>}
          <div className="link-host">
            <Globe size={10} /> {item.meta?.site || host}
          </div>
        </div>
      </div>
    </div>
  );
}

export function FileBody({ item }: { item: BoardItem }) {
  const name = item.name || item.file?.split('/').pop() || 'File';
  const ext = (name.split('.').pop() ?? '').toUpperCase();
  const Icon = /^(ZIP|RAR|7Z|TAR|GZ)$/.test(ext) ? FileArchive : /^(JS|TS|TSX|JSX|PY|JSON|HTML|CSS|SQL|SH)$/.test(ext) ? FileCode2 : /^(MD|TXT|PDF|DOCX?)$/.test(ext) ? FileText : FileIcon;
  return (
    <div className="file-card">
      <div className="file-icon">
        <Icon size={20} />
        <span>{ext.slice(0, 4)}</span>
      </div>
      <div className="file-text">
        <div className="file-name">{name}</div>
        <div className="file-size">{item.size ? formatBytes(item.size) : 'File'}</div>
      </div>
    </div>
  );
}

export function SwatchBody({ item }: { item: BoardItem }) {
  return (
    <div className="swatch-card">
      <div className="swatch-color" style={{ background: item.color ?? '#888' }} />
      <div className="swatch-meta">
        <span className="mono">{(item.color ?? '').toUpperCase()}</span>
        {item.text && <span className="swatch-name">{item.text}</span>}
      </div>
    </div>
  );
}

export function formatBytes(n: number) {
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${Math.round(n / 1024)} KB`;
  return `${(n / 1024 / 1024).toFixed(1)} MB`;
}
