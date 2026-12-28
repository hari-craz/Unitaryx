"""Collaborator API routes and validation helpers."""

import re

from flask import jsonify

from .app import (
    Collaborator,
    _clean_bool,
    _clean_int,
    _clean_photo_url,
    _clean_website_url,
    _remove_local_upload,
    api_superadmin_required,
    app,
    db,
    limiter,
    request_payload,
)


# ─── API — Collaborators ───────────────────────────────────────────────────────

COLLABORATOR_KINDS = ("startup", "freelancer")


def _collaborator_fields(data, partial=False):
    """Validate collaborator input. Returns cleaned fields; raises ValueError
    (rendered as 400 by the admin error handler) on bad input."""
    out = {}
    if not partial or "name" in data:
        name = str(data.get("name", "")).strip()
        if not name or len(name) > 120:
            raise ValueError("Name is required (120 characters max).")
        out["name"] = name
    if not partial or "kind" in data:
        kind = str(data.get("kind", "startup")).strip().lower()
        if kind not in COLLABORATOR_KINDS:
            raise ValueError("Type must be startup or freelancer.")
        out["kind"] = kind
    if not partial or "founder_name" in data:
        founder_name = str(data.get("founder_name", "")).strip()
        if len(founder_name) > 120:
            raise ValueError("Founder name is too long (120 characters max).")
        out["founder_name"] = founder_name or None
    if not partial or "goals" in data:
        goals = re.sub(r"\s+", " ", str(data.get("goals", ""))).strip()
        if len(goals) > 300:
            raise ValueError("Goals must be 300 characters or fewer.")
        out["goals"] = goals or None
    if not partial or "logo_url" in data:
        out["logo_url"] = _clean_photo_url(data.get("logo_url"))
    if not partial or "website_url" in data:
        out["website_url"] = _clean_website_url(data.get("website_url"))
    if "display_order" in data:
        out["display_order"] = _clean_int(data.get("display_order"))
    if "active" in data:
        out["active"] = _clean_bool(data.get("active"))
    return out


@app.route("/api/collaborators")
def api_collaborators():
    rows = Collaborator.query.filter_by(active=True) \
        .order_by(Collaborator.display_order.asc(), Collaborator.id.asc()).all()
    return jsonify([c.to_dict() for c in rows])


@app.route("/api/admin/collaborators", methods=["GET"])
@api_superadmin_required
def api_admin_collaborators_list():
    rows = Collaborator.query.order_by(Collaborator.display_order.asc(), Collaborator.id.asc()).all()
    return jsonify([c.to_dict() for c in rows])


@app.route("/api/admin/collaborators", methods=["POST"])
@api_superadmin_required
@limiter.limit("60 per hour", methods=["POST"])
def api_admin_collaborators_create():
    fields = _collaborator_fields(request_payload())
    if "display_order" not in fields:
        fields["display_order"] = (db.session.query(db.func.max(Collaborator.display_order)).scalar() or 0) + 1
    fields.setdefault("active", True)
    item = Collaborator(**fields)
    db.session.add(item)
    db.session.commit()
    return jsonify({"success": True, "collaborator": item.to_dict()}), 201


@app.route("/api/admin/collaborators/<int:item_id>", methods=["PUT"])
@api_superadmin_required
@limiter.limit("120 per hour", methods=["PUT"])
def api_admin_collaborators_update(item_id):
    item = db.session.get(Collaborator, item_id)
    if not item:
        return jsonify({"success": False, "message": "Collaborator not found."}), 404
    old_logo = item.logo_url
    for key, value in _collaborator_fields(request_payload(), partial=True).items():
        setattr(item, key, value)
    db.session.commit()
    if old_logo and old_logo != item.logo_url:
        _remove_local_upload(old_logo)
    return jsonify({"success": True, "collaborator": item.to_dict()})


@app.route("/api/admin/collaborators/<int:item_id>", methods=["DELETE"])
@api_superadmin_required
@limiter.limit("60 per hour", methods=["DELETE"])
def api_admin_collaborators_delete(item_id):
    item = db.session.get(Collaborator, item_id)
    if not item:
        return jsonify({"success": False, "message": "Collaborator not found."}), 404
    old_logo = item.logo_url
    db.session.delete(item)
    db.session.commit()
    _remove_local_upload(old_logo)
    return jsonify({"success": True})


@app.route("/api/admin/collaborators/reorder", methods=["POST"])
@api_superadmin_required
@limiter.limit("60 per hour", methods=["POST"])
def api_admin_collaborators_reorder():
    order = request_payload().get("order")
    if not isinstance(order, list) or not order:
        return jsonify({"success": False, "message": "order must be a non-empty list of ids."}), 400
    try:
        order_ids = [int(x) for x in order]
    except (TypeError, ValueError):
        return jsonify({"success": False, "message": "order must contain integer ids."}), 400
    rows = {c.id: c for c in Collaborator.query.filter(Collaborator.id.in_(order_ids)).all()}
    if len(rows) != len(set(order_ids)):
        return jsonify({"success": False, "message": "One or more collaborator ids were not found."}), 400
    for index, item_id in enumerate(order_ids):
        rows[item_id].display_order = index
    db.session.commit()
    return jsonify({"success": True})
