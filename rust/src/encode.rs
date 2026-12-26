use crate::{HEADER, MAGIC};
use std::{cell::Cell, collections::HashMap, rc::Rc};

// JavaScript measures and cuts text in UTF-16 units. Doing the same here keeps the output identical.
type Text = [u16];
const TILDE: u16 = b'~' as u16;
const COLON: u16 = b':' as u16;
const SPACE: u16 = b' ' as u16;
const NEWLINE: u16 = b'\n' as u16;
const UNDERSCORE: u16 = b'_' as u16;

fn is_digit(c: u16) -> bool {
    matches!(c, 48..=57)
}
fn is_letter(c: u16) -> bool {
    matches!(c, 65..=90 | 97..=122)
}
fn is_word(c: u16) -> bool {
    is_digit(c) || is_letter(c)
}

/// Characters between fields: JavaScript's `\s` and `|=,;:()[]{}"'`.
fn is_separator(c: u16) -> bool {
    const ASCII: [bool; 128] = {
        let mut table = [false; 128];
        let separators = b"\t\n\x0B\x0C\r |=,;:()[]{}\"'";
        let mut i = 0;
        while i < separators.len() {
            table[separators[i] as usize] = true;
            i += 1;
        }
        table
    };
    if let Some(&separator) = ASCII.get(c as usize) {
        return separator;
    }
    matches!(c, 0xA0 | 0x1680 | 0x2000..=0x200A | 0x2028 | 0x2029 | 0x202F | 0x205F | 0x3000 | 0xFEFF)
}

/// Estimates tokens: one per three digits, one per six letters, one for any other character.
fn cost(text: &Text) -> usize {
    let run = |from: usize, test: fn(u16) -> bool| text[from..].iter().take_while(|&&c| test(c)).count();
    let (mut n, mut i) = (0, 0);
    while i < text.len() {
        let start = i;
        let c = text[i];
        i += 1;
        if is_digit(c) {
            i += run(i, is_digit);
            n += (i - start).div_ceil(3);
        } else if is_letter(c) || (c == SPACE && text.get(i).is_some_and(|&c| is_letter(c))) {
            i += run(i, is_letter);
            n += (i - start).div_ceil(6);
        } else {
            if c == SPACE {
                i += run(i, |c| c == SPACE);
            }
            n += 1;
        }
    }
    n
}

struct Field<'a> {
    start: usize,
    text: &'a Text,
    id: usize,   // equal texts have equal ids, so most comparisons need no text
    cost: usize, // with a space in front
}

struct Row<'a> {
    index: usize,
    raw: &'a Text,
    fields: Vec<Field<'a>>,
    cost: usize,
}
impl<'a> Row<'a> {
    fn field(&self, i: usize) -> &'a Text {
        self.fields[i].text
    }
    fn id(&self, i: usize) -> usize {
        self.fields[i].id
    }
}
type Rows<'r, 'a> = [&'r Row<'a>];

/// The part of a field that goes in a slot: without `left` units at the start and `right` at the end.
#[derive(Clone, Copy)]
struct Part {
    field: usize,
    left: usize,
    right: usize,
}

#[derive(Clone)]
struct Group<'r, 'a> {
    rows: Vec<&'r Row<'a>>,
    template: Vec<u16>,
    slots: Vec<Vec<Part>>,
    id: Rc<Cell<usize>>, // shared by the runs of one template
}

struct Plan<'r, 'a> {
    score: usize,
    groups: Vec<Group<'r, 'a>>,
}

fn write_value(row: &Row, parts: &[Part], out: &mut Vec<u16>) {
    for (n, part) in parts.iter().enumerate() {
        if n > 0 {
            out.push(COLON);
        }
        let field = row.field(part.field);
        out.extend_from_slice(&field[part.left..field.len() - part.right]);
    }
}

/// How much of the start and end of a field all rows share. Each slot keeps at least one
/// character. Never embeds a literal marker or splits a surrogate pair.
fn bounds(rows: &Rows, k: usize) -> (usize, usize) {
    let first = rows[0].field(k);
    let len = first.len();
    if first.contains(&TILDE) {
        return (0, 0);
    }
    let mut min = len;
    let (mut left, mut right) = (len - 1, len - 1);
    for row in rows {
        let s = row.field(k);
        min = min.min(s.len());
        left = left.min(min - 1);
        left = s[..left].iter().zip(first).take_while(|(a, b)| a == b).count();
        right = right.min(min - 1);
        right = s.iter().rev().zip(first.iter().rev()).take(right).take_while(|(a, b)| a == b).count();
    }
    if left > 0 && matches!(first[left - 1], 0xD800..=0xDBFF) {
        left -= 1;
    }
    right = right.min(min - left - 1);
    if right > 0 && matches!(first[len - right], 0xDC00..=0xDFFF) {
        right -= 1;
    }
    // A digit right after "~" would read as a repeated value.
    if right > 0 && is_digit(first[len - right]) {
        right = 0;
    }
    // Do not cut through a word or number unless a good part of it stays visible.
    let head = first[..left].iter().rev().take_while(|&&c| is_word(c)).count();
    if head < 6 && rows.iter().any(|r| is_word(r.field(k)[left])) {
        left -= head;
    }
    let tail = first[len - right..].iter().take_while(|&&c| is_word(c)).count();
    if right > 0 && tail < 6 && rows.iter().any(|r| { let s = r.field(k); is_word(s[s.len() - right - 1]) }) {
        right -= tail;
    }
    // Keep the final numeric component of structured identifiers intact.
    if left > 0 {
        let digits = first.iter().rev().take_while(|&&c| is_digit(c)).count();
        if digits > 0 && digits < len && first[len - digits - 1] == UNDERSCORE {
            left = left.min(len - digits);
        }
    }
    (left, right)
}

struct Column {
    part: Part,
    source: Option<usize>, // an earlier column with the same values
    repeated: bool,
    position: usize,
}

/// One template for all rows.
fn plan<'r, 'a>(rows: &Rows<'r, 'a>) -> Plan<'r, 'a> {
    let first = rows[0];
    let last = rows[rows.len() - 1];
    let mut twins: HashMap<(usize, usize), usize> = HashMap::new();
    let mut columns: Vec<Option<Column>> = Vec::with_capacity(first.fields.len());
    for i in 0..first.fields.len() {
        let value = first.field(i);
        if !value.contains(&TILDE) && rows.iter().all(|r| r.id(i) == first.id(i)) {
            columns.push(None);
            continue;
        }
        let key = (first.id(i), last.id(i));
        if let Some(&source) = twins.get(&key) {
            if rows.iter().all(|r| r.id(i) == r.id(source)) {
                if let Some(column) = &mut columns[source] {
                    column.repeated = true;
                    let part = column.part;
                    columns.push(Some(Column { part, source: Some(source), repeated: false, position: 0 }));
                    continue;
                }
            }
        }
        let (left, right) = bounds(rows, i);
        columns.push(Some(Column { part: Part { field: i, left, right }, source: None, repeated: false, position: 0 }));
        twins.insert(key, i);
    }

    let mut slots: Vec<Vec<Part>> = Vec::new();
    let mut template: Vec<u16> = Vec::with_capacity(first.raw.len());
    let mut end = 0;
    for i in 0..columns.len() {
        let Field { start, text: value, .. } = first.fields[i];
        let gap = &first.raw[end..start];
        end = start + value.len();
        let Some(column) = &columns[i] else {
            template.extend_from_slice(gap);
            template.extend_from_slice(value);
            continue;
        };
        let Part { left, right, .. } = column.part;
        let suffix = &value[value.len() - right..];
        // Join neighbours such as the parts of a clock: "10:20:30" is one value.
        let joins = column.source.is_none() && !column.repeated && left == 0 && gap == [COLON]
            && i > 0 && columns[i - 1].as_ref().is_some_and(|p| p.source.is_none() && !p.repeated && p.part.right == 0);
        if joins {
            if let Some(slot) = slots.last_mut() {
                slot.push(column.part);
            }
            template.extend_from_slice(suffix);
            continue;
        }
        template.extend_from_slice(gap);
        template.extend_from_slice(&value[..left]);
        template.push(TILDE);
        if let Some(source) = column.source {
            let position = columns[source].as_ref().map_or(0, |c| c.position);
            template.extend(position.to_string().encode_utf16());
        } else {
            slots.push(vec![column.part]);
            if let Some(column) = &mut columns[i] {
                column.position = slots.len();
            }
        }
        template.extend_from_slice(suffix);
    }
    template.extend_from_slice(&first.raw[end..]);

    let mut score = cost(&template) + 6 + rows.len() * 2;
    let mut cell = Vec::new();
    for parts in &slots {
        if let [Part { field, left: 0, right: 0 }] = parts[..] {
            score += rows.iter().map(|r| r.fields[field].cost).sum::<usize>();
            continue;
        }
        for row in rows {
            cell.clear();
            cell.push(SPACE);
            write_value(row, parts, &mut cell);
            score += cost(&cell);
        }
    }
    Plan { score, groups: vec![Group { rows: rows.to_vec(), template, slots, id: Rc::default() }] }
}

/// Also tries one definition per run of lines in which rarely changing values, such as a date, stay the same.
fn plan_runs<'r, 'a>(rows: &Rows<'r, 'a>) -> Plan<'r, 'a> {
    let whole = plan(rows);
    let definition = 2 * rows[0].raw.len();
    let steady: Vec<usize> = (0..rows[0].fields.len()).filter(|&i| {
        let changes = rows.windows(2).filter(|w| w[0].id(i) != w[1].id(i)).count();
        changes > 0 && changes * definition < rows.iter().map(|r| r.field(i).len() + 1).sum()
    }).collect();
    if steady.is_empty() {
        return whole;
    }
    let family: Rc<Cell<usize>> = Rc::default();
    let mut score = 0;
    let mut groups = Vec::new();
    for run in rows.chunk_by(|a, b| steady.iter().all(|&i| a.id(i) == b.id(i))) {
        let planned = plan(run);
        let raw = raw_cost(run);
        score += planned.score.min(raw);
        if planned.score < raw {
            groups.extend(planned.groups.into_iter().map(|g| Group { id: family.clone(), ..g }));
        }
    }
    if score < whole.score { Plan { score, groups } } else { whole }
}

fn raw_cost(rows: &Rows) -> usize {
    rows.iter().map(|r| r.cost).sum()
}

/// Numbers the distinct values of a column in order of appearance, without a hash map per column.
struct Seen {
    round: usize,
    numbers: Vec<(usize, usize)>, // round and number of each field id
}
impl Seen {
    fn next(&mut self) {
        self.round += 1;
    }
    fn number(&mut self, id: usize, new: usize) -> usize {
        let entry = &mut self.numbers[id];
        if entry.0 != self.round {
            *entry = (self.round, new);
        }
        entry.1
    }
}

/// Compares one broad template with narrower ones. Splits on recurring values, such as levels
/// and services, only when the extra definitions pay off.
fn discover<'r, 'a>(rows: &Rows<'r, 'a>, depth: usize, seen: &mut Seen) -> Plan<'r, 'a> {
    let raw = Plan { score: raw_cost(rows), groups: Vec::new() };
    if rows.len() < 2 {
        return raw;
    }
    let mut best = plan_runs(rows);
    if raw.score <= best.score {
        best = raw;
    }
    if depth >= 6 || rows.len() < 4 {
        return best;
    }
    let mut gain = 0;
    let mut split: Option<(usize, Vec<Option<usize>>, usize)> = None; // field, part of each value, parts
    let mut values: Vec<(usize, usize)> = Vec::new(); // cost and rows of each value
    for i in 0..rows[0].fields.len() {
        seen.next();
        values.clear();
        for row in rows {
            let Field { id, cost, .. } = row.fields[i];
            let number = seen.number(id, values.len());
            if number == values.len() {
                values.push((cost, 0));
            }
            values[number].1 += 1;
        }
        if values.len() < 2 {
            continue;
        }
        // Values that repeat enough to pay for a definition get their own part, the rest stay together.
        let saved = |&(cost, count): &(usize, usize)| ((count - 1) * cost).saturating_sub(5);
        let saving = values.iter().map(saved).sum();
        if saving > gain {
            gain = saving;
            let mut parts = 0;
            let map = values.iter().map(|v| (saved(v) > 0).then(|| { parts += 1; parts - 1 })).collect();
            split = Some((i, map, parts));
        }
    }
    if let Some((field, map, own)) = split {
        seen.next();
        let mut count = 0;
        let mut parts: Vec<Vec<&Row>> = vec![Vec::new(); own + 1]; // the last one holds the rest
        for &row in rows {
            let number = seen.number(row.id(field), count);
            count = count.max(number + 1);
            parts[map[number].unwrap_or(own)].push(row);
        }
        let mut score = 0;
        let mut groups = Vec::new();
        for part in parts.iter().filter(|p| !p.is_empty()) {
            let child = discover(part, depth + 1, seen);
            score += child.score;
            groups.extend(child.groups);
        }
        if score < best.score {
            return Plan { score, groups };
        }
    }
    best
}

/// Packs log text. Returns it unchanged if packing would not make it smaller.
pub fn encode(text: &str) -> String {
    let units: Vec<u16> = text.encode_utf16().collect();
    // Slots never split a surrogate pair, so the result is always valid.
    encode_utf16(&units).map_or_else(|| text.to_owned(), |packed| String::from_utf16_lossy(&packed))
}

/// Same for text in UTF-16, as JavaScript, Java and .NET keep it. None means unchanged.
pub fn encode_utf16(units: &[u16]) -> Option<Vec<u16>> {
    let mut shapes: HashMap<Vec<u16>, usize> = HashMap::new();
    let mut by_shape: Vec<Vec<usize>> = Vec::new();
    let mut raw_score = 0;
    let mut ids: HashMap<&Text, (usize, usize)> = HashMap::new(); // id and cost of each different field
    let mut cell = vec![SPACE];
    let mut shape = Vec::new();
    let mut rows: Vec<Row> = Vec::new();
    for (index, raw) in units.split(|&c| c == NEWLINE).enumerate() {
        shape.clear();
        let mut fields = Vec::new();
        let mut i = 0;
        while i < raw.len() {
            if is_separator(raw[i]) {
                shape.push(raw[i]);
                i += 1;
                continue;
            }
            let len = raw[i..].iter().take_while(|&&c| !is_separator(c)).count();
            let text = &raw[i..i + len];
            let next = ids.len();
            let &mut (id, cost) = ids.entry(text).or_insert_with(|| {
                cell.truncate(1);
                cell.extend_from_slice(text);
                (next, cost(&cell))
            });
            fields.push(Field { start: i, text, id, cost });
            shape.push(TILDE);
            i += len;
        }
        let line_cost = cost(raw) + 1;
        raw_score += line_cost;
        rows.push(Row { index, raw, fields, cost: line_cost + 1 });
        if let Some(&n) = shapes.get(&shape) {
            by_shape[n].push(index);
        } else {
            shapes.insert(shape.clone(), by_shape.len());
            by_shape.push(vec![index]);
        }
    }

    let header: Vec<u16> = HEADER.encode_utf16().collect();
    let mut score = cost(&header) + 1;
    let mut groups: Vec<Group> = Vec::new();
    let mut seen = Seen { round: 0, numbers: vec![(0, 0); ids.len()] };
    for members in &by_shape {
        let members: Vec<&Row> = members.iter().map(|&i| &rows[i]).collect();
        let result = discover(&members, 0, &mut seen);
        score += result.score;
        groups.extend(result.groups);
    }
    let mut group_of: Vec<Option<usize>> = vec![None; rows.len()];
    for (g, group) in groups.iter().enumerate() {
        for row in &group.rows {
            group_of[row.index] = Some(g);
        }
    }

    let push = |out: &mut Vec<u16>, s: &str| out.extend(s.encode_utf16());
    let mut out = header;
    out.reserve(units.len() / 2);
    let mut defined = vec![false; groups.len()];
    let mut next_id = 1;
    for row in &rows {
        out.push(NEWLINE);
        let Some(g) = group_of[row.index] else {
            if !row.raw.is_empty() { // a lone "!" at the end looks like a cut-off log
                out.push(b'!' as u16);
                out.extend_from_slice(row.raw);
            }
            continue;
        };
        let group = &groups[g];
        if !defined[g] {
            defined[g] = true;
            if group.id.get() == 0 {
                group.id.set(next_id);
                next_id += 1;
            }
            push(&mut out, &format!("={} x{} ", group.id.get(), group.rows.len()));
            out.extend_from_slice(&group.template);
            out.push(NEWLINE);
        }
        push(&mut out, &group.id.get().to_string());
        for parts in &group.slots {
            out.push(SPACE);
            write_value(row, parts, &mut out);
        }
    }
    let looks_packed = units.iter().copied().take(MAGIC.len()).eq(MAGIC.encode_utf16());
    (looks_packed || (out.len() < units.len() && score < raw_score)).then_some(out)
}
