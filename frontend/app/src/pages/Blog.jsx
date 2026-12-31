import { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { motion } from 'framer-motion';
import NavBar from '../components/layout/NavBar';
import Footer from '../components/layout/Footer';
import SkeletonCard from '../components/common/SkeletonCard';
import { getJSON } from '../lib/api';
import { formatPostDate } from '../lib/postFormat';
import { usePageMeta } from '../hooks/usePageMeta';
import './Blog.css';

function parsePage(raw) {
  const n = Number.parseInt(raw, 10);
  return Number.isFinite(n) && n >= 1 ? n : 1;
}

function BlogCard({ post, index }) {
  const dateLabel = formatPostDate(post.published_at);

  return (
    <motion.article
      className="blog-card glass"
      initial={{ opacity: 0, y: 16 }}
      whileInView={{ opacity: 1, y: 0 }}
      viewport={{ once: true, amount: 0.2 }}
      transition={{ delay: Math.min(index * 0.04, 0.3), type: 'spring', stiffness: 240, damping: 26 }}
    >
      <Link className="blog-card-link" to={`/blog/${encodeURIComponent(post.slug)}`}>
        <div className="blog-card-media">
          {post.cover_url ? (
            <img src={post.cover_url} alt={post.title} loading="lazy" />
          ) : (
            <span className="blog-card-placeholder" aria-hidden="true">
              Unitary X
            </span>
          )}
        </div>
        <div className="blog-card-body">
          {dateLabel && (
            <time className="blog-date" dateTime={post.published_at}>
              {dateLabel}
            </time>
          )}
          <h2 className="blog-card-title">{post.title}</h2>
          {post.summary && <p className="blog-card-summary">{post.summary}</p>}
          <span className="blog-card-cta">Read post</span>
        </div>
      </Link>
    </motion.article>
  );
}

export default function Blog() {
  usePageMeta('Blog | Unitary X');
  const [searchParams, setSearchParams] = useSearchParams();
  const page = parsePage(searchParams.get('page'));

  const [state, setState] = useState({
    loading: true,
    error: false,
    posts: [],
    total: 0,
    perPage: 9,
  });

  useEffect(() => {
    let cancelled = false;
    setState((prev) => ({ ...prev, loading: true, error: false }));

    getJSON(`/api/blog?page=${page}`)
      .then((data) => {
        if (cancelled) return;
        setState({
          loading: false,
          error: false,
          posts: Array.isArray(data.posts) ? data.posts : [],
          total: typeof data.total === 'number' ? data.total : 0,
          perPage: typeof data.per_page === 'number' && data.per_page > 0 ? data.per_page : 9,
        });
      })
      .catch(() => {
        if (cancelled) return;
        setState((prev) => ({ ...prev, loading: false, error: true }));
      });

    return () => {
      cancelled = true;
    };
  }, [page]);

  const { loading, error, posts, total, perPage } = state;
  const totalPages = Math.max(1, Math.ceil(total / perPage));
  const showPagination = !loading && !error && total > perPage;

  const goToPage = (nextPage) => {
    if (nextPage <= 1) {
      setSearchParams({});
    } else {
      setSearchParams({ page: String(nextPage) });
    }
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  return (
    <>
      <NavBar />
      <main className="blog-page">
        <header className="blog-intro">
          <span className="eyebrow">Blog</span>
          <h1 className="gradient-headline blog-title-main">Notes from the studio.</h1>
          <p className="blog-lead">
            Updates, build logs, and technical writing on web, software, and embedded hardware.
          </p>
        </header>

        {loading ? (
          <div className="blog-grid" aria-busy="true">
            {[0, 1, 2].map((i) => (
              <SkeletonCard key={i} className="blog-skeleton" />
            ))}
          </div>
        ) : error ? (
          <p className="blog-empty glass">
            We could not load blog posts right now. Please try again shortly.
          </p>
        ) : posts.length === 0 ? (
          <div className="blog-empty glass">
            <p className="blog-empty-title">No posts published yet.</p>
            <p className="blog-empty-copy">
              {page > 1
                ? 'There are no posts on this page.'
                : 'Build logs and technical notes from the studio will appear here soon.'}
            </p>
            {page > 1 && (
              <button type="button" className="blog-page-btn" onClick={() => goToPage(1)}>
                Back to first page
              </button>
            )}
          </div>
        ) : (
          <div className="blog-grid">
            {posts.map((post, i) => (
              <BlogCard key={post.slug} post={post} index={i} />
            ))}
          </div>
        )}

        {showPagination && (
          <nav className="blog-pagination" aria-label="Blog pagination">
            <button
              type="button"
              className="blog-page-btn"
              disabled={page <= 1}
              onClick={() => goToPage(page - 1)}
            >
              Newer
            </button>
            <span className="blog-page-status">
              Page {page} of {totalPages}
            </span>
            <button
              type="button"
              className="blog-page-btn"
              disabled={page >= totalPages}
              onClick={() => goToPage(page + 1)}
            >
              Older
            </button>
          </nav>
        )}
      </main>
      <Footer />
    </>
  );
}
