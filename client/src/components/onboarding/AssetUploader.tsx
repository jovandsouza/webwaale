import { useCallback, useRef, useState, type DragEvent } from 'react';
import { FileImage, Loader2, Trash2, UploadCloud } from 'lucide-react';

export interface UploadedAsset {
  id: number;
  kind: 'logo' | 'asset';
  original_name: string;
  mime: string;
  size: number;
  url: string;
}

const MAX_BYTES = 5 * 1024 * 1024;
const ACCEPT = ['.png', '.jpg', '.jpeg', '.webp', '.gif', '.pdf', '.svg'];

interface AssetUploaderProps {
  token: string;
  kind: 'logo' | 'asset';
  assets: UploadedAsset[];
  onChange: (assets: UploadedAsset[]) => void;
  maxFiles: number;
  disabled?: boolean;
}

function formatSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export default function AssetUploader({ token, kind, assets, onChange, maxFiles, disabled }: AssetUploaderProps) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [dragging, setDragging] = useState(false);
  const [uploading, setUploading] = useState<string | null>(null);
  const [progress, setProgress] = useState(0);
  const [error, setError] = useState<string | null>(null);

  const own = assets.filter((a) => a.kind === kind);
  const canUpload = !disabled && own.length < maxFiles && !uploading;

  const upload = useCallback(
    (file: File) => {
      setError(null);
      if (file.size > MAX_BYTES) {
        setError(`“${file.name}” is over the 5 MB limit. Please choose a smaller file.`);
        return;
      }
      const ext = file.name.split('.').pop()?.toLowerCase() ?? '';
      if (!ACCEPT.includes(`.${ext}`)) {
        setError(`“${file.name}” is not an accepted type. Use PNG, JPG, WEBP, GIF, PDF or SVG.`);
        return;
      }
      setUploading(file.name);
      setProgress(0);

      const xhr = new XMLHttpRequest();
      const form = new FormData();
      form.append('kind', kind);
      form.append('file', file);
      xhr.open('POST', `/api/onboarding/${encodeURIComponent(token)}/assets`);
      xhr.upload.onprogress = (e) => {
        if (e.lengthComputable) setProgress(Math.round((e.loaded / e.total) * 100));
      };
      xhr.onload = () => {
        setUploading(null);
        let body: { asset?: UploadedAsset; error?: string } = {};
        try {
          body = JSON.parse(xhr.responseText) as typeof body;
        } catch {
          body = {};
        }
        if (xhr.status >= 200 && xhr.status < 300 && body.asset) {
          onChange([...assets, body.asset]);
        } else {
          setError(body.error ?? 'Upload failed. Please try again.');
        }
      };
      xhr.onerror = () => {
        setUploading(null);
        setError('Upload failed. Please check your connection and try again.');
      };
      xhr.send(form);
    },
    [token, kind, assets, onChange],
  );

  const handleFiles = (files: FileList | null) => {
    if (!files || files.length === 0 || !canUpload) return;
    upload(files[0]);
  };

  const handleDrop = (e: DragEvent) => {
    e.preventDefault();
    setDragging(false);
    if (!canUpload) return;
    handleFiles(e.dataTransfer.files);
  };

  const remove = async (assetId: number) => {
    setError(null);
    try {
      const response = await fetch(`/api/onboarding/${encodeURIComponent(token)}/assets/${assetId}`, {
        method: 'DELETE',
        credentials: 'include',
      });
      if (response.ok) {
        onChange(assets.filter((a) => a.id !== assetId));
      } else {
        const body = (await response.json().catch(() => ({}))) as { error?: string };
        setError(body.error ?? 'Could not remove the file.');
      }
    } catch {
      setError('Could not remove the file. Please check your connection.');
    }
  };

  const isImage = (a: UploadedAsset) => a.mime.startsWith('image/') && !a.mime.includes('svg');

  return (
    <div className="ob-uploader">
      {own.length > 0 && (
        <ul className="ob-asset-list">
          {own.map((asset) => (
            <li key={asset.id} className="ob-asset-item">
              {isImage(asset) ? (
                <img className="ob-asset-thumb" src={asset.url} alt={asset.original_name} />
              ) : (
                <span className="ob-asset-file">
                  <FileImage size={18} />
                </span>
              )}
              <div className="ob-asset-info">
                <span className="ob-asset-name">{asset.original_name}</span>
                <span className="ob-asset-meta">{formatSize(asset.size)}</span>
              </div>
              {!disabled && (
                <button type="button" className="ob-icon-btn ob-danger" onClick={() => void remove(asset.id)} aria-label={`Remove ${asset.original_name}`}>
                  <Trash2 size={15} />
                </button>
              )}
            </li>
          ))}
        </ul>
      )}

      {canUpload ? (
        <div
          className={`ob-dropzone ${dragging ? 'dragging' : ''}`}
          onDragOver={(e) => {
            e.preventDefault();
            setDragging(true);
          }}
          onDragLeave={() => setDragging(false)}
          onDrop={handleDrop}
          onClick={() => inputRef.current?.click()}
          role="button"
          tabIndex={0}
          onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === ' ') {
              e.preventDefault();
              inputRef.current?.click();
            }
          }}
        >
          <input
            ref={inputRef}
            type="file"
            hidden
            accept={ACCEPT.join(',')}
            onChange={(e) => {
              handleFiles(e.target.files);
              e.target.value = '';
            }}
          />
          {uploading ? (
            <>
              <Loader2 className="spin" size={22} />
              <span>Uploading {uploading}… {progress}%</span>
              <div className="ob-upload-progress">
                <div className="ob-upload-progress-bar" style={{ width: `${progress}%` }} />
              </div>
            </>
          ) : (
            <>
              <UploadCloud size={24} />
              <span>
                <strong>Drag &amp; drop</strong> or click to upload
              </span>
              <span className="ob-dropzone-hint">
                {kind === 'logo' ? 'Your logo' : 'Files'} · PNG, JPG, WEBP, GIF, PDF or SVG · up to 5 MB
              </span>
            </>
          )}
        </div>
      ) : (
        <p className="ob-field-hint">File limit reached ({maxFiles} files) or the form is already submitted.</p>
      )}

      {error && (
        <p className="ob-upload-error" role="alert">
          {error}
        </p>
      )}
    </div>
  );
}
