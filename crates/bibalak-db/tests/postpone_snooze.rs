use std::path::PathBuf;
use std::sync::Arc;

use bibalak_core::ipc::{PostponeMode, PostponeTarget};
use bibalak_core::ports::{StudyStore, TestClock};
use bibalak_core::scheduling::CardPhase;
use bibalak_core::undo::UndoAction;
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
            "bibalak-postpone-{tag}-{}",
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
}

impl Drop for TempDb {
    fn drop(&mut self) {
        let _ = std::fs::remove_dir_all(&self.dir);
    }
}

#[test]
fn feat_postpone_1_snooze_minutes_hours_and_restart_respects_queue_counts_and_undo() {
    let db = TempDb::new("snooze-basic");
    let clock = Arc::new(TestClock::new(T0));
    let (deck_id, card_id) = {
        let c = db.open(clock.clone());
        let d = c.create_deck("SnoozeDeck").unwrap();
        let nt = c.add_stock_notetype(0).unwrap();
        c.add_note(nt.id, d.id, &["Front".into(), "Back".into()], &[])
            .unwrap();
        let cid = c.deck_card_ids(d.id, false).unwrap()[0];

        // Snooze for 10 minutes
        let out = c
            .postpone_cards(&[cid], PostponeTarget::Minutes { minutes: 10 })
            .unwrap();
        assert_eq!(out.count, 1);
        assert_eq!(out.mode, PostponeMode::Snoozed);
        assert_eq!(out.return_at_ms, T0 + 10 * 60_000);

        // Card is excluded from study queue and due counts while snoozed
        assert!(c.next_card(d.id).unwrap().is_none());
        let (_, (new_c, _, _)) = c
            .list_decks_with_counts()
            .unwrap()
            .into_iter()
            .find(|(x, _)| x.id == d.id)
            .unwrap();
        assert_eq!(new_c, 0);
        assert!(c.storage().is_card_snoozed(cid, T0).unwrap());

        (d.id, cid)
    };

    // Reopen before expiry -> still snoozed
    clock.advance_ms(5 * 60_000);
    {
        let c = db.open(clock.clone());
        assert!(c.next_card(deck_id).unwrap().is_none());
        let (_, (new_c, _, _)) = c
            .list_decks_with_counts()
            .unwrap()
            .into_iter()
            .find(|(x, _)| x.id == deck_id)
            .unwrap();
        assert_eq!(new_c, 0);
    }

    // Advance past 10 minutes -> card becomes due automatically again
    clock.advance_ms(5 * 60_000 + 1);
    {
        let c = db.open(clock.clone());
        assert_eq!(c.next_card(deck_id).unwrap().unwrap().id, card_id);

        // Undo the snooze step across restart -> restores pre-snooze state cleanly
        assert_eq!(
            c.undo().unwrap(),
            Some(UndoAction::PostponeCards { count: 1 })
        );
        assert!(!c.storage().is_card_snoozed(card_id, T0).unwrap());
    }
}

#[test]
fn feat_postpone_1_days_preserves_new_card_type_via_snooze_and_sets_due_for_review_cards() {
    let db = TempDb::new("days-split");
    let clock = Arc::new(TestClock::new(T0));
    let c = db.open(clock.clone());
    let d = c.create_deck("Mixed").unwrap();
    let nt = c.add_stock_notetype(0).unwrap();
    c.add_note(nt.id, d.id, &["NewQ".into(), "NewA".into()], &[])
        .unwrap();
    c.add_note(nt.id, d.id, &["RevQ".into(), "RevA".into()], &[])
        .unwrap();
    let ids = c.deck_card_ids(d.id, false).unwrap();
    let new_cid = ids[0];
    let rev_cid = ids[1];

    // Graduate rev_cid into a review card (type = 2)
    c.set_due_date(&[rev_cid], "0").unwrap();
    assert_eq!(
        c.study_card(rev_cid).unwrap().unwrap().state.phase,
        CardPhase::Review
    );
    assert_eq!(
        c.study_card(new_cid).unwrap().unwrap().state.phase,
        CardPhase::New
    );

    let out = c
        .postpone_cards(&[new_cid, rev_cid], PostponeTarget::Days { days: 3 })
        .unwrap();
    assert_eq!(out.count, 2);
    assert_eq!(out.mode, PostponeMode::Days);

    // New card stays New and is held via card_snooze; Review card moves via set_due_date
    assert_eq!(
        c.study_card(new_cid).unwrap().unwrap().state.phase,
        CardPhase::New
    );
    assert!(c.storage().is_card_snoozed(new_cid, T0).unwrap());
    assert!(!c.storage().is_card_snoozed(rev_cid, T0).unwrap());
}

#[test]
fn feat_postpone_1_tomorrow_uses_user_buried_queue_and_lifecycle_ops_clear_snooze() {
    let s = SqliteStorage::open_in_memory().unwrap();
    let clock = Arc::new(TestClock::new(T0));
    let c = Collection::new(Box::new(s), clock.clone())
        .unwrap()
        .with_scheduler_set(Arc::new(DefaultSchedulerSet));
    let d = c.create_deck("Cleanup").unwrap();
    let nt = c.add_stock_notetype(0).unwrap();
    c.add_note(nt.id, d.id, &["Q1".into(), "A1".into()], &[])
        .unwrap();
    c.add_note(nt.id, d.id, &["Q2".into(), "A2".into()], &[])
        .unwrap();
    c.add_note(nt.id, d.id, &["Q3".into(), "A3".into()], &[])
        .unwrap();
    let ids = c.deck_card_ids(d.id, false).unwrap();

    // Snooze all 3 for 1 hour
    let out = c
        .postpone_cards(&ids, PostponeTarget::Hours { hours: 1 })
        .unwrap();
    assert_eq!(out.count, 3);
    for &cid in &ids {
        assert!(c.storage().is_card_snoozed(cid, T0).unwrap());
    }

    // 1. Tomorrow buries with queue = -3 (Anki UserBuried) and clears card_snooze
    let tomorrow_out = c
        .postpone_cards(&[ids[0]], PostponeTarget::Tomorrow)
        .unwrap();
    assert_eq!(tomorrow_out.mode, PostponeMode::BuriedTomorrow);
    assert_eq!(c.storage().card_queue(ids[0]).unwrap(), Some(-3));
    assert!(!c.storage().is_card_snoozed(ids[0], T0).unwrap());

    // 2. answer_card clears card_snooze
    clock.advance_ms(3_600_001);
    c.answer_card(ids[1], Rating::Good, 500).unwrap();
    assert!(!c.storage().is_card_snoozed(ids[1], T0).unwrap());

    // 3. forget_cards clears card_snooze
    c.postpone_cards(&[ids[2]], PostponeTarget::Minutes { minutes: 30 })
        .unwrap();
    assert!(c.storage().is_card_snoozed(ids[2], T0).unwrap());
    c.forget_cards(&[ids[2]], false).unwrap();
    assert!(!c.storage().is_card_snoozed(ids[2], T0).unwrap());

    // 4. reset_deck_progress clears remaining snoozes
    c.postpone_cards(&[ids[2]], PostponeTarget::Minutes { minutes: 30 })
        .unwrap();
    assert!(c.storage().is_card_snoozed(ids[2], T0).unwrap());
    c.reset_deck_progress(d.id).unwrap();
    assert!(!c.storage().is_card_snoozed(ids[2], T0).unwrap());
}

#[test]
fn feat_postpone_1_migration_v17_to_v18_swaps_bury_queue_codes_and_adds_card_snooze() {
    let dir = std::env::temp_dir().join(format!(
        "bibalak-mig-v18-{}",
        std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .map(|d| d.as_nanos())
            .unwrap_or(0)
    ));
    std::fs::create_dir_all(&dir).unwrap();
    let db_path = dir.join("v17.sqlite");

    // Create a fresh DB and rewind it cleanly to just before v18 to test the v17 -> v18 migration.
    let conn = rusqlite::Connection::open(&db_path).unwrap();
    let v18_idx = bibalak_db::schema::MIGRATIONS.len() - 1;
    for sql in &bibalak_db::schema::MIGRATIONS[..v18_idx] {
        conn.execute_batch(sql).unwrap();
    }
    conn.execute_batch(&format!("PRAGMA user_version = {v18_idx};"))
        .unwrap();
    conn.execute(
        "INSERT INTO decks (id, name, parent_id, config_id, \"mod\", usn, collapsed, is_filtered, common)
         VALUES (1, 'Default', NULL, 1, 0, 0, 0, 0, '{}')",
        [],
    )
    .ok();
    conn.execute(
        "INSERT OR IGNORE INTO deck_config (id, name, \"mod\", usn, config) VALUES (1, 'Default', 0, 0, '{}')",
        [],
    )
    .unwrap();
    conn.execute(
        "INSERT OR IGNORE INTO decks (id, name, parent_id, config_id, \"mod\", usn, collapsed, is_filtered, common)
         VALUES (1, 'Default', NULL, 1, 0, 0, 0, 0, '{}')",
        [],
    )
    .unwrap();
    conn.execute(
        "INSERT INTO notetypes (id, name, kind, \"mod\", usn, config) VALUES (1, 'Basic', 0, 0, 0, '{}')",
        [],
    )
    .unwrap();
    conn.execute(
        "INSERT INTO notes (id, guid, notetype_id, \"mod\", usn, tags, fields) VALUES (1, 'g1', 1, 0, 0, '', 'Q\x1fA')",
        [],
    )
    .unwrap();
    // Old v17 convention: manual bury = -2, sibling bury = -3.
    conn.execute(
        "INSERT INTO cards (id, note_id, deck_id, ord, \"mod\", usn, type, queue, due, interval, ease_factor, reps, lapses, remaining, original_due, original_deck_id, flags)
         VALUES (10, 1, 1, 0, 0, 0, 2, -2, 0, 1, 2500, 1, 0, 0, 0, 0, 0),
                (11, 1, 1, 1, 0, 0, 2, -3, 0, 1, 2500, 1, 0, 0, 0, 0, 0)",
        [],
    )
    .unwrap();
    drop(conn);

    // Opening with SqliteStorage applies v18 migration
    let storage = SqliteStorage::open(&db_path).unwrap();
    assert_eq!(storage.card_queue(10).unwrap(), Some(-3));
    assert_eq!(storage.card_queue(11).unwrap(), Some(-2));
    assert!(!storage.is_card_snoozed(10, T0).unwrap());

    drop(storage);
    let _ = std::fs::remove_dir_all(&dir);
}
