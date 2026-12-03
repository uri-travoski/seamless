import { useEffect, useId, useRef, useState } from 'react';
import { CloseIcon, DownloadIcon } from '../icons.tsx';

export interface ImagePreview {
  url: string;
  filename: string;
}

export default function ImageLightbox({ image, onClose }: { image: ImagePreview; onClose: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const title = useId();
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    dialog.current?.showModal();
  }, []);

  return (
    <dialog ref={dialog} className="image-lightbox" aria-labelledby={title} onClose={onClose}
      onClick={(event) => { if (event.target === event.currentTarget) dialog.current?.close(); }}>
      <div className="image-lightbox-panel">
        <header>
          <h2 id={title}>{image.filename}</h2>
          <a className="btn" href={image.url + '?download=1'}><DownloadIcon size={16} /> Download</a>
          <button className="icon-btn" type="button" aria-label="Close image preview" onClick={() => dialog.current?.close()}>
            <CloseIcon size={18} />
          </button>
        </header>
        {failed ? <p role="status">This image could not be displayed. You can still download the original.</p>
          : <img src={image.url} alt={image.filename} onError={() => setFailed(true)} />}
      </div>
    </dialog>
  );
}
