import logging

import httpx

from app.nowcast.service import _poll_failed


def _fail(exc: Exception) -> None:
    try:
        raise exc
    except Exception as caught:
        _poll_failed("radar", caught)


def test_a_network_fault_is_one_line_and_a_bug_keeps_its_traceback(caplog):
    with caplog.at_level(logging.WARNING, logger="app.nowcast.service"):
        _fail(httpx.ReadTimeout("The read operation timed out"))
        _fail(ValueError("bad frame"))
    net, bug = caplog.records
    assert net.levelno == logging.WARNING
    assert net.exc_info is None
    assert "radar poll failed: ReadTimeout" in net.getMessage()
    assert bug.levelno == logging.ERROR
    assert bug.exc_info is not None
