//! Local-only persisted undo journal (`undo_journal`, ADR-041).

use std::collections::HashSet;

use bibalak_core::error::{CoreError, CoreResult};
use bibalak_core::model::{Card, Note, Revlog};
use bibalak_core::ports::PersistedUndoRow;
use bibalak_core::undo::{
    NoteTagSnapshot, RemovedNotes, RowVersion, UndoPayload, UndoTable, MAX_UNDO_AGE_MS,
    MAX_UNDO_STEPS, MAX_UNDO_TOTAL_BYTES,
};
use rusqlite::{params, Connection, OptionalExtension};

use crate::schema::grave_kind;

const FIELD_SEP: char = '\u{1f}';

fn err(e: impl std::fmt::Display) -> CoreError {
    CoreError::Storage(e.to_string())
}

fn in_savepoint<T>(
    conn: &mut Connection,
    f: impl FnOnce(&mut Connection) -> CoreResult<T>,
) -> CoreResult<T> {
    conn.execute_batch("SAVEPOINT undo_apply_sp").map_err(err)?;
    match f(conn) {
        Ok(val) => {
            conn.execute_batch("RELEASE SAVEPOINT undo_apply_sp")
                .map_err(err)?;
            Ok(val)
        }
        Err(e) => {
            let _ = conn.execute_batch(
                "ROLLBACK TO SAVEPOINT undo_apply_sp; RELEASE SAVEPOINT undo_apply_sp;",
            );
            Err(e)
        }
    }
}

/// Prune rows older than 30 days, keep at most `MAX_UNDO_STEPS` (200) newest rows,
/// and trim oldest rows until combined `size_bytes <= MAX_UNDO_TOTAL_BYTES` (16 MiB).
pub fn prune_undo_journal_tx(conn: &Connection, now_ms: i64) -> CoreResult<()> {
    conn.execute(
        "DELETE FROM undo_journal WHERE (?1 - created_ms) > ?2",
        params![now_ms, MAX_UNDO_AGE_MS],
    )
    .map_err(err)?;

    conn.execute(
        "DELETE FROM undo_journal
         WHERE id NOT IN (SELECT id FROM undo_journal ORDER BY id DESC LIMIT ?1)",
        [MAX_UNDO_STEPS as i64],
    )
    .map_err(err)?;

    let rows: Vec<(i64, i64)> = {
        let mut stmt = conn
            .prepare("SELECT id, size_bytes FROM undo_journal ORDER BY id ASC")
            .map_err(err)?;
        let iter = stmt
            .query_map([], |r| Ok((r.get(0)?, r.get(1)?)))
            .map_err(err)?;
        iter.collect::<rusqlite::Result<_>>().map_err(err)?
    };
    let mut total: i64 = rows.iter().map(|(_, s)| *s).sum();
    if total > MAX_UNDO_TOTAL_BYTES {
        let mut drop_ids = Vec::new();
        for (id, sz) in rows {
            if total <= MAX_UNDO_TOTAL_BYTES {
                break;
            }
            drop_ids.push(id);
            total -= sz;
        }
        if !drop_ids.is_empty() {
            let json = serde_json::to_string(&drop_ids).map_err(err)?;
            conn.execute(
                "DELETE FROM undo_journal WHERE id IN (SELECT value FROM json_each(?1))",
                [json],
            )
            .map_err(err)?;
        }
    }
    Ok(())
}

/// Prune and return surviving `undo_journal` rows ordered oldest-first.
pub fn load_undo_journal(conn: &mut Connection, now_ms: i64) -> CoreResult<Vec<PersistedUndoRow>> {
    let tx = conn.savepoint().map_err(err)?;
    prune_undo_journal_tx(&tx, now_ms)?;
    let rows = {
        let mut stmt = tx
            .prepare(
                "SELECT id, created_ms, card_id, label_json, payload_json, size_bytes
                 FROM undo_journal
                 ORDER BY id ASC",
            )
            .map_err(err)?;
        let iter = stmt
            .query_map([], |r| {
                Ok(PersistedUndoRow {
                    id: r.get(0)?,
                    created_ms: r.get(1)?,
                    card_id: r.get(2)?,
                    label_json: r.get(3)?,
                    payload_json: r.get(4)?,
                    size_bytes: r.get(5)?,
                })
            })
            .map_err(err)?;
        iter.collect::<rusqlite::Result<Vec<_>>>().map_err(err)?
    };
    tx.commit().map_err(err)?;
    Ok(rows)
}

/// Insert one journal row and prune caps in one savepoint/transaction.
pub fn insert_undo_entry(
    conn: &mut Connection,
    created_ms: i64,
    card_id: Option<i64>,
    label_json: &str,
    payload_json: &str,
    size_bytes: i64,
    now_ms: i64,
) -> CoreResult<i64> {
    let tx = conn.savepoint().map_err(err)?;
    tx.execute(
        "INSERT INTO undo_journal (created_ms, card_id, label_json, payload_json, size_bytes)
         VALUES (?1, ?2, ?3, ?4, ?5)",
        params![created_ms, card_id, label_json, payload_json, size_bytes],
    )
    .map_err(err)?;
    let id = tx.last_insert_rowid();
    prune_undo_journal_tx(&tx, now_ms)?;
    tx.commit().map_err(err)?;
    Ok(id)
}

pub fn delete_undo_entry(conn: &Connection, id: i64) -> CoreResult<()> {
    conn.execute("DELETE FROM undo_journal WHERE id = ?1", [id])
        .map_err(err)?;
    Ok(())
}

pub fn clear_undo_journal(conn: &Connection) -> CoreResult<()> {
    conn.execute("DELETE FROM undo_journal", []).map_err(err)?;
    Ok(())
}

pub fn card_versions(conn: &Connection, card_ids: &[i64]) -> CoreResult<Vec<RowVersion>> {
    if card_ids.is_empty() {
        return Ok(vec![]);
    }
    let json = serde_json::to_string(card_ids).map_err(err)?;
    let mut stmt = conn
        .prepare(
            r#"SELECT id, "mod" FROM cards WHERE id IN (SELECT value FROM json_each(?1)) ORDER BY id"#,
        )
        .map_err(err)?;
    let rows = stmt
        .query_map([json], |r| {
            Ok(RowVersion {
                id: r.get(0)?,
                mod_ms: r.get(1)?,
            })
        })
        .map_err(err)?;
    rows.collect::<rusqlite::Result<_>>().map_err(err)
}

pub fn note_versions(conn: &Connection, note_ids: &[i64]) -> CoreResult<Vec<RowVersion>> {
    if note_ids.is_empty() {
        return Ok(vec![]);
    }
    let json = serde_json::to_string(note_ids).map_err(err)?;
    let mut stmt = conn
        .prepare(
            r#"SELECT id, "mod" FROM notes WHERE id IN (SELECT value FROM json_each(?1)) ORDER BY id"#,
        )
        .map_err(err)?;
    let rows = stmt
        .query_map([json], |r| {
            Ok(RowVersion {
                id: r.get(0)?,
                mod_ms: r.get(1)?,
            })
        })
        .map_err(err)?;
    rows.collect::<rusqlite::Result<_>>().map_err(err)
}

pub fn note_card_versions(conn: &Connection, note_ids: &[i64]) -> CoreResult<Vec<RowVersion>> {
    if note_ids.is_empty() {
        return Ok(vec![]);
    }
    let json = serde_json::to_string(note_ids).map_err(err)?;
    let mut stmt = conn
        .prepare(
            r#"SELECT id, "mod" FROM cards WHERE note_id IN (SELECT value FROM json_each(?1)) ORDER BY id"#,
        )
        .map_err(err)?;
    let rows = stmt
        .query_map([json], |r| {
            Ok(RowVersion {
                id: r.get(0)?,
                mod_ms: r.get(1)?,
            })
        })
        .map_err(err)?;
    rows.collect::<rusqlite::Result<_>>().map_err(err)
}

pub fn deck_versions(conn: &Connection, deck_ids: &[i64]) -> CoreResult<Vec<RowVersion>> {
    if deck_ids.is_empty() {
        return Ok(vec![]);
    }
    let json = serde_json::to_string(deck_ids).map_err(err)?;
    let mut stmt = conn
        .prepare(
            r#"SELECT id, "mod" FROM decks WHERE id IN (SELECT value FROM json_each(?1)) ORDER BY id"#,
        )
        .map_err(err)?;
    let rows = stmt
        .query_map([json], |r| {
            Ok(RowVersion {
                id: r.get(0)?,
                mod_ms: r.get(1)?,
            })
        })
        .map_err(err)?;
    rows.collect::<rusqlite::Result<_>>().map_err(err)
}

pub fn deck_config_version(conn: &Connection, config_id: i64) -> CoreResult<Option<i64>> {
    conn.query_row(
        r#"SELECT "mod" FROM deck_config WHERE id = ?1"#,
        [config_id],
        |r| r.get(0),
    )
    .optional()
    .map_err(err)
}

pub fn snapshot_notes_for_delete(conn: &Connection, note_ids: &[i64]) -> CoreResult<RemovedNotes> {
    if note_ids.is_empty() {
        return Ok(RemovedNotes::default());
    }
    let json = serde_json::to_string(note_ids).map_err(err)?;
    let notes: Vec<Note> = {
        let mut stmt = conn
            .prepare(
                r#"SELECT id, guid, notetype_id, "mod", usn, tags, fields, sort_field, checksum
                   FROM notes WHERE id IN (SELECT value FROM json_each(?1)) ORDER BY id"#,
            )
            .map_err(err)?;
        let iter = stmt
            .query_map([&json], |r| {
                let tags: String = r.get(5)?;
                let fields: String = r.get(6)?;
                Ok(Note {
                    id: r.get(0)?,
                    guid: r.get(1)?,
                    notetype_id: r.get(2)?,
                    mod_ms: r.get(3)?,
                    usn: r.get(4)?,
                    tags: tags.split_whitespace().map(str::to_string).collect(),
                    fields: fields.split(FIELD_SEP).map(str::to_string).collect(),
                    sort_field: r.get(7)?,
                    checksum: r.get(8)?,
                })
            })
            .map_err(err)?;
        iter.collect::<rusqlite::Result<_>>().map_err(err)?
    };
    let cards: Vec<Card> = {
        let sql = format!(
            "SELECT {} FROM cards WHERE note_id IN (SELECT value FROM json_each(?1)) ORDER BY id",
            crate::cards::CARD_SNAPSHOT_COLS
        );
        let mut stmt = conn.prepare(&sql).map_err(err)?;
        let iter = stmt
            .query_map([&json], crate::cards::row_to_card)
            .map_err(err)?;
        iter.collect::<rusqlite::Result<_>>().map_err(err)?
    };
    let revlogs: Vec<Revlog> = {
        let mut stmt = conn
            .prepare(
                "SELECT id, card_id, usn, ease, interval, last_interval, ease_factor, taken_ms, review_kind
                 FROM revlog
                 WHERE card_id IN (SELECT id FROM cards WHERE note_id IN (SELECT value FROM json_each(?1)))
                 ORDER BY id",
            )
            .map_err(err)?;
        let iter = stmt
            .query_map([&json], |r| {
                Ok(Revlog {
                    id: r.get(0)?,
                    card_id: r.get(1)?,
                    usn: r.get(2)?,
                    ease: r.get(3)?,
                    interval: r.get(4)?,
                    last_interval: r.get(5)?,
                    ease_factor: r.get(6)?,
                    taken_ms: r.get(7)?,
                    review_kind: r.get(8)?,
                })
            })
            .map_err(err)?;
        iter.collect::<rusqlite::Result<_>>().map_err(err)?
    };
    Ok(RemovedNotes {
        notes,
        cards,
        revlogs,
    })
}

pub fn note_tag_snapshots(conn: &Connection, note_ids: &[i64]) -> CoreResult<Vec<NoteTagSnapshot>> {
    if note_ids.is_empty() {
        return Ok(vec![]);
    }
    let json = serde_json::to_string(note_ids).map_err(err)?;
    let mut stmt = conn
        .prepare(
            r#"SELECT id, tags, "mod" FROM notes WHERE id IN (SELECT value FROM json_each(?1)) ORDER BY id"#,
        )
        .map_err(err)?;
    let iter = stmt
        .query_map([json], |r| {
            let blob: String = r.get(1)?;
            let mod_ms: i64 = r.get(2)?;
            Ok(NoteTagSnapshot {
                note_id: r.get(0)?,
                tags: blob.split_whitespace().map(str::to_string).collect(),
                expected_mod_ms: mod_ms,
                prev_mod_ms: mod_ms,
            })
        })
        .map_err(err)?;
    iter.collect::<rusqlite::Result<_>>().map_err(err)
}

pub fn note_ids_with_tag(conn: &Connection, tag: &str) -> CoreResult<Vec<i64>> {
    let clean = crate::tags::validate_tag(tag)?;
    let needle = format!(" {clean} ");
    let mut stmt = conn
        .prepare("SELECT id FROM notes WHERE instr(tags, ?1) > 0 ORDER BY id")
        .map_err(err)?;
    let iter = stmt.query_map([needle], |r| r.get(0)).map_err(err)?;
    iter.collect::<rusqlite::Result<_>>().map_err(err)
}

fn check_rows_mod(conn: &Connection, table: &str, expected: &[RowVersion]) -> CoreResult<bool> {
    if expected.is_empty() {
        return Ok(false);
    }
    let ids: Vec<i64> = expected.iter().map(|rv| rv.id).collect();
    let json = serde_json::to_string(&ids).map_err(err)?;
    let sql =
        format!(r#"SELECT id, "mod" FROM {table} WHERE id IN (SELECT value FROM json_each(?1))"#);
    let mut stmt = conn.prepare(&sql).map_err(err)?;
    let rows = stmt
        .query_map([json], |r| Ok((r.get::<_, i64>(0)?, r.get::<_, i64>(1)?)))
        .map_err(err)?;
    let actual: std::collections::HashMap<i64, i64> =
        rows.collect::<rusqlite::Result<_>>().map_err(err)?;
    Ok(expected
        .iter()
        .any(|rv| actual.get(&rv.id).copied() != Some(rv.mod_ms)))
}

/// Check whether a persisted undo payload's target rows are missing or changed since recording.
pub fn is_undo_payload_stale(conn: &Connection, payload: &UndoPayload) -> CoreResult<bool> {
    match payload {
        UndoPayload::AnswerCard {
            card_id,
            revlog_id,
            expected_card_mod,
            expected_sibling_mods,
            expected_leech_note_mod,
            ..
        } => {
            if check_rows_mod(
                conn,
                "cards",
                &[RowVersion {
                    id: *card_id,
                    mod_ms: *expected_card_mod,
                }],
            )? {
                return Ok(true);
            }
            let revlog_exists: bool = conn
                .query_row(
                    "SELECT EXISTS(SELECT 1 FROM revlog WHERE id = ?1)",
                    [revlog_id],
                    |r| r.get(0),
                )
                .map_err(err)?;
            if !revlog_exists {
                return Ok(true);
            }
            if check_rows_mod(conn, "cards", expected_sibling_mods)? {
                return Ok(true);
            }
            if let Some(note_rv) = expected_leech_note_mod {
                if check_rows_mod(conn, "notes", &[*note_rv])? {
                    return Ok(true);
                }
            }
            Ok(false)
        }
        UndoPayload::RestoreCards { expected_mods, .. }
        | UndoPayload::ResetDeckProgress { expected_mods, .. } => {
            check_rows_mod(conn, "cards", expected_mods)
        }
        UndoPayload::PostponeCards {
            expected_mods,
            expected_snoozes,
            ..
        } => {
            if check_rows_mod(conn, "cards", expected_mods)? {
                return Ok(true);
            }
            if expected_snoozes.is_empty() {
                return Ok(false);
            }
            let ids: Vec<i64> = expected_snoozes.iter().map(|(id, _)| *id).collect();
            let current = crate::cards::card_snoozes(conn, &ids)?;
            Ok(current != *expected_snoozes)
        }
        UndoPayload::ForgetCards {
            revlog_ids,
            expected_mods,
            ..
        } => {
            if check_rows_mod(conn, "cards", expected_mods)? {
                return Ok(true);
            }
            if !revlog_ids.is_empty() {
                let json = serde_json::to_string(revlog_ids).map_err(err)?;
                let count: i64 = conn
                    .query_row(
                        "SELECT COUNT(*) FROM revlog WHERE id IN (SELECT value FROM json_each(?1))",
                        [json],
                        |r| r.get(0),
                    )
                    .map_err(err)?;
                if usize::try_from(count).ok() != Some(revlog_ids.len()) {
                    return Ok(true);
                }
            }
            Ok(false)
        }
        UndoPayload::CreateDeck {
            deck_id,
            expected_mods,
            ..
        } => {
            if check_rows_mod(conn, "decks", expected_mods)? {
                return Ok(true);
            }
            let has_children_or_cards: bool = conn
                .query_row(
                    "SELECT EXISTS(SELECT 1 FROM decks WHERE parent_id = ?1)
                         OR EXISTS(SELECT 1 FROM cards WHERE deck_id = ?1 OR original_deck_id = ?1)",
                    [deck_id],
                    |r| r.get(0),
                )
                .map_err(err)?;
            Ok(has_children_or_cards)
        }
        UndoPayload::RenameDeck { expected_mods, .. } => {
            check_rows_mod(conn, "decks", expected_mods)
        }
        UndoPayload::DeleteDeck { removed, .. } => {
            for d in &removed.decks {
                let conflict: bool = conn
                    .query_row(
                        "SELECT EXISTS(SELECT 1 FROM decks WHERE id = ?1 OR name = ?2)",
                        params![d.id, d.name],
                        |r| r.get(0),
                    )
                    .map_err(err)?;
                if conflict {
                    return Ok(true);
                }
            }
            for c in &removed.cards {
                let exists: bool = conn
                    .query_row(
                        "SELECT EXISTS(SELECT 1 FROM cards WHERE id = ?1)",
                        [c.id],
                        |r| r.get(0),
                    )
                    .map_err(err)?;
                if exists {
                    return Ok(true);
                }
            }
            Ok(false)
        }
        UndoPayload::ChangeDeckLimits {
            config_id,
            expected_mod_ms,
            ..
        }
        | UndoPayload::ChangeDeckConfig {
            config_id,
            expected_mod_ms,
            ..
        } => check_rows_mod(
            conn,
            "deck_config",
            &[RowVersion {
                id: *config_id,
                mod_ms: *expected_mod_ms,
            }],
        ),
        UndoPayload::IncreaseTodayLimit {
            today,
            expected_overrides,
            ..
        } => {
            for &(deck_id, exp) in expected_overrides {
                let deck_exists: bool = conn
                    .query_row(
                        "SELECT EXISTS(SELECT 1 FROM decks WHERE id = ?1)",
                        [deck_id],
                        |r| r.get(0),
                    )
                    .map_err(err)?;
                if !deck_exists {
                    return Ok(true);
                }
                let cur: u32 = conn
                    .query_row(
                        "SELECT extra_new FROM day_limit_overrides WHERE deck_id = ?1 AND day = ?2",
                        params![deck_id, today],
                        |r| r.get(0),
                    )
                    .optional()
                    .map_err(err)?
                    .unwrap_or(0);
                if cur != exp {
                    return Ok(true);
                }
            }
            Ok(false)
        }
        UndoPayload::AddNote {
            expected_note_mods,
            expected_card_mods,
            ..
        } => Ok(check_rows_mod(conn, "notes", expected_note_mods)?
            || check_rows_mod(conn, "cards", expected_card_mods)?),
        UndoPayload::EditNote {
            note_id,
            expected_mod_ms,
            ..
        } => check_rows_mod(
            conn,
            "notes",
            &[RowVersion {
                id: *note_id,
                mod_ms: *expected_mod_ms,
            }],
        ),
        UndoPayload::DeleteNotes { removed } => {
            for n in &removed.notes {
                let conflict: bool = conn
                    .query_row(
                        "SELECT EXISTS(SELECT 1 FROM notes WHERE id = ?1 OR guid = ?2)",
                        params![n.id, n.guid],
                        |r| r.get(0),
                    )
                    .map_err(err)?;
                if conflict {
                    return Ok(true);
                }
            }
            for c in &removed.cards {
                let conflict: bool = conn
                    .query_row(
                        "SELECT EXISTS(SELECT 1 FROM cards WHERE id = ?1)",
                        [c.id],
                        |r| r.get(0),
                    )
                    .map_err(err)?;
                if conflict {
                    return Ok(true);
                }
            }
            Ok(false)
        }
        UndoPayload::TagNotes { notes, .. } => {
            let expected: Vec<RowVersion> = notes
                .iter()
                .map(|s| RowVersion {
                    id: s.note_id,
                    mod_ms: s.expected_mod_ms,
                })
                .collect();
            check_rows_mod(conn, "notes", &expected)
        }
        UndoPayload::RestoreNotes { expected_mods, .. } => {
            check_rows_mod(conn, "notes", expected_mods)
        }
        UndoPayload::ChangeNoteType {
            expected_note_mods,
            expected_card_mods,
            ..
        } => Ok(check_rows_mod(conn, "notes", expected_note_mods)?
            || check_rows_mod(conn, "cards", expected_card_mods)?),
    }
}

/// Restore notes, cards, and revlog rows and clear their graves tombstones.
pub(crate) fn restore_notes_cards_revlogs_tx(
    tx: &Connection,
    notes: &[Note],
    cards: &[Card],
    revlogs: &[Revlog],
    now_ms: i64,
) -> CoreResult<()> {
    for note in notes {
        let tags = if note.tags.is_empty() {
            String::new()
        } else {
            format!(" {} ", note.tags.join(" "))
        };
        let fields = note.fields.join(&FIELD_SEP.to_string());
        let fields_norm = crate::search::fields_norm_value(&fields, note.sort_field.as_deref());
        tx.execute(
            r#"INSERT INTO notes (id, guid, notetype_id, "mod", usn, tags, fields, sort_field, checksum, fields_norm)
               VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10)"#,
            params![
                note.id,
                note.guid,
                note.notetype_id,
                now_ms,
                -1,
                tags,
                fields,
                note.sort_field,
                note.checksum,
                fields_norm,
            ],
        )
        .map_err(err)?;
        tx.execute(
            "DELETE FROM graves WHERE oid = ?1 AND type = ?2",
            params![note.id, grave_kind::NOTE],
        )
        .map_err(err)?;
        tx.execute(
            "DELETE FROM grave_times WHERE oid = ?1 AND type = ?2",
            params![note.id, grave_kind::NOTE],
        )
        .map_err(err)?;
        crate::tags::register_tags(tx, note.tags.iter().map(String::as_str))?;
    }
    for card in cards {
        tx.execute(
            r#"INSERT INTO cards
               (id, note_id, deck_id, ord, "mod", usn, type, queue, due, interval, ease_factor,
                reps, lapses, remaining, original_due, original_deck_id, flags,
                fsrs_stability, fsrs_difficulty, fsrs_last_review, data)
               VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14, ?15, ?16,
                ?17, ?18, ?19, ?20, ?21)"#,
            params![
                card.id,
                card.note_id,
                card.deck_id,
                card.ord,
                now_ms,
                -1,
                card.ctype,
                card.queue,
                card.due,
                card.interval,
                card.ease_factor,
                card.reps,
                card.lapses,
                card.remaining,
                card.original_due,
                card.original_deck_id,
                card.flags,
                card.fsrs_stability,
                card.fsrs_difficulty,
                card.fsrs_last_review,
                card.data,
            ],
        )
        .map_err(err)?;
        tx.execute(
            "DELETE FROM graves WHERE oid = ?1 AND type = ?2",
            params![card.id, grave_kind::CARD],
        )
        .map_err(err)?;
        tx.execute(
            "DELETE FROM grave_times WHERE oid = ?1 AND type = ?2",
            params![card.id, grave_kind::CARD],
        )
        .map_err(err)?;
    }
    for rl in revlogs {
        tx.execute(
            "INSERT OR IGNORE INTO revlog
             (id, card_id, usn, ease, interval, last_interval, ease_factor, taken_ms, review_kind)
             VALUES (?1, ?2, -1, ?3, ?4, ?5, ?6, ?7, ?8)",
            params![
                rl.id,
                rl.card_id,
                rl.ease,
                rl.interval,
                rl.last_interval,
                rl.ease_factor,
                rl.taken_ms,
                rl.review_kind,
            ],
        )
        .map_err(err)?;
    }
    Ok(())
}

/// Re-verify staleness inside a savepoint and apply the inverse operation.
pub fn apply_undo_payload(
    conn: &mut Connection,
    payload: &UndoPayload,
    now_ms: i64,
) -> CoreResult<()> {
    in_savepoint(conn, |conn| {
        if is_undo_payload_stale(conn, payload)? {
            return Err(CoreError::UndoConflict("changed since".into()));
        }
        match payload {
            UndoPayload::AnswerCard {
                card_id,
                prev_state,
                prev_due,
                revlog_id,
                buried_siblings,
                leech_note,
                reward_source_key,
                answer_day,
                tz_offset,
                rollover,
                created_ms,
                ..
            } => {
                crate::study::undo_answer(
                    conn,
                    *card_id,
                    prev_state,
                    *prev_due,
                    *revlog_id,
                    buried_siblings,
                    *leech_note,
                    reward_source_key.as_deref(),
                    now_ms,
                )?;
                crate::storage::revoke_streak_freeze_if_inactive_tx(
                    conn,
                    *answer_day,
                    *tz_offset,
                    *rollover,
                    *created_ms,
                    now_ms,
                )?;
                Ok(())
            }
            UndoPayload::RestoreCards { cards, .. } => {
                crate::cards::restore_cards(conn, cards, now_ms)
            }
            UndoPayload::PostponeCards {
                prev_cards,
                prev_snoozes,
                ..
            } => {
                crate::cards::restore_cards(conn, prev_cards, now_ms)?;
                crate::cards::restore_card_snoozes(conn, prev_snoozes)
            }
            UndoPayload::ForgetCards {
                cards, revlog_ids, ..
            } => {
                crate::cards::restore_cards(conn, cards, now_ms)?;
                crate::cards::delete_revlogs(conn, revlog_ids)
            }
            UndoPayload::ResetDeckProgress { snapshot, .. } => {
                crate::deck_reset::restore_deck_reset(conn, snapshot, now_ms)
            }
            UndoPayload::CreateDeck {
                deck_id,
                created_ancestor_ids,
                ..
            } => {
                if crate::storage::deck_exists_tx(conn, *deck_id)? {
                    let _ = crate::storage::remove_deck_tx(conn, *deck_id, now_ms)?;
                }
                crate::storage::remove_empty_decks_tx(conn, created_ancestor_ids, now_ms)
            }
            UndoPayload::RenameDeck {
                deck_id,
                old_name,
                created_ancestor_ids,
                ..
            } => {
                crate::storage::rename_deck_tx(conn, *deck_id, old_name, now_ms)?;
                crate::storage::remove_empty_decks_tx(conn, created_ancestor_ids, now_ms)
            }
            UndoPayload::DeleteDeck {
                removed,
                is_filtered,
                today,
            } => {
                crate::storage::restore_deck_tx(conn, removed, now_ms)?;
                if *is_filtered {
                    if let Some(root) = removed.decks.first() {
                        let _ = crate::filtered::rebuild_filtered(conn, root.id, *today, now_ms)?;
                    }
                }
                Ok(())
            }
            UndoPayload::ChangeDeckLimits {
                config_id,
                prev_new,
                prev_rev,
                ..
            } => crate::study::set_deck_limits(conn, *config_id, *prev_new, *prev_rev, now_ms),
            UndoPayload::ChangeDeckConfig {
                config_id,
                prev_sched,
                ..
            } => crate::study::set_deck_config(conn, *config_id, prev_sched, now_ms),
            UndoPayload::IncreaseTodayLimit {
                today,
                prev_overrides,
                ..
            } => {
                for &(sub_id, prev_extra) in prev_overrides {
                    crate::study::set_day_extra_new(conn, sub_id, *today, prev_extra)?;
                }
                Ok(())
            }
            UndoPayload::AddNote { note_ids, .. } => {
                crate::search::delete_notes(conn, note_ids, now_ms)
            }
            UndoPayload::EditNote {
                note_id,
                prev_fields,
                prev_tags,
                ..
            } => crate::browse::update_note(conn, *note_id, prev_fields, prev_tags, now_ms),
            UndoPayload::DeleteNotes { removed } => {
                restore_notes_cards_revlogs_tx(
                    conn,
                    &removed.notes,
                    &removed.cards,
                    &removed.revlogs,
                    now_ms,
                )?;
                crate::game_depth::invalidate_all_earned_xp_caches_tx(conn)?;
                crate::game_depth::invalidate_studied_top_decks_tx(conn)?;
                Ok(())
            }
            UndoPayload::TagNotes {
                notes,
                deleted_tags,
            } => {
                let mut touched_tags: HashSet<&str> = HashSet::new();
                for snap in notes {
                    let clean: Vec<&str> = snap.tags.iter().map(String::as_str).collect();
                    let blob = if clean.is_empty() {
                        String::new()
                    } else {
                        format!(" {} ", clean.join(" "))
                    };
                    conn.execute(
                        r#"UPDATE notes SET tags = ?1, "mod" = ?2, usn = -1 WHERE id = ?3"#,
                        params![blob, now_ms, snap.note_id],
                    )
                    .map_err(err)?;
                    for t in &snap.tags {
                        touched_tags.insert(t.as_str());
                    }
                }
                for t in deleted_tags {
                    let needle = format!(" {t} ");
                    let still_used: bool = conn
                        .query_row(
                            "SELECT EXISTS(SELECT 1 FROM notes WHERE instr(tags, ?1) > 0)",
                            [needle],
                            |r| r.get(0),
                        )
                        .map_err(err)?;
                    if !still_used {
                        conn.execute("DELETE FROM tags WHERE name = ?1", [t])
                            .map_err(err)?;
                    }
                }
                crate::tags::register_tags(conn, touched_tags)?;
                Ok(())
            }
            UndoPayload::RestoreNotes { notes, .. } => {
                crate::browse::restore_notes(conn, notes, now_ms)
            }
            UndoPayload::ChangeNoteType { changes, .. } => {
                crate::browse::restore_note_type_changes(conn, changes, now_ms)
            }
        }
    })
}

/// Rebase `expected_mod` fields on older journal rows (`id < undone_id`) whose
/// prior expected version matches `transitions` after an undo completes.
pub fn rebase_undo_journal_after_undo(
    conn: &Connection,
    undone_id: i64,
    transitions: &[(UndoTable, i64, i64)],
    now_ms: i64,
) -> CoreResult<()> {
    if transitions.is_empty() {
        return Ok(());
    }
    let rows: Vec<(i64, String)> = {
        let mut stmt = conn
            .prepare("SELECT id, payload_json FROM undo_journal WHERE id < ?1 ORDER BY id DESC")
            .map_err(err)?;
        let iter = stmt
            .query_map([undone_id], |r| {
                Ok((r.get::<_, i64>(0)?, r.get::<_, String>(1)?))
            })
            .map_err(err)?;
        iter.collect::<rusqlite::Result<_>>().map_err(err)?
    };
    let mut update = conn
        .prepare("UPDATE undo_journal SET payload_json = ?1, size_bytes = ?2 WHERE id = ?3")
        .map_err(err)?;
    for (id, json) in rows {
        let Ok(mut payload) = serde_json::from_str::<UndoPayload>(&json) else {
            continue;
        };
        if payload.rebase_expected_mods(transitions, now_ms) {
            let new_json = serde_json::to_string(&payload).map_err(err)?;
            let new_size = new_json.len() as i64;
            update
                .execute(params![new_json, new_size, id])
                .map_err(err)?;
        }
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use std::sync::Arc;

    use bibalak_core::ports::{FixedClock, MaintenanceStore, NoteStore, UndoStore};
    use bibalak_core::undo::{
        UndoAction, UndoPayload, MAX_UNDO_AGE_MS, MAX_UNDO_STEPS, MAX_UNDO_TOTAL_BYTES,
    };
    use bibalak_core::Collection;

    use crate::storage::SqliteStorage;

    #[test]
    fn feat_undo_1_migration_creates_undo_journal_and_prunes_age_count_and_bytes() {
        let s = SqliteStorage::open_in_memory().unwrap();
        let t0 = 1_700_000_000_000_i64;
        s.ensure_collection(t0).unwrap();

        // 1. Age cap (30 days): insert an expired row and verify load_undo_journal prunes it.
        let label = serde_json::to_string(&UndoAction::CreateDeck { name: "Old".into() }).unwrap();
        let payload = serde_json::to_string(&UndoPayload::DeleteNotes {
            removed: Default::default(),
        })
        .unwrap();
        let old_ts = t0 - MAX_UNDO_AGE_MS - 1_000;
        let _ = s
            .insert_undo_entry(old_ts, None, &label, &payload, payload.len() as i64, old_ts)
            .unwrap();
        let rows = s.load_undo_journal(t0).unwrap();
        assert!(rows.is_empty(), "rows older than 30 days must be pruned");

        // 2. Count cap (200 steps): insert 205 rows and verify only newest 200 remain.
        for i in 0..205 {
            let lbl = serde_json::to_string(&UndoAction::CreateDeck {
                name: format!("D{i}"),
            })
            .unwrap();
            s.insert_undo_entry(t0 + i, None, &lbl, &payload, payload.len() as i64, t0 + i)
                .unwrap();
        }
        let rows = s.load_undo_journal(t0 + 205).unwrap();
        assert_eq!(rows.len(), MAX_UNDO_STEPS);
        let first_lbl: UndoAction = serde_json::from_str(&rows[0].label_json).unwrap();
        assert_eq!(first_lbl, UndoAction::CreateDeck { name: "D5".into() });

        // 3. Byte budget (16 MiB): insert rows totaling > 16 MiB and verify oldest are pruned.
        s.clear_undo_journal().unwrap();
        let chunk_sz: i64 = 2 * 1024 * 1024;
        for i in 0..10 {
            let lbl = serde_json::to_string(&UndoAction::CreateDeck {
                name: format!("Big{i}"),
            })
            .unwrap();
            s.insert_undo_entry(t0 + i, None, &lbl, &payload, chunk_sz, t0 + i)
                .unwrap();
        }
        let rows = s.load_undo_journal(t0 + 20).unwrap();
        let total: i64 = rows.iter().map(|r| r.size_bytes).sum();
        assert!(total <= MAX_UNDO_TOTAL_BYTES);
        assert_eq!(rows.len(), 8);
    }

    #[test]
    fn feat_undo_1_tx_rolls_back_action_and_journal_together_and_sync_clears() {
        let s = SqliteStorage::open_in_memory().unwrap();
        let t0 = 1_700_000_000_000_i64;
        s.ensure_collection(t0).unwrap();

        let label = serde_json::to_string(&UndoAction::CreateDeck {
            name: "ShouldRollback".into(),
        })
        .unwrap();
        let payload = serde_json::to_string(&UndoPayload::DeleteNotes {
            removed: Default::default(),
        })
        .unwrap();

        let err_res = s.with_undo_tx(&mut || {
            s.lock()
                .execute(
                    r#"INSERT INTO decks (name, config_id, "mod", usn) VALUES ('ShouldRollback', 1, ?1, -1)"#,
                    [t0],
                )
                .unwrap();
            s.insert_undo_entry(t0, None, &label, &payload, payload.len() as i64, t0)?;
            Err(bibalak_core::error::CoreError::Invalid("forced fail".into()))
        });
        assert!(err_res.is_err());
        let deck_exists: bool = s
            .lock()
            .query_row(
                "SELECT EXISTS(SELECT 1 FROM decks WHERE name = 'ShouldRollback')",
                [],
                |r| r.get(0),
            )
            .unwrap();
        assert!(!deck_exists);
        assert!(s.load_undo_journal(t0).unwrap().is_empty());

        // Commit a valid entry, verify export ignores undo_journal, and sync clears it.
        s.insert_undo_entry(t0, None, &label, &payload, payload.len() as i64, t0)
            .unwrap();
        let exported = s.dump_collection().unwrap();
        assert_eq!(exported.decks.len(), 1);

        let col = Collection::new(Box::new(s), Arc::new(FixedClock(t0 + 10))).unwrap();
        assert_eq!(
            col.undo_status(),
            Some(UndoAction::CreateDeck {
                name: "ShouldRollback".into()
            })
        );
        let delta = col.export_local_delta().unwrap();
        assert!(delta.cards.is_empty());
        let dir = std::env::temp_dir().join(format!("bibalak-undo1-sync-{t0}"));
        std::fs::create_dir_all(&dir).unwrap();
        let backup = dir.join("pre-sync.sqlite");
        col.apply_remote_delta(&Default::default(), 1, &backup)
            .unwrap();
        assert_eq!(col.undo_status(), None);
        let _ = std::fs::remove_dir_all(&dir);
    }
}
