# -*- coding: utf-8 -*-
"""Local ``geeToken`` generation for run submission.

The official client does not send an empty ``geeToken``: it encrypts a tiny
device/scene record locally with a fixed AES-256 key and wraps the ciphertext
in a ``GEE\\0`` frame.  A missing token lets the server accept the record but
tag every sample as unverified, which surfaces as "pass all checkpoints" never
turning true even on a geometrically clean track.

Frame layout (all big-endian lengths)::

    b"GEE\\0" | version 0x05 | iv(16 ASCII hex chars) | len(u32 BE) | ciphertext

The IV is not random bytes.  It is the lowercase hex of ``random4 || sha256(plain)[:4]``
so the server can check the plaintext digest from the IV alone.
"""
from __future__ import annotations

import base64
import hashlib
import json
import secrets
from typing import Optional

from core.crypto import aes256_cbc_encrypt_pkcs7

# 32 ASCII bytes, used directly as the AES-256 key (not base64-decoded).
GT_KEY = b"WS1nbWQfMJ1merhqY5RsFZIxrJ/54JE="
MAGIC = b"GEE\x00"
VERSION = 0x05
SCENE_RUN = 7


def build_plain(uid, uuid: str, scene: int = SCENE_RUN) -> bytes:
    """Compact JSON with a fixed key order: uid, uuid, scene."""
    return json.dumps(
        {"uid": str(uid), "uuid": str(uuid), "scene": int(scene)},
        separators=(",", ":"), ensure_ascii=False,
    ).encode("utf-8")


def make_iv(random4: bytes, plain: bytes) -> bytes:
    """Derive the 16-byte IV from a 4-byte nonce and the plaintext digest."""
    if len(random4) != 4:
        raise ValueError("random4 must be exactly 4 bytes")
    nonce = bytes(random4) + hashlib.sha256(plain).digest()[:4]
    return nonce.hex().encode("ascii")


def encrypt_token(plain: bytes, random4: bytes) -> str:
    """Encrypt ``plain`` into the base64 ``GEE`` token for a given nonce."""
    iv = make_iv(random4, plain)
    cipher = aes256_cbc_encrypt_pkcs7(plain, GT_KEY, iv)
    frame = MAGIC + bytes([VERSION]) + iv + len(cipher).to_bytes(4, "big") + cipher
    return base64.b64encode(frame).decode("ascii")


def token_for_run(uid, uuid: str, random4: Optional[bytes] = None) -> str:
    """One-shot token for a run submission (random nonce unless supplied)."""
    if random4 is None:
        random4 = secrets.token_bytes(4)
    return encrypt_token(build_plain(uid, uuid, SCENE_RUN), random4)
