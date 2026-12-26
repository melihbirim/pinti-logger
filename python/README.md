# PintiLogger for Python (prototype, not published)

Uses the Rust port in `../rust`, which writes the same output as the JavaScript encoder.

```python
import logging
from pinti_logger import Recorder, decode, encode

log = logging.getLogger("app")
log.setLevel(logging.DEBUG)
log.addHandler(Recorder(lambda text: print(text), trigger=logging.WARNING))
```

Debug lines stay in memory. A warning or error hands them over at once as one packed text. Lines logged after it go into the next one. In AWS Lambda, where the process is reused, call `clear()` on the recorder at the start of each call.

Build and test, from this folder:

```sh
uv venv && uv pip install . && uv run --no-project python -m unittest discover -s tests
```

Compare Rust with JavaScript, from `../rust`:

```sh
cargo build --release --example batch && node compare.mjs [folder with logs] [seed]
```
