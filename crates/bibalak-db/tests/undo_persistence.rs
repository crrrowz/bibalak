use std::path::{Path, PathBuf};
use std::sync::Arc;

use bibalak_core::error::CoreError;
use bibalak_core::ipc::{BatchNoteInput, PostponeTarget, QualityNoteEdit};
use bibalak_core::ports::{StudyStore, TestClock};
use bibalak_core::scheduling::CardPhase;
use bibalak_core::undo::{UndoAction, UndoEntryStatus};
use bibalak_core::{Collection, Rating};
use bibalak_db::SqliteStorage;
use bibalak_scheduler::DefaultSchedulerSet;

const T0: i64 = 1_794_830_400_000;

struct TempDb {
    dir: PathBuf,
    db_path: PathBuf,
}

impl TempDb {
    fn new(tag: &str) -> Self {
        let dir = std::env::temp_dir().join(format!(
            "bibalak-undo-persist-{tag}-{}",
            std::time::SystemTime::now()
                .duration_since(std::time::UNIX_EPOCH)
                .map(|d| d.as_nanos())
                .unwrap_or(0)
        ));
        std::fs::create_dir_all(&dir).unwrap();
        let db_path = dir.join("collection.sqlite");
        Self { dir, db_path }
    }

    fn open(&self, clock: Arc<TestClock>) -> Collection {
        let storage = SqliteStorage::open(&self.db_path).unwrap();
        Collection::new(Box::new(storage), clock)
            .unwrap()
            .with_scheduler_set(Arc::new(DefaultSchedulerSet))
    }

    fn path(&self) -> &Path {
        &self.db_path
    }
}

impl Drop for TempDb {
    fn drop(&mut self) {
        let _ = std::fs::remove_dir_all(&self.dir);
    }
}

#[test]
fn feat_undo_2_answer_card_persists_across_restart_and_restores_all_state() {
    let db = TempDb::new("answer");
    let clock = Arc::new(TestClock::new(T0));
    let (deck_id, card1_id, card2_id) = {
        let c = db.open(clock.clone());
        let deck = c.create_deck("Study").unwrap();
        // Basic (and reversed card) stock notetype = 1 so answering card 1 buries sibling card 2.
        let nt = c.add_stock_notetype(1).unwrap();
        let added = c
            .add_note(nt.id, deck.id, &["Front".into(), "Back".into()], &[])
            .unwrap();
        assert_eq!(added.cards_added, 2);
        let ids = c.deck_card_ids(deck.id, false).unwrap();
        clock.advance_ms(1_000);
        c.answer_card(ids[0], Rating::Good, 800).unwrap();
        assert!(c.storage().card_queue(ids[1]).unwrap().unwrap() < 0);
        assert!(c.progress_summary().unwrap().total_xp > 0);
        (deck.id, ids[0], ids[1])
    };

    // Reopen collection (simulates app restart)
    clock.advance_ms(5_000);
    let c = db.open(clock);
    assert_eq!(c.undo_status(), Some(UndoAction::AnswerCard));
    let undone = c.undo().unwrap();
    assert_eq!(undone, Some(UndoAction::AnswerCard));

    // Card 1 back to New, sibling unburied, XP reverted, card 1 served next.
    let card1 = c.study_card(card1_id).unwrap().unwrap();
    assert_eq!(card1.state.phase, CardPhase::New);
    assert_eq!(c.storage().card_queue(card2_id).unwrap(), Some(0));
    assert_eq!(c.progress_summary().unwrap().total_xp, 0);
    assert_eq!(c.next_card(deck_id).unwrap().unwrap().id, card1_id);
}

#[test]
fn feat_undo_2_bury_unbury_suspend_unsuspend_flag_move_set_due_reposition_persist_across_restart() {
    let db = TempDb::new("cards");
    let clock = Arc::new(TestClock::new(T0));
    let (d1_id, d2_id, card_id) = {
        let c = db.open(clock.clone());
        let d1 = c.create_deck("D1").unwrap();
        let d2 = c.create_deck("D2").unwrap();
        let nt = c.add_stock_notetype(0).unwrap();
        c.add_note(nt.id, d1.id, &["Q1".into(), "A1".into()], &[])
            .unwrap();
        let ids = c.deck_card_ids(d1.id, false).unwrap();
        (d1.id, d2.id, ids[0])
    };

    // 1. Bury -> restart -> undo
    {
        let c = db.open(clock.clone());
        clock.advance_ms(100);
        c.bury_cards(&[card_id]).unwrap();
        assert!(c.storage().card_queue(card_id).unwrap().unwrap() < 0);
    }
    {
        let c = db.open(clock.clone());
        clock.advance_ms(100);
        assert!(matches!(
            c.undo().unwrap(),
            Some(UndoAction::BuryCards { count: 1 })
        ));
        assert_eq!(c.storage().card_queue(card_id).unwrap(), Some(0));
    }

    // 2. Suspend -> unsuspend -> restart -> undo unsuspend -> undo suspend
    {
        let c = db.open(clock.clone());
        clock.advance_ms(100);
        c.suspend_cards(&[card_id]).unwrap();
        clock.advance_ms(100);
        c.unsuspend_cards(&[card_id]).unwrap();
    }
    {
        let c = db.open(clock.clone());
        clock.advance_ms(100);
        assert!(matches!(
            c.undo().unwrap(),
            Some(UndoAction::UnsuspendCards { count: 1 })
        ));
        assert_eq!(c.storage().card_queue(card_id).unwrap(), Some(-1));
        clock.advance_ms(100);
        assert!(matches!(
            c.undo().unwrap(),
            Some(UndoAction::SuspendCards { count: 1 })
        ));
        assert_eq!(c.storage().card_queue(card_id).unwrap(), Some(0));
    }

    // 3. Flag, move, set_due_date, reposition -> restart -> undo each
    {
        let c = db.open(clock.clone());
        clock.advance_ms(100);
        c.set_card_flag(&[card_id], 4).unwrap();
        clock.advance_ms(100);
        c.move_cards_to_deck(&[card_id], d2_id).unwrap();
        clock.advance_ms(100);
        c.reposition_new_cards(&[card_id], 42, 1, false, false)
            .unwrap();
        clock.advance_ms(100);
        c.set_due_date(&[card_id], "5").unwrap();
    }
    {
        let c = db.open(clock.clone());
        clock.advance_ms(100);
        assert!(matches!(
            c.undo().unwrap(),
            Some(UndoAction::SetDueDate { count: 1 })
        ));
        let card = c.study_card(card_id).unwrap().unwrap();
        assert_eq!(card.state.phase, CardPhase::New);
        assert_eq!(card.due, 42);

        clock.advance_ms(100);
        assert!(matches!(
            c.undo().unwrap(),
            Some(UndoAction::RepositionCards { count: 1 })
        ));

        clock.advance_ms(100);
        assert!(matches!(
            c.undo().unwrap(),
            Some(UndoAction::MoveCards { count: 1 })
        ));
        assert_eq!(c.study_card(card_id).unwrap().unwrap().deck_id, d1_id);

        clock.advance_ms(100);
        assert!(matches!(
            c.undo().unwrap(),
            Some(UndoAction::SetCardFlag { count: 1 })
        ));
        assert_eq!(c.study_card(card_id).unwrap().unwrap().render.flag, 0);
    }
}

#[test]
fn feat_undo_2_forget_and_reset_deck_progress_persist_across_restart() {
    let db = TempDb::new("forget-reset");
    let clock = Arc::new(TestClock::new(T0));
    let (deck_id, card_id) = {
        let c = db.open(clock.clone());
        let deck = c.create_deck("ResetMe").unwrap();
        let nt = c.add_stock_notetype(0).unwrap();
        c.add_note(nt.id, deck.id, &["Q".into(), "A".into()], &[])
            .unwrap();
        let cid = c.deck_card_ids(deck.id, false).unwrap()[0];
        clock.advance_ms(100);
        c.answer_card(cid, Rating::Easy, 500).unwrap();
        c.increase_today_new_limit(deck.id, 3).unwrap();
        clock.advance_ms(100);
        c.forget_cards(&[cid], true).unwrap();
        (deck.id, cid)
    };

    {
        let c = db.open(clock.clone());
        clock.advance_ms(100);
        assert!(matches!(
            c.undo().unwrap(),
            Some(UndoAction::ForgetCards { count: 1 })
        ));
        assert_eq!(
            c.study_card(card_id).unwrap().unwrap().state.phase,
            CardPhase::Review
        );
        clock.advance_ms(100);
        c.reset_deck_progress(deck_id).unwrap();
        assert_eq!(
            c.study_card(card_id).unwrap().unwrap().state.phase,
            CardPhase::New
        );
        assert_eq!(c.get_today_extra_new(deck_id).unwrap(), 0);
        assert_eq!(c.progress_summary().unwrap().total_xp, 0);
    }

    {
        let c = db.open(clock);
        assert!(matches!(
            c.undo().unwrap(),
            Some(UndoAction::ResetDeckProgress { count: 1, .. })
        ));
        assert_eq!(
            c.study_card(card_id).unwrap().unwrap().state.phase,
            CardPhase::Review
        );
        assert_eq!(c.get_today_extra_new(deck_id).unwrap(), 3);
        assert!(c.progress_summary().unwrap().total_xp > 0);
    }
}

#[test]
fn feat_undo_2_decks_and_options_persist_across_restart() {
    let db = TempDb::new("decks");
    let clock = Arc::new(TestClock::new(T0));
    let deck_id = {
        let c = db.open(clock.clone());
        let d = c.create_deck("Lang::Arabic").unwrap();
        clock.advance_ms(100);
        c.set_deck_options(d.id, 12, 80).unwrap();
        clock.advance_ms(100);
        c.increase_today_new_limit(d.id, 5).unwrap();
        clock.advance_ms(100);
        c.rename_deck(d.id, "Lang::Iraqi").unwrap();
        let nt = c.add_stock_notetype(0).unwrap();
        c.add_note(nt.id, d.id, &["Salam".into(), "Peace".into()], &[])
            .unwrap();
        clock.advance_ms(100);
        c.remove_deck(d.id).unwrap();
        d.id
    };

    let c = db.open(clock);
    // Undo delete deck
    assert!(matches!(
        c.undo().unwrap(),
        Some(UndoAction::DeleteDeck { .. })
    ));
    assert!(c.storage().deck_by_id(deck_id).unwrap().is_some());
    assert_eq!(c.deck_card_ids(deck_id, false).unwrap().len(), 1);

    // Undo add note, then rename, then limit, then options
    assert!(matches!(
        c.undo().unwrap(),
        Some(UndoAction::AddNote { count: 1 })
    ));
    assert!(matches!(
        c.undo().unwrap(),
        Some(UndoAction::RenameDeck { .. })
    ));
    assert_eq!(
        c.storage().deck_by_id(deck_id).unwrap().unwrap().name,
        "Lang::Arabic"
    );
    assert!(matches!(
        c.undo().unwrap(),
        Some(UndoAction::IncreaseTodayLimit)
    ));
    assert_eq!(c.get_today_extra_new(deck_id).unwrap(), 0);
    assert!(matches!(
        c.undo().unwrap(),
        Some(UndoAction::ChangeDeckOptions)
    ));
    assert_eq!(c.get_deck_options(deck_id).unwrap(), (20, 200));
    assert!(matches!(
        c.undo().unwrap(),
        Some(UndoAction::CreateDeck { .. })
    ));
    assert!(c.storage().deck_by_id(deck_id).unwrap().is_none());
    assert!(c.storage().deck_by_name("Lang").unwrap().is_none());
}

#[test]
fn feat_undo_2_notes_tags_find_replace_and_change_notetype_persist_across_restart() {
    let db = TempDb::new("notes-tags");
    let clock = Arc::new(TestClock::new(T0));
    let (deck_id, nt0_name, nt1_name, note1_id, note2_id) = {
        let c = db.open(clock.clone());
        let d = c.create_deck("Notes").unwrap();
        let nt0 = c.add_stock_notetype(0).unwrap();
        let nt1 = c.add_stock_notetype(1).unwrap();
        let res = c
            .add_notes_batch(
                nt0.id,
                d.id,
                &[
                    BatchNoteInput {
                        fields: vec!["alpha".into(), "one".into()],
                        tags: vec!["t1".into()],
                    },
                    BatchNoteInput {
                        fields: vec!["beta".into(), "two".into()],
                        tags: vec!["t1".into()],
                    },
                ],
            )
            .unwrap();
        let n1 = res.note_ids[0];
        let n2 = res.note_ids[1];
        clock.advance_ms(100);
        c.update_note(n1, &["alpha-edited".into(), "one".into()], &["t1".into()])
            .unwrap();
        clock.advance_ms(100);
        c.find_replace_notes(&[n1], None, "edited", "fixed", false, false, false)
            .unwrap();
        clock.advance_ms(100);
        c.apply_quality_fixes(&[QualityNoteEdit {
            note_id: n2,
            fields: Some(vec!["beta-clean".into(), "two".into()]),
            add_tags: vec!["reviewed".into()],
        }])
        .unwrap();
        clock.advance_ms(100);
        c.bulk_add_tag(&[n1, n2], "batch-tag").unwrap();
        clock.advance_ms(100);
        c.rename_tag("batch-tag", "renamed-tag").unwrap();
        clock.advance_ms(100);
        c.change_note_type(&[n2], nt1.id, &[Some(0), Some(1)], &[(0, Some(0))])
            .unwrap();
        clock.advance_ms(100);
        c.delete_notes(&[n1]).unwrap();
        (d.id, nt0.name, nt1.name, n1, n2)
    };

    let c = db.open(clock);
    assert!(c.note_detail(note1_id).unwrap().is_none());

    // Undo DeleteNote
    assert!(matches!(
        c.undo().unwrap(),
        Some(UndoAction::DeleteNote { count: 1 })
    ));
    let n1 = c.note_detail(note1_id).unwrap().unwrap();
    assert_eq!(n1.fields[0].value, "alpha-fixed");

    // Undo ChangeNoteType
    assert!(matches!(
        c.undo().unwrap(),
        Some(UndoAction::ChangeNoteType { count: 1 })
    ));
    assert_eq!(
        c.note_detail(note2_id).unwrap().unwrap().notetype_name,
        nt0_name
    );
    assert_ne!(nt0_name, nt1_name);

    // Undo rename_tag & bulk_add_tag
    assert!(matches!(
        c.undo().unwrap(),
        Some(UndoAction::TagNotes { .. })
    ));
    assert!(c
        .note_detail(note1_id)
        .unwrap()
        .unwrap()
        .tags
        .contains(&"batch-tag".to_string()));
    assert!(matches!(
        c.undo().unwrap(),
        Some(UndoAction::TagNotes { .. })
    ));
    assert!(!c
        .note_detail(note1_id)
        .unwrap()
        .unwrap()
        .tags
        .contains(&"batch-tag".to_string()));

    // Undo QualityFixes, FindReplace, EditNote, AddNote
    assert!(matches!(
        c.undo().unwrap(),
        Some(UndoAction::QualityFixes { count: 1 })
    ));
    assert_eq!(
        c.note_detail(note2_id).unwrap().unwrap().fields[0].value,
        "beta"
    );
    assert!(matches!(
        c.undo().unwrap(),
        Some(UndoAction::FindReplace { count: 1 })
    ));
    assert_eq!(
        c.note_detail(note1_id).unwrap().unwrap().fields[0].value,
        "alpha-edited"
    );
    assert!(matches!(c.undo().unwrap(), Some(UndoAction::EditNote)));
    assert_eq!(
        c.note_detail(note1_id).unwrap().unwrap().fields[0].value,
        "alpha"
    );
    assert!(matches!(
        c.undo().unwrap(),
        Some(UndoAction::AddNote { count: 2 })
    ));
    assert!(c.deck_card_ids(deck_id, false).unwrap().is_empty());
}

#[test]
fn feat_undo_2_stale_step_after_restart_is_refused_safely_without_overwriting_row() {
    let db = TempDb::new("stale");
    let clock = Arc::new(TestClock::new(T0));
    let card_id = {
        let c = db.open(clock.clone());
        let d = c.create_deck("Stale").unwrap();
        let nt = c.add_stock_notetype(0).unwrap();
        c.add_note(nt.id, d.id, &["Q".into(), "A".into()], &[])
            .unwrap();
        let cid = c.deck_card_ids(d.id, false).unwrap()[0];
        clock.advance_ms(100);
        c.set_card_flag(&[cid], 2).unwrap();
        cid
    };

    // Simulate out-of-band change (e.g. external sync/edit) changing flag & mod_ms.
    {
        let raw = SqliteStorage::open(db.path()).unwrap();
        raw.set_card_flag(&[card_id], 6, T0 + 9_999).unwrap();
    }

    let c = db.open(clock);
    let page = c.undo_history(0);
    assert_eq!(page.items[0].status, UndoEntryStatus::Stale);
    assert!(!page.items[0].can_undo);

    let err = c.undo().unwrap_err();
    assert!(matches!(err, CoreError::UndoConflict(_)));
    assert_eq!(
        c.study_card(card_id).unwrap().unwrap().render.flag,
        6,
        "refused stale undo must leave newer card state intact"
    );
}

#[test]
fn feat_undo_2_create_deck_and_change_deck_config_persist_across_restart() {
    let db = TempDb::new("create-deck-config");
    let clock = Arc::new(TestClock::new(T0));
    let (deck_id, orig_retention, orig_steps) = {
        let c = db.open(clock.clone());
        let d = c.create_deck("Top::Leaf").unwrap();
        let mut cfg = c.get_deck_config(d.id).unwrap();
        let orig_ret = cfg.desired_retention;
        let orig_st = cfg.learning_steps_min.clone();
        cfg.desired_retention = 0.85;
        cfg.learning_steps_min = vec![3, 20];
        cfg.new_per_day = 15;
        clock.advance_ms(100);
        c.set_deck_config(&cfg).unwrap();
        (d.id, orig_ret, orig_st)
    };

    {
        let c = db.open(clock.clone());
        assert!(matches!(
            c.undo().unwrap(),
            Some(UndoAction::ChangeDeckOptions)
        ));
        let restored = c.get_deck_config(deck_id).unwrap();
        assert!((restored.desired_retention - orig_retention).abs() < 1e-6);
        assert_eq!(restored.learning_steps_min, orig_steps);
        assert_eq!(restored.new_per_day, 20);
    }

    {
        let c = db.open(clock);
        assert!(matches!(
            c.undo().unwrap(),
            Some(UndoAction::CreateDeck { .. })
        ));
        assert!(c.storage().deck_by_id(deck_id).unwrap().is_none());
        assert!(c.storage().deck_by_name("Top").unwrap().is_none());
    }
}

#[test]
fn feat_undo_2_unbury_cards_and_postpone_cards_persist_across_restart() {
    let db = TempDb::new("unbury-postpone");
    let clock = Arc::new(TestClock::new(T0));
    let (deck_id, card_id) = {
        let c = db.open(clock.clone());
        let d = c.create_deck("StudyOps").unwrap();
        let nt = c.add_stock_notetype(0).unwrap();
        c.add_note(nt.id, d.id, &["Q1".into(), "A1".into()], &[])
            .unwrap();
        let cid = c.deck_card_ids(d.id, false).unwrap()[0];
        clock.advance_ms(100);
        c.bury_cards(&[cid]).unwrap();
        assert_eq!(c.storage().card_queue(cid).unwrap(), Some(-3));
        clock.advance_ms(100);
        c.unbury_cards(&[cid]).unwrap();
        assert_eq!(c.storage().card_queue(cid).unwrap(), Some(0));
        (d.id, cid)
    };

    {
        let c = db.open(clock.clone());
        assert!(matches!(
            c.undo().unwrap(),
            Some(UndoAction::UnburyCards { count: 1 })
        ));
        assert_eq!(c.storage().card_queue(card_id).unwrap(), Some(-3));
        // Undo BuryCards too so card returns active before testing PostponeCards.
        clock.advance_ms(100);
        assert!(matches!(
            c.undo().unwrap(),
            Some(UndoAction::BuryCards { count: 1 })
        ));
        assert_eq!(c.storage().card_queue(card_id).unwrap(), Some(0));

        clock.advance_ms(100);
        c.postpone_cards(&[card_id], PostponeTarget::Minutes { minutes: 25 })
            .unwrap();
        assert!(c.storage().is_card_snoozed(card_id, T0 + 300).unwrap());
        assert!(c.next_card(deck_id).unwrap().is_none());
    }

    {
        let c = db.open(clock);
        assert!(matches!(
            c.undo().unwrap(),
            Some(UndoAction::PostponeCards { count: 1 })
        ));
        assert!(!c.storage().is_card_snoozed(card_id, T0 + 300).unwrap());
        assert_eq!(c.next_card(deck_id).unwrap().unwrap().id, card_id);
    }
}

#[test]
fn feat_undo_2_single_add_note_bulk_remove_and_delete_tag_persist_across_restart() {
    let db = TempDb::new("note-tag-single");
    let clock = Arc::new(TestClock::new(T0));
    let (deck_id, note_id) = {
        let c = db.open(clock.clone());
        let d = c.create_deck("SingleNote").unwrap();
        let nt = c.add_stock_notetype(0).unwrap();
        let nid = c
            .add_note(
                nt.id,
                d.id,
                &["Front".into(), "Back".into()],
                &["alpha".into(), "beta".into()],
            )
            .unwrap()
            .note_id;
        clock.advance_ms(100);
        c.bulk_remove_tag(&[nid], "alpha").unwrap();
        clock.advance_ms(100);
        c.delete_tag("beta").unwrap();
        (d.id, nid)
    };

    let c = db.open(clock);
    assert!(c.note_detail(note_id).unwrap().unwrap().tags.is_empty());

    assert!(matches!(
        c.undo().unwrap(),
        Some(UndoAction::TagNotes { count: 1 })
    ));
    assert_eq!(
        c.note_detail(note_id).unwrap().unwrap().tags,
        vec!["beta".to_string()]
    );

    assert!(matches!(
        c.undo().unwrap(),
        Some(UndoAction::TagNotes { count: 1 })
    ));
    assert_eq!(
        c.note_detail(note_id).unwrap().unwrap().tags,
        vec!["alpha".to_string(), "beta".to_string()]
    );

    assert!(matches!(
        c.undo().unwrap(),
        Some(UndoAction::AddNote { count: 1 })
    ));
    assert!(c.note_detail(note_id).unwrap().is_none());
    assert!(c.deck_card_ids(deck_id, false).unwrap().is_empty());
}

#[test]
fn feat_undo_2_multi_step_history_status_and_oob_between_steps_stay_accurate() {
    let db = TempDb::new("stack-and-oob");
    let clock = Arc::new(TestClock::new(T0));
    let (clean_cid, oob_cid) = {
        let c = db.open(clock.clone());
        let d = c.create_deck("Stack").unwrap();
        let nt = c.add_stock_notetype(0).unwrap();
        c.add_note(nt.id, d.id, &["Clean".into(), "A".into()], &[])
            .unwrap();
        c.add_note(nt.id, d.id, &["OOB".into(), "B".into()], &[])
            .unwrap();
        let cids = c.deck_card_ids(d.id, false).unwrap();
        let (clean_cid, oob_cid) = (cids[0], cids[1]);

        // Clean card: two sequential steps on the same card.
        clock.advance_ms(100);
        c.set_card_flag(&[clean_cid], 3).unwrap();
        clock.advance_ms(100);
        c.answer_card(clean_cid, Rating::Good, 300).unwrap();

        // OOB card: step 1 -> out-of-band raw SQLite write -> step 2.
        clock.advance_ms(100);
        c.set_card_flag(&[oob_cid], 1).unwrap();
        {
            let raw = SqliteStorage::open(db.path()).unwrap();
            raw.set_card_flag(&[oob_cid], 6, T0 + 350).unwrap();
        }
        clock.advance_ms(100);
        c.answer_card(oob_cid, Rating::Good, 300).unwrap();
        (clean_cid, oob_cid)
    };

    let c = db.open(clock.clone());
    // History shows newest Undoable, older steps BlockedByNewer (not prematurely Stale).
    let page = c.undo_history(0);
    assert_eq!(page.items[0].status, UndoEntryStatus::Undoable);
    assert_eq!(page.items[1].status, UndoEntryStatus::BlockedByNewer);
    assert_eq!(page.items[2].status, UndoEntryStatus::BlockedByNewer);
    assert_eq!(page.items[3].status, UndoEntryStatus::BlockedByNewer);

    // OOB card's step 2 undoes cleanly, restoring flag 6; step 1 stays stale and refuses.
    clock.advance_ms(100);
    assert_eq!(c.undo().unwrap(), Some(UndoAction::AnswerCard));
    assert_eq!(c.study_card(oob_cid).unwrap().unwrap().render.flag, 6);
    assert!(matches!(c.undo().unwrap_err(), CoreError::UndoConflict(_)));
    assert_eq!(c.study_card(oob_cid).unwrap().unwrap().render.flag, 6);

    // Clean card's two stacked steps via entry_id still undo sequentially via rebase.
    let newest_id = c
        .undo_history(0)
        .items
        .iter()
        .find(|i| i.can_undo)
        .unwrap()
        .id;
    assert_eq!(
        c.undo_entry(Some(newest_id)).unwrap(),
        Some(UndoAction::AnswerCard)
    );
    let next_id = c
        .undo_history(0)
        .items
        .iter()
        .find(|i| i.can_undo)
        .unwrap()
        .id;
    assert_eq!(
        c.undo_entry(Some(next_id)).unwrap(),
        Some(UndoAction::SetCardFlag { count: 1 })
    );
    assert_eq!(c.study_card(clean_cid).unwrap().unwrap().render.flag, 0);
}
