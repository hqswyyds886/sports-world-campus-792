# -*- coding: utf-8 -*-
"""Wire profiles and dual-signature helpers for run settlement.

Two shapes are supported:

``legacy``
    The 7.3.92 payload this repository was originally built against.
``modern``
    The 7.4.x submission shape: non-empty locally generated ``geeToken``,
    ``originalSign`` next to the salted ``signature``, record-level ``speed``
    rounded to two decimals before scaling, ``segmentJson`` emptied in the
    body while the full segment table still travels in the OBS detail object,
    and the 47-field official body layout (no top-level ``runAreaId`` /
    ``geoFenceJson``; ``allLocJson`` empty; ``more`` / ``prizeName`` present).
"""
from __future__ import annotations

from typing import Any, Dict

WIRE_LEGACY = "legacy"
WIRE_MODERN = "modern"
WIRE_PROFILES = (WIRE_LEGACY, WIRE_MODERN)

_ALIASES = {
    "legacy": WIRE_LEGACY,
    "compat": WIRE_LEGACY,
    "7.3.92": WIRE_LEGACY,
    "7392": WIRE_LEGACY,
    "modern": WIRE_MODERN,
    "7.4": WIRE_MODERN,
    "7.4.x": WIRE_MODERN,
    "7.4.20": WIRE_MODERN,
    "7.4.30": WIRE_MODERN,
    "7420": WIRE_MODERN,
    "7430": WIRE_MODERN,
}


def normalize_wire_profile(value: Any) -> str:
    """Map config spellings (``7.4.30``, ``modern``, ...) to a profile id."""
    key = str(value or "").strip().lower()
    if key not in _ALIASES:
        raise ValueError(
            f"未知 wire_profile={value!r}，可选 {WIRE_LEGACY} / {WIRE_MODERN}"
        )
    return _ALIASES[key]


def _sign_value(value: Any) -> str:
    """Java ``String.valueOf`` spelling: booleans are lowercase."""
    if isinstance(value, bool):
        return "true" if value else "false"
    return str(value)


def compute_original_sign(fields: Dict[str, Any]) -> str:
    """Build the raw ``originalSign`` string.

    Keys are sorted case-sensitively by their original spelling (unlike the
    salted ``signature`` which sorts on lowercased names), ``None`` values and
    the signature fields themselves are dropped, and the result is joined with
    ``&`` *without* a salt or MD5.  The Android client sends exactly this
    string in the ``originalSign`` field.
    """
    items = []
    for key, value in fields.items():
        if value is None:
            continue
        if key.lower() in ("signature", "originalsign"):
            continue
        items.append((key, _sign_value(value)))
    items.sort(key=lambda kv: kv[0])
    return "&".join(f"{k}={v}" for k, v in items)
