"""Local wake word listener ("Hey Tara") for Tara Phase 5.

Policy (Spec §8):
- Requires a trained ONNX model file (default: D:\\TaraData\\models\\hey_tara.onnx).
- Uses openwakeword + onnxruntime + PyAudioWPatch/pyaudio on a background thread.
- NEVER simulates or fakes wake word detections. If the package, microphone library,
  or trained model is missing, reports exact status and setup instructions honestly.
"""

from __future__ import annotations

import logging
import threading
import time
from pathlib import Path
from typing import Any, Callable

from db import resolve_data_dir

DEFAULT_MODEL_FILENAME = "hey_tara.onnx"
DEFAULT_THRESHOLD = 0.5
COOLDOWN_SECONDS = 3.0


def get_wake_model_path() -> Path:
    models_dir = resolve_data_dir() / "models"
    models_dir.mkdir(parents=True, exist_ok=True)
    return models_dir / DEFAULT_MODEL_FILENAME


class WakeWordManager:
    def __init__(self, on_detected: Callable[[float, str], None], logger: logging.Logger) -> None:
        self._on_detected = on_detected
        self._logger = logger
        self._thread: threading.Thread | None = None
        self._stop_event = threading.Event()
        self._running = False
        self._last_error: str | None = None
        self._lock = threading.Lock()

    def _check_prereqs(self) -> tuple[bool, str | None, Path, dict[str, bool]]:
        model_path = get_wake_model_path()
        has_model = model_path.exists()

        try:
            import openwakeword  # noqa: F401
            has_oww = True
        except ImportError:
            has_oww = False

        has_pyaudio = False
        try:
            import pyaudiowpatch  # noqa: F401
            has_pyaudio = True
        except ImportError:
            try:
                import pyaudio  # noqa: F401
                has_pyaudio = True
            except ImportError:
                has_pyaudio = False

        flags = {
            "hasOpenWakeWord": has_oww,
            "hasAudioInput": has_pyaudio,
            "hasModelFile": has_model,
        }

        if not has_oww:
            return False, "Package openwakeword==0.6.0 is not installed.", model_path, flags
        if not has_pyaudio:
            return False, "Install PyAudioWPatch (or pyaudio) for microphone wake-word capture.", model_path, flags
        if not has_model:
            return (
                False,
                f"Trained model not found at {model_path}. Train 'hey_tara.onnx' in Colab and place it there (push-to-talk works right now).",
                model_path,
                flags,
            )
        return True, None, model_path, flags

    def status(self) -> dict[str, Any]:
        ready, reason, model_path, flags = self._check_prereqs()
        with self._lock:
            running = self._running
            last_error = self._last_error
        return {
            "ok": True,
            "available": ready,
            "running": running,
            "modelPath": str(model_path),
            "threshold": DEFAULT_THRESHOLD,
            "reason": reason or last_error,
            **flags,
            "trainingSteps": [
                "Open a current openWakeWord Colab notebook on a free T4 GPU runtime.",
                "Set target wake phrase to 'hey_tara' (use Piper TTS synthetic variations + AudioSet/RIR noise).",
                "Run dataset generation and model training (~45-90 minutes total).",
                f"Download the exported ONNX file and save it as {model_path}.",
                "Install optional deps: pip install openwakeword==0.6.0 onnxruntime PyAudioWPatch",
                "Restart Tara and toggle 'Hey Tara wake word' on in Settings.",
            ],
        }

    def start(self) -> dict[str, Any]:
        with self._lock:
            if self._running:
                return self.status()

        ready, reason, model_path, _flags = self._check_prereqs()
        if not ready:
            with self._lock:
                self._last_error = reason
            return {
                "ok": False,
                "error": reason or "Wake word prerequisites are missing.",
                "modelPath": str(model_path),
            }

        self._stop_event.clear()
        self._last_error = None
        t = threading.Thread(
            target=self._run_loop,
            args=(model_path,),
            daemon=True,
            name="tara-wake-word",
        )
        self._thread = t
        with self._lock:
            self._running = True
        t.start()
        self._logger.info("Wake word listener started (%s)", model_path)
        return self.status()

    def stop(self) -> dict[str, Any]:
        self._stop_event.set()
        with self._lock:
            t = self._thread
            self._running = False
            self._thread = None
        if t and t.is_alive():
            t.join(timeout=2.0)
        self._logger.info("Wake word listener stopped.")
        return self.status()

    def _run_loop(self, model_path: Path) -> None:
        stream = None
        pa = None
        try:
            import numpy as np
            from openwakeword.model import Model

            try:
                import pyaudiowpatch as pyaudio_mod
            except ImportError:
                import pyaudio as pyaudio_mod

            oww_model = Model(wakeword_models=[str(model_path)], inference_framework="onnx")
            pa = pyaudio_mod.PyAudio()
            stream = pa.open(
                format=pyaudio_mod.paInt16,
                channels=1,
                rate=16000,
                input=True,
                frames_per_buffer=1280,
            )

            last_trigger = 0.0
            while not self._stop_event.is_set():
                raw = stream.read(1280, exception_on_overflow=False)
                audio = np.frombuffer(raw, dtype=np.int16)
                scores = oww_model.predict(audio)
                now = time.monotonic()
                for name, score in scores.items():
                    if float(score) >= DEFAULT_THRESHOLD and (now - last_trigger) >= COOLDOWN_SECONDS:
                        last_trigger = now
                        self._logger.info("Wake word detected: %s (score=%.3f)", name, float(score))
                        self._on_detected(float(score), str(name))
                        break
        except Exception as exc:
            self._logger.error("Wake word loop error: %s", exc)
            with self._lock:
                self._last_error = f"Wake word listener stopped: {exc}"
        finally:
            if stream is not None:
                try:
                    stream.stop_stream()
                    stream.close()
                except Exception:
                    pass
            if pa is not None:
                try:
                    pa.terminate()
                except Exception:
                    pass
            with self._lock:
                self._running = False
