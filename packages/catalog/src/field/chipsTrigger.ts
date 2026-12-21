/**
 * The box of a field trigger that shows its values as chips (MultiSelect, the popover of ChoicePicker,
 * RelationshipPicker). One line of content is exactly `--control-height` high, wrapped chips make it grow.
 *
 * A line of chips is a 1rem text line, the chip's `py-0.5` twice (one `--spacing`) and its 2 px border;
 * the trigger has a 2 px border of its own. So 1.25rem + `--spacing` is all but the trigger's padding,
 * which takes the rest of `--control-height`, at most 6 px (the default 36 px control).
 *
 * A literal string: Tailwind finds its classes by scanning the source.
 */
export const CHIPS_TRIGGER_CLASS =
  "flex min-h-control w-full items-center rounded-md border border-input bg-background px-3 py-[min(0.375rem,calc((var(--control-height)-1.25rem-var(--spacing))/2))] text-sm shadow-xs focus-visible:border-ring focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50"
