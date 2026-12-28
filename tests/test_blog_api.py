from datetime import datetime, timedelta
from io import BytesIO
from PIL import Image

import backend.app as app_module
from backend.app import BlogPost, db


def _create(client, **overrides):
    payload = {
        "title": "Building Fast Flask Apps",
        "summary": "Practical notes from shipping production Flask services.",
        "body": "Here is a detailed write-up on keeping Flask fast and clean in production.",
        "status": "draft",
    }
    payload.update(overrides)
    return client.post("/api/admin/blog", json=payload, headers=client.csrf_headers)


def test_drafts_are_invisible_on_every_public_surface(superadmin_client, client):
    draft = _create(
        superadmin_client,
        title="Secret Draft Post",
        summary="Top secret summary text",
        body="This draft body must never appear on any public route or page.",
        status="draft",
    ).get_json()["post"]
    published = _create(
        superadmin_client,
        title="Public Launch Post",
        summary="Public summary text",
        body="This published post body should be visible on its detail page.",
        status="published",
    ).get_json()["post"]

    # Public list
    resp = client.get("/api/blog")
    assert resp.status_code == 200
    data = resp.get_json()
    assert data["total"] == 1
    assert [p["slug"] for p in data["posts"]] == [published["slug"]]
    assert "body" not in data["posts"][0]
    assert "author_email" not in data["posts"][0]

    # Public detail
    assert client.get(f"/api/blog/{draft['slug']}").status_code == 404
    pub_detail = client.get(f"/api/blog/{published['slug']}")
    assert pub_detail.status_code == 200
    pub_json = pub_detail.get_json()
    assert pub_json["body"] == published["body"]
    assert "author_email" not in pub_json

    # Public HTML page
    draft_html_resp = client.get(f"/blog/{draft['slug']}")
    assert draft_html_resp.status_code == 404
    draft_html = draft_html_resp.get_data(as_text=True)
    assert "Secret Draft Post" not in draft_html
    assert "Top secret summary text" not in draft_html
    assert "This draft body must never appear" not in draft_html

    pub_html_resp = client.get(f"/blog/{published['slug']}")
    assert pub_html_resp.status_code == 200
    pub_html = pub_html_resp.get_data(as_text=True)
    assert "Public Launch Post | Unitary X" in pub_html
    assert 'property="og:type" content="article"' in pub_html
    assert f'rel="canonical" href="https://unitaryx.org/blog/{published["slug"]}"' in pub_html
    assert '"@type": "BlogPosting"' in pub_html

    # Sitemap
    sitemap = client.get("/sitemap.xml").get_data(as_text=True)
    assert "https://unitaryx.org/blog" in sitemap
    assert f"https://unitaryx.org/blog/{published['slug']}" in sitemap
    assert draft["slug"] not in sitemap


def test_public_list_orders_newest_published_first_and_paginates(superadmin_client, client):
    with app_module.app.app_context():
        base = datetime(2026, 1, 1, 12, 0, 0)
        for i in range(11):
            db.session.add(BlogPost(
                title=f"Post {i}",
                slug=f"post-{i}",
                summary=f"Summary {i}",
                body=f"This is the body content for blog post number {i}.",
                status="published",
                published_at=base + timedelta(days=i),
            ))
        db.session.commit()

    page1 = client.get("/api/blog?page=1").get_json()
    assert page1["total"] == 11
    assert page1["page"] == 1
    assert page1["per_page"] == 9
    assert [p["slug"] for p in page1["posts"]] == [f"post-{i}" for i in range(10, 1, -1)]

    page2 = client.get("/api/blog?page=2").get_json()
    assert page2["total"] == 11
    assert page2["page"] == 2
    assert [p["slug"] for p in page2["posts"]] == ["post-1", "post-0"]


def test_admin_crud_roundtrip(superadmin_client):
    headers = superadmin_client.csrf_headers
    created = _create(superadmin_client)
    assert created.status_code == 201
    post = created.get_json()["post"]
    assert post["status"] == "draft"
    assert post["published_at"] is None
    assert post["author_email"] != ""

    listing = superadmin_client.get("/api/admin/blog")
    assert listing.status_code == 200
    assert len(listing.get_json()) == 1
    assert "body" not in listing.get_json()[0]

    detail = superadmin_client.get(f"/api/admin/blog/{post['id']}")
    assert detail.status_code == 200
    assert detail.get_json()["body"] == post["body"]

    updated = superadmin_client.put(
        f"/api/admin/blog/{post['id']}",
        json={"title": "Renamed Post Title", "status": "published"},
        headers=headers,
    )
    assert updated.status_code == 200
    body = updated.get_json()["post"]
    assert body["title"] == "Renamed Post Title"
    assert body["slug"] == post["slug"]  # changing title must not change slug
    assert body["published_at"] is not None

    assert superadmin_client.delete(f"/api/admin/blog/{post['id']}", headers=headers).status_code == 200
    assert superadmin_client.get(f"/api/admin/blog/{post['id']}").status_code == 404
    assert superadmin_client.put(f"/api/admin/blog/{post['id']}", json={}, headers=headers).status_code == 404
    assert superadmin_client.delete(f"/api/admin/blog/{post['id']}", headers=headers).status_code == 404


def test_published_at_is_set_once_on_first_publish(superadmin_client):
    headers = superadmin_client.csrf_headers
    post = _create(superadmin_client, status="draft").get_json()["post"]
    assert post["published_at"] is None

    first = superadmin_client.put(
        f"/api/admin/blog/{post['id']}", json={"status": "published"}, headers=headers
    ).get_json()["post"]
    assert first["published_at"] is not None

    superadmin_client.put(
        f"/api/admin/blog/{post['id']}", json={"status": "draft"}, headers=headers
    )
    second = superadmin_client.put(
        f"/api/admin/blog/{post['id']}", json={"status": "published"}, headers=headers
    ).get_json()["post"]
    assert second["published_at"] == first["published_at"]


def test_slug_generation_and_uniqueness(superadmin_client):
    a = _create(superadmin_client, title="Hello, World!").get_json()["post"]
    b = _create(superadmin_client, title="Hello, World!").get_json()["post"]
    c = _create(superadmin_client, title="Hello, World!").get_json()["post"]
    assert [a["slug"], b["slug"], c["slug"]] == ["hello-world", "hello-world-2", "hello-world-3"]

    hindi1 = _create(superadmin_client, title="नमस्ते दुनिया").get_json()["post"]
    hindi2 = _create(superadmin_client, title="दूसरा लेख").get_json()["post"]
    assert [hindi1["slug"], hindi2["slug"]] == ["post", "post-2"]

    custom = _create(superadmin_client, title="Any Title", slug="My Custom/Slug!!").get_json()["post"]
    assert custom["slug"] == "my-custom-slug"


def test_validation_rejects_bad_input(superadmin_client):
    assert _create(superadmin_client, title="Hi").status_code == 400
    assert _create(superadmin_client, title="x" * 151).status_code == 400
    assert _create(superadmin_client, title="Line 1\nLine 2").status_code == 400
    assert _create(superadmin_client, summary="x" * 301).status_code == 400
    assert _create(superadmin_client, body="too short").status_code == 400
    assert _create(superadmin_client, body="x" * 50001).status_code == 400
    assert _create(superadmin_client, cover_url="javascript:alert(1)").status_code == 400
    assert _create(superadmin_client, status="archived").status_code == 400
    assert _create(superadmin_client, cover_url="https://example.com/cover.jpg").status_code == 201


def test_admin_routes_are_superadmin_only_and_csrf_protected(admin_client, client):
    assert admin_client.get("/api/admin/blog").status_code == 403
    assert admin_client.get("/api/admin/blog/1").status_code == 403
    assert admin_client.post(
        "/api/admin/blog",
        json={"title": "Nope", "body": "Body text long enough to pass validation."},
        headers=admin_client.csrf_headers,
    ).status_code == 403
    assert admin_client.put(
        "/api/admin/blog/1", json={"title": "Nope"}, headers=admin_client.csrf_headers
    ).status_code == 403
    assert admin_client.delete("/api/admin/blog/1", headers=admin_client.csrf_headers).status_code == 403
    # Anonymous writes are stopped by CSRF before reaching the view.
    assert client.post("/api/admin/blog", json={"title": "Nope"}).status_code == 403


def test_blog_upload_kind_and_cleanup(superadmin_client, tmp_path, monkeypatch):
    monkeypatch.setattr(app_module, "PROJECT_ROOT", str(tmp_path))
    monkeypatch.setattr(app_module, "UPLOAD_ROOT", str(tmp_path / "frontend" / "static" / "uploads"))
    buf = BytesIO()
    Image.new("RGB", (40, 40), (10, 20, 30)).save(buf, format="PNG")
    buf.seek(0)
    resp = superadmin_client.post(
        "/api/admin/upload",
        data={"kind": "blog", "file": (buf, "cover.png")},
        headers=superadmin_client.csrf_headers,
        content_type="multipart/form-data",
    )
    assert resp.status_code == 201
    url = resp.get_json()["url"]
    assert url.startswith("/static/uploads/blog/")

    _create(superadmin_client, title="First Cover User", cover_url=url)
    _create(superadmin_client, title="Second Cover User", cover_url=url)
    disk_path = tmp_path / "frontend" / "static" / url.removeprefix("/static/")
    assert disk_path.exists()

    with app_module.app.app_context():
        app_module._remove_local_upload(url)
    assert disk_path.exists()


def test_blog_index_meta_and_script_injection_is_escaped(superadmin_client, client):
    resp = client.get("/blog")
    assert resp.status_code == 200
    index_html = resp.get_data(as_text=True)
    assert "<title>Blog | Unitary X</title>" in index_html
    assert 'rel="canonical" href="https://unitaryx.org/blog"' in index_html

    evil_title = 'Hello </title><script>alert("xss")</script>'
    evil_summary = '"><script>alert(1)</script>'
    post = _create(
        superadmin_client,
        title=evil_title,
        summary=evil_summary,
        status="published",
    ).get_json()["post"]

    html = client.get(f"/blog/{post['slug']}").get_data(as_text=True)
    assert '<script>alert("xss")</script>' not in html
    assert "<script>alert(1)</script>" not in html
    assert "&lt;script&gt;" in html
    assert "\\u003cscript\\u003e" in html


def test_null_fields_are_not_stored_as_the_word_none(superadmin_client):
    assert _create(superadmin_client, title=None).status_code == 400
    assert _create(superadmin_client, body=None).status_code == 400
    created = _create(superadmin_client, summary=None, status=None)
    assert created.status_code == 201
    post = created.get_json()["post"]
    assert post["summary"] == "" and post["status"] == "draft"


def test_absurd_page_number_does_not_crash(client):
    resp = client.get("/api/blog?page=" + "9" * 40)
    assert resp.status_code == 200
    assert resp.get_json()["posts"] == []
