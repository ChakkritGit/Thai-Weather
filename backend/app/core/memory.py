"""Return freed heap to the operating system after the big jobs (a forecast run, a verification round)."""

from __future__ import annotations

import ctypes


def release() -> None:
    """Hand glibc's free heap pages back; without this the process keeps the job's peak for good."""
    try:
        ctypes.CDLL(None).malloc_trim(0)
    except (AttributeError, OSError):
        pass  # not glibc (macOS in development): nothing to hand back
