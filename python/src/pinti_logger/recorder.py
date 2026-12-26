import logging
from collections import deque

from ._core import encode


class Recorder(logging.Handler):
    """Keeps the last log lines in memory and passes them on, packed, when an error is logged.

    on_error is called with the packed text, in the thread that logged the error.
    """

    def __init__(self, on_error, lines=1000, trigger=logging.ERROR):
        if not callable(on_error):
            raise TypeError("Recorder needs an on_error function")
        if not isinstance(lines, int) or lines < 1:
            raise ValueError("lines must be a positive integer")
        super().__init__()
        self.on_error = on_error
        self.trigger = trigger
        self._lines = deque(maxlen=lines)
        self._delivering = False

    # logging holds this handler's lock around emit.
    def emit(self, record):
        try:
            self._lines.append(self.format(record))
            # An error logged by on_error itself is kept, but must not start a loop.
            if record.levelno < self.trigger or self._delivering:
                return
            text = encode("\n".join(self._lines) + "\n")
            self._lines.clear()
            self._delivering = True
            try:
                self.on_error(text)
            finally:
                self._delivering = False
        except Exception:
            self.handleError(record)  # never breaks the app

    def clear(self):
        """Forgets the kept lines, for example at the start of a Lambda call."""
        with self.lock:
            self._lines.clear()
