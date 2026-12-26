use crate::{HEADER, HEADER_2, MAGIC};
use std::{collections::HashMap, fmt};

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum DecodeError {
    UnknownFormat,
    BadTemplate,
    UnknownTemplate(String),
    MissingValue(String),
    ExtraValues(String),
}

impl fmt::Display for DecodeError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            Self::UnknownFormat => f.write_str("unknown pintilogger format: it may come from a newer pinti-logger, so try updating"),
            Self::BadTemplate => f.write_str("broken template definition"),
            Self::UnknownTemplate(id) => write!(f, "unknown template {id}"),
            Self::MissingValue(id) => write!(f, "missing value for template {id}"),
            Self::ExtraValues(id) => write!(f, "extra values for template {id}"),
        }
    }
}

impl std::error::Error for DecodeError {}

/// Restores the text that was given to [`encode`](crate::encode). Text without a header comes back unchanged.
pub fn decode(encoded: &str) -> Result<String, DecodeError> {
    if !encoded.starts_with(MAGIC) {
        return Ok(encoded.to_owned());
    }
    let (header, body) = match encoded.split_once('\n') {
        Some((header, body)) => (header, Some(body)),
        None => (encoded, None),
    };
    if header != HEADER && header != HEADER_2 {
        return Err(DecodeError::UnknownFormat);
    }
    let v3 = header == HEADER;
    let mut out = String::with_capacity(encoded.len() * 2);
    let Some(body) = body else { return Ok(out) };
    let mut templates: HashMap<&str, &str> = HashMap::new();
    let mut values: Vec<&str> = Vec::new();
    let mut first = true;
    for row in body.split('\n') {
        if let Some(definition) = row.strip_prefix('=') {
            let (id, text) = definition.split_once(' ').ok_or(DecodeError::BadTemplate)?;
            let text = if v3 { text.split_once(' ').map_or(text, |(_, t)| t) } else { text };
            templates.insert(id, text);
            continue;
        }
        if !first {
            out.push('\n');
        }
        first = false;
        if row.is_empty() {
            continue;
        }
        if let Some(literal) = row.strip_prefix('!') {
            out.push_str(literal);
            continue;
        }
        let mut cells = row.split(' ');
        let id = cells.next().unwrap_or_default();
        values.clear();
        values.extend(cells);
        let template = *templates.get(id).ok_or_else(|| DecodeError::UnknownTemplate(id.to_owned()))?;
        let missing = || DecodeError::MissingValue(id.to_owned());
        let mut used = 0;
        let mut parts = template.split('~');
        out.push_str(parts.next().unwrap_or_default());
        for part in parts {
            // Format 3 reserves digits after a marker for repeated cells. In format 2 they are literal.
            let digits = if v3 { part.bytes().take_while(u8::is_ascii_digit).count() } else { 0 };
            let index = if digits > 0 {
                part[..digits].parse::<usize>().ok().and_then(|n| n.checked_sub(1)).ok_or_else(missing)?
            } else {
                used += 1;
                used - 1
            };
            out.push_str(values.get(index).ok_or_else(missing)?);
            out.push_str(&part[digits..]);
        }
        if used != values.len() {
            return Err(DecodeError::ExtraValues(id.to_owned()));
        }
    }
    Ok(out)
}
