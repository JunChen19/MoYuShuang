import io
import os
import shutil
import unittest
import urllib.request
from datetime import date
from pathlib import Path
from unittest.mock import MagicMock, patch

from PIL import Image, ImageDraw, ImageFont

from rules import Line, ManualReview, lines_from_tsv, normalize, review
from worker import Gateway, LeaseUnavailable, RetryTask, process, recognize

DAY = date(2026, 12, 1)


def page(*rows, shown_date="2026-12-01", title="Screen Time", section="Most Used"):
    return [Line(normalize(line), 98) for line in (title, shown_date, section, *rows)]


class RulesTest(unittest.TestCase):
    def test_same_day_known_games(self):
        self.assertEqual(review([page("Honor of Kings   46m", "Genshin Impact    20m")], DAY, 66), 66)
        chinese = page("王 者 荣 耀 1 小 时 6 分 钟", shown_date="2026 年 12 月 01 日",
                       title="屏幕使用时间", section="使用最多")
        self.assertEqual(review([chinese], DAY, 66), 66)
        self.assertEqual(review([page("Minecraft 46 min"), page("Genshin Impact 20 minutes")], DAY, 66), 66)

    def test_ambiguous_inputs(self):
        blurry = page("Minecraft 66m")
        blurry[-1] = Line(blurry[-1].text, 40)
        for name, pages, reason in (
            ("unknown app", [page("Unknown 46m", "Genshin Impact 20m")], "unknown_app"),
            ("total", [page("66m")], "ambiguous_duration"),
            ("same game across aliases", [page("Minecraft 46m"), page("我的世界 20m")], "duplicate_evidence"),
            ("same app twice", [page("Minecraft 46m", "Minecraft 20m")], "duplicate_evidence"),
            ("wrong date", [page("Minecraft 66m", shown_date="2026-12-02")], "wrong_date"),
            ("relative date", [page("Minecraft 66m", shown_date="Today")], "ambiguous_date"),
            ("wrong template", [page("Minecraft 66m", title="Screenshot")], "unsupported_layout"),
            ("week", [page("Minecraft 66m", shown_date="Dec 1–7, 2026")], "ambiguous_date"),
            ("blurry", [blurry], "low_confidence"),
            ("fraction", [page("Minecraft 1.1h")], "ambiguous_duration"),
            ("unitless", [page("Minecraft 66")], "ambiguous_duration"),
            ("truncated", [page("Minecraft 66m", "Genshin Impact")], "ambiguous_duration"),
            ("off by a minute", [page("Minecraft 65m")], "minutes_mismatch"),
        ):
            with self.subTest(name=name), self.assertRaisesRegex(ManualReview, reason):
                review(pages, DAY, 66)

    def test_tsv_word_order_and_confidence(self):
        tsv = """level\tblock_num\tpar_num\tline_num\tleft\tconf\ttext
5\t1\t1\t1\t200\t86.7\tTime
5\t1\t1\t1\t30\t97.1\tScreen
5\t1\t1\t2\t31\t80.8\tMinecraft
5\t1\t1\t2\t250\t79.5\t66m
"""
        self.assertEqual(lines_from_tsv(tsv), [Line("screen time", 86.7), Line("minecraft 66m", 79.5)])

    @unittest.skipUnless(shutil.which(os.environ.get("TESSERACT_COMMAND", "tesseract")), "Tesseract is not installed")
    def test_native_ocr_on_rendered_fixture(self):
        candidates = [os.environ.get("GAME_REVIEW_TEST_FONT"),
                      "/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf", "C:/Windows/Fonts/arial.ttf"]
        font_file = next((file for file in candidates if file and Path(file).is_file()), None)
        if not font_file:
            self.skipTest("Set GAME_REVIEW_TEST_FONT to a sans serif TTF to exercise OCR")
        img = Image.new("RGB", (1000, 480), "white")
        draw = ImageDraw.Draw(img)
        font = ImageFont.truetype(font_file, 56)
        for index, text in enumerate(("Screen Time", "2026-12-01", "Most Used", "Minecraft 46m", "Genshin Impact 20m")):
            draw.text((40, 20 + 90 * index), text, fill="black", font=font)
        stream = io.BytesIO()
        img.save(stream, "PNG")
        self.assertEqual(review([recognize(stream.getvalue())], DAY, 66), 66)


class FakeGateway:
    def __init__(self, *images):
        self.images = images
        self.submission = None
        self.stale = False

    def send(self, action, **fields):
        if action == "evidence":
            if self.stale:
                raise LeaseUnavailable
            return {"urls": list(range(len(self.images)))}
        self.submission = fields
        return {"result": {"status": fields["outcome"], "reason": fields["reason"]}}

    def image(self, index):
        return self.images[index]


class WorkerTest(unittest.TestCase):
    task = {"id": "test", "lease_token": "lease", "rule_version": 1, "usage_day": DAY.isoformat(), "minutes": 66}

    def test_publishable_key_is_sent_only_to_edge_gateway(self):
        origin = "http://127.0.0.1:55431"
        edge = origin + "/functions/v1/game-review-worker"
        path = "/storage/v1/object/sign/game-evidence/abc/def.png?token=fixture"
        for key in ("", "test-publishable-key"):
            with self.subTest(key=key):
                gateway = Gateway(edge, "s" * 32, key)
                gateway.opener = MagicMock()
                response = gateway.opener.open.return_value.__enter__.return_value
                response.read.return_value = b'{"task":null}'
                response.read1.side_effect = [b"image", b""]
                self.assertEqual(gateway.send("claim"), {"task": None})
                request = gateway.opener.open.call_args.args[0]
                self.assertEqual(request.full_url, edge)
                self.assertEqual(request.get_header("Apikey"), key or None)
                self.assertEqual(gateway.image(path), b"image")
                gateway.opener.open.assert_called_with(origin + path, timeout=8)

    def test_loopback_ignores_system_proxy(self):
        with patch("urllib.request.getproxies", return_value={"http": "http://proxy.example:8080"}):
            gateway = Gateway("http://127.0.0.1:55431/functions/v1/game-review-worker", "s" * 32)
        self.assertFalse(any(isinstance(handler, urllib.request.ProxyHandler) for handler in gateway.opener.handlers))

    def test_submit_only_structured_result(self):
        gateway = FakeGateway(b"one", b"two")
        with patch("worker.recognize", side_effect=[page("Minecraft 46m"), page("Genshin Impact 20m")]):
            process(gateway, self.task)
        self.assertEqual(gateway.submission, {
            "task_id": "test", "lease_token": "lease", "outcome": "approve", "reason": None, "recognized_minutes": 66,
        })

    def test_failure_and_duplicates(self):
        gateway = FakeGateway(b"one", b"one")
        process(gateway, self.task)
        self.assertEqual(gateway.submission["reason"], "duplicate_evidence")
        self.assertEqual(gateway.submission["outcome"], "manual")
        with patch("worker.recognize", side_effect=RetryTask("ocr_unavailable")):
            process((gateway := FakeGateway(b"one")), self.task)
        self.assertEqual(gateway.submission["outcome"], "retry")

    def test_stale_lease(self):
        gateway = FakeGateway(b"one")
        gateway.stale = True
        process(gateway, self.task)
        self.assertIsNone(gateway.submission)

    def test_invalid_image(self):
        with self.assertRaisesRegex(ManualReview, "invalid_image"):
            recognize(b"invalid image")


if __name__ == "__main__":
    unittest.main()
