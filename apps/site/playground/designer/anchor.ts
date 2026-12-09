type Box = { x: number; y: number; width: number; height: number };

/** Keep a span of `size` starting at `at` inside [from, from + room]; the start wins if it can't fit */
const within = (at: number, size: number, from: number, room: number) =>
  Math.max(from, Math.min(at, from + room - size));

/**
 * Where to put a popover of `size` next to a field, in the same px as the
 * field and the `view` it must stay inside (the visible part of the bench).
 * It goes beside the field, to the right if there's room, then left, below
 * and above, and slides along that side to stay in view. It only covers the
 * field when no side has room.
 */
const anchorPopover = (
  field: Box,
  size: { width: number; height: number },
  view: Box,
  gap: number
): { x: number; y: number } => {
  const sideX = (x: number) => ({
    x,
    y: within(field.y, size.height, view.y, view.height),
  });
  const sideY = (y: number) => ({
    x: within(field.x, size.width, view.x, view.width),
    y,
  });
  const right = field.x + field.width + gap;
  const left = field.x - gap - size.width;
  const below = field.y + field.height + gap;
  const above = field.y - gap - size.height;

  const fitsX = (x: number) =>
    x >= view.x && x + size.width <= view.x + view.width;
  const fitsY = (y: number) =>
    y >= view.y && y + size.height <= view.y + view.height;

  if (fitsX(right)) return sideX(right);
  if (fitsX(left)) return sideX(left);
  if (fitsY(below)) return sideY(below);
  if (fitsY(above)) return sideY(above);
  // No side has room, or the field is out of view: stay in view
  return {
    x: within(right, size.width, view.x, view.width),
    y: within(field.y, size.height, view.y, view.height),
  };
};

export { anchorPopover };
