import logging
import threading
import unittest

from pinti_logger import Recorder, decode, encode


def setup(**options):
    dumps = []
    recorder = Recorder(lambda text: dumps.append(decode(text).splitlines()), **options)
    log = logging.Logger("test", logging.DEBUG)
    log.addHandler(recorder)
    return dumps, recorder, log


class Encoder(unittest.TestCase):
    def test_round_trip(self):
        for line in ["order {} accepted", "çok {} 😀", "~ {} =1 !x", "a {}\r", ""]:
            text = "\n".join(line.format(i) for i in range(100))
            self.assertEqual(decode(encode(text)), text)

    def test_shrinks(self):
        text = "\n".join(f"INFO order {i} accepted for customer c{i}" for i in range(500))
        self.assertLess(len(encode(text)), len(text) / 2)

    def test_broken_input_raises(self):
        header = encode("INFO order 1 accepted\n" * 100).split("\n")[0]
        for bad in ["#pintilogger/9 x", f"{header}\n7 a", f"{header}\n=1", f"{header}\n=1 x1 a ~\n1", f"{header}\n=1 x1 a ~0\n1 b",
                    f"{header}\n=1 x1 a ~99999999999999999999999\n1 b", f"{header}\n=1 x1 a\n1 b"]:
            with self.assertRaises(ValueError):
                decode(bad)
        with self.assertRaises(UnicodeEncodeError):
            encode("\ud800")
        with self.assertRaises(TypeError):
            encode(b"bytes")


class RecorderTest(unittest.TestCase):
    def test_hands_over_the_lines_before_an_error(self):
        dumps, _, log = setup(lines=50)
        for i in range(80):
            log.debug("step %d", i)
        self.assertEqual(dumps, [])
        log.error("boom")
        self.assertEqual(dumps, [[f"step {i}" for i in range(31, 80)] + ["boom"]])
        log.error("again")
        self.assertEqual(dumps[1], ["again"])

    def test_trigger_and_clear(self):
        dumps, recorder, log = setup(trigger=logging.WARNING)
        log.debug("earlier call")
        recorder.clear()
        log.debug("a")
        log.warning("b")
        self.assertEqual(dumps, [["a", "b"]])

    def test_keeps_the_traceback(self):
        dumps, _, log = setup()
        try:
            1 / 0
        except ZeroDivisionError:
            log.exception("failed")
        self.assertIn("ZeroDivisionError: division by zero", dumps[0])

    def test_logging_or_failing_on_error_does_not_loop_or_break_the_app(self):
        calls = []

        def on_error(text):
            calls.append(text)
            log.error("nested")
            raise RuntimeError("delivery failed")

        recorder = Recorder(on_error)
        recorder.handleError = lambda record: calls.append("handled")
        log = logging.Logger("test", logging.DEBUG)
        log.addHandler(recorder)
        log.error("boom")
        self.assertEqual(calls, ["boom\n", "handled"])

    def test_threads(self):
        dumps, recorder, log = setup(lines=100_000)
        threads = [threading.Thread(target=lambda: [log.error("x") if i % 100 == 99 else log.debug("x") for i in range(1000)]) for _ in range(8)]
        for t in threads:
            t.start()
        for t in threads:
            t.join()
        # Lines logged after the very last error stay in the buffer.
        self.assertEqual(len(dumps), 80)
        self.assertEqual(sum(map(len, dumps)) + len(recorder._lines), 8000)

    def test_checks_options(self):
        self.assertRaises(TypeError, Recorder, None)
        self.assertRaises(ValueError, Recorder, print, lines=0)


if __name__ == "__main__":
    unittest.main()
