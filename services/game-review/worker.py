"""Private worker for the game-review gateway. Images never leave this process host."""
import csv
import hashlib
import http.client
import io
import json
import logging
import os
import re
import subprocess
import time
import urllib.error
import urllib.request
import warnings
from datetime import date
from urllib.parse import urlsplit

from PIL import Image, UnidentifiedImageError

from rules import ManualReview, RULE_VERSION, lines_from_tsv, review

MAX_IMAGE_BYTES = 5 * 1024 * 1024
POLL_SECONDS = 12
LOG = logging.getLogger("game-review")
logging.basicConfig(level=logging.INFO, format="%(asctime)s %(message)s")
Image.MAX_IMAGE_PIXELS = 16_000_000
warnings.simplefilter("error", Image.DecompressionBombWarning)
SIGNED_PATH = re.compile(r"/storage/v1/object/sign/game-evidence/[a-f0-9-]+/[a-f0-9-]+\.(?:jpg|png|webp)")


class GatewayError(Exception):
    pass


class LeaseUnavailable(GatewayError):
    pass


class RetryTask(Exception):
    pass


class NoRedirects(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, *args, **kwargs):
        return None


class Gateway:
    def __init__(self, url, secret, publishable_key=""):
        parsed = urlsplit(url)
        loopback = parsed.hostname in {"localhost", "127.0.0.1", "::1"}
        if parsed.username or parsed.password or (
            parsed.scheme != "https" and not (parsed.scheme == "http" and loopback)
        ):
            raise SystemExit("GAME_REVIEW_WORKER_URL must point to HTTPS or a local HTTP gateway")
        if parsed.path != "/functions/v1/game-review-worker" or parsed.query or parsed.fragment:
            raise SystemExit("GAME_REVIEW_WORKER_URL must include /functions/v1/game-review-worker")
        if len(secret) < 32:
            raise SystemExit("GAME_REVIEW_WORKER_SECRET is missing or too short")
        self.url = url
        self.origin = parsed.scheme + "://" + parsed.netloc
        self.secret = secret
        self.publishable_key = publishable_key
        # Loopback requests must stay local even when the host has a system HTTP proxy.
        proxy_handlers = [urllib.request.ProxyHandler({})] if loopback else []
        self.opener = urllib.request.build_opener(NoRedirects(), *proxy_handlers)

    def send(self, action, **data):
        payload = json.dumps({"action": action, **data}).encode()
        headers = {
            "Content-Type": "application/json",
            "X-Game-Review-Key": self.secret,
        }
        if self.publishable_key:
            headers["apikey"] = self.publishable_key
        request = urllib.request.Request(self.url, payload, headers)
        try:
            with self.opener.open(request, timeout=10) as response:
                return json.loads(response.read(32768))
        except urllib.error.HTTPError as error:
            if error.code == 409 and action == "evidence":
                raise LeaseUnavailable from None
            raise GatewayError from None
        except (OSError, ValueError, http.client.HTTPException):
            raise GatewayError from None

    def image(self, path):
        parsed = urlsplit(path)
        if parsed.netloc or parsed.scheme or parsed.fragment or not SIGNED_PATH.fullmatch(parsed.path) or not parsed.query.startswith("token="):
            raise RetryTask("storage_unavailable")
        try:
            with self.opener.open(self.origin + path, timeout=8) as response:
                # A short lease bounds authorization. A total read deadline also bounds slow transfers.
                end = time.monotonic() + 10
                result = bytearray()
                while len(result) <= MAX_IMAGE_BYTES:
                    if time.monotonic() > end:
                        raise RetryTask("storage_unavailable")
                    chunk = response.read1(min(64 * 1024, MAX_IMAGE_BYTES - len(result) + 1))
                    if not chunk:
                        return bytes(result)
                    result.extend(chunk)
                raise ManualReview("invalid_image")
        except (OSError, http.client.HTTPException):
            raise RetryTask("storage_unavailable") from None


def recognize(data):
    try:
        with Image.open(io.BytesIO(data)) as image:
            if image.format not in {"PNG", "JPEG", "WEBP"} or image.width * image.height > Image.MAX_IMAGE_PIXELS:
                raise ManualReview("invalid_image")
            if image.n_frames != 1:
                raise ManualReview("invalid_image")
            clean = io.BytesIO()
            image.convert("L").save(clean, "PNG")
    except (UnidentifiedImageError, OSError, ValueError, SyntaxError, EOFError,
            Image.DecompressionBombError, Image.DecompressionBombWarning):
        raise ManualReview("invalid_image") from None

    # OCR receives images through pipes and runs with no gateway secret in its environment.
    env = {key: value for key, value in os.environ.items()
           if key in {"PATH", "SystemRoot", "LANG", "LC_ALL", "TESSDATA_PREFIX", "LD_LIBRARY_PATH"}}
    env["OMP_THREAD_LIMIT"] = "2"
    try:
        result = subprocess.run(
            [os.environ.get("TESSERACT_COMMAND", "tesseract"), "stdin", "stdout",
             "-l", "chi_sim+eng", "--psm", "6", "-c", "tessedit_create_tsv=1"],
            input=clean.getvalue(), stdout=subprocess.PIPE, stderr=subprocess.DEVNULL,
            timeout=20, check=True, env=env,
        )
        return lines_from_tsv(result.stdout.decode("utf-8"))
    except (OSError, ValueError, KeyError, csv.Error, subprocess.SubprocessError):
        raise RetryTask("ocr_unavailable") from None


def process(gateway, task):
    lease = {"task_id": task["id"], "lease_token": task["lease_token"]}
    outcome, reason, minutes = "approve", None, None
    try:
        if task["rule_version"] != RULE_VERSION:
            raise ManualReview("unsupported_rules")
        try:
            urls = gateway.send("evidence", **lease)["urls"]
        except LeaseUnavailable:
            return
        except GatewayError:
            raise RetryTask("storage_unavailable") from None

        data = [gateway.image(url) for url in urls]
        if len({hashlib.sha256(image).digest() for image in data}) != len(data):
            raise ManualReview("duplicate_evidence")
        minutes = review([recognize(image) for image in data], date.fromisoformat(task["usage_day"]), task["minutes"])
    except ManualReview as error:
        outcome, reason = "manual", str(error)
    except RetryTask as error:
        outcome, reason = "retry", str(error)

    result = gateway.send("submit", **lease, outcome=outcome, reason=reason, recognized_minutes=minutes)["result"]
    LOG.info("task=%s status=%s reason=%s", task["id"], result["status"], result["reason"])


def main():
    gateway = Gateway(
        os.environ.get("GAME_REVIEW_WORKER_URL", ""),
        os.environ.get("GAME_REVIEW_WORKER_SECRET", ""),
        os.environ.get("SUPABASE_PUBLISHABLE_KEY", ""),
    )
    while True:
        try:
            task = gateway.send("claim")["task"]
            if task:
                process(gateway, task)
                continue
        except GatewayError:
            LOG.warning("gateway_unavailable")
        time.sleep(POLL_SECONDS)


if __name__ == "__main__":
    main()
