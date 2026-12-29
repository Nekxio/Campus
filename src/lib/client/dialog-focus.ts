// Bits UI can focus the first field with preventScroll even below a tall heading.
export function revealDialogFocus(panel: HTMLElement) {
	function reveal() {
		const field = panel.ownerDocument.activeElement;
		if (!(field instanceof HTMLElement) || field === panel || !panel.contains(field)) return;
		const bounds = panel.getBoundingClientRect();
		const target = field.getBoundingClientRect();
		if (target.top >= bounds.bottom || target.bottom <= bounds.top) {
			field.scrollIntoView({ block: 'center', inline: 'nearest', behavior: 'instant' });
		}
	}

	const observer = new ResizeObserver(reveal);
	observer.observe(panel);
	const header = panel.querySelector(':scope > [data-slot$="-header"]');
	if (header) observer.observe(header);
	panel.addEventListener('focusin', reveal);
	return () => {
		panel.removeEventListener('focusin', reveal);
		observer.disconnect();
	};
}
