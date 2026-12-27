# -*- coding: utf-8 -*-
"""Regression tests for the 7.4.x wire profile (pure local, no network).

Covers the parts that differ from the legacy 7.3.92 contract:
* local GEE token frame (AES-256-CBC, golden vector from pace-forge)
* raw ``originalSign`` (case-sensitive key order, no salt)
* record-level ``speed`` rounded to two decimals before scaling
* 47-field official body, empty body ``segmentJson`` with full OBS segments
* free/outdoor run (sportType 4/6, runMode=2, fivePointJson omitted)
"""
import base64
import gzip
import hashlib
import json
import math
import socket
import tempfile
import types
import unittest
from pathlib import Path
from unittest.mock import Mock, patch

from core import geetoken
from core.crypto import aes256_cbc_decrypt_pkcs7
from core.ledger import RunLedger
from core.pace import pace_thousandths, pace_wire_speed
from policy.models import GeoFenceArea, GeoPoint
from running.builder import (
    RunningTrackBuilder,
    compute_original_sign,
    compute_sport_signature,
)
from running.client import RunningClient
from running.kinematics import validate_kinematics
from running.wire import WIRE_LEGACY, WIRE_MODERN, normalize_wire_profile

OFFICIAL_KEYS = [
    "address", "allLocJson", "avgPower", "avgStepFreq", "calorie",
    "complete", "errorCode", "faceCheck", "fivePointJson", "geeToken",
    "getPrize", "goalId", "prizeName", "isUpload", "latitude", "longitude",
    "maxRunTime", "minSteps", "policy", "recordUrl", "roomId",
    "segmentJson", "selDistance", "selRunTime", "selectedUnid", "more",
    "originalSign", "signature", "speed", "speedPerTenSec", "sportType",
    "startTime", "status", "stepsPerTenSec", "stopTime", "themeId",
    "totalAscent", "totalDis", "totalSteps", "totalTime", "uid",
    "unCompleteReason", "unauthorized", "useMobilityTools", "uuid",
    "validDis", "validTime",
]

SIGN_KEYS = [
    "address", "avgPower", "avgStepFreq", "calorie", "complete", "errorCode",
    "faceCheck", "geeToken", "getPrize", "goalId", "policy", "selDistance",
    "selRunTime", "selectedUnid", "speed", "sportType", "startTime", "status",
    "stopTime", "themeId", "totalAscent", "totalDis", "totalSteps", "totalTime",
    "uid", "unCompleteReason", "unauthorized", "useMobilityTools", "uuid",
    "validDis", "validTime",
]

UUID_A = "11111111-1111-4111-8111-111111111111"


def official_points():
    return [
        {"lat": 30 + i * 0.0003, "lon": 120 + i * 0.0002,
         "glat": 30 + i * 0.0003 - 0.006, "glon": 120 + i * 0.0002 - 0.006,
         "pointName": f"Campus {i}", "isFixed": 1}
        for i in range(5)
    ]


def school_fence():
    return GeoFenceArea.from_api_data({
        "id": 3, "name": "测试校区",
        "points": [{"lat": 30.0004, "lon": 120.0004,
                    "glat": 29.9944, "glon": 119.9944}],
    })


def sign_fields_from_body(body):
    fields = {key: body[key] for key in SIGN_KEYS}
    # body 侧 goalId 是 JSON null；签名侧必须是字符串 "null"
    fields["goalId"] = "null"
    return fields


def signed_fields(*, with_token=True):
    return {
        "address": "", "avgPower": 212, "avgStepFreq": 229, "calorie": 133,
        "complete": True, "errorCode": 0, "faceCheck": 0,
        "geeToken": "R0VFAAU-dummy" if with_token else "", "getPrize": False,
        "goalId": "null", "policy": 1, "selDistance": 2000, "selRunTime": 300,
        "selectedUnid": 2, "speed": 5890, "sportType": 1,
        "startTime": 1700000000000, "status": 0, "stopTime": 1700000760000,
        "themeId": 0, "totalAscent": 2, "totalDis": 2150, "totalSteps": 2900,
        "totalTime": 760, "uid": 1, "unCompleteReason": 0, "unauthorized": 0,
        "useMobilityTools": 0, "uuid": UUID_A, "validDis": 2150, "validTime": 760,
    }


def build_modern_scoring():
    builder = RunningTrackBuilder(1, 2, 1, uuid_str=UUID_A, wire_profile="modern")
    points = [GeoPoint.from_api_data(p).as_checkpoint() for p in official_points()]
    track, fixed = builder.generate_track_around_points(30, 120, points, 2150, 760, 1700000000000)
    body, obs, fallback_key = builder.build_submission_payload(
        2150, 760, 2900, 1700000000000, 1700000760000, track, fixed,
        sel_distance_m=2000, sel_run_time_s=300, policy=1,
        run_area_id=7, envelope_run_area_id=-1, geo_fences_json='[{"id":3}]',
    )
    return builder, track, fixed, body, obs, fallback_key


class GeeTokenTests(unittest.TestCase):
    def test_golden_vector_matches_pace_forge(self):
        got = geetoken.encrypt_token(b'{"a":1}', bytes([0x11, 0x22, 0x33, 0x44]))
        self.assertEqual(
            got,
            "R0VFAAUxMTIyMzM0NDAxNWFiZDdmAAAAECc8nwc1mlvLNbq5fbAGXQs=",
        )

    def test_frame_layout(self):
        raw = base64.b64decode(geetoken.encrypt_token(b'{"a":1}', b"\x11\x22\x33\x44"))
        self.assertEqual(raw[:4], b"GEE\x00")
        self.assertEqual(raw[4], 0x05)
        self.assertEqual(raw[5:21], b"11223344015abd7f")
        self.assertEqual(int.from_bytes(raw[21:25], "big"), 16)
        self.assertEqual(len(raw), 25 + 16)

    def test_token_for_run_roundtrip_and_digest(self):
        plain = geetoken.build_plain("14046663", "ABC-123", 7)
        self.assertEqual(plain, b'{"uid":"14046663","uuid":"ABC-123","scene":7}')
        token = geetoken.token_for_run("14046663", "ABC-123", random4=b"\x11\x22\x33\x44")
        raw = base64.b64decode(token)
        self.assertEqual(raw[13:21], hashlib.sha256(plain).hexdigest()[:8].encode("ascii"))
        decrypted = aes256_cbc_decrypt_pkcs7(raw[25:], geetoken.GT_KEY, raw[5:21])
        self.assertEqual(decrypted, plain)

    def test_random_nonce_changes_token_but_same_plain(self):
        a = geetoken.token_for_run(1, UUID_A, random4=b"\x01\x02\x03\x04")
        b = geetoken.token_for_run(1, UUID_A, random4=b"\x05\x06\x07\x08")
        self.assertNotEqual(a, b)
        self.assertEqual(a[:4], "R0VF")
        self.assertGreater(len(a), 40)


class DualSignatureTests(unittest.TestCase):
    def test_original_sign_uses_raw_case_sensitive_key_order(self):
        fields = {"uid": "1", "UID": "2", "b": True, "a": False,
                  "signature": "drop", "originalSign": "drop", "n": None, "z": 10}
        self.assertEqual(compute_original_sign(fields), "UID=2&a=false&b=true&uid=1&z=10")

    def test_bool_values_are_lowercase(self):
        raw = compute_original_sign({"complete": True, "getPrize": False})
        self.assertEqual(raw, "complete=true&getPrize=false")

    def test_original_sign_is_raw_while_signature_is_salted_md5(self):
        fields = signed_fields()
        original = compute_original_sign(fields)
        salted = compute_sport_signature(fields)
        self.assertIn("getPrize=false", original)
        self.assertNotIn("=False", original)
        self.assertNotEqual(original, salted)
        self.assertEqual(len(salted), 32)


class SpeedWireTests(unittest.TestCase):
    def test_record_speed_is_device_rounded(self):
        self.assertEqual(pace_wire_speed(2150, 760), 5890)
        self.assertEqual(pace_thousandths(2150, 760), 5891)
        for distance, seconds in [(2000, 720), (2008, 663), (2150, 760), (5037, 1800)]:
            with self.subTest(distance=distance, seconds=seconds):
                value = pace_wire_speed(distance, seconds)
                self.assertEqual(value % 10, 0)
                pace_min = (seconds / 60.0) / (distance / 1000.0)
                self.assertEqual(value, int(math.floor(pace_min * 100.0 + 0.5)) * 10)


class ModernBuilderTests(unittest.TestCase):
    def test_save_record_has_exact_47_field_official_layout(self):
        _, _, _, body, obs, _ = build_modern_scoring()
        self.assertEqual(list(body), OFFICIAL_KEYS)
        self.assertEqual(len(body), 47)
        self.assertEqual(body["allLocJson"], "")
        self.assertEqual(body["segmentJson"], "")
        self.assertIs(body["more"], True)
        self.assertIsNone(body["prizeName"])
        self.assertIsNone(body["goalId"])
        self.assertEqual(body["maxRunTime"], 0)
        self.assertEqual(body["minSteps"], 0)
        self.assertEqual(body["status"], 0)
        self.assertNotIn("runAreaId", body)
        self.assertNotIn("geoFenceJson", body)
        self.assertNotIn("extension_json", body)
        # 轨迹仍在 OBS 明细的 run_data.allLocJson 中，不是随 body 丢失。
        run_data = json.loads(gzip.decompress(base64.b64decode(obs["run_data"])).decode())
        locations = json.loads(run_data["allLocJson"])
        self.assertGreater(len(locations), 100)
        self.assertEqual(locations[0]["flag"], body["startTime"])
        self.assertEqual(locations[-1]["totalTime"], body["totalTime"])

    def test_record_speed_uses_two_decimal_rounding(self):
        _, _, _, body, _, _ = build_modern_scoring()
        self.assertEqual(body["speed"], 5890)
        self.assertEqual(body["speed"] % 10, 0)

    def test_gee_token_is_local_valid_frame_and_signed(self):
        _, _, _, body, _, _ = build_modern_scoring()
        token = body["geeToken"]
        self.assertTrue(token.startswith("R0VF"))
        raw = base64.b64decode(token)
        self.assertEqual(raw[:5], b"GEE\x00\x05")
        self.assertEqual(len(raw) - 25, int.from_bytes(raw[21:25], "big"))
        plain = aes256_cbc_decrypt_pkcs7(raw[25:], geetoken.GT_KEY, raw[5:21])
        self.assertEqual(json.loads(plain), {"uid": "1", "uuid": UUID_A, "scene": 7})
        self.assertEqual(raw[13:21], hashlib.sha256(plain).hexdigest()[:8].encode("ascii"))
        fields = sign_fields_from_body(body)
        self.assertEqual(compute_sport_signature(fields), body["signature"])

    def test_original_sign_matches_body_and_is_well_formed(self):
        _, _, _, body, _, _ = build_modern_scoring()
        fields = sign_fields_from_body(body)
        original = body["originalSign"]
        self.assertEqual(original, compute_original_sign(fields))
        self.assertIn("complete=true", original)
        self.assertIn("getPrize=false", original)
        self.assertIn("speed=5890", original)
        self.assertNotIn("=True", original)
        self.assertNotIn("=False", original)
        self.assertNotIn("signature=", original)
        self.assertNotIn("originalSign=", original)
        self.assertTrue(original.endswith("&uuid=" + UUID_A + "&validDis=2150&validTime=760"))
        self.assertNotEqual(original, body["signature"])

    def test_body_segment_is_empty_but_obs_segment_table_is_full(self):
        _, track, _, body, obs, _ = build_modern_scoring()
        self.assertEqual(body["segmentJson"], "")
        segments = json.loads(gzip.decompress(base64.b64decode(obs["segment_json"])).decode())
        self.assertIsInstance(segments, list)
        self.assertGreater(len(segments), 1)
        laps = json.loads(gzip.decompress(base64.b64decode(obs["laps_json"])).decode())
        self.assertIsInstance(laps, list)
        self.assertTrue(laps)
        self.assertEqual(
            json.loads(gzip.decompress(base64.b64decode(obs["step_freq_json"])).decode()),
            body["stepsPerTenSec"],
        )

    def test_local_kinematics_accepts_modern_speed_and_uses_supplied_points(self):
        _, track, fixed, body, obs, _ = build_modern_scoring()
        report = validate_kinematics(body, track, wire_profile="modern")
        self.assertTrue(report.passed, report.summary())
        self.assertEqual(report.warnings, [])
        legacy_report = validate_kinematics(body, track)
        self.assertFalse(legacy_report.passed)
        self.assertTrue(any(issue.field == "speed" for issue in legacy_report.issues))

    def test_legacy_profile_is_unchanged(self):
        builder = RunningTrackBuilder(1, 2, 1, uuid_str=UUID_A)
        self.assertEqual(builder.wire_profile, WIRE_LEGACY)
        points = [GeoPoint.from_api_data(p).as_checkpoint() for p in official_points()]
        track, fixed = builder.generate_track_around_points(30, 120, points, 2150, 760, 1700000000000)
        body, obs, _ = builder.build_submission_payload(
            2150, 760, 2900, 1700000000000, 1700000760000, track, fixed,
            sel_distance_m=2000, sel_run_time_s=300, policy=1,
            run_area_id=7, envelope_run_area_id=-1, geo_fences_json='[{"id":3}]',
        )
        self.assertEqual(body["geeToken"], "")
        self.assertNotIn("originalSign", body)
        self.assertNotEqual(body["segmentJson"], "")
        self.assertEqual(body["speed"], 5891)
        self.assertEqual(body["status"], 1)
        self.assertEqual(body["runAreaId"], 7)
        self.assertIn("allLocJson", body)
        self.assertTrue(body["allLocJson"])
        self.assertEqual(compute_sport_signature(sign_fields_from_body(body)), body["signature"])

    def test_profile_and_sport_type_validation(self):
        for alias, expected in [("7.3.92", "legacy"), ("legacy", "legacy"),
                                ("7.4.20", "modern"), ("7.4.30", "modern"), ("modern", "modern")]:
            self.assertEqual(normalize_wire_profile(alias), expected)
        with self.assertRaises(ValueError):
            normalize_wire_profile("9.9")
        with self.assertRaises(ValueError):
            RunningTrackBuilder(1, 2, 2)

    def test_free_run_omits_five_point_json_from_body_but_keeps_obs_envelope(self):
        builder = RunningTrackBuilder(1, 2, 4, uuid_str="22222222-2222-4222-8222-222222222222",
                                      wire_profile="modern")
        track, fixed = builder.generate_track_around_points(
            30, 120, None, 2000, 720, 1700000000000)
        self.assertEqual(fixed, [])
        body, obs, _ = builder.build_submission_payload(
            2000, 720, 2200, 1700000000000, 1700000720000, track, fixed,
            sel_distance_m=0, sel_run_time_s=0, policy=1,
        )
        self.assertEqual(len(body), 46)
        self.assertNotIn("fivePointJson", body)
        self.assertEqual(body["sportType"], 4)
        self.assertNotIn("runAreaId", body)
        self.assertNotIn("geoFenceJson", body)
        envelope = json.loads(gzip.decompress(base64.b64decode(obs["fixed_point_json"])).decode())
        self.assertEqual(json.loads(envelope["fivePointJson"]), [])
        self.assertEqual(set(envelope), {"fivePointJson", "useZip", "freedomShowFence", "runAreaId", "geoFencesJson"})
        self.assertTrue(validate_kinematics(body, track, wire_profile="modern").passed)
        self.assertEqual(compute_sport_signature(sign_fields_from_body(body)), body["signature"])


class ModernClientIntegrationTests(unittest.TestCase):
    def setUp(self):
        guard = patch.object(socket.socket, "connect",
                             side_effect=AssertionError("network forbidden"))
        guard.start()
        self.addCleanup(guard.stop)
        sleeper = patch("running.client.time.sleep", return_value=None)
        sleeper.start()
        self.addCleanup(sleeper.stop)
        self._tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self._tmp.cleanup)

    def _make_client(self, wire_profile="modern"):
        client = RunningClient(
            uid=1, token="DUMMY", unid=2, device_config={"DeviceId": "1" * 32},
            ledger=RunLedger(Path(self._tmp.name) / "ledger.json"),
            wire_profile=wire_profile,
        )
        client.profile.get_server_time = Mock(return_value=types.SimpleNamespace(
            server_timestamp_ms=1700000760000, offset_seconds=0.0))
        client.telemetry.send_startup_pv = Mock()
        client.telemetry.send_page_exposure = Mock()
        client.telemetry.get_credit_popup = Mock(return_value={})
        client.request_obs_upload_url = Mock(return_value={
            "error": 10000,
            "data": {"signedUrl": "https://obs.invalid/run.txt",
                     "actualSignedRequestHeaders": {"Content-Type": "text/plain"}},
        })
        client.upload_to_obs = Mock(return_value={"error": 10000})
        client.submit_record = Mock(return_value={"error": 10000, "data": {"rrid": 98765}})
        client.history.get_one_record = Mock(return_value=types.SimpleNamespace(
            is_valid=True, status_text=lambda: "有效(已通过)", pace_text="5′53″/km"))
        client.get_rundetail_config = Mock(return_value={"error": 10000})
        return client

    def test_modern_profile_reaches_submit_record_through_full_chain(self):
        client = self._make_client("modern")
        client.policy.get_run_policy = Mock(return_value=types.SimpleNamespace(
            min_distance=2000, raw={"runRuleModel": {"minRunTime": 300}, "policy": 1}))
        client.policy.get_geo_fence = Mock(return_value=[school_fence()])
        client.policy.get_checkpoints_for_run = Mock(
            return_value=[GeoPoint.from_api_data(p) for p in official_points()])
        messages = []
        result = client.execute_full_run(2150, 760, 1, messages.append,
                                         realism=True, simulate_physical_time=False,
                                         risk_check=False)
        self.assertTrue(result.success, msg=f"{result.message} | " + "\n".join(messages))
        body = client.submit_record.call_args.args[0]
        self.assertEqual(list(body), OFFICIAL_KEYS)
        self.assertTrue(body["isUpload"])
        self.assertTrue(body["recordUrl"].startswith("run_data/"))
        self.assertTrue(body["geeToken"].startswith("R0VF"))
        self.assertEqual(compute_sport_signature(sign_fields_from_body(body)), body["signature"])
        self.assertEqual(compute_original_sign(sign_fields_from_body(body)), body["originalSign"])
        self.assertIn("一致性自检: 通过", "\n".join(messages))
        payload = client.upload_to_obs.call_args.args[2]
        self.assertEqual(len(client.upload_to_obs.call_args_list), 2)
        self.assertIn("run_data", payload)
        self.assertEqual(client.policy.get_run_policy.call_args.kwargs["run_mode"], 1)

    def test_sport_type_4_uses_run_mode_2_skips_fence_and_checkpoints(self):
        client = self._make_client("modern")
        client.policy.get_run_policy = Mock(return_value=types.SimpleNamespace(
            min_distance=0, raw={"runRuleModel": {"minRunTime": 0}, "policy": 1}))
        client.policy.get_geo_fence = Mock(side_effect=AssertionError("free run must not fetch fence"))
        client.policy.get_checkpoints_for_run = Mock(
            side_effect=AssertionError("free run must not fetch checkpoints"))
        messages = []
        result = client.execute_full_run(2000, 720, 4, messages.append,
                                         realism=True, simulate_physical_time=False,
                                         risk_check=False, center=(30.0, 120.0))
        self.assertTrue(result.success, msg=f"{result.message} | " + "\n".join(messages))
        client.policy.get_run_policy.assert_called_once_with(run_mode=2)
        client.policy.get_geo_fence.assert_not_called()
        client.policy.get_checkpoints_for_run.assert_not_called()
        body = client.submit_record.call_args.args[0]
        self.assertEqual(len(body), 46)
        self.assertNotIn("fivePointJson", body)
        self.assertEqual(body["sportType"], 4)
        self.assertEqual(body["status"], 0)
        self.assertTrue(body["geeToken"].startswith("R0VF"))
        self.assertEqual(compute_sport_signature(sign_fields_from_body(body)), body["signature"])
        self.assertEqual(compute_original_sign(sign_fields_from_body(body)), body["originalSign"])
        payload = client.upload_to_obs.call_args.args[2]
        envelope = json.loads(gzip.decompress(base64.b64decode(payload["fixed_point_json"])).decode())
        self.assertEqual(json.loads(envelope["fivePointJson"]), [])
        joined = "\n".join(messages)
        self.assertIn("runMode=2", joined)
        self.assertIn("一致性自检: 通过", joined)

    def test_scoring_without_fence_uses_center_and_direct_checkpoint_query(self):
        """无围栏学校（geoFences=null）的计分跑：用锚点直查官方点位并完成提交。"""
        client = self._make_client("modern")
        client.policy.get_run_policy = Mock(return_value=types.SimpleNamespace(
            min_distance=2000, raw={"runRuleModel": {"minRunTime": 0}, "policy": 0}))
        client.policy.get_geo_fence = Mock(return_value=[])
        client.policy.get_checkpoints_for_run = Mock(
            side_effect=AssertionError("no-fence path must not require a fence object"))
        client.policy.get_run_checkpoints = Mock(
            return_value=[GeoPoint.from_api_data(p) for p in official_points()])
        messages = []
        result = client.execute_full_run(2100, 780, 1, messages.append,
                                         realism=True, simulate_physical_time=False,
                                         risk_check=False, center=(30.0, 120.0))
        self.assertTrue(result.success, msg=f"{result.message} | " + "\n".join(messages))
        client.policy.get_checkpoints_for_run.assert_not_called()
        args = client.policy.get_run_checkpoints.call_args.args
        self.assertEqual(args[:4], (2000, 30.0, 120.0, -1))
        self.assertEqual(len(args[4]), 36)
        body = client.submit_record.call_args.args[0]
        self.assertEqual(list(body), OFFICIAL_KEYS)
        self.assertEqual(body["uuid"], args[4])
        self.assertEqual(body["policy"], 0)
        self.assertEqual(body["selRunTime"], 0)
        self.assertEqual(body["speed"] % 10, 0)
        self.assertGreater(body["geeToken"].__len__(), 40)
        self.assertEqual(compute_sport_signature(sign_fields_from_body(body)), body["signature"])
        self.assertEqual(compute_original_sign(sign_fields_from_body(body)), body["originalSign"])
        payload = client.upload_to_obs.call_args.args[2]
        envelope = json.loads(gzip.decompress(base64.b64decode(payload["fixed_point_json"])).decode())
        self.assertEqual(envelope["geoFencesJson"], "[]")
        self.assertEqual(len(json.loads(envelope["fivePointJson"])), 5)
        joined = "\n".join(messages)
        self.assertIn("无围栏计分跑", joined)
        self.assertIn("无围栏直查", joined)
        self.assertIn("一致性自检: 通过", joined)

    def test_scoring_without_fence_needs_an_anchor(self):
        client = self._make_client("modern")
        client.default_center = None
        client.policy.get_run_policy = Mock(return_value=types.SimpleNamespace(
            min_distance=2000, raw={"runRuleModel": {"minRunTime": 0}, "policy": 0}))
        client.policy.get_geo_fence = Mock(return_value=[])
        client.policy.get_run_checkpoints = Mock()
        result = client.execute_full_run(2100, 780, 1, lambda _: None,
                                         simulate_physical_time=False,
                                         risk_check=False, center=None)
        self.assertFalse(result.success)
        self.assertIn("--center", result.message)
        client.policy.get_run_checkpoints.assert_not_called()
        client.submit_record.assert_not_called()


if __name__ == "__main__":
    unittest.main()
