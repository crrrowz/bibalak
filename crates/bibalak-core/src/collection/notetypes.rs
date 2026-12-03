use crate::error::{CoreError, CoreResult};
use crate::events::{DomainEvent, EventSink};
use crate::ipc::{
    FieldOptions, FieldRemoveWarning, FieldSummary, NotetypeDetail, NotetypeSummary,
    TemplateSummary,
};
use crate::model::Notetype;
use crate::notetype_preset::{
    classify_notetype_origin, compile_preset, is_image_occlusion_config, lint_templates,
    CompiledTemplate, EditorMode, NotetypePreset, TemplateLintHint,
};
use crate::Collection;

/// Compiled template, CSS, and sample field values prepared for read-only
/// preset preview rendering (`preview_notetype_preset`).
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct PreparedPresetPreview {
    pub notetype_name: String,
    pub is_cloze: bool,
    pub template: CompiledTemplate,
    pub css: String,
    pub fields: Vec<(String, String)>,
}

fn unique_notetype_name(existing: &[Notetype], base_name: &str) -> String {
    let mut final_name = base_name.to_string();
    let mut counter = 2;
    while existing
        .iter()
        .any(|nt| nt.name.eq_ignore_ascii_case(&final_name))
    {
        final_name = format!("{base_name} {counter}");
        counter += 1;
    }
    final_name
}

impl Collection {
    /// All note types with their ordered field names, note/deck counts, and origin group.
    pub fn list_notetypes(&self) -> CoreResult<Vec<NotetypeSummary>> {
        let notetypes = self.storage.list_notetypes()?;
        let deck_counts = self.storage.deck_counts_by_notetype()?;
        let mut result = Vec::with_capacity(notetypes.len());
        for nt in notetypes {
            let fields = self.storage.fields_for_notetype(nt.id)?;
            let templates = self.storage.templates_for_notetype(nt.id)?;
            let note_count = self.storage.note_count_for_notetype(nt.id)?;
            let deck_count = deck_counts.get(&nt.id).copied().unwrap_or(0);
            let field_summaries: Vec<FieldSummary> = fields
                .iter()
                .map(|f| FieldSummary {
                    ord: f.ord,
                    name: f.name.clone(),
                    options: FieldOptions::default(),
                })
                .collect();
            let template_summaries: Vec<TemplateSummary> = templates
                .iter()
                .map(|t| TemplateSummary {
                    ord: t.ord,
                    name: t.name.clone(),
                    qfmt: t.qfmt.clone(),
                    afmt: t.afmt.clone(),
                })
                .collect();
            let origin = classify_notetype_origin(
                nt.kind,
                &field_summaries,
                &template_summaries,
                &nt.config_json,
            );
            let is_image_occlusion =
                (nt.kind == 1 && is_image_occlusion_config(&nt.config_json)).then_some(true);
            result.push(NotetypeSummary {
                id: nt.id,
                name: nt.name,
                kind: nt.kind,
                is_image_occlusion,
                field_names: fields.into_iter().map(|f| f.name).collect(),
                note_count,
                deck_count,
                origin,
            });
        }
        Ok(result)
    }

    pub fn get_notetype_detail(&self, notetype_id: i64) -> CoreResult<Option<NotetypeDetail>> {
        self.storage.get_notetype_detail(notetype_id)
    }

    pub fn create_notetype(&self, name: &str, kind: i64) -> CoreResult<NotetypeDetail> {
        let name = name.trim();
        if name.is_empty() {
            return Err(CoreError::Invalid("note type name is empty".into()));
        }
        let existing = self.storage.list_notetypes()?;
        let final_name = unique_notetype_name(&existing, name);
        let id = self
            .storage
            .create_notetype(&final_name, kind, self.clock.now_ms())?;
        self.events.emit(DomainEvent::SchemaChanged);
        self.storage
            .get_notetype_detail(id)?
            .ok_or_else(|| CoreError::NotFound(format!("notetype {id}")))
    }

    pub fn delete_notetype(&self, notetype_id: i64) -> CoreResult<()> {
        self.storage
            .delete_notetype(notetype_id, self.clock.now_ms())?;
        self.events.emit(DomainEvent::SchemaChanged);
        Ok(())
    }

    pub fn rename_notetype(&self, notetype_id: i64, name: &str) -> CoreResult<()> {
        let name = name.trim();
        if name.is_empty() {
            return Err(CoreError::Invalid("note type name is empty".into()));
        }
        self.storage
            .rename_notetype(notetype_id, name, self.clock.now_ms())?;
        self.events.emit(DomainEvent::SchemaChanged);
        Ok(())
    }

    pub fn stock_notetype_names(&self) -> Vec<&'static str> {
        self.storage.stock_notetype_names()
    }

    pub fn add_stock_notetype(&self, index: usize) -> CoreResult<NotetypeDetail> {
        let id = self
            .storage
            .add_stock_notetype(index, self.clock.now_ms())?;
        self.events.emit(DomainEvent::SchemaChanged);
        self.storage
            .get_notetype_detail(id)?
            .ok_or_else(|| CoreError::NotFound(format!("notetype {id}")))
    }

    pub fn save_notetype_css(&self, notetype_id: i64, css: &str) -> CoreResult<()> {
        self.storage
            .save_notetype_css(notetype_id, css, self.clock.now_ms())?;
        self.events.emit(DomainEvent::SchemaChanged);
        Ok(())
    }

    pub fn add_field(&self, notetype_id: i64, name: &str) -> CoreResult<()> {
        let name = name.trim();
        if name.is_empty() {
            return Err(CoreError::Invalid("field name is empty".into()));
        }
        self.storage
            .add_field(notetype_id, name, self.clock.now_ms())?;
        self.events.emit(DomainEvent::SchemaChanged);
        Ok(())
    }

    pub fn check_field_remove(&self, notetype_id: i64, ord: i64) -> CoreResult<FieldRemoveWarning> {
        self.storage.check_field_remove(notetype_id, ord)
    }

    pub fn remove_field(&self, notetype_id: i64, ord: i64) -> CoreResult<()> {
        self.storage
            .remove_field(notetype_id, ord, self.clock.now_ms())?;
        self.events.emit(DomainEvent::SchemaChanged);
        Ok(())
    }

    pub fn rename_field(&self, notetype_id: i64, ord: i64, name: &str) -> CoreResult<()> {
        let name = name.trim();
        if name.is_empty() {
            return Err(CoreError::Invalid("field name is empty".into()));
        }
        self.storage
            .rename_field(notetype_id, ord, name, self.clock.now_ms())?;
        self.events.emit(DomainEvent::SchemaChanged);
        Ok(())
    }

    pub fn reorder_fields(&self, notetype_id: i64, new_order: Vec<i64>) -> CoreResult<()> {
        self.storage
            .reorder_fields(notetype_id, &new_order, self.clock.now_ms())?;
        self.events.emit(DomainEvent::SchemaChanged);
        Ok(())
    }

    pub fn save_field_options(
        &self,
        notetype_id: i64,
        ord: i64,
        options: FieldOptions,
    ) -> CoreResult<()> {
        self.storage
            .save_field_options(notetype_id, ord, &options, self.clock.now_ms())?;
        self.events.emit(DomainEvent::SchemaChanged);
        Ok(())
    }

    pub fn set_sort_field(&self, notetype_id: i64, ord: i64) -> CoreResult<()> {
        self.storage
            .set_sort_field(notetype_id, ord, self.clock.now_ms())?;
        self.events.emit(DomainEvent::SchemaChanged);
        Ok(())
    }

    pub fn duplicate_notetype(
        &self,
        notetype_id: i64,
        copy_name_base: &str,
    ) -> CoreResult<NotetypeDetail> {
        let base = copy_name_base.trim();
        let existing = self.storage.list_notetypes()?;
        let fallback;
        let base_name = if base.is_empty() {
            let orig = existing
                .iter()
                .find(|nt| nt.id == notetype_id)
                .ok_or_else(|| CoreError::NotFound(format!("notetype {notetype_id}")))?;
            fallback = format!("{} copy", orig.name);
            fallback.as_str()
        } else {
            base
        };
        let final_name = unique_notetype_name(&existing, base_name);
        let id = self
            .storage
            .duplicate_notetype(notetype_id, &final_name, self.clock.now_ms())?;
        self.events.emit(DomainEvent::SchemaChanged);
        self.storage
            .get_notetype_detail(id)?
            .ok_or_else(|| CoreError::NotFound(format!("notetype {id}")))
    }

    pub fn add_template(
        &self,
        notetype_id: i64,
        name: &str,
        qfmt: &str,
        afmt: &str,
    ) -> CoreResult<()> {
        self.storage
            .add_template(notetype_id, name, qfmt, afmt, self.clock.now_ms())?;
        self.events.emit(DomainEvent::SchemaChanged);
        Ok(())
    }

    pub fn check_template_remove(&self, notetype_id: i64, ord: i64) -> CoreResult<u32> {
        self.storage.check_template_remove(notetype_id, ord)
    }

    pub fn remove_template(&self, notetype_id: i64, ord: i64) -> CoreResult<()> {
        self.storage
            .remove_template(notetype_id, ord, self.clock.now_ms())?;
        self.events.emit(DomainEvent::SchemaChanged);
        Ok(())
    }

    pub fn save_template(
        &self,
        notetype_id: i64,
        ord: i64,
        name: &str,
        qfmt: &str,
        afmt: &str,
    ) -> CoreResult<()> {
        self.storage
            .save_template(notetype_id, ord, name, qfmt, afmt, self.clock.now_ms())?;
        self.events.emit(DomainEvent::SchemaChanged);
        Ok(())
    }

    /// Save a note type's preset configuration. In `Simple` mode, compiles the
    /// preset against the current fields and updates `kind`, `templates`, and
    /// `css` in the same transaction. In `Advanced` mode, persists only
    /// `keepsakePreset` without touching existing templates or CSS.
    pub fn save_notetype_preset(
        &self,
        notetype_id: i64,
        mut preset: NotetypePreset,
        confirm_remove: bool,
    ) -> CoreResult<NotetypeDetail> {
        let detail = self
            .storage
            .get_notetype_detail(notetype_id)?
            .ok_or_else(|| CoreError::NotFound(format!("notetype {notetype_id}")))?;
        let compiled = if preset.mode == EditorMode::Simple {
            let out = compile_preset(&preset, &detail.fields)?;
            if out.kind != detail.kind && self.storage.note_count_for_notetype(notetype_id)? > 0 {
                return Err(CoreError::Invalid(
                    "cannot change note type kind while notes exist".into(),
                ));
            }
            if out.templates.len() < detail.templates.len() && !confirm_remove {
                return Err(CoreError::Invalid(
                    "removing card templates deletes existing cards; confirmation required".into(),
                ));
            }
            preset.compiled_digest = Some(out.compiled_digest.clone());
            Some(out)
        } else {
            None
        };
        self.storage.save_notetype_preset(
            notetype_id,
            &preset,
            compiled.as_ref(),
            confirm_remove,
            self.clock.now_ms(),
        )?;
        self.events.emit(DomainEvent::SchemaChanged);
        self.storage
            .get_notetype_detail(notetype_id)?
            .ok_or_else(|| CoreError::NotFound(format!("notetype {notetype_id}")))
    }

    /// Lint a note type's templates and CSS without network calls or DB writes.
    /// When `qfmt`/`afmt` are `Some`, lints the draft template against the note
    /// type's fields; otherwise lints all saved templates.
    pub fn lint_notetype(
        &self,
        notetype_id: i64,
        qfmt: Option<&str>,
        afmt: Option<&str>,
        css: Option<&str>,
    ) -> CoreResult<Vec<TemplateLintHint>> {
        let detail = self
            .storage
            .get_notetype_detail(notetype_id)?
            .ok_or_else(|| CoreError::NotFound(format!("notetype {notetype_id}")))?;
        let effective_css = css.unwrap_or(&detail.css);
        let draft_templates;
        let templates = if qfmt.is_some() || afmt.is_some() {
            let base = detail.templates.first();
            draft_templates = vec![TemplateSummary {
                ord: base.map(|t| t.ord).unwrap_or(0),
                name: base
                    .map(|t| t.name.clone())
                    .unwrap_or_else(|| "Card 1".into()),
                qfmt: qfmt
                    .map(str::to_string)
                    .unwrap_or_else(|| base.map(|t| t.qfmt.clone()).unwrap_or_default()),
                afmt: afmt
                    .map(str::to_string)
                    .unwrap_or_else(|| base.map(|t| t.afmt.clone()).unwrap_or_default()),
            }];
            draft_templates.as_slice()
        } else {
            detail.templates.as_slice()
        };
        Ok(lint_templates(
            detail.kind,
            &detail.fields,
            templates,
            effective_css,
        ))
    }

    /// Compile an unsaved `NotetypePreset` against `notetype_id`'s current fields
    /// and resolve sample field values (from `note_id` if provided, otherwise
    /// placeholders) without writing to storage.
    pub fn prepare_preset_preview(
        &self,
        notetype_id: i64,
        preset: &NotetypePreset,
        template_ord: i64,
        note_id: Option<i64>,
    ) -> CoreResult<PreparedPresetPreview> {
        let detail = self
            .storage
            .get_notetype_detail(notetype_id)?
            .ok_or_else(|| CoreError::NotFound(format!("notetype {notetype_id}")))?;
        let compiled = compile_preset(preset, &detail.fields)?;
        let ord = usize::try_from(template_ord)
            .map_err(|_| CoreError::NotFound(format!("template {template_ord}")))?;
        let template = compiled
            .templates
            .get(ord)
            .cloned()
            .ok_or_else(|| CoreError::NotFound(format!("template {template_ord}")))?;
        let note = match note_id {
            Some(nid) => self.storage.note_detail(nid)?,
            None => None,
        };
        let is_cloze = compiled.kind == 1;
        let cloze_slot_field = preset.slots.get("text").map(String::as_str);
        let fields = detail
            .fields
            .iter()
            .enumerate()
            .map(|(idx, f)| {
                let val = note
                    .as_ref()
                    .and_then(|n| {
                        n.fields
                            .iter()
                            .find(|nf| nf.name == f.name)
                            .or_else(|| n.fields.get(idx))
                            .map(|nf| nf.value.clone())
                    })
                    .unwrap_or_else(|| {
                        if is_cloze && (cloze_slot_field == Some(f.name.as_str()) || idx == 0) {
                            format!("Sample {{{{c1::{}}}}} text", f.name)
                        } else {
                            format!("({})", f.name)
                        }
                    });
                (f.name.clone(), val)
            })
            .collect();
        Ok(PreparedPresetPreview {
            notetype_name: detail.name,
            is_cloze,
            template,
            css: compiled.css,
            fields,
        })
    }
}

#[cfg(test)]
mod tests {
    use std::sync::Arc;

    use crate::collection::fake_storage::FakeStorage;
    use crate::ipc::NotetypeOrigin;
    use crate::model::{Field, Notetype, Template};
    use crate::notetype_preset::DEFAULT_CARD_CSS;
    use crate::{Collection, SystemClock};

    #[test]
    fn list_notetypes_populates_deck_count_and_origin_classification() {
        let fs = FakeStorage::default();
        let stock_cfg = serde_json::json!({ "css": DEFAULT_CARD_CSS }).to_string();
        let import_cfg =
            serde_json::json!({ "css": ".card { color: red; }", "keepsakeOrigin": "import" })
                .to_string();
        let legacy_import_cfg =
            serde_json::json!({ "css": ".card {}", "originalStockKind": 1 }).to_string();
        let user_cfg = serde_json::json!({ "css": ".card { color: navy; }" }).to_string();

        *fs.notetypes_list.lock().unwrap() = vec![
            Notetype {
                id: 1,
                name: "Basic".into(),
                kind: 0,
                mod_ms: 0,
                usn: 0,
                config_json: stock_cfg,
            },
            Notetype {
                id: 2,
                name: "ImportedVocab".into(),
                kind: 0,
                mod_ms: 0,
                usn: 0,
                config_json: import_cfg,
            },
            Notetype {
                id: 3,
                name: "LegacyAnkiImport".into(),
                kind: 0,
                mod_ms: 0,
                usn: 0,
                config_json: legacy_import_cfg,
            },
            Notetype {
                id: 4,
                name: "MyCustom".into(),
                kind: 0,
                mod_ms: 0,
                usn: 0,
                config_json: user_cfg,
            },
        ];

        for id in 1..=4 {
            fs.notetype_fields_map.lock().unwrap().insert(
                id,
                vec![
                    Field {
                        notetype_id: id,
                        ord: 0,
                        name: "Front".into(),
                        config_json: "{}".into(),
                    },
                    Field {
                        notetype_id: id,
                        ord: 1,
                        name: "Back".into(),
                        config_json: "{}".into(),
                    },
                ],
            );
            fs.notetype_templates_map.lock().unwrap().insert(
                id,
                vec![Template {
                    notetype_id: id,
                    ord: 0,
                    name: "Card 1".into(),
                    qfmt: "{{Front}}".into(),
                    afmt: "{{FrontSide}}<hr id=answer>{{Back}}".into(),
                    config_json: "{}".into(),
                }],
            );
        }

        fs.notetype_note_counts.lock().unwrap().insert(1, 20);
        fs.notetype_deck_counts.lock().unwrap().insert(1, 3);
        fs.notetype_deck_counts.lock().unwrap().insert(2, 1);

        let col = Collection::new(Box::new(fs), Arc::new(SystemClock)).unwrap();
        let summaries = col.list_notetypes().unwrap();
        let by_id = |id: i64| summaries.iter().find(|s| s.id == id).unwrap();

        assert_eq!(by_id(1).origin, NotetypeOrigin::Builtin);
        assert_eq!(by_id(1).deck_count, 3);
        assert_eq!(by_id(1).note_count, 20);
        assert_eq!(by_id(2).origin, NotetypeOrigin::Imported);
        assert_eq!(by_id(2).deck_count, 1);
        assert_eq!(by_id(3).origin, NotetypeOrigin::Imported);
        assert_eq!(by_id(4).origin, NotetypeOrigin::User);
        assert_eq!(by_id(4).deck_count, 0);
    }
}
