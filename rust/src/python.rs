use pyo3::{exceptions::PyValueError, prelude::*};

#[pymodule]
mod _core {
    use super::*;

    /// Packs log text. Returns it unchanged if packing would not make it smaller.
    #[pyfunction]
    fn encode(py: Python<'_>, text: &str) -> String {
        py.detach(|| crate::encode(text))
    }

    /// Restores the text that was given to encode. Raises ValueError for broken input.
    #[pyfunction]
    fn decode(py: Python<'_>, text: &str) -> PyResult<String> {
        py.detach(|| crate::decode(text)).map_err(|e| PyValueError::new_err(e.to_string()))
    }
}
