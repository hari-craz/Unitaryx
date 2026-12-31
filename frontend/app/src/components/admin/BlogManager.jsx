import { useEffect, useState } from 'react';
import { getJSON, postJSON, putJSON, deleteReq } from '../../lib/api';
import BlogForm from './BlogForm';

function fmtDate(iso) {
  if (!iso) return '';
  // The API sends UTC times without a zone suffix; mark them as UTC.
  const d = new Date(/(Z|[+-]\d\d:?\d\d)$/.test(iso) ? iso : `${iso}Z`);
  return Number.isNaN(d.getTime())
    ? ''
    : d.toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' });
}

export default function BlogManager() {
  const [posts, setPosts] = useState([]);
  const [loading, setLoading] = useState(true);
  const [denied, setDenied] = useState(false);
  const [error, setError] = useState('');
  const [editing, setEditing] = useState(null); // post object, 'new', or null

  const load = () => {
    setLoading(true);
    setError('');
    getJSON('/api/admin/blog')
      .then((data) => {
        setDenied(false);
        setPosts(Array.isArray(data) ? data : []);
      })
      .catch((err) => {
        if (err.status === 403) {
          setDenied(true);
        } else {
          setError(err.message || 'Could not load blog posts.');
        }
        setPosts([]);
      })
      .finally(() => setLoading(false));
  };

  useEffect(load, []);

  const handleSave = async (data, id) => {
    if (id) {
      const res = await putJSON(`/api/admin/blog/${id}`, data);
      setPosts((list) => list.map((p) => (p.id === id ? res.post : p)));
    } else {
      const res = await postJSON('/api/admin/blog', data);
      setPosts((list) => [res.post, ...list]);
    }
    setEditing(null);
  };

  const handleDelete = async (post) => {
    if (!window.confirm(`Delete "${post.title}"? This cannot be undone.`)) return;
    setError('');
    try {
      await deleteReq(`/api/admin/blog/${post.id}`);
      setPosts((list) => list.filter((p) => p.id !== post.id));
    } catch (err) {
      setError(err.message || 'Could not delete blog post.');
    }
  };

  if (!loading && denied) {
    return (
      <section className="admin-section">
        <div className="admin-section-head">
          <h2>Blog</h2>
        </div>
        <div className="admin-empty glass">
          <p className="admin-empty-title">Superadmin only</p>
          <p className="admin-muted">Managing blog posts is restricted to the superadmin account.</p>
        </div>
      </section>
    );
  }

  return (
    <section className="admin-section">
      <div className="admin-section-head">
        <div>
          <h2>Blog</h2>
          <p className="admin-section-note">
            {posts.length} post{posts.length === 1 ? '' : 's'}
          </p>
        </div>
        <div className="admin-section-head-actions">
          <button type="button" className="studio-btn studio-btn--primary" onClick={() => setEditing('new')}>
            New post
          </button>
        </div>
      </div>

      {error && <p className="admin-error">{error}</p>}

      {loading ? (
        <p className="admin-muted">Loading…</p>
      ) : posts.length === 0 && !error ? (
        <div className="admin-empty glass">
          <p className="admin-empty-title">No blog posts yet</p>
          <p className="admin-muted">Write your first post and save it as a draft or publish it to the blog.</p>
          <button type="button" className="studio-btn studio-btn--primary" onClick={() => setEditing('new')}>
            New post
          </button>
        </div>
      ) : (
        <ul className="admin-list">
          {posts.map((post) => {
            const isPublished = post.status === 'published';
            const dateLabel = fmtDate(post.published_at || post.updated_at || post.created_at);
            return (
              <li key={post.id} className="admin-row glass">
                <div className="admin-row-thumb admin-row-thumb--landscape">
                  {post.cover_url ? <img src={post.cover_url} alt="" /> : <span>{post.title.charAt(0)}</span>}
                </div>
                <div className="admin-row-main">
                  <p className="admin-row-title">{post.title}</p>
                  <p className="admin-row-sub">
                    {dateLabel || 'No date'}
                    {post.slug ? ` · /blog/${post.slug}` : ''}
                  </p>
                </div>
                <span className={`admin-badge ${isPublished ? 'admin-badge--ok' : 'admin-badge--muted'}`}>
                  {isPublished ? 'Published' : 'Draft'}
                </span>
                <div className="admin-row-actions">
                  {isPublished && post.slug && (
                    <a
                      href={`/blog/${post.slug}`}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="studio-btn studio-btn--ghost"
                    >
                      View
                    </a>
                  )}
                  <button type="button" className="studio-btn studio-btn--ghost" onClick={() => setEditing(post)}>
                    Edit
                  </button>
                  <button type="button" className="studio-btn studio-btn--danger" onClick={() => handleDelete(post)}>
                    Delete
                  </button>
                </div>
              </li>
            );
          })}
        </ul>
      )}

      {editing && (
        <BlogForm
          post={editing === 'new' ? null : editing}
          onSave={handleSave}
          onClose={() => setEditing(null)}
        />
      )}
    </section>
  );
}
