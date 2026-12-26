//! What `src/encode.js` calls. Rebuild with `npm run build`. Text crosses as UTF-16, so even broken surrogates survive.
use std::cell::RefCell;

thread_local!(static BUFFER: RefCell<Vec<u16>> = const { RefCell::new(Vec::new()) });

/// Makes room for the text and returns where to write it.
#[no_mangle]
extern "C" fn input(units: usize) -> *mut u16 {
    BUFFER.with_borrow_mut(|b| {
        *b = vec![0; units];
        b.as_mut_ptr()
    })
}

/// Packs the written text. Returns the length of the result, or 0 if it stays unchanged.
#[no_mangle]
extern "C" fn encode() -> usize {
    BUFFER.with_borrow_mut(|b| {
        *b = crate::encode_utf16(b).unwrap_or_default();
        b.len()
    })
}

/// Where the result is.
#[no_mangle]
extern "C" fn output() -> *const u16 {
    BUFFER.with_borrow(|b| b.as_ptr())
}
