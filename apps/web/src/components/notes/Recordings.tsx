import type { Attachment, FullNote } from '@openkeep/shared';
import { type SyntheticEvent, useId, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import deleteSvg from '../../assets/icons/delete-48.svg?raw';
import downloadSvg from '../../assets/icons/download.svg?raw';
import pauseSvg from '../../assets/icons/pause-circle-filled.svg?raw';
import playMarkSvg from '../../assets/icons/play-arrow.svg?raw';
import playSvg from '../../assets/icons/play-circle.svg?raw';
import { useAttachmentMutations } from '../../hooks/use-attachment-mutations.js';
import { attachmentFileUrl } from '../../lib/attachments-api.js';
import { formatPlayTime, recordingFileName } from '../../lib/audio-recording.js';
import type { CardLayout } from '../../lib/card-html.js';
import { formatHistoryStamp } from '../../lib/dates.js';
import { isLocalMedia } from '../../lib/media-outbox.js';
import { Icon } from '../Icon.js';
import { IconButton } from '../IconButton.js';
import { AudioTranscript } from './AudioTranscript.js';

export const recordingsOf = (note: FullNote) => note.attachments.filter((a) => a.kind === 'audio');

/** All a card says of its recordings (Keep): one small mark, however many there are. */
export function RecordingMark({ layout }: { layout: CardLayout }) {
  const { t } = useTranslation('search');
  return (
    <Icon
      svg={playMarkSvg}
      size={18}
      label={t('type_audio')}
      className={`mt-4 mb-1.5 text-(--k-glyph) opacity-40 ${layout === 'list' ? 'ml-4 compact:ml-3 max-md:ml-3' : 'ml-3'}`}
    />
  );
}

/**
 * The recordings of an open note, under its chips (Keep, MATRIX AUD-01): when
 * each was made, a line to scrub and the times. The first play opens it for
 * good, with the download and the bin under the line.
 */
export function Recordings({
  note,
  editable,
  transcripts,
}: {
  note: FullNote;
  editable: boolean;
  /**
   * Show the transcript control under each recording (an extra): `engineOn`
   * says whether this instance can transcribe. Null hides it.
   */
  transcripts: { engineOn: boolean } | null;
}) {
  const recordings = recordingsOf(note);
  if (recordings.length === 0) return null;
  return (
    <div className="flex-none py-[15px] text-[12.5px] text-on-surface leading-[normal]">
      {recordings.map((att) => (
        <div key={att.id} className="my-[10px]">
          <Player
            noteId={note.id}
            recording={att}
            url={attachmentFileUrl(att.id)}
            editable={editable}
          />
          {/* A recording still waiting in this browser has nothing to transcribe yet. */}
          {transcripts && !isLocalMedia(att.id) && (transcripts.engineOn || att.text !== null) && (
            <AudioTranscript
              noteId={note.id}
              attachment={att}
              editable={editable}
              engineOn={transcripts.engineOn}
            />
          )}
        </div>
      ))}
    </div>
  );
}

/** Arrow keys go over a recording five seconds at a time. */
const KEY_STEP_S = 5;

const buttonClass =
  'mx-2 inline-flex flex-none items-center justify-center rounded-full border border-transparent text-(--k-glyph) opacity-54 outline-none hover:bg-(--k-hover-strong) hover:opacity-87 focus-visible:border-(--k-focus-frame-faint) compact:mx-1 max-md:mx-1';

function Player({
  noteId,
  recording,
  url,
  editable,
}: {
  noteId: string;
  recording: Attachment;
  /** This browser's copy of a recording just made, the server's once it is there. */
  url: string;
  editable: boolean;
}) {
  const { t, i18n } = useTranslation('notes');
  const m = useAttachmentMutations();
  const audioRef = useRef<HTMLAudioElement>(null);
  const stampId = useId();
  /** Null until the browser knows. */
  const [length, setLength] = useState<number | null>(null);
  const [at, setAt] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [open, setOpen] = useState(false);
  /** The knob comes with the first play or the first touch of the line. */
  const [knob, setKnob] = useState(false);
  /**
   * The line is held: a press goes to that point at once, a drag only shows
   * where it is and goes there when it is let go (Keep).
   */
  const held = useRef<'pressed' | 'dragged' | null>(null);
  /** Sent to its end only to find out how long it is. */
  const measuring = useRef(false);
  const [src, setSrc] = useState(url);
  // Another copy would cut a play short, so that waits.
  if (src !== url && !playing) setSrc(url);

  const measure = (e: SyntheticEvent<HTMLAudioElement>) => {
    const audio = e.currentTarget;
    if (audio.duration === Number.POSITIVE_INFINITY) {
      // Chrome writes no length into what it records, and finds it out when
      // asked for the end.
      measuring.current = true;
      audio.currentTime = Number.MAX_SAFE_INTEGER;
    } else if (Number.isFinite(audio.duration)) {
      if (measuring.current) audio.currentTime = 0;
      measuring.current = false;
      setLength(audio.duration);
    }
  };
  const toggle = () => {
    const audio = audioRef.current;
    if (!audio) return;
    setOpen(true);
    setKnob(true);
    if (!audio.paused) audio.pause();
    // Refused when the browser cannot play it: the download is right below.
    else void audio.play().catch(() => undefined);
  };
  const seek = (seconds: number) => {
    const audio = audioRef.current;
    if (!audio || length === null) return;
    const to = Math.min(length, Math.max(0, seconds));
    if (held.current !== 'dragged') audio.currentTime = to;
    if (held.current === 'pressed') held.current = 'dragged';
    setAt(to);
    setKnob(true);
  };
  const letGo = () => {
    if (held.current === 'dragged' && audioRef.current) audioRef.current.currentTime = at;
    held.current = null;
  };

  const share = length ? Math.min(100, Math.floor((at / length) * 100)) : 0;
  return (
    <div className={open ? 'border-(--k-recording-rule) border-y py-[10px]' : ''}>
      {/* biome-ignore lint/a11y/useMediaCaption: user-recorded audio notes have no caption track */}
      <audio
        ref={audioRef}
        preload="metadata"
        src={src}
        onDurationChange={measure}
        onTimeUpdate={(e) => {
          if (!measuring.current && !held.current) setAt(e.currentTarget.currentTime);
        }}
        onPlay={() => setPlaying(true)}
        onPause={() => setPlaying(false)}
        onEnded={(e) => {
          e.currentTarget.currentTime = 0;
          setPlaying(false);
        }}
        onError={() => setOpen(true)}
      />
      <div className="mt-[5px] flex items-center whitespace-nowrap pr-[15px]">
        <IconButton
          svg={playing ? pauseSvg : playSvg}
          label={t(playing ? 'pauseAudio' : 'playAudio')}
          aria-describedby={stampId}
          size={34}
          iconSize={24}
          bare
          className={buttonClass}
          onClick={toggle}
        />
        <span id={stampId} className="m-1">
          {formatHistoryStamp(recording.createdAt, i18n.language)}
        </span>
        <div className="relative mx-[15px] h-[33px] min-w-0 flex-1">
          <input
            type="range"
            aria-label={t('playbackPosition')}
            aria-describedby={stampId}
            aria-valuetext={`${formatPlayTime(at)} / ${formatPlayTime(length ?? 0)}`}
            className="peer recording-line absolute inset-0"
            min={0}
            max={length ?? 0}
            step="any"
            value={at}
            disabled={length === null}
            onPointerDown={() => {
              held.current = 'pressed';
            }}
            onPointerUp={letGo}
            onPointerCancel={letGo}
            onChange={(e) => seek(e.target.valueAsNumber)}
            onKeyDown={(e) => {
              const by = { ArrowLeft: -1, ArrowDown: -1, ArrowRight: 1, ArrowUp: 1 }[e.key];
              if (!by) return;
              e.preventDefault();
              seek(at + by * KEY_STEP_S);
            }}
          />
          <span className="pointer-events-none absolute inset-x-0 top-[15px] h-[3px] rounded-[3px] bg-(--k-recording-line) outline-offset-4 peer-focus-visible:outline-(--primary) peer-focus-visible:outline-2" />
          <span
            style={{ width: `${share}%` }}
            className="pointer-events-none absolute top-[15px] left-0 h-[3px] rounded-[3px] bg-(--k-recording-played)"
          />
          {knob && (
            <span
              style={{ left: `${share}%` }}
              className="pointer-events-none absolute top-[10px] -ml-[7px] size-3 rounded-full bg-(--k-recording-played)"
            />
          )}
        </div>
        <span className="m-1">{formatPlayTime(at)}</span>
        <span>/</span>
        <span className="m-1">{formatPlayTime(length ?? 0)}</span>
      </div>
      {open && (
        <div className="flex h-[37px] items-start whitespace-nowrap pt-[5px]">
          <a
            href={url}
            download={recordingFileName(recording.mime)}
            aria-describedby={stampId}
            className="mx-2 flex items-center gap-[17px] rounded-[4px] py-2 pr-[10px] pl-[5px] font-display font-medium text-(--k-close-text) text-sm leading-5 tracking-[0.25px] outline-none hover:bg-(--k-recording-hover) focus:bg-(--k-text-button-focus) focus:hover:bg-(--k-text-button-both) compact:mx-1 max-md:mx-1"
          >
            <Icon svg={downloadSvg} size={24} className="-my-0.5 text-(--k-glyph)" />
            {t('downloadAudio')}
          </a>
          {editable && (
            <IconButton
              svg={deleteSvg}
              label={t('removeAudio')}
              aria-describedby={stampId}
              size={34}
              iconSize={24}
              bare
              className={`${buttonClass} ml-auto`}
              onClick={() => {
                audioRef.current?.pause();
                m.removeWithUndo(noteId, [recording.id], t('audioDeleted'));
              }}
            />
          )}
        </div>
      )}
    </div>
  );
}
