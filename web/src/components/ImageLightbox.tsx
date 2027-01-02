import { useEffect, useId, useRef, useState } from 'react';
import type { ApiEmailBody } from '@seamless/shared';
import { CloseIcon, DownloadIcon } from '../icons.tsx';

export interface ImagePreview {
  url: string;
  filename: string;
}

export default function ImageLightbox({ image, onClose, file, index = 0, count = 1, onNavigate, sender }: {
  image: ImagePreview; onClose: () => void; file?: ApiEmailBody['attachments'][number];
  index?: number; count?: number; onNavigate?: (index: number) => void; sender?: string;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const title = useId();
  const [zoom, setZoom] = useState(1);
  useEffect(() => { setZoom(1); setFailed(false); }, [image.url]);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    dialog.current?.showModal();
  }, []);

  return (
    <dialog ref={dialog} className="image-lightbox" aria-labelledby={title} onClose={onClose}
      onClick={(event) => { if (event.target === event.currentTarget) dialog.current?.close(); }}>
      <div className="image-lightbox-panel">
        <header>
          <div className="preview-title"><h2 id={title}>{image.filename}</h2>
            {file && <small>{sender} · {Math.ceil(file.size / 1024).toLocaleString()} KB · File {index + 1} of {count}</small>}</div>
          <a className="btn" href={image.url + '?download=1'}><DownloadIcon size={16} /> Download</a>
          <button className="icon-btn" type="button" aria-label="Close preview" onClick={() => dialog.current?.close()}>
            <CloseIcon size={18} />
          </button>
        </header>
        {file?.pdfPreview ? <iframe title={image.filename} className="attachment-pdf" src={image.url} />
          : file && !file.imagePreview ? <p>Preview unavailable for this file type. Download to open it.</p>
          : failed ? <p role="status">This image could not be displayed. You can still download the original.</p>
           : <div className="preview-picture"><img key={image.url} className={zoom === 1 ? 'fit-image' : 'zoom-image'} style={{ width: zoom > 1 ? `${zoom * 100}%` : undefined }} src={image.url} alt={image.filename} onError={() => setFailed(true)} /></div>}
        <footer>
          {count > 1 && <>
            <button className="btn" disabled={index === 0} onClick={() => onNavigate?.(index - 1)}>Previous file</button>
            <button className="btn" disabled={index + 1 === count} onClick={() => onNavigate?.(index + 1)}>Next file</button>
          </>}
          {(!file || file.imagePreview) && !failed && <button className="btn" onClick={() => setZoom(zoom === 1 ? 2 : 1)}>{zoom === 1 ? 'Zoom in' : 'Fit image'}</button>}
        </footer>
      </div>
    </dialog>
  );
}
