import { useCallback, useEffect, useRef, useState } from 'react';
import { motion } from 'framer-motion';
import { getJSON } from '../../lib/api';
import ImageUpload from './ImageUpload';
import SaveBadge from './SaveBadge';
import { useSaveStatus } from './useSaveStatus';

const TITLE_MIN = 3;
const TITLE_MAX = 150;
const SUMMARY_MAX = 300;
const BODY_MIN = 20;
const BODY_MAX = 50000;

function emptyForm() {
  return {
    title: '',
    slug: '',
    summary: '',
    body: '',
    cover_url: '',
  };
}

function formFromPost(p) {
  return {
    title: p.title || '',
    slug: p.slug || '',
    summary: p.summary || '',
    body: p.body || '',
    cover_url: p.cover_url || '',
  };
}

export default function BlogForm({ post, onSave, onClose }) {
  const [form, setForm] = useState(emptyForm);
  const [loadingBody, setLoadingBody] = useState(!!post?.id);
  const [loadError, setLoadError] = useState('');
  const [fieldErrors, setFieldErrors] = useState({});
  const { status, error, run } = useSaveStatus();
  const initialRef = useRef(emptyForm());

  useEffect(() => {
    let active = true;
    setFieldErrors({});
    setLoadError('');

    if (!post?.id) {
      const blank = emptyForm();
      setForm(blank);
      initialRef.current = blank;
      setLoadingBody(false);
      return () => {
        active = false;
      };
    }

    setLoadingBody(true);
    const seed = formFromPost(post);
    setForm(seed);
    initialRef.current = seed;

    getJSON(`/api/admin/blog/${post.id}`)
      .then((full) => {
        if (!active) return;
        const loaded = formFromPost(full);
        setForm(loaded);
        initialRef.current = loaded;
      })
      .catch((err) => {
        if (!active) return;
        setLoadError(err.message || 'Could not load post content.');
      })
      .finally(() => {
        if (active) setLoadingBody(false);
      });

    return () => {
      active = false;
    };
  }, [post]);

  const isDirty =
    !loadingBody &&
    (form.title !== initialRef.current.title ||
      form.slug !== initialRef.current.slug ||
      form.summary !== initialRef.current.summary ||
      form.body !== initialRef.current.body ||
      form.cover_url !== initialRef.current.cover_url);

  const requestClose = useCallback(() => {
    if (isDirty && !window.confirm('Discard unsaved changes?')) return;
    onClose();
  }, [isDirty, onClose]);

  useEffect(() => {
    const onKey = (e) => {
      if (e.key === 'Escape') requestClose();
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [requestClose]);

  const set = (patch) => setForm((f) => ({ ...f, ...patch }));

  const handleSave = async (targetStatus) => {
    if (loadingBody || loadError) return;

    const errs = {};
    const title = form.title.trim();
    const summary = form.summary.trim();
    const body = form.body.trim();

    if (/[\r\n]/.test(title)) {
      errs.title = 'Title must be a single line.';
    } else if (title.length < TITLE_MIN || title.length > TITLE_MAX) {
      errs.title = `Title must be between ${TITLE_MIN} and ${TITLE_MAX} characters.`;
    }

    if (summary.length > SUMMARY_MAX) {
      errs.summary = `Summary must be ${SUMMARY_MAX} characters or fewer.`;
    }

    if (body.length < BODY_MIN || body.length > BODY_MAX) {
      errs.body = `Body must be between ${BODY_MIN} and ${BODY_MAX} characters.`;
    }

    setFieldErrors(errs);
    if (Object.keys(errs).length) return;

    const payload = {
      title,
      slug: form.slug.trim(),
      summary,
      body,
      cover_url: form.cover_url,
      status: targetStatus,
    };

    try {
      await run(() => onSave(payload, post?.id));
    } catch {
      /* SaveBadge shows the error */
    }
  };

  const isPublished = post?.status === 'published';
  const busy = loadingBody || !!loadError || status === 'saving';

  return (
    <div className="studio-overlay" role="presentation">
      <motion.form
        className="studio-modal studio-modal--wide glass-strong"
        initial={{ opacity: 0, scale: 0.96, y: 12 }}
        animate={{ opacity: 1, scale: 1, y: 0 }}
        transition={{ type: 'spring', stiffness: 300, damping: 26 }}
        onSubmit={(e) => e.preventDefault()}
      >
        <div className="studio-modal-head">
          <h3>{post ? 'Edit post' : 'New post'}</h3>
          <button type="button" className="studio-modal-close" onClick={requestClose} aria-label="Close">
            ×
          </button>
        </div>

        {loadError && <p className="admin-error">{loadError}</p>}
        {loadingBody && <p className="admin-muted">Loading post content…</p>}

        <div className="studio-form-grid">
          <div className="studio-form-col">
            <label className="studio-field">
              Title
              <input
                value={form.title}
                maxLength={TITLE_MAX}
                disabled={loadingBody}
                onChange={(e) => set({ title: e.target.value })}
              />
              {fieldErrors.title && <span className="studio-field-error">{fieldErrors.title}</span>}
            </label>

            <label className="studio-field">
              Address (slug, optional)
              <input
                value={form.slug}
                maxLength={160}
                disabled={loadingBody}
                onChange={(e) => set({ slug: e.target.value })}
                placeholder="my-post-title"
              />
              <span className="blog-field-hint">Built automatically from the title if left empty.</span>
            </label>

            <label className="studio-field">
              Summary
              <textarea
                rows={3}
                value={form.summary}
                maxLength={SUMMARY_MAX}
                disabled={loadingBody}
                onChange={(e) => set({ summary: e.target.value })}
                placeholder="Short overview shown on the blog index."
              />
              <span className="blog-field-hint">
                {form.summary.length}/{SUMMARY_MAX}
              </span>
              {fieldErrors.summary && <span className="studio-field-error">{fieldErrors.summary}</span>}
            </label>

            <label className="studio-field">
              Body
              <textarea
                rows={16}
                className="blog-body-input"
                value={form.body}
                maxLength={BODY_MAX}
                disabled={loadingBody}
                onChange={(e) => set({ body: e.target.value })}
                placeholder="Write your post…"
              />
              <span className="blog-field-hint">
                Blank line = new paragraph · ## heading · - list item · [text](https://link)
              </span>
              {fieldErrors.body && <span className="studio-field-error">{fieldErrors.body}</span>}
            </label>
          </div>

          <div className="studio-form-col">
            <span className="studio-field-label">Cover image</span>
            <ImageUpload
              value={form.cover_url}
              kind="blog"
              shape="landscape"
              onChange={(url) => set({ cover_url: url })}
            />
          </div>
        </div>

        <div className="studio-modal-foot">
          <SaveBadge status={status} error={error} savedLabel="Saved" />
          <div className="studio-modal-foot-actions">
            <button type="button" className="studio-btn studio-btn--ghost" onClick={requestClose}>
              Cancel
            </button>
            {isPublished ? (
              <>
                <button
                  type="button"
                  className="studio-btn"
                  disabled={busy}
                  onClick={() => handleSave('draft')}
                >
                  Unpublish
                </button>
                <button
                  type="button"
                  className="studio-btn studio-btn--primary"
                  disabled={busy}
                  onClick={() => handleSave('published')}
                >
                  Save changes
                </button>
              </>
            ) : (
              <>
                <button
                  type="button"
                  className="studio-btn"
                  disabled={busy}
                  onClick={() => handleSave('draft')}
                >
                  Save draft
                </button>
                <button
                  type="button"
                  className="studio-btn studio-btn--primary"
                  disabled={busy}
                  onClick={() => handleSave('published')}
                >
                  Publish
                </button>
              </>
            )}
          </div>
        </div>
      </motion.form>
    </div>
  );
}
