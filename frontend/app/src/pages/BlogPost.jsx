import { useEffect, useMemo, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import NavBar from '../components/layout/NavBar';
import Footer from '../components/layout/Footer';
import SkeletonCard from '../components/common/SkeletonCard';
import { getJSON } from '../lib/api';
import { formatPostBody, formatPostDate } from '../lib/postFormat';
import { usePageMeta } from '../hooks/usePageMeta';
import './Blog.css';

export default function BlogPost() {
  const { slug } = useParams();
  const [state, setState] = useState({ loading: true, status: null, post: null });

  useEffect(() => {
    let cancelled = false;
    setState({ loading: true, status: null, post: null });

    getJSON(`/api/blog/${encodeURIComponent(slug || '')}`)
      .then((post) => {
        if (cancelled) return;
        setState({ loading: false, status: 200, post });
      })
      .catch((err) => {
        if (cancelled) return;
        setState({ loading: false, status: err?.status || 500, post: null });
      });

    return () => {
      cancelled = true;
    };
  }, [slug]);

  const { loading, status, post } = state;
  const isNotFound = !loading && status === 404;
  const isError = !loading && !post && status !== 404;

  usePageMeta(
    post
      ? `${post.title} | Unitary X`
      : isNotFound
        ? 'Post not found | Unitary X'
        : 'Blog | Unitary X',
    { noindex: isNotFound }
  );

  const formattedBody = useMemo(() => formatPostBody(post?.body), [post?.body]);
  const dateLabel = formatPostDate(post?.published_at);

  return (
    <>
      <NavBar />
      <main className="blog-post-page">
        <div className="blog-post-inner">
          {loading ? (
            <SkeletonCard className="blog-post-skeleton" />
          ) : isNotFound ? (
            <section className="blog-post-not-found glass">
              <span className="eyebrow">404</span>
              <h1>Post not found.</h1>
              <p>
                This post may have been moved, unpublished, or the link might be incorrect.
              </p>
              <Link className="blog-back-link" to="/blog">
                Back to blog
              </Link>
            </section>
          ) : isError ? (
            <section className="blog-post-not-found glass">
              <span className="eyebrow">Blog</span>
              <h1>Could not load this post.</h1>
              <p>We could not retrieve this article right now. Please try again shortly.</p>
              <Link className="blog-back-link" to="/blog">
                Back to blog
              </Link>
            </section>
          ) : (
            <article>
              <Link className="blog-back-link" to="/blog">
                Back to blog
              </Link>

              <header className="blog-post-header" style={{ marginTop: '1.25rem' }}>
                {dateLabel && (
                  <time className="blog-date" dateTime={post.published_at}>
                    {dateLabel}
                  </time>
                )}
                <h1 className="gradient-headline blog-post-title">{post.title}</h1>
                {post.summary && <p className="blog-post-summary">{post.summary}</p>}
              </header>

              {post.cover_url && (
                <img
                  className="blog-post-cover glass"
                  src={post.cover_url}
                  alt={post.title}
                  style={{ marginTop: '1.75rem' }}
                />
              )}

              <div className="blog-post-content" style={{ marginTop: '1.75rem' }}>
                {formattedBody}
              </div>

              <div className="blog-post-footer" style={{ marginTop: '2.5rem' }}>
                <Link className="blog-back-link" to="/blog">
                  Back to blog
                </Link>
              </div>
            </article>
          )}
        </div>
      </main>
      <Footer />
    </>
  );
}
