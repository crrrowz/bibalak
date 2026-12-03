use crate::error::{CoreError, CoreResult};
use crate::events::{DomainEvent, EventSink};
use crate::ipc::{
    ApplyQualityFixesResult, CardRow, DuplicateGroup, EmptyCardItem, FindReplacePreview, NoteRow,
    QualityNoteEdit, QualityScanNote,
};
use crate::model::NoteIndexRow;
use crate::undo::UndoAction;
use crate::Collection;

impl Collection {
    /// All notes flattened for (re)building the search index.
    pub fn index_rows(&self) -> CoreResult<Vec<NoteIndexRow>> {
        self.storage.index_rows()
    }

    /// Flatten specified notes for targeted search index updates.
    pub fn index_rows_for_notes(&self, note_ids: &[i64]) -> CoreResult<Vec<NoteIndexRow>> {
        self.storage.index_rows_for_notes(note_ids)
    }

    /// Anki-flavoured query → card rows (M16). `offset` supports pagination.
    pub fn search_cards(
        &self,
        query: &str,
        limit: i64,
        offset: i64,
        sort_key: Option<&str>,
        sort_asc: bool,
    ) -> CoreResult<Vec<CardRow>> {
        self.storage.search_cards(
            query,
            self.today(),
            self.clock.now_ms(),
            limit,
            offset,
            sort_key,
            sort_asc,
        )
    }

    /// Anki-flavoured query → one row per note (`Notes` browse mode).
    pub fn search_note_rows(
        &self,
        query: &str,
        limit: i64,
        offset: i64,
        sort_key: Option<&str>,
        sort_asc: bool,
    ) -> CoreResult<Vec<NoteRow>> {
        self.storage.search_note_rows(
            query,
            self.today(),
            self.clock.now_ms(),
            limit,
            offset,
            sort_key,
            sort_asc,
        )
    }

    /// Total cards matching `query` for Browse pagination.
    pub fn count_cards(&self, query: &str) -> CoreResult<u32> {
        self.storage
            .count_cards(query, self.today(), self.clock.now_ms())
    }

    /// Total notes matching `query` for Browse Notes-mode pagination.
    pub fn count_note_rows(&self, query: &str) -> CoreResult<u32> {
        self.storage
            .count_note_rows(query, self.today(), self.clock.now_ms())
    }

    /// Preview match counts and sample diff for Find & Replace across selected notes.
    #[allow(clippy::too_many_arguments)]
    pub fn preview_find_replace(
        &self,
        note_ids: &[i64],
        field_name: Option<&str>,
        find: &str,
        replace: &str,
        use_regex: bool,
        case_sensitive: bool,
        include_html: bool,
    ) -> CoreResult<FindReplacePreview> {
        if find.is_empty() {
            return Err(CoreError::Invalid("search pattern cannot be empty".into()));
        }
        if note_ids.is_empty() {
            return Ok(FindReplacePreview {
                notes_matched: 0,
                occurrences: 0,
                sample_before: None,
                sample_after: None,
            });
        }
        self.storage.preview_find_replace(
            note_ids,
            field_name,
            find,
            replace,
            use_regex,
            case_sensitive,
            include_html,
        )
    }

    /// Replace matching text in selected notes inside one transaction, recording undo and emitting one event.
    #[allow(clippy::too_many_arguments)]
    pub fn find_replace_notes(
        &self,
        note_ids: &[i64],
        field_name: Option<&str>,
        find: &str,
        replace: &str,
        use_regex: bool,
        case_sensitive: bool,
        include_html: bool,
    ) -> CoreResult<u32> {
        if find.is_empty() {
            return Err(CoreError::Invalid("search pattern cannot be empty".into()));
        }
        if note_ids.is_empty() {
            return Ok(0);
        }
        let now = self.clock.now_ms();
        let updated_ids = self.run_undoable_tx(|| {
            let pre_versions = self.storage.note_versions(note_ids)?;
            let prev = self.storage.find_replace_notes(
                note_ids,
                field_name,
                find,
                replace,
                use_regex,
                case_sensitive,
                include_html,
                now,
            )?;
            let count = prev.len() as u32;
            if count == 0 {
                return Ok((Vec::new(), None));
            }
            let updated_ids: Vec<i64> = prev.iter().map(|s| s.note_id).collect();
            let prev_mods = pre_versions
                .into_iter()
                .filter(|rv| updated_ids.contains(&rv.id))
                .collect();
            let expected_mods = self.storage.note_versions(&updated_ids)?;
            let payload = crate::undo::UndoPayload::RestoreNotes {
                notes: prev,
                expected_mods,
                prev_mods,
            };
            Ok((
                updated_ids,
                Some((UndoAction::FindReplace { count }, None, payload)),
            ))
        })?;
        let count = updated_ids.len() as u32;
        if count > 0 {
            self.events.emit(DomainEvent::NotesUpdated {
                note_ids: updated_ids,
            });
        }
        Ok(count)
    }

    /// Find groups of duplicate notes by `field_ord` of `notetype_id` using `search_norm`.
    pub fn find_duplicates(
        &self,
        notetype_id: i64,
        field_ord: i64,
    ) -> CoreResult<Vec<DuplicateGroup>> {
        self.storage.find_duplicates(notetype_id, field_ord)
    }

    /// Find existing cards whose rendered front template is currently empty (`A2-12`).
    pub fn find_empty_cards(&self) -> CoreResult<Vec<EmptyCardItem>> {
        self.storage.find_empty_cards()
    }

    /// Delete confirmed empty cards inside one transaction, clearing undo and emitting schema change.
    pub fn delete_empty_cards(&self, card_ids: &[i64]) -> CoreResult<u32> {
        if card_ids.is_empty() {
            return Ok(0);
        }
        let deleted = self
            .storage
            .delete_empty_cards(card_ids, self.clock.now_ms())?;
        if deleted > 0 {
            self.clear_undo();
            self.events.emit(DomainEvent::SchemaChanged);
        }
        Ok(deleted)
    }

    /// Load up to 200 notes from a deck subtree or explicit selection for AI quality review.
    pub fn load_quality_notes(
        &self,
        deck_id: Option<i64>,
        note_ids: Option<&[i64]>,
        leeches_only: bool,
    ) -> CoreResult<Vec<QualityScanNote>> {
        self.storage.load_quality_notes(
            deck_id,
            note_ids,
            leeches_only,
            crate::ai::MAX_QUALITY_SCAN_NOTES as u32,
        )
    }

    /// Apply AI quality rewrites and tag additions inside one transaction with one undo step.
    pub fn apply_quality_fixes(
        &self,
        edits: &[QualityNoteEdit],
    ) -> CoreResult<ApplyQualityFixesResult> {
        if edits.is_empty() {
            return Ok(ApplyQualityFixesResult {
                notes_updated: 0,
                note_ids: Vec::new(),
            });
        }
        let now = self.clock.now_ms();
        let note_ids = self.run_undoable_tx(|| {
            let edit_ids: Vec<i64> = edits.iter().map(|e| e.note_id).collect();
            let pre_versions = self.storage.note_versions(&edit_ids)?;
            let prev = self.storage.apply_quality_fixes(edits, now)?;
            let note_ids: Vec<i64> = prev.iter().map(|s| s.note_id).collect();
            let count = note_ids.len() as u32;
            if count == 0 {
                return Ok((Vec::new(), None));
            }
            let prev_mods = pre_versions
                .into_iter()
                .filter(|rv| note_ids.contains(&rv.id))
                .collect();
            let expected_mods = self.storage.note_versions(&note_ids)?;
            let payload = crate::undo::UndoPayload::RestoreNotes {
                notes: prev,
                expected_mods,
                prev_mods,
            };
            Ok((
                note_ids,
                Some((UndoAction::QualityFixes { count }, None, payload)),
            ))
        })?;
        let count = note_ids.len() as u32;
        if count > 0 {
            self.events.emit(DomainEvent::NotesUpdated {
                note_ids: note_ids.clone(),
            });
        }
        Ok(ApplyQualityFixesResult {
            notes_updated: count,
            note_ids,
        })
    }

    /// Change note type of selected notes inside one transaction, recording undo and emitting one event.
    pub fn change_note_type(
        &self,
        note_ids: &[i64],
        target_notetype_id: i64,
        field_map: &[Option<usize>],
        template_map: &[(i64, Option<i64>)],
    ) -> CoreResult<u32> {
        if note_ids.is_empty() {
            return Ok(0);
        }
        let now = self.clock.now_ms();
        let updated_ids = self.run_undoable_tx(|| {
            let pre_note_versions = self.storage.note_versions(note_ids)?;
            let prev = self.storage.change_note_type(
                note_ids,
                target_notetype_id,
                field_map,
                template_map,
                now,
            )?;
            let count = prev.len() as u32;
            if count == 0 {
                return Ok((Vec::new(), None));
            }
            let updated_ids: Vec<i64> = prev.iter().map(|s| s.note_id).collect();
            let prev_note_mods = pre_note_versions
                .into_iter()
                .filter(|rv| updated_ids.contains(&rv.id))
                .collect();
            let expected_note_mods = self.storage.note_versions(&updated_ids)?;
            let expected_card_mods = self.storage.note_card_versions(&updated_ids)?;
            let payload = crate::undo::UndoPayload::ChangeNoteType {
                changes: prev,
                expected_note_mods,
                expected_card_mods,
                prev_note_mods,
            };
            Ok((
                updated_ids,
                Some((UndoAction::ChangeNoteType { count }, None, payload)),
            ))
        })?;
        let count = updated_ids.len() as u32;
        if count > 0 {
            self.events.emit(DomainEvent::NotesUpdated {
                note_ids: updated_ids,
            });
        }
        Ok(count)
    }

    /// Reassign cards to another deck. Records one undo step and emits DeckChanged.
    pub fn move_cards_to_deck(&self, card_ids: &[i64], deck_id: i64) -> CoreResult<()> {
        if card_ids.is_empty() {
            return Ok(());
        }
        let now = self.clock.now_ms();
        self.run_undoable_tx(|| {
            let prev = self.storage.cards_by_ids(card_ids)?;
            self.storage.move_cards_to_deck(card_ids, deck_id, now)?;
            if prev.is_empty() {
                return Ok(((), None));
            }
            let count = prev.len() as u32;
            let payload = self.build_restore_cards_payload(prev)?;
            Ok(((), Some((UndoAction::MoveCards { count }, None, payload))))
        })?;
        self.events.emit(DomainEvent::DeckChanged { deck_id });
        Ok(())
    }
}
