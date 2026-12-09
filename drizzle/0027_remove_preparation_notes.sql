-- Keep empty keys for compatibility with workers still serving the previous release.
UPDATE module
SET preparation = json_set(preparation, '$.framing', '', '$.nextSteps', '')
WHERE json_extract(preparation, '$.framing') IS NOT '' OR json_extract(preparation, '$.nextSteps') IS NOT '';
--> statement-breakpoint
UPDATE teaching_context
SET preparation = json_set(preparation, '$.framing', '', '$.nextSteps', '')
WHERE json_extract(preparation, '$.framing') IS NOT '' OR json_extract(preparation, '$.nextSteps') IS NOT '';
--> statement-breakpoint
CREATE TRIGGER module_clear_preparation_notes_on_insert
AFTER INSERT ON module
WHEN json_extract(NEW.preparation, '$.framing') IS NOT '' OR json_extract(NEW.preparation, '$.nextSteps') IS NOT ''
BEGIN
 UPDATE module SET preparation = json_set(NEW.preparation, '$.framing', '', '$.nextSteps', '') WHERE id = NEW.id;
END;
--> statement-breakpoint
CREATE TRIGGER module_clear_preparation_notes_on_update
AFTER UPDATE OF preparation ON module
WHEN json_extract(NEW.preparation, '$.framing') IS NOT '' OR json_extract(NEW.preparation, '$.nextSteps') IS NOT ''
BEGIN
 UPDATE module SET preparation = json_set(NEW.preparation, '$.framing', '', '$.nextSteps', '') WHERE id = NEW.id;
END;
--> statement-breakpoint
CREATE TRIGGER context_clear_preparation_notes_on_insert
AFTER INSERT ON teaching_context
WHEN json_extract(NEW.preparation, '$.framing') IS NOT '' OR json_extract(NEW.preparation, '$.nextSteps') IS NOT ''
BEGIN
 UPDATE teaching_context SET preparation = json_set(NEW.preparation, '$.framing', '', '$.nextSteps', '') WHERE id = NEW.id;
END;
--> statement-breakpoint
CREATE TRIGGER context_clear_preparation_notes_on_update
AFTER UPDATE OF preparation ON teaching_context
WHEN json_extract(NEW.preparation, '$.framing') IS NOT '' OR json_extract(NEW.preparation, '$.nextSteps') IS NOT ''
BEGIN
 UPDATE teaching_context SET preparation = json_set(NEW.preparation, '$.framing', '', '$.nextSteps', '') WHERE id = NEW.id;
END;
