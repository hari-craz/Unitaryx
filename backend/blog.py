"""Blog API routes and validation helpers."""

from datetime import datetime
import re

from flask import jsonify, request

from .app import (
    BlogPost,
    _clean_photo_url,
    _remove_local_upload,
    api_superadmin_required,
    app,
    current_user,
    db,
    limiter,
    normalize_email,
    request_payload,
)


# ─── API — Blog ────────────────────────────────────────────────────────────────

BLOG_STATUSES = ("draft", "published")
BLOG_PER_PAGE = 9
BLOG_MAX_PAGE = 10_000  # a huge ?page= would overflow the SQL offset


def _normalize_slug(value):
    base = re.sub(r"[^a-z0-9]+", "-", str(value or "").lower()).strip("-")
    return base[:160].strip("-") or "post"


def _unique_slug(raw, exclude_id=None):
    base = _normalize_slug(raw)
    candidate = base
    n = 2
    while True:
        query = BlogPost.query.filter_by(slug=candidate)
        if exclude_id is not None:
            query = query.filter(BlogPost.id != exclude_id)
        if not query.first():
            return candidate
        suffix = f"-{n}"
        candidate = f"{base[:170 - len(suffix)].strip('-')}{suffix}"
        n += 1


def _blog_fields(data, partial=False):
    """Validate blog post input. Returns cleaned fields; raises ValueError
    (rendered as 400 by the admin error handler) on bad input."""
    out = {}
    if not partial or "title" in data:
        title = str(data.get("title") or "").strip()
        if "\n" in title or "\r" in title:
            raise ValueError("Title must be a single line.")
        if len(title) < 3 or len(title) > 150:
            raise ValueError("Title must be between 3 and 150 characters.")
        out["title"] = title
    if not partial or "summary" in data:
        summary = str(data.get("summary") or "").strip()
        if len(summary) > 300:
            raise ValueError("Summary must be 300 characters or fewer.")
        out["summary"] = summary or None
    if not partial or "body" in data:
        body = str(data.get("body") or "").strip()
        if len(body) < 20 or len(body) > 50000:
            raise ValueError("Body must be between 20 and 50000 characters.")
        out["body"] = body
    if not partial or "cover_url" in data:
        out["cover_url"] = _clean_photo_url(data.get("cover_url"))
    if not partial or "status" in data:
        status = str(data.get("status") or "draft").strip().lower()
        if status not in BLOG_STATUSES:
            raise ValueError("Status must be draft or published.")
        out["status"] = status
    return out


@app.route("/api/blog")
def api_blog_list():
    try:
        page = int(request.args.get("page", 1))
    except (TypeError, ValueError):
        page = 1
    page = max(1, min(page, BLOG_MAX_PAGE))

    query = BlogPost.query.filter_by(status="published") \
        .order_by(BlogPost.published_at.desc(), BlogPost.id.desc())
    total = query.count()
    rows = query.offset((page - 1) * BLOG_PER_PAGE).limit(BLOG_PER_PAGE).all()
    return jsonify({
        "posts": [p.to_dict(include_body=False, include_author=False) for p in rows],
        "total": total,
        "page": page,
        "per_page": BLOG_PER_PAGE,
    })


@app.route("/api/blog/<slug>")
def api_blog_detail(slug):
    post = BlogPost.query.filter_by(slug=slug, status="published").first()
    if not post:
        return jsonify({"success": False, "message": "Post not found."}), 404
    return jsonify(post.to_dict(include_body=True, include_author=False))


@app.route("/api/admin/blog", methods=["GET"])
@api_superadmin_required
def api_admin_blog_list():
    rows = BlogPost.query.order_by(BlogPost.updated_at.desc(), BlogPost.id.desc()).all()
    return jsonify([p.to_dict(include_body=False, include_author=True) for p in rows])


@app.route("/api/admin/blog", methods=["POST"])
@api_superadmin_required
@limiter.limit("60 per hour", methods=["POST"])
def api_admin_blog_create():
    data = request_payload()
    fields = _blog_fields(data)
    raw_slug = str(data.get("slug") or "").strip()
    fields["slug"] = _unique_slug(raw_slug or fields["title"])
    fields["author_email"] = normalize_email(getattr(current_user(), "email", "")) or None
    if fields["status"] == "published":
        fields["published_at"] = datetime.utcnow()
    post = BlogPost(**fields)
    db.session.add(post)
    db.session.commit()
    return jsonify({"success": True, "post": post.to_dict(include_body=True, include_author=True)}), 201


@app.route("/api/admin/blog/<int:post_id>", methods=["GET"])
@api_superadmin_required
def api_admin_blog_detail(post_id):
    post = db.session.get(BlogPost, post_id)
    if not post:
        return jsonify({"success": False, "message": "Post not found."}), 404
    return jsonify(post.to_dict(include_body=True, include_author=True))


@app.route("/api/admin/blog/<int:post_id>", methods=["PUT"])
@api_superadmin_required
@limiter.limit("120 per hour", methods=["PUT"])
def api_admin_blog_update(post_id):
    post = db.session.get(BlogPost, post_id)
    if not post:
        return jsonify({"success": False, "message": "Post not found."}), 404
    data = request_payload()
    old_cover = post.cover_url
    fields = _blog_fields(data, partial=True)
    for key, value in fields.items():
        setattr(post, key, value)
    if "slug" in data and str(data.get("slug") or "").strip():
        post.slug = _unique_slug(data.get("slug"), exclude_id=post.id)
    if post.status == "published" and post.published_at is None:
        post.published_at = datetime.utcnow()
    db.session.commit()
    if old_cover and old_cover != post.cover_url:
        _remove_local_upload(old_cover)
    return jsonify({"success": True, "post": post.to_dict(include_body=True, include_author=True)})


@app.route("/api/admin/blog/<int:post_id>", methods=["DELETE"])
@api_superadmin_required
@limiter.limit("60 per hour", methods=["DELETE"])
def api_admin_blog_delete(post_id):
    post = db.session.get(BlogPost, post_id)
    if not post:
        return jsonify({"success": False, "message": "Post not found."}), 404
    old_cover = post.cover_url
    db.session.delete(post)
    db.session.commit()
    _remove_local_upload(old_cover)
    return jsonify({"success": True})
