import { useEffect, useRef, useState } from 'react';
import { Camera, LoaderCircle, Trash2, Upload } from 'lucide-react';
import { request } from '../services/api.js';
import { Avatar, ErrorBox, Modal } from './ui.jsx';

const MAX_BYTES = 3 * 1024 * 1024;
const ALLOWED_TYPES = ['image/jpeg', 'image/png', 'image/webp'];

function validatePhotoFile(file) {
  if (!file) return null;
  if (!ALLOWED_TYPES.includes(file.type)) return 'Choose a JPG, PNG or WebP image file.';
  if (file.size > MAX_BYTES) return 'Image must be 3 MB or smaller.';
  return null;
}

export function ProfileAvatarButton({ session, onSession, small = false, onUploaded }) {
  const [open, setOpen] = useState(false);
  const [selectedFile, setSelectedFile] = useState(null);
  const [previewUrl, setPreviewUrl] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const inputRef = useRef(null);

  useEffect(() => {
    if (!selectedFile) {
      setPreviewUrl(null);
      return undefined;
    }
    const url = URL.createObjectURL(selectedFile);
    setPreviewUrl(url);
    return () => URL.revokeObjectURL(url);
  }, [selectedFile]);

  function closeModal() {
    if (busy) return;
    setOpen(false);
    setSelectedFile(null);
    setError(null);
  }

  function handlePick(event) {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    const message = validatePhotoFile(file);
    if (message) {
      setError({ message });
      return;
    }
    setError(null);
    setSelectedFile(file);
  }

  async function savePhoto() {
    if (!selectedFile || busy) return;
    setBusy(true);
    setError(null);
    try {
      const body = new FormData();
      body.append('photo', selectedFile);
      const result = await request('/profile/avatar', { method: 'POST', body });
      onSession?.({ ...session, avatar_url: result.avatar_url });
      onUploaded?.(result.avatar_url);
      setSelectedFile(null);
      setOpen(false);
    } catch (err) {
      setError(err);
    } finally {
      setBusy(false);
    }
  }

  async function removePhoto() {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      await request('/profile/avatar', { method: 'DELETE' });
      onSession?.({ ...session, avatar_url: null });
      onUploaded?.(null);
      setSelectedFile(null);
      setOpen(false);
    } catch (err) {
      setError(err);
    } finally {
      setBusy(false);
    }
  }

  return <>
    <button type="button" className="avatar-action-button" title="Update profile photo" aria-label="Update profile photo" onClick={() => setOpen(true)}>
      <Avatar name={session.name} src={session.avatar_url} small={small} />
      <span className="avatar-camera-badge" aria-hidden="true"><Camera size={10} /></span>
    </button>
    {open && <Modal title="Profile photo" subtitle="Upload a photo from your computer. This is optional — initials appear when no photo is set." onClose={closeModal}>
      <div className="modal-body">
        <ErrorBox error={error} />
        <div className="profile-photo-dialog">
          <div className="profile-photo-preview">
            <Avatar name={session.name} src={previewUrl || session.avatar_url} />
          </div>
          <div className="profile-photo-controls">
            <strong>{session.name}</strong>
            <small>JPG, PNG or WebP · Maximum 3 MB</small>
            <input ref={inputRef} type="file" accept="image/jpeg,image/png,image/webp" hidden onChange={handlePick} />
            <div className="profile-photo-buttons">
              <button type="button" className="btn btn-secondary btn-small" disabled={busy} onClick={() => inputRef.current?.click()}>
                <Upload size={15} /> {selectedFile ? 'Choose another photo' : 'Choose photo from PC'}
              </button>
              {session.avatar_url && !selectedFile && <button type="button" className="btn btn-secondary btn-small photo-remove-btn" disabled={busy} onClick={removePhoto}>
                <Trash2 size={15} /> Remove photo
              </button>}
              {selectedFile && <button type="button" className="btn btn-secondary btn-small" disabled={busy} onClick={() => setSelectedFile(null)}>
                Cancel selection
              </button>}
            </div>
            {selectedFile && <small className="profile-photo-filename">Selected: {selectedFile.name}</small>}
          </div>
        </div>
      </div>
      <div className="modal-footer">
        <button type="button" className="btn btn-secondary" disabled={busy} onClick={closeModal}>Close</button>
        {selectedFile && <button type="button" className="btn btn-primary" disabled={busy} onClick={savePhoto}>
          {busy ? <LoaderCircle size={15} className="spin" /> : <Upload size={15} />} {busy ? 'Uploading…' : 'Save photo'}
        </button>}
      </div>
    </Modal>}
  </>;
}

export function AdminPhotoField({ user, name, pendingFile = null, onPickFile, onUploaded, compact = false, disabled = false }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const [previewUrl, setPreviewUrl] = useState(null);
  const inputRef = useRef(null);

  useEffect(() => {
    if (!pendingFile) {
      setPreviewUrl(null);
      return undefined;
    }
    const url = URL.createObjectURL(pendingFile);
    setPreviewUrl(url);
    return () => URL.revokeObjectURL(url);
  }, [pendingFile]);

  async function handleFileChange(event) {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    const message = validatePhotoFile(file);
    if (message) {
      setError({ message });
      return;
    }
    setError(null);
    if (!user?.id) {
      onPickFile?.(file);
      return;
    }
    setBusy(true);
    try {
      const body = new FormData();
      body.append('photo', file);
      const result = await request(`/admin/users/${user.id}/avatar`, { method: 'POST', body });
      onUploaded?.(user.id, result.avatar_url);
    } catch (err) {
      setError(err);
    } finally {
      setBusy(false);
    }
  }

  async function handleRemove() {
    if (busy) return;
    if (!user?.id) {
      onPickFile?.(null);
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await request(`/admin/users/${user.id}/avatar`, { method: 'DELETE' });
      onUploaded?.(user.id, null);
    } catch (err) {
      setError(err);
    } finally {
      setBusy(false);
    }
  }

  const currentSrc = previewUrl || user?.avatar_url || null;
  const displayName = name || user?.name || '';

  return <div className={`admin-photo-field ${compact ? 'admin-photo-compact' : ''}`}>
    <input ref={inputRef} type="file" accept="image/jpeg,image/png,image/webp" hidden onChange={handleFileChange} />
    <div className="admin-photo-row">
      <div className="admin-photo-avatar">
        <Avatar name={displayName} src={currentSrc} />
      </div>
      <div className="admin-photo-meta">
        <strong>Profile photo <small>(optional)</small></strong>
        <span>{pendingFile ? pendingFile.name : currentSrc ? 'Photo uploaded · JPG, PNG or WebP (max 3 MB)' : 'Upload from PC · JPG, PNG or WebP (max 3 MB)'}</span>
        <div className="admin-photo-actions">
          <button type="button" className="btn btn-secondary btn-small" disabled={busy || disabled} onClick={() => inputRef.current?.click()}>
            {busy ? <LoaderCircle size={14} className="spin" /> : <Upload size={14} />}
            {busy ? 'Uploading…' : currentSrc ? 'Change photo' : 'Upload photo'}
          </button>
          {(currentSrc || pendingFile) && <button type="button" className="btn btn-secondary btn-small photo-remove-btn" disabled={busy || disabled} onClick={handleRemove}>
            <Trash2 size={14} /> Remove
          </button>}
        </div>
      </div>
    </div>
    {error && <ErrorBox error={error} />}
  </div>;
}
