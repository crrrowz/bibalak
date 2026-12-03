//! The `Collection` aggregate — the application layer's entry point.
//!
//! It owns the [`Storage`] port, a [`Clock`], the [`EventBus`] and the
//! [`UndoLog`], and exposes use-cases (create/rename/remove deck, undo). Each
//! mutating use-case: validates input, calls storage, records an undo step, and
//! emits a domain event. The shell (Tauri) constructs it with a concrete
//! storage + clock and never reaches past these methods.

use std::sync::atomic::{AtomicI32, AtomicU8, Ordering};
use std::sync::{Arc, Mutex, MutexGuard, Once};

use crate::error::{CoreError, CoreResult};
use crate::events::{DomainEvent, EventBus, EventSink};
use crate::ipc::CollectionPrefs;
use crate::ports::{Clock, SchedulerSet, Storage};
use crate::undo::{UndoAction, UndoLog, UndoPayload, UndoStepKind, MAX_UNDO_STEP_BYTES};

mod browse;
mod decks;
mod game;
mod game_depth;
mod import_export;
pub use import_export::{collect_export_media_refs, strip_export_scheduling, PreparedExport};
mod maintenance;
mod media;
mod motivation;
mod notes;
mod notetypes;
mod productivity;
mod reminders;
mod stats;
mod study;
mod sync;

#[cfg(any(test, feature = "testkit"))]
pub mod fake_storage;
#[cfg(test)]
pub(crate) mod testkit;

pub(crate) const MS_PER_DAY: i64 = 86_400_000;

pub struct Collection {
    pub(crate) storage: Box<dyn Storage>,
    pub(crate) clock: Arc<dyn Clock>,
    pub(crate) scheduler_set: Option<Arc<dyn SchedulerSet>>,
    pub(crate) events: Arc<EventBus>,
    pub(crate) undo: Mutex<UndoLog>,
    /// Most recently undone answer's `card_id`, kept so `next_card_id` shows
    /// the undone card next (Anki `rslib/src/scheduler/answering/undo.rs`, A1-09 / F6).
    pub(crate) last_undone_card_id: Mutex<Option<i64>>,
    /// Collection creation time (ms); anchors the scheduling day-number.
    pub(crate) created_ms: i64,
    /// Local hour (0-23) at which "today" rolls over, mirroring Anki's day
    /// cutoff. Loaded from storage at construction; updated by
    /// [`Collection::set_collection_prefs`].
    pub(crate) rollover_hour: AtomicU8,
    /// Frontend's local UTC offset in minutes (`-Date#getTimezoneOffset()`),
    /// applied so the rollover hour is evaluated in local, not UTC, time. Set
    /// once at startup via [`Collection::set_local_offset_minutes`]; defaults
    /// to UTC until then.
    pub(crate) tz_offset_minutes: AtomicI32,
    /// Last day index on which unbury was executed.
    pub(crate) last_unbury_day: AtomicI32,
}

impl Collection {
    /// Build a collection over the given storage + clock. Ensures the
    /// collection row exists, loads persisted undo journal rows, and emits
    /// [`DomainEvent::CollectionOpened`].
    pub fn new(storage: Box<dyn Storage>, clock: Arc<dyn Clock>) -> CoreResult<Self> {
        let now_ms = clock.now_ms();
        let created_ms = storage.ensure_collection(now_ms)?;
        let rollover_hour = storage.get_rollover_hour()?;
        let last_unbury_day = storage.get_last_unbury_day()?.unwrap_or(i32::MIN);
        let journal_rows = storage.load_undo_journal(now_ms)?;
        let mut undo_log = UndoLog::default();
        let mut parsed_rows = Vec::with_capacity(journal_rows.len());
        for row in journal_rows {
            if let (Ok(label), Ok(payload)) = (
                serde_json::from_str::<UndoAction>(&row.label_json),
                serde_json::from_str::<UndoPayload>(&row.payload_json),
            ) {
                parsed_rows.push((row.id, label, row.card_id, row.created_ms, payload));
            }
        }
        undo_log.replace_from_persisted(parsed_rows);
        let collection = Self {
            storage,
            clock,
            scheduler_set: None,
            events: Arc::new(EventBus::new()),
            undo: Mutex::new(undo_log),
            last_undone_card_id: Mutex::new(None),
            created_ms,
            rollover_hour: AtomicU8::new(rollover_hour),
            tz_offset_minutes: AtomicI32::new(0),
            last_unbury_day: AtomicI32::new(last_unbury_day),
        };
        collection.events.emit(DomainEvent::CollectionOpened);
        Ok(collection)
    }

    /// Attach a [`SchedulerSet`] implementation so [`Collection::answer_card`]
    /// can compute scheduling outcomes and interval fuzz without `bibalak-core`
    /// depending on `bibalak-scheduler`.
    pub fn with_scheduler_set(mut self, scheduler_set: Arc<dyn SchedulerSet>) -> Self {
        self.scheduler_set = Some(scheduler_set);
        self
    }

    fn lock_undo(&self) -> MutexGuard<'_, UndoLog> {
        match self.undo.lock() {
            Ok(guard) => guard,
            Err(poisoned) => {
                static LOGGED_UNDO_POISON: Once = Once::new();
                LOGGED_UNDO_POISON.call_once(|| {
                    eprintln!("keepsake: undo mutex poisoned; recovering inner log");
                });
                poisoned.into_inner()
            }
        }
    }

    /// Borrow the underlying storage port (used by outer adapters such as
    /// `MediaStore` to inspect or rewrite note references).
    pub fn storage(&self) -> &dyn Storage {
        self.storage.as_ref()
    }

    /// Day index of `ms` in local time, in units of whole days since the
    /// rollover hour last passed — i.e. bucketing `ms` into rollover-aligned
    /// days rather than calendar/UTC days.
    pub(crate) fn local_day_index(&self, ms: i64) -> i64 {
        crate::progress::created_epoch_day(
            ms,
            self.tz_offset_minutes.load(Ordering::Relaxed),
            self.rollover_hour.load(Ordering::Relaxed),
        )
    }

    /// Today's day-number (days since collection creation), aligned to the
    /// configured local rollover hour.
    pub fn today(&self) -> i32 {
        (self.local_day_index(self.clock.now_ms()) - self.local_day_index(self.created_ms)) as i32
    }

    /// Start instant (epoch ms) of day 0 (the rollover-aligned creation day),
    /// matching Anki's `col.crt` convention.
    pub(crate) fn day_zero_start_ms(&self) -> i64 {
        let tz_off_ms = i64::from(self.tz_offset_minutes.load(Ordering::Relaxed)) * 60_000;
        let rollover_ms = i64::from(self.rollover_hour.load(Ordering::Relaxed)) * 3_600_000;
        self.local_day_index(self.created_ms) * MS_PER_DAY + rollover_ms - tz_off_ms
    }

    /// Start of today in ms (UTC) — the most recent local rollover instant.
    pub(crate) fn today_start_ms(&self) -> i64 {
        self.today_end_ms() - MS_PER_DAY
    }

    /// Start of tomorrow in ms (UTC) — used as the learning-card gate for today's session.
    pub(crate) fn today_end_ms(&self) -> i64 {
        let tz_off_ms = i64::from(self.tz_offset_minutes.load(Ordering::Relaxed)) * 60_000;
        let rollover_ms = i64::from(self.rollover_hour.load(Ordering::Relaxed)) * 3_600_000;
        let next_local_day = self.local_day_index(self.clock.now_ms()) + 1;
        next_local_day * MS_PER_DAY + rollover_ms - tz_off_ms
    }

    /// Current day-rollover and privacy preferences.
    pub fn get_collection_prefs(&self) -> CoreResult<CollectionPrefs> {
        let remote_images_policy = self.storage.get_remote_images_policy()?;
        Ok(CollectionPrefs {
            rollover_hour: self.rollover_hour.load(Ordering::Relaxed),
            remote_images_policy: Some(remote_images_policy),
        })
    }

    /// Persist collection preferences (rollover hour and optional remote-images policy).
    pub fn set_collection_prefs(&self, prefs: &CollectionPrefs) -> CoreResult<()> {
        if prefs.rollover_hour > 23 {
            return Err(CoreError::Invalid("rollover hour must be 0-23".into()));
        }
        let now_ms = self.now_ms();
        self.storage
            .set_rollover_hour(prefs.rollover_hour, now_ms)?;
        if let Some(policy) = prefs.remote_images_policy {
            self.storage.set_remote_images_policy(policy, now_ms)?;
        }
        self.rollover_hour
            .store(prefs.rollover_hour, Ordering::Relaxed);
        let _ = self.maybe_unbury_day_rollover()?;
        self.events.emit(DomainEvent::SchemaChanged);
        Ok(())
    }

    /// Record the frontend's local UTC offset (minutes, `-Date#getTimezoneOffset()`)
    /// so the rollover hour is evaluated in local rather than UTC time.
    /// Desktop-only; the shell calls this once at startup.
    pub fn set_local_offset_minutes(&self, minutes: i32) {
        self.tz_offset_minutes.store(minutes, Ordering::Relaxed);
    }

    /// Current wall-clock time in ms (from the injected clock).
    pub fn now_ms(&self) -> i64 {
        self.clock.now_ms()
    }

    /// `root` plus every deck nested under it (transitively), via `parent_id`.
    pub(crate) fn deck_and_descendants(&self, root: i64) -> CoreResult<Vec<i64>> {
        let decks = self.storage.list_decks()?;
        let mut children: std::collections::HashMap<i64, Vec<i64>> =
            std::collections::HashMap::new();
        for d in &decks {
            if let Some(p) = d.parent_id {
                children.entry(p).or_default().push(d.id);
            }
        }
        let mut ids = vec![root];
        let mut stack = vec![root];
        while let Some(id) = stack.pop() {
            if let Some(kids) = children.get(&id) {
                for &k in kids {
                    ids.push(k);
                    stack.push(k);
                }
            }
        }
        Ok(ids)
    }

    /// Shared handle to the event bus, for wiring external subscribers
    /// (e.g. the Tauri → webview bridge).
    pub fn events(&self) -> Arc<EventBus> {
        self.events.clone()
    }

    pub fn schema_version(&self) -> CoreResult<i64> {
        self.storage.schema_version()
    }

    /// Next undoable operation, if any (skips entries already known to be stale).
    pub fn undo_status(&self) -> Option<UndoAction> {
        loop {
            let candidate = {
                let log = self.lock_undo();
                let id = log.newest_undoable_id()?;
                let step = log.get_by_id(id)?;
                (id, step.label.clone(), step.persisted_payload().cloned())
            };
            let (id, label, payload) = candidate;
            if let Some(p) = payload {
                if self.storage.is_undo_payload_stale(&p).unwrap_or(false) {
                    self.lock_undo().mark_stale_by_id(id);
                    continue;
                }
            }
            return Some(label);
        }
    }

    /// Paged newest-first list of undo operations (20 per page).
    pub fn undo_history(&self, page: u32) -> crate::undo::UndoHistoryPage {
        let mut log = self.lock_undo();
        log.history_checked(page, crate::undo::UNDO_HISTORY_PAGE_SIZE, |payload| {
            self.storage.is_undo_payload_stale(payload).unwrap_or(false)
        })
    }

    /// Undo the top-of-stack operation; returns the action that was undone.
    /// Refuses with [`CoreError::UndoConflict`] if the top entry is stale.
    pub fn undo(&self) -> CoreResult<Option<UndoAction>> {
        let top = {
            let log = self.lock_undo();
            log.back().map(|s| (s.id, s.stale))
        };
        match top {
            None => Ok(None),
            Some((_, true)) => Err(CoreError::UndoConflict("changed since".into())),
            Some((id, false)) => self.execute_undo_by_id(id),
        }
    }

    /// Undo a specific history entry by `entry_id` (must be the newest non-stale
    /// entry), or the top entry when `entry_id` is `None`.
    pub fn undo_entry(&self, entry_id: Option<i64>) -> CoreResult<Option<UndoAction>> {
        let Some(target_id) = entry_id else {
            return self.undo();
        };
        let newest_id = {
            let mut log = self.lock_undo();
            while let Some(id) = log.newest_undoable_id() {
                let payload = log
                    .get_by_id(id)
                    .and_then(|s| s.persisted_payload().cloned());
                if let Some(p) = payload {
                    if self.storage.is_undo_payload_stale(&p).unwrap_or(false) {
                        log.mark_stale_by_id(id);
                        continue;
                    }
                }
                break;
            }
            log.newest_undoable_id()
        };
        if newest_id != Some(target_id) {
            let exists_stale = self
                .lock_undo()
                .get_by_id(target_id)
                .is_some_and(|s| s.stale);
            if exists_stale {
                return Err(CoreError::UndoConflict("changed since".into()));
            }
            return Err(CoreError::Invalid(
                "only the newest undoable entry can be undone".into(),
            ));
        }
        self.execute_undo_by_id(target_id)
    }

    fn execute_undo_by_id(&self, id: i64) -> CoreResult<Option<UndoAction>> {
        enum ExecPlan {
            Persisted {
                label: UndoAction,
                card_id: Option<i64>,
                payload: Box<UndoPayload>,
            },
            Session,
        }

        let plan = {
            let log = self.lock_undo();
            let Some(step) = log.get_by_id(id) else {
                return Ok(None);
            };
            if step.stale {
                return Err(CoreError::UndoConflict("changed since".into()));
            }
            match &step.kind {
                UndoStepKind::Persisted(payload) => ExecPlan::Persisted {
                    label: step.label.clone(),
                    card_id: step.card_id,
                    payload: payload.clone(),
                },
                UndoStepKind::SessionClosure(_) => ExecPlan::Session,
            }
        };

        let now_ms = self.clock.now_ms();
        let (label, undone_card_id) = match plan {
            ExecPlan::Persisted {
                label,
                card_id,
                payload,
            } => {
                let tx_res = self.storage.with_undo_tx(&mut || {
                    self.storage.apply_undo_payload(&payload, now_ms)?;
                    if let UndoPayload::AnswerCard {
                        answer_day,
                        day_start_ms,
                        day_end_ms,
                        created_ms,
                        tz_offset,
                        rollover,
                        ..
                    } = payload.as_ref()
                    {
                        let created_day =
                            crate::progress::created_epoch_day(*created_ms, *tz_offset, *rollover);
                        let undo_today = crate::progress::day_index_for_ms(
                            now_ms,
                            *tz_offset,
                            *rollover,
                            created_day,
                        ) as i32;
                        if crate::progress::is_habit_day_reward_eligible(*answer_day, undo_today) {
                            let _ = productivity::sync_deck_linked_habits_on_storage(
                                self.storage.as_ref(),
                                *answer_day,
                                undo_today,
                                *day_start_ms,
                                *day_end_ms,
                                now_ms,
                                *tz_offset,
                                *rollover,
                                *created_ms,
                            )?;
                        }
                    }
                    self.storage.delete_undo_entry(id)?;
                    let transitions = payload.transition_rows();
                    if !transitions.is_empty() {
                        self.storage
                            .rebase_undo_journal_after_undo(id, &transitions, now_ms)?;
                    }
                    Ok(())
                });
                match tx_res {
                    Ok(()) => {
                        let transitions = payload.transition_rows();
                        let mut log = self.lock_undo();
                        log.remove_by_id(id);
                        if !transitions.is_empty() {
                            log.rebase_after_undo(id, &transitions, now_ms);
                        }
                        (label, card_id)
                    }
                    Err(CoreError::UndoConflict(msg)) => {
                        self.lock_undo().mark_stale_by_id(id);
                        return Err(CoreError::UndoConflict(msg));
                    }
                    Err(e) => return Err(e),
                }
            }
            ExecPlan::Session => {
                let Some(step) = self.lock_undo().remove_by_id(id) else {
                    return Ok(None);
                };
                let label = step.label;
                let card_id = step.card_id;
                if let UndoStepKind::SessionClosure(cb) = step.kind {
                    cb(self.storage.as_ref(), now_ms)?;
                }
                (label, card_id)
            }
        };

        self.set_last_undone_card_id(undone_card_id);
        if matches!(
            label,
            UndoAction::AnswerCard
                | UndoAction::ResetDeckProgress { .. }
                | UndoAction::CompleteTask { .. }
                | UndoAction::ReopenTask { .. }
                | UndoAction::LogHabit { .. }
        ) {
            let _ = self.reconcile_motivation(true)?;
        }
        self.events.emit(DomainEvent::SchemaChanged);
        if matches!(
            label,
            UndoAction::AnswerCard
                | UndoAction::ResetDeckProgress { .. }
                | UndoAction::CompleteTask { .. }
                | UndoAction::ReopenTask { .. }
                | UndoAction::LogHabit { .. }
        ) {
            self.events.emit(DomainEvent::GameChanged);
        }
        Ok(Some(label))
    }

    pub(crate) fn last_undone_card_id(&self) -> Option<i64> {
        match self.last_undone_card_id.lock() {
            Ok(guard) => *guard,
            Err(poisoned) => *poisoned.into_inner(),
        }
    }

    pub(crate) fn set_last_undone_card_id(&self, card_id: Option<i64>) {
        match self.last_undone_card_id.lock() {
            Ok(mut guard) => *guard = card_id,
            Err(poisoned) => *poisoned.into_inner() = card_id,
        }
    }

    /// Execute a mutation and write its persisted undo journal row in the same
    /// storage transaction. Falls back to an in-memory session-only step if
    /// serialized `payload_json` exceeds [`MAX_UNDO_STEP_BYTES`].
    pub(crate) fn run_undoable_tx<T, F>(&self, op: F) -> CoreResult<T>
    where
        F: FnMut() -> CoreResult<(T, Option<(UndoAction, Option<i64>, UndoPayload)>)>,
    {
        enum PendingRecord {
            Persisted {
                id: i64,
                label: UndoAction,
                card_id: Option<i64>,
                created_ms: i64,
                payload: UndoPayload,
            },
            SessionOversized {
                label: UndoAction,
                card_id: Option<i64>,
                created_ms: i64,
                payload: UndoPayload,
            },
        }

        let now_ms = self.clock.now_ms();
        let mut op = op;
        let mut result: Option<T> = None;
        let mut pending: Option<PendingRecord> = None;

        self.storage.with_undo_tx(&mut || {
            let (val, maybe_undo) = op()?;
            if let Some((label, card_id, payload)) = maybe_undo {
                let payload_json = serde_json::to_string(&payload)
                    .map_err(|e| CoreError::Storage(format!("serialize undo payload: {e}")))?;
                let size_bytes = payload_json.len();
                if size_bytes <= MAX_UNDO_STEP_BYTES {
                    let label_json = serde_json::to_string(&label)
                        .map_err(|e| CoreError::Storage(format!("serialize undo label: {e}")))?;
                    let id = self.storage.insert_undo_entry(
                        now_ms,
                        card_id,
                        &label_json,
                        &payload_json,
                        size_bytes as i64,
                        now_ms,
                    )?;
                    pending = Some(PendingRecord::Persisted {
                        id,
                        label,
                        card_id,
                        created_ms: now_ms,
                        payload,
                    });
                } else {
                    pending = Some(PendingRecord::SessionOversized {
                        label,
                        card_id,
                        created_ms: now_ms,
                        payload,
                    });
                }
            }
            result = Some(val);
            Ok(())
        })?;

        if let Some(rec) = pending {
            let mut log = self.lock_undo();
            match rec {
                PendingRecord::Persisted {
                    id,
                    label,
                    card_id,
                    created_ms,
                    payload,
                } => {
                    log.record_persisted(id, label, card_id, created_ms, payload);
                }
                PendingRecord::SessionOversized {
                    label,
                    card_id,
                    created_ms,
                    payload,
                } => {
                    let cb = Box::new(move |s: &dyn Storage, undo_now: i64| {
                        s.apply_undo_payload(&payload, undo_now)
                    });
                    if let Some(cid) = card_id {
                        log.record_with_card_at(label, cid, created_ms, cb);
                    } else {
                        log.record_at(label, created_ms, cb);
                    }
                }
            }
        }

        result.ok_or_else(|| CoreError::Storage("undoable transaction produced no result".into()))
    }

    pub(crate) fn record_undo(
        &self,
        label: UndoAction,
        action: impl FnOnce(&dyn Storage, i64) -> CoreResult<()> + Send + 'static,
    ) {
        self.lock_undo()
            .record_at(label, self.clock.now_ms(), Box::new(action));
    }

    #[allow(dead_code)]
    pub(crate) fn record_undo_for_card(
        &self,
        label: UndoAction,
        card_id: i64,
        action: impl FnOnce(&dyn Storage, i64) -> CoreResult<()> + Send + 'static,
    ) {
        self.lock_undo()
            .record_with_card_at(label, card_id, self.clock.now_ms(), Box::new(action));
    }

    /// Clear pending undo history (both in-memory and persisted journal) when an
    /// irreversible mutation or remote sync runs so `undo()` never silently
    /// reverses an earlier unrelated operation.
    pub(crate) fn clear_undo(&self) {
        self.lock_undo().clear();
        self.set_last_undone_card_id(None);
        let _ = self.storage.clear_undo_journal();
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::collection::fake_storage::FakeStorage;
    use crate::ports::{FixedClock, UndoStore};

    #[test]
    fn collection_new_fails_on_bad_created() {
        let storage = FakeStorage::default();
        storage
            .fail_ensure_collection
            .store(true, std::sync::atomic::Ordering::SeqCst);
        let res = Collection::new(Box::new(storage), Arc::new(FixedClock(1_000)));
        assert!(matches!(res, Err(CoreError::Storage(_))));
    }

    #[test]
    fn poisoned_lock_recovers() {
        let col = Arc::new(
            Collection::new(
                Box::new(FakeStorage::default()),
                Arc::new(FixedClock(1_000)),
            )
            .unwrap(),
        );
        let col2 = Arc::clone(&col);
        let handle = std::thread::spawn(move || {
            let _guard = col2.undo.lock().unwrap();
            panic!("intentional undo poison");
        });
        assert!(handle.join().is_err());
        assert_eq!(col.undo_status(), None);
        assert_eq!(col.undo().unwrap(), None);
    }

    #[test]
    fn feat_undo_1_oversized_payload_stays_session_only_and_loads_persisted_on_open() {
        let storage = FakeStorage::default();
        let label = serde_json::to_string(&UndoAction::CreateDeck {
            name: "Persisted".into(),
        })
        .unwrap();
        let payload = serde_json::to_string(&UndoPayload::DeleteNotes {
            removed: Default::default(),
        })
        .unwrap();
        storage
            .insert_undo_entry(1_000, None, &label, &payload, payload.len() as i64, 1_000)
            .unwrap();

        let col = Collection::new(Box::new(storage), Arc::new(FixedClock(1_000))).unwrap();
        let page0 = col.undo_history(0);
        assert_eq!(page0.total, 1);
        assert!(!page0.items[0].is_session_only);
        assert!(page0.items[0].can_undo);

        // Oversized step (> 2 MiB) falls back to session-only without failing the transaction.
        let big_name = "x".repeat(crate::undo::MAX_UNDO_STEP_BYTES + 128);
        col.run_undoable_tx(|| {
            Ok((
                (),
                Some((
                    UndoAction::CreateDeck {
                        name: "Oversized".into(),
                    },
                    None,
                    UndoPayload::RenameDeck {
                        deck_id: 999,
                        old_name: big_name.clone(),
                        created_ancestor_ids: vec![],
                        expected_mods: vec![],
                        prev_mods: vec![],
                    },
                )),
            ))
        })
        .unwrap();
        let page0 = col.undo_history(0);
        assert_eq!(page0.total, 2);
        assert!(page0.items[0].is_session_only);
        assert!(page0.items[0].can_undo);
        assert!(!page0.items[1].is_session_only);
    }
}
